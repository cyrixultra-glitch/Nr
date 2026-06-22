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

  async _ensureEnabledAndPermitted() {
    const { bt } = await loadPlugin();
    // Always call enable() — its job is to (a) turn BT on if off and
    // (b) request BLUETOOTH_SCAN / BLUETOOTH_CONNECT permissions if the
    // app doesn't have them yet. It's a no-op if BT is already on AND
    // perms are already granted, so it's safe to call unconditionally.
    try {
      await bt.enable();
    } catch (err) {
      throw new Error(
        "Couldn't enable Bluetooth or get permission. Open Android Settings → Apps → F150//TUNE → Permissions and allow Bluetooth + Nearby devices, then try again. (" + (err?.message || err) + ")"
      );
    }
  }

  async listPairedDevices() {
    const { bt } = await loadPlugin();
    // scan() does active discovery — returns devices currently advertising
    // nearby. Many cheap dongles (iCar Pro BT 3.0 in particular) only show
    // up here if they're powered AND in discoverable mode, which usually
    // means they're plugged into the OBD-II port with the ignition ON.
    try {
      const res = await bt.scan();
      return res?.devices || [];
    } catch (err) {
      throw new Error(
        "Bluetooth scan failed. Check that the adapter is plugged into the OBD-II port and the ignition is ON. If you've already paired it in Android Settings, you can also enter its MAC address manually below. (" + (err?.message || err) + ")"
      );
    }
  }

  /**
   * @param {object} [opts]
   *   - address: explicit MAC to skip discovery (quick-reconnect or manual entry)
   *   - insecure: if true, use connectInsecure (works around some pairing issues
   *     with cheap ELM327 dongles that report wrong PIN bonding)
   */
  async connect(opts = {}) {
    const { bt } = await loadPlugin();
    await this._ensureEnabledAndPermitted();

    let target;
    if (opts.address) {
      // Quick-reconnect / manual MAC entry — skip discovery entirely.
      target = { address: opts.address, name: opts.name || opts.address };
      this.trace("info", `Connecting directly to ${target.name}…`);
    } else {
      const paired = await this.listPairedDevices();
      this.trace("info", `Discovery found ${paired.length} device(s).`);

      const re = /(elm|obd|icar|vgate|vlinker|obdii)/i;
      target = paired.find((d) => re.test(d.name || "")) || paired[0];
      if (!target) {
        throw new Error(
          "No Bluetooth adapters discovered. Make sure the adapter is plugged into the OBD-II port with the ignition ON, then try again. If it's already paired in Android Settings, tap MANUAL CONNECT below and paste the MAC address from Settings → Bluetooth → (your adapter) → ⚙."
        );
      }
      this.trace("info", `Auto-picked ${target.name || target.address}.`);
    }

    const useInsecure = !!opts.insecure;
    const connectFn = useInsecure ? bt.connectInsecure.bind(bt) : bt.connect.bind(bt);
    try {
      await connectFn({ address: target.address });
    } catch (err) {
      const hint = useInsecure
        ? ""
        : " Try MANUAL CONNECT with the 'insecure' option if this is a cheap clone dongle.";
      throw new Error(
        `Couldn't open RFCOMM socket to ${target.name || target.address}. Adapter may not be paired yet — pair it in Android Settings (PIN 1234 or 0000) and retry.${hint} (${err?.message || err})`
      );
    }

    this.address = target.address;
    this.name = target.name || "ELM327";
    this.connected = true;

    // Subscribe to incoming data, using ELM327's > prompt as the chunk delimiter
    await bt.startNotifications({ address: this.address, delimiter: ">" });
    this._listener = await bt.addListener("onRead", (event) => {
      const text = event?.value || "";
      this._emit(text + ">");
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
      try { await this._listener?.remove?.(); } catch (err) { console.debug("[classic-bt] listener already gone:", err?.message); }
      this._listener = null;
      if (this.address) {
        try { await bt.stopNotifications({ address: this.address }); } catch (err) { console.debug("[classic-bt] stopNotifications no-op:", err?.message); }
        await bt.disconnect({ address: this.address });
      }
    } catch (err) {
      this.trace("warn", `Disconnect error: ${err.message}`);
    }
    this.connected = false;
  }
}
