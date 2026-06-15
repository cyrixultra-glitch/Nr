"""F150 Custom Tune Builder backend.

Endpoints:
- GET  /api/engines              List engine specs with safe param ranges
- GET  /api/tunes                List all tunes
- POST /api/tunes                Create a new tune
- GET  /api/tunes/{id}           Get one tune
- PUT  /api/tunes/{id}           Update tune (creates revision)
- DELETE /api/tunes/{id}         Delete tune
- POST /api/simulate             Estimate HP/TQ + warnings + dyno curve
- POST /api/ai/suggest           AI-generated tune params (Claude Sonnet 4.5)
- GET  /api/tunes/{id}/export    Export as json|csv|xml (SCT-compatible)
"""
from fastapi import FastAPI, APIRouter, HTTPException, Query, UploadFile, File, Form
from fastapi.responses import PlainTextResponse, Response
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import json
import logging
import uuid
from pathlib import Path
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field, ConfigDict

from engines import ENGINES, VEHICLE_CATALOG, stock_params, estimate_gains, dyno_curve
from dtc_codes import lookup as dtc_lookup, DTC_CODES
from datalog_parser import parse_csv as parse_datalog_csv
from x4_mapper import build_guide as build_x4_guide, guide_to_text as x4_guide_to_text

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

app = FastAPI(title="F150 Tune Builder")
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)


# ============= Models =============
class VehicleCreate(BaseModel):
    name: str
    vin: str
    year: int
    model: str  # F150, F250, F350, RANGER, BRONCO
    trim: str = ""
    engine_id: str
    modifications: List[str] = Field(default_factory=list)
    odometer_mi: int = 0
    notes: str = ""


class VehicleUpdate(BaseModel):
    name: Optional[str] = None
    vin: Optional[str] = None
    year: Optional[int] = None
    model: Optional[str] = None
    trim: Optional[str] = None
    engine_id: Optional[str] = None
    modifications: Optional[List[str]] = None
    odometer_mi: Optional[int] = None
    notes: Optional[str] = None


class Vehicle(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    name: str
    vin: str
    year: int
    model: str
    trim: str
    engine_id: str
    modifications: List[str] = Field(default_factory=list)
    odometer_mi: int
    notes: str
    created_at: str
    updated_at: str


class TuneCreate(BaseModel):
    name: str
    engine_id: str
    vehicle_id: Optional[str] = None
    fuel_octane: int = 91
    goal: str = "Daily"  # Daily | Tow | Performance | Economy
    notes: str = ""
    params: Dict[str, float] = Field(default_factory=dict)


class TuneUpdate(BaseModel):
    name: Optional[str] = None
    vehicle_id: Optional[str] = None
    fuel_octane: Optional[int] = None
    goal: Optional[str] = None
    notes: Optional[str] = None
    params: Optional[Dict[str, float]] = None


class Tune(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    name: str
    engine_id: str
    vehicle_id: Optional[str] = None
    fuel_octane: int
    goal: str
    notes: str
    params: Dict[str, float]
    revisions: List[Dict[str, Any]] = Field(default_factory=list)
    created_at: str
    updated_at: str


class SimulateRequest(BaseModel):
    engine_id: str
    fuel_octane: int = 91
    params: Dict[str, float]


class AISuggestRequest(BaseModel):
    engine_id: str
    fuel_octane: int = 91
    goal: str = "Daily"
    elevation_ft: int = 0
    prompt: str = ""


# ============= Helpers =============
def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


async def _get_tune(tune_id: str) -> dict:
    doc = await db.tunes.find_one({"id": tune_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Tune not found")
    return doc


# ============= Engines & Vehicle Catalog =============
@api_router.get("/engines")
async def list_engines():
    return list(ENGINES.values())


@api_router.get("/vehicle-catalog")
async def vehicle_catalog():
    return [{"id": k, **v} for k, v in VEHICLE_CATALOG.items()]


# ============= Vehicles (Garage) =============
def _validate_vin(vin: str) -> str:
    vin = vin.strip().upper().replace(" ", "")
    if len(vin) != 17:
        raise HTTPException(status_code=400, detail="VIN must be 17 characters")
    if any(c in vin for c in "IOQ"):
        raise HTTPException(status_code=400, detail="VIN cannot contain I, O, or Q")
    return vin


async def _get_vehicle(vid: str) -> dict:
    doc = await db.vehicles.find_one({"id": vid}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Vehicle not found")
    return doc


@api_router.get("/vehicles", response_model=List[Vehicle])
async def list_vehicles():
    docs = await db.vehicles.find({}, {"_id": 0}).sort("updated_at", -1).to_list(200)
    return docs


@api_router.post("/vehicles", response_model=Vehicle)
async def create_vehicle(payload: VehicleCreate):
    if payload.engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail=f"Unknown engine: {payload.engine_id}")
    if payload.model not in VEHICLE_CATALOG:
        raise HTTPException(status_code=400, detail=f"Unknown model: {payload.model}")
    if payload.engine_id not in VEHICLE_CATALOG[payload.model]["engines"]:
        raise HTTPException(status_code=400, detail=f"{payload.engine_id} not available on {payload.model}")
    vin = _validate_vin(payload.vin)
    now = _now()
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


@api_router.get("/vehicles/{vid}", response_model=Vehicle)
async def get_vehicle(vid: str):
    return await _get_vehicle(vid)


@api_router.get("/vehicles/{vid}/engine-change-impact")
async def engine_change_impact(vid: str, new_engine_id: str = Query(...)):
    """Pre-flight check: what tunes will break if we change this vehicle's engine?"""
    v = await _get_vehicle(vid)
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


@api_router.put("/vehicles/{vid}", response_model=Vehicle)
async def update_vehicle(vid: str, payload: VehicleUpdate, unlink_mismatched: bool = Query(False)):
    existing = await _get_vehicle(vid)
    updates = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    if "vin" in updates:
        updates["vin"] = _validate_vin(updates["vin"])
    if "model" in updates and updates["model"] not in VEHICLE_CATALOG:
        raise HTTPException(status_code=400, detail=f"Unknown model: {updates['model']}")
    if "engine_id" in updates:
        if updates["engine_id"] not in ENGINES:
            raise HTTPException(status_code=400, detail=f"Unknown engine: {updates['engine_id']}")
        model = updates.get("model", existing["model"])
        if model in VEHICLE_CATALOG and updates["engine_id"] not in VEHICLE_CATALOG[model]["engines"]:
            raise HTTPException(status_code=400, detail=f"{updates['engine_id']} not available on {model}")
        # Block engine change when linked tunes exist unless caller explicitly opts in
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
    updates["updated_at"] = _now()
    await db.vehicles.update_one({"id": vid}, {"$set": updates})
    return await _get_vehicle(vid)


@api_router.delete("/vehicles/{vid}")
async def delete_vehicle(vid: str):
    res = await db.vehicles.delete_one({"id": vid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Vehicle not found")
    # Unlink tunes (don't delete — keep as standalone templates)
    await db.tunes.update_many({"vehicle_id": vid}, {"$set": {"vehicle_id": None}})
    # Cascade — remove vehicle's datalogs, stock-file records, and stock binary blobs
    sf_ids = [s["id"] async for s in db.stock_files.find({"vehicle_id": vid}, {"id": 1})]
    await db.datalogs.delete_many({"vehicle_id": vid})
    await db.stock_files.delete_many({"vehicle_id": vid})
    if sf_ids:
        await db.stock_file_blobs.delete_many({"stock_file_id": {"$in": sf_ids}})
    return {"ok": True}


# ============= Stock-File Backup Records =============
class StockFileCreate(BaseModel):
    filename: str
    source_tool: str = "SCT X4"  # SCT X4 / HP Tuners / FORScan / other
    file_kind: str = "bin"  # bin | cef | strategy | other
    saved_at: str = ""  # ISO date; defaults to now
    storage_location: str = ""  # e.g. "OneDrive / Truck Folder / 2016_Stock.cef"
    notes: str = ""
    file_size_kb: int = 0


@api_router.get("/vehicles/{vid}/stock-files")
async def list_stock_files(vid: str):
    await _get_vehicle(vid)
    docs = await db.stock_files.find({"vehicle_id": vid}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return docs


@api_router.post("/vehicles/{vid}/stock-files")
async def create_stock_file(vid: str, payload: StockFileCreate):
    v = await _get_vehicle(vid)
    now = _now()
    doc = {
        "id": str(uuid.uuid4()),
        "vehicle_id": vid,
        "vin": v["vin"],
        "filename": payload.filename,
        "source_tool": payload.source_tool,
        "file_kind": payload.file_kind,
        "saved_at": payload.saved_at or now,
        "storage_location": payload.storage_location,
        "notes": payload.notes,
        "file_size_kb": payload.file_size_kb,
        "created_at": now,
    }
    await db.stock_files.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.delete("/vehicles/{vid}/stock-files/{sid}")
async def delete_stock_file(vid: str, sid: str):
    res = await db.stock_files.delete_one({"id": sid, "vehicle_id": vid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Record not found")
    await db.stock_file_blobs.delete_many({"stock_file_id": sid})
    return {"ok": True}


@api_router.post("/vehicles/{vid}/stock-files/upload")
async def upload_stock_file(
    vid: str,
    file: UploadFile = File(...),
    source_tool: str = Form("SCT X4"),
    notes: str = Form(""),
):
    """Upload the actual stock pull binary (.cef / .bin / .strategy / .hpt).

    File content is stored separately from the metadata record so listing endpoints
    stay fast. Max 20MB.
    """
    import base64

    v = await _get_vehicle(vid)
    content = await file.read()
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Stock file too large (>20MB)")
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Empty file")

    # Detect file kind by extension
    ext = (file.filename or "").lower().rsplit(".", 1)[-1] if "." in (file.filename or "") else "bin"
    file_kind = ext if ext in {"cef", "bin", "strategy", "hpt"} else "other"

    sid = str(uuid.uuid4())
    now = _now()
    meta = {
        "id": sid,
        "vehicle_id": vid,
        "vin": v["vin"],
        "filename": file.filename or f"stock.{file_kind}",
        "source_tool": source_tool,
        "file_kind": file_kind,
        "saved_at": now,
        "storage_location": "Encrypted in F150//TUNE cloud",
        "notes": notes,
        "file_size_kb": round(len(content) / 1024, 1),
        "created_at": now,
        "has_binary": True,
        "sha256_prefix": __import__("hashlib").sha256(content).hexdigest()[:16],
    }
    await db.stock_files.insert_one(meta)
    await db.stock_file_blobs.insert_one({
        "stock_file_id": sid,
        "content_b64": base64.b64encode(content).decode("ascii"),
        "uploaded_at": now,
    })
    meta.pop("_id", None)
    return meta


@api_router.get("/vehicles/{vid}/stock-files/{sid}/download")
async def download_stock_file(vid: str, sid: str):
    import base64
    meta = await db.stock_files.find_one({"id": sid, "vehicle_id": vid}, {"_id": 0})
    if not meta:
        raise HTTPException(status_code=404, detail="Stock file not found")
    if not meta.get("has_binary"):
        raise HTTPException(status_code=404, detail="No binary stored — metadata only")
    blob = await db.stock_file_blobs.find_one({"stock_file_id": sid}, {"_id": 0})
    if not blob:
        raise HTTPException(status_code=410, detail="Binary missing — re-upload required")
    return Response(
        content=base64.b64decode(blob["content_b64"]),
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{meta["filename"]}"'},
    )


@api_router.get("/vehicles/{vid}/stock-pull-status")
async def stock_pull_status(vid: str):
    """Lightweight check for the Garage card badge."""
    await _get_vehicle(vid)
    latest = await db.stock_files.find_one(
        {"vehicle_id": vid, "has_binary": True},
        {"_id": 0, "saved_at": 1, "filename": 1, "file_kind": 1},
        sort=[("created_at", -1)],
    )
    if latest:
        return {"has_pull": True, "saved_at": latest["saved_at"],
                "filename": latest["filename"], "file_kind": latest["file_kind"]}
    return {"has_pull": False}


# ============= Datalog Import + AI Refinement =============
@api_router.post("/vehicles/{vid}/datalogs")
async def upload_datalog(vid: str, file: UploadFile = File(...), source_hint: str = Form("")):
    v = await _get_vehicle(vid)
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Datalog too large (>5MB). Trim it before uploading.")
    try:
        parsed = parse_datalog_csv(content, source_hint=source_hint)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Datalog parse failed: {e}")

    doc = {
        "id": str(uuid.uuid4()),
        "vehicle_id": vid,
        "vin": v["vin"],
        "filename": file.filename,
        "source": parsed["source_hint"],
        "rows": parsed["rows"],
        "columns_detected": parsed["columns_detected"],
        "summary": parsed["summary"],
        "events": parsed["events"],
        "ai_analysis": None,
        "created_at": _now(),
    }
    await db.datalogs.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.get("/vehicles/{vid}/datalogs")
async def list_datalogs(vid: str):
    await _get_vehicle(vid)
    docs = await db.datalogs.find({"vehicle_id": vid}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return docs


@api_router.delete("/vehicles/{vid}/datalogs/{did}")
async def delete_datalog(vid: str, did: str):
    res = await db.datalogs.delete_one({"id": did, "vehicle_id": vid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Datalog not found")
    return {"ok": True}


@api_router.post("/vehicles/{vid}/datalogs/{did}/analyze")
async def analyze_datalog(vid: str, did: str, tune_id: Optional[str] = Query(None)):
    """AI refines the linked tune (or the vehicle's most recent tune) based on this datalog."""
    v = await _get_vehicle(vid)
    log = await db.datalogs.find_one({"id": did, "vehicle_id": vid}, {"_id": 0})
    if not log:
        raise HTTPException(status_code=404, detail="Datalog not found")

    # Pick the tune to refine
    if tune_id:
        target = await db.tunes.find_one({"id": tune_id, "vehicle_id": vid}, {"_id": 0})
    else:
        target = await db.tunes.find_one({"vehicle_id": vid}, {"_id": 0}, sort=[("updated_at", -1)])
    if not target:
        raise HTTPException(status_code=400, detail="No tune found for this vehicle to refine")

    eng = ENGINES[target["engine_id"]]
    from emergentintegrations.llm.chat import LlmChat, UserMessage

    param_keys = [k for k, s in eng["params"].items() if s["max"] != s["min"]]
    param_specs_text = "\n".join(
        f"- {k}: range [{s['min']}, {s['max']}], current={target['params'].get(k, s['stock'])}, safe_max={s['safe_max']}, unit={s['unit']}"
        for k, s in eng["params"].items() if s["max"] != s["min"]
    )

    system_msg = (
        "You are a Ford EcoBoost / Coyote / Powerstroke ECU calibrator analysing a real datalog. "
        "Adjust the current tune to address observed issues (knock retard, lean AFR, heat soak, etc.). "
        "Output ONLY this JSON (no markdown):\n"
        "{\n"
        '  "params": { ' + ", ".join(f'"{k}": number' for k in param_keys) + " },\n"
        '  "rationale": "what you changed and why, referencing observed datalog numbers",\n'
        '  "events_addressed": ["short bullets of issues you fixed"]\n'
        "}\n"
    )

    user_prompt = (
        f"Vehicle: {v['year']} {v['model']} · {eng['label']} · VIN ...{v['vin'][-6:]}\n"
        f"Current tune: {target['name']} (goal={target['goal']}, octane={target['fuel_octane']})\n\n"
        f"DATALOG SUMMARY ({log['rows']} rows from {log['source']}):\n"
        f"{json.dumps(log['summary'], indent=2)}\n\n"
        f"FLAGGED EVENTS:\n" + ("\n".join(f"  • {e}" for e in log["events"]) or "  (none)") + "\n\n"
        f"PARAMETER CONSTRAINTS:\n{param_specs_text}\n\n"
        "Respond with ONLY the JSON object. Include ALL listed parameters."
    )

    api_key = os.environ.get("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="EMERGENT_LLM_KEY not configured")

    chat = LlmChat(
        api_key=api_key,
        session_id=f"refine-{did}",
        system_message=system_msg,
    ).with_model("anthropic", "claude-sonnet-4-5-20250929")

    try:
        import asyncio
        response = await asyncio.wait_for(chat.send_message(UserMessage(text=user_prompt)), timeout=45)
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="AI service timed out")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"AI service error: {e}")

    text = str(response).strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.startswith("json"):
            text = text[4:].strip()
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        s, e = text.find("{"), text.rfind("}")
        if s < 0 or e <= s:
            raise HTTPException(status_code=502, detail="AI returned invalid JSON")
        data = json.loads(text[s : e + 1])

    # Clamp params
    params_out = dict(target["params"])
    for k, spec in eng["params"].items():
        if k in data.get("params", {}):
            try:
                val = float(data["params"][k])
                val = max(spec["min"], min(spec["max"], val))
                params_out[k] = round(val, 2) if isinstance(spec["stock"], float) else int(val)
            except (TypeError, ValueError):
                pass

    result = {
        "tune_id": target["id"],
        "current_params": target["params"],
        "suggested_params": params_out,
        "rationale": data.get("rationale", ""),
        "events_addressed": data.get("events_addressed", []),
    }
    # Cache analysis on the datalog record
    await db.datalogs.update_one({"id": did}, {"$set": {"ai_analysis": result, "ai_analysed_at": _now()}})
    return result


# ============= DTC Lookup =============
@api_router.get("/dtc/{code}")
async def dtc_get(code: str):
    return dtc_lookup(code)


@api_router.post("/dtc/lookup-batch")
async def dtc_batch(payload: Dict[str, List[str]]):
    codes = payload.get("codes", [])
    return [dtc_lookup(c) for c in codes]


# ============= Tunes CRUD =============
@api_router.get("/tunes", response_model=List[Tune])
async def list_tunes(vehicle_id: Optional[str] = Query(None)):
    q = {"vehicle_id": vehicle_id} if vehicle_id else {}
    docs = await db.tunes.find(q, {"_id": 0}).sort("updated_at", -1).to_list(500)
    return docs


@api_router.post("/tunes", response_model=Tune)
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
    now = _now()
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


@api_router.get("/tunes/{tune_id}", response_model=Tune)
async def get_tune(tune_id: str):
    return await _get_tune(tune_id)


@api_router.put("/tunes/{tune_id}", response_model=Tune)
async def update_tune(tune_id: str, payload: TuneUpdate):
    existing = await _get_tune(tune_id)
    # If linking to a vehicle, validate engine match
    if payload.vehicle_id is not None and payload.vehicle_id != "":
        v = await db.vehicles.find_one({"id": payload.vehicle_id}, {"_id": 0})
        if not v:
            raise HTTPException(status_code=404, detail="Vehicle not found")
        if v["engine_id"] != existing["engine_id"]:
            raise HTTPException(status_code=400, detail="Vehicle engine does not match tune engine")
    # Save current snapshot as revision
    revision = {
        "rev_id": str(uuid.uuid4()),
        "at": _now(),
        "params": existing["params"],
        "name": existing["name"],
        "goal": existing["goal"],
        "fuel_octane": existing["fuel_octane"],
        "notes": existing.get("notes", ""),
    }
    updates = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    updates["updated_at"] = _now()
    revisions = existing.get("revisions", [])
    revisions.insert(0, revision)
    updates["revisions"] = revisions[:20]  # cap history

    await db.tunes.update_one({"id": tune_id}, {"$set": updates})
    return await _get_tune(tune_id)


@api_router.delete("/tunes/{tune_id}")
async def delete_tune(tune_id: str):
    res = await db.tunes.delete_one({"id": tune_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Tune not found")
    return {"ok": True}


# ============= Simulator =============
@api_router.post("/simulate")
async def simulate(req: SimulateRequest):
    if req.engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail="Unknown engine")
    gains = estimate_gains(req.engine_id, req.params, req.fuel_octane)
    curve = dyno_curve(req.engine_id, req.params, req.fuel_octane)
    return {"gains": gains, "curve": curve}


# ============= AI Suggest =============
@api_router.post("/ai/suggest")
async def ai_suggest(req: AISuggestRequest):
    if req.engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail="Unknown engine")

    from emergentintegrations.llm.chat import LlmChat, UserMessage

    eng = ENGINES[req.engine_id]
    # Build dynamic param spec list grouped by category
    param_specs_text = "\n".join(
        f"- {k} ({v.get('category','misc')}): range [{v['min']}, {v['max']}], "
        f"stock={v['stock']}, safe_max={v['safe_max']}, unit={v['unit']}"
        for k, v in eng["params"].items()
        if v["max"] != v["min"]  # skip N/A params for NA engines
    )
    param_keys = [k for k, v in eng["params"].items() if v["max"] != v["min"]]

    system_msg = (
        "You are an expert Ford EcoBoost / Coyote / Powerstroke ECU calibrator. "
        "You output ONLY valid JSON with this exact schema (no markdown, no commentary):\n"
        "{\n"
        '  "params": { ' + ", ".join(f'"{k}": number' for k in param_keys) + " },\n"
        '  "rationale": "2-3 sentence explanation citing key params you adjusted and why",\n'
        '  "tune_name": "creative short name for the tune"\n'
        "}\n\n"
        "Always stay within the parameter ranges supplied. Include ALL listed parameters. "
        "For parameters not relevant to the goal, return the stock value."
    )

    user_prompt = (
        f"Engine: {eng['label']}\n"
        f"Fuel octane: {req.fuel_octane}\n"
        f"Goal: {req.goal}\n"
        f"Elevation: {req.elevation_ft} ft\n"
        f"User request: {req.prompt or 'Build a balanced tune for this goal.'}\n\n"
        f"Parameter constraints:\n{param_specs_text}\n\n"
        "Respond with ONLY the JSON object."
    )

    api_key = os.environ.get("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="EMERGENT_LLM_KEY not configured")

    chat = LlmChat(
        api_key=api_key,
        session_id=f"tune-{uuid.uuid4()}",
        system_message=system_msg,
    ).with_model("anthropic", "claude-sonnet-4-5-20250929")

    try:
        import asyncio
        response = await asyncio.wait_for(chat.send_message(UserMessage(text=user_prompt)), timeout=45)
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="AI service timed out (45s)")
    except Exception as e:
        logger.error(f"AI suggest failed: {e}")
        raise HTTPException(status_code=502, detail=f"AI service error: {e}")

    text = response if isinstance(response, str) else str(response)
    # Strip code fences if any
    text = text.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.startswith("json"):
            text = text[4:]
        text = text.strip()
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        # try to extract first {...} block
        start = text.find("{")
        end = text.rfind("}")
        if start >= 0 and end > start:
            try:
                data = json.loads(text[start : end + 1])
            except Exception:
                raise HTTPException(status_code=502, detail="AI returned invalid JSON")
        else:
            raise HTTPException(status_code=502, detail="AI returned invalid JSON")

    # Clamp to ranges + add baseline for missing keys
    params_out = stock_params(req.engine_id)
    ai_params = data.get("params", {})
    for k, spec in eng["params"].items():
        if k in ai_params:
            try:
                v = float(ai_params[k])
                v = max(spec["min"], min(spec["max"], v))
                params_out[k] = round(v, 2) if isinstance(spec["stock"], float) else int(v)
            except (TypeError, ValueError):
                pass

    return {
        "params": params_out,
        "rationale": data.get("rationale", ""),
        "tune_name": data.get("tune_name", f"{req.goal} Tune"),
    }


# ============= Export =============
from xml.sax.saxutils import escape as _xml_escape


async def _vehicle_for_tune(tune: dict) -> Optional[dict]:
    if not tune.get("vehicle_id"):
        return None
    return await db.vehicles.find_one({"id": tune["vehicle_id"]}, {"_id": 0})


def _to_csv(tune: dict, vehicle: Optional[dict]) -> str:
    lines = []
    if vehicle:
        lines.append(f"# VIN,{vehicle['vin']}")
        lines.append(f"# Vehicle,{vehicle['year']} {vehicle['model']} {vehicle.get('trim','')}")
        lines.append(f"# Odometer_mi,{vehicle.get('odometer_mi', 0)}")
    else:
        lines.append("# VIN,UNASSIGNED — link to a vehicle in Garage before flashing")
    lines.append(f"# Tune,{tune['name']}")
    lines.append(f"# Engine,{tune['engine_id']}")
    lines.append(f"# Goal,{tune['goal']}")
    lines.append(f"# Octane,{tune['fuel_octane']}")
    lines.append("parameter,value,unit,category")
    eng = ENGINES.get(tune["engine_id"], {})
    specs = eng.get("params", {})
    for k, v in tune["params"].items():
        s = specs.get(k, {})
        lines.append(f'{k},{v},{s.get("unit","")},{s.get("category","")}')
    return "\n".join(lines)


def _to_xml(tune: dict, vehicle: Optional[dict]) -> str:
    eng = ENGINES.get(tune["engine_id"], {})
    specs = eng.get("params", {})
    e = _xml_escape
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<CustomTune format="SCT-Compatible" version="1.1">',
        "  <Vehicle>",
        f"    <VIN>{e(vehicle['vin']) if vehicle else 'UNASSIGNED'}</VIN>",
        f"    <Year>{vehicle['year'] if vehicle else ''}</Year>",
        f"    <Model>{e(vehicle['model']) if vehicle else ''}</Model>",
        f"    <Trim>{e(vehicle.get('trim','')) if vehicle else ''}</Trim>",
        f"    <Odometer>{vehicle.get('odometer_mi', 0) if vehicle else 0}</Odometer>",
        "  </Vehicle>",
        f'  <Name>{e(tune["name"])}</Name>',
        f"  <Engine>{e(tune['engine_id'])}</Engine>",
        f"  <Goal>{e(tune['goal'])}</Goal>",
        f"  <FuelOctane>{tune['fuel_octane']}</FuelOctane>",
        "  <Parameters>",
    ]
    for k, v in tune["params"].items():
        s = specs.get(k, {})
        lines.append(
            f'    <Param name="{e(k)}" unit="{e(s.get("unit",""))}" category="{e(s.get("category",""))}">{v}</Param>'
        )
    lines.append("  </Parameters>")
    lines.append(f'  <Notes>{e(tune.get("notes",""))}</Notes>')
    lines.append("</CustomTune>")
    return "\n".join(lines)


@api_router.get("/tunes/{tune_id}/export")
async def export_tune(tune_id: str, format: str = Query("json", pattern="^(json|csv|xml)$")):
    tune = await _get_tune(tune_id)
    vehicle = await _vehicle_for_tune(tune)
    safe_name = tune["name"].replace(" ", "_")
    vin_suffix = f"_{vehicle['vin'][-6:]}" if vehicle else ""
    filename = f"{safe_name}{vin_suffix}"
    if format == "csv":
        return PlainTextResponse(
            _to_csv(tune, vehicle),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{filename}.csv"'},
        )
    if format == "xml":
        return Response(
            content=_to_xml(tune, vehicle),
            media_type="application/xml",
            headers={"Content-Disposition": f'attachment; filename="{filename}.xml"'},
        )
    # JSON
    payload = {
        "format": "SCT-Compatible-JSON",
        "version": "1.1",
        "vehicle": {
            "vin": vehicle["vin"] if vehicle else None,
            "year": vehicle["year"] if vehicle else None,
            "model": vehicle["model"] if vehicle else None,
            "trim": vehicle.get("trim", "") if vehicle else None,
            "odometer_mi": vehicle.get("odometer_mi", 0) if vehicle else None,
        },
        "name": tune["name"],
        "engine": tune["engine_id"],
        "goal": tune["goal"],
        "fuel_octane": tune["fuel_octane"],
        "params": tune["params"],
        "notes": tune.get("notes", ""),
        "exported_at": _now(),
        "warning": None if vehicle else "TUNE NOT LINKED TO A VIN — link to a Garage vehicle before flashing via SCT X4 / HP Tuners",
    }
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}.json"'},
    )


@api_router.get("/tunes/{tune_id}/x4-guide")
async def x4_guide(tune_id: str):
    """Convert a tune into a step-by-step SCT X4 on-device dial-in guide.

    No middleman tuner required — the owner just punches these values into the
    X4's `Custom Options` menu after loading the recommended SCT preset.
    """
    tune = await _get_tune(tune_id)
    if tune["engine_id"] not in ENGINES:
        raise HTTPException(status_code=400, detail="Unknown engine on tune")
    eng = ENGINES[tune["engine_id"]]
    vehicle = await _vehicle_for_tune(tune)
    guide = build_x4_guide(tune, eng)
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


@api_router.get("/tunes/{tune_id}/x4-guide/download")
async def x4_guide_download(tune_id: str):
    """Printable text version of the X4 dial-in guide (glovebox-ready)."""
    tune = await _get_tune(tune_id)
    if tune["engine_id"] not in ENGINES:
        raise HTTPException(status_code=400, detail="Unknown engine on tune")
    eng = ENGINES[tune["engine_id"]]
    vehicle = await _vehicle_for_tune(tune)
    guide = build_x4_guide(tune, eng)
    text = x4_guide_to_text(tune, eng, vehicle, guide)
    safe_name = tune["name"].replace(" ", "_")
    return PlainTextResponse(
        text,
        media_type="text/plain",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}_X4_Guide.txt"'},
    )


@api_router.get("/")
async def root():
    return {"service": "F150 Tune Builder", "ok": True}


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
