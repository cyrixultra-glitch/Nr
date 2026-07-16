/**
 * Native Bluetooth Classic transport — uses `@e-is/capacitor-bluetooth-serial@6.0.3`
 * which is Capacitor 6-compatible.
 *
 * NOTE: this plugin does NOT expose a `getPairedDevices()` API. On Android
 * we work around this by calling `scan()` which triggers Android's
 * `BluetoothAdapter.startDiscovery()` — that emits ALL bonded devices
 * immediately at the top of the scan (before any actual discovery) then
 * finds new ones over the ~12s window. We surface both.
 *
 * All BT calls are wrapped in timeouts so a hanging Android promise
 * surfaces as a real error banner instead of freezing the UI.
 */
import { BaseTransport } from "./base-transport";
import { BluetoothSerial } from "@e-is/capacitor-bluetooth-serial";

const ENABLE_TIMEOUT_MS = 15000;
const LIST_TIMEOUT_MS = 5000;
const SCAN_TIMEOUT_MS = 20000;
const CONNECT_TIMEOUT_MS = 12000;
const READ_DELIMITER = ">"; // ELM327 always terminates responses with '>'

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms — Android didn't respond. Open Settings → Apps → F150//TUNE → Permissions → Nearby devices → Allow, then retry.`));
    }, ms);
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

export class NativeClassicTransport extends BaseTransport {
  constructor() {
    super("native-classic");
    this.address = null;
    this.name = null;
    this._readListener = null;
  }

  /**
   * Ensures Bluetooth is enabled + permissions are granted. `enable()` in
   * the @e-is plugin also requests runtime permissions if needed on
   * Android 12+, so we let it do both jobs. Idempotent.
   */
  async ensureReadyForUse() {
    try {
      const state = await withTimeout(
        BluetoothSerial.isEnabled(),
        LIST_TIMEOUT_MS,
        "Checking Bluetooth state"
      );
      if (!state?.enabled) {
        await withTimeout(
          BluetoothSerial.enable(),
          ENABLE_TIMEOUT_MS,
          "Enabling Bluetooth"
        );
      }
    } catch (err) {
      throw new Error(
        "Bluetooth couldn't be enabled or permission denied. Open Android Settings → Apps → F150//TUNE → Permissions → Nearby devices → Allow, then retry. (" + (err?.message || err) + ")"
      );
    }
  }

  /**
   * Returns paired (bonded) Bluetooth devices.
   *
   * The @e-is plugin doesn't have a dedicated getPairedDevices() API, so
   * we use `scan()` — on Android, `BluetoothAdapter.startDiscovery` emits
   * ALL currently-bonded devices at t=0 before finding new ones. We
   * surface the full merged list here.
   */
  async listPairedDevices() {
    await this.ensureReadyForUse();
    try {
      const res = await withTimeout(
        BluetoothSerial.scan(),
        SCAN_TIMEOUT_MS,
        "Discovering Bluetooth devices"
      );
      // scan() returns { devices: [{ name, address, class? }] }
      // The list includes bonded devices first, then newly-discovered ones.
      return res?.devices || [];
    } catch (err) {
      throw new Error("Couldn't list Bluetooth devices: " + (err?.message || err));
    }
  }

  /**
   * Active discovery — alias for listPairedDevices in this plugin since
   * scan() already surfaces both bonded + unbonded.
   */
  async discoverUnpaired(onDevice) {
    const devices = await this.listPairedDevices();
    if (typeof onDevice === "function") devices.forEach(onDevice);
    return devices;
  }

  /**
   * @param {object} [opts]
   *   - address: MAC to connect to (required)
   *   - name: optional friendly name (logged)
   *   - insecure: if true, use connectInsecure (works around some pairing
   *     issues with cheap ELM327 clones with broken SDP)
   */
  async connect(opts = {}) {
    if (!opts.address) {
      throw new Error("Native Classic transport requires an address — pick a paired device or enter its MAC.");
    }
    await this.ensureReadyForUse();

    this.trace("info", `Connecting to ${opts.name || opts.address}…`);
    const connectFn = opts.insecure
      ? BluetoothSerial.connectInsecure.bind(BluetoothSerial)
      : BluetoothSerial.connect.bind(BluetoothSerial);
    try {
      await withTimeout(
        connectFn({ address: opts.address }),
        CONNECT_TIMEOUT_MS,
        `Connecting to ${opts.name || opts.address}`
      );
    } catch (err) {
      const hint = opts.insecure
        ? ""
        : " Try toggling the 'insecure' option if this is a cheap clone dongle.";
      throw new Error(
        `Couldn't open RFCOMM to ${opts.name || opts.address}. Adapter may not be paired yet — pair it in Android Settings (PIN 1234 or 0000) and retry.${hint} (${err?.message || err})`
      );
    }

    this.address = opts.address;
    this.name = opts.name || "ELM327";
    this.connected = true;

    // Subscribe to a delimited notification stream — the plugin buffers
    // bytes on the Android side and emits chunks when it sees the '>'
    // delimiter (ELM327 end-of-response marker). Cleaner than polling.
    try {
      await BluetoothSerial.startNotifications({
        address: this.address,
        delimiter: READ_DELIMITER,
      });
      this._readListener = await BluetoothSerial.addListener("onRead", (ev) => {
        if (ev?.value) this._emit(ev.value);
      });
    } catch (err) {
      this.trace("warn", `startNotifications failed (non-fatal): ${err?.message || err}`);
    }

    this.trace("info", "Classic BT connected — subscribed to ELM327 read stream.");
    return { name: this.name, address: this.address };
  }

  async write(text) {
    if (!this.connected) throw new Error("Not connected");
    await BluetoothSerial.write({ address: this.address, value: text });
  }

  async disconnect() {
    try { await this._readListener?.remove?.(); } catch (err) { console.debug("[classic-bt] listener already gone:", err?.message); }
    this._readListener = null;
    if (this.connected && this.address) {
      try {
        await BluetoothSerial.stopNotifications({ address: this.address });
      } catch (err) {
        console.debug("[classic-bt] stopNotifications non-fatal:", err?.message);
      }
      try {
        await BluetoothSerial.disconnect({ address: this.address });
      } catch (err) {
        console.debug("[classic-bt] disconnect non-fatal:", err?.message);
      }
    }
    this.connected = false;
    this.address = null;
  }
}
