"""Shared core utilities for F150//TUNE backend.

Houses the singleton MongoDB client + helpers re-used across route modules.
"""
import os
from datetime import datetime, timezone
from pathlib import Path
from dotenv import load_dotenv
from fastapi import HTTPException
from motor.motor_asyncio import AsyncIOMotorClient

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def get_tune_or_404(tune_id: str) -> dict:
    doc = await db.tunes.find_one({"id": tune_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Tune not found")
    return doc


async def get_vehicle_or_404(vid: str) -> dict:
    doc = await db.vehicles.find_one({"id": vid}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Vehicle not found")
    return doc


async def vehicle_for_tune(tune: dict):
    if not tune.get("vehicle_id"):
        return None
    return await db.vehicles.find_one({"id": tune["vehicle_id"]}, {"_id": 0})


def validate_vin(vin: str) -> str:
    vin = vin.strip().upper().replace(" ", "")
    if len(vin) != 17:
        raise HTTPException(status_code=400, detail="VIN must be 17 characters")
    if any(c in vin for c in "IOQ"):
        raise HTTPException(status_code=400, detail="VIN cannot contain I, O, or Q")
    return vin
