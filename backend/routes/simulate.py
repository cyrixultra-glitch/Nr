"""Tune simulator — HP/TQ estimator + dyno curve."""
from fastapi import APIRouter, HTTPException

from models import SimulateRequest
from engines import ENGINES, estimate_gains, dyno_curve

router = APIRouter()


@router.post("/simulate")
async def simulate(req: SimulateRequest):
    if req.engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail="Unknown engine")
    gains = estimate_gains(req.engine_id, req.params, req.fuel_octane)
    curve = dyno_curve(req.engine_id, req.params, req.fuel_octane)
    return {"gains": gains, "curve": curve}
