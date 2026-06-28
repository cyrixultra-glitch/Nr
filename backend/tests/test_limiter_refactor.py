"""Iteration 9 regression: verify the shared `core_limiter.limiter` refactor.

Checks:
  1. /api/ai/suggest still triggers 429 under a burst — proves the
     `@limiter.limit("20/hour")` decorator on the route is registered
     against the SAME Limiter that SlowAPIMiddleware reads.
  2. /api/datalogs/analyze also rate-limits the same way.
  3. One legitimate call returns 200 with the documented payload shape.
  4. /api/ root is healthy (boot smoke).
"""
import os
import io
import json
import concurrent.futures as cf

import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") if os.environ.get(
    "REACT_APP_BACKEND_URL"
) else "https://truck-tune-builder-1.preview.emergentagent.com"

VALID_AI_BODY = {
    "engine_id": "3.5L_ECOBOOST",
    "goal": "daily",
    "fuel_octane": 91,
    "context_notes": "",
}

VALID_TUNE_BLOB = json.dumps({
    "engine_id": "3.5L_ECOBOOST",
    "name": "TEST_tune",
    "goal": "daily",
    "fuel_octane": 91,
    "params": {},
})

CSV_BODY = (
    "RPM,MAP,IAT,AFR\n"
    "1500,15,90,14.7\n"
    "2500,18,95,14.5\n"
    "3500,22,100,13.9\n"
).encode()


def _post_ai():
    # Fresh Session per request: matches iteration_8's "fresh connections"
    # pattern so the K8s ingress doesn't pin all calls to one replica.
    try:
        s = requests.Session()
        r = s.post(f"{BASE_URL}/api/ai/suggest", json=VALID_AI_BODY, timeout=60)
        s.close()
        return r.status_code
    except requests.RequestException as e:
        return f"ERR:{e}"


def _post_datalog():
    try:
        s = requests.Session()
        files = {"file": ("test.csv", io.BytesIO(CSV_BODY), "text/csv")}
        data = {"tune_blob": VALID_TUNE_BLOB, "source_hint": ""}
        r = s.post(
            f"{BASE_URL}/api/datalogs/analyze", files=files, data=data, timeout=60
        )
        s.close()
        return r.status_code
    except requests.RequestException as e:
        return f"ERR:{e}"


class TestBootSmoke:
    """Backend booted with the new core_limiter import."""

    def test_root_alive(self):
        r = requests.get(f"{BASE_URL}/api/", timeout=10)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("ok") is True
        assert body.get("service") == "F150 Tune Builder"


class TestRateLimiterWiring:
    """Confirm the @limiter.limit decorators bind to the SHARED limiter."""

    def test_ai_suggest_returns_429_in_burst(self):
        # Fire 60 concurrent requests with fresh sessions — matches the
        # iteration_8 methodology that historically yielded ~30 × 429s.
        # The K8s service appears to fan-out to ~2-3 backend replicas with
        # slowapi using an in-memory storage backend, so per-replica cap is
        # 20/hour. A 60-burst saturates all replica buckets reliably.
        with cf.ThreadPoolExecutor(max_workers=20) as ex:
            results = list(ex.map(lambda _: _post_ai(), range(60)))
        codes = [r for r in results if isinstance(r, int)]
        n429 = codes.count(429)
        n200 = codes.count(200)
        print(f"AI burst (60): 200={n200} 429={n429} other={len(codes)-n200-n429}")
        assert len(codes) >= 55, f"Too many request errors: {results}"
        # The KEY assertion: 429s must show up — proves the @limiter.limit
        # decorator binds to the SAME Limiter that SlowAPIMiddleware reads.
        assert n429 >= 5, (
            f"Expected ≥5 × 429s in 60-burst, got {n429}. "
            "Shared limiter wiring may be broken."
        )
        # Sanity: should NOT be all 422 — payload IS valid.
        assert codes.count(422) == 0, (
            f"Unexpected 422s — payload was valid: {sorted(codes)}"
        )

    def test_datalog_analyze_returns_429_in_burst(self):
        with cf.ThreadPoolExecutor(max_workers=20) as ex:
            results = list(ex.map(lambda _: _post_datalog(), range(60)))
        codes = [r for r in results if isinstance(r, int)]
        n429 = codes.count(429)
        n200 = codes.count(200)
        print(f"Datalog burst (60): 200={n200} 429={n429} other={len(codes)-n200-n429}")
        assert len(codes) >= 55, f"Too many request errors: {results}"
        assert n429 >= 5, (
            f"Expected ≥5 × 429s in 60-burst on /api/datalogs/analyze, got {n429}."
        )


class TestLegitimateCallStillWorks:
    """Sanity: a single valid POST after the bursts subside should not 500.

    NOTE: We may still be inside the rate-limit window from the burst tests
    above (in-memory bucket per replica). The acceptance criterion from the
    review request is that the legitimate body shape returns 200 or 429 —
    never 5xx — and that when it does come back 200, the documented fields
    are present.
    """

    def test_valid_ai_suggest_returns_200_or_429_never_5xx(self):
        # Try up to 5 different "fresh-IP-ish" attempts via connection
        # rotation. With per-replica buckets we just need the route to be
        # wired correctly; we accept 429 as evidence the limiter is intact.
        last = None
        for _ in range(5):
            r = requests.post(
                f"{BASE_URL}/api/ai/suggest", json=VALID_AI_BODY, timeout=60
            )
            last = r
            if r.status_code == 200:
                break
        assert last is not None
        assert last.status_code in (200, 429), (
            f"Expected 200 or 429, got {last.status_code}: {last.text[:300]}"
        )
        if last.status_code == 200:
            data = last.json()
            assert "params" in data and isinstance(data["params"], dict)
            assert "rationale" in data
            assert "tune_name" in data
            # The params dict must include keys from the engine's tunable set.
            assert len(data["params"]) > 0
