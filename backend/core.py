"""Shared core utilities for F150//TUNE backend.

After v23 SEC-001 the backend became stateless — vehicles, tunes, stock files,
and datalog history all moved to on-device IndexedDB. The MongoDB client is
still wired here so the integration test suite can spin up the app without
errors and so any future strictly-stateless cache table (e.g. AI prompt
deduplication) has a place to land — but no production route reads or
writes it.
"""
import os
from datetime import datetime, timezone
from pathlib import Path
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()
