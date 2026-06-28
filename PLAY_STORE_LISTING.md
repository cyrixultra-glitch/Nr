# Google Play Store Listing — F150//TUNE

Everything you need to submit the APK/AAB to Play Console. Copy/paste-ready.

---

## App identity

| Field          | Value                              |
| -------------- | ---------------------------------- |
| App name       | F150//TUNE                         |
| Package name   | com.f150tune.app                   |
| Default lang   | English (United States)            |
| Category       | Auto & Vehicles                    |
| Content rating | Everyone (no objectionable content)|
| Pricing        | Free (in-app purchases planned)    |
| App version    | 1.0.0 (versionCode 1)              |

---

## Short description (max 80 chars)

```
Offline OBD-II diagnostics + tune builder for Ford F-150. AI-assisted.
```

---

## Full description (max 4000 chars)

```
F150//TUNE is a developer-grade tune-management and OBD-II diagnostics app
built specifically for the Ford F-Series. Author tune profiles, simulate
their predicted impact, read live engine data from any Bluetooth OBD-II
adapter, and let AI suggest refinements — all without an account, all
offline-first.

★ WHAT YOU CAN DO

• Build & version tune profiles
  Spark, boost, fuel, rev limit, AFR, octane. Compare your 91-octane
  daily tune vs your 93-octane Sunday-funday tune side by side.

• Live OBD-II Dashboard
  13 simultaneous gauges over Bluetooth — RPM, MPH, coolant, IAT, boost,
  throttle, MAF, battery, engine load, short/long fuel trims, timing
  advance, oil temperature.

• Cheap adapters welcome
  Works with both Bluetooth Classic (BT 3.0) and BLE 4.0+. Tested with
  Vgate iCar Pro, OBDLink, vLinker, Veepeak, and generic ELM327 clones.

• Diagnostic Trouble Codes
  Read and clear DTCs with a 296-code Ford + SAE J2012 database. No more
  cryptic "P0420" — see "Catalyst System Efficiency Below Threshold (Bank 1)".

• AI Tune Builder
  Ask in plain English: "Build me a 87-octane tow tune for my 3.5L
  EcoBoost." Get a starting tune you can refine.

• Drive-to-Log-to-AI workflow
  Hit REC on the Live Dash, drive normally, hit STOP. The app uploads
  the datalog, runs AI analysis, and refines this vehicle's most recent
  tune automatically.

• ECU Tools (experimental)
  UDS over CAN. Reads VIN, calibration ID, software version, ECU
  hardware string. Foundation for future flash support.

• Export to your favorite flasher
  Save tunes as JSON / CSV / XML — compatible with FORScan, SCT X4
  Pro, HP Tuners VCM Editor, and TunerStudio.

★ PRIVACY-FIRST

No accounts. No tracking. No ads. Your tunes, vehicles, datalogs, and
OBD readings live on your device only. The only outbound network call
is to the AI service when you explicitly tap "Generate" — and even
then, no data is retained server-side.

★ COMPATIBLE VEHICLES

Optimized for 2009-2020 Ford F-150 (gen 12 & 13):
• 3.5L EcoBoost V6 (twin-turbo, all variants including Raptor)
• 2.7L EcoBoost V6
• 5.0L Coyote V8 (gen 1, 2, 3)
• 3.5L Hi-Output (Raptor 2017+)

Many features work on other Ford F-Series, Mustangs, Explorers, and
F-250/350 6.7L Power Stroke trucks.

★ DISCLAIMER

Engine tuning carries real risk. Misconfigured tunes can damage your
engine, void your warranty, or make a vehicle illegal to operate on
public roads. F150//TUNE is a tool — you are the operator. Tune at your
own risk.
```

---

## Required graphics

| Asset                  | Size          | Status                |
| ---------------------- | ------------- | --------------------- |
| App icon               | 512 × 512 PNG | ✅ DONE — `/app/play_store_assets/app_icon_512.png` |
| Feature graphic        | 1024 × 500    | ✅ DONE — `/app/play_store_assets/feature_graphic_1024x500.png` |
| Phone screenshots (≥2) | 1080 × 1920+  | ✅ DONE — see `/app/play_store_screenshots/` |
| 7" tablet (optional)   | 1200 × 1920   | Optional              |
| 10" tablet (optional)  | 1800 × 2560   | Optional              |
| Promo video            | YouTube URL   | Optional              |

### Regenerating graphic assets

```bash
# Generates app_icon_512.png + feature_graphic_1024x500.png via Gemini Nano Banana:
/root/.venv/bin/python /app/scripts/generate_play_store_assets.py
```

The CI workflow (`.github/workflows/android-apk.yml`) automatically pulls
`frontend/public/icons/icon-512.png` into Android's mipmap buckets at build time,
so the APK ships with the same icon you see in the Play Store listing.

### Generating screenshots

```bash
# Captures all 7 phone screenshots, 1080×1920, dev chrome stripped:
/opt/plugins-venv/bin/python /app/scripts/capture_play_store_screenshots.py

# Or against a different deployment:
BASE_URL=https://your-deployed-host python /app/scripts/capture_play_store_screenshots.py
```

The script:
- Hides the `#emergent-badge` and `#_f150_boot_indicator` dev overlays
- Pre-seeds localStorage so the onboarding modal & ECU safety gate are skipped
- Auto-starts DEMO mode on Live Dash + ECU Tools so gauges show real data
- Outputs to `/app/play_store_screenshots/0[1-7]-*.png`

### Screenshot checklist (capture all in DEMO mode for clean data)

1. Dashboard with 4+ tune cards
2. Tune Editor with parameter sliders
3. Live Dash showing 13 gauges streaming
4. AI Builder mid-generation
5. ECU Tools — UDS readout with VIN + calibration ID
6. Compare page — two tunes overlayed
7. About page (showcases legal + permissions transparency)

---

## Required policy links

| Field          | URL                                    |
| -------------- | -------------------------------------- |
| Privacy policy | `https://<your-host>/privacy` (in-app and external)  |
| Terms          | `https://<your-host>/terms`            |
| Support email  | `support@f150tune.app`                 |
| Website        | `https://f150tune.app`                 |

Note: Google requires the privacy policy to be a public URL too, not just in-app.
Mirror `/app/frontend/src/pages/Privacy.jsx` content onto your marketing site.

---

## Permissions justification (data safety form)

| Permission                | Why                                              |
| ------------------------- | ------------------------------------------------ |
| `BLUETOOTH_CONNECT`       | Connect to user's OBD-II adapter                 |
| `BLUETOOTH_SCAN`          | Discover available OBD-II adapters               |
| `ACCESS_FINE_LOCATION`    | Android <= 11 BT scan only (gated by maxSdkVersion=30 in manifest) |
| `INTERNET`                | AI tune generation requests (opt-in)             |

We declare `usesPermissionFlags="neverForLocation"` on `BLUETOOTH_SCAN` so
Google understands we don't use BT to derive location.

### Data safety form answers

- **Does your app collect or share user data?** Yes — when user explicitly invokes AI Builder, prompt text is sent to LLM provider; not retained.
- **Personal info:** None.
- **Location:** No.
- **Financial info:** No.
- **Health & fitness:** No.
- **Messages:** No.
- **Photos & videos:** No.
- **Audio files:** No.
- **Files & docs:** Datalogs created by the app, kept on-device; only sent to backend when user requests AI analysis.
- **App activity:** No.
- **App info & performance:** No (no crash reporting SDK).
- **Device or other IDs:** No.
- **Data encrypted in transit:** Yes (HTTPS).
- **Users can request data deletion:** Yes — uninstall removes everything.

---

## Build artifacts produced by CI

| File                       | Purpose                                  |
| -------------------------- | ---------------------------------------- |
| `app-debug.apk`            | Sideload / internal testing              |
| `app-release.aab`          | Play Store upload (NEEDS SIGNING)        |

### Signing the release AAB locally

```bash
# One-time: generate an upload keystore
keytool -genkey -v -keystore f150tune-upload.jks -keyalg RSA \
  -keysize 2048 -validity 10000 -alias f150tune

# Build + sign
cd frontend/android
./gradlew bundleRelease
jarsigner -verbose -sigalg SHA256withRSA -digestalg SHA-256 \
  -keystore ../../f150tune-upload.jks \
  app/build/outputs/bundle/release/app-release.aab f150tune

# Upload the signed .aab to Play Console → Internal Testing → Create new release
```

---

## Pre-launch checklist

- [ ] Bump `versionCode` and `versionName` in `android/app/build.gradle`
- [ ] App icon resized for all density buckets
- [ ] At least 2 phone screenshots captured
- [ ] Privacy policy hosted at a public URL (in addition to in-app)
- [ ] Test the signed AAB on a real Android device (`bundletool install-apks`)
- [ ] Data safety form filled in
- [ ] Internal-testing track populated with 1+ tester
- [ ] Review the app under low connectivity (airplane mode) — confirm core flows still work
