"""v23.2 security fixes — pytest regression suite (iteration_10).

Covers:
  SEC-001 streaming size cap on POST /api/datalogs/analyze
  P3-B   DTC batch cap on POST /api/dtc/lookup-batch
  P3-C   source_hint allowlist on POST /api/datalogs/analyze
  P3-A   CORS allowlist on /api/ (FastAPI level, internal curl)
  Regression: v23.1 endpoints still 404/200 as expected.
"""
import io
import os
import time
import json
import requests
import pytest

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
INTERNAL_URL = "http://127.0.0.1:8001"


# Use internal URL when reachable so we can observe FastAPI CORS directly
# (the K8s ingress on the preview URL rewrites Access-Control-Allow-Origin to '*').
def _internal_ok() -> bool:
    try:
        r = requests.get(f"{INTERNAL_URL}/api/", timeout=2)
        return r.status_code == 200
    except Exception:
        return False


INTERNAL_REACHABLE = _internal_ok()


# ── Boot smoke ──────────────────────────────────────────────────────────────
class TestBootSmoke:
    def test_api_root(self):
        r = requests.get(f"{BASE_URL}/api/", timeout=10)
        assert r.status_code == 200
        body = r.json()
        assert body.get("ok") is True
        assert body.get("service") == "F150 Tune Builder"


# ── SEC-001 v23.2: streaming size cap ───────────────────────────────────────
class TestStreamingSizeCap:
    def test_oversized_upload_returns_413_fast(self):
        """10 MB upload must be rejected with 413 in <2s — proves no full buffering."""
        big = b"\x00" * (10 * 1024 * 1024)
        files = {"file": ("big.csv", io.BytesIO(big), "text/csv")}
        data = {"tune_blob": "{}", "source_hint": ""}

        t0 = time.time()
        r = requests.post(
            f"{BASE_URL}/api/datalogs/analyze",
            files=files, data=data, timeout=15,
        )
        elapsed = time.time() - t0

        assert r.status_code == 413, f"expected 413, got {r.status_code}: {r.text[:200]}"
        # 2s is the spec; allow generous 5s headroom for network/ingress hops.
        assert elapsed < 5.0, f"413 took {elapsed:.2f}s — full-buffering suspected"
        body = r.json()
        # detail mentions size limit
        detail = (body.get("detail") or "").lower()
        assert "large" in detail or "5 mb" in detail or "trim" in detail

    def test_small_valid_upload_not_413(self):
        """2 MB file with a valid (but minimal) tune_blob must not be 413."""
        # Minimal valid CSV header so parser doesn't error before the size check matters.
        header = b"timestamp,rpm,boost,iat,maf,knock,ltft,stft\n"
        row = b"0,2000,5,30,40,0,0,0\n"
        # Build ~2 MB.
        body = header + row * ((2 * 1024 * 1024) // len(row))
        files = {"file": ("ok.csv", io.BytesIO(body), "text/csv")}
        # Use a real engine_id so we get past validation. Any engine in ENGINES.
        tune_blob = json.dumps({
            "engine_id": "2.7L_ECOBOOST",
            "name": "test",
            "goal": "daily",
            "fuel_octane": 91,
            "params": {},
        })
        r = requests.post(
            f"{BASE_URL}/api/datalogs/analyze",
            files=files,
            data={"tune_blob": tune_blob, "source_hint": ""},
            timeout=60,
        )
        # Per agent context: 200 (LLM ok) OR 502 (budget exhausted) acceptable.
        # 400 also acceptable if engine_id or parsing not matching — but NOT 413.
        assert r.status_code != 413, f"unexpected 413 for 2MB file: {r.text[:200]}"


# ── P3-B: DTC batch cap ─────────────────────────────────────────────────────
class TestDtcBatchCap:
    def test_batch_overflow_returns_413(self):
        codes = ["P0420"] * 200
        r = requests.post(
            f"{BASE_URL}/api/dtc/lookup-batch",
            json={"codes": codes}, timeout=10,
        )
        assert r.status_code == 413, f"expected 413, got {r.status_code}: {r.text[:200]}"
        assert "max 100" in (r.json().get("detail") or "").lower() or "too many" in (r.json().get("detail") or "").lower()

    def test_batch_normal_returns_200_with_lookups(self):
        codes = ["P0420", "P0171", "P0300", "P0500", "P0011"]
        r = requests.post(
            f"{BASE_URL}/api/dtc/lookup-batch",
            json={"codes": codes}, timeout=10,
        )
        assert r.status_code == 200, f"expected 200, got {r.status_code}: {r.text[:200]}"
        body = r.json()
        assert isinstance(body, list)
        assert len(body) == 5

    def test_batch_non_list_returns_400(self):
        r = requests.post(
            f"{BASE_URL}/api/dtc/lookup-batch",
            json={"codes": "not-a-list"}, timeout=10,
        )
        # FastAPI Pydantic may reject at 422 before reaching the handler,
        # OR the handler returns 400. Either is acceptable as it's not a 200.
        assert r.status_code in (400, 422), f"expected 400/422, got {r.status_code}: {r.text[:200]}"


# ── P3-C: source_hint allowlist ─────────────────────────────────────────────
class TestSourceHintAllowlist:
    def test_malicious_source_hint_clamped(self):
        """Direct unit-level check of allowlist (avoids burning LLM credits)."""
        from routes.datalogs import _ALLOWED_SOURCE_HINTS
        assert "" in _ALLOWED_SOURCE_HINTS
        assert "SCT" in _ALLOWED_SOURCE_HINTS
        assert "HP Tuners" in _ALLOWED_SOURCE_HINTS
        assert "FORScan" in _ALLOWED_SOURCE_HINTS
        assert "TunerStudio" in _ALLOWED_SOURCE_HINTS
        assert "Other" in _ALLOWED_SOURCE_HINTS
        assert "<script>alert(1)</script>" not in _ALLOWED_SOURCE_HINTS

    def test_malicious_source_hint_does_not_crash(self):
        """Sending a malicious source_hint must NOT 500 and must NOT be 413."""
        body = b"timestamp,rpm\n0,1000\n"
        files = {"file": ("x.csv", io.BytesIO(body), "text/csv")}
        data = {
            "tune_blob": json.dumps({"engine_id": "2.7L_ECOBOOST", "params": {}}),
            "source_hint": "<script>alert(1)</script>",
        }
        r = requests.post(
            f"{BASE_URL}/api/datalogs/analyze",
            files=files, data=data, timeout=60,
        )
        # No crash, no oversize. Could be 200 (LLM ok), 400 (parse), or 502 (budget).
        assert r.status_code != 500, f"unexpected 500: {r.text[:200]}"
        assert r.status_code != 413, f"unexpected 413: {r.text[:200]}"


# ── P3-A: CORS allowlist ────────────────────────────────────────────────────
class TestCorsAllowlist:
    def test_cors_env_no_wildcard(self):
        """.env CORS_ORIGINS must be an explicit allowlist, no '*'."""
        env_val = os.environ.get("CORS_ORIGINS", "")
        # Re-read from file in case test env doesn't have it loaded.
        if not env_val:
            with open("/app/backend/.env") as f:
                for line in f:
                    if line.startswith("CORS_ORIGINS"):
                        env_val = line.split("=", 1)[1].strip().strip('"').strip("'")
                        break
        assert env_val, "CORS_ORIGINS not configured"
        assert "*" not in env_val, f"CORS_ORIGINS still has wildcard: {env_val}"
        origins = [o.strip() for o in env_val.split(",") if o.strip()]
        assert len(origins) >= 1
        assert any("preview.emergentagent.com" in o for o in origins)

    @pytest.mark.skipif(not INTERNAL_REACHABLE, reason="internal 127.0.0.1:8001 not reachable from test runner")
    def test_cors_evil_origin_no_acao(self):
        r = requests.get(
            f"{INTERNAL_URL}/api/",
            headers={"Origin": "https://evil.example.com"},
            timeout=5,
        )
        assert r.status_code == 200
        # Either header absent OR not echoing the evil origin
        acao = r.headers.get("Access-Control-Allow-Origin", "")
        assert acao != "https://evil.example.com", f"CORS leaks evil origin: {acao}"
        assert acao != "*", f"CORS still wildcarding at FastAPI: {acao}"

    @pytest.mark.skipif(not INTERNAL_REACHABLE, reason="internal 127.0.0.1:8001 not reachable from test runner")
    def test_cors_allowed_origin_echoed(self):
        allowed = "https://truck-tune-builder-1.preview.emergentagent.com"
        r = requests.get(
            f"{INTERNAL_URL}/api/",
            headers={"Origin": allowed},
            timeout=5,
        )
        assert r.status_code == 200
        acao = r.headers.get("Access-Control-Allow-Origin", "")
        assert acao == allowed, f"expected ACAO={allowed}, got {acao!r}"


# ── v23.1 regression: persistence endpoints stay deleted ────────────────────
class TestV23Regression:
    def test_vehicles_404(self):
        assert requests.get(f"{BASE_URL}/api/vehicles", timeout=10).status_code == 404

    def test_tunes_404(self):
        assert requests.get(f"{BASE_URL}/api/tunes", timeout=10).status_code == 404

    def test_vehicle_stock_files_404(self):
        assert requests.get(f"{BASE_URL}/api/vehicles/X/stock-files", timeout=10).status_code == 404

    def test_vehicle_datalogs_404(self):
        assert requests.get(f"{BASE_URL}/api/vehicles/X/datalogs", timeout=10).status_code == 404

    def test_engines_200(self):
        r = requests.get(f"{BASE_URL}/api/engines", timeout=10)
        assert r.status_code == 200
        assert isinstance(r.json(), (list, dict))

    def test_dtc_single_200(self):
        r = requests.get(f"{BASE_URL}/api/dtc/P0420", timeout=10)
        assert r.status_code == 200

    def test_rate_limit_decorator_attached(self):
        """Static check: 20/hour decorators still on the two AI endpoints."""
        with open("/app/backend/routes/datalogs.py") as f:
            assert '@limiter.limit("20/hour")' in f.read()
        with open("/app/backend/routes/ai_suggest.py") as f:
            assert '@limiter.limit("20/hour")' in f.read()
