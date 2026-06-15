/**
 * Tiny helper for checking whether we're running inside a Capacitor native shell.
 * Importing @capacitor/core in a pure browser context is safe — it just reports false.
 */
let _cap = null;
try {
  // eslint-disable-next-line global-require
  _cap = require("@capacitor/core").Capacitor;
} catch {
  _cap = null;
}

export function isNativePlatform() {
  try {
    return !!_cap?.isNativePlatform?.();
  } catch {
    return false;
  }
}

export function getPlatform() {
  try {
    return _cap?.getPlatform?.() || "web";
  } catch {
    return "web";
  }
}
