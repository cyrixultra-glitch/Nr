import React, { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { api } from "../lib/api";
import Layout, { PageHeader } from "../components/Layout";
import ParamSlider from "../components/ParamSlider";
import ExportModal from "../components/ExportModal";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { toast } from "sonner";
import { Save, Download, AlertTriangle, History, ArrowLeft, FlaskConical } from "lucide-react";

const GOALS = ["Daily", "Tow", "Performance", "Economy", "Off-Road"];
const OCTANES = [87, 89, 91, 93];

const CATEGORIES = [
  { id: "spark",    title: "SPARK & KNOCK" },
  { id: "fuel",     title: "FUEL & AFR" },
  { id: "air",      title: "AIR & EXHAUST FLOW" },
  { id: "boost",    title: "BOOST CONTROL" },
  { id: "limiters", title: "LIMITERS" },
  { id: "trans",    title: "TRANSMISSION" },
  { id: "drive",    title: "DRIVABILITY" },
];

export default function Editor() {
  const { id } = useParams();
  const nav = useNavigate();
  const [tune, setTune] = useState(null);
  const [engine, setEngine] = useState(null);
  const [params, setParams] = useState({});
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("Daily");
  const [octane, setOctane] = useState(91);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [sim, setSim] = useState(null);
  const [showExport, setShowExport] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const t = await api.getTune(id);
        const engines = await api.listEngines();
        const e = engines.find((x) => x.id === t.engine_id);
        setTune(t);
        setEngine(e);
        setParams(t.params);
        setName(t.name);
        setGoal(t.goal);
        setOctane(t.fuel_octane);
        setNotes(t.notes || "");
      } catch (err) {
        toast.error("Failed to load tune");
        nav("/");
      }
    })();
  }, [id, nav]);

  useEffect(() => {
    if (!engine || !params) return;
    const handler = setTimeout(async () => {
      try {
        const data = await api.simulate({ engine_id: engine.id, fuel_octane: octane, params });
        setSim(data);
      } catch (err) {
        console.warn("Live simulate failed:", err);
      }
    }, 250);
    return () => clearTimeout(handler);
  }, [engine, params, octane]);

  const warnings = sim?.gains?.warnings || [];

  const save = async () => {
    setSaving(true);
    try {
      const updated = await api.updateTune(id, { name, goal, fuel_octane: octane, params, notes });
      setTune(updated);
      toast.success("Tune saved (revision created)");
    } catch (e) {
      toast.error("Save failed");
    } finally {
      setSaving(false);
    }
  };

  if (!tune || !engine) {
    return (
      <Layout>
        <div className="p-8 font-mono-data text-zinc-500">LOADING_TUNE...</div>
      </Layout>
    );
  }

  const exportTune = { ...tune, params, name, goal, fuel_octane: octane };
  const simulatorState = { engine_id: engine.id, fuel_octane: octane, params };

  return (
    <Layout>
      <PageHeader
        eyebrow={`// EDITOR · ${engine.label}`}
        title={name || "Untitled Tune"}
        subtitle={`Adjust calibration parameters. Telemetry recomputes on every change.`}
        testid="editor-header"
        right={
          <div className="flex gap-2">
            <Link
              to="/"
              data-testid="back-btn"
              className="border border-zinc-700 hover:border-zinc-500 px-4 py-2 inline-flex items-center gap-2 text-xs uppercase tracking-widest font-mono-data"
            >
              <ArrowLeft className="w-3 h-3" /> BACK
            </Link>
            <Button
              data-testid="export-btn"
              variant="outline"
              className="rounded-none border-zinc-700 bg-transparent text-white uppercase tracking-widest text-xs hover:border-cyan-400"
              onClick={() => setShowExport(true)}
            >
              <Download className="w-4 h-4" /> EXPORT
            </Button>
            <Button
              data-testid="save-btn"
              onClick={save}
              disabled={saving}
              className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs"
            >
              <Save className="w-4 h-4" /> {saving ? "SAVING…" : "SAVE"}
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-px bg-zinc-900">
        {/* Left config + warnings + estimate */}
        <aside className="xl:col-span-4 bg-[#0A0A0A] p-6 space-y-6" data-testid="editor-sidebar">
          {/* Meta */}
          <section className="space-y-3">
            <Lbl>TUNE_NAME</Lbl>
            <Input
              data-testid="tune-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-none bg-zinc-900 border-zinc-800 focus-visible:ring-cyan-400"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Lbl>GOAL</Lbl>
                <Select value={goal} onValueChange={setGoal}>
                  <SelectTrigger data-testid="tune-goal" className="rounded-none bg-zinc-900 border-zinc-800 mt-1"><SelectValue/></SelectTrigger>
                  <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                    {GOALS.map((g) => <SelectItem key={g} value={g} className="rounded-none">{g}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Lbl>OCTANE</Lbl>
                <Select value={String(octane)} onValueChange={(v) => setOctane(parseInt(v))}>
                  <SelectTrigger data-testid="tune-octane" className="rounded-none bg-zinc-900 border-zinc-800 mt-1"><SelectValue/></SelectTrigger>
                  <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                    {OCTANES.map((o) => <SelectItem key={o} value={String(o)} className="rounded-none">{o}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </section>

          {/* HP/TQ readout */}
          <section className="border border-zinc-800 bg-zinc-950 p-5" data-testid="hp-tq-readout">
            <Lbl>EST_OUTPUT</Lbl>
            <div className="grid grid-cols-2 gap-3 mt-3">
              <Readout label="HORSEPOWER" value={sim?.gains?.estimated_hp} stock={sim?.gains?.stock_hp} gain={sim?.gains?.hp_gain} />
              <Readout label="TORQUE LB-FT" value={sim?.gains?.estimated_tq} stock={sim?.gains?.stock_tq} gain={sim?.gains?.tq_gain} />
            </div>
          </section>

          {/* Warnings */}
          <section data-testid="warnings-section">
            <Lbl>SAFETY_TELEMETRY</Lbl>
            {warnings.length === 0 ? (
              <div className="border border-emerald-900 bg-emerald-950/30 text-emerald-400 p-3 mt-2 font-mono-data text-xs">
                ● ALL PARAMETERS WITHIN SAFE LIMITS
              </div>
            ) : (
              <div className="space-y-2 mt-2">
                {warnings.map((w) => (
                  <div key={w} className="border border-amber-900 bg-amber-950/30 text-amber-400 p-3 font-mono-data text-xs flex gap-2" data-testid={`warning-${w.slice(0, 20)}`}>
                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Notes */}
          <section>
            <Lbl>NOTES</Lbl>
            <textarea
              data-testid="tune-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="w-full mt-2 bg-zinc-900 border border-zinc-800 p-3 text-sm focus:border-cyan-400 focus:outline-none rounded-none font-mono-data"
              placeholder="What this tune is for, dyno conditions, etc."
            />
          </section>

          {/* Revisions */}
          {tune.revisions?.length > 0 && (
            <section data-testid="revisions-section">
              <Lbl><History className="w-3 h-3 inline mr-1" /> REVISIONS ({tune.revisions.length})</Lbl>
              <ul className="mt-2 max-h-40 overflow-auto border border-zinc-900">
                {tune.revisions.map((r) => (
                  <li key={r.rev_id} className="border-b border-zinc-900 px-3 py-2 font-mono-data text-[11px] text-zinc-500 flex justify-between">
                    <span>{r.name}</span>
                    <span>{r.at.slice(5, 16).replace("T", " ")}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        {/* Right: parameter editor */}
        <section className="xl:col-span-8 bg-[#0A0A0A] p-6 space-y-6" data-testid="param-editor">
          {CATEGORIES.map((cat) => {
            const keys = Object.entries(engine.params)
              .filter(([_, s]) => s.category === cat.id && s.min !== s.max)
              .map(([k]) => k);
            if (keys.length === 0) return null;
            return (
              <div key={cat.id} className="border border-zinc-900 p-5" data-testid={`group-${cat.id}`}>
                <h3 className="font-mono-data text-xs uppercase tracking-[0.25em] text-cyan-400 mb-4 pb-2 border-b border-zinc-900 flex items-center justify-between">
                  <span>{cat.title}</span>
                  <span className="text-zinc-600">{keys.length} PARAMS</span>
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {keys.map((k) => (
                    <ParamSlider
                      key={k}
                      name={k}
                      spec={engine.params[k]}
                      value={params[k] ?? engine.params[k].stock}
                      onChange={(v) => setParams((p) => ({ ...p, [k]: v }))}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          <Link
            to="/simulator"
            data-testid="open-simulator-btn"
            state={simulatorState}
            className="inline-flex items-center gap-2 border border-zinc-800 hover:border-cyan-400 px-4 py-3 text-xs font-mono-data uppercase tracking-widest"
          >
            <FlaskConical className="w-4 h-4 text-cyan-400" /> OPEN IN SIMULATOR · DYNO_CURVE
          </Link>
        </section>
      </div>

      <ExportModal open={showExport} onOpenChange={setShowExport} tune={exportTune} />
    </Layout>
  );
}

function Lbl({ children }) {
  return <div className="font-mono-data text-[10px] uppercase tracking-[0.25em] text-zinc-500">{children}</div>;
}

function gainTone(gain) {
  if (gain > 0) return "text-emerald-400";
  if (gain < 0) return "text-red-400";
  return "text-zinc-500";
}

function Readout({ label, value, stock, gain }) {
  const isPos = gain > 0;
  const sign = isPos ? "+" : "";
  return (
    <div>
      <div className="font-mono-data text-[10px] text-zinc-500">{label}</div>
      <div className="font-mono-data text-3xl font-bold text-white mt-1">{value ?? "—"}</div>
      <div className={`font-mono-data text-xs mt-1 ${gainTone(gain)}`}>
        {gain != null ? sign + gain : "—"} vs {stock ?? "?"} stock
      </div>
    </div>
  );
}
