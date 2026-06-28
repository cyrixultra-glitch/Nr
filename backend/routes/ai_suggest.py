"""AI-driven tune suggester (Claude Sonnet 4.5)."""
import asyncio
import json
import logging
import os
import uuid
from fastapi import APIRouter, HTTPException, Request
from slowapi import Limiter
from slowapi.util import get_remote_address

from models import AISuggestRequest
from engines import ENGINES, stock_params

logger = logging.getLogger(__name__)
router = APIRouter()
limiter = Limiter(key_func=get_remote_address)


@router.post("/ai/suggest")
@limiter.limit("20/hour")
async def ai_suggest(request: Request, req: AISuggestRequest):
    if req.engine_id not in ENGINES:
        raise HTTPException(status_code=400, detail="Unknown engine")

    from emergentintegrations.llm.chat import LlmChat, UserMessage

    eng = ENGINES[req.engine_id]
    param_specs_text = "\n".join(
        f"- {k} ({v.get('category','misc')}): range [{v['min']}, {v['max']}], "
        f"stock={v['stock']}, safe_max={v['safe_max']}, unit={v['unit']}"
        for k, v in eng["params"].items()
        if v["max"] != v["min"]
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
        response = await asyncio.wait_for(chat.send_message(UserMessage(text=user_prompt)), timeout=45)
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="AI service timed out (45s)")
    except Exception as e:
        logger.error(f"AI suggest failed: {e}")
        raise HTTPException(status_code=502, detail=f"AI service error: {e}")

    text = response if isinstance(response, str) else str(response)
    text = text.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.startswith("json"):
            text = text[4:]
        text = text.strip()
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start >= 0 and end > start:
            try:
                data = json.loads(text[start : end + 1])
            except Exception:
                raise HTTPException(status_code=502, detail="AI returned invalid JSON")
        else:
            raise HTTPException(status_code=502, detail="AI returned invalid JSON")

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
