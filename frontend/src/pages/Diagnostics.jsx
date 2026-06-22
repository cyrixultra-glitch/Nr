import React, { useEffect, useState } from "react";
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { API, apiMode } from "../lib/api";

/**
 * On-device diagnostics. Renders at /#/diag (HashRouter). Does NOT depend
 * on the API working at startup, so it's always reachable even when the
 * Dashboard can't load. Pings each critical endpoint with BOTH transports
 * (CapacitorHttp native + fetch via WebView) and shows raw status, timing,
 * and the first 200 bytes of the response — so we can finally diagnose
 * "why does this 404 on Android when it doesn't on the web".
 */
const BUILD_TAG = "BUILD_v21_RealFixes_2026-02-22";

const ENDPOINTS = [
  { method: "GET", path: "/engines" },
  { method: "GET", path: "/vehicles" },
  { method: "GET", path: "/tunes" },
];

export default function Diagnostics() {
  const [info, setInfo] = useState(null);
  const [results, setResults] = useState([]);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setInfo({
      build: BUILD_TAG,
      transport: apiMode,
      platform: safe(() => Capacitor.getPlatform?.()) || "?",
      isNative: !!safe(() => Capacitor.isNativePlatform?.()),
      backendUrl: process.env.REACT_APP_BACKEND_URL || "(empty)",
      apiBase: API,
      location: safe(() => window.location.href) || "?",
      origin: safe(() => window.location.origin) || "?",
      ua: safe(() => navigator.userAgent) || "?",
      hasCapacitorHttp: typeof CapacitorHttp?.request === "function",
      hasFetch: typeof fetch === "function",
      hasXHR: typeof XMLHttpRequest === "function",
      hasSW: "serviceWorker" in (typeof navigator !== "undefined" ? navigator : {}),
    });
  }, []);

  const run = async () => {
    setRunning(true);
    const acc = [];
    for (const ep of ENDPOINTS) {
      acc.push(await ping("CapacitorHttp", ep));
      setResults([...acc]);
      acc.push(await ping("fetch", ep));
      setResults([...acc]);
    }
    setRunning(false);
  };

  useEffect(() => { run(); /* eslint-disable-next-line */ }, []);

  return (
    <div style={S.page}>
      <h1 style={S.h1}>F150//TUNE · DIAGNOSTICS</h1>
      <div style={S.note}>
        Send this whole screen to the dev. This page never calls the failing API path —
        it should always render even if everything else 404s.
      </div>

      <Section title="ENVIRONMENT">
        {info && Object.entries(info).map(([k, v]) => (
          <Row key={k} k={k} v={String(v)} />
        ))}
      </Section>

      <Section title="ENDPOINT TESTS">
        <button onClick={run} disabled={running} style={S.btn} data-testid="diag-run-btn">
          {running ? "RUNNING…" : "RE-RUN TESTS"}
        </button>
        {results.length === 0 && (
          <div style={S.dim}>No results yet.</div>
        )}
        {results.map((r) => (
          <ResultRow key={`${r.transport}|${r.url}|${r.ms}`} r={r} />
        ))}
      </Section>

      <div style={{ marginTop: 24 }}>
        <a href="#/" style={S.link}>← BACK TO DASHBOARD</a>
      </div>
    </div>
  );
}

function ping(transport, ep) {
  const url = `${API}${ep.path}`;
  const t0 = Date.now();
  if (transport === "CapacitorHttp") {
    return CapacitorHttp.request({ url, method: ep.method, headers: { Accept: "application/json" } })
      .then((resp) => ({
        transport, method: ep.method, url, ok: resp.status >= 200 && resp.status < 300,
        status: resp.status, ms: Date.now() - t0,
        body: previewBody(resp.data),
        headers: resp.headers,
      }))
      .catch((e) => ({
        transport, method: ep.method, url, ok: false, status: "ERR", ms: Date.now() - t0,
        body: `${e?.message || e}`, headers: null,
      }));
  }
  return fetch(url, { method: ep.method, headers: { Accept: "application/json" } })
    .then(async (resp) => {
      const text = await resp.text().catch(() => "");
      return {
        transport, method: ep.method, url, ok: resp.ok, status: resp.status, ms: Date.now() - t0,
        body: previewBody(text), headers: Object.fromEntries(resp.headers.entries()),
      };
    })
    .catch((e) => ({
      transport, method: ep.method, url, ok: false, status: "ERR", ms: Date.now() - t0,
      body: `${e?.message || e}`, headers: null,
    }));
}

function previewBody(b) {
  try {
    if (b == null) return "(empty)";
    if (typeof b === "string") return b.slice(0, 240);
    return JSON.stringify(b).slice(0, 240);
  } catch { return "(unstringifiable)"; }
}

function safe(fn) { try { return fn(); } catch { return null; } }

function Section({ title, children }) {
  return (
    <div style={S.section}>
      <div style={S.sectionTitle}>{title}</div>
      <div>{children}</div>
    </div>
  );
}

function Row({ k, v }) {
  return (
    <div style={S.row}>
      <span style={S.key}>{k}:</span>
      <span style={S.val}>{v}</span>
    </div>
  );
}

function ResultRow({ r }) {
  const okColor = r.ok ? "#86efac" : "#fca5a5";
  return (
    <div style={{ ...S.result, borderColor: r.ok ? "#166534" : "#991b1b" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <span style={{ color: "#06b6d4", fontWeight: "bold" }}>{r.transport}</span>
        <span style={{ color: "#a1a1aa" }}>{r.method}</span>
        <span style={{ color: okColor, fontWeight: "bold" }}>{r.status}</span>
        <span style={{ color: "#71717a" }}>{r.ms}ms</span>
      </div>
      <div style={{ color: "#71717a", marginTop: 4, fontSize: 11 }}>{r.url}</div>
      <pre style={S.pre}>{r.body}</pre>
      {r.headers && (
        <details>
          <summary style={{ color: "#71717a", fontSize: 11, cursor: "pointer" }}>headers</summary>
          <pre style={S.pre}>{JSON.stringify(r.headers, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

const S = {
  page: { background: "#0A0A0B", color: "#fff", minHeight: "100vh", padding: 20,
          fontFamily: "monospace", fontSize: 12, lineHeight: 1.5, wordBreak: "break-word" },
  h1: { color: "#f59e0b", fontSize: 16, letterSpacing: 2, marginBottom: 8 },
  note: { color: "#71717a", fontSize: 11, marginBottom: 16 },
  section: { marginTop: 20, border: "1px solid #27272a", padding: 12, background: "#0F0F10" },
  sectionTitle: { color: "#06b6d4", fontSize: 11, letterSpacing: 2, marginBottom: 10 },
  row: { display: "flex", gap: 8, padding: "2px 0", borderBottom: "1px dashed #1f1f22" },
  key: { color: "#71717a", minWidth: 130 },
  val: { color: "#e4e4e7", wordBreak: "break-all", flex: 1 },
  dim: { color: "#71717a", fontSize: 11, marginTop: 8 },
  result: { border: "1px solid", padding: 10, marginTop: 8, background: "#000" },
  pre: { background: "#18181b", padding: 8, marginTop: 6, color: "#e4e4e7",
         whiteSpace: "pre-wrap", border: "1px solid #27272a", fontSize: 11 },
  btn: { background: "#06b6d4", color: "#000", border: 0, padding: "8px 14px",
         fontFamily: "monospace", letterSpacing: 2, fontWeight: "bold", cursor: "pointer", marginBottom: 12 },
  link: { color: "#06b6d4", textDecoration: "none", fontSize: 11, letterSpacing: 2 },
};
