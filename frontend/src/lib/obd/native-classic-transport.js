/**
 * Native Bluetooth Classic (SPP / RFCOMM) transport — Android only.
 *
 * This is THE transport that lets cheap iCar Pro / ELM327 dongles work — the
 * ones browsers can't talk to. Uses @e-is/capacitor-bluetooth-serial which
 * proxies to Android's BluetoothSocket (Serial Port Profile, UUID
 * 00001101-0000-1000-8000-00805f9b34fb).
 */
import { BaseTransport } from "./base-transport";

let _classicRef = null;
async function loadPlugin() {
  if (_classicRef) return _classicRef;
  const mod = await import("@e-is/capacitor-bluetooth-serial");
  // IMPORTANT: wrap the Capacitor proxy in a plain object. The proxy itself
  // exposes a `.then` property because of Capacitor's catch-all interceptor,
  // which makes `await pluginRef` mistake it for a thenable and re-await
  // forever, surfacing as "BluetoothSerial.then() is not implemented".
  _classicRef = { bt: mod.BluetoothSerial };
  return _classicRef;
}

export class NativeClassicTransport extends BaseTransport {
  constructor() {
    super();
    this.address = null;
    this._listener = null;
    this.kind = "native-classic";
  }

  async isAvailable() {
    try {
      const { bt } = await loadPlugin();
      const res = await bt.isEnabled();
      return !!res?.enabled;
    } catch (err) {
      this.trace("warn", `Classic plugin not available: ${err.message}`);
      return false;
    }
  }

  async _ensureEnabled() {
    const { bt } = await loadPlugin();
    const en = await bt.isEnabled();
    if (!en?.enabled) {
      this.trace("info", "Bluetooth is off — requesting enable…");
      await bt.enable();
    }
  }

  async listPairedDevices() {
    const { bt } = await loadPlugin();
    const res = await bt.list();
    return res?.devices || [];
  }

  /**
   * @param {object} [opts]
   *   - address: explicit MAC to skip the chooser (used by quick-reconnect)
   */
  async connect(opts = {}) {
    const { bt } = await loadPlugin();
    await this._ensureEnabled();

    // List paired devices the user already trusts (Classic BT requires OS-level pairing first)
    const paired = await this.listPairedDevices();
    this.trace("info", `Found ${paired.length} paired device(s).`);

    let target = null;
    if (opts.address) {
      target = paired.find((d) => d.address === opts.address) || { address: opts.address };
    } else {
      // Prefer ELM327-ish names (case-insensitive substring)
      const re = /(elm|obd|icar|vgate|vlinker|obdii)/i;
      target = paired.find((d) => re.test(d.name || "")) || paired[0];
    }
    if (!target) {
      throw new Error("No paired Bluetooth adapters found. Pair your iCar Pro / ELM327 in Android Bluetooth settings first, then come back here.");
    }
    this.trace("info", `Connecting to ${target.name || target.address}…`);
    await bt.connect({ address: target.address });

    this.address = target.address;
    this.name = target.name || "ELM327";
    this.connected = true;

    // Subscribe to incoming data
    this._listener = await bt.addListener("dataReceived", (event) => {
      // event.data is base64 by some plugin versions, string by others
      const text = event?.data?.toString?.() || "";
      this._emit(text);
    });
    this.trace("info", "Classic BT connected — listening for data.");
    return { name: this.name, address: this.address };
  }

  async write(text) {
    const { bt } = await loadPlugin();
    await bt.write({ data: text });
  }

  async disconnect() {
    try {
      const { bt } = await loadPlugin();
      try { await this._listener?.remove?.(); } catch { /* listener already gone */ }
      this._listener = null;
      await bt.disconnect();
    } catch (err) {
      this.trace("warn", `Disconnect error: ${err.message}`);
    }
    this.connected = false;
  }
}
