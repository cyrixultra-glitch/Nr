"""Vehicles / Garage CRUD."""
import uuid
from typing import List
from fastapi import APIRouter, HTTPException, Query

from core import db, now_iso, get_vehicle_or_404, validate_vin
from models import Vehicle, VehicleCreate, VehicleUpdate
from engines import ENGINES, VEHICLE_CATALOG

router = APIRouter()


@router.get("/vehicles", response_model=List[Vehicle])
async def list_vehicles():
    docs = await db.vehicles.find({}, {"_id": 0}).sort("updated_at", -1).to_list(200)
    return docs


@router.post("/vehicles", response_model=Vehicle)
async def create_vehicle(payload: VehicleCreate):
    if payload.engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail=f"Unknown engine: {payload.engine_id}")
    if payload.model not in VEHICLE_CATALOG:
        raise HTTPException(status_code=400, detail=f"Unknown model: {payload.model}")
    if payload.engine_id not in VEHICLE_CATALOG[payload.model]["engines"]:
        raise HTTPException(status_code=400, detail=f"{payload.engine_id} not available on {payload.model}")
    vin = validate_vin(payload.vin)
    now = now_iso()
    doc = {
        "id": str(uuid.uuid4()),
        "name": payload.name,
        "vin": vin,
        "year": payload.year,
        "model": payload.model,
        "trim": payload.trim,
        "engine_id": payload.engine_id,
        "modifications": payload.modifications,
        "odometer_mi": payload.odometer_mi,
        "notes": payload.notes,
        "created_at": now,
        "updated_at": now,
    }
    await db.vehicles.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.get("/vehicles/{vid}", response_model=Vehicle)
async def get_vehicle(vid: str):
    return await get_vehicle_or_404(vid)


@router.get("/vehicles/{vid}/engine-change-impact")
async def engine_change_impact(vid: str, new_engine_id: str = Query(...)):
    v = await get_vehicle_or_404(vid)
    if new_engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail="Unknown engine")
    if v["engine_id"] == new_engine_id:
        return {"affected": [], "current_engine": v["engine_id"], "new_engine": new_engine_id}
    if v["model"] in VEHICLE_CATALOG and new_engine_id not in VEHICLE_CATALOG[v["model"]]["engines"]:
        raise HTTPException(status_code=400, detail=f"{new_engine_id} not available on {v['model']}")
    tunes = await db.tunes.find({"vehicle_id": vid}, {"_id": 0, "id": 1, "name": 1, "engine_id": 1}).to_list(500)
    return {
        "current_engine": v["engine_id"],
        "new_engine": new_engine_id,
        "affected": [{"id": t["id"], "name": t["name"], "engine_id": t["engine_id"]} for t in tunes],
    }


@router.put("/vehicles/{vid}", response_model=Vehicle)
async def update_vehicle(vid: str, payload: VehicleUpdate, unlink_mismatched: bool = Query(False)):
    existing = await get_vehicle_or_404(vid)
    updates = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    if "vin" in updates:
        updates["vin"] = validate_vin(updates["vin"])
    if "model" in updates and updates["model"] not in VEHICLE_CATALOG:
        raise HTTPException(status_code=400, detail=f"Unknown model: {updates['model']}")
    if "engine_id" in updates:
        if updates["engine_id"] not in ENGINES:
            raise HTTPException(status_code=400, detail=f"Unknown engine: {updates['engine_id']}")
        model = updates.get("model", existing["model"])
        if model in VEHICLE_CATALOG and updates["engine_id"] not in VEHICLE_CATALOG[model]["engines"]:
            raise HTTPException(status_code=400, detail=f"{updates['engine_id']} not available on {model}")
        if updates["engine_id"] != existing["engine_id"]:
            mismatched = await db.tunes.find(
                {"vehicle_id": vid, "engine_id": {"$ne": updates["engine_id"]}}, {"_id": 0, "id": 1, "name": 1}
            ).to_list(500)
            if mismatched and not unlink_mismatched:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "error": "engine_mismatch_block",
                        "message": f"{len(mismatched)} tune(s) linked to this vehicle use the old engine. Resend with ?unlink_mismatched=true to unlink them.",
                        "affected": mismatched,
                    },
                )
            if mismatched and unlink_mismatched:
                await db.tunes.update_many(
                    {"vehicle_id": vid, "engine_id": {"$ne": updates["engine_id"]}},
                    {"$set": {"vehicle_id": None}},
                )
    updates["updated_at"] = now_iso()
    await db.vehicles.update_one({"id": vid}, {"$set": updates})
    return await get_vehicle_or_404(vid)


@router.delete("/vehicles/{vid}")
async def delete_vehicle(vid: str):
    res = await db.vehicles.delete_one({"id": vid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Vehicle not found")
    await db.tunes.update_many({"vehicle_id": vid}, {"$set": {"vehicle_id": None}})
    sf_ids = [s["id"] async for s in db.stock_files.find({"vehicle_id": vid}, {"id": 1})]
    await db.datalogs.delete_many({"vehicle_id": vid})
    await db.stock_files.delete_many({"vehicle_id": vid})
    if sf_ids:
        await db.stock_file_blobs.delete_many({"stock_file_id": {"$in": sf_ids}})
    return {"ok": True}
