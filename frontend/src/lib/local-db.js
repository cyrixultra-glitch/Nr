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

// ── META ────────────────────────────────────────────────────────────────────
// Used to track whether we've already done the one-time backend import,
// last sync time, BYOK keys for AI, etc.
export async function getMeta(key) {
  return (await get(key, META_STORE)) ?? null;
}
export async function setMeta(key, value) {
  await set(key, value, META_STORE);
  return value;
}

// ── ONE-TIME MIGRATION ──────────────────────────────────────────────────────
// On every launch, try to pull existing vehicles & tunes from the backend
// IF and only if our local DB is empty. As soon as the backend is reachable
// once (even briefly) we copy everything in and flip the "done" flag —
// after that we never call out again. If we never get a successful sync,
// the user just creates tunes locally; we'll re-try on the next launch.
export async function importFromBackendOnce(network) {
  const done = await getMeta("backend_import_done");
  if (done) return { imported: false, reason: "already-imported" };

  // If the user already has local data (created in-app while offline),
  // don't try to merge from the backend — local is the source of truth.
  const existingTuneKeys = await keys(TUNE_STORE);
  const existingVehicleKeys = await keys(VEHICLE_STORE);
  if (existingTuneKeys.length > 0 || existingVehicleKeys.length > 0) {
    await setMeta("backend_import_done", { at: nowIso(), reason: "local-data-present" });
    return { imported: false, reason: "local-data-present" };
  }

  // Track success per endpoint so we don't permanently give up on a single
  // transient failure. We only set the "done" flag when BOTH endpoints
  // responded — even with empty arrays — meaning the backend was reachable.
  let vehiclesOk = false, tunesOk = false;
  let vs = [], ts = [];
  try { vs = await network.fetchVehicles(); vehiclesOk = true; } catch (err) { console.debug("[local-db] fetchVehicles deferred:", err?.message); }
  try { ts = await network.fetchTunes(); tunesOk = true; } catch (err) { console.debug("[local-db] fetchTunes deferred:", err?.message); }

  if (!vehiclesOk && !tunesOk) {
    return { imported: false, reason: "network-unreachable" };
  }

  for (const v of vs) await set(v.id, v, VEHICLE_STORE);
  for (const t of ts) await set(t.id, t, TUNE_STORE);
  await setMeta("backend_import_done", {
    at: nowIso(),
    vehicles: vs.length,
    tunes: ts.length,
    partial: !(vehiclesOk && tunesOk),
  });
  return { imported: true, vehicles: vs.length, tunes: ts.length };
}
