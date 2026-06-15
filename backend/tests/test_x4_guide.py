"""Backend tests for the new X4 On-Device Guide feature (iteration 4)."""
import os
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
VALID_VIN = "1FTEW1EG7GFC42777"


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def tune_setup(session):
    """Create a vehicle + tune with a mix of X4-supported and unsupported param changes."""
    # Create vehicle (2016 F150 EcoBoost — 3.5L ECOBOOST)
    veh_payload = {
        "name": "TEST_X4_Truck",
        "vin": VALID_VIN,
        "year": 2016,
        "model": "F150",
        "trim": "XLT",
        "engine_id": "3.5L_ECOBOOST",
        "modifications": [],
        "odometer_mi": 60000,
        "notes": "TEST_X4",
    }
    r = session.post(f"{API}/vehicles", json=veh_payload)
    if r.status_code != 200:
        pytest.skip(f"Vehicle creation failed: {r.status_code} {r.text}")
    vid = r.json()["id"]

    # Get engine specs first
    eng_resp = session.get(f"{API}/engines")
    engines = {e["id"]: e for e in eng_resp.json()}
    eng = engines["3.5L_ECOBOOST"]
    specs = eng["params"]

    # Build params: copy stock, modify a few supported + a few unsupported
    params = {k: v["stock"] for k, v in specs.items()}

    # Supported (X4 dial-in) - bump these from stock if present
    supported_keys = ["spark_advance_deg", "rev_limiter_rpm", "fan_on_temp_f",
                      "shift_firmness_pct", "pedal_map_aggression_pct"]
    unsupported_keys = ["boost_target_psi", "afr_wot_target"]

    for k in supported_keys + unsupported_keys:
        if k in specs:
            stock = specs[k]["stock"]
            safe_max = specs[k].get("safe_max", stock)
            # Push toward safe_max so it's clearly changed
            new_val = stock + (safe_max - stock) * 0.5 if safe_max != stock else stock + 1
            # Clamp
            new_val = max(specs[k]["min"], min(specs[k]["max"], new_val))
            if isinstance(stock, float):
                params[k] = round(new_val, 2)
            else:
                params[k] = int(new_val)
            # Ensure it's different from stock
            if params[k] == stock:
                params[k] = stock + 1

    tune_payload = {
        "name": "TEST_X4 Guide Tune",
        "engine_id": "3.5L_ECOBOOST",
        "vehicle_id": vid,
        "fuel_octane": 93,
        "goal": "Performance",
        "notes": "X4 guide test",
        "params": params,
    }
    r = session.post(f"{API}/tunes", json=tune_payload)
    assert r.status_code == 200, f"Tune creation failed: {r.text}"
    tune = r.json()

    yield {"vehicle_id": vid, "tune_id": tune["id"], "tune": tune,
           "supported_keys": supported_keys, "unsupported_keys": unsupported_keys,
           "specs": specs}

    # Cleanup
    session.delete(f"{API}/tunes/{tune['id']}")
    session.delete(f"{API}/vehicles/{vid}")


class TestX4Guide:
    def test_guide_returns_200_and_structure(self, session, tune_setup):
        r = session.get(f"{API}/tunes/{tune_setup['tune_id']}/x4-guide")
        assert r.status_code == 200, r.text
        data = r.json()
        for key in ("preset", "steps", "unsupported", "summary"):
            assert key in data, f"Missing key {key}"
        assert "preset" in data["preset"] and "reason" in data["preset"]
        assert isinstance(data["steps"], list)
        assert isinstance(data["unsupported"], list)
        s = data["summary"]
        assert s["total_changes"] == len(data["steps"]) + len(data["unsupported"])
        assert s["x4_dial_in_count"] == len(data["steps"])
        assert s["require_advantage_iii_count"] == len(data["unsupported"])

    def test_supported_params_in_steps(self, session, tune_setup):
        r = session.get(f"{API}/tunes/{tune_setup['tune_id']}/x4-guide")
        data = r.json()
        step_keys = {s["param_key"] for s in data["steps"]}
        specs = tune_setup["specs"]
        tune_params = tune_setup["tune"]["params"]
        # Only check supported keys that actually changed from stock
        for k in tune_setup["supported_keys"]:
            if k in specs and tune_params.get(k) != specs[k]["stock"]:
                assert k in step_keys, f"Expected {k} in steps[]"
        # Each step must have required fields
        for s in data["steps"]:
            for field in ("menu_path", "x4_input", "x4_unit", "in_range",
                          "stock_value", "target_value", "step", "label", "category"):
                assert field in s, f"step missing {field}"
            assert isinstance(s["in_range"], bool)

    def test_unsupported_params_in_unsupported_list(self, session, tune_setup):
        r = session.get(f"{API}/tunes/{tune_setup['tune_id']}/x4-guide")
        data = r.json()
        unsup_keys = {u["param_key"] for u in data["unsupported"]}
        step_keys = {s["param_key"] for s in data["steps"]}
        specs = tune_setup["specs"]
        tune_params = tune_setup["tune"]["params"]
        for k in tune_setup["unsupported_keys"]:
            if k in specs and tune_params.get(k) != specs[k]["stock"]:
                assert k in unsup_keys, f"Expected {k} in unsupported[]"
                assert k not in step_keys, f"{k} should NOT be in steps[]"
        # reason must be non-empty string
        for u in data["unsupported"]:
            assert isinstance(u.get("reason"), str) and u["reason"]

    def test_unchanged_params_excluded(self, session, tune_setup):
        r = session.get(f"{API}/tunes/{tune_setup['tune_id']}/x4-guide")
        data = r.json()
        all_keys = {s["param_key"] for s in data["steps"]} | {u["param_key"] for u in data["unsupported"]}
        specs = tune_setup["specs"]
        tune_params = tune_setup["tune"]["params"]
        # For each key that equals stock, ensure not present
        for k, v in tune_params.items():
            if k in specs and v == specs[k]["stock"]:
                assert k not in all_keys, f"Unchanged param {k} should be excluded"

    def test_recommend_preset(self, session, tune_setup):
        r = session.get(f"{API}/tunes/{tune_setup['tune_id']}/x4-guide")
        data = r.json()
        # fuel_octane=93 + goal=Performance => "93 Performance"
        assert data["preset"]["preset"] == "93 Performance"

    def test_recommend_preset_variants(self, session):
        """Direct test of recommend_preset via mini tunes."""
        from x4_mapper import recommend_preset
        assert recommend_preset(91, "Performance")["preset"] == "91 Performance"
        assert recommend_preset(93, "Performance")["preset"] == "93 Performance"
        assert recommend_preset(91, "Tow")["preset"] == "91 Tow"
        assert recommend_preset(87, "Performance")["preset"] == "87 Performance"
        assert recommend_preset(87, "Tow")["preset"] == "87 Tow"

    def test_guide_download_text(self, session, tune_setup):
        r = session.get(f"{API}/tunes/{tune_setup['tune_id']}/x4-guide/download")
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("text/plain")
        body = r.text
        for marker in ("STEP 0", "FINAL STEP"):
            assert marker in body, f"Missing marker {marker}"
        # Steps section header is dynamic; check we have either dial-in or unsupported sections
        assert ("DIAL-IN STEPS" in body) or ("CAN'T BE SET ON X4" in body)
        # Content-Disposition for download
        assert "attachment" in r.headers.get("content-disposition", "")

    def test_404_invalid_tune(self, session):
        r = session.get(f"{API}/tunes/nonexistent-id-xyz/x4-guide")
        assert r.status_code == 404
        r2 = session.get(f"{API}/tunes/nonexistent-id-xyz/x4-guide/download")
        assert r2.status_code == 404


class TestExportRegression:
    """Ensure original export flows still work."""
    def test_export_json(self, session, tune_setup):
        r = session.get(f"{API}/tunes/{tune_setup['tune_id']}/export?format=json")
        assert r.status_code == 200
        assert "application/json" in r.headers["content-type"]

    def test_export_csv(self, session, tune_setup):
        r = session.get(f"{API}/tunes/{tune_setup['tune_id']}/export?format=csv")
        assert r.status_code == 200
        assert "text/csv" in r.headers["content-type"]

    def test_export_xml(self, session, tune_setup):
        r = session.get(f"{API}/tunes/{tune_setup['tune_id']}/export?format=xml")
        assert r.status_code == 200
        assert "application/xml" in r.headers["content-type"]
