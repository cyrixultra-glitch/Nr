"""Datalog CSV import + AI-driven refinement."""
import asyncio
import json
import os
import uuid
from typing import Optional
from fastapi import APIRouter, HTTPException, UploadFile, File, Form, Query

from core import db, now_iso, get_vehicle_or_404
from engines import ENGINES
from datalog_parser import parse_csv as parse_datalog_csv

router = APIRouter()


@router.post("/vehicles/{vid}/datalogs")
async def upload_datalog(vid: str, file: UploadFile = File(...), source_hint: str = Form("")):
    v = await get_vehicle_or_404(vid)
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
        "created_at": now_iso(),
    }
    await db.datalogs.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.get("/vehicles/{vid}/datalogs")
async def list_datalogs(vid: str):
    await get_vehicle_or_404(vid)
    docs = await db.datalogs.find({"vehicle_id": vid}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return docs


@router.delete("/vehicles/{vid}/datalogs/{did}")
async def delete_datalog(vid: str, did: str):
    res = await db.datalogs.delete_one({"id": did, "vehicle_id": vid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Datalog not found")
    return {"ok": True}


@router.post("/vehicles/{vid}/datalogs/{did}/analyze")
async def analyze_datalog(vid: str, did: str, tune_id: Optional[str] = Query(None)):
    v = await get_vehicle_or_404(vid)
    log = await db.datalogs.find_one({"id": did, "vehicle_id": vid}, {"_id": 0})
    if not log:
        raise HTTPException(status_code=404, detail="Datalog not found")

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
    await db.datalogs.update_one({"id": did}, {"$set": {"ai_analysis": result, "ai_analysed_at": now_iso()}})
    return result
