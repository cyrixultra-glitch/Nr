# F150//TUNE — Custom Tune Builder for 2016 F150

## Original Problem Statement
> Build me a app that I can use to write and flash custom tunes to my 2016 f150

## User Choices (clarified via ask_human)
- Scope: BOTH tune management/editor + simulator/calculator
- Engines: 3.5L EcoBoost, 2.7L EcoBoost, 5.0L Coyote V8, 3.5L NA, 5.4L Triton
- AI assistance: YES — Claude Sonnet 4.5 (`claude-sonnet-4-5-20250929`)
- Auth: NONE — single-user dashboard with MongoDB persistence
- Export: JSON / CSV / XML (SCT/HP Tuners compatible)

## Architecture
- **Backend**: FastAPI + Motor (MongoDB) + emergentintegrations (Claude 4.5)
- **Frontend**: React 19 + Tailwind + Shadcn UI + Recharts + Radix Slider
- **Theme**: Dark tactical motorsport (MoTeC/AEM-inspired), JetBrains Mono for data, Chivo display, cyan #06B6D4 accents

## What's Implemented (Feb 2026)
- 5-engine spec library with safe/max ranges per parameter (`/app/backend/engines.py`)
- Tune CRUD + 20-deep version history (`/api/tunes`)
- Real-time HP/TQ + dyno curve simulator (`/api/simulate`)
- AI tune generator with parameter clamping (`/api/ai/suggest`)
- Multi-format export endpoint (`/api/tunes/{id}/export?format=json|csv|xml`)
- Dashboard (list/create/delete/export)
- Tune Editor (4 param groups · live simulation · revisions · warnings)
- Simulator (engine + octane + 4 scenario presets · Recharts dyno curve)
- AI Builder (terminal-style UI · prompt suggestions · save→editor)
- Compare (side-by-side delta table)

## Tests
- Backend pytest: 19/19 pass at `/app/backend/tests/backend_test.py`
- Frontend: all flows verified by testing agent (iteration_1.json)

## User Personas
- F150 owner / weekend tuner who wants to draft parameters before paying a calibrator
- Enthusiast who flashes via SCT X4 / HP Tuners MPVI and needs a profile manager

## P1 Backlog (after first review)
- XML-escape user input in export
- Add `asyncio.wait_for(30s)` around AI call
- Notes snapshot inside each revision (full diff)
- Datalog import (CSV from SCT Livelink) → tune suggestions
- Multi-vehicle profiles (other Ford trucks)
- Marketplace: share tune profiles with other users
