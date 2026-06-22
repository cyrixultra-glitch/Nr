import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { api } from "../lib/api";
import Layout, { PageHeader } from "../components/Layout";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../components/ui/dialog";
import { toast } from "sonner";
import {
  Upload, FileText, Sparkles, Trash2, Save, ArrowLeft, Gauge as GaugeIcon, Archive,
  AlertTriangle, Settings2, Smartphone, RefreshCcw, Plus, CheckCircle2, Download,
} from "lucide-react";

export default function VehicleDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [vehicle, setVehicle] = useState(null);
  const [tunes, setTunes] = useState([]);
  const [datalogs, setDatalogs] = useState([]);
  const [stockFiles, setStockFiles] = useState([]);
  const [engines, setEngines] = useState([]);
  const [catalog, setCatalog] = useState([]);

  const [editingEngine, setEditingEngine] = useState(false);
  const [newEngine, setNewEngine] = useState("");
  const [engineImpact, setEngineImpact] = useState(null);

  const [addingStock, setAddingStock] = useState(false);
  const [analysing, setAnalysing] = useState(null); // datalog id
  const [analysisResult, setAnalysisResult] = useState(null);

  const fileInputRef = useRef(null);
  const stockUploadRef = useRef(null);

  const load = useCallback(async () => {
    // Local-first calls (must succeed): vehicle, tunes, engines, catalog.
    // Network-required calls (datalogs, stock files) are wrapped in
    // .catch(()=>[]) so a backend outage doesn't kill the whole detail
    // page — those sections just show empty + a "cloud unreachable" hint.
    const [v, t, e, c] = await Promise.all([
      api.getVehicle(id),
      api.listTunes(id),
      api.listEngines(),
      api.listVehicleCatalog(),
    ]);
    setVehicle(v); setTunes(t); setEngines(e); setCatalog(c);
    // These two can 404 when offline / preview unreachable — don't block.
    api.listDatalogs(id).then(setDatalogs).catch((err) => {
      console.debug("[vehicle-detail] datalogs unreachable:", err?.message);
      setDatalogs([]);
    });
    api.listStockFiles(id).then(setStockFiles).catch((err) => {
      console.debug("[vehicle-detail] stock files unreachable:", err?.message);
      setStockFiles([]);
    });
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const previewEngineChange = useCallback(async () => {
    if (!vehicle) return;
    if (!newEngine || newEngine === vehicle.engine_id) {
      setEngineImpact({ affected: [], current_engine: vehicle.engine_id, new_engine: newEngine });
      return;
    }
    try {
      const data = await api.engineChangeImpact(id, newEngine);
      setEngineImpact(data);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Preview failed");
    }
  }, [vehicle, newEngine, id]);

  useEffect(() => {
    if (editingEngine && newEngine) previewEngineChange();
  }, [newEngine, editingEngine, previewEngineChange]);

  if (!vehicle) {
    return <Layout><div className="p-8 font-mono-data text-zinc-500">LOADING_VEHICLE...</div></Layout>;
  }

  const catalogEntry = catalog.find((c) => c.id === vehicle.model);

  const applyEngineChange = async (unlink) => {
    try {
      await api.updateVehicle(id, { engine_id: newEngine }, unlink);
      toast.success(`Engine updated to ${newEngine}${unlink ? " — mismatched tunes unlinked" : ""}`);
      setEditingEngine(false);
      setEngineImpact(null);
      setNewEngine("");
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail?.message || e?.response?.data?.detail || "Update failed");
    }
  };

  // ── Datalog upload ────────────────────────────────────────
  const uploadDatalog = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast.error("File too large (5MB max)"); return; }
    try {
      await api.uploadDatalog(id, file);
      toast.success(`Datalog imported: ${file.name}`);
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Upload failed");
    }
  };

  const deleteDatalog = async (did) => {
    if (!window.confirm("Delete this datalog?")) return;
    await api.deleteDatalog(id, did);
    load();
  };

  const analyzeDatalog = async (did) => {
    setAnalysing(did);
    try {
      const result = await api.analyzeDatalog(id, did);
      setAnalysisResult(result);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Analysis failed");
    } finally {
      setAnalysing(null);
    }
  };

  const applyAnalysis = async () => {
    if (!analysisResult) return;
    try {
      await api.updateTune(analysisResult.tune_id, { params: analysisResult.suggested_params });
      toast.success("Tune updated with AI suggestions");
      setAnalysisResult(null);
    } catch (e) {
      toast.error("Update failed");
    }
  };

  return (
    <Layout>
      <PageHeader
        eyebrow={`// VEHICLE · VIN …${vehicle.vin.slice(-6)}`}
        title={vehicle.name}
        subtitle={`${vehicle.year} ${vehicle.model}${vehicle.trim ? " · " + vehicle.trim : ""} · ${vehicle.engine_id} · ${vehicle.odometer_mi?.toLocaleString() || 0} mi`}
        testid="vehicle-detail-header"
        right={
          <div className="flex gap-2">
            <Link to={`/dash/${id}`} data-testid="open-dash"
              className="border border-cyan-700 bg-cyan-950/20 text-cyan-400 hover:border-cyan-400 px-4 py-2 inline-flex items-center gap-2 text-xs uppercase tracking-widest font-mono-data">
              <Smartphone className="w-4 h-4" /> LIVE DASH
            </Link>
            <button onClick={() => nav("/garage")} data-testid="back-garage"
              className="border border-zinc-700 hover:border-zinc-500 px-4 py-2 inline-flex items-center gap-2 text-xs uppercase tracking-widest font-mono-data">
              <ArrowLeft className="w-3 h-3" /> GARAGE
            </button>
          </div>
        }
      />

      <div className="p-8 space-y-8 max-w-6xl">
        {/* Vehicle config / engine */}
        <Section title="VEHICLE_CONFIG" icon={Settings2}>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
            <Field k="VIN" v={vehicle.vin} mono />
            <Field k="ENGINE" v={vehicle.engine_id} mono />
            <Field k="ODOMETER" v={`${vehicle.odometer_mi?.toLocaleString() || 0} mi`} />
            <Field k="LINKED TUNES" v={tunes.length} />
          </div>
          {!editingEngine ? (
            <Button data-testid="change-engine-btn" onClick={() => { setEditingEngine(true); setNewEngine(vehicle.engine_id); }}
              variant="outline" className="rounded-none border-zinc-700 text-xs uppercase tracking-widest">
              <RefreshCcw className="w-4 h-4" /> CHANGE ENGINE
            </Button>
          ) : (
            <div className="border border-zinc-800 bg-zinc-950 p-5 space-y-3" data-testid="engine-change-panel">
              <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">SWAP ENGINE</div>
              <Select value={newEngine} onValueChange={setNewEngine}>
                <SelectTrigger data-testid="engine-change-select" className="rounded-none bg-zinc-900 border-zinc-800 max-w-md"><SelectValue/></SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                  {(catalogEntry?.engines || []).map((eid) => (
                    <SelectItem key={eid} value={eid} className="rounded-none">{eid}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {engineImpact && engineImpact.new_engine !== vehicle.engine_id && (
                <div className={`border p-3 ${engineImpact.affected.length ? "border-amber-900 bg-amber-950/20" : "border-emerald-900 bg-emerald-950/20"}`}
                  data-testid="engine-impact-preview">
                  {engineImpact.affected.length === 0 ? (
                    <div className="text-emerald-400 font-mono-data text-xs flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4" /> No linked tunes will be affected. Safe to change.
                    </div>
                  ) : (
                    <>
                      <div className="text-amber-400 font-mono-data text-xs uppercase tracking-widest flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4" /> {engineImpact.affected.length} TUNE(S) WILL BE UNLINKED
                      </div>
                      <ul className="mt-2 space-y-1">
                        {engineImpact.affected.map((t) => (
                          <li key={t.id} className="text-xs text-zinc-300 font-mono-data">
                            • {t.name} <span className="text-zinc-500">({t.engine_id})</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              <div className="flex gap-2">
                <Button data-testid="engine-change-confirm"
                  onClick={() => applyEngineChange(engineImpact?.affected?.length > 0)}
                  disabled={!newEngine || newEngine === vehicle.engine_id}
                  className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black text-xs uppercase tracking-widest font-bold">
                  CONFIRM
                </Button>
                <Button data-testid="engine-change-cancel" onClick={() => { setEditingEngine(false); setEngineImpact(null); }}
                  variant="outline" className="rounded-none border-zinc-700 text-xs uppercase tracking-widest">
                  CANCEL
                </Button>
              </div>
            </div>
          )}
        </Section>

        {/* Datalogs */}
        <Section title="DATALOGS · AI_REFINEMENT" icon={GaugeIcon}>
          <div className="flex justify-between items-start mb-4">
            <p className="text-zinc-400 text-sm max-w-xl">
              Upload a CSV from <strong className="text-white">FORScan</strong>, <strong className="text-white">SCT Livelink</strong>, or <strong className="text-white">Torque Pro</strong>.
              The AI will read knock retard, AFR, IAT, boost, and trim data — then refine your tune.
            </p>
            <Button data-testid="upload-datalog-btn" onClick={() => fileInputRef.current?.click()}
              className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs">
              <Upload className="w-4 h-4" /> UPLOAD CSV
            </Button>
            <input ref={fileInputRef} type="file" accept=".csv,text/csv" hidden
              onChange={(e) => { uploadDatalog(e.target.files?.[0]); e.target.value = ""; }} data-testid="datalog-input" />
          </div>

          {datalogs.length === 0 ? (
            <Empty text="NO_DATALOGS — upload a CSV to begin" />
          ) : (
            <div className="space-y-3" data-testid="datalogs-list">
              {datalogs.map((d) => (
                <div key={d.id} data-testid={`datalog-${d.id}`} className="border border-zinc-800 bg-zinc-950 p-4">
                  <div className="flex justify-between items-start gap-4">
                    <div className="min-w-0">
                      <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">
                        {d.source} · {d.rows} rows · {Object.keys(d.columns_detected).length} signals
                      </div>
                      <h4 className="font-bold mt-1 truncate">{d.filename}</h4>
                      {d.events.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {d.events.map((ev) => (
                            <li key={ev} className="text-xs text-amber-400 font-mono-data flex gap-2 items-start">
                              <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" /> {ev}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="flex gap-1.5 flex-shrink-0">
                      <Button data-testid={`analyze-${d.id}`} onClick={() => analyzeDatalog(d.id)} disabled={analysing === d.id}
                        size="sm" className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black text-xs uppercase tracking-widest font-bold">
                        <Sparkles className="w-3 h-3" /> {analysing === d.id ? "ANALYSING…" : "ANALYZE"}
                      </Button>
                      <button data-testid={`delete-datalog-${d.id}`} onClick={() => deleteDatalog(d.id)}
                        className="border border-zinc-800 hover:border-red-500 hover:text-red-400 px-2.5"
                        aria-label="Delete"><Trash2 className="w-3 h-3" /></button>
                    </div>
                  </div>

                  {/* Summary numbers */}
                  <DatalogSummary summary={d.summary} />
                </div>
              ))}
            </div>
          )}
        </Section>

        {/* Stock files */}
        <Section title="STOCK_FILE_BACKUPS" icon={Archive}>
          <div className="flex justify-between items-start mb-4 gap-4 flex-wrap">
            <p className="text-zinc-400 text-sm max-w-xl">
              Upload your actual stock pull (.cef / .bin / .strategy) — this is what a custom tuner needs to build you a real
              flashable tune. Files are stored encrypted in the cloud (max 20 MB).
            </p>
            <div className="flex gap-2 flex-shrink-0">
              <Button data-testid="upload-stock-btn" onClick={() => stockUploadRef.current?.click()}
                className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs">
                <Upload className="w-4 h-4" /> UPLOAD STOCK
              </Button>
              <Button data-testid="add-stock-btn" onClick={() => setAddingStock(true)}
                variant="outline"
                className="rounded-none border-zinc-700 text-xs uppercase tracking-widest">
                <Plus className="w-4 h-4" /> JUST RECORD
              </Button>
              <input
                ref={stockUploadRef}
                type="file"
                accept=".cef,.bin,.strategy,.hpt,application/octet-stream"
                hidden
                data-testid="stock-file-input"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  if (f.size > 20 * 1024 * 1024) { toast.error("File too large (>20MB)"); return; }
                  try {
                    await api.uploadStockFile(id, f);
                    toast.success(`Uploaded ${f.name} (${(f.size/1024).toFixed(0)} KB)`);
                    load();
                  } catch (err) {
                    toast.error(err?.response?.data?.detail || "Upload failed");
                  }
                }}
              />
            </div>
          </div>
          {stockFiles.length === 0 ? (
            <Empty text="NO_STOCK_PULL_RECORDED · YOUR TUNER NEEDS THIS" />
          ) : (
            <div className="space-y-2" data-testid="stock-files-list">
              {stockFiles.map((s) => (
                <div key={s.id} data-testid={`stock-${s.id}`}
                  className="border border-zinc-800 bg-zinc-950 p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <FileText className={`w-4 h-4 flex-shrink-0 ${s.has_binary ? "text-emerald-400" : "text-cyan-400"}`} />
                      <span className="font-mono-data text-sm truncate">{s.filename}</span>
                      <span className="text-[10px] uppercase tracking-widest text-zinc-500 border border-zinc-800 px-2 py-0.5">{s.source_tool}</span>
                      <span className="text-[10px] uppercase tracking-widest border px-2 py-0.5 font-mono-data
                        ${s.has_binary ? 'text-emerald-400 border-emerald-900' : 'text-zinc-500 border-zinc-800'}"
                        style={{ color: s.has_binary ? "#10B981" : "#71717A",
                                 borderColor: s.has_binary ? "#064E3B" : "#27272A" }}>
                        {s.has_binary ? "BINARY_STORED" : "METADATA_ONLY"}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500 mt-1 truncate">
                      saved {s.saved_at?.slice(0, 10)}
                      {s.file_size_kb ? ` · ${s.file_size_kb} KB` : ""}
                      {s.sha256_prefix ? ` · sha ${s.sha256_prefix}` : ""}
                      {!s.has_binary && s.storage_location ? ` · ${s.storage_location}` : ""}
                    </div>
                    {s.notes && <div className="text-xs text-zinc-400 mt-1">{s.notes}</div>}
                  </div>
                  <div className="flex gap-1.5 flex-shrink-0">
                    {s.has_binary && (
                      <a
                        href={api.stockFileDownloadUrl(id, s.id)}
                        download={s.filename}
                        data-testid={`download-stock-${s.id}`}
                        className="border border-zinc-800 hover:border-cyan-400 px-3 py-2 text-xs font-mono-data uppercase tracking-wider flex items-center gap-1.5"
                      >
                        <Download className="w-3 h-3" /> DOWNLOAD
                      </a>
                    )}
                    <button data-testid={`delete-stock-${s.id}`} onClick={async () => {
                      if (!window.confirm("Delete this stock file? The binary will be erased.")) return;
                      await api.deleteStockFile(id, s.id); load();
                    }} className="border border-zinc-800 hover:border-red-500 hover:text-red-400 px-2.5 py-2 flex-shrink-0">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      <AddStockFileModal open={addingStock} onOpenChange={setAddingStock} vehicleId={id} onSaved={load} />
      <AnalysisModal result={analysisResult} onClose={() => setAnalysisResult(null)} onApply={applyAnalysis} />
    </Layout>
  );
}

function Section({ title, icon: Icon, children }) {
  return (
    <section className="border border-zinc-900">
      <header className="border-b border-zinc-900 px-5 py-3 flex items-center gap-2 bg-zinc-950/50">
        <Icon className="w-4 h-4 text-cyan-400" />
        <h2 className="font-mono-data text-xs uppercase tracking-[0.25em] text-cyan-400">{title}</h2>
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

// Memoized so the inner Object.entries/filter/slice only runs when this datalog's
// summary changes — not on every parent rerender.
const DatalogSummary = memo(function DatalogSummary({ summary }) {
  const entries = useMemo(
    () => Object.entries(summary || {}).filter(([_, s]) => s).slice(0, 8),
    [summary]
  );
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
      {entries.map(([sig, s]) => (
        <div key={sig} className="border border-zinc-900 p-2">
          <div className="text-[9px] text-zinc-600 uppercase tracking-wider font-mono-data">{sig}</div>
          <div className="font-mono-data text-xs text-zinc-300">
            avg <span className="text-white">{s.avg}</span> · max <span className="text-cyan-400">{s.max}</span>
          </div>
        </div>
      ))}
    </div>
  );
});

function Field({ k, v, mono }) {
  return (
    <div>
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">{k}</div>
      <div className={`${mono ? "font-mono-data" : ""} text-white mt-1 break-all`}>{v}</div>
    </div>
  );
}

function Empty({ text }) {
  return (
    <div className="border border-dashed border-zinc-800 p-8 text-center font-mono-data text-zinc-600 text-xs uppercase tracking-widest">
      {text}
    </div>
  );
}

function AddStockFileModal({ open, onOpenChange, vehicleId, onSaved }) {
  const [filename, setFilename] = useState("");
  const [tool, setTool] = useState("SCT X4");
  const [kind, setKind] = useState("cef");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [size, setSize] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (open) { setFilename(""); setLocation(""); setNotes(""); setSize(0); setKind("cef"); setTool("SCT X4"); } }, [open]);

  const submit = async () => {
    if (!filename.trim()) { toast.error("Filename required"); return; }
    setSaving(true);
    try {
      await api.createStockFile(vehicleId, {
        filename: filename.trim(), source_tool: tool, file_kind: kind,
        storage_location: location, notes, file_size_kb: parseInt(size) || 0,
        saved_at: new Date().toISOString(),
      });
      toast.success("Stock backup recorded");
      onOpenChange(false); onSaved();
    } catch { toast.error("Save failed"); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#0F0F10] border border-zinc-800 rounded-none max-w-md" data-testid="add-stock-modal">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">ADD_STOCK_BACKUP</DialogTitle>
          <DialogDescription className="text-zinc-500 font-mono-data text-xs uppercase tracking-widest">
            Metadata only — file content stays on your storage
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 mt-2">
          <Lbl k="FILENAME">
            <Input data-testid="stock-filename" value={filename} onChange={(e) => setFilename(e.target.value)}
              placeholder="2016_F150_STOCK.cef" className="rounded-none bg-zinc-900 border-zinc-800 font-mono-data" />
          </Lbl>
          <div className="grid grid-cols-2 gap-3">
            <Lbl k="SAVED VIA">
              <Select value={tool} onValueChange={setTool}>
                <SelectTrigger data-testid="stock-tool" className="rounded-none bg-zinc-900 border-zinc-800"><SelectValue/></SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                  {["SCT X4","SCT Advantage III","HP Tuners MPVI2","HP Tuners MPVI3","FORScan","Other"].map((o) =>
                    <SelectItem key={o} value={o} className="rounded-none">{o}</SelectItem>)}
                </SelectContent>
              </Select>
            </Lbl>
            <Lbl k="FILE TYPE">
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger data-testid="stock-kind" className="rounded-none bg-zinc-900 border-zinc-800"><SelectValue/></SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                  {["cef","bin","strategy","hpt","other"].map((o) =>
                    <SelectItem key={o} value={o} className="rounded-none">{o.toUpperCase()}</SelectItem>)}
                </SelectContent>
              </Select>
            </Lbl>
          </div>
          <Lbl k="STORAGE LOCATION">
            <Input data-testid="stock-location" value={location} onChange={(e) => setLocation(e.target.value)}
              placeholder="OneDrive / Truck Backups / 2016_F150_STOCK.cef" className="rounded-none bg-zinc-900 border-zinc-800" />
          </Lbl>
          <Lbl k="FILE SIZE (KB, OPTIONAL)">
            <Input data-testid="stock-size" type="number" value={size} onChange={(e) => setSize(e.target.value)}
              className="rounded-none bg-zinc-900 border-zinc-800 font-mono-data" />
          </Lbl>
          <Lbl k="NOTES">
            <textarea data-testid="stock-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
              placeholder="Stock pull before flashing 93oct map"
              className="w-full bg-zinc-900 border border-zinc-800 p-3 text-sm rounded-none font-mono-data focus:border-cyan-400 focus:outline-none" />
          </Lbl>
          <Button data-testid="stock-submit" disabled={saving} onClick={submit}
            className="w-full rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs">
            <Save className="w-4 h-4" /> {saving ? "SAVING…" : "SAVE RECORD"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Lbl({ k, children }) {
  return (
    <div>
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 mb-1.5">{k}</div>
      {children}
    </div>
  );
}

function AnalysisModal({ result, onClose, onApply }) {
  if (!result) return null;
  const diff = (key) => {
    const c = result.current_params[key];
    const n = result.suggested_params[key];
    if (c == null || n == null) return null;
    const d = +(n - c).toFixed(2);
    return d;
  };
  return (
    <Dialog open={!!result} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-[#0F0F10] border border-zinc-800 rounded-none max-w-2xl max-h-[85vh] overflow-auto" data-testid="analysis-modal">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">AI_REFINEMENT</DialogTitle>
          <DialogDescription className="text-zinc-500 font-mono-data text-xs uppercase tracking-widest">
            Claude Sonnet 4.5 · based on real datalog telemetry
          </DialogDescription>
        </DialogHeader>
        <div className="mt-2 space-y-4">
          <div className="border border-zinc-800 bg-zinc-950 p-4">
            <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">RATIONALE</div>
            <p className="text-zinc-300 mt-2 leading-relaxed">{result.rationale}</p>
            {result.events_addressed?.length > 0 && (
              <ul className="mt-3 space-y-1">
                {result.events_addressed.map((e) => (
                  <li key={e} className="text-xs text-emerald-400 font-mono-data flex gap-2 items-start">
                    <CheckCircle2 className="w-3 h-3 flex-shrink-0 mt-0.5" /> {e}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 mb-2">PARAMETER_DIFF</div>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(result.suggested_params).map(([k, n]) => {
                const d = diff(k);
                if (d === null || d === 0) return null;
                return (
                  <div key={k} className="border border-zinc-900 p-2.5 flex justify-between items-center font-mono-data text-xs">
                    <span className="text-zinc-400 truncate">{k}</span>
                    <span className={`font-bold ${d > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {result.current_params[k]} → {n} <span className="opacity-60">({d > 0 ? "+" : ""}{d})</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <Button data-testid="analysis-cancel" onClick={onClose} variant="outline"
              className="rounded-none border-zinc-700 text-xs uppercase tracking-widest">DISMISS</Button>
            <Button data-testid="analysis-apply" onClick={onApply}
              className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black text-xs uppercase tracking-widest font-bold">
              <Save className="w-4 h-4" /> APPLY TO TUNE
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
