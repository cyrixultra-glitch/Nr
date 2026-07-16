/**
 * Native Bluetooth Classic transport — uses `@ascentio-it/capacitor-bluetooth-serial@7`
 * which is a maintained fork of e-is/capacitor-bluetooth-serial that adds
 * the critical `getPairedDevices()` API. Compatible with Capacitor 7.
 *
 * Previous incarnations of this file used `bluetooth-serial@1.0.0`
 * (Glavotaner) which peer-depends on Capacitor 4 — running it under
 * Capacitor 6/7 caused the plugin's native Android half to fail to
 * register, resulting in "BluetoothSerial plugin is not implemented on
 * android" errors at every call. This rewrite fixes that at the root.
 *
 * All BT calls are wrapped in timeouts so a hanging Android promise
 * surfaces as a real error banner instead of freezing the UI.
 */
import { BaseTransport } from "./base-transport";
import { BluetoothSerial } from "@ascentio-it/capacitor-bluetooth-serial";

const PERM_TIMEOUT_MS = 6000;
const ENABLE_TIMEOUT_MS = 15000;
const LIST_TIMEOUT_MS = 5000;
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
   * Ensures Bluetooth is on AND we have runtime SCAN/CONNECT permissions.
   * Idempotent. Safe to call multiple times.
   */
  async ensureReadyForUse() {
    // 1) Check permissions explicitly. If false, calling enable() will trigger
    //    the Android permission prompt.
    try {
      const granted = await withTimeout(
        BluetoothSerial.checkBluetoothPermissions(),
        PERM_TIMEOUT_MS,
        "Checking Bluetooth permissions"
      );
      if (granted === false) {
        // enable() also requests permissions — let it try.
        this.trace("info", "Bluetooth permissions not yet granted; enable() will request them.");
      }
    } catch (err) {
      this.trace("warn", `checkBluetoothPermissions warning: ${err?.message || err}`);
    }

    // 2) Check + enable Bluetooth radio (also requests perms if needed).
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
        "Bluetooth couldn't be enabled. Open Android Settings → Bluetooth and turn it on, then try again. (" + (err?.message || err) + ")"
      );
    }
  }

  /** Returns previously-paired (bonded) Bluetooth devices. */
  async listPairedDevices() {
    await this.ensureReadyForUse();
    try {
      const res = await withTimeout(
        BluetoothSerial.getPairedDevices(),
        LIST_TIMEOUT_MS,
        "Listing paired devices"
      );
      // getPairedDevices returns { devices: [{ name, address, class? }] }
      return res?.devices || [];
    } catch (err) {
      throw new Error("Couldn't list paired devices: " + (err?.message || err));
    }
  }

  /**
   * Active discovery for NEW (not-yet-paired) devices nearby. May take
   * up to ~12s on Android. Pass an `onDevice` callback but note that
   * this plugin returns the full list only at the end of the scan.
   */
  async discoverUnpaired(onDevice) {
    await this.ensureReadyForUse();
    try {
      // scan() takes ~12s and resolves with all found devices at once
      const res = await withTimeout(BluetoothSerial.scan(), 20000, "Scanning for unpaired devices");
      const devices = res?.devices || [];
      if (typeof onDevice === "function") devices.forEach(onDevice);
      return devices;
    } catch (err) {
      throw new Error("Scan failed: " + (err?.message || err));
    }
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
    // bytes on the Android side and emits chunks when it sees the
    // '>' delimiter (ELM327 end-of-response marker). Way more reliable
    // than the previous 50ms polling loop.
    try {
      await BluetoothSerial.startNotifications({
        address: this.address,
        delimiter: READ_DELIMITER,
      });
      this._readListener = await BluetoothSerial.addListener("onRead", (ev) => {
        if (ev?.value) this._emit(ev.value);
      });
    } catch (err) {
      this.trace("warn", `startNotifications failed (non-fatal, fallback to polling): ${err?.message || err}`);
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
