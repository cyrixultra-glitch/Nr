"""Stock-file (.cef/.bin) backup management — binary blob upload/download + metadata."""
import base64
import hashlib
import uuid
from fastapi import APIRouter, HTTPException, UploadFile, File, Form
from fastapi.responses import Response

from core import db, now_iso, get_vehicle_or_404
from models import StockFileCreate

router = APIRouter()


@router.get("/vehicles/{vid}/stock-files")
async def list_stock_files(vid: str):
    await get_vehicle_or_404(vid)
    docs = await db.stock_files.find({"vehicle_id": vid}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return docs


@router.post("/vehicles/{vid}/stock-files")
async def create_stock_file(vid: str, payload: StockFileCreate):
    v = await get_vehicle_or_404(vid)
    now = now_iso()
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


@router.delete("/vehicles/{vid}/stock-files/{sid}")
async def delete_stock_file(vid: str, sid: str):
    res = await db.stock_files.delete_one({"id": sid, "vehicle_id": vid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Record not found")
    await db.stock_file_blobs.delete_many({"stock_file_id": sid})
    return {"ok": True}


@router.post("/vehicles/{vid}/stock-files/upload")
async def upload_stock_file(
    vid: str,
    file: UploadFile = File(...),
    source_tool: str = Form("SCT X4"),
    notes: str = Form(""),
):
    v = await get_vehicle_or_404(vid)
    content = await file.read()
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Stock file too large (>20MB)")
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Empty file")

    ext = (file.filename or "").lower().rsplit(".", 1)[-1] if "." in (file.filename or "") else "bin"
    file_kind = ext if ext in {"cef", "bin", "strategy", "hpt"} else "other"

    sid = str(uuid.uuid4())
    now = now_iso()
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
        "sha256_prefix": hashlib.sha256(content).hexdigest()[:16],
    }
    await db.stock_files.insert_one(meta)
    await db.stock_file_blobs.insert_one({
        "stock_file_id": sid,
        "content_b64": base64.b64encode(content).decode("ascii"),
        "uploaded_at": now,
    })
    meta.pop("_id", None)
    return meta


@router.get("/vehicles/{vid}/stock-files/{sid}/download")
async def download_stock_file(vid: str, sid: str):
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


@router.get("/vehicles/{vid}/stock-pull-status")
async def stock_pull_status(vid: str):
    await get_vehicle_or_404(vid)
    latest = await db.stock_files.find_one(
        {"vehicle_id": vid, "has_binary": True},
        {"_id": 0, "saved_at": 1, "filename": 1, "file_kind": 1},
        sort=[("created_at", -1)],
    )
    if latest:
        return {"has_pull": True, "saved_at": latest["saved_at"],
                "filename": latest["filename"], "file_kind": latest["file_kind"]}
    return {"has_pull": False}
