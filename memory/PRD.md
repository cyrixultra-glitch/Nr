# F150//TUNE — PRD

> Custom tune builder for Ford F-150 (3.5L EcoBoost, 5.0L Coyote, etc.) with offline-first Capacitor Android app + optional cloud backend for AI features.

## Original Problem Statement
Build an application to write and manage custom tunes for Ford F150s. Features:
- Simulator/calculator for parameter changes (octane, towing, performance)
- Tune management & editor (create, store, edit, version)
- AI-assisted tune suggestions ("build me a tow tune for 87 octane")
- Authentication for multi-tune accounts
- Export capabilities (JSON/CSV/XML) for SCT/HP Tuners
- Multi-vehicle Garage with VIN tracking
- Datalog analysis (SCT Livelink CSVs) for AI-refined tunes
- Live Digital Dash via OBD-II (ELM327) — including cheap Bluetooth Classic adapters
- Native Android APK built using Capacitor

## Architecture (current — v18 OfflineFirst, Feb 22 2026)

**App is now OFFLINE-FIRST**. The Native Android Capacitor app runs 90% of features entirely on-device with no network dependency. The backend exists only for AI-powered features (tune suggestions, datalog analysis) and one-time data migration.

```
/app/
├── .github/workflows/android-apk.yml      # CI/CD APK builder, injects REACT_APP_BACKEND_URL
├── backend/
│   ├── server.py                          # FastAPI factory, minimal
│   ├── engines.py, dtc_codes.py, x4_mapper.py
│   ├── routes/                            # ai_suggest, vehicles, tunes, simulate, dtc,
│   │                                      # exports, x4, datalogs, stock_files, catalog
│   └── tests/
├── frontend/
│   ├── capacitor.config.json              # CapacitorHttp.enabled=true
│   ├── src/
│   │   ├── App.js (HashRouter on native, BrowserRouter on web)
│   │   ├── index.js (boot indicator, ErrorBoundary, build tag)
│   │   ├── data/
│   │   │   ├── engines.json               # 12 engines bundled
│   │   │   ├── vehicle-catalog.json       # Ford trim/year matrix
│   │   │   └── dtc.json                   # 52 DTC codes
│   │   ├── lib/
│   │   │   ├── api.js                     # Offline-first facade — local for CRUD/sim/x4/export, net for AI
│   │   │   ├── local-db.js                # IndexedDB CRUD via idb-keyval + one-time backend migration
│   │   │   ├── simulator.js               # Pure JS HP/TQ + dyno curve (was engines.estimate_gains)
│   │   │   ├── exporters.js               # Tune JSON/CSV/XML via data: URLs
│   │   │   ├── x4-mapper.js               # SCT X4 dial-in guide + glovebox TXT
│   │   │   ├── dtc.js                     # Local DTC lookup
│   │   │   ├── download.js                # async-aware file download trigger
│   │   │   └── obd/                       # OBD transport abstraction
│   │   │       ├── index.js, base-transport.js, capacitor-env.js
│   │   │       ├── native-classic-transport.js   # Classic Bluetooth via @e-is/capacitor-bluetooth-serial
│   │   │       ├── native-ble-transport.js, web-ble-transport.js
│   │   │       ├── saved-adapter.js              # Capacitor Preferences-backed MAC cache
│   │   │       └── elm327-client.js              # ATS0-aware response parser
│   │   ├── pages/
│   │   │   ├── Dashboard, Garage, Editor, Simulator, AIBuilder, Compare,
│   │   │   ├── Dash (Live OBD with Manual MAC + Quick Reconnect),
│   │   │   └── Diagnostics (in-app network test)
│   │   └── components/
│   │       ├── ErrorBoundary (with inline RUN DIAGNOSTICS button on crash),
│   │       └── X4GuideModal, ExportModal, ...
└── memory/
    └── PRD.md (this file)
```

## Implementation History

### Iterations 1-6
MVP: full-stack tune builder with FastAPI + MongoDB + React, vehicle garage, AI tune suggestions, datalog analysis, X4 mapper, simulator, expanded engine maps.

### Iteration 7 (Feb 15) — Native Android Pivot
- Capacitor 6 + HashRouter
- OBD transport abstraction (web-ble, native-ble, native-classic)
- @e-is/capacitor-bluetooth-serial for Classic BT
- GitHub Actions APK builder
- `CapacitorHttp.enabled` for network bypass of WebView

### Iteration 8 (v12 InlineDiag, Feb 22)
- `lib/api.js` calls `CapacitorHttp.request()` directly (bypassing axios XHR)
- Diagnostics page at `/#/diag`
- Service Worker unregister on native launch

### v13–v14 InlineDiag
- Inline RUN DIAGNOSTICS button on error overlay (no React mount needed)
- Multi-transport ping (CapacitorHttp + fetch side-by-side)

### v15 NativeBT
- `bt.enable()` called unconditionally to trigger Android permission flow
- MANUAL_CONNECT panel with MAC entry + insecure RFCOMM socket option
- Native-aware help panel (no more "Chrome required" text on Android)

### v16 ColdStartRetry
- Auto-retry on 502/503/504 for transient Cloudflare origin timeouts
- Blue cold-start guidance banner on error overlay

### v17 DataParser + QuickReconnect
- `_parseResponse()` rewrite for ATS0 (spaces-off) responses — bug that left every gauge blank
- Same fix for `scanDTCs()`
- Capacitor Preferences-backed adapter cache (`lib/obd/saved-adapter.js`)
- Quick-Reconnect card + Remember-adapter checkbox

### v18 OfflineFirst (Feb 22) — CURRENT
- Pivoted to offline-first: vehicles/tunes/engines/sim/exports/dtc/x4-guide all run on-device
- IndexedDB via idb-keyval (3 stores: vehicles, tunes, meta)
- One-time backend migration on first launch
- Pure JS ports of `engines.estimate_gains`, `dyno_curve`, `exports`, `x4_mapper.build_guide`
- Static data bundled: 12 engines, 6 vehicle catalog entries, 52 DTC codes
- Only AI features still hit the backend; UI clearly indicates this
- Test agent verified: 0 /api/* calls after first launch

## Implementation log

### v22 AutoBT (Feb 22)
- `bluetooth-serial` (Glavotaner) plugin replaces `@e-is/capacitor-bluetooth-serial`
- Auto-lists bonded BT devices on Dash; active discovery of unpaired devices
- 404 added to backend retry/wakeup list

### v23 DashGauges + UDS + PlayStore (Feb 22) — CURRENT
- Live Dash expanded from 8 → **13 gauges** (Engine Load, STFT, LTFT, Timing Advance, Oil Temp added)
- New PIDs wired through `elm327-client.js` (PIDs 04, 06, 07, 0E, 5C) + DemoFeed
- Local DTC database expanded from 52 → **296** standard/Ford codes
- DTC parser count-byte fix (P0420 was being misread as P0204)
- **ECU Tools page (`/ecu`)** — UDS over CAN scaffold
  - `lib/obd/uds-client.js` — full UDS service request/response framing (0x10, 0x22, 0x27, 0x2E, 0x34/36/37, 0x3E)
  - `lib/obd/ford-pids.js` — 11-PID Ford Mode 22 catalog (knock retard, boost desired, AFR, trans temp, etc.)
  - ECU Identification readout (VIN, calibration ID, software version)
  - Live Mode 22 telemetry streaming
  - WriteDataByIdentifier dry-run frame inspector (builds but never sends flash bytes)
  - Safety gate + clear "experimental / read-only" framing
- **Play Store marketability**
  - `pages/Privacy.jsx` — in-app privacy policy
  - `pages/Terms.jsx` — in-app ToS with engine-damage liability disclaimer
  - `pages/About.jsx` — feature grid, permissions justification, OSS credits
  - `components/Onboarding.jsx` — 3-step first-run intro (welcome → hardware → agree)
  - Sidebar nav: ECU Tools + About links added
  - `/app/PLAY_STORE_LISTING.md` — listing copy, screenshot checklist, data safety form, signing instructions
  - CI workflow updated: `neverForLocation` flag on BLUETOOTH_SCAN (required for Play Store API 31+), release AAB build step

### v23.2 CI Auto-Signing (Feb 24) — CURRENT
- **Play Store-ready signed builds on every push** — `.github/workflows/android-apk.yml` now:
  - Reads 4 GitHub secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
  - Decodes the upload keystore, then signs the release AAB with `jarsigner` (SHA256withRSA / SHA-256)
  - Uses `bundletool` to extract a universal APK from the AAB, then re-aligns (`zipalign`) and signs with `apksigner` (v1+v2+v3 schemes)
  - Uploads 3 artifacts: `F150-TUNE-release-aab-unsigned` (kept for safety), `F150-TUNE-release-aab-signed` (Play Console upload), `F150-TUNE-release-apk-signed` (universal sideload APK)
  - Skips signing gracefully if secrets are missing (unsigned build still works)
  - Scrubs decoded keystore + intermediate files after signing
- **New doc:** `/app/GITHUB_SIGNING_SETUP.md` — copy-paste guide for the user to add the 4 secrets, incl. Termux base64 command, keytool alias lookup, troubleshooting, and password rotation guidance

### v23.1 Security Hardening (Feb 22)
- **SEC-001 (HIGH)** — Removed server-side persistence of user data.
  - Deleted `routes/vehicles.py`, `routes/tunes.py`, `routes/stock_files.py`, `routes/exports.py`, `routes/x4.py`
  - Rewrote `routes/datalogs.py` → single stateless `POST /api/datalogs/analyze` (file + tune_blob inline → AI → response; ZERO DB writes)
  - Stock files moved entirely to on-device IndexedDB via `local-db.js` (new `STOCK_FILE_STORE`, supports binary blobs up to 20 MB)
  - Removed `migrateOnce()` from `lib/api.js` and the legacy GET /vehicles + /tunes endpoints
- **SEC-002 (MEDIUM)** — Added slowapi rate-limiting (`20/hour` per source IP) on `/api/ai/suggest` and `/api/datalogs/analyze`
  - Single shared `Limiter` in `core_limiter.py` (Redis-ready via `RATE_LIMIT_STORAGE_URI`)
- **P3 hardening**
  - CORS: explicit allowlist via `CORS_ORIGINS` env; dropped `allow_credentials=True`
  - CSV-injection neutralization in `exporters.js` via OWASP-style `'`-prefix for `= + - @ \t \r`-leading cells
  - CI no longer publishes the debug APK as a build artifact — only the signed-able release AAB
- **Privacy.jsx is now technically accurate** without any wording changes

## Backlog
- P1: Inject `REACT_APP_DONATION_URL` once user shares BMC / Stripe / Ko-fi link
- P1: Wire Google Play Billing (`@capacitor-community/in-app-purchases`) once `f150tune.pro.unlock` SKU exists in Play Console
- P1: Direct OBD-II ECU write / experimental UDS flashing logic
- P1: BYOK API keys for AI (let user paste their own OpenAI/Anthropic key, encrypted on-device)
- P1: Dyno graph compare overlays (visually compare two tune simulations on the same chart)
- P2: "Email this log to support" button in Bluetooth error banner (pre-fill with device state + last error)
- P2: Cloud sync as premium feature (push local tunes back to backend, web-app continuity)
- P2: Componentize `Dash.jsx` (~1000 lines) — split into Gauges, ConnectionPanel, RecordPanel, DTCPanel
- P3: Ford seed/key license loader for UDS SecurityAccess (0x27) → enables real ECU writing
- P3: Rotate keystore password (currently `love1.2` — typed in plain chat, must be regenerated before public Play Store submission)

## API Surface (lib/api.js — current)
- `listEngines()` → bundled JSON
- `listVehicleCatalog()` → bundled JSON
- `listVehicles/getVehicle/createVehicle/updateVehicle/deleteVehicle` → IndexedDB
- `listTunes/getTune/createTune/updateTune/deleteTune` → IndexedDB
- `simulate(body)` → pure JS sim
- `exportUrl(id, format)` → data: URL (async)
- `x4Guide(id) / x4GuideDownloadUrl(id)` → pure JS X4 mapper (async, returns data: URL)
- `lookupDTC(code)` → bundled DTC table
- `aiSuggest(body)` → **NETWORK** (POST /api/ai/suggest)
- `listDatalogs/uploadDatalog/analyzeDatalog` → **NETWORK** (AI-backed)
- `listStockFiles/uploadStockFile/...` → **NETWORK** (binary storage)

## Test Credentials
N/A — no authentication in this app.
