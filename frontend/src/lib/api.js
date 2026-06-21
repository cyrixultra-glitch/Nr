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
    if ([502, 503, 504].includes(resp.status) && attempt === 0) {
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
    // pods can cold-start, briefly serving 502/503/504 from Cloudflare.
    if ([502, 503, 504].includes(status) && !cfg.__retried) {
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

export const apiTransport = isNative ? "capacitor-http" : "axios-xhr";

export const api = {
  listEngines: () => get("/engines"),
  listVehicleCatalog: () => get("/vehicle-catalog"),
  // Vehicles (Garage)
  listVehicles: () => get("/vehicles"),
  getVehicle: (id) => get(`/vehicles/${id}`),
  createVehicle: (body) => post("/vehicles", body),
  updateVehicle: (id, body, unlinkMismatched = false) =>
    put(`/vehicles/${id}`, body, { params: unlinkMismatched ? { unlink_mismatched: true } : undefined }),
  deleteVehicle: (id) => del(`/vehicles/${id}`),
  engineChangeImpact: (id, newEngine) =>
    get(`/vehicles/${id}/engine-change-impact`, { params: { new_engine_id: newEngine } }),
  // Datalogs
  listDatalogs: (vid) => get(`/vehicles/${vid}/datalogs`),
  uploadDatalog: (vid, file) => {
    const fd = new FormData();
    fd.append("file", file);
    return post(`/vehicles/${vid}/datalogs`, fd);
  },
  deleteDatalog: (vid, did) => del(`/vehicles/${vid}/datalogs/${did}`),
  analyzeDatalog: (vid, did, tuneId) =>
    post(`/vehicles/${vid}/datalogs/${did}/analyze`, null, { params: tuneId ? { tune_id: tuneId } : undefined }),
  // Stock files
  listStockFiles: (vid) => get(`/vehicles/${vid}/stock-files`),
  createStockFile: (vid, body) => post(`/vehicles/${vid}/stock-files`, body),
  uploadStockFile: (vid, file, sourceTool = "SCT X4", notes = "") => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("source_tool", sourceTool);
    fd.append("notes", notes);
    return post(`/vehicles/${vid}/stock-files/upload`, fd);
  },
  deleteStockFile: (vid, sid) => del(`/vehicles/${vid}/stock-files/${sid}`),
  stockFileDownloadUrl: (vid, sid) => `${API}/vehicles/${vid}/stock-files/${sid}/download`,
  stockPullStatus: (vid) => get(`/vehicles/${vid}/stock-pull-status`),
  // DTC
  lookupDTC: (code) => get(`/dtc/${code}`),
  // Tunes
  listTunes: (vehicleId) => get("/tunes", { params: vehicleId ? { vehicle_id: vehicleId } : undefined }),
  getTune: (id) => get(`/tunes/${id}`),
  createTune: (body) => post("/tunes", body),
  updateTune: (id, body) => put(`/tunes/${id}`, body),
  deleteTune: (id) => del(`/tunes/${id}`),
  simulate: (body) => post("/simulate", body),
  aiSuggest: (body) => post("/ai/suggest", body),
  exportUrl: (id, format) => `${API}/tunes/${id}/export?format=${format}`,
  x4Guide: (id) => get(`/tunes/${id}/x4-guide`),
  x4GuideDownloadUrl: (id) => `${API}/tunes/${id}/x4-guide/download`,
};
