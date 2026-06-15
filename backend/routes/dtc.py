"""DTC (Diagnostic Trouble Code) lookup."""
from typing import Dict, List
from fastapi import APIRouter
from dtc_codes import lookup as dtc_lookup

router = APIRouter()


@router.get("/dtc/{code}")
async def dtc_get(code: str):
    return dtc_lookup(code)


@router.post("/dtc/lookup-batch")
async def dtc_batch(payload: Dict[str, List[str]]):
    codes = payload.get("codes", [])
    return [dtc_lookup(c) for c in codes]
