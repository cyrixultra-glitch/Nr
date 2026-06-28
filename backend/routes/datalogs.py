"""Datalog AI analysis — STATELESS.

The frontend's privacy policy promises that uploaded datalogs are "kept on-device";
this module enforces that contract. We accept the CSV, parse it, hand the summary
to the LLM, and return the suggested tune. No record of the upload — including
the VIN, parsed rows, or AI response — is persisted server-side.

This is intentionally a single endpoint. The legacy "upload then later analyze"
two-step flow created server-side state (and a cross-user VIN/datalog leak)
that we deleted in v23 SEC-001.
"""
import asyncio
import json
import logging
import os
import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException, UploadFile, File, Form, Request
from slowapi import Limiter
from slowapi.util import get_remote_address

from engines import ENGINES
from datalog_parser import parse_csv as parse_datalog_csv

logger = logging.getLogger(__name__)
router = APIRouter()
limiter = Limiter(key_func=get_remote_address)


@router.post("/datalogs/analyze")
@limiter.limit("20/hour")
async def analyze_datalog(
    request: Request,
    file: UploadFile = File(...),
    tune_blob: str = Form(...),
    source_hint: str = Form(""),
):
    """Single-shot datalog analyse.

    Inputs:
      file       — the raw CSV (≤5 MB, multipart upload)
      tune_blob  — JSON of the user's current tune: {engine_id, name, goal,
                   fuel_octane, params: {...}}. Sent from the client because
                   we no longer store tunes server-side.
      source_hint — "SCT", "FORScan", etc. for the parser

    Returns the AI suggestion. Nothing is persisted.
    """
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Datalog too large (>5MB). Trim it before uploading.")
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Empty file")

    # Parse the CSV. parse_datalog_csv raises a useful error on bad input.
    try:
        parsed = parse_datalog_csv(content, source_hint=source_hint)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Datalog parse failed: {e}")

    # The client passes the current tune inline (no server-side lookup).
    try:
        target = json.loads(tune_blob)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="tune_blob must be valid JSON")
    engine_id = target.get("engine_id")
    if engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail=f"Unknown engine: {engine_id}")
    eng = ENGINES[engine_id]
    cur_params = target.get("params", {}) or {}

    param_keys = [k for k, s in eng["params"].items() if s["max"] != s["min"]]
    param_specs_text = "\n".join(
        f"- {k}: range [{s['min']}, {s['max']}], current={cur_params.get(k, s['stock'])}, safe_max={s['safe_max']}, unit={s['unit']}"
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
        f"Engine: {eng['label']}\n"
        f"Current tune: {target.get('name','(unnamed)')} (goal={target.get('goal','daily')}, octane={target.get('fuel_octane',91)})\n\n"
        f"DATALOG SUMMARY ({parsed['rows']} rows from {parsed['source_hint']}):\n"
        f"{json.dumps(parsed['summary'], indent=2)}\n\n"
        f"FLAGGED EVENTS:\n" + ("\n".join(f"  • {e}" for e in parsed["events"]) or "  (none)") + "\n\n"
        f"PARAMETER CONSTRAINTS:\n{param_specs_text}\n\n"
        "Respond with ONLY the JSON object. Include ALL listed parameters."
    )

    api_key = os.environ.get("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="EMERGENT_LLM_KEY not configured")

    from emergentintegrations.llm.chat import LlmChat, UserMessage
    chat = LlmChat(
        api_key=api_key,
        session_id=f"refine-{uuid.uuid4()}",
        system_message=system_msg,
    ).with_model("anthropic", "claude-sonnet-4-5-20250929")

    try:
        response = await asyncio.wait_for(chat.send_message(UserMessage(text=user_prompt)), timeout=45)
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="AI service timed out")
    except Exception as e:
        logger.error("analyze_datalog AI failure: %s", e)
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

    params_out = dict(cur_params)
    for k, spec in eng["params"].items():
        if k in data.get("params", {}):
            try:
                val = float(data["params"][k])
                val = max(spec["min"], min(spec["max"], val))
                params_out[k] = round(val, 2) if isinstance(spec["stock"], float) else int(val)
            except (TypeError, ValueError):
                pass

    return {
        "summary": parsed["summary"],
        "events": parsed["events"],
        "rows": parsed["rows"],
        "current_params": cur_params,
        "suggested_params": params_out,
        "rationale": data.get("rationale", ""),
        "events_addressed": data.get("events_addressed", []),
    }
