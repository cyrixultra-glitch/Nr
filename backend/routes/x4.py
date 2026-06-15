"""SCT X4 on-device dial-in guide endpoints."""
from fastapi import APIRouter, HTTPException
from fastapi.responses import PlainTextResponse

from core import get_tune_or_404, vehicle_for_tune
from engines import ENGINES
from x4_mapper import build_guide, guide_to_text

router = APIRouter()


@router.get("/tunes/{tune_id}/x4-guide")
async def x4_guide(tune_id: str):
    tune = await get_tune_or_404(tune_id)
    if tune["engine_id"] not in ENGINES:
        raise HTTPException(status_code=400, detail="Unknown engine on tune")
    eng = ENGINES[tune["engine_id"]]
    vehicle = await vehicle_for_tune(tune)
    guide = build_guide(tune, eng)
    return {
        "tune_id": tune_id,
        "tune_name": tune["name"],
        "engine_id": tune["engine_id"],
        "engine_label": eng["label"],
        "fuel_octane": tune["fuel_octane"],
        "goal": tune["goal"],
        "vehicle": {
            "vin": vehicle["vin"],
            "year": vehicle["year"],
            "model": vehicle["model"],
            "name": vehicle.get("name", ""),
        } if vehicle else None,
        **guide,
    }


@router.get("/tunes/{tune_id}/x4-guide/download")
async def x4_guide_download(tune_id: str):
    tune = await get_tune_or_404(tune_id)
    if tune["engine_id"] not in ENGINES:
        raise HTTPException(status_code=400, detail="Unknown engine on tune")
    eng = ENGINES[tune["engine_id"]]
    vehicle = await vehicle_for_tune(tune)
    guide = build_guide(tune, eng)
    text = guide_to_text(tune, eng, vehicle, guide)
    safe_name = tune["name"].replace(" ", "_")
    return PlainTextResponse(
        text,
        media_type="text/plain",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}_X4_Guide.txt"'},
    )
