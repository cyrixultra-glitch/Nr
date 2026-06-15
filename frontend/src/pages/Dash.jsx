import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { api } from "../lib/api";
import { ELM327, DemoFeed, isWebBluetoothSupported, kphToMph, cToF, kpaToPsi } from "../lib/elm327";
import Gauge from "../components/Gauge";
import { Button } from "../components/ui/button";
import { Bluetooth, Activity, PowerOff, Search, AlertTriangle, ArrowLeft, ScanLine, Smartphone, Trash2, Circle, Square, Sparkles } from "lucide-react";
import { toast } from "sonner";
import PWAInstallButton from "../components/PWAInstallButton";

const REC_CSV_HEADER = "Time,RPM(RPM),Vehicle Speed (MPH),ECT,IAT,Boost(psi),TPS(%),MAF";

function buildRecCsv(samples) {
  const rows = samples.map((s) =>
    [s.t, s.rpm ?? "", s.speed ?? "", s.coolant ?? "", s.iat ?? "", s.boost ?? "", s.tps ?? "", s.maf ?? ""].join(",")
  );
  return REC_CSV_HEADER + "\n" + rows.join("\n");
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

  const start = async (kind) => {
    setMode("connecting");
    stopRef.current = false;
    try {
      if (kind === "bluetooth") {
        if (!isWebBluetoothSupported()) {
          toast.error("Web Bluetooth not supported in this browser. Use Chrome on Android.");
          setMode("idle"); return;
        }
        const elm = new ELM327();
        const info = await elm.connect();
        feedRef.current = elm;
        setAdapterName(info?.name || "ELM327");
        toast.success(`Connected: ${info?.name || "ELM327"}`);
      } else {
        feedRef.current = new DemoFeed();
        setAdapterName("DEMO_MODE");
      }
      setMode(kind);
      pollLoop();
    } catch (e) {
      toast.error(e.message || "Connection failed");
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
        const [rpm, speedK, coolantC, iatC, tps, mafGs, mapK, batV] = await Promise.all([
          safe(() => feedRef.current.readRPM()),
          safe(() => feedRef.current.readSpeedKph()),
          safe(() => feedRef.current.readCoolantC()),
          safe(() => feedRef.current.readIATC()),
          safe(() => feedRef.current.readTPS()),
          safe(() => feedRef.current.readMAFgs()),
          safe(() => feedRef.current.readMAPkpa()),
          safe(() => feedRef.current.readBatteryV()),
        ]);
        const sample = {
          rpm,
          speed: kphToMph(speedK),
          coolant: cToF(coolantC),
          iat: cToF(iatC),
          tps,
          maf: mafGs,
          boost: kpaToPsi(mapK),
          battery: batV,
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
    // Stop → build CSV → upload → maybe analyze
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

    setUploading(true);
    try {
      const datalog = await api.uploadDatalog(vehicleId, file);
      toast.success(`Datalog uploaded — ${samples.length} samples`);
      if (autoAnalyze) {
        toast.message("Running AI refinement…");
        try {
          await api.analyzeDatalog(vehicleId, datalog.id);
          toast.success("AI refinement ready");
          nav(`/garage/${vehicleId}`);
        } catch (e) {
          toast.error(e?.response?.data?.detail || "AI analysis failed — datalog saved");
        }
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Upload failed");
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
        try { return await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/dtc/${c}`).then((r) => r.json()); }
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
        {mode === "idle" ? (
          <ConnectScreen vehicle={vehicle} />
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
            </div>

            {/* Record section — turns the dash into an auto-logger */}
            <section className="mt-8 border border-zinc-800 bg-zinc-950 p-5" data-testid="rec-section">
              <div className="flex justify-between items-center mb-4 gap-4 flex-wrap">
                <div>
                  <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">AUTO_RECORD</div>
                  <h3 className="font-display text-xl mt-1">Drive → Log → AI Refine</h3>
                  <p className="text-xs text-zinc-500 mt-1 max-w-md">
                    Press REC, drive normally for a couple of minutes, press STOP — the dash auto-uploads the log and
                    the AI refines this vehicle's most recent tune.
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

function ConnectScreen({ vehicle }) {
  return (
    <div className="max-w-2xl mx-auto py-8" data-testid="connect-screen">
      <div className="border border-zinc-800 bg-zinc-950 p-6 sm:p-8">
        <Smartphone className="w-10 h-10 text-cyan-400 mx-auto" />
        <h2 className="font-display text-2xl sm:text-3xl text-center mt-4">Connect to OBD-II</h2>
        <p className="text-zinc-400 text-center text-sm mt-2">
          Plug an <strong className="text-white">ELM327 / OBDLink Bluetooth adapter</strong> into the OBD-II port under the steering column,
          turn the key to ON (engine running for full data), then tap <strong className="text-white">CONNECT</strong>.
        </p>
        <ul className="text-xs text-zinc-500 font-mono-data mt-5 space-y-1.5 max-w-md mx-auto">
          <li>• Works in <strong className="text-white">Chrome on Android</strong> via Web Bluetooth</li>
          <li>• Pair adapter once in Bluetooth settings — Chrome will prompt to "connect"</li>
          <li>• No adapter? Use <strong className="text-white">DEMO</strong> to preview the dashboard layout</li>
          <li>• Vehicle: {vehicle?.year} {vehicle?.model} · VIN ...{vehicle?.vin?.slice(-6) || "—"}</li>
        </ul>
        <div className="mt-6 border-t border-zinc-900 pt-4 text-[11px] text-zinc-600 font-mono-data text-center">
          NOTE — only generic OBD-II Mode 01 PIDs are universally readable. Ford-specific (knock retard, AFR, trans temp) require
          Mode 22 PIDs that vary by year and may need FORScan.
        </div>
      </div>
    </div>
  );
}
