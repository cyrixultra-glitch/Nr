/**
 * Pure-JS port of the backend's tune export — JSON / CSV / XML formatted
 * for SCT Advantage III & HP Tuners VCM Suite consumption.
 *
 * Source of truth: /app/backend/routes/exports.py
 */
import { getEngine } from "./simulator";

/**
 * CSV-injection neutralization (P3 hardening, v23 security audit).
 *
 * A cell whose first character is `=`, `+`, `-`, `@`, or a control char that
 * Excel/LibreOffice interpret as the start of a formula can execute arbitrary
 * macros when the user opens the exported file. We prefix any such cell with
 * a single quote `'` — the de-facto OWASP-recommended neutralization, which
 * leaves the value intact for scripts but neuters the formula engine.
 *
 * https://owasp.org/www-community/attacks/CSV_Injection
 */
function csvSafe(val) {
  const s = String(val ?? "");
  if (s.length === 0) return s;
  const first = s.charCodeAt(0);
  // 0x09 tab, 0x0D carriage return — both abused as formula leaders in some viewers
  if (first === 0x3D || first === 0x2B || first === 0x2D || first === 0x40 || first === 0x09 || first === 0x0D) {
    return "'" + s;
  }
  // Quote any cell containing a comma, newline, or double-quote, escaping inner quotes.
  if (/[,\n"]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

const nowIso = () => new Date().toISOString();
const xmlEscape = (s) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function exportTuneJSON(tune, vehicle) {
  const payload = {
    format: "SCT-Compatible-JSON",
    version: "1.1",
    vehicle: vehicle ? {
      vin: vehicle.vin, year: vehicle.year, model: vehicle.model,
      trim: vehicle.trim || "", odometer_mi: vehicle.odometer_mi || 0,
    } : { vin: null, year: null, model: null, trim: null, odometer_mi: null },
    name: tune.name,
    engine: tune.engine_id,
    goal: tune.goal,
    fuel_octane: tune.fuel_octane,
    params: tune.params,
    notes: tune.notes || "",
    exported_at: nowIso(),
    warning: vehicle ? null : "TUNE NOT LINKED TO A VIN — link to a Garage vehicle before flashing via SCT X4 / HP Tuners",
  };
  return JSON.stringify(payload, null, 2);
}

export function exportTuneCSV(tune, vehicle) {
  const lines = [];
  if (vehicle) {
    lines.push(`# VIN,${csvSafe(vehicle.vin)}`);
    lines.push(`# Vehicle,${csvSafe(`${vehicle.year} ${vehicle.model} ${vehicle.trim || ""}`)}`);
    lines.push(`# Odometer_mi,${csvSafe(vehicle.odometer_mi || 0)}`);
  } else {
    lines.push("# VIN,UNASSIGNED — link to a vehicle in Garage before flashing");
  }
  lines.push(`# Tune,${csvSafe(tune.name)}`);
  lines.push(`# Engine,${csvSafe(tune.engine_id)}`);
  lines.push(`# Goal,${csvSafe(tune.goal)}`);
  lines.push(`# Octane,${csvSafe(tune.fuel_octane)}`);
  lines.push("parameter,value,unit,category");
  const eng = getEngine(tune.engine_id) || { params: {} };
  for (const [k, v] of Object.entries(tune.params)) {
    const s = eng.params[k] || {};
    lines.push(`${csvSafe(k)},${csvSafe(v)},${csvSafe(s.unit || "")},${csvSafe(s.category || "")}`);
  }
  return lines.join("\n");
}

export function exportTuneXML(tune, vehicle) {
  const e = xmlEscape;
  const eng = getEngine(tune.engine_id) || { params: {} };
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<CustomTune format="SCT-Compatible" version="1.1">',
    "  <Vehicle>",
    `    <VIN>${vehicle ? e(vehicle.vin) : "UNASSIGNED"}</VIN>`,
    `    <Year>${vehicle?.year ?? ""}</Year>`,
    `    <Model>${vehicle ? e(vehicle.model) : ""}</Model>`,
    `    <Trim>${vehicle ? e(vehicle.trim || "") : ""}</Trim>`,
    `    <Odometer>${vehicle?.odometer_mi ?? 0}</Odometer>`,
    "  </Vehicle>",
    `  <Name>${e(tune.name)}</Name>`,
    `  <Engine>${e(tune.engine_id)}</Engine>`,
    `  <Goal>${e(tune.goal)}</Goal>`,
    `  <FuelOctane>${tune.fuel_octane}</FuelOctane>`,
    "  <Parameters>",
  ];
  for (const [k, v] of Object.entries(tune.params)) {
    const s = eng.params[k] || {};
    lines.push(`    <Param name="${e(k)}" unit="${e(s.unit || "")}" category="${e(s.category || "")}">${v}</Param>`);
  }
  lines.push("  </Parameters>");
  lines.push(`  <Notes>${e(tune.notes || "")}</Notes>`);
  lines.push("</CustomTune>");
  return lines.join("\n");
}

/**
 * Build a `data:` URL for the given tune in the chosen format. The Tune
 * Editor / Dashboard wires these straight into <a download> elements so we
 * never have to round-trip the file through the backend.
 */
export function exportTuneDataUrl(tune, vehicle, format = "json") {
  const safeName = (tune.name || "tune").replace(/\s+/g, "_");
  const vinSuffix = vehicle?.vin ? `_${vehicle.vin.slice(-6)}` : "";
  const filename = `${safeName}${vinSuffix}.${format}`;
  let body, mime;
  if (format === "csv") { body = exportTuneCSV(tune, vehicle); mime = "text/csv"; }
  else if (format === "xml") { body = exportTuneXML(tune, vehicle); mime = "application/xml"; }
  else { body = exportTuneJSON(tune, vehicle); mime = "application/json"; }
  // Use data URLs so it works in the Capacitor WebView with no network call.
  const url = `data:${mime};charset=utf-8,${encodeURIComponent(body)}`;
  return { url, filename, body, mime };
}
