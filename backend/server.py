"""F150//TUNE backend — thin app factory.

All endpoints live under /app/backend/routes/*. This module wires them
into a single FastAPI app and registers app-level middleware + shutdown.
"""
import logging
import os
from fastapi import FastAPI, APIRouter
from starlette.middleware.cors import CORSMiddleware

from core import client
from routes import ALL_ROUTERS

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(title="F150 Tune Builder")
api_router = APIRouter(prefix="/api")

for r in ALL_ROUTERS:
    api_router.include_router(r)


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
