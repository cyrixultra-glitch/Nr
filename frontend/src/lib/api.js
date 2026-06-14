import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

const http = axios.create({ baseURL: API, headers: { "Content-Type": "application/json" } });

export const api = {
  listEngines: () => http.get("/engines").then((r) => r.data),
  listVehicleCatalog: () => http.get("/vehicle-catalog").then((r) => r.data),
  // Vehicles (Garage)
  listVehicles: () => http.get("/vehicles").then((r) => r.data),
  getVehicle: (id) => http.get(`/vehicles/${id}`).then((r) => r.data),
  createVehicle: (body) => http.post("/vehicles", body).then((r) => r.data),
  updateVehicle: (id, body) => http.put(`/vehicles/${id}`, body).then((r) => r.data),
  deleteVehicle: (id) => http.delete(`/vehicles/${id}`).then((r) => r.data),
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
};
