"""Routers package for F150//TUNE backend."""
from .catalog import router as catalog_router
from .vehicles import router as vehicles_router
from .stock_files import router as stock_files_router
from .datalogs import router as datalogs_router
from .dtc import router as dtc_router
from .tunes import router as tunes_router
from .simulate import router as simulate_router
from .ai_suggest import router as ai_router
from .exports import router as exports_router
from .x4 import router as x4_router

ALL_ROUTERS = [
    catalog_router,
    vehicles_router,
    stock_files_router,
    datalogs_router,
    dtc_router,
    tunes_router,
    simulate_router,
    ai_router,
    exports_router,
    x4_router,
]
