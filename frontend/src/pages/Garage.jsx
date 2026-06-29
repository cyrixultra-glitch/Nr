import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import Layout, { PageHeader } from "../components/Layout";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { toast } from "sonner";
import { Plus, Trash2, Truck, ShieldAlert, KeyRound, Gauge } from "lucide-react";

export default function Garage() {
  const [vehicles, setVehicles] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [tunes, setTunes] = useState([]);
  const [stockStatus, setStockStatus] = useState({}); // vehicleId -> {has_pull, saved_at}
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();

  const load = useCallback(async () => {
    const [v, c, t] = await Promise.all([api.listVehicles(), api.listVehicleCatalog(), api.listTunes()]);
    setVehicles(v);
    setCatalog(c);
    setTunes(t);
    // Fetch stock-pull status per vehicle (small parallel calls)
    const statuses = await Promise.all(v.map((veh) => api.stockPullStatus(veh.id).catch(() => ({ has_pull: false }))));
    const map = {};
    v.forEach((veh, i) => { map[veh.id] = statuses[i]; });
    setStockStatus(map);
  }, []);
  useEffect(() => { load(); }, [load]);

  const tuneCount = (vid) => tunes.filter((t) => t.vehicle_id === vid).length;

  const del = async (id) => {
    if (!window.confirm("Remove this vehicle from your garage? Linked tunes will be unlinked but kept.")) return;
    await api.deleteVehicle(id);
    toast.success("Vehicle removed");
    load();
  };

  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 02 · GARAGE"
        title="MY TRUCKS"
        subtitle="Register each truck by VIN so every exported tune file is locked to the right ECU strategy code."
        testid="garage-header"
        right={
          <Button
            data-testid="new-vehicle-btn"
            className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs"
            onClick={() => setCreating(true)}
          >
            <Plus className="w-4 h-4" /> ADD VEHICLE
          </Button>
        }
      />

      <div className="p-4 sm:p-6 lg:p-8">
        {/* VIN Lock notice */}
        <div className="border border-cyan-900 bg-cyan-950/30 p-5 mb-8 flex gap-4" data-testid="vin-notice">
          <ShieldAlert className="w-5 h-5 text-cyan-400 flex-shrink-0 mt-0.5" />
          <div>
            <div className="font-mono-data text-[10px] uppercase tracking-widest text-cyan-400">VIN_LOCK_PROTOCOL</div>
            <p className="text-sm text-zinc-300 mt-1 leading-relaxed">
              SCT X4 and HP Tuners MPVI tunes are <strong className="text-white">VIN-locked</strong> — once flashed, the
              programmer is married to that vehicle. Register your truck here so every export file carries your VIN, year, model
              and odometer for your custom tuner to bake into the strategy file.
            </p>
          </div>
        </div>

        {vehicles.length === 0 ? (
          <div className="border border-dashed border-zinc-800 p-16 text-center" data-testid="garage-empty">
            <Truck className="w-10 h-10 text-zinc-600 mx-auto" />
            <div className="font-mono-data text-zinc-500 text-xs uppercase tracking-widest mt-4">NO_VEHICLES_REGISTERED</div>
            <h3 className="font-display text-2xl mt-3">Add your first truck</h3>
            <Button
              data-testid="garage-empty-add"
              onClick={() => setCreating(true)}
              className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs mt-5"
            >
              <Plus className="w-4 h-4" /> ADD VEHICLE
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="vehicles-grid">
            {vehicles.map((v) => (
              <div
                key={v.id}
                data-testid={`vehicle-card-${v.id}`}
                className="border border-zinc-800 bg-zinc-950 p-5 hover:border-cyan-400/60 transition-colors reveal"
              >
                <div className="flex justify-between items-start">
                  <div className="min-w-0">
                    <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">
                      {v.year} · {v.model} · {v.trim || "—"}
                    </div>
                    <h3 className="font-display text-xl font-bold tracking-tight mt-1">{v.name}</h3>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <StockPullBadge status={stockStatus[v.id]} vehicleId={v.id} />
                    <button
                      data-testid={`vehicle-delete-${v.id}`}
                      onClick={() => del(v.id)}
                      className="text-zinc-600 hover:text-red-400"
                      aria-label="Remove vehicle"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="border-t border-zinc-900 mt-4 pt-4 grid grid-cols-2 gap-4 font-mono-data text-xs">
                  <div>
                    <div className="text-[9px] uppercase tracking-widest text-zinc-600 flex items-center gap-1"><KeyRound className="w-3 h-3"/> VIN</div>
                    <div className="text-cyan-400 mt-1 break-all" data-testid={`vehicle-vin-${v.id}`}>{v.vin}</div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase tracking-widest text-zinc-600 flex items-center gap-1"><Gauge className="w-3 h-3"/> ODOMETER</div>
                    <div className="text-white mt-1">{v.odometer_mi?.toLocaleString() || 0} mi</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-[9px] uppercase tracking-widest text-zinc-600">ENGINE</div>
                    <div className="text-white mt-1">{v.engine_id}</div>
                  </div>
                  {v.modifications?.length > 0 && (
                    <div className="col-span-2">
                      <div className="text-[9px] uppercase tracking-widest text-zinc-600">MODS</div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {v.modifications.map((m) => (
                          <span key={m} className="border border-zinc-800 text-zinc-300 px-2 py-0.5 text-[10px]">
                            {m}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-center mt-4 pt-4 border-t border-zinc-900">
                  <div className="font-mono-data text-[11px] text-zinc-500">
                    {tuneCount(v.id)} TUNE{tuneCount(v.id) === 1 ? "" : "S"} LINKED
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      data-testid={`vehicle-dash-${v.id}`}
                      onClick={() => nav(`/dash/${v.id}`)}
                      className="text-xs font-mono-data uppercase tracking-widest text-cyan-400 hover:text-white flex items-center gap-1.5"
                    >
                      LIVE DASH →
                    </button>
                    <span className="text-zinc-700">·</span>
                    <button
                      data-testid={`vehicle-detail-${v.id}`}
                      onClick={() => nav(`/garage/${v.id}`)}
                      className="text-xs font-mono-data uppercase tracking-widest text-cyan-400 hover:text-white"
                    >
                      DETAILS
                    </button>
                    <span className="text-zinc-700">·</span>
                    <button
                      data-testid={`vehicle-tunes-${v.id}`}
                      onClick={() => nav(`/?vehicle=${v.id}`)}
                      className="text-xs font-mono-data uppercase tracking-widest text-zinc-500 hover:text-cyan-400"
                    >
                      TUNES
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <CreateVehicleModal open={creating} onOpenChange={setCreating} catalog={catalog} onCreated={load} />
    </Layout>
  );
}

function CreateVehicleModal({ open, onOpenChange, catalog, onCreated }) {
  const [name, setName] = useState("");
  const [vin, setVin] = useState("");
  const [year, setYear] = useState(2016);
  const [model, setModel] = useState("F150");
  const [engineId, setEngineId] = useState("");
  const [trim, setTrim] = useState("");
  const [odo, setOdo] = useState(0);
  const [mods, setMods] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const modelDef = catalog.find((c) => c.id === model);
  const availableEngines = modelDef?.engines || [];
  const availableYears = modelDef?.years || [];

  useEffect(() => {
    if (open) {
      setName(""); setVin(""); setYear(2016); setModel("F150"); setEngineId("3.5L_ECOBOOST");
      setTrim(""); setOdo(0); setMods("");
    }
  }, [open]);

  useEffect(() => {
    if (modelDef && !modelDef.engines.includes(engineId)) {
      setEngineId(modelDef.engines[0]);
    }
  }, [model]); // eslint-disable-line

  const submit = async () => {
    if (!name.trim() || !vin.trim() || !engineId) {
      toast.error("Name, VIN, and engine are required");
      return;
    }
    setSubmitting(true);
    try {
      await api.createVehicle({
        name: name.trim(),
        vin: vin.trim().toUpperCase(),
        year,
        model,
        trim,
        engine_id: engineId,
        modifications: mods.split(",").map((m) => m.trim()).filter(Boolean),
        odometer_mi: parseInt(odo) || 0,
      });
      toast.success("Vehicle added to garage");
      onCreated();
      onOpenChange(false);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Add failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#0F0F10] border border-zinc-800 rounded-none max-w-lg" data-testid="create-vehicle-modal">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">REGISTER_VEHICLE</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 mt-2 max-h-[70vh] overflow-auto pr-1">
          <Field label="NICKNAME">
            <Input data-testid="vehicle-name" value={name} onChange={(e) => setName(e.target.value)}
              placeholder="My 2016 F150 EcoBoost" className="rounded-none bg-zinc-900 border-zinc-800" />
          </Field>
          <Field label="VIN (17 CHARS, NO I/O/Q)">
            <Input data-testid="vehicle-vin" value={vin} onChange={(e) => setVin(e.target.value.toUpperCase())}
              maxLength={17} placeholder="1FTEW1EG7GFC12345"
              className="rounded-none bg-zinc-900 border-zinc-800 font-mono-data tracking-wider" />
            <div className="font-mono-data text-[10px] text-zinc-600 mt-1">
              {vin.length}/17 chars · This is what locks the tune to your truck
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="MODEL">
              <Select value={model} onValueChange={setModel}>
                <SelectTrigger data-testid="vehicle-model" className="rounded-none bg-zinc-900 border-zinc-800"><SelectValue/></SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                  {catalog.map((c) => <SelectItem key={c.id} value={c.id} className="rounded-none">{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="YEAR">
              <Select value={String(year)} onValueChange={(v) => setYear(parseInt(v))}>
                <SelectTrigger data-testid="vehicle-year" className="rounded-none bg-zinc-900 border-zinc-800"><SelectValue/></SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800 max-h-60">
                  {availableYears.map((y) => <SelectItem key={y} value={String(y)} className="rounded-none">{y}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field label="ENGINE">
            <Select value={engineId} onValueChange={setEngineId}>
              <SelectTrigger data-testid="vehicle-engine" className="rounded-none bg-zinc-900 border-zinc-800"><SelectValue placeholder="Pick engine"/></SelectTrigger>
              <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                {availableEngines.map((e) => <SelectItem key={e} value={e} className="rounded-none">{e}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="TRIM (OPTIONAL)">
              <Input data-testid="vehicle-trim" value={trim} onChange={(e) => setTrim(e.target.value)}
                placeholder="XLT, Lariat, Raptor…" className="rounded-none bg-zinc-900 border-zinc-800" />
            </Field>
            <Field label="ODOMETER (MI)">
              <Input data-testid="vehicle-odo" type="number" value={odo} onChange={(e) => setOdo(e.target.value)}
                className="rounded-none bg-zinc-900 border-zinc-800 font-mono-data" />
            </Field>
          </div>
          <Field label="MODS (COMMA-SEPARATED)">
            <Input data-testid="vehicle-mods" value={mods} onChange={(e) => setMods(e.target.value)}
              placeholder="Cold Air Intake, Cat-back Exhaust, 93oct map"
              className="rounded-none bg-zinc-900 border-zinc-800" />
          </Field>
          <Button data-testid="vehicle-submit" disabled={submitting} onClick={submit}
            className="w-full rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs">
            {submitting ? "REGISTERING…" : "REGISTER VEHICLE"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 mb-1.5">{label}</div>
      {children}
    </div>
  );
}

function StockPullBadge({ status, vehicleId }) {
  const hasPull = status?.has_pull;
  const tone = hasPull
    ? { ring: "border-emerald-700", text: "text-emerald-400", label: "STOCK PULLED", sub: status.saved_at?.slice(0, 10) }
    : { ring: "border-amber-700", text: "text-amber-400", label: "NO STOCK PULL", sub: "needed for tune" };
  return (
    <div
      data-testid={`stock-badge-${vehicleId}`}
      className={`border ${tone.ring} px-2 py-1 leading-tight font-mono-data text-[9px] uppercase tracking-widest ${tone.text} text-right`}
      title={hasPull ? `Stock pull saved ${status.saved_at?.slice(0, 10)} (${status.filename})` : "Upload your stock .cef in the vehicle details — your tuner needs it to build a flashable file"}
    >
      <div>{tone.label}</div>
      <div className="text-zinc-500 text-[8px] mt-0.5">{tone.sub}</div>
    </div>
  );
}
