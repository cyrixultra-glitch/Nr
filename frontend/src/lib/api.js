import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

// Fail loudly if the build didn't embed a backend URL — otherwise axios
// silently resolves to the page's own origin (e.g. https://localhost/ inside
// a Capacitor native shell) and every API call 404s with no useful hint.
if (!BACKEND_URL || BACKEND_URL === "undefined" || BACKEND_URL === "null") {
  const msg = "REACT_APP_BACKEND_URL is missing from the build. " +
    "Set it in your GitHub repo as a Variable (Settings → Secrets and variables → Actions → Variables) " +
    "or in frontend/.env before building.";
  console.error("[F150//TUNE]", msg);
  throw new Error(msg);
}

export const API = `${BACKEND_URL}/api`;

const http = axios.create({ baseURL: API, headers: { "Content-Type": "application/json" } });

// Attach the actual request URL + status to every axios error so the on-device
// error screen tells us WHICH endpoint failed, not just "404".
http.interceptors.response.use(
  (response) => response,
  (error) => {
    const cfg = error?.config || {};
    const status = error?.response?.status;
    const url = (cfg.baseURL || "") + (cfg.url || "");
    const params = cfg.params ? "?" + new URLSearchParams(cfg.params).toString() : "";
    const detail = `[${cfg.method?.toUpperCase() || "GET"} ${status || "ERR"}] ${url}${params}`;
    error.message = `${error.message} — ${detail}`;
    return Promise.reject(error);
  },
);

export const api = {
  listEngines: () => http.get("/engines").then((r) => r.data),
  listVehicleCatalog: () => http.get("/vehicle-catalog").then((r) => r.data),
  // Vehicles (Garage)
  listVehicles: () => http.get("/vehicles").then((r) => r.data),
  getVehicle: (id) => http.get(`/vehicles/${id}`).then((r) => r.data),
  createVehicle: (body) => http.post("/vehicles", body).then((r) => r.data),
  updateVehicle: (id, body, unlinkMismatched = false) =>
    http.put(`/vehicles/${id}`, body, { params: unlinkMismatched ? { unlink_mismatched: true } : {} }).then((r) => r.data),
  deleteVehicle: (id) => http.delete(`/vehicles/${id}`).then((r) => r.data),
  engineChangeImpact: (id, newEngine) =>
    http.get(`/vehicles/${id}/engine-change-impact`, { params: { new_engine_id: newEngine } }).then((r) => r.data),
  // Datalogs
  listDatalogs: (vid) => http.get(`/vehicles/${vid}/datalogs`).then((r) => r.data),
  uploadDatalog: (vid, file) => {
    const fd = new FormData();
    fd.append("file", file);
    return http.post(`/vehicles/${vid}/datalogs`, fd, { headers: { "Content-Type": "multipart/form-data" } }).then((r) => r.data);
  },
  deleteDatalog: (vid, did) => http.delete(`/vehicles/${vid}/datalogs/${did}`).then((r) => r.data),
  analyzeDatalog: (vid, did, tuneId) =>
    http.post(`/vehicles/${vid}/datalogs/${did}/analyze`, null, { params: tuneId ? { tune_id: tuneId } : {} }).then((r) => r.data),
  // Stock files
  listStockFiles: (vid) => http.get(`/vehicles/${vid}/stock-files`).then((r) => r.data),
  createStockFile: (vid, body) => http.post(`/vehicles/${vid}/stock-files`, body).then((r) => r.data),
  uploadStockFile: (vid, file, sourceTool = "SCT X4", notes = "") => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("source_tool", sourceTool);
    fd.append("notes", notes);
    return http.post(`/vehicles/${vid}/stock-files/upload`, fd,
      { headers: { "Content-Type": "multipart/form-data" } }).then((r) => r.data);
  },
  deleteStockFile: (vid, sid) => http.delete(`/vehicles/${vid}/stock-files/${sid}`).then((r) => r.data),
  stockFileDownloadUrl: (vid, sid) => `${API}/vehicles/${vid}/stock-files/${sid}/download`,
  stockPullStatus: (vid) => http.get(`/vehicles/${vid}/stock-pull-status`).then((r) => r.data),
  // DTC
  lookupDTC: (code) => http.get(`/dtc/${code}`).then((r) => r.data),
  // Tunes
  listTunes: (vehicleId) =>
    http.get("/tunes", { params: vehicleId ? { vehicle_id: vehicleId } : {} }).then((r) => r.data),
  getTune: (id) => http.get(`/tunes/${id}`).then((r) => r.data),
  createTune: (body) => http.post("/tunes", body).then((r) => r.data),
  updateTune: (id, body) => http.put(`/tunes/${id}`, body).then((r) => r.data),
  deleteTune: (id) => http.delete(`/tunes/${id}`).then((r) => r.data),
  simulate: (body) => http.post("/simulate", body).then((r) => r.data),
  aiSuggest: (body) => http.post("/ai/suggest", body).then((r) => r.data),
  exportUrl: (id, format) => `${API}/tunes/${id}/export?format=${format}`,
  x4Guide: (id) => http.get(`/tunes/${id}/x4-guide`).then((r) => r.data),
  x4GuideDownloadUrl: (id) => `${API}/tunes/${id}/x4-guide/download`,
};
