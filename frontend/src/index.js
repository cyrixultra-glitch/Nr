import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/index.css";
import App from "@/App";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

// Detect Capacitor native shell so we can branch behaviour (no service worker,
// surface errors on-screen, etc.) without crashing in the browser.
function isNativeCapacitor() {
  try {
    return !!window.Capacitor?.isNativePlatform?.();
  } catch {
    return false;
  }
}

// Surface unhandled errors visibly on Android — otherwise a JS crash just
// renders a black screen and the user has no idea what happened.
function showFatalError(err) {
  try {
    const root = document.getElementById("root");
    if (!root) return;
    // Escape everything we splice into innerHTML. Even values we "trust"
    // (buildTag, env vars) get sanitized so a poisoned build config or
    // hostile env override can't inject <script>.
    const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const safeStack = esc(err?.stack || err?.message || err || "Unknown error");
    const backend = esc(process.env.REACT_APP_BACKEND_URL || "(empty / not set)");
    const platform = esc((() => { try { return window.Capacitor?.getPlatform?.() || "web"; } catch { return "?"; } })());
    const buildTag = esc("BUILD_v22_AutoBT_2026-02-22");  // bump this every code change so we KNOW the new APK is the one installed
    const userAgent = esc(navigator.userAgent || "?");
    const errText = String(err?.message || err || "");
    const isColdStartHint = /\b50[234]\b/.test(errText);
    root.innerHTML = `
      <div style="background:#0A0A0B;color:#fff;min-height:100vh;padding:20px;font-family:monospace;font-size:12px;line-height:1.5;overflow:auto;word-break:break-word;">
        <div style="color:#f59e0b;font-weight:bold;letter-spacing:2px;text-transform:uppercase;margin-bottom:6px;">F150//TUNE — startup error</div>
        <div style="color:#71717a;font-size:11px;margin-bottom:10px;">If you see this, the app crashed on startup. Send this whole screen (scroll all the way down) to the dev.</div>
        <div style="background:#052e16;border:1px solid #166534;color:#86efac;padding:8px;margin-bottom:10px;font-size:11px;">
          <div><span style="color:#71717a;">build:</span> ${buildTag}</div>
          <div><span style="color:#71717a;">platform:</span> ${platform}</div>
          <div><span style="color:#71717a;">backend_url:</span> ${backend}</div>
          <div><span style="color:#71717a;">ua:</span> ${userAgent}</div>
        </div>
        <pre style="background:#18181b;padding:10px;border:1px solid #27272a;white-space:pre-wrap;color:#fca5a5;font-size:11px;max-height:30vh;overflow:auto;">${safeStack}</pre>

        ${isColdStartHint ? `
        <div style="background:#0c1729;border:1px solid #1d4ed8;color:#bfdbfe;padding:10px;margin-top:12px;font-size:11px;">
          <div style="font-weight:bold;letter-spacing:1px;margin-bottom:4px;">▶ LIKELY CAUSE: SERVER COLD-START</div>
          The error mentions 502 / 503 / 504 — that's Cloudflare telling us the backend
          didn't respond in time. The Emergent preview pod hibernates after inactivity
          and takes a few seconds to wake up.
          <br><br>
          <b>Try this:</b> wait 10 seconds, then tap RELOAD APP below. If it still fails,
          run diagnostics — if you see 502 again the origin needs more time / restart.
        </div>` : ""}

        <div style="background:#0F0F10;border:1px solid #27272a;padding:10px;margin-top:14px;">
          <div style="color:#06b6d4;letter-spacing:2px;font-weight:bold;margin-bottom:8px;">► INLINE NETWORK DIAGNOSTICS</div>
          <div style="color:#71717a;font-size:11px;margin-bottom:8px;">Tap the button. We'll hit each endpoint from your phone twice — once via Capacitor's native HTTP, once via the WebView's fetch — and show what comes back.</div>
          <button id="_f150_diag_run" style="background:#06b6d4;color:#000;border:0;padding:8px 14px;font-family:monospace;letter-spacing:2px;font-weight:bold;cursor:pointer;">RUN DIAGNOSTICS</button>
          <div id="_f150_diag_out" style="margin-top:10px;"></div>
        </div>

        <div style="margin-top:14px;color:#71717a;font-size:12px;">
          <a id="_f150_reload" href="#/" style="color:#06b6d4;">RELOAD APP</a>
        </div>
      </div>`;

    // Wire RELOAD (no javascript: URL — some WebViews block those).
    document.getElementById("_f150_reload")?.addEventListener("click", (e) => {
      e.preventDefault();
      window.location.reload();
    });

    // Wire the inline diagnostics button. We do the tests right here without
    // needing React to mount, so it works even when the app crashes on boot.
    document.getElementById("_f150_diag_run")?.addEventListener("click", () => {
      runInlineDiagnostics().catch((e) => {
        const out = document.getElementById("_f150_diag_out");
        if (out) out.textContent = "Diagnostic runner crashed: " + (e?.message || e);
      });
    });
  } catch {
    document.body.style.background = "#0A0A0B";
    document.body.style.color = "#fff";
    document.body.innerText = "F150//TUNE startup error: " + (err?.message || err);
  }
}

async function runInlineDiagnostics() {
  const out = document.getElementById("_f150_diag_out");
  if (!out) return;
  // "Running…" indicator — build with DOM APIs, no innerHTML for user-visible text.
  out.replaceChildren();
  const runningEl = document.createElement("div");
  runningEl.style.cssText = "color:#71717a;font-size:11px;";
  runningEl.textContent = "Running…";
  out.appendChild(runningEl);

  const backend = process.env.REACT_APP_BACKEND_URL;
  const apiBase = `${backend}/api`;
  const paths = ["/engines", "/vehicles", "/tunes"];

  let CapHttp = null;
  try { CapHttp = (await import("@capacitor/core")).CapacitorHttp; } catch (_e) { CapHttp = null; }

  const rows = [];
  const renderHTML = () => rows.join("");
  const flush = () => { out.innerHTML = renderHTML(); };

  for (const p of paths) {
    const url = apiBase + p;
    // CapacitorHttp
    if (CapHttp?.request) {
      const t0 = Date.now();
      try {
        const resp = await CapHttp.request({ url, method: "GET", headers: { Accept: "application/json" } });
        rows.push(diagRow("CapacitorHttp", "GET", url, resp.status, Date.now() - t0, resp.data, resp.headers));
      } catch (e) {
        rows.push(diagRow("CapacitorHttp", "GET", url, "ERR", Date.now() - t0, String(e?.message || e), null));
      }
      flush();
    } else {
      rows.push(diagRow("CapacitorHttp", "GET", url, "n/a", 0, "(@capacitor/core not loaded)", null));
      flush();
    }
    // fetch
    {
      const t0 = Date.now();
      try {
        const resp = await fetch(url, { method: "GET", headers: { Accept: "application/json" } });
        const text = await resp.text().catch(() => "");
        const headers = {};
        try {
          resp.headers.forEach((v, k) => { headers[k] = v; });
        } catch (headerErr) {
          console.debug("[diag] header iteration failed:", headerErr?.message);
        }
        rows.push(diagRow("fetch", "GET", url, resp.status, Date.now() - t0, text, headers));
      } catch (e) {
        rows.push(diagRow("fetch", "GET", url, "ERR", Date.now() - t0, String(e?.message || e), null));
      }
      flush();
    }
  }
}

function diagRow(transport, method, url, status, ms, body, headers) {
  const ok = typeof status === "number" && status >= 200 && status < 300;
  const statusColor = ok ? "#86efac" : "#fca5a5";
  const borderColor = ok ? "#166534" : "#991b1b";
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const bodyPreview = typeof body === "string" ? body.slice(0, 400) : (() => {
    try { return JSON.stringify(body).slice(0, 400); } catch { return "(unstringifiable)"; }
  })();
  const headersBlock = headers ? `<details style="margin-top:4px;"><summary style="color:#71717a;font-size:10px;cursor:pointer;">response headers</summary><pre style="background:#18181b;padding:6px;color:#a1a1aa;font-size:10px;white-space:pre-wrap;border:1px solid #27272a;margin-top:4px;">${esc(JSON.stringify(headers, null, 2))}</pre></details>` : "";
  return `
    <div style="border:1px solid ${borderColor};padding:8px;margin-top:6px;background:#000;font-size:11px;">
      <div><span style="color:#06b6d4;font-weight:bold;">${esc(transport)}</span>
           <span style="color:#a1a1aa;"> ${esc(method)}</span>
           <span style="color:${statusColor};font-weight:bold;"> ${esc(String(status))}</span>
           <span style="color:#71717a;"> ${ms}ms</span></div>
      <div style="color:#71717a;font-size:10px;margin-top:2px;">${esc(url)}</div>
      <pre style="background:#18181b;padding:6px;color:#e4e4e7;font-size:11px;white-space:pre-wrap;border:1px solid #27272a;margin-top:6px;">${esc(bodyPreview) || "(empty)"}</pre>
      ${headersBlock}
    </div>`;
}

// Filter benign errors that shouldn't take down the whole app:
//   - Unregistered Capacitor plugin proxies throw "X.then() is not
//     implemented on android" — but every call site of ours already has a
//     try/catch fallback. If one slips through we still don't want the
//     fatal-error overlay to hide a working app.
//   - ResizeObserver loop limit / chunk load notifications.
function isBenign(err) {
  const msg = String(err?.message || err || "");
  if (/is not implemented on (android|ios|web)/i.test(msg)) return true;
  if (/ResizeObserver loop/i.test(msg)) return true;
  return false;
}

window.addEventListener("error", (e) => {
  const err = e.error || e.message;
  if (isBenign(err)) { console.warn("[benign error suppressed]", err); return; }
  showFatalError(err);
});
window.addEventListener("unhandledrejection", (e) => {
  if (isBenign(e.reason)) { console.warn("[benign rejection suppressed]", e.reason); e.preventDefault?.(); return; }
  showFatalError(e.reason);
});

// Diagnostic boot indicator — visible in the top-left corner for 8s after
// index.js runs. If you see "BOOT_OK", JS loaded. If you DON'T, the bundle
// didn't execute and the issue is asset loading, not React.
try {
  const bootEl = document.createElement("div");
  bootEl.id = "_f150_boot_indicator";
  bootEl.style.cssText = "position:fixed;top:8px;left:8px;background:#06B6D4;color:#000;padding:4px 8px;font-family:monospace;font-size:10px;font-weight:bold;letter-spacing:1px;z-index:99999;";
  const platform = (() => { try { return window.Capacitor?.getPlatform?.() || "web"; } catch { return "?"; } })();
  const backend = process.env.REACT_APP_BACKEND_URL || "(empty)";
  bootEl.textContent = `BOOT_OK · BUILD_v22_AutoBT · ${platform}`;
  document.body.appendChild(bootEl);
  setTimeout(() => {
    try {
      bootEl.remove();
    } catch (removeErr) {
      console.debug("[boot] indicator removal ignored:", removeErr?.message);
    }
  }, 8000);
} catch (err) {
  console.warn("boot indicator failed:", err);
}

// In native Capacitor, reset the route hash to "/" on every fresh launch.
// HashRouter persists the last URL across app restarts — but after an APK
// reinstall the cached hash often points to a deleted vehicle/tune ID,
// which then 404s on initial data fetch and breaks the app.
try {
  if (isNativeCapacitor() && window.location.hash && window.location.hash !== "#/" && window.location.hash !== "#" && window.location.hash !== "#/diag") {
    console.info("Resetting stale native route hash:", window.location.hash);
    window.history.replaceState(null, "", window.location.pathname + "#/");
  }
} catch (err) {
  console.warn("hash reset failed:", err);
}

// Build-time platform flag. The Android Capacitor CI sets
// REACT_APP_PLATFORM=android in frontend/.env before `yarn build`, which CRA
// substitutes into the bundle at compile time. We use this instead of the
// runtime isNativeCapacitor() guard because the runtime check happens AFTER
// the SW-registration code runs — the Capacitor global isn't installed
// until later in the boot sequence, so a race could let the SW slip in.
const IS_ANDROID_BUILD = process.env.REACT_APP_PLATFORM === "android";

// Belt-and-suspenders: if a previous PWA install left a service worker
// registered, kill it on every native launch. SW + Capacitor's HTTP bridge
// can interact in surprising ways and we never want SW intercepting
// requests inside the APK.
try {
  if ((IS_ANDROID_BUILD || isNativeCapacitor()) && "serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistrations?.()
      .then((regs) => regs.forEach((r) => r.unregister().catch(() => {})))
      .catch(() => {});
  }
} catch (err) {
  console.warn("SW unregister failed:", err);
}

try {
  const root = ReactDOM.createRoot(document.getElementById("root"));
  root.render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </React.StrictMode>,
  );
} catch (err) {
  showFatalError(err);
}

// Register service worker for PWA install + offline shell — but NEVER inside
// the Capacitor native shell. We use the BUILD-TIME flag (REACT_APP_PLATFORM)
// so that even if isNativeCapacitor() hasn't initialised yet, the SW
// registration code is dead-stripped from the Android bundle entirely.
if (
  !IS_ANDROID_BUILD &&
  !isNativeCapacitor() &&
  "serviceWorker" in navigator &&
  (process.env.NODE_ENV === "production" || process.env.REACT_APP_ENABLE_SW === "true")
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/service-worker.js")
      .catch((err) => console.warn("SW registration failed:", err));
  });
}
