import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ELM327, DemoFeed, isWebBluetoothSupported } from "../lib/elm327";
import { FORD_PIDS, pidsForEngine } from "../lib/obd/ford-pids";
import { UDS_DIDS } from "../lib/obd/uds-client";
import { recallAdapter } from "../lib/obd/saved-adapter";
import { api } from "../lib/api";
import { Button } from "../components/ui/button";
import { Bluetooth, Activity, PowerOff, ArrowLeft, Cpu, ShieldAlert, RefreshCw, Copy, FileCode } from "lucide-react";
import { toast } from "sonner";
import Layout, { PageHeader } from "../components/Layout";

/**
 * ECU Tools — experimental UDS/Mode 22 console.
 *
 * What works today:
 *   • Reads ECU identification (VIN, calibration ID, software version) via
 *     UDS 0x22 on the PCM (CAN 11-bit @ 500 kbps).
 *   • Streams Ford-specific Mode 22 live PIDs (knock retard, boost desired,
 *     trans temp, etc.) one at a time — serial half-duplex.
 *   • Generates (but does NOT transmit) the byte stream for an actual
 *     WriteDataByIdentifier / RequestDownload command so the user can
 *     audit what a future flash would look like.
 *
 * What's deliberately stubbed:
 *   • SecurityAccess key derivation (Ford's seed/key is proprietary —
 *     ships behind a future external `.seedkey` license loader).
 *   • Actual ECU writes / flashing.
 */

const SAFETY_KEY = "f150tune:ecu_tools_acknowledged";

export default function ECUTools() {
  const nav = useNavigate();
  const [acknowledged, setAcknowledged] = useState(() => {
    try { return localStorage.getItem(SAFETY_KEY) === "1"; } catch { return false; }
  });
  const [mode, setMode] = useState("idle"); // idle | connecting | demo | bluetooth
  const [adapterName, setAdapterName] = useState("");
  const elmRef = useRef(null);
  const [vehicles, setVehicles] = useState([]);
  const [vehicleId, setVehicleId] = useState("");
  const vehicle = vehicles.find((v) => v.id === vehicleId);

  // ECU ID block
  const [idResults, setIdResults] = useState(null);
  const [loadingId, setLoadingId] = useState(false);
  // Ford Mode 22 live PIDs
  const [livePids, setLivePids] = useState({});
  const [pollingLive, setPollingLive] = useState(false);
  const pollStopRef = useRef(false);

  useEffect(() => {
    api.listVehicles().then((list) => {
      setVehicles(list);
      if (list.length && !vehicleId) setVehicleId(list[0].id);
    }).catch(() => { /* offline-first — fine */ });
    return () => {
      pollStopRef.current = true;
      try {
        elmRef.current?.disconnect?.();
      } catch (err) {
        // Cleanup on unmount — non-fatal if adapter already dropped.
        console.debug("[ecu] unmount disconnect ignored:", err?.message);
      }
    };
  }, []);

  const acknowledge = () => {
    try {
      localStorage.setItem(SAFETY_KEY, "1");
    } catch (err) {
      // Private browsing mode disables localStorage. Persistence is best-effort.
      console.debug("[ecu] safety flag localStorage write failed:", err?.message);
    }
    setAcknowledged(true);
  };

  const connect = async (kind) => {
    setMode("connecting");
    try {
      if (kind === "bluetooth") {
        if (!isWebBluetoothSupported()) {
          toast.error("Bluetooth not available in this context — install the Android app");
          setMode("idle"); return;
        }
        // Reuse the last successfully-connected adapter (saved by the Live
        // Dash flow). Native Classic transport can't dial a device without
        // a MAC — Web Bluetooth (BLE) opens its own picker and doesn't need one.
        const saved = await recallAdapter().catch(() => null);
        const connectOpts = saved?.address
          ? { address: saved.address, name: saved.name, insecure: !!saved.insecure }
          : {};

        const elm = new ELM327();
        const info = await elm.connect(connectOpts);
        elmRef.current = elm;
        setAdapterName(info?.name || saved?.name || "ELM327");
        toast.success(`Connected: ${info?.name || saved?.name || "ELM327"}`);
      } else {
        elmRef.current = new DemoFeed();
        setAdapterName("DEMO_MODE");
      }
      setMode(kind);
    } catch (e) {
      const msg = e?.message || "Connection failed";
      // If the error is "requires an address", give the user a clear next step.
      if (/requires an address|paired device|pick a paired/i.test(msg)) {
        toast.error("Connect Bluetooth from Live Dash first — it remembers your adapter so ECU Tools can reuse it.");
      } else {
        toast.error(msg);
      }
      setMode("idle");
    }
  };

  const disconnect = async () => {
    pollStopRef.current = true;
    setPollingLive(false);
    try {
      await elmRef.current?.disconnect?.();
    } catch (err) {
      console.debug("[ecu] disconnect ignored:", err?.message);
    }
    elmRef.current = null;
    setMode("idle");
    setAdapterName("");
    setIdResults(null);
    setLivePids({});
  };

  const readEcuId = async () => {
    if (!elmRef.current) { toast.error("Connect first"); return; }
    setLoadingId(true);
    try {
      if (elmRef.current instanceof DemoFeed) {
        // Demo data — show realistic Ford F-150 values
        setIdResults(DEMO_ECU_ID);
        toast.success("ECU identified (demo)");
      } else {
        const uds = elmRef.current.uds();
        const results = await uds.readEcuIdentification();
        setIdResults(results);
        toast.success("ECU identified");
      }
    } catch (e) {
      toast.error(e?.message || "Failed to read ECU ID");
    } finally {
      setLoadingId(false);
    }
  };

  const startLivePoll = async () => {
    if (!elmRef.current) { toast.error("Connect first"); return; }
    pollStopRef.current = false;
    setPollingLive(true);
    const targetPids = pidsForEngine(vehicle?.engine_id);
    while (!pollStopRef.current && elmRef.current) {
      for (const def of targetPids) {
        if (pollStopRef.current) break;
        try {
          let value;
          if (elmRef.current instanceof DemoFeed) {
            value = demoValueFor(def);
          } else {
            const bytes = await elmRef.current.read22Pid(def.pid);
            if (!bytes || bytes.length < def.bytes) value = null;
            else value = def.decode(...bytes.slice(0, def.bytes));
          }
          setLivePids((prev) => ({ ...prev, [def.pid]: value }));
        } catch {
          setLivePids((prev) => ({ ...prev, [def.pid]: null }));
        }
        await new Promise((r) => setTimeout(r, mode === "demo" ? 250 : 150));
      }
    }
  };

  const stopLivePoll = () => {
    pollStopRef.current = true;
    setPollingLive(false);
  };

  if (!acknowledged) {
    return <SafetyGate onAck={acknowledge} onCancel={() => nav("/")} />;
  }

  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 07 · EXPERIMENTAL"
        title="ECU TOOLS"
        subtitle="UDS read-only diagnostics + flash-write dry-run scaffolding. Foundation for tune flashing."
        right={
          <div className="flex gap-2 items-center">
            <ConnectionPill mode={mode} adapter={adapterName} />
            {mode === "idle" || mode === "connecting" ? (
              <>
                <Button data-testid="ecu-connect-bt" onClick={() => connect("bluetooth")}
                  disabled={mode === "connecting"}
                  className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black text-xs uppercase tracking-widest font-bold">
                  <Bluetooth className="w-4 h-4" /> CONNECT
                </Button>
                <Button data-testid="ecu-demo" onClick={() => connect("demo")}
                  variant="outline" className="rounded-none border-zinc-700 bg-transparent text-white text-xs uppercase tracking-widest">
                  <Activity className="w-4 h-4" /> DEMO
                </Button>
              </>
            ) : (
              <Button data-testid="ecu-disconnect" onClick={disconnect} variant="outline"
                className="rounded-none border-red-900 bg-red-950/30 text-red-400 text-xs uppercase tracking-widest hover:bg-red-500 hover:text-white">
                <PowerOff className="w-4 h-4" /> STOP
              </Button>
            )}
          </div>
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Vehicle picker */}
        <section className="border border-zinc-800 bg-zinc-950 p-5">
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">TARGET_VEHICLE</div>
          {vehicles.length === 0 ? (
            <p className="text-sm text-zinc-400 mt-2">
              Add a vehicle in the Garage first so we know which Ford PID map to use.
            </p>
          ) : (
            <select
              data-testid="ecu-vehicle-select"
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              className="mt-3 w-full max-w-md bg-zinc-900 border border-zinc-800 text-white px-3 py-2 font-mono-data text-sm focus:outline-none focus:border-cyan-400"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} — {v.year} {v.model} ({v.engine_id})
                </option>
              ))}
            </select>
          )}
        </section>

        {/* ECU Identification */}
        <section className="border border-zinc-800 bg-zinc-950 p-5" data-testid="ecu-id-section">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">UDS_0x22 · READ_DATA_BY_IDENTIFIER</div>
              <h3 className="font-display text-xl mt-1">ECU Identification</h3>
              <p className="text-xs text-zinc-500 mt-1 max-w-lg">
                Reads VIN, calibration ID, software version, and ECU hardware string directly from the PCM. This is the
                &quot;fingerprint&quot; of your tune — required before any flash operation.
              </p>
            </div>
            <Button
              data-testid="ecu-read-id-btn"
              onClick={readEcuId}
              disabled={mode === "idle" || loadingId}
              className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black text-xs uppercase tracking-widest font-bold disabled:opacity-40"
            >
              <Cpu className={`w-4 h-4 ${loadingId ? "animate-pulse" : ""}`} /> {loadingId ? "READING…" : "READ ECU ID"}
            </Button>
          </div>
          {idResults && <EcuIdResults results={idResults} />}
        </section>

        {/* Ford Mode 22 live PIDs */}
        <section className="border border-zinc-800 bg-zinc-950 p-5" data-testid="ford-pids-section">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">MODE_22 · FORD_EXTENDED_PIDS</div>
              <h3 className="font-display text-xl mt-1">Live Tuning Telemetry</h3>
              <p className="text-xs text-zinc-500 mt-1 max-w-lg">
                FORScan-style data the generic Live Dash can&apos;t show — knock retard, boost desired vs actual, AFR, trans temp.
                Compatibility varies by year/engine.
              </p>
            </div>
            <Button
              data-testid="ecu-live-toggle-btn"
              onClick={pollingLive ? stopLivePoll : startLivePoll}
              disabled={mode === "idle"}
              className={`rounded-none text-xs uppercase tracking-widest font-bold ${
                pollingLive
                  ? "bg-red-500 hover:bg-red-400 text-white"
                  : "bg-cyan-500 hover:bg-cyan-400 text-black"
              } disabled:opacity-40`}
            >
              <RefreshCw className={`w-4 h-4 ${pollingLive ? "animate-spin" : ""}`} /> {pollingLive ? "STOP" : "START STREAM"}
            </Button>
          </div>
          <ForeignPidGrid pids={pidsForEngine(vehicle?.engine_id)} values={livePids} />
        </section>

        {/* Write dry-run scaffold */}
        <WriteDryRunPanel />

        {/* Security notice */}
        <SecurityNotice />
      </div>
    </Layout>
  );
}

function SafetyGate({ onAck, onCancel }) {
  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white flex items-center justify-center p-6" data-testid="ecu-safety-gate">
      <div className="max-w-xl w-full border border-amber-700 bg-amber-950/30 p-8">
        <ShieldAlert className="w-10 h-10 text-amber-400" />
        <div className="font-mono-data text-[10px] uppercase tracking-widest text-amber-400 mt-4">EXPERIMENTAL · READ_THIS_FIRST</div>
        <h1 className="font-display text-3xl font-black mt-2">ECU Tools is a developer console.</h1>
        <ul className="mt-5 space-y-2 text-sm text-zinc-300 list-disc list-inside">
          <li><strong className="text-white">Read-only by design.</strong> No frame in this build can write to your ECU.</li>
          <li>Improper diagnostic-session commands on a running engine <strong className="text-amber-300">can stall it</strong>. Use only when parked, ignition ON, engine OFF unless you know what you&apos;re doing.</li>
          <li>Future flashing requires a Ford-specific seed/key license file we do not ship. Until then this is a learning tool.</li>
          <li>You assume all risk. We provide no warranty against bricked modules.</li>
        </ul>
        <div className="flex gap-2 mt-7">
          <Button data-testid="ecu-safety-ack" onClick={onAck}
            className="rounded-none bg-amber-500 hover:bg-amber-400 text-black font-bold uppercase tracking-widest text-xs">
            I UNDERSTAND — CONTINUE
          </Button>
          <Button data-testid="ecu-safety-cancel" onClick={onCancel} variant="outline"
            className="rounded-none border-zinc-700 bg-transparent text-zinc-300 text-xs uppercase tracking-widest">
            <ArrowLeft className="w-4 h-4" /> BACK TO DASHBOARD
          </Button>
        </div>
      </div>
    </div>
  );
}

function ConnectionPill({ mode, adapter }) {
  const color = mode === "bluetooth" ? "bg-emerald-500" : mode === "demo" ? "bg-amber-400" : mode === "connecting" ? "bg-cyan-400 animate-pulse" : "bg-zinc-600";
  return (
    <div className="hidden sm:flex items-center gap-2 border border-zinc-800 bg-zinc-950 px-3 py-1.5" data-testid="ecu-connection-pill">
      <span className={`w-2 h-2 rounded-full ${color}`} />
      <span className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-400">
        {mode === "idle" ? "OFFLINE" : (adapter || mode.toUpperCase())}
      </span>
    </div>
  );
}

function EcuIdResults({ results }) {
  const rows = [
    ["VIN",             results.vin],
    ["Calibration ID",  results.calibrationId],
    ["Software Version",results.swVersion],
    ["ECU Serial",      results.ecuSerial],
    ["ECU Hardware",    results.ecuHardware],
    ["Spare Number",    results.spareNumber],
  ];
  const copyAll = () => {
    const lines = rows.map(([k, v]) => `${k}: ${v?.ok ? v.value : (v?.error || "—")}`);
    try { navigator.clipboard.writeText(lines.join("\n")); toast.success("Copied to clipboard"); } catch { toast.error("Clipboard blocked"); }
  };
  return (
    <div className="border border-zinc-800 bg-[#050505] divide-y divide-zinc-900" data-testid="ecu-id-results">
      <div className="px-3 py-2 flex justify-between items-center">
        <span className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">READOUT</span>
        <button data-testid="ecu-id-copy" onClick={copyAll}
          className="text-[10px] text-cyan-300 hover:text-cyan-100 uppercase tracking-widest font-mono-data flex items-center gap-1">
          <Copy className="w-3 h-3" /> COPY ALL
        </button>
      </div>
      {rows.map(([label, val]) => (
        <div key={label} className="px-3 py-2 grid grid-cols-[160px_1fr] gap-3 items-baseline" data-testid={`ecu-id-row-${label.toLowerCase().replace(/\s+/g, "-")}`}>
          <span className="font-mono-data text-[11px] uppercase tracking-widest text-zinc-500">{label}</span>
          {val?.ok ? (
            <span className="font-mono-data text-sm text-white break-all">{val.value || <em className="text-zinc-600">(empty)</em>}</span>
          ) : (
            <span className="font-mono-data text-sm text-red-400">— {val?.error || "no data"}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function ForeignPidGrid({ pids, values }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2" data-testid="ford-pid-grid">
      {pids.map((p) => {
        const v = values[p.pid];
        const display = v === null || v === undefined ? "—" : v;
        return (
          <div key={p.pid} className="border border-zinc-800 bg-[#050505] p-3" data-testid={`ford-pid-${p.pid}`}>
            <div className="flex justify-between items-baseline">
              <span className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">{p.name}</span>
              <span className="font-mono-data text-[9px] text-zinc-700">22 {p.pid}</span>
            </div>
            <div className="font-mono-data text-2xl text-white font-bold mt-1">
              {display}<span className="text-zinc-500 text-sm ml-1">{p.unit}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function WriteDryRunPanel() {
  const [didHex, setDidHex] = useState("F18B");
  const [hexData, setHexData] = useState("");
  const [generated, setGenerated] = useState(null);

  const build = () => {
    try {
      const did = parseInt(didHex.replace(/[^0-9A-Fa-f]/g, ""), 16);
      if (Number.isNaN(did)) throw new Error("Invalid DID — use 4 hex chars (e.g. F18B)");
      const bytes = hexData
        .replace(/0x/gi, "")
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((s) => {
          const b = parseInt(s, 16);
          if (Number.isNaN(b) || b < 0 || b > 0xFF) throw new Error(`Bad byte: ${s}`);
          return b;
        });
      // 0x2E = WriteDataByIdentifier
      const frame = [0x2E, (did >> 8) & 0xFF, did & 0xFF, ...bytes]
        .map((b) => b.toString(16).toUpperCase().padStart(2, "0"))
        .join(" ");
      setGenerated(frame);
    } catch (e) {
      setGenerated(null);
      toast.error(e.message);
    }
  };

  return (
    <section className="border border-amber-900 bg-amber-950/10 p-5" data-testid="write-dryrun-section">
      <div className="flex items-start gap-3 mb-3">
        <FileCode className="w-5 h-5 text-amber-400 mt-0.5" />
        <div>
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-amber-400">UDS_0x2E · WRITE_DATA · DRY_RUN</div>
          <h3 className="font-display text-xl mt-1">Flash Frame Inspector</h3>
          <p className="text-xs text-zinc-400 mt-1 max-w-xl">
            Generates (but never sends) the byte stream a future build would transmit to write a Data Identifier. Use this
            to audit what a tune flash would look like on the wire.
          </p>
        </div>
      </div>
      <div className="grid sm:grid-cols-[140px_1fr_auto] gap-3 items-end">
        <div>
          <label className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">DID (4-hex)</label>
          <input
            data-testid="write-did-input"
            type="text"
            value={didHex}
            onChange={(e) => setDidHex(e.target.value.toUpperCase())}
            spellCheck={false}
            className="mt-1 w-full bg-zinc-900 border border-zinc-800 text-white px-3 py-2 font-mono-data text-sm focus:outline-none focus:border-cyan-400"
            placeholder="F18B"
          />
        </div>
        <div>
          <label className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">DATA (hex bytes, space-separated)</label>
          <input
            data-testid="write-data-input"
            type="text"
            value={hexData}
            onChange={(e) => setHexData(e.target.value)}
            spellCheck={false}
            className="mt-1 w-full bg-zinc-900 border border-zinc-800 text-white px-3 py-2 font-mono-data text-sm focus:outline-none focus:border-cyan-400"
            placeholder="41 42 43 31 32 33"
          />
        </div>
        <Button data-testid="write-build-btn" onClick={build}
          className="rounded-none bg-amber-500 hover:bg-amber-400 text-black font-bold uppercase tracking-widest text-xs">
          BUILD FRAME
        </Button>
      </div>
      {generated && (
        <div className="mt-4 border border-zinc-800 bg-[#050505] p-3" data-testid="write-frame-output">
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 mb-1">
            // SIMULATED_TX (NOT TRANSMITTED)
          </div>
          <code className="font-mono-data text-base text-amber-300 break-all">{generated}</code>
        </div>
      )}
    </section>
  );
}

function SecurityNotice() {
  return (
    <section className="border border-zinc-800 bg-[#050505] p-5">
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">// PROTOCOL_NOTES</div>
      <div className="mt-3 text-xs text-zinc-400 leading-relaxed space-y-2">
        <p>
          <strong className="text-white">SecurityAccess (0x27)</strong> requires a per-vehicle seed/key algorithm Ford treats
          as a trade secret. We expose <code className="text-cyan-300">requestSeed()</code> for inspection but no key derivation
          ships in this build. A future update will accept an external <code className="text-cyan-300">.seedkey</code> license
          file users obtain separately, enabling unlock of <code className="text-cyan-300">programmingSession (0x10 0x02)</code>
          and the full RequestDownload → TransferData → RequestTransferExit flash sequence.
        </p>
        <p>
          <strong className="text-white">Wire setup:</strong> ISO-15765-4 CAN 11-bit @ 500 kbps, tx 0x7E0, rx 0x7E8, flow
          control auto. Multi-frame RX is handled transparently by ELM327 v1.4b+. PCI byte framing for multi-frame TX is
          stubbed for the future flash path.
        </p>
      </div>
    </section>
  );
}

// ── Demo data fixtures ──────────────────────────────────────────────────
const DEMO_ECU_ID = {
  vin:            { ok: true, value: "1FTFW1EG8GFA90140" },
  calibrationId:  { ok: true, value: "GR3A-14C204-CF" },
  swVersion:      { ok: true, value: "1.0.4" },
  ecuSerial:      { ok: true, value: "FORD-PCM-2016-001" },
  ecuHardware:    { ok: true, value: "Continental SIM2K-251" },
  spareNumber:    { ok: true, value: "GL3A-12A650-LB" },
};

function demoValueFor(def) {
  const t = Date.now() / 1000;
  switch (def.name) {
    case "Spark advance (commanded)":     return Math.round((24 + Math.sin(t / 2) * 6) * 10) / 10;
    case "Knock retard":                  return Math.max(0, Math.round((1.5 + Math.sin(t / 3) * 2) * 10) / 10);
    case "Boost actual (intake manifold)":return Math.round((14 + Math.sin(t) * 6) * 10) / 10;
    case "Boost desired":                 return Math.round((16 + Math.sin(t + 0.4) * 6) * 10) / 10;
    case "AFR Bank 1 commanded":          return Math.round((12.6 + Math.sin(t * 0.7) * 0.6) * 100) / 100;
    case "Engine oil temperature":        return Math.round(200 + Math.sin(t / 8) * 10);
    case "Trans fluid temperature":       return Math.round(180 + Math.sin(t / 10) * 12);
    case "Trans gear (current)":          return 1 + Math.floor(Math.abs(Math.sin(t / 6)) * 9);
    case "Fuel rail pressure (high-side)":return Math.round(2900 + Math.sin(t * 0.5) * 200);
    case "Engine oil life remaining":     return Math.max(0, Math.round(74 - (t % 100) / 50));
    default:                              return Math.round(Math.sin(t) * 100) / 10;
  }
}
