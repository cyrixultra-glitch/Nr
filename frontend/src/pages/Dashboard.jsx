import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import Layout, { PageHeader } from "../components/Layout";
import { Plus, Trash2, Pencil, Download, Sparkles } from "lucide-react";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { toast } from "sonner";
import ExportModal from "../components/ExportModal";

const GOALS = ["Daily", "Tow", "Performance", "Economy", "Off-Road"];
const OCTANES = [87, 89, 91, 93];

export default function Dashboard() {
  const [tunes, setTunes] = useState([]);
  const [engines, setEngines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [exportTune, setExportTune] = useState(null);
  const nav = useNavigate();

  const load = async () => {
    setLoading(true);
    try {
      const [t, e] = await Promise.all([api.listTunes(), api.listEngines()]);
      setTunes(t);
      setEngines(e);
    } catch (err) {
      toast.error("Failed to load tunes");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const del = async (id) => {
    if (!window.confirm("Delete this tune?")) return;
    await api.deleteTune(id);
    toast.success("Tune deleted");
    load();
  };

  const engineLabel = (id) => engines.find((e) => e.id === id)?.label || id;

  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 01"
        title="TUNE DASHBOARD"
        subtitle="Manage and version every tune profile you've built for your 2016 F150."
        testid="dashboard-header"
        right={
          <div className="flex gap-2">
            <Button
              data-testid="ai-builder-btn"
              variant="outline"
              className="rounded-none border-zinc-700 bg-transparent text-white uppercase tracking-widest text-xs hover:border-cyan-400"
              onClick={() => nav("/ai")}
            >
              <Sparkles className="w-4 h-4" />
              AI BUILDER
            </Button>
            <Button
              data-testid="new-tune-btn"
              className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs"
              onClick={() => setCreating(true)}
            >
              <Plus className="w-4 h-4" />
              NEW TUNE
            </Button>
          </div>
        }
      />

      <div className="p-8">
        {/* Stats strip */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-px bg-zinc-800 border border-zinc-800 mb-8" data-testid="stats-strip">
          <StatBlock label="TOTAL TUNES" value={tunes.length} />
          <StatBlock label="ENGINES SUPPORTED" value={engines.length} />
          <StatBlock label="ACTIVE PROFILE" value={tunes[0]?.name || "—"} small />
          <StatBlock label="LAST MODIFIED" value={tunes[0]?.updated_at?.slice(0, 10) || "—"} small />
        </div>

        {loading ? (
          <div className="font-mono-data text-zinc-500 text-sm">LOADING_TELEMETRY...</div>
        ) : tunes.length === 0 ? (
          <EmptyState onCreate={() => setCreating(true)} />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4" data-testid="tunes-grid">
            {tunes.map((t) => (
              <div
                key={t.id}
                data-testid={`tune-card-${t.id}`}
                className="border border-zinc-800 bg-zinc-950 p-5 hover:border-cyan-400/60 transition-colors group reveal"
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">
                      {t.goal} · {t.fuel_octane} OCT
                    </div>
                    <h3 className="font-display text-xl font-bold tracking-tight mt-1 truncate">
                      {t.name}
                    </h3>
                    <div className="text-xs text-zinc-500 mt-1 truncate">{engineLabel(t.engine_id)}</div>
                  </div>
                  <div className="font-mono-data text-cyan-400 text-xs">v{(t.revisions?.length || 0) + 1}</div>
                </div>

                <div className="grid grid-cols-3 gap-2 mt-5 font-mono-data text-xs">
                  <Metric label="SPARK" v={t.params.spark_advance_deg} unit="°" />
                  <Metric label="BOOST" v={t.params.boost_target_psi} unit="psi" />
                  <Metric label="REV LIM" v={t.params.rev_limiter_rpm} unit="" />
                </div>

                <div className="flex gap-2 mt-5 pt-4 border-t border-zinc-900">
                  <Link
                    to={`/editor/${t.id}`}
                    data-testid={`edit-${t.id}`}
                    className="flex-1 flex items-center justify-center gap-1.5 border border-zinc-800 hover:border-cyan-400 px-3 py-2 text-xs font-mono-data uppercase tracking-wider"
                  >
                    <Pencil className="w-3 h-3" /> EDIT
                  </Link>
                  <button
                    data-testid={`export-${t.id}`}
                    onClick={() => setExportTune(t)}
                    className="flex-1 flex items-center justify-center gap-1.5 border border-zinc-800 hover:border-cyan-400 px-3 py-2 text-xs font-mono-data uppercase tracking-wider"
                  >
                    <Download className="w-3 h-3" /> FLASH
                  </button>
                  <button
                    data-testid={`delete-${t.id}`}
                    onClick={() => del(t.id)}
                    className="border border-zinc-800 hover:border-red-500 hover:text-red-400 px-3 py-2"
                    aria-label="Delete tune"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <CreateTuneModal
        open={creating}
        onOpenChange={setCreating}
        engines={engines}
        onCreated={(id) => {
          setCreating(false);
          load();
          nav(`/editor/${id}`);
        }}
      />
      <ExportModal open={!!exportTune} onOpenChange={(o) => !o && setExportTune(null)} tune={exportTune} />
    </Layout>
  );
}

function StatBlock({ label, value, small }) {
  return (
    <div className="bg-[#0A0A0A] p-5">
      <div className="font-mono-data text-[10px] uppercase tracking-[0.2em] text-zinc-500">{label}</div>
      <div className={`font-mono-data text-cyan-400 mt-2 ${small ? "text-base truncate" : "text-3xl font-bold"}`}>
        {value}
      </div>
    </div>
  );
}

function Metric({ label, v, unit }) {
  return (
    <div className="border border-zinc-900 p-2">
      <div className="text-[9px] text-zinc-600 uppercase tracking-wider">{label}</div>
      <div className="text-white font-bold">
        {v ?? "—"}
        <span className="text-zinc-500 text-[10px] ml-0.5">{unit}</span>
      </div>
    </div>
  );
}

function EmptyState({ onCreate }) {
  return (
    <div className="border border-dashed border-zinc-800 p-16 text-center" data-testid="empty-state">
      <div className="font-mono-data text-zinc-500 text-xs uppercase tracking-widest">NO_TUNES_FOUND</div>
      <h3 className="font-display text-2xl mt-3">Build your first custom tune</h3>
      <p className="text-zinc-500 text-sm mt-2 max-w-md mx-auto">
        Pick an engine, set your fuel octane, and start tweaking parameters — or have AI draft one for you.
      </p>
      <Button
        data-testid="empty-create-btn"
        onClick={onCreate}
        className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs mt-6"
      >
        <Plus className="w-4 h-4" /> CREATE TUNE
      </Button>
    </div>
  );
}

function CreateTuneModal({ open, onOpenChange, engines, onCreated }) {
  const [name, setName] = useState("");
  const [engineId, setEngineId] = useState("");
  const [goal, setGoal] = useState("Daily");
  const [octane, setOctane] = useState(91);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setEngineId(engines[0]?.id || "");
      setGoal("Daily");
      setOctane(91);
    }
  }, [open, engines]);

  const submit = async () => {
    if (!name.trim() || !engineId) {
      toast.error("Name and engine required");
      return;
    }
    setSubmitting(true);
    try {
      const t = await api.createTune({ name: name.trim(), engine_id: engineId, goal, fuel_octane: octane });
      toast.success("Tune created");
      onCreated(t.id);
    } catch (e) {
      toast.error("Create failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#0F0F10] border border-zinc-800 rounded-none max-w-md" data-testid="create-tune-modal">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">NEW_TUNE</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 mt-2">
          <Field label="TUNE NAME">
            <Input
              data-testid="create-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Daily Driver 91"
              className="rounded-none bg-zinc-900 border-zinc-800 focus-visible:ring-cyan-400"
            />
          </Field>
          <Field label="ENGINE">
            <Select value={engineId} onValueChange={setEngineId}>
              <SelectTrigger data-testid="create-engine" className="rounded-none bg-zinc-900 border-zinc-800">
                <SelectValue placeholder="Pick engine" />
              </SelectTrigger>
              <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                {engines.map((e) => (
                  <SelectItem key={e.id} value={e.id} className="rounded-none">
                    {e.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="GOAL">
              <Select value={goal} onValueChange={setGoal}>
                <SelectTrigger data-testid="create-goal" className="rounded-none bg-zinc-900 border-zinc-800">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                  {GOALS.map((g) => (
                    <SelectItem key={g} value={g} className="rounded-none">{g}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="OCTANE">
              <Select value={String(octane)} onValueChange={(v) => setOctane(parseInt(v))}>
                <SelectTrigger data-testid="create-octane" className="rounded-none bg-zinc-900 border-zinc-800">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                  {OCTANES.map((o) => (
                    <SelectItem key={o} value={String(o)} className="rounded-none">{o}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Button
            data-testid="create-submit"
            disabled={submitting}
            onClick={submit}
            className="w-full rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs"
          >
            {submitting ? "CREATING…" : "CREATE TUNE"}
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
