import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { api } from "../lib/api";
import { ELM327, DemoFeed, isWebBluetoothSupported, kphToMph, cToF, kpaToPsi } from "../lib/elm327";
import Gauge, { MiniReadout } from "../components/Gauge";
import { Button } from "../components/ui/button";
import { Bluetooth, Activity, PowerOff, Search, AlertTriangle, ArrowLeft, ScanLine, Smartphone, Trash2 } from "lucide-react";
import { toast } from "sonner";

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
        setData({ rpm, speed: kphToMph(speedK), coolant: cToF(coolantC), iat: cToF(iatC),
                  tps, maf: mafGs, boost: kpaToPsi(mapK), battery: batV });
      } catch (err) {
        console.warn("OBD poll error:", err);
      }
      await new Promise((r) => setTimeout(r, mode === "demo" ? 350 : 200));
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
              {dtcs == null ? (
                <p className="text-zinc-500 font-mono-data text-sm">Press SCAN to query the ECU for active fault codes.</p>
              ) : dtcs.length === 0 ? (
                <div className="border border-emerald-900 bg-emerald-950/30 text-emerald-400 p-4 font-mono-data text-sm">
                  ● NO_ACTIVE_FAULT_CODES — ECU is clean
                </div>
              ) : (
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
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function safe(fn) { return fn().catch(() => null); }

function ConnectionBadge({ mode, adapter }) {
  const color = mode === "bluetooth" ? "bg-emerald-500" : mode === "demo" ? "bg-amber-400" : mode === "connecting" ? "bg-cyan-400 animate-pulse" : "bg-zinc-600";
  return (
    <div className="hidden sm:flex items-center gap-2 border border-zinc-800 bg-zinc-950 px-3 py-1.5" data-testid="dash-connection-badge">
      <span className={`w-2 h-2 rounded-full ${color}`} />
      <span className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-400">
        {mode === "idle" ? "OFFLINE" : adapter || mode.toUpperCase()}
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
