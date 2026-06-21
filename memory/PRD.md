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

### Iteration 5 (X4 On-Device Adjustment Guide — FREE tune path) — Feb 15, 2026
- New endpoint `GET /api/tunes/{id}/x4-guide` translates a tune blueprint into the SCT X4's `Custom Options` menu inputs — no custom tuner / no .cef compilation fees required
- Recommends the right canned SCT preset (87/91/93 Performance or Tow) to load on the X4 BEFORE applying adjustments
- Per-param mapping in `/app/backend/x4_mapper.py` for ~12 X4-supported params (Timing Adjust, Rev/Speed Limiter, Fan ON/OFF temps, Shift Firmness, WOT Shift Point, TC Lockup, Torque Mgmt, Pedal Map, Cold Idle, Throttle Booster)
- Params NOT exposed by the X4 (boost target, AFR, VE, VVT, MAF, cam timing, etc.) are clearly flagged in an `unsupported[]` array with reasons — so user knows exactly what they're giving up by not using a paid Advantage III dealer
- Glovebox-ready printable TXT download via `GET /api/tunes/{id}/x4-guide/download` with STEP 0 / DIAL-IN STEPS / CAN'T-BE-SET / FINAL STEP sections
- Frontend: new `X4GuideModal.jsx` (preset card, summary strip, category-grouped step cards, unsupported list, download CTA) opened from the ExportModal via the highlighted "X4 ON-DEVICE GUIDE · FREE" button
- 11/11 pytest backend tests pass (`/app/backend/tests/test_x4_guide.py`)
- Bug fix: `in_range` check now uses converted X4 value for remapped scales (e.g. throttle response 100% → Level 3) instead of comparing the raw % against the X4's level 1-5 range

### Iteration 6 (Refactor + PWA + Expanded Engines) — Feb 15, 2026
- **server.py refactor**: monolithic 945-line file → thin 41-line app factory + 10 router modules under `/app/backend/routes/` (catalog, vehicles, stock_files, datalogs, dtc, tunes, simulate, ai_suggest, exports, x4). Shared core/models extracted. All 30 existing tests + 32 new pass without behavior changes.
- **4 new engines** (12 total): 5.0L Coyote Gen-3 (Port+DI 460hp), 7.3L Godzilla V8 gas (Super Duty 430hp pushrod), 3.0L Powerstroke V6 diesel (F-150), 5.2L Predator V8 supercharged (GT500 760hp). Added MUSTANG to vehicle catalog with [Coyote, Coyote Gen-3, Predator, 2.3L EB].
- **8 new ECU params**: idle_timing_deg, knock_retard_threshold_deg (spark) · afr_cruise_target, afr_high_boost_enrich_pct, dfco_rpm (fuel) · ve_low_rpm_pct, ve_high_rpm_pct, vvt_aggression_pct (air). Editor renders them dynamically; estimate_gains() now factors VE zones + VVT aggression into HP curve; X4 mapper flags them as preset-only.
- **PWA install** for Live Dash:
  - `/manifest.json` (name, theme #06B6D4, standalone display, 3 SVG icons 192/512/maskable, app shortcuts)
  - `/service-worker.js` with shell cache + API runtime cache (cache-first for shell, network-first w/ offline fallback for /api)
  - `usePWAInstall.js` hook captures `beforeinstallprompt`
  - `PWAInstallButton` component (native install path + iOS Safari "Add to Home Screen" instructions fallback)
  - Button rendered in sidebar Layout + Live Dash header
  - SW gated behind NODE_ENV=production or REACT_APP_ENABLE_SW=true
- Tests: **62/62 pytest** (30 existing + 32 new in test_iteration5.py). UI verified: MUSTANG → Predator selectable in Garage; Editor renders all new params.

### Iteration 7 (Native Android Pivot — Capacitor) — Feb 15, 2026
- **Major architectural pivot**: F150//TUNE now ships as both a web app AND a native Android app via Capacitor 6, in response to user feedback that browser Web Bluetooth couldn't talk to their cheap Bluetooth Classic iCar Pro adapter.
- **OBD2 transport abstraction** (`/app/frontend/src/lib/obd/`):
  - `transport.js` — factory that picks the right transport for the current runtime
  - `web-ble-transport.js` — Web Bluetooth (BLE-only, in-browser)
  - `native-classic-transport.js` — **Bluetooth Classic SPP via `@e-is/capacitor-bluetooth-serial`** — this is the magic that lets cheap dongles work
  - `native-ble-transport.js` — Native BLE via `@capacitor-community/bluetooth-le`
  - `elm327-client.js` — protocol-only ELM327 client (init, PID reads, DTC scan/clear) consumes any transport
  - `capacitor-env.js` — detects native vs web runtime
- **Legacy `elm327.js` becomes a thin shim** that proxies to the new abstraction, so the existing `Dash.jsx` and other callers work unchanged
- **`capacitor.config.ts`** at `/app/frontend/capacitor.config.ts` — appId `com.f150tune.app`, name "F150//TUNE", android theme color #0A0A0B
- **GitHub Actions APK build pipeline** (`.github/workflows/android-apk.yml`):
  - Runs on every push to main + every tag push
  - Patches AndroidManifest with BLUETOOTH + BLUETOOTH_CONNECT + BLUETOOTH_SCAN + ACCESS_FINE_LOCATION permissions
  - Outputs `app-debug.apk` as a workflow artifact; tags create GitHub Releases automatically
- **`/app/APK_INSTALL.md`** — end-user installation guide (Releases / local Gradle build / CI workflow_dispatch / iOS limitations)
- Iframe banner on web Live Dash now points users to the Android app as an alternative path
- `npx cap add android` is run inside the CI workflow (keeps `android/` out of the repo for cleanliness; can be committed later for custom native code)


### Iteration 8 (Direct CapacitorHttp transport + on-device diagnostics) — Feb 22, 2026
- **Root cause hypothesis for the persistent native 404**: the implicit `CapacitorHttp.enabled=true` XHR-patch isn't actually intercepting axios on the user's Android WebView (or a stale PWA service worker was sitting in the request path). Either way the request was reaching the network in a state Cloudflare didn't recognise → 404.
- **Fix**: `/app/frontend/src/lib/api.js` now branches at module load — on native Capacitor it builds requests through `CapacitorHttp.request()` directly (no axios in the pipeline at all); on the web it keeps the existing axios path. Multipart uploads on native fall back to `fetch` since CapacitorHttp doesn't reliably serialize FormData on Android.
- **Diagnostics page** at `/#/diag` (`/app/frontend/src/pages/Diagnostics.jsx`) — does NOT depend on the app's data layer; pings `/api/engines`, `/api/vehicles`, `/api/tunes` with BOTH CapacitorHttp AND fetch, shows status / timing / body preview / response headers. Reachable even when Dashboard crashes (link added to the startup error overlay).
- **Belt-and-suspenders**: on native launch we now `getRegistrations().forEach(unregister)` any leftover PWA service worker.
- Build tag bumped to `BUILD_v12_Diag_2026-02-22` so we can verify the right APK is installed.

## P1 Backlog (after first review)
- Tag v0.1.0 + verify GitHub Actions produces a working APK end-to-end
- ECU write capability via UDS Mode 2E / ForScan-style As-Built configuration changes
- Dyno graph compare overlays
- Saved-adapter quick-reconnect (Capacitor Preferences API)
- Marketplace: share tune profiles + X4 guides
- iOS native shell (Capacitor iOS) — limited Bluetooth but tune builder works

