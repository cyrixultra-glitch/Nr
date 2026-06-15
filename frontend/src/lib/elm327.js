/**
 * ELM327 Bluetooth client — Web Bluetooth API.
 *
 * Works in Chrome on Android (and desktop) when connected to a BLE ELM327-compatible
 * adapter (most modern dongles expose either FFE0/FFE1 or FFF0/FFF1 service/char UUIDs).
 *
 * Falls back gracefully when Web Bluetooth isn't supported — caller should switch
 * to demo mode in that case.
 */

const KNOWN_SERVICES = [
  // Primary services used by Vgate iCar Pro BLE, OBDLink LX/CX, vLinker MC+/MS+, BlueDriver
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  // Nordic UART service — some newer Veepeak / OBDCheck BLE+ adapters expose this
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
];

const READ_TIMEOUT_MS = 2500; // some clones are slow to respond after ATZ
const POST_RESET_DELAY_MS = 700; // ELM327 ATZ reset needs ~500-1000ms before further cmds work

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function isWebBluetoothSupported() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
  if (isIos) return false;
  return !!navigator.bluetooth;
}

/** Detect whether we're rendered inside an iframe. Web Bluetooth + Permissions Policy
 *  blocks the API in iframes unless the parent explicitly allows it via
 *  `allow="bluetooth"` on the <iframe> tag. The Emergent preview iframe does not. */
export function isInIframe() {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    // Cross-origin frame access throws — that itself means we're framed.
    return true;
  }
}

export function bluetoothUnsupportedReason() {
  if (typeof navigator === "undefined") return "Server-side";
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua) && !window.MSStream) {
    return "iOS does not support Web Bluetooth — Apple blocks the API in every iOS browser. Use Chrome on Android, or Chrome / Edge on desktop. (You can still install F150//TUNE as a PWA and use Demo Mode + Datalog upload.)";
  }
  if (/Firefox|FxiOS/.test(ua)) {
    return "Firefox doesn't support Web Bluetooth. Switch to Chrome, Edge or Opera.";
  }
  if (!navigator.bluetooth) {
    return "Your browser doesn't expose navigator.bluetooth. Try the latest Chrome on Android or desktop.";
  }
  return "Unsupported";
}

export class ELM327 {
  constructor() {
    this.device = null;
    this.characteristic = null;
    this._buffer = "";
    this._waiting = null;
    this.connected = false;
    this.protocol = "auto";
    this.adapter = null;
    this.log = []; // diagnostic trail — UI can render this
    this._onLog = null;
  }

  setLogger(fn) { this._onLog = fn; }

  _trace(level, msg) {
    const entry = { t: new Date().toLocaleTimeString(), level, msg };
    this.log.push(entry);
    if (this.log.length > 100) this.log.shift();
    this._onLog?.(entry);
    if (level === "error") console.error("[ELM327]", msg);
    else console.debug("[ELM327]", msg);
  }

  async connect() {
    if (!isWebBluetoothSupported()) {
      throw new Error(bluetoothUnsupportedReason());
    }

    this._trace("info", "Opening Bluetooth picker — select your adapter (e.g. 'OBDII', 'iCar Pro', 'vLinker MC+')...");
    try {
      this.device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: KNOWN_SERVICES,
      });
    } catch (err) {
      // The platform preview iframe blocks Web Bluetooth via Permissions Policy.
      // Detect this and route the user to open in a new tab.
      const msg = String(err?.message || "").toLowerCase();
      if (
        err.name === "SecurityError" ||
        msg.includes("disallowed by permissions policy") ||
        msg.includes("permissions policy") ||
        msg.includes("bluetooth feature is disallowed") ||
        msg.includes("not allowed")
      ) {
        throw new Error("IFRAME_BLOCKED: Web Bluetooth is disallowed inside an embedded iframe (Chromium security policy). Open this app in its own browser tab using the OPEN IN NEW TAB button — Bluetooth will work there.");
      }
      if (err.name === "NotFoundError") {
        throw new Error("No device picked. Tip: cheap Amazon ELM327 dongles are Bluetooth CLASSIC, not BLE — they will NOT appear in this list. iCar Pro BLE 4.0 / OBDLink LX / BlueDriver / Veepeak BLE+ are the compatible ones.");
      }
      throw err;
    }

    this._trace("info", `Picked: ${this.device.name || "(unnamed device)"} — connecting to GATT server...`);
    const server = await this.device.gatt.connect();
    this._trace("info", "GATT connected. Probing services...");

    // Probe each known service UUID
    for (const svcUuid of KNOWN_SERVICES) {
      try {
        const svc = await server.getPrimaryService(svcUuid);
        this._trace("info", `Found service: ${svcUuid.slice(4, 8).toUpperCase()}`);
        const chars = await svc.getCharacteristics();
        const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
        const notify = chars.find((c) => c.properties.notify);
        if (!writable || !notify) {
          this._trace("warn", `Service ${svcUuid.slice(4, 8)} has no writable+notify pair, trying next...`);
          continue;
        }
        this.characteristic = writable;
        this.notifyChar = notify;
        await notify.startNotifications();
        notify.addEventListener("characteristicvaluechanged", (e) => this._onValue(e));
        this.connected = true;
        this.adapter = this.device.name || "ELM327";
        this._trace("info", `Notify started on ${notify.uuid.slice(4, 8)}. Initialising ELM327...`);
        await this._init();
        this._trace("info", "ELM327 ready — reading PIDs.");
        return { name: this.adapter };
      } catch (err) {
        this._trace("warn", `Service ${svcUuid.slice(4, 8)} not present: ${err.message}`);
      }
    }

    throw new Error("Connected but no ELM327 service found. This usually means the adapter is Bluetooth Classic (SPP), not BLE — those can't be used in a browser. Compatible: iCar Pro BLE 4.0, OBDLink LX/CX, BlueDriver, Veepeak BLE+, vLinker MC+.");
  }

  async disconnect() {
    try {
      if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    } catch (err) {
      console.warn("ELM327 disconnect failed:", err);
    }
    this.connected = false;
  }

  _onValue(event) {
    const value = event.target.value;
    const decoder = new TextDecoder();
    const chunk = decoder.decode(value);
    this._buffer += chunk;
    if (this._buffer.includes(">") && this._waiting) {
      const data = this._buffer.replace(/[\r\n>]/g, " ").trim();
      this._buffer = "";
      const w = this._waiting;
      this._waiting = null;
      clearTimeout(w.timer);
      w.resolve(data);
    }
  }

  async _send(cmd) {
    if (!this.connected || !this.characteristic) throw new Error("Not connected");
    const encoder = new TextEncoder();
    const payload = encoder.encode(cmd + "\r");
    return new Promise((resolve, reject) => {
      this._buffer = "";
      this._waiting = {
        resolve,
        reject,
        timer: setTimeout(() => {
          this._waiting = null;
          reject(new Error("ELM read timeout"));
        }, READ_TIMEOUT_MS),
      };
      const fn = this.characteristic.writeValueWithoutResponse?.bind(this.characteristic)
              || this.characteristic.writeValue.bind(this.characteristic);
      fn(payload).catch(reject);
    });
  }

  async _init() {
    // iCar Pro / generic ELM327 init sequence with proper timing.
    // ATZ resets the chip — needs ~500-1000ms before next command actually lands.
    // ATE0 (echo off), ATL0 (linefeeds off), ATSP0 (auto-detect protocol), ATH0 (no headers)
    const cmds = [
      { cmd: "ATZ",  delayAfter: POST_RESET_DELAY_MS, label: "reset" },
      { cmd: "ATE0", delayAfter: 50,  label: "echo off" },
      { cmd: "ATL0", delayAfter: 50,  label: "linefeeds off" },
      { cmd: "ATS0", delayAfter: 50,  label: "spaces off" },
      { cmd: "ATH0", delayAfter: 50,  label: "headers off" },
      { cmd: "ATSP0", delayAfter: 100, label: "auto protocol" },
    ];
    for (const { cmd, delayAfter, label } of cmds) {
      try {
        const resp = await this._send(cmd);
        this._trace("info", `${cmd} (${label}) → ${resp.slice(0, 32)}`);
      } catch (err) {
        // ATZ often "fails" with timeout because the response includes the chip ID
        // before the > prompt — that's OK as long as later commands work.
        this._trace("warn", `${cmd} (${label}) — ${err.message}; continuing`);
      }
      await sleep(delayAfter);
    }
  }

  // Parse "41 0C 1A F8" → bytes
  _parseResponse(text, mode = "01", pid = "0C") {
    const tokens = text.split(/\s+/).filter(Boolean);
    const expected = (parseInt(mode, 16) + 0x40).toString(16).toUpperCase().padStart(2, "0");
    // Find expected mode byte
    const idx = tokens.findIndex((t) => t.toUpperCase() === expected);
    if (idx < 0) return null;
    const pidByte = tokens[idx + 1]?.toUpperCase();
    if (pidByte !== pid.toUpperCase()) return null;
    const data = tokens.slice(idx + 2).map((t) => parseInt(t, 16));
    return data.filter((n) => !Number.isNaN(n));
  }

  // ── PID readers ───────────────────────────────────────────
  async readRPM() {
    const r = await this._send("010C");
    const b = this._parseResponse(r, "01", "0C");
    if (!b || b.length < 2) return null;
    return Math.round(((b[0] * 256) + b[1]) / 4);
  }
  async readSpeedKph() {
    const r = await this._send("010D");
    const b = this._parseResponse(r, "01", "0D");
    return b?.[0] ?? null;
  }
  async readCoolantC() {
    const r = await this._send("0105");
    const b = this._parseResponse(r, "01", "05");
    return b?.[0] != null ? b[0] - 40 : null;
  }
  async readIATC() {
    const r = await this._send("010F");
    const b = this._parseResponse(r, "01", "0F");
    return b?.[0] != null ? b[0] - 40 : null;
  }
  async readTPS() {
    const r = await this._send("0111");
    const b = this._parseResponse(r, "01", "11");
    return b?.[0] != null ? Math.round((b[0] * 100) / 255) : null;
  }
  async readMAFgs() {
    const r = await this._send("0110");
    const b = this._parseResponse(r, "01", "10");
    if (!b || b.length < 2) return null;
    return Math.round(((b[0] * 256) + b[1]) / 100);
  }
  async readMAPkpa() {
    const r = await this._send("010B");
    const b = this._parseResponse(r, "01", "0B");
    return b?.[0] ?? null;
  }
  async readBatteryV() {
    const r = await this._send("ATRV");
    // Returns e.g. "12.5V"
    const m = String(r).match(/(\d+\.\d+)/);
    return m ? parseFloat(m[1]) : null;
  }

  async scanDTCs() {
    const r = await this._send("03");
    // 43 NN [code bytes]
    const tokens = r.split(/\s+/).filter(Boolean);
    const idx = tokens.findIndex((t) => t.toUpperCase() === "43");
    if (idx < 0) return [];
    const data = tokens.slice(idx + 1).map((t) => parseInt(t, 16));
    const codes = [];
    for (let i = 0; i + 1 < data.length; i += 2) {
      if (data[i] === 0 && data[i + 1] === 0) continue;
      const first = data[i];
      const second = data[i + 1];
      const letter = ["P", "C", "B", "U"][(first & 0xC0) >> 6];
      const d1 = (first & 0x30) >> 4;
      const d2 = first & 0x0F;
      const d3 = (second & 0xF0) >> 4;
      const d4 = second & 0x0F;
      codes.push(`${letter}${d1}${d2.toString(16)}${d3.toString(16)}${d4.toString(16)}`.toUpperCase());
    }
    return codes;
  }

  async clearDTCs() {
    await this._send("04");
    return true;
  }
}

// ── Demo replayer ───────────────────────────────────────────
export class DemoFeed {
  constructor() {
    this.t = 0;
    this.adapter = "DEMO_MODE";
    this.connected = true;
  }
  _wave(min, max, period, phase = 0) {
    const r = (Math.sin((this.t + phase) / period) + 1) / 2;
    return min + r * (max - min);
  }
  tick() { this.t += 1; }
  async readRPM() { return Math.round(this._wave(800, 5200, 5)); }
  async readSpeedKph() { return Math.round(this._wave(0, 130, 8, 2)); }
  async readCoolantC() { return Math.round(this._wave(82, 96, 30, 5)); }
  async readIATC() { return Math.round(this._wave(28, 52, 20, 3)); }
  async readTPS() { return Math.round(this._wave(8, 95, 5, 1)); }
  async readMAFgs() { return Math.round(this._wave(15, 220, 5, 0.5)); }
  async readMAPkpa() { return Math.round(this._wave(98, 240, 5, 0)); }
  async readBatteryV() { return Math.round((13.8 + Math.sin(this.t / 20) * 0.4) * 10) / 10; }
  async scanDTCs() { return ["P0299", "P0171"]; }
  async clearDTCs() { return true; }
  async disconnect() { this.connected = false; }
}

// Helpers
export const kphToMph = (k) => (k == null ? null : Math.round(k * 0.621371));
export const cToF = (c) => (c == null ? null : Math.round(c * 9 / 5 + 32));
export const kpaToPsi = (k) => (k == null ? null : Math.round((k - 101) * 0.145 * 10) / 10); // boost = MAP - baro
