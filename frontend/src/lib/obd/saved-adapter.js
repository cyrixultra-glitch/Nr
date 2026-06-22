/**
 * Persistent storage for "last successful OBD adapter".
 *
 * Uses ONLY localStorage — which is durable across app restarts in the
 * Capacitor Android WebView. We previously also tried @capacitor/preferences
 * but it caused a "Preferences.then() is not implemented on android" startup
 * crash when the plugin wasn't fully registered in the native bundle, and
 * we don't need cross-WebView persistence for a single small JSON blob.
 */

const KEY = "f150tune.lastAdapter";

function read() {
  try {
    const v = window.localStorage?.getItem(KEY);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

function write(value) {
  try {
    window.localStorage?.setItem(KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function clear() {
  try { window.localStorage?.removeItem(KEY); } catch { /* ignore */ }
}

export async function rememberAdapter(adapter) {
  if (!adapter?.address) return null;
  const record = {
    address: adapter.address,
    name: adapter.name || adapter.address,
    insecure: !!adapter.insecure,
    at: Date.now(),
  };
  write(record);
  return record;
}

export async function recallAdapter() {
  return read();
}

export async function forgetAdapter() {
  clear();
}
