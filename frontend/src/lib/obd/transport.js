/**
 * OBD-II transport factory.
 *
 * Imports are intentionally lazy so this module sits at the top of the
 * dependency graph and pulls in concrete transports only when called.
 * That kills the previous circular import:
 *   transport.js  →  web-ble-transport.js  →  transport.js  (BaseTransport undefined at eval time)
 *
 * Now:
 *   transport.js  (no transport imports at module scope)
 *   base-transport.js  (leaf, no imports)
 *   web-ble-transport.js → base-transport.js
 *   native-*.js          → base-transport.js
 */
import { isNativePlatform } from "./capacitor-env";

async function loadNativeTransport(prefer = "auto") {
  if (prefer === "auto" || prefer === "classic") {
    try {
      const mod = await import("./native-classic-transport");
      const t = new mod.NativeClassicTransport();
      const available = await t.isAvailable();
      if (available) return t;
    } catch (err) {
      console.warn("Native Classic transport unavailable:", err.message);
    }
  }
  if (prefer === "auto" || prefer === "ble") {
    try {
      const mod = await import("./native-ble-transport");
      const t = new mod.NativeBleTransport();
      const available = await t.isAvailable();
      if (available) return t;
    } catch (err) {
      console.warn("Native BLE transport unavailable:", err.message);
    }
  }
  return null;
}

async function loadWebTransport() {
  const mod = await import("./web-ble-transport");
  return new mod.WebBleTransport();
}

/**
 * Returns the best transport for the current environment.
 * @param {object} opts
 *   - prefer: "auto" | "classic" | "ble" — only meaningful on native platforms
 *   - onLog: (entry) => void — optional logger that receives connection-trace entries
 */
export async function pickTransport(opts = {}) {
  if (isNativePlatform()) {
    const native = await loadNativeTransport(opts.prefer || "auto");
    if (native) {
      if (opts.onLog) native.setLogger(opts.onLog);
      return native;
    }
    // Fall through to web transport if native plugins missing (shouldn't normally happen)
  }
  const web = await loadWebTransport();
  if (opts.onLog) web.setLogger(opts.onLog);
  return web;
}

// Re-export BaseTransport for any callers that imported it from here previously.
// (Source of truth is base-transport.js; this re-export is just for backwards
// compatibility — internal modules should import directly from base-transport.)
export { BaseTransport } from "./base-transport";
