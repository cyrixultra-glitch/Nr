"""Iteration 5 tests — new engines, new ECU params, MUSTANG catalog, refactor sanity."""
import os
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

NEW_PARAMS = [
    "idle_timing_deg", "knock_retard_threshold_deg", "afr_cruise_target",
    "afr_high_boost_enrich_pct", "dfco_rpm", "ve_low_rpm_pct",
    "ve_high_rpm_pct", "vvt_aggression_pct",
]

EXPECTED_ENGINES = {
    "3.5L_ECOBOOST", "2.7L_ECOBOOST", "5.0L_COYOTE", "5.0L_COYOTE_GEN3",
    "3.5L_NA", "5.4L_TRITON", "2.3L_ECOBOOST", "6.2L_BOSS_V8",
    "7.3L_GODZILLA", "6.7L_POWERSTROKE", "3.0L_POWERSTROKE", "5.2L_PREDATOR",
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


# ─── Engines / params ───
class TestEngines12:
    def test_count_and_ids(self, session):
        r = session.get(f"{API}/engines", timeout=15)
        assert r.status_code == 200
        engines = r.json()
        ids = {e["id"] for e in engines}
        assert ids == EXPECTED_ENGINES, f"Got {ids}"
        assert len(engines) == 12

    @pytest.mark.parametrize("eid", sorted(EXPECTED_ENGINES))
    def test_new_params_present(self, session, eid):
        r = session.get(f"{API}/engines", timeout=15)
        eng = next(e for e in r.json() if e["id"] == eid)
        params = eng["params"]
        for p in NEW_PARAMS:
            assert p in params, f"{eid} missing {p}"
            spec = params[p]
            for k in ("min", "max", "stock", "label", "category"):
                assert k in spec, f"{eid}.{p} missing key {k}"


# ─── Vehicle catalog ───
class TestVehicleCatalog:
    def test_mustang_present(self, session):
        r = session.get(f"{API}/vehicle-catalog", timeout=10)
        assert r.status_code == 200
        cat = r.json()
        # catalog may be dict or list; normalize
        if isinstance(cat, dict):
            entry = cat.get("MUSTANG")
        else:
            entry = next((e for e in cat if e.get("id") == "MUSTANG" or e.get("model") == "MUSTANG"), None)
        assert entry is not None, f"MUSTANG missing in catalog: {cat}"
        engines = entry["engines"]
        assert "5.0L_COYOTE" in engines
        assert "5.0L_COYOTE_GEN3" in engines
        assert "5.2L_PREDATOR" in engines
        assert "2.3L_ECOBOOST" in engines

    def test_f150_has_3l_powerstroke(self, session):
        r = session.get(f"{API}/vehicle-catalog", timeout=10).json()
        entry = r["F150"] if isinstance(r, dict) else next(
            e for e in r if e.get("id") == "F150" or e.get("model") == "F150"
        )
        assert "3.0L_POWERSTROKE" in entry["engines"]

    def test_super_duty_has_godzilla(self, session):
        r = session.get(f"{API}/vehicle-catalog", timeout=10).json()
        for model in ("F250", "F350"):
            entry = r[model] if isinstance(r, dict) else next(
                e for e in r if e.get("id") == model or e.get("model") == model
            )
            assert "7.3L_GODZILLA" in entry["engines"], f"{model} missing godzilla"


# ─── Mustang + Predator vehicle/tune + simulate ───
class TestMustangPredator:
    @pytest.fixture(scope="class")
    def setup(self, session, cleanup):
        v = session.post(f"{API}/vehicles", json={
            "name": "TEST_Mustang_GT500", "vin": "1FA6P8SJ7L5500001", "year": 2022,
            "model": "MUSTANG", "engine_id": "5.2L_PREDATOR",
        }, timeout=10)
        assert v.status_code == 200, v.text
        v_data = v.json()
        cleanup["vehicles"].append(v_data["id"])
        t = session.post(f"{API}/tunes", json={
            "name": "TEST_Predator_Tune", "engine_id": "5.2L_PREDATOR",
            "vehicle_id": v_data["id"], "fuel_octane": 93,
        }, timeout=10)
        assert t.status_code == 200, t.text
        t_data = t.json()
        cleanup["tunes"].append(t_data["id"])
        return v_data, t_data

    def test_vehicle_tune_created(self, setup):
        v, t = setup
        assert v["engine_id"] == "5.2L_PREDATOR"
        assert t["engine_id"] == "5.2L_PREDATOR"

    def test_simulate_new_params_influence_gains(self, session):
        # Baseline (mostly stock)
        base = session.post(f"{API}/simulate", json={
            "engine_id": "5.0L_COYOTE_GEN3", "fuel_octane": 93,
            "params": {},
        }, timeout=15).json()
        # Bumped new params
        bumped = session.post(f"{API}/simulate", json={
            "engine_id": "5.0L_COYOTE_GEN3", "fuel_octane": 93,
            "params": {
                "idle_timing_deg": 12,
                "ve_low_rpm_pct": 115,
                "ve_high_rpm_pct": 120,
                "vvt_aggression_pct": 130,
            },
        }, timeout=15)
        assert bumped.status_code == 200, bumped.text
        bj = bumped.json()
        assert "gains" in bj and "curve" in bj
        assert bj["gains"]["estimated_hp"] >= base["gains"]["estimated_hp"], \
            f"new params should boost HP: base={base['gains']}, bumped={bj['gains']}"

    def test_simulate_predator_with_new_params(self, session):
        r = session.post(f"{API}/simulate", json={
            "engine_id": "5.2L_PREDATOR", "fuel_octane": 93,
            "params": {"ve_high_rpm_pct": 115, "vvt_aggression_pct": 120},
        }, timeout=15)
        assert r.status_code == 200, r.text
        assert r.json()["gains"]["stock_hp"] == 760


# ─── X4 guide with new params ───
class TestX4GuideNewParams:
    def test_unsupported_lists_new_params(self, session, cleanup):
        # Tune on 5.0L_COYOTE_GEN3 with new params changed from stock
        t = session.post(f"{API}/tunes", json={
            "name": "TEST_X4_NewParams", "engine_id": "5.0L_COYOTE_GEN3",
            "fuel_octane": 93,
            "params": {
                "idle_timing_deg": 12,
                "knock_retard_threshold_deg": 5,
                "afr_cruise_target": 15.2,
                "ve_low_rpm_pct": 115,
                "ve_high_rpm_pct": 120,
                "vvt_aggression_pct": 130,
                "afr_high_boost_enrich_pct": 12,
                "dfco_rpm": 2000,
            },
        }, timeout=10)
        assert t.status_code == 200, t.text
        tune = t.json()
        cleanup["tunes"].append(tune["id"])

        r = session.get(f"{API}/tunes/{tune['id']}/x4-guide", timeout=15)
        assert r.status_code == 200, r.text
        guide = r.json()
        assert "unsupported" in guide
        unsupported_keys = {u["param_key"] for u in guide["unsupported"]}
        # All these new params have no x4 mapping, should be in unsupported
        for p in ["idle_timing_deg", "knock_retard_threshold_deg", "afr_cruise_target",
                  "ve_low_rpm_pct", "ve_high_rpm_pct", "vvt_aggression_pct",
                  "afr_high_boost_enrich_pct", "dfco_rpm"]:
            assert p in unsupported_keys, f"{p} should be in unsupported (got {unsupported_keys})"
        # Each unsupported entry should have a reason
        for u in guide["unsupported"]:
            assert u.get("reason"), f"{u['param_key']} missing reason"


# ─── Refactor sanity — endpoints all alive ───
class TestRefactorRegression:
    def test_root(self, session):
        r = session.get(f"{API}/", timeout=10)
        assert r.status_code == 200

    def test_engines(self, session):
        assert session.get(f"{API}/engines", timeout=10).status_code == 200

    def test_vehicle_catalog(self, session):
        assert session.get(f"{API}/vehicle-catalog", timeout=10).status_code == 200

    def test_vehicles_list(self, session):
        assert session.get(f"{API}/vehicles", timeout=10).status_code == 200

    def test_tunes_list(self, session):
        assert session.get(f"{API}/tunes", timeout=10).status_code == 200

    def test_dtc(self, session):
        r = session.get(f"{API}/dtc/P0420", timeout=10)
        assert r.status_code == 200

    def test_simulate(self, session):
        r = session.post(f"{API}/simulate", json={
            "engine_id": "3.5L_ECOBOOST", "fuel_octane": 93, "params": {},
        }, timeout=10)
        assert r.status_code == 200


# ─── PWA static files via frontend ───
class TestPWAFiles:
    def test_manifest_json(self):
        r = requests.get(f"{BASE_URL}/manifest.json", timeout=15)
        assert r.status_code == 200, r.text[:300]
        m = r.json()
        assert m.get("name")
        assert m.get("short_name")
        assert m.get("theme_color", "").lower() == "#06b6d4"
        assert m.get("display") == "standalone"
        assert m.get("start_url", "").startswith("/dash")
        icons = m.get("icons", [])
        assert len(icons) >= 3

    def test_service_worker_js(self):
        r = requests.get(f"{BASE_URL}/service-worker.js", timeout=15)
        assert r.status_code == 200
        assert "SHELL_CACHE" in r.text

    @pytest.mark.parametrize("path", [
        "/icons/icon-192.svg", "/icons/icon-512.svg", "/icons/icon-maskable.svg",
    ])
    def test_icons_served(self, path):
        r = requests.get(f"{BASE_URL}{path}", timeout=15)
        assert r.status_code == 200
        assert "<svg" in r.text.lower()
