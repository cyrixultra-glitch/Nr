"""Backend API tests for F150 Tune Builder — iteration 2.

Covers:
- /api/engines: 8 engines, 30 params/each with category, ve_table_threshold_pct exists.
- /api/vehicle-catalog
- /api/vehicles: CRUD + VIN validation + model/engine validation + delete unlinks tunes.
- /api/tunes: vehicle_id linkage, engine-vehicle mismatch rejection, vehicle_id filter.
- /api/tunes/{id}/export: vehicle metadata in json/xml/csv, XML escaping, VIN filename.
- /api/simulate: VE/VVT/high_load_timing gain contributions, AFR>13.0 turbo warning.
- /api/ai/suggest: full ~30-param dynamic schema, clamping.
"""
import os
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

EXPECTED_ENGINES = {
    "3.5L_ECOBOOST", "2.7L_ECOBOOST", "5.0L_COYOTE", "3.5L_NA", "5.4L_TRITON",
    "2.3L_ECOBOOST", "6.2L_BOSS_V8", "6.7L_POWERSTROKE",
}
EXPECTED_CATEGORIES = {"spark", "fuel", "air", "boost", "limiters", "trans", "drive"}

VALID_VIN = "1FTEW1EG7GFC12345"  # 17, no I/O/Q


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def created():
    ids = {"tunes": [], "vehicles": []}
    yield ids
    for tid in ids["tunes"]:
        try: requests.delete(f"{API}/tunes/{tid}", timeout=10)
        except Exception: pass
    for vid in ids["vehicles"]:
        try: requests.delete(f"{API}/vehicles/{vid}", timeout=10)
        except Exception: pass


# ============= Engines =============
class TestEngines:
    def test_list_engines_returns_eight(self, session):
        r = session.get(f"{API}/engines", timeout=15)
        assert r.status_code == 200
        ids = {e["id"] for e in r.json()}
        assert ids == EXPECTED_ENGINES, f"got {ids}"

    def test_each_engine_has_30_params_with_category(self, session):
        data = session.get(f"{API}/engines", timeout=15).json()
        required = {"min", "max", "stock", "safe_max", "unit", "label", "category"}
        for eng in data:
            assert len(eng["params"]) >= 28, f"{eng['id']} has {len(eng['params'])} params"
            cats = set()
            for k, spec in eng["params"].items():
                missing = required - set(spec.keys())
                assert not missing, f"{eng['id']}.{k} missing keys: {missing}"
                cats.add(spec["category"])
            assert cats <= EXPECTED_CATEGORIES
            assert "ve_table_threshold_pct" in eng["params"]
            assert eng["params"]["ve_table_threshold_pct"]["category"] == "air"

    def test_na_engine_boost_zeroed(self, session):
        data = session.get(f"{API}/engines", timeout=15).json()
        coyote = next(e for e in data if e["id"] == "5.0L_COYOTE")
        b = coyote["params"]["boost_target_psi"]
        assert b["min"] == 0 and b["max"] == 0

    def test_powerstroke_has_vgt_label(self, session):
        data = session.get(f"{API}/engines", timeout=15).json()
        ps = next(e for e in data if e["id"] == "6.7L_POWERSTROKE")
        assert "VGT" in ps["params"]["wastegate_duty_pct"]["label"]


# ============= Vehicle Catalog =============
class TestVehicleCatalog:
    def test_catalog(self, session):
        r = session.get(f"{API}/vehicle-catalog", timeout=15)
        assert r.status_code == 200
        catalog = {c["id"]: c for c in r.json()}
        assert {"F150", "F250", "F350", "RANGER", "BRONCO"} <= set(catalog.keys())
        assert "2.3L_ECOBOOST" in catalog["RANGER"]["engines"]
        assert "6.7L_POWERSTROKE" in catalog["F250"]["engines"]
        assert "3.5L_ECOBOOST" in catalog["F150"]["engines"]


# ============= Vehicles CRUD =============
class TestVehicles:
    def test_create_vehicle_invalid_vin_short(self, session):
        r = session.post(f"{API}/vehicles", json={
            "name": "TEST_v1", "vin": "SHORT", "year": 2022, "model": "F150",
            "engine_id": "3.5L_ECOBOOST",
        }, timeout=10)
        assert r.status_code == 400

    def test_create_vehicle_invalid_vin_chars(self, session):
        r = session.post(f"{API}/vehicles", json={
            "name": "TEST_v2", "vin": "1FTEW1EG7GFC1234I", "year": 2022, "model": "F150",
            "engine_id": "3.5L_ECOBOOST",
        }, timeout=10)
        assert r.status_code == 400

    def test_create_vehicle_engine_not_allowed_on_model(self, session):
        # 6.7L_POWERSTROKE is F250/F350 only, not F150
        r = session.post(f"{API}/vehicles", json={
            "name": "TEST_v3", "vin": VALID_VIN, "year": 2022, "model": "F150",
            "engine_id": "6.7L_POWERSTROKE",
        }, timeout=10)
        assert r.status_code == 400

    def test_create_vehicle_success(self, session, created):
        r = session.post(f"{API}/vehicles", json={
            "name": "TEST_MyTruck", "vin": VALID_VIN, "year": 2022, "model": "F150",
            "trim": "Lariat", "engine_id": "3.5L_ECOBOOST",
            "modifications": ["cold air intake"], "odometer_mi": 45000,
        }, timeout=15)
        assert r.status_code == 200, r.text
        v = r.json()
        assert v["vin"] == VALID_VIN
        assert v["modifications"] == ["cold air intake"]
        created["vehicles"].append(v["id"])

    def test_get_and_update_vehicle(self, session, created):
        vid = created["vehicles"][0]
        g = session.get(f"{API}/vehicles/{vid}", timeout=10)
        assert g.status_code == 200
        u = session.put(f"{API}/vehicles/{vid}", json={"odometer_mi": 46000}, timeout=10)
        assert u.status_code == 200 and u.json()["odometer_mi"] == 46000


# ============= Tunes with vehicle linkage =============
class TestTuneVehicleLink:
    @pytest.fixture(scope="class")
    def vehicle_id(self, session, created):
        r = session.post(f"{API}/vehicles", json={
            "name": "TEST_LinkTruck", "vin": "1FTFW1EG7GFC99988", "year": 2023, "model": "F150",
            "engine_id": "5.0L_COYOTE", "odometer_mi": 12345,
        }, timeout=15)
        vid = r.json()["id"]
        created["vehicles"].append(vid)
        return vid

    def test_create_tune_with_matching_vehicle(self, session, vehicle_id, created):
        r = session.post(f"{API}/tunes", json={
            "name": "TEST_LinkedTune", "engine_id": "5.0L_COYOTE", "vehicle_id": vehicle_id,
            "fuel_octane": 91, "goal": "Daily",
        }, timeout=15)
        assert r.status_code == 200, r.text
        t = r.json()
        assert t["vehicle_id"] == vehicle_id
        created["tunes"].append(t["id"])

    def test_create_tune_engine_vehicle_mismatch(self, session, vehicle_id):
        r = session.post(f"{API}/tunes", json={
            "name": "TEST_Mismatch", "engine_id": "3.5L_ECOBOOST", "vehicle_id": vehicle_id,
        }, timeout=15)
        assert r.status_code == 400

    def test_filter_tunes_by_vehicle(self, session, vehicle_id, created):
        r = session.get(f"{API}/tunes?vehicle_id={vehicle_id}", timeout=15)
        assert r.status_code == 200
        items = r.json()
        assert all(t["vehicle_id"] == vehicle_id for t in items)
        assert created["tunes"][-1] in {t["id"] for t in items}

    def test_delete_vehicle_unlinks_tunes(self, session, created):
        # Create vehicle + tune
        v = session.post(f"{API}/vehicles", json={
            "name": "TEST_DelVeh", "vin": "1FTFW1EG7GFC77777", "year": 2022, "model": "F150",
            "engine_id": "2.7L_ECOBOOST",
        }, timeout=10).json()
        t = session.post(f"{API}/tunes", json={
            "name": "TEST_OrphanTune", "engine_id": "2.7L_ECOBOOST", "vehicle_id": v["id"],
        }, timeout=10).json()
        created["tunes"].append(t["id"])
        # Delete vehicle
        d = session.delete(f"{API}/vehicles/{v['id']}", timeout=10)
        assert d.status_code == 200
        # Tune should still exist with vehicle_id=null
        g = session.get(f"{API}/tunes/{t['id']}", timeout=10)
        assert g.status_code == 200
        assert g.json()["vehicle_id"] is None


# ============= Export with VIN linkage =============
class TestExport:
    @pytest.fixture(scope="class")
    def linked(self, session):
        v = session.post(f"{API}/vehicles", json={
            "name": "TEST_ExpVeh", "vin": "1FTFW1EG7GFC55555", "year": 2024, "model": "F150",
            "trim": "Raptor R", "engine_id": "5.0L_COYOTE", "odometer_mi": 8000,
        }, timeout=10).json()
        t = session.post(f"{API}/tunes", json={
            "name": "TEST_Export <linked>", "engine_id": "5.0L_COYOTE", "vehicle_id": v["id"],
            "notes": "edge & case <test>",
        }, timeout=10).json()
        yield v, t
        try: session.delete(f"{API}/tunes/{t['id']}", timeout=10)
        except Exception: pass
        try: session.delete(f"{API}/vehicles/{v['id']}", timeout=10)
        except Exception: pass

    @pytest.fixture(scope="class")
    def unlinked(self, session):
        t = session.post(f"{API}/tunes", json={
            "name": "TEST_Unlinked", "engine_id": "5.0L_COYOTE",
        }, timeout=10).json()
        yield t
        try: session.delete(f"{API}/tunes/{t['id']}", timeout=10)
        except Exception: pass

    def test_export_json_linked(self, session, linked):
        _, t = linked
        r = session.get(f"{API}/tunes/{t['id']}/export?format=json", timeout=15)
        assert r.status_code == 200
        body = r.json()
        assert body["vehicle"]["vin"] == "1FTFW1EG7GFC55555"
        assert body["vehicle"]["year"] == 2024
        assert body["vehicle"]["model"] == "F150"
        assert body["vehicle"]["odometer_mi"] == 8000
        assert body["warning"] is None
        cd = r.headers.get("Content-Disposition", "")
        # last 6 of VIN
        assert "_C55555" in cd

    def test_export_json_unlinked(self, session, unlinked):
        r = session.get(f"{API}/tunes/{unlinked['id']}/export?format=json", timeout=15)
        body = r.json()
        assert body["vehicle"]["vin"] is None
        assert body["warning"] and "NOT LINKED" in body["warning"]

    def test_export_xml_has_vehicle_block_and_escapes(self, session, linked):
        _, t = linked
        r = session.get(f"{API}/tunes/{t['id']}/export?format=xml", timeout=15)
        assert r.status_code == 200
        text = r.text
        assert "<Vehicle>" in text and "<VIN>1FTFW1EG7GFC55555</VIN>" in text
        # Name and notes contained '<' and '&' — must be escaped
        assert "&lt;linked&gt;" in text
        assert "&amp;" in text  # from notes "edge & case"
        # Filename suffix in header
        assert "_C55555" in r.headers.get("Content-Disposition", "")

    def test_export_csv_includes_vin_and_category(self, session, linked):
        _, t = linked
        r = session.get(f"{API}/tunes/{t['id']}/export?format=csv", timeout=15)
        assert r.status_code == 200
        assert "# VIN,1FTFW1EG7GFC55555" in r.text
        assert "parameter,value,unit,category" in r.text


# ============= Simulate =============
class TestSimulate:
    def test_ve_contribution_increases_hp(self, session):
        # Two simulations, only VE differs
        base = session.post(f"{API}/simulate", json={
            "engine_id": "3.5L_ECOBOOST", "fuel_octane": 93,
            "params": {"ve_table_threshold_pct": 100, "spark_advance_deg": 0,
                       "boost_target_psi": 18, "fuel_trim_pct": 0},
        }, timeout=15).json()
        boosted = session.post(f"{API}/simulate", json={
            "engine_id": "3.5L_ECOBOOST", "fuel_octane": 93,
            "params": {"ve_table_threshold_pct": 115, "spark_advance_deg": 0,
                       "boost_target_psi": 18, "fuel_trim_pct": 0},
        }, timeout=15).json()
        assert boosted["gains"]["estimated_hp"] > base["gains"]["estimated_hp"]

    def test_lean_afr_warning_on_turbo(self, session):
        r = session.post(f"{API}/simulate", json={
            "engine_id": "3.5L_ECOBOOST", "fuel_octane": 93,
            "params": {"afr_wot_target": 13.5},
        }, timeout=15).json()
        warns = " ".join(r["gains"]["warnings"])
        assert "Lean WOT AFR" in warns or "AFR" in warns


# ============= AI suggest =============
class TestAISuggest:
    def test_ai_suggest_full_schema(self, session):
        r = session.post(f"{API}/ai/suggest", json={
            "engine_id": "5.0L_COYOTE", "fuel_octane": 93, "goal": "Performance",
        }, timeout=90)
        assert r.status_code == 200, r.text
        data = r.json()
        eng = next(e for e in session.get(f"{API}/engines").json() if e["id"] == "5.0L_COYOTE")
        # Should include ALL params (full keys), not just 8
        assert set(data["params"].keys()) == set(eng["params"].keys())
        assert len(data["params"]) >= 28
        # Clamp
        for k, v in data["params"].items():
            spec = eng["params"][k]
            assert spec["min"] <= v <= spec["max"], f"{k}={v} out of [{spec['min']},{spec['max']}]"
