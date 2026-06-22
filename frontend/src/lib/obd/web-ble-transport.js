/**
 * Web Bluetooth (BLE only) transport.
 * Used in browser context. The existing F150//TUNE Live Dash on Chrome Android / desktop.
 */
import { BaseTransport } from "./base-transport";

const KNOWN_SERVICES = [
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART
];

export class WebBleTransport extends BaseTransport {
  constructor() {
    super();
    this.device = null;
    this.writeChar = null;
    this.notifyChar = null;
    this.kind = "web-ble";
  }

  async isAvailable() {
    if (typeof navigator === "undefined") return false;
    const ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/.test(ua) && !window.MSStream) return false;
    return !!navigator.bluetooth;
  }

  async connect() {
    if (!(await this.isAvailable())) {
      throw new Error("Web Bluetooth not supported in this browser/context.");
    }
    this.trace("info", "Opening Web Bluetooth picker…");
    try {
      this.device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: KNOWN_SERVICES,
      });
    } catch (err) {
      const msg = String(err?.message || "").toLowerCase();
      if (
        err.name === "SecurityError" ||
        msg.includes("disallowed by permissions policy") ||
        msg.includes("permissions policy") ||
        msg.includes("not allowed")
      ) {
        throw new Error("IFRAME_BLOCKED: Open the app in its own browser tab — iframes block Web Bluetooth.");
      }
      if (err.name === "NotFoundError") {
        throw new Error("No device picked. Cheap Amazon ELM327s are usually Bluetooth Classic — install the F150//TUNE Android app instead.");
      }
      throw err;
    }
    const server = await this.device.gatt.connect();
    this.trace("info", `GATT connected to ${this.device.name || "(unnamed)"}, probing services…`);
    for (const svcUuid of KNOWN_SERVICES) {
      try {
        const svc = await server.getPrimaryService(svcUuid);
        const chars = await svc.getCharacteristics();
        const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
        const notify = chars.find((c) => c.properties.notify);
        if (!writable || !notify) continue;
        this.writeChar = writable;
        this.notifyChar = notify;
        await notify.startNotifications();
        notify.addEventListener("characteristicvaluechanged", (e) => {
          const text = new TextDecoder().decode(e.target.value);
          this._emit(text);
        });
        this.name = this.device.name || "ELM327";
        this.connected = true;
        this.trace("info", `Service ${svcUuid.slice(4, 8).toUpperCase()} ready.`);
        return { name: this.name };
      } catch (err) {
        this.trace("warn", `Service ${svcUuid.slice(4, 8)} not present: ${err.message}`);
      }
    }
    throw new Error("Connected but no ELM327 BLE service found. The adapter may be Bluetooth Classic — install the F150//TUNE Android app to use Classic adapters.");
  }

  async write(text) {
    if (!this.writeChar) throw new Error("Not connected");
    const payload = new TextEncoder().encode(text);
    const fn = this.writeChar.writeValueWithoutResponse?.bind(this.writeChar)
            || this.writeChar.writeValue.bind(this.writeChar);
    await fn(payload);
  }

  async disconnect() {
    try { if (this.device?.gatt?.connected) this.device.gatt.disconnect(); } catch (err) { console.debug("[web-ble] gatt already closed:", err?.message); }
    this.connected = false;
  }
}
