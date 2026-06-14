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
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000fff1-0000-1000-8000-00805f9b34fb",
];

const READ_TIMEOUT_MS = 1500;

export function isWebBluetoothSupported() {
  return typeof navigator !== "undefined" && !!navigator.bluetooth;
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
  }

  async connect() {
    if (!isWebBluetoothSupported()) {
      throw new Error("Web Bluetooth not supported. Use Chrome on Android, macOS, Windows or Linux.");
    }

    this.device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: KNOWN_SERVICES,
    });

    const server = await this.device.gatt.connect();

    // Try each known service until we find writable+notify characteristics
    let found = null;
    for (const svcUuid of KNOWN_SERVICES) {
      try {
        const svc = await server.getPrimaryService(svcUuid);
        const chars = await svc.getCharacteristics();
        for (const c of chars) {
          if (c.properties.write || c.properties.writeWithoutResponse) {
            if (c.properties.notify) {
              found = c;
              break;
            }
          }
        }
        if (found) break;
        // Fallback: first writable + a notify partner
        const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
        const notify = chars.find((c) => c.properties.notify);
        if (writable && notify) {
          this.characteristic = writable;
          this.notifyChar = notify;
          await notify.startNotifications();
          notify.addEventListener("characteristicvaluechanged", (e) => this._onValue(e));
          this.connected = true;
          this.adapter = this.device.name || "ELM327";
          await this._init();
          return { name: this.adapter };
        }
      } catch (err) {
        // Service not present on this adapter — try the next UUID
        console.debug(`ELM327: service ${svcUuid} not found:`, err.message);
      }
    }

    if (found) {
      this.characteristic = found;
      this.notifyChar = found;
      await found.startNotifications();
      found.addEventListener("characteristicvaluechanged", (e) => this._onValue(e));
      this.connected = true;
      this.adapter = this.device.name || "ELM327";
      await this._init();
      return { name: this.adapter };
    }

    throw new Error("No ELM327-compatible BLE service found on this device.");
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
    const cmds = ["ATZ", "ATE0", "ATL0", "ATSP0", "ATH0"];
    for (const cmd of cmds) {
      try {
        await this._send(cmd);
      } catch (err) {
        console.debug(`ELM327 init '${cmd}' failed (often safe to ignore):`, err.message);
      }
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
