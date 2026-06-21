/**
 * Persistent storage for "last successful OBD adapter" — uses Capacitor
 * Preferences on native, falls back to localStorage on web. Lets users
 * paste their iCar Pro MAC once, then auto-reconnect on every subsequent
 * app launch without re-typing it.
 */

const KEY = "f150tune.lastAdapter";

let _prefs = null;
async function loadPrefs() {
  if (_prefs !== null) return _prefs;
  try {
    const mod = await import("@capacitor/preferences");
    _prefs = mod.Preferences;
  } catch {
    _prefs = false;
  }
  return _prefs;
}

export async function rememberAdapter(adapter) {
  if (!adapter?.address) return;
  const payload = JSON.stringify({
    address: adapter.address,
    name: adapter.name || adapter.address,
    insecure: !!adapter.insecure,
    at: Date.now(),
  });
  try {
    const p = await loadPrefs();
    if (p) {
      await p.set({ key: KEY, value: payload });
      return;
    }
  } catch { /* fall through to localStorage */ }
  try { window.localStorage?.setItem(KEY, payload); } catch { /* ignore */ }
}

export async function recallAdapter() {
  try {
    const p = await loadPrefs();
    if (p) {
      const { value } = await p.get({ key: KEY });
      if (value) return JSON.parse(value);
    }
  } catch { /* fall through */ }
  try {
    const v = window.localStorage?.getItem(KEY);
    if (v) return JSON.parse(v);
  } catch { /* ignore */ }
  return null;
}

export async function forgetAdapter() {
  try {
    const p = await loadPrefs();
    if (p) await p.remove({ key: KEY });
  } catch { /* ignore */ }
  try { window.localStorage?.removeItem(KEY); } catch { /* ignore */ }
}
