/**
 * Ford F-Series Mode 22 PID catalog (gen 12/13: 2009-2020).
 *
 * Mode 0x22 is "ReadDataByIdentifier" used both inside UDS (over CAN) and
 * inside legacy OBD-II as a manufacturer-specific extension. Ford uses it
 * heavily — the live data FORScan shows that generic OBD-II scanners can't
 * see (knock retard, AFR Bank 1, trans temp, individual EGT, oil life,
 * boost desired vs actual, etc.) comes from Mode 22 PIDs.
 *
 * Compatibility caveats:
 *   - PID maps shift between calibrations (e.g. a 2015 3.5L EB Raptor and
 *     a 2018 5.0L Coyote often use different PIDs for the SAME signal).
 *   - We list the most commonly verified PIDs from the FORScan community
 *     database. Each entry encodes the formula needed to convert the raw
 *     bytes into a human-readable value with units.
 *   - `engines` is the set of engine_id strings (matches the static
 *     engines.json catalog) this PID is known to work on. Empty/undefined
 *     means "try on all Ford F-Series".
 */

/**
 * Each PID:
 *   { pid: "1940",   // 4 hex chars — gets prefixed with "22" on the wire
 *     name: "...",
 *     unit: "...",
 *     bytes: 1|2,
 *     decode: (a, b) => number,
 *     engines: ["3.5L_ECOBOOST", ...]   // optional
 *   }
 */
export const FORD_PIDS = [
  // ── Engine — applicable to all gas engines ──────────────────────────────
  {
    pid: "1940",
    name: "Spark advance (commanded)",
    unit: "°",
    bytes: 2,
    decode: (a, b) => Math.round((((a << 8) | b) - 1024) / 4 * 10) / 10,
  },
  {
    pid: "1941",
    name: "Knock retard",
    unit: "°",
    bytes: 1,
    decode: (a) => Math.round((a - 64) / 4 * 10) / 10,
    engines: ["3.5L_ECOBOOST", "2.7L_ECOBOOST", "2.3L_ECOBOOST", "3.5L_HOPF"],
  },
  {
    pid: "1156",
    name: "Boost actual (intake manifold)",
    unit: "psi",
    bytes: 2,
    decode: (a, b) => Math.round((((a << 8) | b) / 10 - 14.7) * 10) / 10,
    engines: ["3.5L_ECOBOOST", "2.7L_ECOBOOST", "2.3L_ECOBOOST"],
  },
  {
    pid: "1157",
    name: "Boost desired",
    unit: "psi",
    bytes: 2,
    decode: (a, b) => Math.round((((a << 8) | b) / 10 - 14.7) * 10) / 10,
    engines: ["3.5L_ECOBOOST", "2.7L_ECOBOOST", "2.3L_ECOBOOST"],
  },
  {
    pid: "1149",
    name: "AFR Bank 1 commanded",
    unit: ":1",
    bytes: 2,
    decode: (a, b) => Math.round(((a << 8) | b) / 32768 * 14.7 * 100) / 100,
  },
  {
    pid: "1635",
    name: "Engine oil temperature",
    unit: "°F",
    bytes: 1,
    decode: (a) => Math.round((a - 40) * 9 / 5 + 32),
  },
  // ── Transmission (6R80/10R80) ───────────────────────────────────────────
  {
    pid: "1674",
    name: "Trans fluid temperature",
    unit: "°F",
    bytes: 2,
    decode: (a, b) => Math.round((((a << 8) | b) / 16 - 40) * 9 / 5 + 32),
  },
  {
    pid: "1E12",
    name: "Trans gear (current)",
    unit: "",
    bytes: 1,
    decode: (a) => a, // 0=neutral, 1..10 = gear
  },
  // ── Fuel system ─────────────────────────────────────────────────────────
  {
    pid: "1131",
    name: "Fuel rail pressure (high-side)",
    unit: "psi",
    bytes: 2,
    decode: (a, b) => Math.round(((a << 8) | b) * 0.145),
    engines: ["3.5L_ECOBOOST", "2.7L_ECOBOOST", "2.3L_ECOBOOST", "5.0L_COYOTE"],
  },
  // ── Misc ────────────────────────────────────────────────────────────────
  {
    pid: "DD01",
    name: "Engine oil life remaining",
    unit: "%",
    bytes: 1,
    decode: (a) => Math.round(a * 100 / 255),
  },
];

export function pidsForEngine(engineId) {
  if (!engineId) return FORD_PIDS;
  return FORD_PIDS.filter((p) => !p.engines || p.engines.includes(engineId));
}
