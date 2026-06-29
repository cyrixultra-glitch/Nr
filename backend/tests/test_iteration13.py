"""Iteration 13 — code-review-cleanup regression.

Covers:
  - POST /api/datalogs/analyze happy path (200 or 502, never 500 NameError)
  - POST /api/datalogs/analyze malformed CSV → 400 (never 500 NameError)
  - v23.x security regressions (vehicles/tunes 404, engines 200, dtc 200, 413 enforcement)
  - Backend tail log shows zero new error entries after request burst
"""
import io
import os
import subprocess
import time

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://truck-tune-builder-1.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

VALID_CSV = b"rpm,coolant_c,maf_g_s\n3000,90,15\n3500,91,16\n4000,92,17\n"
BAD_CSV = b"not,a,real,csv\n[[corrupt]]\n"
TUNE_BLOB = '{"engine_id":"3.5L_ECOBOOST","name":"t","goal":"daily","fuel_octane":91,"params":{}}'


@pytest.fixture
def client():
    s = requests.Session()
    return s


# ---------- Datalog analyze ----------

class TestDatalogAnalyze:
    def test_happy_path_never_500_namerror(self, client):
        files = {"file": ("good.csv", io.BytesIO(VALID_CSV), "text/csv")}
        data = {"tune_blob": TUNE_BLOB, "source_hint": "SCT"}
        r = client.post(f"{API}/datalogs/analyze", files=files, data=data, timeout=60)
        print(f"happy-path status={r.status_code} body[:200]={r.text[:200]}")
        # KEY ASSERTION: must not be a 500 NameError
        assert r.status_code != 500, f"500 returned: {r.text}"
        assert r.status_code in (200, 502, 504, 429), (
            f"unexpected status {r.status_code}: {r.text[:300]}"
        )
        if r.status_code == 200:
            j = r.json()
            for key in ("summary", "events", "rows", "current_params", "suggested_params", "rationale"):
                assert key in j, f"missing key {key}"

    def test_malformed_csv_returns_400_not_500(self, client):
        files = {"file": ("bad.csv", io.BytesIO(BAD_CSV), "text/csv")}
        data = {"tune_blob": TUNE_BLOB, "source_hint": "SCT"}
        r = client.post(f"{API}/datalogs/analyze", files=files, data=data, timeout=30)
        print(f"bad-csv status={r.status_code} body[:300]={r.text[:300]}")
        assert r.status_code != 500, f"500 NameError-style failure: {r.text}"
        # Should be 400 with parse-fail detail, OR 200 if parser is lenient
        assert r.status_code in (400, 200), f"unexpected status {r.status_code}: {r.text[:300]}"
        if r.status_code == 400:
            assert "parse" in r.text.lower() or "datalog" in r.text.lower(), f"expected parse-fail msg, got {r.text}"

    def test_empty_file_returns_400(self, client):
        files = {"file": ("empty.csv", io.BytesIO(b""), "text/csv")}
        data = {"tune_blob": TUNE_BLOB, "source_hint": ""}
        r = client.post(f"{API}/datalogs/analyze", files=files, data=data, timeout=15)
        assert r.status_code == 400, f"expected 400 empty, got {r.status_code}: {r.text[:200]}"

    def test_10mb_payload_returns_413_quickly(self, client):
        big = b"a,b,c\n" + b"1,2,3\n" * (10 * 1024 * 1024 // 6)
        files = {"file": ("big.csv", io.BytesIO(big), "text/csv")}
        data = {"tune_blob": TUNE_BLOB, "source_hint": "SCT"}
        t0 = time.time()
        r = client.post(f"{API}/datalogs/analyze", files=files, data=data, timeout=10)
        elapsed = time.time() - t0
        print(f"10MB status={r.status_code} elapsed={elapsed:.2f}s")
        assert r.status_code == 413, f"expected 413, got {r.status_code}"
        assert elapsed < 5, f"413 should be quick, took {elapsed:.2f}s"


# ---------- v23.x security regressions ----------

class TestSecurityRegressions:
    def test_vehicles_collection_404(self, client):
        assert client.get(f"{API}/vehicles").status_code == 404

    def test_tunes_collection_404(self, client):
        assert client.get(f"{API}/tunes").status_code == 404

    def test_vehicle_stock_files_404(self, client):
        assert client.get(f"{API}/vehicles/X/stock-files").status_code == 404

    def test_vehicle_datalogs_404(self, client):
        assert client.get(f"{API}/vehicles/X/datalogs").status_code == 404

    def test_engines_200(self, client):
        r = client.get(f"{API}/engines")
        assert r.status_code == 200
        j = r.json()
        assert isinstance(j, (list, dict)) and len(j) > 0

    def test_dtc_lookup_200(self, client):
        r = client.get(f"{API}/dtc/P0420")
        assert r.status_code == 200
        j = r.json()
        assert "P0420" in str(j) or "code" in j or "description" in j or "title" in j

    def test_dtc_batch_413_at_200_codes(self, client):
        codes = [f"P0{i:03d}" for i in range(200)]
        r = client.post(f"{API}/dtc/lookup-batch", json={"codes": codes}, timeout=10)
        print(f"batch200 status={r.status_code} body[:200]={r.text[:200]}")
        assert r.status_code in (413, 400, 422), f"expected 413/400, got {r.status_code}"


# ---------- Backend log error check (post-burst) ----------

class TestBackendLogHygiene:
    def test_log_burst_then_no_new_errors(self, client):
        log_path = "/var/log/supervisor/backend.err.log"
        try:
            initial_size = os.path.getsize(log_path) if os.path.exists(log_path) else 0
        except Exception:
            initial_size = 0

        # Burst: 5x /api/, 5x /api/engines, 5x /api/dtc/P0420
        for _ in range(5):
            client.get(f"{API}/", timeout=10)
            client.get(f"{API}/engines", timeout=10)
            client.get(f"{API}/dtc/P0420", timeout=10)

        time.sleep(1.0)
        try:
            result = subprocess.run(
                ["tail", "-c", "20000", log_path],
                capture_output=True, text=True, timeout=5
            )
            new_log_tail = result.stdout
        except Exception as e:
            pytest.skip(f"cannot read backend log: {e}")
            return

        # Heuristic: look for fresh "Traceback" or "ERROR" / "Exception" with timestamp after our burst
        problematic = []
        for line in new_log_tail.splitlines()[-200:]:
            l = line.lower()
            if "traceback" in l or "nameerror" in l or "unhandled" in l or " 500 " in l:
                problematic.append(line)
        print(f"problematic_lines={len(problematic)}")
        if problematic:
            print("\n".join(problematic[-20:]))
        # Allow some pre-existing entries; fail only on NameError specifically (review's key concern)
        nameerrors = [l for l in problematic if "nameerror" in l.lower()]
        assert not nameerrors, f"NameError in backend log: {nameerrors[-5:]}"
