import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { api } from "../lib/api";
import { ELM327, DemoFeed, isWebBluetoothSupported, bluetoothUnsupportedReason, isInIframe, kphToMph, cToF, kpaToPsi } from "../lib/elm327";
import { rememberAdapter, recallAdapter, forgetAdapter } from "../lib/obd/saved-adapter";
import { listPairedBluetoothDevices, discoverUnpairedBluetoothDevices } from "../lib/obd";
import Gauge from "../components/Gauge";
import { Button } from "../components/ui/button";
import { Bluetooth, Activity, PowerOff, Search, AlertTriangle, ArrowLeft, ScanLine, Smartphone, Trash2, Circle, Square, Sparkles, ExternalLink, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import PWAInstallButton from "../components/PWAInstallButton";
import BluetoothDiagnostic from "../components/BluetoothDiagnostic";
import * as localDb from "../lib/local-db";

const REC_CSV_HEADER = "Time,RPM(RPM),Vehicle Speed (MPH),ECT,IAT,Boost(psi),TPS(%),MAF";

function buildRecCsv(samples) {
  const rows = samples.map((s) =>
    [s.t, s.rpm ?? "", s.speed ?? "", s.coolant ?? "", s.iat ?? "", s.boost ?? "", s.tps ?? "", s.maf ?? ""].join(",")
  );
  return REC_CSV_HEADER + "\n" + rows.join("\n");
}

/**
 * v23.6 fix: pattern-match the BT error message to a one-line user-facing
 * hint. This is the difference between "Permission denied" (cryptic) and
 * "Tap Android Settings → Apps → F150//TUNE → Permissions → enable Nearby
 * Devices" (actionable). Keeps users out of the support inbox.
 */
function hintForBtError(msg) {
  const m = String(msg || "").toLowerCase();
  if (m.includes("permission") || m.includes("denied")) {
    return "Open Android Settings → Apps → F150//TUNE → Permissions → enable Nearby Devices and Location. Then re-open the app.";
  }
  if (m.includes("not enabled") || m.includes("turn on") || m.includes("disabled")) {
    return "Bluetooth is off on this phone. Pull down the quick-settings shade and tap Bluetooth on.";
  }
  if (m.includes("not paired") || m.includes("not bonded") || m.includes("no device")) {
    return "Pair the OBD-II adapter from Android Settings → Bluetooth first (PIN is usually 1234 or 0000), then come back here.";
  }
  if (m.includes("timeout") || m.includes("timed out")) {
    return "Adapter didn't respond. Make sure the truck's ignition is in ACC or RUN. Unplug the adapter for 10s and re-plug.";
  }
  if (m.includes("unable to connect") || m.includes("socket") || m.includes("rfcomm")) {
    return "Adapter refused the connection. Another phone may already be paired — disconnect it, then retry.";
  }
  if (m.includes("plugin") || m.includes("native")) {
    return "The Capacitor Bluetooth plugin isn't loaded. This usually means the APK was sideloaded mid-build — rebuild via 'Save to GitHub' → Actions → download the latest AAB/APK.";
  }
  return null;
}

/**
 * Opens the Android app-info screen so the user can grant Nearby Devices
 * permission with one tap instead of hunting through settings. Uses the
 * Capacitor App plugin if available, falls back to a manual instruction toast.
 */
async function openAppSettings() {
  try {
    // Prefer the App plugin's opener when available (Capacitor 6+)
    const capMod = await import("@capacitor/app").catch(() => null);
    // Some plugin builds expose openSettings, others don't.
    if (capMod?.App?.openSettings) {
      await capMod.App.openSettings();
      return;
    }
  } catch (err) {
    console.warn("[dash] openAppSettings via @capacitor/app failed:", err?.message);
  }
  // Fallback: intent URL that Android understands directly.
  try {
    const pkg = "com.f150tune.app";
    window.location.href = `intent://settings#Intent;action=android.settings.APPLICATION_DETAILS_SETTINGS;data=package:${pkg};end`;
  } catch (err) {
    toast.error("Open Android Settings → Apps → F150//TUNE → Permissions → Nearby devices → Allow.");
  }
}

export default function Dash() {
  const { id: vehicleId } = useParams();
  const nav = useNavigate();
  const [vehicle, setVehicle] = useState(null);
  const [mode, setMode] = useState("idle"); // idle | demo | bluetooth | connecting
  const [adapterName, setAdapterName] = useState("");
  const feedRef = useRef(null);
  const [data, setData] = useState({});
  const [dtcs, setDtcs] = useState(null);
  const [scanning, setScanning] = useState(false);
  const stopRef = useRef(false);

  // Recording state
  const [recording, setRecording] = useState(false);
  const recordingRef = useRef(false);
  const [recCount, setRecCount] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [autoAnalyze, setAutoAnalyze] = useState(true);
  const recBufferRef = useRef([]);
  const recStartRef = useRef(0);

  // Bluetooth connection log (visible while connecting / on error)
  const [btLog, setBtLog] = useState([]);
  const [showBtHelp, setShowBtHelp] = useState(false);
  // v23.6 fix: persistent connect-failure error block. The old code only
  // fired a toast which on a moving truck is impossible to read in 4s.
  // This sticks the failure reason + log on-screen until the user retries.
  const [connectError, setConnectError] = useState(null);
  // Manual MAC entry (for adapters that don't appear in active discovery)
  const [manualMac, setManualMac] = useState("");
  const [manualInsecure, setManualInsecure] = useState(false);
  const [rememberMac, setRememberMac] = useState(true);
  const [savedAdapter, setSavedAdapter] = useState(null);
  // Paired Bluetooth devices (Android only)
  const [pairedDevices, setPairedDevices] = useState(null);  // null = not loaded, [] = loaded but empty
  const [scanInProgress, setScanInProgress] = useState(false);
  const [scanError, setScanError] = useState(null);

  // On mount, pre-fill the manual MAC from the last successful adapter
  // AND auto-load paired Bluetooth devices on native so the user just taps to connect.
  useEffect(() => {
    let active = true;
    recallAdapter()
      .then((a) => {
        if (!active || !a) return;
        setSavedAdapter(a);
        setManualMac(a.address);
        setManualInsecure(!!a.insecure);
      })
      .catch((err) => console.warn("recallAdapter failed (non-fatal):", err));
    // Auto-enumerate paired devices on native.
    const isNative = (() => { try { return !!window.Capacitor?.isNativePlatform?.(); } catch { return false; } })();
    if (isNative) {
      listPairedBluetoothDevices()
        .then((devs) => { if (active) setPairedDevices(devs || []); })
        .catch((err) => {
          if (!active) return;
          console.warn("[dash] listPairedBluetoothDevices failed:", err);
          setScanError(err?.message || "Couldn't list paired devices");
          setPairedDevices([]);
        });
    }
    return () => { active = false; };
  }, []);

  const refreshPaired = async () => {
    setScanError(null);
    setPairedDevices(null);
    try {
      const devs = await listPairedBluetoothDevices();
      setPairedDevices(devs || []);
    } catch (err) {
      setScanError(err?.message || "Failed to list paired devices");
      setPairedDevices([]);
    }
  };

  const scanNearby = async () => {
    setScanInProgress(true);
    setScanError(null);
    try {
      // Start with empty list, accumulate via callback
      const found = [];
      await discoverUnpairedBluetoothDevices((d) => {
        if (!found.some((x) => x.address === d.address)) found.push(d);
      });
      // After scan completes, refresh paired list (newly-paired devices show up here)
      const paired = await listPairedBluetoothDevices();
      const merged = [...paired];
      for (const d of found) {
        if (!merged.some((x) => x.address === d.address)) merged.push({ ...d, unpaired: true });
      }
      setPairedDevices(merged);
    } catch (err) {
      setScanError(err?.message || "Scan failed");
    } finally {
      setScanInProgress(false);
    }
  };

  useEffect(() => {
    if (vehicleId) api.getVehicle(vehicleId).then(setVehicle).catch(() => toast.error("Vehicle not found"));
    return () => {
      stopRef.current = true;
      try {
        feedRef.current?.disconnect?.();
      } catch (err) {
        console.warn("Cleanup disconnect error:", err);
      }
    };
  }, [vehicleId]);

  const start = async (kind, btOpts = {}) => {
    setMode("connecting");
    stopRef.current = false;
    setBtLog([]);
    setConnectError(null);
    try {
      if (kind === "bluetooth") {
        if (!isWebBluetoothSupported()) {
          toast.error(bluetoothUnsupportedReason());
          setShowBtHelp(true);
          setMode("idle"); return;
        }
        const elm = new ELM327();
        elm.setLogger((entry) => setBtLog((prev) => [...prev.slice(-29), entry]));
        const info = await elm.connect({ address: btOpts.address, insecure: btOpts.insecure });
        feedRef.current = elm;
        setAdapterName(info?.name || "ELM327");
        toast.success(`Connected: ${info?.name || "ELM327"}`);
        // Cache MAC for next launch (only if user opted in OR they reused a saved one)
        if (btOpts.address && (rememberMac || savedAdapter?.address === btOpts.address)) {
          rememberAdapter({ address: btOpts.address, name: info?.name, insecure: !!btOpts.insecure })
            .then((a) => setSavedAdapter(a || { address: btOpts.address, name: info?.name, insecure: !!btOpts.insecure }))
            .catch(() => {});
        }
      } else {
        feedRef.current = new DemoFeed();
        setAdapterName("DEMO_MODE");
      }
      setMode(kind);
      pollLoop();
    } catch (e) {
      console.error("Bluetooth connect failed:", e);
      const msg = e?.message || String(e) || "Connection failed";
      // Stick the failure on-screen so the user can read it AND screenshot
      // it for support. Includes the last few BT log lines for context.
      setConnectError({
        message: msg,
        hint: hintForBtError(msg),
        when: new Date().toLocaleTimeString(),
      });
      toast.error(msg);
      setShowBtHelp(true);
      setMode("idle");
    }
  };

  const stop = async () => {
    stopRef.current = true;
    recordingRef.current = false;
    setRecording(false);
    recBufferRef.current = [];
    setRecCount(0);
    try {
      await feedRef.current?.disconnect?.();
    } catch (err) {
      console.warn("Disconnect error:", err);
    }
    feedRef.current = null;
    setMode("idle");
    setAdapterName("");
    setData({});
  };

  const pollLoop = async () => {
    while (!stopRef.current && feedRef.current) {
      try {
        if (feedRef.current.tick) feedRef.current.tick();
        // ELM327 is half-duplex serial — read one PID at a time.
        // The queue inside _send() also enforces this, but explicit
        // sequential awaits here make the intent obvious and let each
        // read fail independently without blocking the others.
        const rpm      = await safe(() => feedRef.current.readRPM());
        const speedK   = await safe(() => feedRef.current.readSpeedKph());
        const coolantC = await safe(() => feedRef.current.readCoolantC());
        const iatC     = await safe(() => feedRef.current.readIATC());
        const tps      = await safe(() => feedRef.current.readTPS());
        const mafGs    = await safe(() => feedRef.current.readMAFgs());
        const mapK     = await safe(() => feedRef.current.readMAPkpa());
        const batV     = await safe(() => feedRef.current.readBatteryV());
        // ── Extended telemetry (v23) ─────────────────────────────────────
        const engineLoad = await safe(() => feedRef.current.readEngineLoad());
        const stft       = await safe(() => feedRef.current.readSTFT());
        const ltft       = await safe(() => feedRef.current.readLTFT());
        const timing     = await safe(() => feedRef.current.readTimingAdv());
        const oilTempC   = await safe(() => feedRef.current.readOilTempC());
        const sample = {
          rpm,
          speed: kphToMph(speedK),
          coolant: cToF(coolantC),
          iat: cToF(iatC),
          tps,
          maf: mafGs,
          boost: kpaToPsi(mapK),
          battery: batV,
          engineLoad,
          stft,
          ltft,
          timing,
          oilTemp: cToF(oilTempC),
        };
        setData(sample);

        // If recording, push timestamped row into the buffer
        if (recordingRef.current) {
          const t = ((Date.now() - recStartRef.current) / 1000).toFixed(2);
          recBufferRef.current.push({ t, ...sample });
          setRecCount(recBufferRef.current.length);
        }
      } catch (err) {
        console.warn("OBD poll error:", err);
      }
      await new Promise((r) => setTimeout(r, mode === "demo" ? 350 : 200));
    }
  };

  const toggleRecording = async () => {
    if (!feedRef.current) {
      toast.error("Connect to ELM327 or start DEMO first");
      return;
    }
    if (!recording) {
      // Start
      recBufferRef.current = [];
      recStartRef.current = Date.now();
      setRecCount(0);
      recordingRef.current = true;
      setRecording(true);
      toast.success("Recording started — drive normally");
      return;
    }
    // Stop → build CSV → SAVE LOCALLY → optionally analyze with AI
    recordingRef.current = false;
    setRecording(false);
    const samples = recBufferRef.current;
    if (samples.length < 5) {
      toast.error("Too few samples — record at least 5 seconds of driving");
      return;
    }
    const csv = buildRecCsv(samples);
    const blob = new Blob([csv], { type: "text/csv" });
    const filename = `live_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`;
    const file = new File([blob], filename, { type: "text/csv" });

    // ── Persist locally FIRST — always. Users kept losing datalogs when the
    //    AI analysis path failed (network error, LLM key exhausted, etc.);
    //    saving first means the recording survives regardless of what
    //    happens next.
    let savedRec = null;
    try {
      const durationS = Math.max(0, Math.round((Date.now() - (recStartRef.current || Date.now())) / 1000));
      savedRec = await localDb.createDatalog({
        vehicle_id: vehicleId,
        filename,
        csv,
        row_count: samples.length,
        duration_s: durationS,
        engine_id: vehicle?.engine_id || null,
        source: mode === "demo" ? "demo" : "live",
      });
      toast.success(`Datalog saved — ${samples.length} samples, ${durationS}s`);
    } catch (e) {
      console.error("Failed to persist datalog to IndexedDB:", e);
      toast.error("Couldn't save datalog locally: " + (e?.message || e));
      return;
    }

    setUploading(true);
    try {
      if (autoAnalyze) {
        toast.message("Running AI refinement…");
        try {
          const result = await api.analyzeDatalog(vehicleId, file);
          // SEC-001: the analyze endpoint is stateless and never persists the
          // datalog. The suggested params come back inline; we apply them by
          // updating the most-recent tune locally, and stamp the AI result
          // back onto the saved datalog record so it stays paired.
          if (result?.tune_id && result?.suggested_params) {
            await api.updateTune(result.tune_id, { params: result.suggested_params });
          }
          if (savedRec?.id) {
            await localDb.updateDatalog(savedRec.id, { analyzed: true, ai_result: result });
          }
          toast.success("AI refinement applied to most-recent tune");
          nav(`/garage/${vehicleId}`);
        } catch (e) {
          toast.error(e?.response?.data?.detail || e?.message || "AI analysis failed");
        }
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const scanDTCs = async () => {
    if (!feedRef.current) {
      toast.error("Connect to ELM327 or start Demo first");
      return;
    }
    setScanning(true);
    try {
      const codes = await feedRef.current.scanDTCs();
      if (!codes.length) { setDtcs([]); toast.success("No fault codes — clean ECU"); return; }
      const enriched = await Promise.all(codes.map(async (c) => {
        try { return await api.lookupDTC(c); }
        catch { return { code: c, description: "(lookup failed)", known: false }; }
      }));
      setDtcs(enriched);
    } catch (e) {
      toast.error(e.message || "DTC scan failed");
    } finally {
      setScanning(false);
    }
  };

  const clearDTCs = async () => {
    if (!window.confirm("Clear ALL fault codes from the ECU? Use only after verifying repairs.")) return;
    try {
      await feedRef.current.clearDTCs();
      setDtcs([]);
      toast.success("Codes cleared");
    } catch (e) { toast.error(e.message); }
  };

  const isTurbo = vehicle && vehicle.engine_id && vehicle.engine_id.toLowerCase().includes("turbo") === false
    ? ["3.5L_ECOBOOST", "2.7L_ECOBOOST", "2.3L_ECOBOOST", "6.7L_POWERSTROKE"].includes(vehicle.engine_id)
    : true;

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white" data-testid="dash-page">
      {/* Header — compact for tablet/phone */}
      <header className="border-b border-zinc-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 sticky top-0 bg-[#0A0A0A] z-10">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={() => nav(-1)} data-testid="dash-back" className="border border-zinc-800 hover:border-zinc-600 p-2">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">LIVE_DASH</div>
            <div className="font-display text-base sm:text-lg font-bold truncate">{vehicle?.name || "Vehicle"}</div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <PWAInstallButton className="hidden sm:flex" />
          <ConnectionBadge mode={mode} adapter={adapterName} />
          {mode === "idle" || mode === "connecting" ? (
            <>
              <Button data-testid="dash-connect-bt" onClick={() => start("bluetooth")}
                disabled={mode === "connecting" || !isWebBluetoothSupported()}
                title={isWebBluetoothSupported() ? "Pair an ELM327 Bluetooth adapter" : "Web Bluetooth unavailable — use Chrome on Android/desktop"}
                className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black text-xs uppercase tracking-widest font-bold disabled:opacity-40">
                <Bluetooth className="w-4 h-4" /> CONNECT
              </Button>
              <Button data-testid="dash-demo" onClick={() => start("demo")} variant="outline"
                className="rounded-none border-zinc-700 bg-transparent text-white text-xs uppercase tracking-widest">
                <Activity className="w-4 h-4" /> DEMO
              </Button>
            </>
          ) : (
            <Button data-testid="dash-disconnect" onClick={stop} variant="outline"
              className="rounded-none border-red-900 bg-red-950/30 text-red-400 text-xs uppercase tracking-widest hover:bg-red-500 hover:text-white">
              <PowerOff className="w-4 h-4" /> STOP
            </Button>
          )}
        </div>
      </header>

      {/* Body */}
      <div className="p-4 sm:p-6">
        {connectError && mode === "idle" && (
          <ConnectErrorBanner
            error={connectError}
            btLog={btLog}
            onDismiss={() => setConnectError(null)}
          />
        )}
        {mode === "idle" ? (
          <ConnectScreen
            vehicle={vehicle}
            showBtHelp={showBtHelp}
            btLog={btLog}
            manualMac={manualMac}
            setManualMac={setManualMac}
            manualInsecure={manualInsecure}
            setManualInsecure={setManualInsecure}
            rememberMac={rememberMac}
            setRememberMac={setRememberMac}
            savedAdapter={savedAdapter}
            pairedDevices={pairedDevices}
            scanInProgress={scanInProgress}
            scanError={scanError}
            onRefreshPaired={refreshPaired}
            onScanNearby={scanNearby}
            onDevicePick={(d) => start("bluetooth", { address: d.address, name: d.name })}
            onManualConnect={() => start("bluetooth", { address: manualMac.trim(), insecure: manualInsecure })}
            onQuickReconnect={() => savedAdapter && start("bluetooth", { address: savedAdapter.address, insecure: savedAdapter.insecure })}
            onForgetAdapter={async () => { await forgetAdapter(); setSavedAdapter(null); toast.success("Saved adapter cleared"); }}
          />
        ) : (
          <>
            {/* Gauges — wrap into mobile 2-col / tablet 3-col / desktop 4-col */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 place-items-center" data-testid="dash-gauges">
              <Gauge testid="gauge-rpm"     label="RPM"      value={data.rpm}     unit=""    min={0} max={7000} warn={5500} danger={6500} size={170} />
              <Gauge testid="gauge-speed"   label="MPH"      value={data.speed}   unit="mph" min={0} max={160}  warn={90}  danger={130}  size={170} />
              <Gauge testid="gauge-coolant" label="COOLANT"  value={data.coolant} unit="°F"  min={120} max={240} warn={215} danger={230} size={170} />
              {isTurbo && (
                <Gauge testid="gauge-boost" label="BOOST"    value={data.boost}   unit="psi" min={-15} max={30}  warn={20}  danger={25}   size={170} />
              )}
              <Gauge testid="gauge-iat"     label="IAT"      value={data.iat}     unit="°F"  min={32} max={200} warn={140} danger={170}  size={170} />
              <Gauge testid="gauge-tps"     label="THROTTLE" value={data.tps}     unit="%"   min={0} max={100}  warn={85}  danger={95}   size={170} />
              <Gauge testid="gauge-maf"     label="MAF"      value={data.maf}     unit="g/s" min={0} max={300}  warn={250} danger={280}  size={170} />
              <Gauge testid="gauge-battery" label="BATTERY"  value={data.battery} unit="V"   min={11} max={15}  warn={11.5} danger={11}  size={170} />
              <Gauge testid="gauge-load"    label="LOAD"     value={data.engineLoad} unit="%" min={0} max={100} warn={80} danger={95} size={170} />
              <Gauge testid="gauge-timing"  label="TIMING"   value={data.timing}  unit="°"   min={-10} max={45} warn={38} danger={42} size={170} />
              <Gauge testid="gauge-oil"     label="OIL TEMP" value={data.oilTemp} unit="°F"  min={120} max={290} warn={250} danger={270} size={170} />
              <Gauge testid="gauge-stft"    label="STFT"     value={data.stft}    unit="%"   min={-25} max={25} warn={10} danger={20} size={170} />
              <Gauge testid="gauge-ltft"    label="LTFT"     value={data.ltft}    unit="%"   min={-25} max={25} warn={10} danger={20} size={170} />
            </div>

            {/* Record section — turns the dash into an auto-logger */}
            <section className="mt-8 border border-zinc-800 bg-zinc-950 p-5" data-testid="rec-section">
              <div className="flex justify-between items-center mb-4 gap-4 flex-wrap">
                <div>
                  <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">AUTO_RECORD</div>
                  <h3 className="font-display text-xl mt-1">Drive → Log → AI Refine</h3>
                  <p className="text-xs text-zinc-500 mt-1 max-w-md">
                    Press REC, drive normally for a couple of minutes, press STOP — the dash auto-uploads the log and
                    the AI refines this vehicle&apos;s most recent tune.
                  </p>
                </div>
                <div className="flex flex-col sm:items-end gap-2">
                  <label className="flex items-center gap-2 text-[11px] font-mono-data text-zinc-400 uppercase tracking-widest cursor-pointer" data-testid="rec-autoanalyze">
                    <input
                      type="checkbox"
                      checked={autoAnalyze}
                      onChange={(e) => setAutoAnalyze(e.target.checked)}
                      className="accent-cyan-500"
                    />
                    AUTO_AI_ANALYZE ON STOP
                  </label>
                  <Button
                    data-testid="rec-toggle-btn"
                    onClick={toggleRecording}
                    disabled={uploading}
                    className={`rounded-none text-xs uppercase tracking-widest font-bold ${
                      recording
                        ? "bg-red-500 hover:bg-red-400 text-white animate-pulse"
                        : "bg-cyan-500 hover:bg-cyan-400 text-black"
                    }`}
                  >
                    {uploading ? (
                      <><Sparkles className="w-4 h-4 animate-pulse" /> PROCESSING…</>
                    ) : recording ? (
                      <><Square className="w-4 h-4" /> STOP & UPLOAD</>
                    ) : (
                      <><Circle className="w-4 h-4 fill-red-500" /> REC</>
                    )}
                  </Button>
                </div>
              </div>
              {recording && (
                <div className="border border-red-900 bg-red-950/30 p-3 flex items-center gap-3 font-mono-data text-xs" data-testid="rec-indicator">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                  <span className="text-red-400 uppercase tracking-widest">RECORDING</span>
                  <span className="text-zinc-400">·</span>
                  <span className="text-white" data-testid="rec-sample-count">{recCount} samples</span>
                  <span className="text-zinc-400">·</span>
                  <span className="text-zinc-500">{((recCount * (mode === "demo" ? 0.35 : 0.2))).toFixed(1)}s elapsed</span>
                </div>
              )}
            </section>

            {/* DTC scan section */}
            <section className="mt-8 border border-zinc-800 bg-zinc-950 p-5" data-testid="dtc-section">
              <div className="flex justify-between items-center mb-4">
                <div>
                  <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">DIAGNOSTIC_TROUBLE_CODES</div>
                  <h3 className="font-display text-xl mt-1">Fault Code Scan</h3>
                </div>
                <div className="flex gap-2">
                  <Button data-testid="dtc-scan-btn" onClick={scanDTCs} disabled={scanning}
                    className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black text-xs uppercase tracking-widest font-bold">
                    {scanning ? <><ScanLine className="w-4 h-4 animate-pulse" /> SCANNING</> : <><Search className="w-4 h-4" /> SCAN</>}
                  </Button>
                  {dtcs?.length > 0 && (
                    <Button data-testid="dtc-clear-btn" onClick={clearDTCs} variant="outline"
                      className="rounded-none border-red-900 text-red-400 hover:bg-red-500 hover:text-white text-xs uppercase tracking-widest">
                      <Trash2 className="w-4 h-4" /> CLEAR
                    </Button>
                  )}
                </div>
              </div>
              <DTCResult dtcs={dtcs} />
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function safe(fn) { return fn().catch(() => null); }

function DTCResult({ dtcs }) {
  if (dtcs == null) {
    return <p className="text-zinc-500 font-mono-data text-sm">Press SCAN to query the ECU for active fault codes.</p>;
  }
  if (dtcs.length === 0) {
    return (
      <div className="border border-emerald-900 bg-emerald-950/30 text-emerald-400 p-4 font-mono-data text-sm">
        ● NO_ACTIVE_FAULT_CODES — ECU is clean
      </div>
    );
  }
  return (
    <div className="space-y-2" data-testid="dtc-list">
      {dtcs.map((d) => (
        <div key={d.code} data-testid={`dtc-${d.code}`}
          className="border border-amber-900 bg-amber-950/20 p-3 flex gap-3 items-start">
          <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-1" />
          <div>
            <div className="font-mono-data text-amber-400 font-bold">{d.code}</div>
            <div className="text-sm text-zinc-300 mt-0.5">{d.description}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

const CONNECTION_BADGE_COLOR = {
  bluetooth: "bg-emerald-500",
  demo: "bg-amber-400",
  connecting: "bg-cyan-400 animate-pulse",
  idle: "bg-zinc-600",
};

function ConnectionBadge({ mode, adapter }) {
  const color = CONNECTION_BADGE_COLOR[mode] || CONNECTION_BADGE_COLOR.idle;
  const labelText = mode === "idle" ? "OFFLINE" : (adapter || mode.toUpperCase());
  return (
    <div className="hidden sm:flex items-center gap-2 border border-zinc-800 bg-zinc-950 px-3 py-1.5" data-testid="dash-connection-badge">
      <span className={`w-2 h-2 rounded-full ${color}`} />
      <span className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-400">
        {labelText}
      </span>
    </div>
  );
}

function ConnectScreen({ vehicle, showBtHelp, btLog, manualMac, setManualMac, manualInsecure, setManualInsecure, rememberMac, setRememberMac, savedAdapter, pairedDevices, scanInProgress, scanError, onRefreshPaired, onScanNearby, onDevicePick, onManualConnect, onQuickReconnect, onForgetAdapter }) {
  const framed = isInIframe();
  const isNative = (() => { try { return !!window.Capacitor?.isNativePlatform?.(); } catch { return false; } })();
  return (
    <div className="max-w-2xl mx-auto py-8" data-testid="connect-screen">
      {framed && !isNative && <IframeBlockerBanner />}
      <div className="border border-zinc-800 bg-zinc-950 p-6 sm:p-8">
        <Smartphone className="w-10 h-10 text-cyan-400 mx-auto" />
        <h2 className="font-display text-2xl sm:text-3xl text-center mt-4">Connect to OBD-II</h2>
        {isNative && savedAdapter && (
          <SavedAdapterCard
            adapter={savedAdapter}
            onQuickReconnect={onQuickReconnect}
            onForget={onForgetAdapter}
          />
        )}
        {isNative && (
          <PairedDevicesPicker
            devices={pairedDevices}
            scanInProgress={scanInProgress}
            scanError={scanError}
            onRefresh={onRefreshPaired}
            onScanNearby={onScanNearby}
            onPick={onDevicePick}
          />
        )}
        {isNative ? (
          <>
            <p className="text-zinc-400 text-center text-sm mt-2">
              Plug your <strong className="text-white">OBD-II Bluetooth adapter</strong> into the port under
              the steering column, turn the key to ON (engine running for full data), then tap
              <strong className="text-white"> CONNECT</strong>.
            </p>
            <ul className="text-xs text-zinc-500 font-mono-data mt-5 space-y-1.5 max-w-md mx-auto">
              <li>• Native Android — works with <strong className="text-white">both Bluetooth Classic AND BLE</strong> adapters</li>
              <li>• <strong className="text-white">Pair your iCar Pro / ELM327 once</strong> in Android Settings → Bluetooth (PIN 1234 or 0000) before tapping CONNECT</li>
              <li>• Grant Bluetooth + Location permissions if prompted (required by Android for any Bluetooth scan)</li>
              <li>• No adapter? Use <strong className="text-white">DEMO</strong> to preview the dashboard layout</li>
              <li>• Vehicle: {vehicle?.year} {vehicle?.model} · VIN ...{vehicle?.vin?.slice(-6) || "—"}</li>
            </ul>
            <NativeManualConnectPanel
              manualMac={manualMac}
              setManualMac={setManualMac}
              manualInsecure={manualInsecure}
              setManualInsecure={setManualInsecure}
              rememberMac={rememberMac}
              setRememberMac={setRememberMac}
              onManualConnect={onManualConnect}
            />
          </>
        ) : (
          <>
            <p className="text-zinc-400 text-center text-sm mt-2">
              Plug a <strong className="text-white">BLE OBD-II adapter</strong> into the port under the steering column,
              turn the key to ON (engine running for full data), then tap <strong className="text-white">CONNECT</strong>.
            </p>
            <ul className="text-xs text-zinc-500 font-mono-data mt-5 space-y-1.5 max-w-md mx-auto">
              <li>• Browser mode — works only in <strong className="text-white">Chrome on Android / desktop</strong> (iOS Safari is blocked by Apple)</li>
              <li>• Adapter <strong className="text-white">must be Bluetooth LE (BLE 4.0+)</strong> — Bluetooth Classic adapters can&apos;t work in any browser. <span className="text-cyan-400">Install the F150//TUNE Android app</span> for Classic support.</li>
              <li>• Page must be a <strong className="text-white">top-level tab, not an iframe</strong> (Chromium security policy)</li>
              <li>• No adapter? Use <strong className="text-white">DEMO</strong> to preview the dashboard layout</li>
              <li>• Vehicle: {vehicle?.year} {vehicle?.model} · VIN ...{vehicle?.vin?.slice(-6) || "—"}</li>
            </ul>
          </>
        )}

        {showBtHelp && (isNative ? <NativeBluetoothHelpPanel /> : <BluetoothHelpPanel />)}
        {btLog?.length > 0 && <BluetoothLog log={btLog} />}

        <div className="mt-6 border-t border-zinc-900 pt-4 text-[11px] text-zinc-600 font-mono-data text-center">
          NOTE — only generic OBD-II Mode 01 PIDs are universally readable. Ford-specific (knock retard, AFR, trans temp) require
          Mode 22 PIDs that vary by year and may need FORScan.
        </div>
      </div>
    </div>
  );
}

function PairedDevicesPicker({ devices, scanInProgress, scanError, onRefresh, onScanNearby, onPick }) {
  const isLoading = devices === null;
  const isEmpty = Array.isArray(devices) && devices.length === 0;
  const [showDiag, setShowDiag] = useState(false);
  return (
    <div className="mt-5 border border-zinc-800 bg-zinc-950" data-testid="paired-devices-picker">
      <div className="px-4 py-3 border-b border-zinc-900 flex items-center justify-between">
        <div>
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-cyan-400">
            BLUETOOTH_DEVICES
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">
            Tap your OBD-II adapter to connect.
          </div>
        </div>
        <div className="flex gap-1.5">
          <button
            data-testid="bt-diagnose-btn"
            onClick={() => setShowDiag(true)}
            className="text-[10px] text-cyan-400 hover:text-cyan-300 uppercase tracking-widest font-mono-data px-2 py-1 border border-cyan-900 bg-cyan-950/20 flex items-center gap-1"
          >
            <Stethoscope className="w-3 h-3" />
            DIAGNOSE
          </button>
          <button
            data-testid="refresh-paired-btn"
            onClick={onRefresh}
            disabled={isLoading}
            className="text-[10px] text-zinc-400 hover:text-cyan-400 uppercase tracking-widest font-mono-data px-2 py-1 border border-zinc-800 disabled:opacity-40"
          >
            {isLoading ? "..." : "REFRESH"}
          </button>
        </div>
      </div>

      <BluetoothDiagnostic open={showDiag} onOpenChange={setShowDiag} />

      {isLoading && (
        <div className="px-4 py-6 text-center text-xs text-zinc-500 font-mono-data">
          Looking for paired devices…
        </div>
      )}

      {!isLoading && isEmpty && !scanError && (
        <div className="px-4 py-5 text-center">
          <div className="text-zinc-400 text-sm">No paired Bluetooth devices found.</div>
          <div className="text-zinc-600 text-xs mt-2 leading-relaxed">
            Open Android Settings → Bluetooth, pair your OBD-II adapter
            (PIN <code className="text-cyan-300">1234</code> or <code className="text-cyan-300">0000</code>),
            then tap REFRESH above. Or scan for nearby unpaired devices ↓
          </div>
        </div>
      )}

      {scanError && (
        <div className="px-4 py-3 border-b border-zinc-900 bg-red-950/40 text-red-300 text-xs font-mono-data" data-testid="bt-scan-error">
          <div className="leading-relaxed break-words">{scanError}</div>
          {/permission|nearby|allow|settings/i.test(scanError) && (
            <button
              type="button"
              data-testid="open-app-settings-btn"
              onClick={openAppSettings}
              className="mt-3 w-full text-[10px] uppercase tracking-widest text-cyan-300 border border-cyan-800 bg-cyan-950/30 hover:bg-cyan-900/40 px-3 py-2"
            >
              ⚙  OPEN APP SETTINGS
            </button>
          )}
        </div>
      )}

      {!isLoading && devices?.length > 0 && (
        <div className="divide-y divide-zinc-900">
          {devices.map((d) => {
            const isObd = /(elm|obd|icar|vgate|vlinker|obdii|bluedriver|veepeak)/i.test(d.name || "");
            return (
              <button
                key={d.address}
                type="button"
                data-testid={`device-${d.address}`}
                onClick={() => onPick(d)}
                className="w-full text-left px-4 py-3 hover:bg-cyan-950/30 transition-colors flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm text-white truncate flex items-center gap-2">
                    {d.name || "Unknown Device"}
                    {isObd && <span className="text-[9px] text-emerald-400 border border-emerald-900 bg-emerald-950/50 px-1.5 py-0.5 uppercase tracking-widest">OBD</span>}
                    {d.unpaired && <span className="text-[9px] text-amber-400 border border-amber-900 bg-amber-950/50 px-1.5 py-0.5 uppercase tracking-widest">UNPAIRED</span>}
                  </div>
                  <div className="text-[10px] font-mono-data text-zinc-500 mt-0.5">{d.address}</div>
                </div>
                <Bluetooth className="w-4 h-4 text-cyan-400 shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      <div className="px-4 py-3 border-t border-zinc-900">
        <button
          data-testid="scan-nearby-btn"
          onClick={onScanNearby}
          disabled={scanInProgress}
          className="w-full text-xs font-mono-data uppercase tracking-widest text-cyan-300 border border-cyan-900 hover:bg-cyan-950/40 py-2 disabled:opacity-50"
        >
          {scanInProgress ? "SCANNING (UP TO 12s)…" : "SCAN FOR NEARBY UNPAIRED DEVICES"}
        </button>
      </div>
    </div>
  );
}

function SavedAdapterCard({ adapter, onQuickReconnect, onForget }) {
  return (
    <div className="mt-5 border border-emerald-900 bg-emerald-950/20 p-4" data-testid="saved-adapter-card">
      <div className="flex justify-between items-start gap-3">
        <div className="min-w-0">
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-emerald-400 mb-1">
            LAST_USED_ADAPTER
          </div>
          <div className="text-sm text-white truncate">{adapter.name || "ELM327"}</div>
          <div className="font-mono-data text-[10px] text-emerald-300 mt-0.5">{adapter.address}</div>
        </div>
        <button
          data-testid="forget-adapter-btn"
          onClick={onForget}
          className="text-[10px] text-zinc-500 hover:text-red-400 uppercase tracking-widest font-mono-data"
        >
          FORGET
        </button>
      </div>
      <Button
        data-testid="quick-reconnect-btn"
        onClick={onQuickReconnect}
        className="w-full mt-3 rounded-none bg-emerald-500 hover:bg-emerald-400 text-black font-bold uppercase tracking-widest text-xs"
      >
        <Bluetooth className="w-4 h-4" /> QUICK RECONNECT
      </Button>
    </div>
  );
}

function NativeManualConnectPanel({ manualMac, setManualMac, manualInsecure, setManualInsecure, rememberMac, setRememberMac, onManualConnect }) {
  const [open, setOpen] = useState(false);
  const macOk = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(manualMac.trim());
  return (
    <div className="mt-5 border border-zinc-800 bg-[#0F0F10]" data-testid="manual-connect-panel">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        data-testid="manual-connect-toggle"
        className="w-full text-left px-4 py-3 flex items-center justify-between hover:bg-zinc-900/40"
      >
        <div>
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-cyan-400">MANUAL_CONNECT</div>
          <div className="text-xs text-zinc-400 mt-0.5">Adapter not appearing in scan? Paste its MAC address.</div>
        </div>
        <span className="text-zinc-500 text-xs">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-zinc-900">
          <div className="text-[11px] text-zinc-500 leading-relaxed mt-3">
            Find the MAC in <span className="text-white">Android Settings → Bluetooth → (your paired adapter) → ⚙ (gear icon) → &quot;Device address&quot;</span>. Format: <code className="text-cyan-300">AA:BB:CC:DD:EE:FF</code>.
          </div>
          <input
            data-testid="manual-mac-input"
            type="text"
            value={manualMac}
            onChange={(e) => setManualMac(e.target.value.toUpperCase())}
            placeholder="00:11:22:33:44:55"
            spellCheck={false}
            autoCapitalize="characters"
            className="w-full bg-zinc-900 border border-zinc-800 px-3 py-2 text-sm font-mono-data text-white focus:outline-none focus:border-cyan-400"
          />
          <label className="flex items-center gap-2 text-[11px] text-zinc-400" data-testid="manual-insecure-toggle">
            <input
              type="checkbox"
              checked={manualInsecure}
              onChange={(e) => setManualInsecure(e.target.checked)}
              className="accent-cyan-500"
            />
            Use <span className="text-amber-400">insecure</span> RFCOMM socket (try this if connect fails — common with cheap ELM327 clones)
          </label>
          <label className="flex items-center gap-2 text-[11px] text-zinc-400" data-testid="manual-remember-toggle">
            <input
              type="checkbox"
              checked={rememberMac}
              onChange={(e) => setRememberMac(e.target.checked)}
              className="accent-cyan-500"
            />
            Remember this adapter for next time (1-tap reconnect)
          </label>
          <Button
            data-testid="manual-connect-btn"
            disabled={!macOk}
            onClick={onManualConnect}
            className="w-full rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs disabled:opacity-40"
          >
            <Bluetooth className="w-4 h-4" /> CONNECT TO {macOk ? manualMac.trim() : "MAC"}
          </Button>
        </div>
      )}
    </div>
  );
}

function NativeBluetoothHelpPanel() {
  return (
    <div className="mt-5 border border-amber-900 bg-amber-950/30 p-4" data-testid="bt-help-panel-native">
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-amber-400 mb-2 flex items-center gap-2">
        <AlertTriangle className="w-3 h-3" /> BLUETOOTH_TROUBLESHOOTING (ANDROID)
      </div>
      <div className="text-xs text-zinc-300 leading-relaxed space-y-3">
        <div className="border border-amber-900 bg-amber-950/40 p-3">
          <div className="text-amber-400 uppercase tracking-widest text-[10px] mb-1">CHECKLIST</div>
          <ol className="list-decimal list-inside text-zinc-300 space-y-0.5 text-[11px]">
            <li><strong className="text-white">Ignition is ON</strong> (radio works) — adapter draws power from the OBD port</li>
            <li>Adapter LED is lit — solid or slow blink</li>
            <li>You&apos;ve <strong className="text-white">paired it once in Android Settings → Bluetooth</strong> (PIN <code className="text-cyan-300">1234</code> or <code className="text-cyan-300">0000</code>)</li>
            <li>You granted Bluetooth + Nearby devices permissions when prompted</li>
          </ol>
        </div>
        <div>
          <div className="text-emerald-400 uppercase tracking-widest text-[10px] mb-1">SUPPORTED ADAPTERS</div>
          <ul className="list-disc list-inside text-zinc-400 space-y-0.5 text-[11px]">
            <li>Vgate iCar Pro <strong className="text-white">BT 3.0</strong> (Classic — cheap, works here)</li>
            <li>Vgate iCar Pro <strong className="text-white">BLE 4.0</strong></li>
            <li>OBDLink LX / CX / EX / MX+</li>
            <li>Veepeak OBDCheck BLE+, vLinker MC+ / MS+</li>
            <li>Generic eBay / Amazon ELM327 v1.5 clones (Classic SPP)</li>
          </ul>
        </div>
        <div className="border-t border-zinc-900 pt-2">
          <div className="text-cyan-400 uppercase tracking-widest text-[10px] mb-1">STILL FAILING?</div>
          <ul className="list-disc list-inside text-zinc-400 space-y-0.5 text-[11px]">
            <li>Open <span className="text-white">MANUAL_CONNECT</span> above and paste the adapter&apos;s MAC from Android Settings</li>
            <li>Try the <span className="text-amber-400">insecure</span> socket checkbox — common workaround for cheap ELM clones with broken SDP</li>
            <li>Unpair, power-cycle the adapter (unplug from OBD port for 10s), re-pair, then retry</li>
            <li>If the LED isn&apos;t lit at all, check the OBD-II fuse and that the ignition is actually ON</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function IframeBlockerBanner() {
  const openInNewTab = () => {
    try {
      window.open(window.location.href, "_blank", "noopener,noreferrer");
    } catch {
      window.location.href = window.location.href;
    }
  };
  return (
    <div
      data-testid="iframe-blocker-banner"
      className="border border-amber-500 bg-amber-950/40 p-5 mb-5"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
        <div className="flex-1">
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-amber-400">
            BLUETOOTH_BLOCKED_BY_IFRAME
          </div>
          <h3 className="font-display text-lg font-bold tracking-tight text-white mt-1">
            Open the app in its own tab to use Bluetooth
          </h3>
          <p className="text-xs text-zinc-300 mt-2 leading-relaxed">
            Chromium blocks Web Bluetooth inside embedded iframes (like this preview window).
            Open F150//TUNE in a real browser tab and Bluetooth will work — same URL, same data.
          </p>
          <button
            data-testid="open-new-tab-btn"
            onClick={openInNewTab}
            className="mt-3 inline-flex items-center gap-2 border border-amber-400 bg-amber-500 hover:bg-amber-400 text-black px-4 py-2 text-xs font-mono-data uppercase tracking-widest font-bold"
          >
            <ExternalLink className="w-4 h-4" /> OPEN IN NEW TAB
          </button>
          <div className="mt-3 text-[11px] text-zinc-400 font-mono-data leading-relaxed border-t border-amber-900 pt-3">
            <span className="text-cyan-400 uppercase tracking-widest text-[10px]">CHEAP CLASSIC BT ADAPTER?</span>{" "}
            Install the F150//TUNE <span className="text-white">Android app</span> instead — it has
            native Bluetooth Classic support that works with any iCar Pro / cheap ELM327 dongle. See README&#x2192;APK_INSTALL.md.
          </div>
        </div>
      </div>
    </div>
  );
}

function BluetoothHelpPanel() {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIos = /iPad|iPhone|iPod/.test(ua) && typeof window !== "undefined" && !window.MSStream;

  return (
    <div className="mt-5 border border-amber-900 bg-amber-950/30 p-4" data-testid="bt-help-panel">
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-amber-400 mb-2 flex items-center gap-2">
        <AlertTriangle className="w-3 h-3" /> BLUETOOTH_TROUBLESHOOTING
      </div>
      {isIos ? (
        <div className="text-xs text-zinc-300 leading-relaxed">
          <strong className="text-amber-400">iOS detected.</strong> Apple blocks Web Bluetooth in <em>every</em> iOS browser — including Chrome (which is forced to use Safari&apos;s engine on iOS). Your options:
          <ul className="list-disc list-inside mt-2 space-y-1 text-zinc-400">
            <li>Use an Android phone or a desktop / laptop with Chrome / Edge</li>
            <li>Or use the Demo Mode + manual datalog CSV upload workflow on iOS</li>
          </ul>
        </div>
      ) : (
        <div className="text-xs text-zinc-300 leading-relaxed space-y-3">
          <div>
            <strong className="text-amber-400">Most common cause:</strong> the adapter is <em>Bluetooth Classic (SPP)</em>, not BLE. Web Bluetooth ONLY supports BLE. Cheap eBay / Amazon ELM327 dongles (~$10) are almost always Classic.
          </div>
          <div>
            <div className="text-emerald-400 uppercase tracking-widest text-[10px] mb-1">COMPATIBLE BLE ADAPTERS</div>
            <ul className="list-disc list-inside text-zinc-400 space-y-0.5 text-[11px]">
              <li>Vgate iCar Pro <strong className="text-white">BLE 4.0</strong> (NOT the BT 3.0 variant)</li>
              <li>OBDLink LX / CX / EX / MX+ (BlueDriver chipset)</li>
              <li>BlueDriver</li>
              <li>Veepeak OBDCheck BLE+</li>
              <li>vLinker MC+ / MS+</li>
            </ul>
          </div>
          <div className="border-t border-zinc-900 pt-2">
            <div className="text-cyan-400 uppercase tracking-widest text-[10px] mb-1">CHECKLIST</div>
            <ol className="list-decimal list-inside text-zinc-400 space-y-0.5 text-[11px]">
              <li>Vehicle&apos;s key is in <strong className="text-white">ON</strong> position (radio works)</li>
              <li>Adapter LED is lit — solid or slow blink</li>
              <li>You&apos;re on <strong className="text-white">Chrome on Android</strong> (or Chrome/Edge on desktop)</li>
              <li>Page is loaded over <strong className="text-white">HTTPS</strong> (Web Bluetooth requires it)</li>
              <li>You did NOT pair the adapter in Android Bluetooth settings — Chrome handles pairing itself</li>
              <li>Pick the device named like <code className="text-cyan-300">OBDII</code>, <code className="text-cyan-300">iCar Pro</code>, <code className="text-cyan-300">vLinker</code></li>
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}

function BluetoothLog({ log }) {
  return (
    <div className="mt-5 border border-zinc-800 bg-[#050505] p-3" data-testid="bt-log">
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 mb-2">
        // CONNECTION_LOG ({log.length})
      </div>
      <div className="font-mono-data text-[10px] leading-snug max-h-48 overflow-y-auto">
        {log.map((e, i) => (
          <div
            key={`${e.t}-${i}-${e.msg?.slice(0, 12)}`}
            className={
              e.level === "error" ? "text-red-400" :
              e.level === "warn"  ? "text-amber-400" :
                                    "text-zinc-400"
            }
          >
            <span className="text-zinc-600">{e.t}</span> {e.msg}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Persistent connect-failure banner. Doesn't go away until the user
 * dismisses it or successfully connects — survives long enough to read
 * inside a moving truck where toasts are useless.
 */
function ConnectErrorBanner({ error, btLog, onDismiss }) {
  const recentLog = (btLog || []).slice(-5);
  return (
    <div
      data-testid="bt-connect-error"
      className="mb-4 border border-red-900/60 bg-red-950/20 p-4"
      role="alert"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-red-400">
            // CONNECT_FAILED · {error.when}
          </div>
          <div className="font-bold text-red-200 text-sm mt-1 break-words" data-testid="bt-connect-error-message">
            {error.message}
          </div>
          {error.hint && (
            <p className="text-zinc-300 text-xs mt-3 leading-relaxed">{error.hint}</p>
          )}
        </div>
        <button
          type="button"
          data-testid="bt-connect-error-dismiss"
          onClick={onDismiss}
          aria-label="Dismiss error"
          className="text-zinc-500 hover:text-white -m-1 p-1 flex-shrink-0"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
      {recentLog.length > 0 && (
        <details className="mt-3" data-testid="bt-connect-error-log">
          <summary className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 cursor-pointer hover:text-white">
            Show last {recentLog.length} BT log lines
          </summary>
          <pre className="mt-2 text-[10px] text-zinc-400 leading-snug whitespace-pre-wrap font-mono-data">
            {recentLog.map((e) => `${e.t} ${e.msg}`).join("\n")}
          </pre>
        </details>
      )}
    </div>
  );
}

