"""Routers package for F150//TUNE backend.

The app is offline-first — vehicles, tunes, stock-files, datalog history,
and exports all live in the on-device IndexedDB. The backend exposes ONLY
the operations that legitimately need a server (LLM access + the read-only
catalogs the APK doesn't ship a copy of).
"""
from .catalog import router as catalog_router
from .datalogs import router as datalogs_router
from .dtc import router as dtc_router
from .simulate import router as simulate_router
from .ai_suggest import router as ai_router
from .payments import router as payments_router

ALL_ROUTERS = [
    catalog_router,
    datalogs_router,
    dtc_router,
    simulate_router,
    ai_router,
    payments_router,
]
