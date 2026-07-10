"""F150//TUNE backend — thin app factory.

All endpoints live under /app/backend/routes/*. This module wires them
into a single FastAPI app and registers app-level middleware + shutdown.

The app is offline-first — server-side persistence was removed in v23 SEC-001.
The backend now exposes only the operations that legitimately need a server:
LLM access (AI tune suggestions + datalog analysis) and the read-only catalogs.
"""
import logging
import os

from fastapi import FastAPI, APIRouter
from starlette.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from core import client
from core_limiter import limiter
from routes import ALL_ROUTERS

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(title="F150 Tune Builder")
api_router = APIRouter(prefix="/api")

# ── Rate limiting ──────────────────────────────────────────────────────────
# Single shared Limiter (`core_limiter.limiter`) — the `@limiter.limit(...)`
# decorators on individual routes register against the same instance the
# middleware reads here. This avoids the "two separate limiter instances"
# fragility called out by iteration_8 security regression.
app.state.limiter = limiter
app.add_middleware(SlowAPIMiddleware)
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

for r in ALL_ROUTERS:
    api_router.include_router(r)


@api_router.get("/")
async def root():
    return {"service": "F150 Tune Builder", "ok": True}


app.include_router(api_router)

# ── CORS ───────────────────────────────────────────────────────────────────
# Explicit allowlist via env. We DO NOT use `allow_credentials=True` because:
#   (a) the app is stateless — no cookies, no Authorization headers, no auth
#   (b) wildcard + credentials is rejected by browsers and historically has
#       been a source of cross-site issues.
# Default allowlist covers the Capacitor APK's `https://localhost` origin and
# `capacitor://localhost`. Emergent preview + production domains are matched
# via CORS_ORIGIN_REGEX so deploys work without env changes.
_default_origins = ",".join([
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
])
_origins_env = os.environ.get("CORS_ORIGINS", _default_origins)
allow_origins = [o.strip() for o in _origins_env.split(",") if o.strip()]
allow_origin_regex = os.environ.get(
    "CORS_ORIGIN_REGEX",
    r"^https://([a-z0-9-]+\.)?(emergent\.host|emergentagent\.com|preview\.emergentagent\.com)$",
)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,
    allow_origins=allow_origins,
    allow_origin_regex=allow_origin_regex,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
