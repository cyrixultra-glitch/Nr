/**
 * F150//TUNE API client.
 *
 * On the web we use axios. Inside a Capacitor native shell we route every
 * request through `CapacitorHttp` directly — bypassing the WebView's
 * XHR/fetch stack entirely. We do this explicitly (not via the
 * `CapacitorHttp.enabled` config flag) because the implicit XHR patch has
 * been observed to silently no-op on some Android WebView versions, which
 * is what caused the persistent "Request failed with status code 404" we
 * could not reproduce from a regular browser.
 */
import axios from "axios";
import { Capacitor, CapacitorHttp } from "@capacitor/core";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

if (!BACKEND_URL || BACKEND_URL === "undefined" || BACKEND_URL === "null") {
  const msg = "REACT_APP_BACKEND_URL is missing from the build. " +
    "Set it in your GitHub repo as a Variable (Settings → Secrets and variables → Actions → Variables) " +
    "or in frontend/.env before building.";
  // eslint-disable-next-line no-console
  console.error("[F150//TUNE]", msg);
  throw new Error(msg);
}

export const API = `${BACKEND_URL}/api`;

const isNative = (() => {
  try { return !!Capacitor?.isNativePlatform?.(); } catch { return false; }
})();

// ── Native HTTP (Capacitor) ────────────────────────────────────────────────
// Mirrors the slice of the axios surface we actually use: `get`, `post`,
// `put`, `delete`, with `{ params, headers }` config and a `.data`
// response shape. Throws an Error whose `.message` contains the failing
// method + status + URL, just like our axios interceptor does — so the
// on-device error screen surfaces a useful breadcrumb.
function buildUrl(path, params) {
  let url = `${API}${path}`;
  if (params && typeof params === "object") {
    const qs = new URLSearchParams();
    let any = false;
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null) continue;
      qs.append(k, String(v));
      any = true;
    }
    if (any) url += `?${qs.toString()}`;
  }
  return url;
}

async function nativeRequest(method, path, { params, headers, data } = {}) {
  const url = buildUrl(path, params);
  const baseHeaders = { Accept: "application/json", ...(headers || {}) };
  // For multipart/form-data we have to NOT set Content-Type so the boundary
  // can be added by the native layer. CapacitorHttp does not natively
  // support FormData uploads on Android — fall back to fetch for those.
  if (data instanceof FormData) {
    const resp = await fetch(url, { method, body: data });
    const text = await resp.text();
    let parsed;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    if (!resp.ok) {
      const err = new Error(`Request failed with status code ${resp.status} — [${method} ${resp.status}] ${url}`);
      err.response = { status: resp.status, data: parsed };
      throw err;
    }
    return { data: parsed, status: resp.status };
  }

  if (!(headers && headers["Content-Type"])) {
    baseHeaders["Content-Type"] = "application/json";
  }

  const opts = { url, method, headers: baseHeaders };
  if (data !== undefined && data !== null) opts.data = data;

  // Retry once on transient gateway errors (502/503/504) — Emergent preview
  // pods hibernate after inactivity, so the first request after a cold
  // start can hit a 30s Cloudflare origin-timeout while the pod boots.
  // Re-issuing immediately is almost always successful.
  let resp;
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      resp = await CapacitorHttp.request(opts);
    } catch (e) {
      lastErr = e;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      const err = new Error(`Network failure — [${method}] ${url} — ${e?.message || e}`);
      err.cause = e;
      throw err;
    }
    if ([404, 502, 503, 504].includes(resp.status) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    break;
  }

  if (resp.status >= 200 && resp.status < 300) {
    return { data: resp.data, status: resp.status };
  }
  const err = new Error(`Request failed with status code ${resp.status} — [${method} ${resp.status}] ${url}`);
  err.response = { status: resp.status, data: resp.data };
  if (lastErr) err.cause = lastErr;
  throw err;
}

// ── Web HTTP (axios) ───────────────────────────────────────────────────────
const http = axios.create({ baseURL: API, headers: { "Content-Type": "application/json" } });

http.interceptors.response.use(
  (response) => response,
  async (error) => {
    const cfg = error?.config || {};
    const status = error?.response?.status;
    // One automatic retry for transient gateway errors — Emergent preview
    // pods can cold-start, briefly serving 502/503/504 from Cloudflare AND
    // sometimes a 404 "page not found" from the load balancer when no
    // backend is registered yet during pod startup. Treat 404 the same way.
    if ([404, 502, 503, 504].includes(status) && !cfg.__retried) {
      cfg.__retried = true;
      await new Promise((r) => setTimeout(r, 1500));
      return http.request(cfg);
    }
    const url = (cfg.baseURL || "") + (cfg.url || "");
    const hasParams = cfg.params && Object.keys(cfg.params).length > 0;
    const params = hasParams ? "?" + new URLSearchParams(cfg.params).toString() : "";
    const detail = `[${cfg.method?.toUpperCase() || "GET"} ${status || "ERR"}] ${url}${params}`;
    error.message = `${error.message} — ${detail}`;
    return Promise.reject(error);
  },
);

// Unified low-level helper — chooses native vs web transport per call.
async function req(method, path, { params, headers, data } = {}) {
  if (isNative) {
    return nativeRequest(method, path, { params, headers, data });
  }
  const resp = await http.request({ url: path, method, params, headers, data });
  return { data: resp.data, status: resp.status };
}

const get  = (path, cfg) => req("GET", path, cfg).then((r) => r.data);
const post = (path, data, cfg) => req("POST", path, { ...(cfg || {}), data }).then((r) => r.data);
const put  = (path, data, cfg) => req("PUT", path, { ...(cfg || {}), data }).then((r) => r.data);
const del  = (path, cfg) => req("DELETE", path, cfg).then((r) => r.data);

// ────────────────────────────────────────────────────────────────────────────
// Offline-first API surface.
//
// Almost everything routes to local IndexedDB / bundled JSON. The ONLY calls
// that still go over the network are the AI-powered ones (AI Tune Builder
// and Datalog AI Analysis), because those need to call Claude/GPT and the
// key can't safely live on-device. Everything else works in the garage with
// zero connectivity.
// ────────────────────────────────────────────────────────────────────────────
import ENGINES_DATA from "../data/engines.json";
import VEHICLE_CATALOG from "../data/vehicle-catalog.json";
import * as localDB from "./local-db";
import * as sim from "./simulator";
import * as exp from "./exporters";
import { lookupDTC } from "./dtc";
import { buildX4Guide as buildX4GuideJS, x4GuideToText } from "./x4-mapper";

// SEC-001 (v23): backend persistence was removed. We DO NOT migrate from
// the server anymore — every install starts with an empty local DB and the
// user is in full control. Legacy users who had server-side records on a
// previous build have already had them migrated in prior versions and we
// no longer call any GET /api/vehicles or GET /api/tunes endpoint.

// Helpers used by the export "URL" methods — UIs expect a string they can
// hand to <a download>. We build data: URLs that the WebView can save.
function tuneExportDataUrl(tune, vehicle, format) {
  const { url } = exp.exportTuneDataUrl(tune, vehicle, format);
  return url;
}

async function exportTune(id, format) {
  const tune = await localDB.getTune(id);
  if (!tune) throw new Error("Tune not found locally — try opening the app once online to sync");
  const vehicle = tune.vehicle_id ? await localDB.getVehicle(tune.vehicle_id) : null;
  return tuneExportDataUrl(tune, vehicle, format);
}

async function buildX4Guide(id) {
  const tune = await localDB.getTune(id);
  if (!tune) throw new Error("Tune not found locally");
  return buildX4GuideJS(tune);
}

async function buildX4GuideText(id) {
  const tune = await localDB.getTune(id);
  if (!tune) throw new Error("Tune not found locally");
  const engine = sim.getEngine(tune.engine_id);
  const vehicle = tune.vehicle_id ? await localDB.getVehicle(tune.vehicle_id) : null;
  const guide = buildX4GuideJS(tune);
  return x4GuideToText(tune, engine, vehicle, guide);
}

export const apiMode = "offline-first";

export const api = {
  // ── Static catalog data (bundled in APK) ──────────────────────────────────
  listEngines: async () => ENGINES_DATA,
  listVehicleCatalog: async () => VEHICLE_CATALOG,

  // ── Vehicles (Garage) — local DB ──────────────────────────────────────────
  listVehicles: () => localDB.listVehicles(),
  getVehicle: (id) => localDB.getVehicle(id),
  createVehicle: (body) => localDB.createVehicle(body),
  updateVehicle: (id, body /* , unlinkMismatched */) => localDB.updateVehicle(id, body),
  deleteVehicle: (id) => localDB.deleteVehicle(id),
  engineChangeImpact: async (id, newEngine) => {
    // Local heuristic — count tunes that would be invalidated by an engine swap.
    const tunes = await localDB.listTunes(id);
    const mismatched = tunes.filter((t) => t.engine_id !== newEngine).length;
    return { mismatched_tune_count: mismatched, new_engine: newEngine };
  },

  // ── Datalogs — stateless AI analysis ──────────────────────────────────────
  // SEC-001 (v23): the legacy "upload then analyze" two-step flow stored
  // user datalogs (+VIN) in MongoDB, contradicting the privacy policy.
  // We now use a single stateless `/api/datalogs/analyze` endpoint — the
  // CSV is parsed, handed to the LLM, and the result is returned without
  // ever being written to disk. Datalog *history* (if the user wants it)
  // can be stored locally via IndexedDB — not implemented yet because the
  // analyze flow is one-shot and rarely re-consulted.
  analyzeDatalog: async (vehicleId, file, tuneId) => {
    const vehicle = await localDB.getVehicle(vehicleId);
    if (!vehicle) throw new Error("Vehicle not found");
    let tune = null;
    if (tuneId) {
      tune = await localDB.getTune(tuneId);
    } else {
      const tunes = await localDB.listTunes(vehicleId);
      tune = tunes[0] || null;
    }
    if (!tune) throw new Error("No tune found for this vehicle to refine");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("source_hint", "");
    fd.append("tune_blob", JSON.stringify({
      engine_id: tune.engine_id,
      name: tune.name,
      goal: tune.goal,
      fuel_octane: tune.fuel_octane,
      params: tune.params || {},
    }));
    const result = await req("POST", `/datalogs/analyze`, { data: fd }).then((r) => r.data);
    return { ...result, tune_id: tune.id };
  },

  // ── Stock files — local IndexedDB (SEC-001) ───────────────────────────────
  // Firmware binaries + VINs never leave the device.
  listStockFiles: (vid) => localDB.listStockFiles(vid),
  createStockFile: (vid, body) => localDB.createStockFileMetadata(vid, body),
  uploadStockFile: (vid, file, sourceTool = "SCT X4", notes = "") =>
    localDB.uploadStockFile(vid, file, sourceTool, notes),
  deleteStockFile: (_vid, sid) => localDB.deleteStockFile(sid),
  stockFileDownloadUrl: (_vid, sid) => localDB.getStockFileBlobUrl(sid),
  stockPullStatus: (vid) => localDB.stockPullStatus(vid),

  // ── DTC lookup — local ────────────────────────────────────────────────────
  lookupDTC: async (code) => lookupDTC(code),

  // ── Tunes — local DB ──────────────────────────────────────────────────────
  listTunes: (vehicleId) => localDB.listTunes(vehicleId),
  getTune: (id) => localDB.getTune(id),
  createTune: (body) => localDB.createTune(body),
  updateTune: (id, body) => localDB.updateTune(id, body),
  deleteTune: (id) => localDB.deleteTune(id),

  // ── Simulator — pure JS math ──────────────────────────────────────────────
  simulate: async (body) => sim.simulate(body),

  // ── AI suggestions — NETWORK REQUIRED ─────────────────────────────────────
  aiSuggest: (body) => req("POST", "/ai/suggest", { data: body }).then((r) => r.data),

  // ── Export — pure JS, returns a data: URL the UI can hand to <a download> ─
  exportUrl: (id, format) => exportTune(id, format),

  // ── X4 guide — local generator ────────────────────────────────────────────
  x4Guide: (id) => buildX4Guide(id),
  x4GuideDownloadUrl: async (id) => {
    const body = await buildX4GuideText(id);
    return `data:text/plain;charset=utf-8,${encodeURIComponent(body)}`;
  },
};
