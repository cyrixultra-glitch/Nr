"""Tune CRUD + revisions."""
import uuid
from typing import List, Optional
from fastapi import APIRouter, HTTPException, Query

from core import db, now_iso, get_tune_or_404
from models import Tune, TuneCreate, TuneUpdate
from engines import ENGINES, stock_params

router = APIRouter()


@router.get("/tunes", response_model=List[Tune])
async def list_tunes(vehicle_id: Optional[str] = Query(None)):
    q = {"vehicle_id": vehicle_id} if vehicle_id else {}
    docs = await db.tunes.find(q, {"_id": 0}).sort("updated_at", -1).to_list(500)
    return docs


@router.post("/tunes", response_model=Tune)
async def create_tune(payload: TuneCreate):
    if payload.engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail=f"Unknown engine: {payload.engine_id}")
    if payload.vehicle_id:
        v = await db.vehicles.find_one({"id": payload.vehicle_id}, {"_id": 0})
        if not v:
            raise HTTPException(status_code=404, detail="Vehicle not found")
        if v["engine_id"] != payload.engine_id:
            raise HTTPException(status_code=400, detail="Engine does not match vehicle engine")
    params = payload.params or stock_params(payload.engine_id)
    now = now_iso()
    doc = {
        "id": str(uuid.uuid4()),
        "name": payload.name,
        "engine_id": payload.engine_id,
        "vehicle_id": payload.vehicle_id,
        "fuel_octane": payload.fuel_octane,
        "goal": payload.goal,
        "notes": payload.notes,
        "params": params,
        "revisions": [],
        "created_at": now,
        "updated_at": now,
    }
    await db.tunes.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.get("/tunes/{tune_id}", response_model=Tune)
async def get_tune(tune_id: str):
    return await get_tune_or_404(tune_id)


@router.put("/tunes/{tune_id}", response_model=Tune)
async def update_tune(tune_id: str, payload: TuneUpdate):
    existing = await get_tune_or_404(tune_id)
    if payload.vehicle_id is not None and payload.vehicle_id != "":
        v = await db.vehicles.find_one({"id": payload.vehicle_id}, {"_id": 0})
        if not v:
            raise HTTPException(status_code=404, detail="Vehicle not found")
        if v["engine_id"] != existing["engine_id"]:
            raise HTTPException(status_code=400, detail="Vehicle engine does not match tune engine")
    revision = {
        "rev_id": str(uuid.uuid4()),
        "at": now_iso(),
        "params": existing["params"],
        "name": existing["name"],
        "goal": existing["goal"],
        "fuel_octane": existing["fuel_octane"],
        "notes": existing.get("notes", ""),
    }
    updates = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    updates["updated_at"] = now_iso()
    revisions = existing.get("revisions", [])
    revisions.insert(0, revision)
    updates["revisions"] = revisions[:20]

    await db.tunes.update_one({"id": tune_id}, {"$set": updates})
    return await get_tune_or_404(tune_id)


@router.delete("/tunes/{tune_id}")
async def delete_tune(tune_id: str):
    res = await db.tunes.delete_one({"id": tune_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Tune not found")
    return {"ok": True}
