"""Engine specs + vehicle catalog read-only endpoints."""
from fastapi import APIRouter
from engines import ENGINES, VEHICLE_CATALOG

router = APIRouter()


@router.get("/engines")
async def list_engines():
    return list(ENGINES.values())


@router.get("/vehicle-catalog")
async def vehicle_catalog():
    return [{"id": k, **v} for k, v in VEHICLE_CATALOG.items()]
