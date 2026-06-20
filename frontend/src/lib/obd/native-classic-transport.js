/**
 * Native Bluetooth Classic (SPP / RFCOMM) transport — Android only.
 *
 * Uses @e-is/capacitor-bluetooth-serial which proxies to Android's
 * BluetoothSocket. This is THE transport that lets cheap iCar Pro /
 * ELM327 dongles work — the ones browsers can't talk to.
 *
 * Plugin API (verified against v6.0.3):
 *   isEnabled() → { enabled }
 *   enable() / disable()
 *   scan() → { devices: [{ name, address, ... }] }   ← paired devices on Android
 *   connect({ address })
 *   write({ address, value })
 *   startNotifications({ address, delimiter })       ← delimiter splits incoming reads
 *   addListener("onRead", cb({ value }))             ← fires per delimiter chunk
 *   disconnect({ address })
 */
import { BaseTransport } from "./base-transport";

let _classicRef = null;
async function loadPlugin() {
  if (_classicRef) return _classicRef;
  const mod = await import("@e-is/capacitor-bluetooth-serial");
  // IMPORTANT: wrap the Capacitor proxy in a plain object so `await` doesn't
  // see the proxy's catch-all `.then` and try to recursively await it.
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
      // Just confirm the plugin module is wired up. Don't probe isEnabled()
      // here — if Bluetooth is OFF or BLUETOOTH_CONNECT permission isn't yet
      // granted, isEnabled() throws and we'd silently fall back to BLE-only,
      // which is exactly the bug that prevented Classic adapters from showing.
      const { bt } = await loadPlugin();
      return !!bt;
    } catch (err) {
      this.trace("warn", `Classic plugin not bundled: ${err.message}`);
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
    const res = await bt.scan();   // ← real method (was `list` which doesn't exist)
    return res?.devices || [];
  }

  /**
   * @param {object} [opts]
   *   - address: explicit MAC to skip auto-pick (quick-reconnect)
   */
  async connect(opts = {}) {
    const { bt } = await loadPlugin();
    await this._ensureEnabled();

    // Enumerate adapters the user already paired in Android Bluetooth settings
    const paired = await this.listPairedDevices();
    this.trace("info", `Found ${paired.length} paired device(s).`);

    let target = null;
    if (opts.address) {
      target = paired.find((d) => d.address === opts.address) || { address: opts.address };
    } else {
      const re = /(elm|obd|icar|vgate|vlinker|obdii)/i;
      target = paired.find((d) => re.test(d.name || "")) || paired[0];
    }
    if (!target) {
      throw new Error(
        "No paired Bluetooth adapters found. Pair your iCar Pro / ELM327 in Android Bluetooth settings first (PIN is usually 1234 or 0000), then come back here."
      );
    }
    this.trace("info", `Connecting to ${target.name || target.address}…`);
    await bt.connect({ address: target.address });

    this.address = target.address;
    this.name = target.name || "ELM327";
    this.connected = true;

    // Subscribe to incoming data, using ELM327's > prompt as the chunk delimiter
    await bt.startNotifications({ address: this.address, delimiter: ">" });
    this._listener = await bt.addListener("onRead", (event) => {
      // event has shape { value: "..." }
      const text = event?.value || "";
      this._emit(text + ">");  // ELM327 client expects the > prompt to mark response end
    });

    this.trace("info", "Classic BT connected — listening for data.");
    return { name: this.name, address: this.address };
  }

  async write(text) {
    if (!this.address) throw new Error("Not connected");
    const { bt } = await loadPlugin();
    await bt.write({ address: this.address, value: text });
  }

  async disconnect() {
    try {
      const { bt } = await loadPlugin();
      try { await this._listener?.remove?.(); } catch { /* listener already gone */ }
      this._listener = null;
      if (this.address) {
        try { await bt.stopNotifications({ address: this.address }); } catch { /* not subscribed */ }
        await bt.disconnect({ address: this.address });
      }
    } catch (err) {
      this.trace("warn", `Disconnect error: ${err.message}`);
    }
    this.connected = false;
  }
}
