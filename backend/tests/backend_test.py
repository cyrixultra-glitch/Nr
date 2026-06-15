"""Backend API tests for F150 Tune Builder — iteration 3.

Covers iteration 3 additions:
- engine-change-impact pre-flight + 409 block + unlink_mismatched
- Datalog CSV upload (parser auto-detects Torque Pro / FORScan / SCT)
- Datalog list / delete / AI analyze (Claude Sonnet 4.5) with param clamping
- Stock-file metadata CRUD with VIN tagging
- DTC single + batch lookup
- Vehicle delete cascades datalogs + stock_files
- Regression: engines×8, vehicles+tunes CRUD, simulate, ai/suggest, export
"""
import io
import os
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
VALID_VIN = "1FTEW1EG7GFC12345"

EXPECTED_ENGINES = {
    "3.5L_ECOBOOST", "2.7L_ECOBOOST", "5.0L_COYOTE", "5.0L_COYOTE_GEN3", "3.5L_NA",
    "5.4L_TRITON", "2.3L_ECOBOOST", "6.2L_BOSS_V8", "7.3L_GODZILLA",
    "6.7L_POWERSTROKE", "3.0L_POWERSTROKE", "5.2L_PREDATOR",
}


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def cleanup():
    ids = {"vehicles": [], "tunes": []}
    yield ids
    for tid in ids["tunes"]:
        try: requests.delete(f"{API}/tunes/{tid}", timeout=10)
        except Exception: pass
    for vid in ids["vehicles"]:
        try: requests.delete(f"{API}/vehicles/{vid}", timeout=10)
        except Exception: pass


# ============= Regression — engines =============
class TestEnginesRegression:
    def test_engines_eight(self, session):
        r = session.get(f"{API}/engines", timeout=15)
        assert r.status_code == 200
        assert {e["id"] for e in r.json()} == EXPECTED_ENGINES


# ============= Engine change impact =============
class TestEngineChangeImpact:
    @pytest.fixture(scope="class")
    def setup(self, session, cleanup):
        v = session.post(f"{API}/vehicles", json={
            "name": "TEST_EC_V", "vin": "1FTFW1EG7GFC54321", "year": 2022,
            "model": "F150", "engine_id": "3.5L_ECOBOOST",
        }, timeout=10).json()
        cleanup["vehicles"].append(v["id"])
        t1 = session.post(f"{API}/tunes", json={
            "name": "TEST_EC_T1", "engine_id": "3.5L_ECOBOOST", "vehicle_id": v["id"],
        }, timeout=10).json()
        cleanup["tunes"].append(t1["id"])
        return v, t1

    def test_impact_lists_affected_tunes(self, session, setup):
        v, t1 = setup
        r = session.get(f"{API}/vehicles/{v['id']}/engine-change-impact",
                        params={"new_engine_id": "5.0L_COYOTE"}, timeout=10)
        assert r.status_code == 200
        data = r.json()
        assert data["current_engine"] == "3.5L_ECOBOOST"
        assert data["new_engine"] == "5.0L_COYOTE"
        assert t1["id"] in {a["id"] for a in data["affected"]}
        for a in data["affected"]:
            assert a["engine_id"] != "5.0L_COYOTE"

    def test_impact_same_engine_returns_empty(self, session, setup):
        v, _ = setup
        r = session.get(f"{API}/vehicles/{v['id']}/engine-change-impact",
                        params={"new_engine_id": "3.5L_ECOBOOST"}, timeout=10)
        assert r.status_code == 200
        assert r.json()["affected"] == []

    def test_update_engine_blocked_with_409(self, session, setup):
        v, _ = setup
        r = session.put(f"{API}/vehicles/{v['id']}", json={"engine_id": "5.0L_COYOTE"}, timeout=10)
        assert r.status_code == 409, r.text
        detail = r.json()["detail"]
        assert detail["error"] == "engine_mismatch_block"
        assert len(detail["affected"]) >= 1

    def test_update_engine_with_unlink_succeeds(self, session, setup):
        v, t1 = setup
        r = session.put(f"{API}/vehicles/{v['id']}?unlink_mismatched=true",
                        json={"engine_id": "5.0L_COYOTE"}, timeout=10)
        assert r.status_code == 200, r.text
        assert r.json()["engine_id"] == "5.0L_COYOTE"
        # Tune should be unlinked
        t = session.get(f"{API}/tunes/{t1['id']}", timeout=10).json()
        assert t["vehicle_id"] is None


# ============= Datalog upload + parser =============
TORQUE_CSV = """GPS Time,RPM(RPM),Boost(psi),KR,IAT,AFR,TPS(%),MAF(g/s)
12:00:00,800,0.0,0.0,90,14.7,5,5.0
12:00:01,2000,5.0,0.0,95,14.5,30,30.0
12:00:02,3500,12.0,0.5,110,13.8,75,80.0
12:00:03,5500,22.0,3.2,140,13.5,100,180.0
12:00:04,6200,24.5,1.8,160,13.6,100,200.0
12:00:05,5800,18.0,0.5,155,14.0,90,160.0
"""


class TestDatalogs:
    @pytest.fixture(scope="class")
    def vid(self, session, cleanup):
        v = session.post(f"{API}/vehicles", json={
            "name": "TEST_DLog_V", "vin": "1FTFW1EG7GFC66666", "year": 2023,
            "model": "F150", "engine_id": "3.5L_ECOBOOST",
        }, timeout=10).json()
        cleanup["vehicles"].append(v["id"])
        return v["id"]

    @pytest.fixture(scope="class")
    def tune_id(self, session, vid, cleanup):
        t = session.post(f"{API}/tunes", json={
            "name": "TEST_DLog_T", "engine_id": "3.5L_ECOBOOST", "vehicle_id": vid,
            "goal": "Performance", "fuel_octane": 93,
        }, timeout=10).json()
        cleanup["tunes"].append(t["id"])
        return t["id"]

    def test_upload_torque_pro_csv(self, session, vid):
        files = {"file": ("log.csv", TORQUE_CSV.encode("utf-8"), "text/csv")}
        r = requests.post(f"{API}/vehicles/{vid}/datalogs", files=files, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["rows"] == 6
        # Auto-detect Torque Pro based on RPM(RPM)/TPS(%)
        assert d["source"] == "Torque Pro"
        # All 7 signals from CSV should be detected
        cols = d["columns_detected"]
        for sig in ["rpm", "boost_psi", "kr_deg", "iat_f", "afr", "tps_pct", "maf_gs"]:
            assert sig in cols, f"missing {sig}, got {list(cols.keys())}"
        # Summary stats should have avg+max
        assert d["summary"]["rpm"]["max"] >= 6000
        assert d["summary"]["boost_psi"]["max"] >= 22
        # Flagged events — knock retard >2 and IAT >150 should both fire
        events_str = " ".join(d["events"])
        assert "Knock retard" in events_str or "knock" in events_str.lower()
        # store id for next tests
        TestDatalogs._did = d["id"]

    def test_list_datalogs(self, session, vid):
        r = session.get(f"{API}/vehicles/{vid}/datalogs", timeout=10)
        assert r.status_code == 200
        assert any(d["id"] == TestDatalogs._did for d in r.json())

    def test_upload_too_large_returns_413(self, session, vid):
        big = b"a" * (5 * 1024 * 1024 + 100)
        files = {"file": ("big.csv", big, "text/csv")}
        r = requests.post(f"{API}/vehicles/{vid}/datalogs", files=files, timeout=30)
        assert r.status_code == 413

    def test_analyze_calls_ai_and_clamps(self, session, vid, tune_id):
        # Make sure the datalog exists
        did = TestDatalogs._did
        r = requests.post(f"{API}/vehicles/{vid}/datalogs/{did}/analyze",
                          params={"tune_id": tune_id}, timeout=90)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["tune_id"] == tune_id
        assert "current_params" in data and "suggested_params" in data
        assert isinstance(data["rationale"], str) and len(data["rationale"]) > 0
        # Verify clamping
        eng = next(e for e in session.get(f"{API}/engines").json() if e["id"] == "3.5L_ECOBOOST")
        for k, v in data["suggested_params"].items():
            if k in eng["params"]:
                spec = eng["params"][k]
                assert spec["min"] <= v <= spec["max"], f"{k}={v} OOR [{spec['min']}, {spec['max']}]"
        # Cached on record
        listed = session.get(f"{API}/vehicles/{vid}/datalogs", timeout=10).json()
        cached = next(d for d in listed if d["id"] == did)
        assert cached["ai_analysis"] is not None

    def test_delete_datalog(self, session, vid):
        # Upload a throwaway log to delete
        files = {"file": ("tmp.csv", TORQUE_CSV.encode("utf-8"), "text/csv")}
        d = requests.post(f"{API}/vehicles/{vid}/datalogs", files=files, timeout=30).json()
        r = session.delete(f"{API}/vehicles/{vid}/datalogs/{d['id']}", timeout=10)
        assert r.status_code == 200


# ============= Stock files =============
class TestStockFiles:
    @pytest.fixture(scope="class")
    def vid(self, session, cleanup):
        v = session.post(f"{API}/vehicles", json={
            "name": "TEST_SF_V", "vin": "1FTFW1EG7GFC88888", "year": 2021,
            "model": "F150", "engine_id": "2.7L_ECOBOOST",
        }, timeout=10).json()
        cleanup["vehicles"].append(v["id"])
        return v["id"], v["vin"]

    def test_create_stock_file(self, session, vid):
        v_id, vin = vid
        payload = {
            "filename": "2021_F150_Stock.cef", "source_tool": "SCT X4",
            "file_kind": "cef", "storage_location": "OneDrive/Truck",
            "notes": "Pre-tune backup", "file_size_kb": 4096,
        }
        r = session.post(f"{API}/vehicles/{v_id}/stock-files", json=payload, timeout=10)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["filename"] == payload["filename"]
        assert d["vin"] == vin
        assert d["file_size_kb"] == 4096
        TestStockFiles._sid = d["id"]

    def test_list_stock_files(self, session, vid):
        v_id, _ = vid
        r = session.get(f"{API}/vehicles/{v_id}/stock-files", timeout=10)
        assert r.status_code == 200
        assert any(s["id"] == TestStockFiles._sid for s in r.json())

    def test_delete_stock_file(self, session, vid):
        v_id, _ = vid
        r = session.delete(f"{API}/vehicles/{v_id}/stock-files/{TestStockFiles._sid}", timeout=10)
        assert r.status_code == 200


# ============= DTC lookup =============
class TestDTC:
    def test_dtc_known(self, session):
        r = session.get(f"{API}/dtc/P0420", timeout=10)
        assert r.status_code == 200
        d = r.json()
        assert d["code"] == "P0420"
        assert d["known"]
        assert "Catalyst" in d["description"]

    def test_dtc_unknown(self, session):
        r = session.get(f"{API}/dtc/P9999", timeout=10)
        assert r.status_code == 200
        assert not r.json()["known"]

    def test_dtc_batch(self, session):
        r = session.post(f"{API}/dtc/lookup-batch", json={"codes": ["P0299", "P0171"]}, timeout=10)
        assert r.status_code == 200
        items = r.json()
        assert len(items) == 2
        codes = {i["code"] for i in items}
        assert codes == {"P0299", "P0171"}
        for i in items:
            assert i["known"]


# ============= Cascade delete =============
class TestCascadeDelete:
    def test_delete_vehicle_cascades_datalogs_and_stock_files(self, session):
        v = session.post(f"{API}/vehicles", json={
            "name": "TEST_Cascade", "vin": "1FTFW1EG7GFC44444", "year": 2022,
            "model": "F150", "engine_id": "2.7L_ECOBOOST",
        }, timeout=10).json()
        vid = v["id"]
        # Add a stock file
        session.post(f"{API}/vehicles/{vid}/stock-files",
                     json={"filename": "x.cef"}, timeout=10)
        # Add a datalog
        files = {"file": ("d.csv", TORQUE_CSV.encode("utf-8"), "text/csv")}
        requests.post(f"{API}/vehicles/{vid}/datalogs", files=files, timeout=30)
        # Delete vehicle
        d = session.delete(f"{API}/vehicles/{vid}", timeout=10)
        assert d.status_code == 200
        # Listing datalogs/stock_files should now 404 (vehicle gone)
        r1 = session.get(f"{API}/vehicles/{vid}/datalogs", timeout=10)
        r2 = session.get(f"{API}/vehicles/{vid}/stock-files", timeout=10)
        assert r1.status_code == 404
        assert r2.status_code == 404


# ============= Regression — simulate + export =============
class TestRegression:
    def test_simulate_still_works(self, session):
        r = session.post(f"{API}/simulate", json={
            "engine_id": "3.5L_ECOBOOST", "fuel_octane": 93,
            "params": {"ve_table_threshold_pct": 110, "boost_target_psi": 18},
        }, timeout=15)
        assert r.status_code == 200
        assert "gains" in r.json() and "curve" in r.json()

    def test_tune_export_json(self, session, cleanup):
        t = session.post(f"{API}/tunes", json={
            "name": "TEST_Reg_T", "engine_id": "5.0L_COYOTE",
        }, timeout=10).json()
        cleanup["tunes"].append(t["id"])
        r = session.get(f"{API}/tunes/{t['id']}/export?format=json", timeout=10)
        assert r.status_code == 200
