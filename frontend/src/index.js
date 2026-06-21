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
    const safeStack = String(err?.stack || err?.message || err || "Unknown error")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const backend = process.env.REACT_APP_BACKEND_URL || "(empty / not set)";
    const platform = (() => { try { return window.Capacitor?.getPlatform?.() || "web"; } catch { return "?"; } })();
    const buildTag = "BUILD_v12_Diag_2026-02-22";  // bump this every code change so we KNOW the new APK is the one installed
    root.innerHTML = `
      <div style="background:#0A0A0B;color:#fff;min-height:100vh;padding:24px;font-family:monospace;font-size:13px;line-height:1.5;overflow:auto;word-break:break-word;">
        <div style="color:#f59e0b;font-weight:bold;letter-spacing:2px;text-transform:uppercase;margin-bottom:8px;">F150//TUNE — startup error</div>
        <div style="color:#71717a;font-size:11px;margin-bottom:12px;">If you see this, the app crashed on startup. Send this to the dev.</div>
        <div style="background:#052e16;border:1px solid #166534;color:#86efac;padding:10px;margin-bottom:12px;font-size:11px;">
          <div><span style="color:#71717a;">build:</span> ${buildTag}</div>
          <div><span style="color:#71717a;">platform:</span> ${platform}</div>
          <div><span style="color:#71717a;">backend_url:</span> ${backend}</div>
        </div>
        <pre style="background:#18181b;padding:12px;border:1px solid #27272a;white-space:pre-wrap;color:#fca5a5;">${safeStack}</pre>
        <div style="margin-top:16px;color:#71717a;font-size:11px;">
          Tap to retry: <a href="javascript:location.reload()" style="color:#06b6d4;">RELOAD</a>
          &nbsp;·&nbsp;
          <a href="#/diag" style="color:#06b6d4;">OPEN DIAGNOSTICS →</a>
        </div>
      </div>`;
  } catch {
    document.body.style.background = "#0A0A0B";
    document.body.style.color = "#fff";
    document.body.innerText = "F150//TUNE startup error: " + (err?.message || err);
  }
}

window.addEventListener("error", (e) => showFatalError(e.error || e.message));
window.addEventListener("unhandledrejection", (e) => showFatalError(e.reason));

// Diagnostic boot indicator — visible in the top-left corner for 8s after
// index.js runs. If you see "BOOT_OK", JS loaded. If you DON'T, the bundle
// didn't execute and the issue is asset loading, not React.
try {
  const bootEl = document.createElement("div");
  bootEl.id = "_f150_boot_indicator";
  bootEl.style.cssText = "position:fixed;top:8px;left:8px;background:#06B6D4;color:#000;padding:4px 8px;font-family:monospace;font-size:10px;font-weight:bold;letter-spacing:1px;z-index:99999;";
  const platform = (() => { try { return window.Capacitor?.getPlatform?.() || "web"; } catch { return "?"; } })();
  const backend = process.env.REACT_APP_BACKEND_URL || "(empty)";
  bootEl.textContent = `BOOT_OK · ${platform} · ${backend.slice(0, 40)}`;
  document.body.appendChild(bootEl);
  setTimeout(() => { try { bootEl.remove(); } catch { /* nothing */ } }, 8000);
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

// Belt-and-suspenders: if a previous PWA install left a service worker
// registered, kill it on every native launch. SW + Capacitor's HTTP bridge
// can interact in surprising ways and we never want SW intercepting
// requests inside the APK.
try {
  if (isNativeCapacitor() && "serviceWorker" in navigator) {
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
// the Capacitor native shell (the APK already contains everything; SW would
// just shadow / break the bundled assets).
if (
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
