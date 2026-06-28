"""DTC (Diagnostic Trouble Code) lookup."""
from typing import Dict, List
from fastapi import APIRouter, HTTPException
from dtc_codes import lookup as dtc_lookup

router = APIRouter()

# SEC-001 v23.2 hardening: cap the batch request size so an anonymous
# attacker can't iterate the entire DTC catalog or pin a CPU with a
# pathological list.
_MAX_BATCH = 100


@router.get("/dtc/{code}")
async def dtc_get(code: str):
    return dtc_lookup(code)


@router.post("/dtc/lookup-batch")
async def dtc_batch(payload: Dict[str, List[str]]):
    codes = payload.get("codes", [])
    if not isinstance(codes, list):
        raise HTTPException(status_code=400, detail="codes must be a list of strings")
    if len(codes) > _MAX_BATCH:
        raise HTTPException(status_code=413, detail=f"Too many codes (max {_MAX_BATCH})")
    return [dtc_lookup(c) for c in codes if isinstance(c, str) and len(c) <= 8]
