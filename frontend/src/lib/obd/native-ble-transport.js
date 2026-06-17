/**
 * Native Bluetooth LE transport — Android (and iOS via Capacitor, though we
 * don't ship iOS yet). Uses @capacitor-community/bluetooth-le.
 *
 * On Android, native BLE access is identical to Web Bluetooth functionally,
 * but doesn't have the iframe/permissions-policy restriction.
 */
import { BaseTransport } from "./base-transport";

const KNOWN_SERVICES = [
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
];

let _bleRef = null;
async function loadPlugin() {
  if (_bleRef) return _bleRef;
  const mod = await import("@capacitor-community/bluetooth-le");
  // Wrap to avoid the Capacitor proxy being mistaken for a thenable on await.
  _bleRef = { ble: mod.BleClient };
  return _bleRef;
}

export class NativeBleTransport extends BaseTransport {
  constructor() {
    super();
    this.deviceId = null;
    this.serviceUuid = null;
    this.writeUuid = null;
    this.notifyUuid = null;
    this.kind = "native-ble";
  }

  async isAvailable() {
    try {
      const { ble } = await loadPlugin();
      await ble.initialize();
      return true;
    } catch (err) {
      this.trace("warn", `BLE plugin not available: ${err.message}`);
      return false;
    }
  }

  async connect() {
    const { ble } = await loadPlugin();
    await ble.initialize();
    this.trace("info", "Opening native BLE picker…");
    const device = await ble.requestDevice({
      services: KNOWN_SERVICES,
      optionalServices: KNOWN_SERVICES,
    });
    await ble.connect(device.deviceId, () => {
      this.trace("warn", "BLE device disconnected");
      this.connected = false;
    });
    this.deviceId = device.deviceId;
    this.name = device.name || "ELM327";

    // Discover working service/characteristic combo
    const services = await ble.getServices(device.deviceId);
    for (const svc of services || []) {
      if (!KNOWN_SERVICES.includes(svc.uuid)) continue;
      const writeChar = svc.characteristics?.find(
        (c) => c.properties?.write || c.properties?.writeWithoutResponse
      );
      const notifyChar = svc.characteristics?.find((c) => c.properties?.notify);
      if (!writeChar || !notifyChar) continue;
      this.serviceUuid = svc.uuid;
      this.writeUuid = writeChar.uuid;
      this.notifyUuid = notifyChar.uuid;
      await ble.startNotifications(device.deviceId, svc.uuid, notifyChar.uuid, (value) => {
        const text = new TextDecoder().decode(value);
        this._emit(text);
      });
      this.connected = true;
      this.trace("info", `Native BLE ready on ${svc.uuid.slice(4, 8).toUpperCase()}.`);
      return { name: this.name, address: this.deviceId };
    }
    throw new Error("Connected but no compatible BLE service found on this adapter.");
  }

  async write(text) {
    const { ble } = await loadPlugin();
    const payload = new TextEncoder().encode(text);
    await ble.writeWithoutResponse(this.deviceId, this.serviceUuid, this.writeUuid, new DataView(payload.buffer));
  }

  async disconnect() {
    try {
      const { ble } = await loadPlugin();
      await ble.disconnect(this.deviceId);
    } catch (err) {
      this.trace("warn", `BLE disconnect error: ${err.message}`);
    }
    this.connected = false;
  }
}
