"""Backend API tests for F150 Tune Builder.

Covers:
- Engines list endpoint
- Tunes CRUD + revisions
- Simulator (gains + curve, warnings on exceed safe_max)
- AI suggest (Claude Sonnet 4.5 via emergentintegrations) - clamping
- Export (json/csv/xml with Content-Disposition)
"""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://truck-tune-builder-1.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

EXPECTED_ENGINES = {"3.5L_ECOBOOST", "2.7L_ECOBOOST", "5.0L_COYOTE", "3.5L_NA", "5.4L_TRITON"}
EXPECTED_PARAM_KEYS = {
    "spark_advance_deg", "boost_target_psi", "fuel_trim_pct", "wastegate_duty_pct",
    "rev_limiter_rpm", "speed_limiter_mph", "shift_firmness_pct", "torque_management_pct",
}


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def created_ids():
    # Holds ids created for cleanup at module teardown
    ids = []
    yield ids
    for tid in ids:
        try:
            requests.delete(f"{API}/tunes/{tid}", timeout=10)
        except Exception:
            pass


# ============= Engines =============
class TestEngines:
    def test_list_engines_returns_all_five(self, session):
        r = session.get(f"{API}/engines", timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert isinstance(data, list)
        ids = {e["id"] for e in data}
        assert ids == EXPECTED_ENGINES, f"Expected {EXPECTED_ENGINES}, got {ids}"

    def test_each_engine_has_all_params_with_required_fields(self, session):
        r = session.get(f"{API}/engines", timeout=15)
        data = r.json()
        required = {"min", "max", "stock", "safe_max", "unit", "label"}
        for eng in data:
            assert set(eng["params"].keys()) == EXPECTED_PARAM_KEYS, f"{eng['id']} params mismatch"
            for k, spec in eng["params"].items():
                missing = required - set(spec.keys())
                assert not missing, f"{eng['id']}.{k} missing keys: {missing}"


# ============= Tunes CRUD =============
class TestTunesCRUD:
    def test_create_invalid_engine_returns_400(self, session):
        r = session.post(f"{API}/tunes", json={"name": "TEST_bad", "engine_id": "NOPE"}, timeout=15)
        assert r.status_code == 400

    def test_create_with_default_params(self, session, created_ids):
        r = session.post(
            f"{API}/tunes",
            json={"name": "TEST_DailyDriver", "engine_id": "3.5L_ECOBOOST", "fuel_octane": 91, "goal": "Daily"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        t = r.json()
        assert t["name"] == "TEST_DailyDriver"
        assert t["engine_id"] == "3.5L_ECOBOOST"
        assert set(t["params"].keys()) == EXPECTED_PARAM_KEYS
        assert "id" in t and isinstance(t["id"], str)
        created_ids.append(t["id"])

    def test_list_includes_created(self, session, created_ids):
        assert created_ids, "create test must run first"
        r = session.get(f"{API}/tunes", timeout=15)
        assert r.status_code == 200
        ids = {x["id"] for x in r.json()}
        assert created_ids[0] in ids

    def test_get_one(self, session, created_ids):
        tid = created_ids[0]
        r = session.get(f"{API}/tunes/{tid}", timeout=15)
        assert r.status_code == 200
        assert r.json()["id"] == tid

    def test_get_not_found(self, session):
        r = session.get(f"{API}/tunes/does-not-exist", timeout=15)
        assert r.status_code == 404

    def test_update_creates_revision(self, session, created_ids):
        tid = created_ids[0]
        r = session.put(
            f"{API}/tunes/{tid}",
            json={"name": "TEST_DailyDriver_v2", "params": {"spark_advance_deg": 3, "boost_target_psi": 20,
                  "fuel_trim_pct": 2, "wastegate_duty_pct": 78, "rev_limiter_rpm": 6300,
                  "speed_limiter_mph": 130, "shift_firmness_pct": 60, "torque_management_pct": 80}},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        updated = r.json()
        assert updated["name"] == "TEST_DailyDriver_v2"
        assert updated["params"]["spark_advance_deg"] == 3
        assert len(updated["revisions"]) >= 1
        # confirm GET persisted
        g = session.get(f"{API}/tunes/{tid}", timeout=15).json()
        assert g["name"] == "TEST_DailyDriver_v2"
        assert len(g["revisions"]) >= 1

    def test_delete_and_verify_404(self, session):
        r = session.post(
            f"{API}/tunes",
            json={"name": "TEST_to_delete", "engine_id": "5.0L_COYOTE"},
            timeout=15,
        )
        tid = r.json()["id"]
        d = session.delete(f"{API}/tunes/{tid}", timeout=15)
        assert d.status_code == 200
        g = session.get(f"{API}/tunes/{tid}", timeout=15)
        assert g.status_code == 404

    def test_delete_nonexistent_404(self, session):
        r = session.delete(f"{API}/tunes/nope-id", timeout=15)
        assert r.status_code == 404


# ============= Simulate =============
class TestSimulate:
    def test_simulate_basic_shape(self, session):
        r = session.post(f"{API}/simulate", json={
            "engine_id": "3.5L_ECOBOOST", "fuel_octane": 91,
            "params": {"spark_advance_deg": 2, "boost_target_psi": 20, "fuel_trim_pct": 3,
                       "wastegate_duty_pct": 80, "rev_limiter_rpm": 6300, "speed_limiter_mph": 130,
                       "shift_firmness_pct": 60, "torque_management_pct": 80},
        }, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert set(data.keys()) == {"gains", "curve"}
        g = data["gains"]
        for key in ["estimated_hp", "estimated_tq", "hp_gain", "tq_gain", "warnings", "reliability_penalty_pct"]:
            assert key in g, f"missing {key} in gains"
        assert isinstance(data["curve"], list) and len(data["curve"]) > 3
        assert {"rpm", "hp", "tq"} <= set(data["curve"][0].keys())
        # safe params should yield no warnings
        assert g["warnings"] == []

    def test_simulate_warnings_on_exceed_safe_max(self, session):
        # spark_advance_deg safe_max = 4 for 3.5L_ECOBOOST → set to 6 (still <= max)
        r = session.post(f"{API}/simulate", json={
            "engine_id": "3.5L_ECOBOOST", "fuel_octane": 93,
            "params": {"spark_advance_deg": 6, "boost_target_psi": 26, "fuel_trim_pct": 12,
                       "wastegate_duty_pct": 92, "rev_limiter_rpm": 6600, "speed_limiter_mph": 130,
                       "shift_firmness_pct": 60, "torque_management_pct": 80},
        }, timeout=15)
        assert r.status_code == 200
        warns = r.json()["gains"]["warnings"]
        assert len(warns) >= 2, f"Expected multiple warnings, got: {warns}"
        assert r.json()["gains"]["reliability_penalty_pct"] > 0

    def test_simulate_unknown_engine(self, session):
        r = session.post(f"{API}/simulate", json={"engine_id": "BAD", "params": {}}, timeout=15)
        assert r.status_code == 400


# ============= AI Suggest =============
class TestAISuggest:
    def test_ai_suggest_returns_clamped_params(self, session):
        r = session.post(f"{API}/ai/suggest", json={
            "engine_id": "2.7L_ECOBOOST", "fuel_octane": 93, "goal": "Performance",
            "elevation_ft": 500, "prompt": "max power but reliable for daily driving",
        }, timeout=60)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "params" in data and "rationale" in data and "tune_name" in data
        assert isinstance(data["tune_name"], str) and len(data["tune_name"]) > 0
        # Clamping: each param within engine min/max range
        eng_r = session.get(f"{API}/engines").json()
        eng = next(e for e in eng_r if e["id"] == "2.7L_ECOBOOST")
        for k, v in data["params"].items():
            spec = eng["params"][k]
            assert spec["min"] <= v <= spec["max"], f"{k}={v} outside [{spec['min']},{spec['max']}]"
        assert set(data["params"].keys()) == EXPECTED_PARAM_KEYS

    def test_ai_suggest_unknown_engine(self, session):
        r = session.post(f"{API}/ai/suggest", json={"engine_id": "BAD"}, timeout=30)
        assert r.status_code == 400


# ============= Export =============
class TestExport:
    @pytest.fixture(scope="class")
    def tune_id(self, session):
        r = session.post(f"{API}/tunes", json={
            "name": "TEST_ExportTune", "engine_id": "5.0L_COYOTE", "fuel_octane": 91, "goal": "Performance",
        }, timeout=15)
        tid = r.json()["id"]
        yield tid
        try:
            session.delete(f"{API}/tunes/{tid}", timeout=10)
        except Exception:
            pass

    def test_export_json(self, session, tune_id):
        r = session.get(f"{API}/tunes/{tune_id}/export?format=json", timeout=15)
        assert r.status_code == 200
        cd = r.headers.get("Content-Disposition", "")
        assert "attachment" in cd and ".json" in cd
        body = r.json()
        assert body["format"] == "SCT-Compatible-JSON"
        assert "params" in body

    def test_export_csv(self, session, tune_id):
        r = session.get(f"{API}/tunes/{tune_id}/export?format=csv", timeout=15)
        assert r.status_code == 200
        assert "text/csv" in r.headers.get("content-type", "")
        assert ".csv" in r.headers.get("Content-Disposition", "")
        assert "parameter,value,unit" in r.text

    def test_export_xml(self, session, tune_id):
        r = session.get(f"{API}/tunes/{tune_id}/export?format=xml", timeout=15)
        assert r.status_code == 200
        assert "application/xml" in r.headers.get("content-type", "")
        assert ".xml" in r.headers.get("Content-Disposition", "")
        assert "<CustomTune" in r.text

    def test_export_invalid_format(self, session, tune_id):
        r = session.get(f"{API}/tunes/{tune_id}/export?format=bin", timeout=15)
        # FastAPI Query pattern validation -> 422
        assert r.status_code in (400, 422)
