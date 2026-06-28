/**
 * Legacy shim — kept so existing imports work.
 *
 * The real implementation now lives in /app/frontend/src/lib/obd/.
 * New code should import from "../lib/obd" directly.
 */
import { connectOBD, supportsBluetoothInThisContext } from "./obd";
import { UDSClient } from "./obd/uds-client";

export function isWebBluetoothSupported() {
  const s = supportsBluetoothInThisContext();
  // Treat both "web-ble" and "native" as supported
  return s.ok;
}

export function bluetoothUnsupportedReason() {
  return supportsBluetoothInThisContext().note;
}

export function isInIframe() {
  try { return typeof window !== "undefined" && window.self !== window.top; } catch { return true; }
}

/**
 * Legacy ELM327 wrapper — instantiates and connects automatically.
 * Existing callers do:
 *   const elm = new ELM327();
 *   const info = await elm.connect();
 *   const rpm = await elm.readRPM();
 *
 * Under the hood we now route through the platform-aware factory.
 */
export class ELM327 {
  constructor() {
    this._client = null;
    this._logger = null;
    this.connected = false;
    this.adapter = null;
    this.log = [];
  }
  setLogger(fn) { this._logger = fn; }

  async connect(opts = {}) {
    const { client } = await connectOBD({
      onLog: (e) => {
        this.log.push(e);
        this._logger?.(e);
      },
      address: opts.address,
      insecure: opts.insecure,
    });
    this._client = client;
    this.connected = true;
    this.adapter = client.adapter;
    return { name: client.adapter };
  }

  async disconnect() {
    await this._client?.disconnect?.();
    this.connected = false;
  }

  // Proxy PID readers
  async readRPM()      { return this._client.readRPM(); }
  async readSpeedKph() { return this._client.readSpeedKph(); }
  async readCoolantC() { return this._client.readCoolantC(); }
  async readIATC()     { return this._client.readIATC(); }
  async readTPS()      { return this._client.readTPS(); }
  async readMAFgs()    { return this._client.readMAFgs(); }
  async readMAPkpa()   { return this._client.readMAPkpa(); }
  async readBatteryV() { return this._client.readBatteryV(); }
  async readEngineLoad(){ return this._client.readEngineLoad(); }
  async readSTFT()     { return this._client.readSTFT(); }
  async readLTFT()     { return this._client.readLTFT(); }
  async readTimingAdv(){ return this._client.readTimingAdv(); }
  async readOilTempC() { return this._client.readOilTempC(); }
  async read22Pid(pidHex) { return this._client.read22Pid(pidHex); }
  /** Returns a UDSClient bound to this transport (for advanced ECU ops). */
  uds() {
    return new UDSClient(this._client);
  }
  async scanDTCs()     { return this._client.scanDTCs(); }
  async clearDTCs()    { return this._client.clearDTCs(); }
}

// ── Demo replayer (unchanged) ───────────────────────────────────────────
export class DemoFeed {
  constructor() { this.t = 0; this.adapter = "DEMO_MODE"; this.connected = true; }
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
  async readEngineLoad() { return Math.round(this._wave(15, 95, 5, 1.5)); }
  async readSTFT() { return Math.round(this._wave(-6, 8, 30, 0.2) * 10) / 10; }
  async readLTFT() { return Math.round(this._wave(-3, 5, 60, 0.6) * 10) / 10; }
  async readTimingAdv() { return Math.round(this._wave(8, 32, 8, 0.4) * 10) / 10; }
  async readOilTempC() { return Math.round(this._wave(85, 105, 50, 7)); }
  async scanDTCs() { return ["P0299", "P0171"]; }
  async clearDTCs() { return true; }
  async disconnect() { this.connected = false; }
}

// Helpers
export const kphToMph = (k) => (k == null ? null : Math.round(k * 0.621371));
export const cToF = (c) => (c == null ? null : Math.round(c * 9 / 5 + 32));
export const kpaToPsi = (k) => (k == null ? null : Math.round((k - 101) * 0.145 * 10) / 10);
