/**
 * OBD-II transport abstraction.
 *
 * Implementations all expose:
 *   connect()        → opens the link (may show UI picker on web, OS picker on native)
 *   disconnect()
 *   write(bytes)     → send raw bytes to adapter
 *   onData(handler)  → register a listener for incoming bytes
 *   name             → human-readable adapter name once connected
 *
 * The ELM327 class consumes this interface — it doesn't care if the underlying
 * transport is Web Bluetooth (BLE only), Capacitor BluetoothLE, or Capacitor
 * Bluetooth Classic SPP.
 */
import { isNativePlatform } from "./capacitor-env";
import { WebBleTransport } from "./web-ble-transport";

// Native transports are loaded lazily so the web bundle stays light and so
// importing native APIs on a browser doesn't throw.
async function loadNativeTransport(prefer = "auto") {
  const Cap = (await import("@capacitor/core")).Capacitor;
  // Try Classic SPP first (cheap dongles are 90% of the install base)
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
  // Fall back to native BLE (for BLE adapters like OBDLink LX on native)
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
  void Cap; // keep import referenced
  return null;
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
    // If neither plugin is available on a native platform, fall through to web (shouldn't happen)
  }
  const web = new WebBleTransport();
  if (opts.onLog) web.setLogger(opts.onLog);
  return web;
}

/** Common base class — implementations just need to fill in connect/write/disconnect. */
export class BaseTransport {
  constructor() {
    this.name = null;
    this.connected = false;
    this._dataHandlers = [];
    this._log = null;
  }
  setLogger(fn) { this._log = fn; }
  trace(level, msg) {
    this._log?.({ t: new Date().toLocaleTimeString(), level, msg });
    if (level === "error") console.error("[OBD]", msg);
    else console.debug("[OBD]", msg);
  }
  onData(fn) { this._dataHandlers.push(fn); }
  _emit(text) { for (const fn of this._dataHandlers) fn(text); }
  // Override in subclasses
  async isAvailable() { return true; }
  async connect() { throw new Error("connect() not implemented"); }
  async write(_text) { throw new Error("write() not implemented"); }
  async disconnect() { this.connected = false; }
}
