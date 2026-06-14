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
### Iteration 1 (MVP)
- 5-engine spec library with safe/max ranges per parameter (`/app/backend/engines.py`)
- Tune CRUD + 20-deep version history (`/api/tunes`)
- Real-time HP/TQ + dyno curve simulator (`/api/simulate`)
- AI tune generator with parameter clamping (`/api/ai/suggest`)
- Multi-format export endpoint (`/api/tunes/{id}/export?format=json|csv|xml`)
- Dashboard, Tune Editor (4 groups), Simulator, AI Builder (terminal UI), Compare

### Iteration 2 (Multi-vehicle / VIN-lock / Expanded params)
- **Garage** — vehicle profiles with 17-char VIN validation (no I/O/Q), year/model/trim/odometer/mods
- Vehicle catalog covers F150, F250, F350, Ranger, Bronco (8 engines total)
- Tunes can be linked to a vehicle; engine auto-locks to vehicle engine in create flows
- **VIN-stamped exports** — JSON / XML now carry `<Vehicle><VIN>...</VIN></Vehicle>` block, filename includes last 6 of VIN
- ExportModal shows green VIN_LOCKED or amber NO_VIN_LINKED banner
- Dashboard `?vehicle=<id>` filter chip, tune cards show VIN row
- **Expanded ~30 ECU params per engine, grouped by 7 categories**: spark, fuel, air (incl. **ve_table_threshold_pct = Exhaust Flow Efficiency**, VVT, MAF), boost, limiters, trans, drive
- Editor renders categories dynamically (NA engines hide BOOST; diesel shows VGT vane duty)
- AI Builder includes vehicle picker + uses dynamic schema for full 30-param generation
- PUT /api/tunes validates engine match when changing vehicle_id

### Iteration 3 (Engine Sync / Datalog AI / Stock Files / Live Dash)
- **Engine-change impact preview** — `/api/vehicles/{vid}/engine-change-impact` lists affected linked tunes; PUT vehicle returns 409 if mismatch unless `?unlink_mismatched=true` is passed
- **Datalog CSV import** — upload from FORScan / SCT Livelink / Torque Pro; backend auto-detects 13 signals (RPM, MAP, IAT, KR, AFR, MAF, TPS, STFT, LTFT, EGT, etc.), computes summary stats and flags events (knock retard > 2°, lean AFR under boost, heat soak, fuel trim drift)
- **AI datalog refinement** — `/api/vehicles/{vid}/datalogs/{did}/analyze` sends the parsed summary to Claude Sonnet 4.5, returns a refined parameter set + rationale + events_addressed; clamped to engine ranges
- **Stock-file backup tracking** — metadata-only records (filename, source tool, file kind, storage location, size, notes); file content stays on user's machine
- **Vehicle Detail page** (`/garage/:id`) — config, engine swap with preview, datalogs with analysis modal, stock files
- **Live Dash** (`/dash/:id`) — mobile/tablet-optimized digital instrument cluster:
  - Web Bluetooth ELM327 connection (Chrome Android + desktop)
  - Demo mode fallback when no adapter
  - 8 SVG arc gauges (RPM, MPH, Coolant, Boost, IAT, Throttle, MAF, Battery) with safe/warn/danger color zones
  - DTC scan + clear with internal P-code lookup table (80+ codes incl. EcoBoost & Powerstroke specifics)

### Iteration 4 (Auto-Record loop)
- **Live Dash REC button** — toggles a recording session that buffers every gauge sample with a timestamp
- On STOP → builds a TORQUE PRO-compatible CSV (header `Time,RPM(RPM),Vehicle Speed (MPH),ECT,IAT,Boost(psi),TPS(%),MAF`), uploads via `POST /api/vehicles/{vid}/datalogs`, and (if AUTO_AI_ANALYZE checkbox is on) chains directly into the Claude Sonnet 4.5 refinement pipeline
- Auto-navigates to `/garage/:id` after analysis so user sees the parsed log + refined params
- Closure-safe via `recordingRef` (toggling during an active poll loop reads the latest value)
- Closes the drive → log → AI → tune loop entirely from the phone in the truck

## Tests
- Iteration 1-3: 19/19 backend pass each round
- Iteration 4: verified end-to-end via headless browser (REC → STOP → upload → AI analyze → navigate)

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
