/**
 * Local DB — offline-first storage for vehicles & tunes.
 *
 * Uses idb-keyval (IndexedDB wrapper) — durable across app restarts and
 * uninstalls (well, restarts at least). Mirrors the shape of our backend
 * API responses so the existing UI code keeps working with zero changes.
 *
 * NOTE: this replaces the previous backend round-trips for ~90% of the
 * app's reads/writes. The only things that still need the network are AI
 * tune suggestions and AI datalog analysis — see `api.js` for the routing.
 */
import { get, set, del, keys, createStore } from "idb-keyval";

const VEHICLE_STORE = createStore("f150tune-vehicles-db", "vehicles");
const TUNE_STORE = createStore("f150tune-tunes-db", "tunes");
const META_STORE = createStore("f150tune-meta-db", "meta");
// SEC-001 (v23): stock files moved off the server and into IndexedDB so
// firmware binaries and VINs never leave the device.
const STOCK_FILE_STORE = createStore("f150tune-stock-files-db", "stock_files");
// Recorded live-dash datalogs — full CSV + summary stats stored locally.
// Backend never sees these; only the AI analysis endpoint sees them
// transiently (and doesn't persist).
const DATALOG_STORE = createStore("f150tune-datalogs-db", "datalogs");

const uid = () => (typeof crypto !== "undefined" && crypto.randomUUID)
  ? crypto.randomUUID()
  : "id-" + Math.random().toString(36).slice(2) + Date.now().toString(36);

const nowIso = () => new Date().toISOString();

// ── VEHICLES ────────────────────────────────────────────────────────────────
export async function listVehicles() {
  const ks = await keys(VEHICLE_STORE);
  const items = await Promise.all(ks.map((k) => get(k, VEHICLE_STORE)));
  return items.filter(Boolean).sort((a, b) => (a.created_at || "").localeCompare(b.created_at || ""));
}

export async function getVehicle(id) {
  return (await get(id, VEHICLE_STORE)) || null;
}

export async function createVehicle(body) {
  const v = {
    id: uid(),
    user_id: "local",
    vin: (body.vin || "").toUpperCase(),
    name: body.name || "",
    year: body.year ?? null,
    model: body.model || "F150",
    trim: body.trim || "",
    engine_id: body.engine_id || null,
    odometer_mi: body.odometer_mi || 0,
    mods: body.mods || [],
    stock_file_id: null,
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  await set(v.id, v, VEHICLE_STORE);
  return v;
}

export async function updateVehicle(id, body) {
  const existing = await getVehicle(id);
  if (!existing) throw new Error("Vehicle not found");
  const updated = { ...existing, ...body, id, updated_at: nowIso() };
  await set(id, updated, VEHICLE_STORE);
  return updated;
}

export async function deleteVehicle(id) {
  await del(id, VEHICLE_STORE);
  // Also delete tunes belonging to this vehicle.
  const ts = await listTunes(id);
  await Promise.all(ts.map((t) => del(t.id, TUNE_STORE)));
  return { deleted: true };
}

// ── TUNES ───────────────────────────────────────────────────────────────────
export async function listTunes(vehicleId) {
  const ks = await keys(TUNE_STORE);
  const items = await Promise.all(ks.map((k) => get(k, TUNE_STORE)));
  let arr = items.filter(Boolean);
  if (vehicleId) arr = arr.filter((t) => t.vehicle_id === vehicleId);
  return arr.sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
}

export async function getTune(id) {
  return (await get(id, TUNE_STORE)) || null;
}

export async function createTune(body) {
  const t = {
    id: uid(),
    user_id: "local",
    vehicle_id: body.vehicle_id || null,
    engine_id: body.engine_id,
    name: body.name || "Untitled Tune",
    goal: body.goal || "daily",
    fuel_octane: body.fuel_octane || 91,
    params: body.params || {},
    notes: body.notes || "",
    version: 1,
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  await set(t.id, t, TUNE_STORE);
  return t;
}

export async function updateTune(id, body) {
  const existing = await getTune(id);
  if (!existing) throw new Error("Tune not found");
  const updated = {
    ...existing,
    ...body,
    id,
    version: (existing.version || 1) + 1,
    updated_at: nowIso(),
  };
  await set(id, updated, TUNE_STORE);
  return updated;
}

export async function deleteTune(id) {
  await del(id, TUNE_STORE);
  return { deleted: true };
}

// ── STOCK FILES ────────────────────────────────────────────────────────────
// Stock-file = original ECU firmware backup (.cef / .bin / .strategy / .hpt)
// pulled from the truck with FORScan / SCT X4 BEFORE flashing a custom tune.
// Stored as a real Blob in IndexedDB — never uploaded to the server. The
// privacy policy (`pages/Privacy.jsx`) explicitly states firmware stays
// on-device; this implementation enforces that contract.

async function _sha256Prefix(blob) {
  if (!crypto?.subtle) return "";
  const buf = await blob.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

export async function listStockFiles(vehicleId) {
  const ks = await keys(STOCK_FILE_STORE);
  const items = await Promise.all(ks.map((k) => get(k, STOCK_FILE_STORE)));
  let arr = items.filter(Boolean);
  if (vehicleId) arr = arr.filter((s) => s.vehicle_id === vehicleId);
  // Don't ship the binary blob in list responses — UI only needs metadata.
  return arr
    .map(({ blob: _blob, ...meta }) => meta)
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
}

export async function getStockFile(id) {
  return (await get(id, STOCK_FILE_STORE)) || null;
}

export async function uploadStockFile(vehicleId, file, sourceTool = "SCT X4", notes = "") {
  const vehicle = await getVehicle(vehicleId);
  if (!vehicle) throw new Error("Vehicle not found");
  const filename = file.name || "stock.bin";
  const ext = (filename.split(".").pop() || "bin").toLowerCase();
  const knownKinds = new Set(["cef", "bin", "strategy", "hpt"]);
  const file_kind = knownKinds.has(ext) ? ext : "other";
  const blob = file instanceof Blob ? file : new Blob([file]);
  const sha = await _sha256Prefix(blob);
  const now = nowIso();
  const rec = {
    id: uid(),
    vehicle_id: vehicleId,
    vin: vehicle.vin,
    filename,
    source_tool: sourceTool,
    file_kind,
    saved_at: now,
    storage_location: "On-device IndexedDB",
    notes,
    file_size_kb: Math.round(blob.size / 1024 * 10) / 10,
    created_at: now,
    has_binary: true,
    sha256_prefix: sha,
    blob,
  };
  await set(rec.id, rec, STOCK_FILE_STORE);
  const { blob: _omit, ...meta } = rec;
  return meta;
}

/** Metadata-only record (no binary). Used when the user keeps the actual
 *  file elsewhere (OneDrive, Dropbox, USB) and just wants a paper trail. */
export async function createStockFileMetadata(vehicleId, body) {
  const vehicle = await getVehicle(vehicleId);
  if (!vehicle) throw new Error("Vehicle not found");
  const now = nowIso();
  const rec = {
    id: uid(),
    vehicle_id: vehicleId,
    vin: vehicle.vin,
    filename: body.filename || "stock.bin",
    source_tool: body.source_tool || "Other",
    file_kind: body.file_kind || "other",
    saved_at: body.saved_at || now,
    storage_location: body.storage_location || "External (user-managed)",
    notes: body.notes || "",
    file_size_kb: body.file_size_kb || 0,
    created_at: now,
    has_binary: false,
    sha256_prefix: "",
    blob: null,
  };
  await set(rec.id, rec, STOCK_FILE_STORE);
  const { blob: _omit, ...meta } = rec;
  return meta;
}

export async function deleteStockFile(id) {
  await del(id, STOCK_FILE_STORE);
  return { deleted: true };
}

export async function getStockFileBlobUrl(id) {
  const rec = await getStockFile(id);
  if (!rec?.blob) return null;
  return URL.createObjectURL(rec.blob);
}

export async function stockPullStatus(vehicleId) {
  const list = await listStockFiles(vehicleId);
  const latest = list.find((s) => s.has_binary);
  if (latest) {
    return { has_pull: true, saved_at: latest.saved_at, filename: latest.filename, file_kind: latest.file_kind };
  }
  return { has_pull: false };
}

// ── META ────────────────────────────────────────────────────────────────────
// Used to track BYOK keys for AI, last-used adapter MAC, etc.
export async function getMeta(key) {
  return (await get(key, META_STORE)) ?? null;
}
export async function setMeta(key, value) {
  await set(key, value, META_STORE);
  return value;
}

// ── DATALOGS ────────────────────────────────────────────────────────────────
// Live-dash recordings: full CSV + row count + duration. Kept locally in
// IndexedDB. Rows can be large (thousands of samples) so we store the raw
// CSV text — a 10-minute drive @ 5Hz ≈ 3000 rows ≈ ~200KB, well within
// IndexedDB's quota (which is typically 50%+ of free disk on Android).
export async function listDatalogs(vehicleId = null) {
  const ks = await keys(DATALOG_STORE);
  const items = await Promise.all(ks.map((k) => get(k, DATALOG_STORE)));
  const filtered = items.filter(Boolean).filter((d) => !vehicleId || d.vehicle_id === vehicleId);
  return filtered.sort((a, b) => (b.recorded_at || "").localeCompare(a.recorded_at || ""));
}

export async function getDatalog(id) {
  return (await get(id, DATALOG_STORE)) || null;
}

export async function createDatalog(body) {
  const rec = {
    id: uid(),
    vehicle_id: body.vehicle_id || null,
    tune_id: body.tune_id || null,
    filename: body.filename || `datalog-${Date.now()}.csv`,
    csv: body.csv || "",             // full CSV text
    row_count: body.row_count || 0,
    duration_s: body.duration_s || 0,
    engine_id: body.engine_id || null,
    source: body.source || "live",   // "live" | "demo" | "import"
    notes: body.notes || "",
    analyzed: false,
    ai_result: null,
    recorded_at: nowIso(),
  };
  await set(rec.id, rec, DATALOG_STORE);
  return rec;
}

export async function updateDatalog(id, patch) {
  const existing = await getDatalog(id);
  if (!existing) throw new Error("Datalog not found");
  const updated = { ...existing, ...patch, id };
  await set(id, updated, DATALOG_STORE);
  return updated;
}

export async function deleteDatalog(id) {
  await del(id, DATALOG_STORE);
  return { deleted: true };
}
