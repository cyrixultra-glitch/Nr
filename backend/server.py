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
from fastapi import FastAPI, APIRouter, HTTPException, Query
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

from engines import ENGINES, stock_params, estimate_gains, dyno_curve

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
class TuneCreate(BaseModel):
    name: str
    engine_id: str
    fuel_octane: int = 91
    goal: str = "Daily"  # Daily | Tow | Performance | Economy
    notes: str = ""
    params: Dict[str, float] = Field(default_factory=dict)


class TuneUpdate(BaseModel):
    name: Optional[str] = None
    fuel_octane: Optional[int] = None
    goal: Optional[str] = None
    notes: Optional[str] = None
    params: Optional[Dict[str, float]] = None


class Tune(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    name: str
    engine_id: str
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


# ============= Engines =============
@api_router.get("/engines")
async def list_engines():
    return list(ENGINES.values())


# ============= Tunes CRUD =============
@api_router.get("/tunes", response_model=List[Tune])
async def list_tunes():
    docs = await db.tunes.find({}, {"_id": 0}).sort("updated_at", -1).to_list(500)
    return docs


@api_router.post("/tunes", response_model=Tune)
async def create_tune(payload: TuneCreate):
    if payload.engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail=f"Unknown engine: {payload.engine_id}")
    params = payload.params or stock_params(payload.engine_id)
    now = _now()
    doc = {
        "id": str(uuid.uuid4()),
        "name": payload.name,
        "engine_id": payload.engine_id,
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
    # Save current snapshot as revision
    revision = {
        "rev_id": str(uuid.uuid4()),
        "at": _now(),
        "params": existing["params"],
        "name": existing["name"],
        "goal": existing["goal"],
        "fuel_octane": existing["fuel_octane"],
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
    param_specs_text = "\n".join(
        f"- {k}: range [{v['min']}, {v['max']}], stock={v['stock']}, safe_max={v['safe_max']}, unit={v['unit']}"
        for k, v in eng["params"].items()
    )

    system_msg = (
        "You are an expert Ford EcoBoost / Coyote ECU calibrator. You output ONLY valid JSON "
        "with the following exact schema (no markdown, no commentary):\n"
        "{\n"
        '  "params": { "spark_advance_deg": number, "boost_target_psi": number, '
        '"fuel_trim_pct": number, "wastegate_duty_pct": number, "rev_limiter_rpm": number, '
        '"speed_limiter_mph": number, "shift_firmness_pct": number, "torque_management_pct": number },\n'
        '  "rationale": "short 2-3 sentence explanation",\n'
        '  "tune_name": "creative short name for the tune"\n'
        "}\n\n"
        "Always stay within the parameter ranges supplied. For naturally-aspirated engines, "
        "leave boost_target_psi and wastegate_duty_pct at 0."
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
        response = await chat.send_message(UserMessage(text=user_prompt))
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
def _to_csv(tune: dict) -> str:
    lines = ["parameter,value,unit"]
    eng = ENGINES.get(tune["engine_id"], {})
    specs = eng.get("params", {})
    for k, v in tune["params"].items():
        unit = specs.get(k, {}).get("unit", "")
        lines.append(f"{k},{v},{unit}")
    return "\n".join(lines)


def _to_xml(tune: dict) -> str:
    eng = ENGINES.get(tune["engine_id"], {})
    specs = eng.get("params", {})
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<CustomTune format="SCT-Compatible" version="1.0">',
        f'  <Name>{tune["name"]}</Name>',
        f'  <Engine>{tune["engine_id"]}</Engine>',
        f'  <Goal>{tune["goal"]}</Goal>',
        f'  <FuelOctane>{tune["fuel_octane"]}</FuelOctane>',
        "  <Parameters>",
    ]
    for k, v in tune["params"].items():
        unit = specs.get(k, {}).get("unit", "")
        lines.append(f'    <Param name="{k}" unit="{unit}">{v}</Param>')
    lines.append("  </Parameters>")
    lines.append(f'  <Notes>{tune.get("notes","")}</Notes>')
    lines.append("</CustomTune>")
    return "\n".join(lines)


@api_router.get("/tunes/{tune_id}/export")
async def export_tune(tune_id: str, format: str = Query("json", pattern="^(json|csv|xml)$")):
    tune = await _get_tune(tune_id)
    safe_name = tune["name"].replace(" ", "_")
    if format == "csv":
        return PlainTextResponse(
            _to_csv(tune),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.csv"'},
        )
    if format == "xml":
        return Response(
            content=_to_xml(tune),
            media_type="application/xml",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.xml"'},
        )
    # JSON
    payload = {
        "format": "SCT-Compatible-JSON",
        "version": "1.0",
        "name": tune["name"],
        "engine": tune["engine_id"],
        "goal": tune["goal"],
        "fuel_octane": tune["fuel_octane"],
        "params": tune["params"],
        "notes": tune.get("notes", ""),
        "exported_at": _now(),
    }
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.json"'},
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
