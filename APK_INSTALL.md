# F150//TUNE — Android APK Install Guide

The web app works in any modern browser, but if you have a **cheap Bluetooth Classic OBD-II adapter** (most iCar Pro, ELM327 dongles, Veepeak BT, Vgate BT 3.0, etc.), you'll need the Android app for the Live Dash — browsers cannot talk to Bluetooth Classic.

The Android app is the **same React UI** wrapped in a Capacitor shell with native Bluetooth access. Tune builder, AI suggestions, X4 guide, simulator, datalog upload, *and* a live real-time dashboard — all in one app, no extra purchases.

---

## Option 1 — Download the latest APK from GitHub Releases (recommended)

1. Open the F150//TUNE GitHub repo on your **Android phone's** browser
2. Go to **Releases** → grab the most recent `F150-TUNE-debug.apk`
3. Tap it — Android will prompt "Install unknown app". Allow Chrome to install APKs (one-time)
4. Open F150//TUNE from your app drawer
5. Pair your OBD-II adapter once in Android **Settings → Bluetooth** (PIN is usually `1234` or `0000`)
6. In F150//TUNE → Live Dash → tap **CONNECT** — your paired adapter shows up
7. Done. Real-time dashboard.

> **No GitHub releases yet?** Push a tag (e.g. `git tag v0.1.0 && git push --tags`). The GitHub Actions workflow builds the APK automatically and attaches it to the release.

---

## Option 2 — Build it yourself locally (10 min)

You need: a Mac/Linux/Windows machine with Node 20+ and Android Studio installed.

```bash
git clone <this-repo>
cd <this-repo>/frontend
yarn install
yarn build
npx cap add android        # first time only
npx cap sync android
cd android
./gradlew assembleDebug
```

APK lands at `frontend/android/app/build/outputs/apk/debug/app-debug.apk`. Sideload to your phone.

---

## Option 3 — Trigger a CI build without writing any code

1. Fork this repo on GitHub
2. Go to **Actions** → **Build Android APK** → **Run workflow**
3. Wait ~5 min
4. Download the `F150-TUNE-debug-apk` artifact from the workflow run
5. Sideload to your Android phone

The workflow is in `.github/workflows/android-apk.yml` and runs on every push to `main`.

---

## What works in the Android app vs. the web

| Feature | Web | Android App |
|---|---|---|
| Tune builder + editor | ✅ | ✅ |
| AI tune suggestions | ✅ | ✅ |
| Simulator (HP/TQ dyno) | ✅ | ✅ |
| X4 on-device guide | ✅ | ✅ |
| Export JSON / CSV / XML | ✅ | ✅ |
| Datalog upload + AI analysis | ✅ | ✅ |
| Live Dash — **BLE** adapter | ✅ Chrome on Android | ✅ |
| Live Dash — **Classic BT** adapter (cheap dongles!) | ❌ | ✅ |
| iOS support | ✅ (no Bluetooth) | ❌ |

---

## Bluetooth permissions

On first launch the app asks for:
- **Nearby devices** (Android 12+) — to scan/connect to OBD-II adapters
- **Location** (Android 11 and older) — required by Android for any Bluetooth scan
- **Bluetooth Classic** — to talk to cheap ELM327/iCar Pro dongles

These are local-only — F150//TUNE doesn't track your location or transmit Bluetooth scans anywhere.

---

## FAQ

**Q: I have an iCar Pro BLE 4.0 — do I still need the Android app?**
A: No — the web app's Live Dash works in Chrome on Android with BLE adapters. But the Android app is still nicer (no iframe issues, faster reconnect, runs full-screen).

**Q: Does the app write tunes to the ECU?**
A: Not yet. Currently it produces tune blueprints + X4 dial-in guides. Native ECU flashing is on the roadmap and requires more careful safety scaffolding before we ship it.

**Q: Will it work on iOS?**
A: Not the native version (Apple's app store rules + their Bluetooth restrictions make this hard). iOS users get the full web app minus Live Dash.
