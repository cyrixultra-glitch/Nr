/**
 * Public API for the OBD2 subsystem.
 *
 * Usage from React:
 *
 *   import { connectOBD, supportsBluetoothInThisContext, getPlatformInfo } from "../lib/obd";
 *
 *   const { client, transport } = await connectOBD({ onLog: (e) => append(e) });
 *   const rpm = await client.readRPM();
 *
 * The `connectOBD` factory picks the right transport automatically:
 *   - Capacitor native shell + Classic adapter → Native Classic SPP (cheap dongles work!)
 *   - Capacitor native shell + BLE adapter     → Native BLE
 *   - Web browser                              → Web Bluetooth (BLE only)
 */
import { pickTransport } from "./transport";
import { ELM327Client } from "./elm327-client";
import { isNativePlatform, getPlatform } from "./capacitor-env";
import { NativeClassicTransport } from "./native-classic-transport";

export { ELM327Client } from "./elm327-client";

export function getPlatformInfo() {
  return {
    isNative: isNativePlatform(),
    platform: getPlatform(),
  };
}

export function supportsBluetoothInThisContext() {
  if (isNativePlatform()) return { ok: true, mode: "native", note: "Native Bluetooth (Classic + BLE) available." };
  if (typeof navigator === "undefined") return { ok: false, mode: "ssr", note: "Server-side" };
  const ua = navigator.userAgent || "";
  const inIframe = (() => {
    try { return window.self !== window.top; } catch { return true; }
  })();
  if (inIframe) {
    return { ok: false, mode: "iframe-blocked",
             note: "Bluetooth blocked inside iframes. Open in a new tab — or install the Android app for Classic adapter support." };
  }
  if (/iPad|iPhone|iPod/.test(ua) && !window.MSStream) {
    return { ok: false, mode: "ios",
             note: "iOS blocks Web Bluetooth in every browser. Use Android Chrome — or the F150//TUNE Android app for Classic adapters." };
  }
  if (!navigator.bluetooth) {
    return { ok: false, mode: "no-api",
             note: "Browser doesn't expose navigator.bluetooth. Use Chrome / Edge on Android or desktop." };
  }
  return { ok: true, mode: "web-ble",
           note: "Web Bluetooth available (BLE adapters only). Install the F150//TUNE Android app for Classic adapter support." };
}

export async function connectOBD({ onLog, prefer, address, insecure } = {}) {
  const transport = await pickTransport({ onLog, prefer });
  const client = new ELM327Client(transport);
  if (onLog) client.setLogger(onLog);
  // Forward optional connection hints (manual MAC, insecure socket) to the
  // transport. Transports that don't understand them simply ignore.
  await client.connect({ address, insecure });
  return { client, transport };
}

// ── Paired-device enumeration (native classic only) ────────────────────────
// On the native APK these expose Android's BluetoothAdapter.getBondedDevices()
// and active discovery so the user can pick an adapter from a list instead
// of typing a MAC. On the web (where Bluetooth Classic isn't available
// anyway), these return empty.

/**
 * Returns Bluetooth devices the user has already paired in Android Settings.
 * No active radio scan needed — instant, doesn't require the adapter to be
 * advertising. iCar Pro, OBDLink, vLinker etc. that are already paired
 * show up here whether they're plugged in or not.
 */
export async function listPairedBluetoothDevices() {
  if (!isNativePlatform()) return [];
  const t = new NativeClassicTransport();
  return t.listPairedDevices();
}

/**
 * Active scan for nearby unpaired Bluetooth devices. Takes ~12s on Android.
 * Pass an onDevice callback to stream devices as they're found, or just
 * await the resolved list.
 */
export async function discoverUnpairedBluetoothDevices(onDevice) {
  if (!isNativePlatform()) return [];
  const t = new NativeClassicTransport();
  return t.discoverUnpaired(onDevice);
}
