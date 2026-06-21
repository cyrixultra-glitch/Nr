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

## Backlog
- P1: Quick-reconnect using Capacitor Preferences for last adapter (DONE in v17)
- P1: Dyno graph compare overlays
- P1: BYOK API keys for AI (let user paste their own OpenAI/Anthropic key, encrypted on-device)
- P2: Cloud sync as premium feature (push local tunes back to backend, web-app continuity)
- P2: Polish native UI affordances & Play Store metadata
- P3: Direct OBD-II ECU write capability prep / Experimental UDS flashing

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
