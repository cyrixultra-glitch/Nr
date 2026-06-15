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
    root.innerHTML = `
      <div style="background:#0A0A0B;color:#fff;min-height:100vh;padding:24px;font-family:monospace;font-size:13px;line-height:1.5;overflow:auto;word-break:break-word;">
        <div style="color:#f59e0b;font-weight:bold;letter-spacing:2px;text-transform:uppercase;margin-bottom:8px;">F150//TUNE — startup error</div>
        <div style="color:#71717a;font-size:11px;margin-bottom:16px;">If you see this, the app crashed on startup. Send this to the dev.</div>
        <pre style="background:#18181b;padding:12px;border:1px solid #27272a;white-space:pre-wrap;color:#fca5a5;">${safeStack}</pre>
        <div style="margin-top:16px;color:#71717a;font-size:11px;">Tap to retry: <a href="javascript:location.reload()" style="color:#06b6d4;">RELOAD</a></div>
      </div>`;
  } catch {
    // Last-ditch fallback — write to body
    document.body.style.background = "#0A0A0B";
    document.body.style.color = "#fff";
    document.body.innerText = "F150//TUNE startup error: " + (err?.message || err);
  }
}

window.addEventListener("error", (e) => showFatalError(e.error || e.message));
window.addEventListener("unhandledrejection", (e) => showFatalError(e.reason));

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
