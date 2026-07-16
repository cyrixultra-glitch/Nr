/**
 * Native Bluetooth Classic transport — uses the Glavotaner
 * `bluetooth-serial` Capacitor plugin (fork of don/BluetoothSerial) which
 * exposes both `list()` (paired/bonded devices) and `discoverUnpaired()`
 * (active discovery). That's the key reason we use this plugin over
 * @e-is/capacitor-bluetooth-serial — the previous one couldn't enumerate
 * already-paired devices like the user's iCar Pro.
 *
 * The plugin doesn't have a built-in delimiter-based notification stream,
 * so we poll `available()` + `read()` at 50ms to drain incoming data and
 * emit it via the standard transport `onData` callback.
 */
import { BaseTransport } from "./base-transport";

const POLL_INTERVAL_MS = 50;
const READ_GAP_MS = 30;  // settle time after each read

// Every BT call gets a hard timeout so a silently-hanging Android
// permission dialog / stalled plugin promise surfaces as a real error
// instead of freezing the UI on "looking for previously paired devices…"
// forever. Values are generous but bounded.
const PERM_TIMEOUT_MS = 6000;
const ENABLE_TIMEOUT_MS = 15000;   // user may need to tap "Allow" on the enable dialog
const LIST_TIMEOUT_MS = 5000;
const CONNECT_TIMEOUT_MS = 12000;  // RFCOMM handshakes can be slow on cheap clones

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

async function loadPlugin() {
  const mod = await import("bluetooth-serial");
  return mod.BluetoothSerial;
}

export class NativeClassicTransport extends BaseTransport {
  constructor() {
    super("native-classic");
    this.address = null;
    this.name = null;
    this._pollTimer = null;
    this._connectionListener = null;
  }

  /**
   * Ensures Bluetooth is on AND we have the runtime SCAN/CONNECT permissions.
   * Idempotent. Safe to call multiple times.
   *
   * All sub-calls are wrapped in timeouts. If the permissions dialog is
   * suppressed by Android (e.g. user previously chose "Don't ask again"),
   * or if the plugin promise silently never resolves on some OEM builds,
   * we surface a clear actionable error instead of hanging forever.
   */
  async ensureReadyForUse() {
    const bt = await loadPlugin();

    // 1) Request runtime permissions (Android 12+). On older Androids this
    //    is a no-op. If the user has permanently denied, `requestPermissions`
    //    resolves without showing UI — we detect that below.
    try {
      await withTimeout(
        bt.requestPermissions({ permissions: ["scan", "connect"] }),
        PERM_TIMEOUT_MS,
        "Requesting Bluetooth permissions"
      );
    } catch (err) {
      // Non-fatal here — we'll verify with checkPermissions next.
      this.trace("warn", `requestPermissions warning: ${err?.message || err}`);
    }

    // 2) Verify permissions actually got granted. This is what catches the
    //    "no popup appeared" case — the plugin silently swallowed the request
    //    because the OS denied without prompting.
    try {
      const check = await withTimeout(
        bt.checkPermissions?.() ?? Promise.resolve(null),
        PERM_TIMEOUT_MS,
        "Checking Bluetooth permissions"
      );
      if (check && typeof check === "object") {
        // Plugin returns { scan: "granted" | "denied" | "prompt", connect: ... }
        const denied = [];
        if (check.scan && check.scan !== "granted") denied.push("Nearby devices (scan)");
        if (check.connect && check.connect !== "granted") denied.push("Nearby devices (connect)");
        if (denied.length > 0) {
          throw new Error(
            `Bluetooth permission not granted: ${denied.join(", ")}. ` +
            `Open Settings → Apps → F150//TUNE → Permissions → Nearby devices → Allow, then reopen the app.`
          );
        }
      }
    } catch (err) {
      // Only re-throw if this is our permission error, not the timeout
      if (err?.message?.includes("permission not granted")) throw err;
      this.trace("warn", `checkPermissions unavailable (OK on older Android): ${err?.message || err}`);
    }

    // 3) Check + enable Bluetooth radio.
    try {
      const en = await withTimeout(bt.isEnabled(), LIST_TIMEOUT_MS, "Checking Bluetooth state");
      if (!en?.isEnabled) {
        await withTimeout(bt.enable(), ENABLE_TIMEOUT_MS, "Enabling Bluetooth");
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
    const bt = await loadPlugin();
    try {
      const res = await withTimeout(bt.list(), LIST_TIMEOUT_MS, "Listing paired devices");
      return res?.devices || [];
    } catch (err) {
      throw new Error("Couldn't list paired devices: " + (err?.message || err));
    }
  }

  /**
   * Active discovery for NEW (not-yet-paired) devices nearby. May take
   * up to ~12s on Android. Pass an `onDevice` callback to receive devices
   * as they're found (otherwise you get the full list at the end).
   */
  async discoverUnpaired(onDevice) {
    await this.ensureReadyForUse();
    const bt = await loadPlugin();
    let listener = null;
    if (typeof onDevice === "function") {
      listener = await bt.addListener("discoverUnpaired", (ev) => {
        const devices = ev?.devices || [];
        devices.forEach(onDevice);
      });
    }
    try {
      // Android's active discovery takes up to ~12s hardware-side. Give it 20s
      // total before treating it as stuck.
      const res = await withTimeout(bt.discoverUnpaired(), 20000, "Scanning for unpaired devices");
      return res?.devices || [];
    } finally {
      try { await listener?.remove?.(); } catch (err) { console.debug("[classic-bt] discover listener cleanup:", err?.message); }
    }
  }

  /**
   * @param {object} [opts]
   *   - address: MAC to connect to (required for native classic)
   *   - name: optional friendly name (logged)
   *   - insecure: if true, use connectInsecure (works around some pairing
   *     issues with cheap ELM327 clones with broken SDP)
   */
  async connect(opts = {}) {
    if (!opts.address) {
      throw new Error("Native Classic transport requires an address — call listPairedDevices() first and let the user pick one.");
    }
    await this.ensureReadyForUse();
    const bt = await loadPlugin();

    this.trace("info", `Connecting to ${opts.name || opts.address}…`);
    const connectFn = opts.insecure ? bt.connectInsecure.bind(bt) : bt.connect.bind(bt);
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

    // Track unexpected disconnects so the UI can react.
    try {
      this._connectionListener = await bt.addListener("connectionChange", (ev) => {
        this.trace("info", `connectionChange → ${ev?.state}`);
        if (ev?.state === "NONE") {
          this.connected = false;
          this._stopPolling();
        }
      });
    } catch (err) {
      console.debug("[classic-bt] connectionChange listener unavailable:", err?.message);
    }

    // Start polling for incoming bytes. ELM327 responses always terminate
    // with '>' so we accumulate raw text and let the higher layer split.
    this._startPolling(bt);
    this.trace("info", "Classic BT connected — polling for ELM327 responses.");
    return { name: this.name, address: this.address };
  }

  _startPolling(bt) {
    this._stopPolling();
    let accum = "";
    const tick = async () => {
      if (!this.connected) return;
      try {
        const avail = await bt.available();
        if (avail?.available > 0) {
          const { data } = await bt.read();
          if (data) {
            accum += data;
            // ELM327 marks end-of-response with '>'. We emit immediately on
            // every chunk; the ELM327 client buffers internally and acts
            // when it sees '>'.
            this._emit(accum);
            accum = "";
          }
        }
      } catch (err) {
        console.debug("[classic-bt] poll read error (non-fatal):", err?.message);
      } finally {
        this._pollTimer = setTimeout(tick, this.connected ? POLL_INTERVAL_MS : READ_GAP_MS);
      }
    };
    this._pollTimer = setTimeout(tick, POLL_INTERVAL_MS);
  }

  _stopPolling() {
    if (this._pollTimer) {
      clearTimeout(this._pollTimer);
      this._pollTimer = null;
    }
  }

  async write(text) {
    if (!this.connected) throw new Error("Not connected");
    const bt = await loadPlugin();
    await bt.write({ data: text });
  }

  async disconnect() {
    this._stopPolling();
    try { await this._connectionListener?.remove?.(); } catch (err) { console.debug("[classic-bt] listener already gone:", err?.message); }
    this._connectionListener = null;
    if (this.connected) {
      try {
        const bt = await loadPlugin();
        await bt.disconnect();
      } catch (err) {
        console.debug("[classic-bt] disconnect non-fatal:", err?.message);
      }
    }
    this.connected = false;
    this.address = null;
  }
}
