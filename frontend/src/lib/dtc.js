/**
 * Local DTC lookup — pure JS, no network.
 *
 * Source of truth: /app/backend/dtc_codes.py
 * Bundled lookup table: /app/frontend/src/data/dtc.json
 */
import DTC from "../data/dtc.json";

export function lookupDTC(code) {
  const key = String(code || "").toUpperCase();
  const entry = DTC[key];
  if (entry) {
    return { code: key, ...entry, known: true };
  }
  // Provide a reasonable shape even for unknown codes so the UI doesn't break.
  return {
    code: key,
    description: "Unknown DTC — not in our local database. Consult Ford service info or FORScan.",
    severity: "unknown",
    category: inferCategory(key),
    known: false,
  };
}

function inferCategory(code) {
  if (!code) return "unknown";
  const c = code[0];
  return { P: "Powertrain", B: "Body", C: "Chassis", U: "Network" }[c] || "unknown";
}
