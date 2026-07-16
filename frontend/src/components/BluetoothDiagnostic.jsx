/**
 * Bluetooth Diagnostic — probes each step of the Classic BT connection
 * pipeline and surfaces green/red checkmarks so users can see exactly
 * WHERE it's stuck (permission denied? radio off? no paired device?
 * plugin missing?) instead of staring at an infinite spinner.
 *
 * Each check has a hard timeout so a hanging Android promise resolves
 * as a "fail" instead of freezing the diagnostic UI. Failures show a
 * targeted fix hint (Open App Settings, pair via Android Settings, etc.)
 */
import React, { useState, useCallback } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { CheckCircle2, XCircle, Loader2, Circle, Stethoscope, ExternalLink } from "lucide-react";

const CHECK_TIMEOUT_MS = 6000;

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

async function openAppSettings() {
  try {
    const capMod = await import("@capacitor/app").catch(() => null);
    if (capMod?.App?.openSettings) {
      await capMod.App.openSettings();
      return;
    }
  } catch (err) {
    console.warn("openSettings via @capacitor/app failed:", err?.message);
  }
  try {
    window.location.href = "intent://settings#Intent;action=android.settings.APPLICATION_DETAILS_SETTINGS;data=package:com.f150tune.app;end";
  } catch (err) {
    console.warn("intent fallback failed:", err?.message);
  }
}

const CHECKS = [
  {
    id: "native",
    label: "Running as native Android APK",
    run: async () => {
      const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform?.());
      if (!isNative) throw new Error("Not a native APK — you're likely on the web preview. Classic Bluetooth only works in the installed Android app.");
      return { ok: true, detail: "Capacitor native platform detected" };
    },
    fix: null,
  },
  {
    id: "plugin",
    label: "Bluetooth Serial plugin loaded",
    run: async () => {
      const mod = await withTimeout(import("bluetooth-serial"), CHECK_TIMEOUT_MS);
      const bt = mod?.BluetoothSerial;
      if (!bt) throw new Error("Plugin didn't expose BluetoothSerial. APK may be stale — rebuild via GitHub Actions.");
      return { ok: true, detail: "Glavotaner bluetooth-serial ready" };
    },
    fix: null,
  },
  {
    id: "permissions",
    label: "Nearby devices permission granted",
    run: async () => {
      const { BluetoothSerial: bt } = await import("bluetooth-serial");
      // First, request perms (idempotent). Android auto-declines to prompt again
      // if the user permanently denied — that's the case we want to catch.
      try {
        await withTimeout(bt.requestPermissions({ permissions: ["scan", "connect"] }), CHECK_TIMEOUT_MS);
      } catch (err) {
        // Old Androids may not have this — soft-fail here, we verify with checkPermissions
      }
      if (typeof bt.checkPermissions !== "function") {
        return { ok: true, detail: "Older Android — perms auto-granted at install time" };
      }
      const c = await withTimeout(bt.checkPermissions(), CHECK_TIMEOUT_MS);
      const denied = [];
      if (c.scan && c.scan !== "granted") denied.push(`scan=${c.scan}`);
      if (c.connect && c.connect !== "granted") denied.push(`connect=${c.connect}`);
      if (denied.length > 0) {
        throw new Error(`Denied: ${denied.join(", ")}. Tap Open App Settings below and enable Nearby devices.`);
      }
      return { ok: true, detail: "scan=granted, connect=granted" };
    },
    fix: { label: "OPEN APP SETTINGS", action: openAppSettings },
  },
  {
    id: "enabled",
    label: "Bluetooth radio is ON",
    run: async () => {
      const { BluetoothSerial: bt } = await import("bluetooth-serial");
      const state = await withTimeout(bt.isEnabled(), CHECK_TIMEOUT_MS);
      if (!state?.isEnabled) {
        throw new Error("Bluetooth is turned off. Pull down the quick-settings shade and tap the Bluetooth tile.");
      }
      return { ok: true, detail: "Radio enabled" };
    },
    fix: null,
  },
  {
    id: "paired",
    label: "At least one Bluetooth device paired",
    run: async () => {
      const { BluetoothSerial: bt } = await import("bluetooth-serial");
      const res = await withTimeout(bt.list(), CHECK_TIMEOUT_MS);
      const devices = res?.devices || [];
      if (devices.length === 0) {
        throw new Error("No paired devices. In Android Settings → Bluetooth, pair your OBD-II adapter first (PIN 1234 or 0000).");
      }
      const obdRegex = /(elm|obd|icar|vgate|vlinker|obdii|bluedriver|veepeak|v-?link)/i;
      const obd = devices.find((d) => obdRegex.test(d.name || ""));
      const label = obd
        ? `Found OBD adapter: ${obd.name} (${obd.address})`
        : `${devices.length} paired device${devices.length === 1 ? "" : "s"} — but none look like an OBD adapter`;
      return { ok: true, detail: label, warn: !obd, devices };
    },
    fix: null,
  },
];

export default function BluetoothDiagnostic({ open, onOpenChange }) {
  const [results, setResults] = useState({});   // { id: { status, detail, error } }
  const [running, setRunning] = useState(false);

  const runAll = useCallback(async () => {
    setRunning(true);
    setResults({});
    const next = {};
    for (const check of CHECKS) {
      next[check.id] = { status: "running" };
      setResults({ ...next });
      try {
        const out = await check.run();
        next[check.id] = {
          status: out.warn ? "warn" : "pass",
          detail: out.detail,
          devices: out.devices,
        };
      } catch (err) {
        next[check.id] = {
          status: "fail",
          error: err?.message || String(err),
        };
        setResults({ ...next });
        // Stop the chain on hard failures (except the last "paired" check —
        // even without OBD adapter paired, permission/radio checks up to
        // this point are still valuable info)
        if (check.id !== "paired") break;
      }
      setResults({ ...next });
    }
    setRunning(false);
  }, []);

  const iconFor = (status) => {
    if (status === "running") return <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />;
    if (status === "pass") return <CheckCircle2 className="w-4 h-4 text-emerald-400" />;
    if (status === "warn") return <CheckCircle2 className="w-4 h-4 text-amber-400" />;
    if (status === "fail") return <XCircle className="w-4 h-4 text-red-400" />;
    return <Circle className="w-4 h-4 text-zinc-700" />;
  };

  const anyFail = Object.values(results).some((r) => r.status === "fail");
  const allPass = CHECKS.every((c) => results[c.id]?.status === "pass" || results[c.id]?.status === "warn");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-950 border border-zinc-800 text-white max-w-md" data-testid="bt-diagnostic-modal">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-cyan-300 font-mono-data uppercase tracking-widest text-sm">
            <Stethoscope className="w-4 h-4" />
            BLUETOOTH_DIAGNOSTIC
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-2">
          {CHECKS.map((check) => {
            const r = results[check.id] || { status: "idle" };
            return (
              <div
                key={check.id}
                data-testid={`bt-check-${check.id}`}
                className="border border-zinc-800 bg-zinc-900/50 px-3 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <div className="shrink-0">{iconFor(r.status)}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-zinc-200">{check.label}</div>
                    {r.detail && (
                      <div className="text-[10px] text-zinc-500 font-mono-data mt-0.5 break-words">
                        {r.detail}
                      </div>
                    )}
                    {r.error && (
                      <div className="text-[10px] text-red-300 font-mono-data mt-1 leading-relaxed break-words">
                        {r.error}
                      </div>
                    )}
                  </div>
                </div>
                {r.status === "fail" && check.fix && (
                  <button
                    type="button"
                    data-testid={`bt-fix-${check.id}`}
                    onClick={check.fix.action}
                    className="mt-2 w-full text-[10px] uppercase tracking-widest text-cyan-300 border border-cyan-800 bg-cyan-950/30 hover:bg-cyan-900/40 px-3 py-1.5 flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {check.fix.label}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {!running && Object.keys(results).length === 0 && (
          <div className="text-xs text-zinc-500 leading-relaxed">
            This runs 5 quick checks to pinpoint why Bluetooth isn&apos;t connecting.
            Each check has a 6-second timeout so nothing can freeze up.
          </div>
        )}

        {!running && allPass && (
          <div className="border border-emerald-900 bg-emerald-950/40 text-emerald-300 text-xs px-3 py-2 font-mono-data" data-testid="bt-diag-all-pass">
            ✓ ALL_CHECKS_PASSED — the Connect button should work now.
          </div>
        )}

        {!running && anyFail && (
          <div className="border border-red-900 bg-red-950/40 text-red-300 text-xs px-3 py-2 font-mono-data" data-testid="bt-diag-has-fail">
            ✗ Fix the failing step above, then RUN AGAIN.
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <Button
            data-testid="bt-diag-run-btn"
            onClick={runAll}
            disabled={running}
            className="flex-1 bg-cyan-500 hover:bg-cyan-400 text-black font-mono-data uppercase tracking-widest text-xs"
          >
            {running ? "RUNNING…" : Object.keys(results).length > 0 ? "RUN AGAIN" : "RUN DIAGNOSTIC"}
          </Button>
          <Button
            data-testid="bt-diag-close-btn"
            onClick={() => onOpenChange(false)}
            variant="outline"
            className="bg-transparent border-zinc-700 text-zinc-400 hover:text-white font-mono-data uppercase tracking-widest text-xs"
          >
            CLOSE
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
