import React, { useEffect, useState } from "react";
import { useLocation, Link } from "react-router-dom";
import { api } from "../lib/api";
import Layout, { PageHeader } from "../components/Layout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Button } from "../components/ui/button";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { toast } from "sonner";
import { Wrench } from "lucide-react";

const GOALS = ["Daily", "Tow", "Performance", "Economy", "Off-Road"];
const OCTANES = [87, 89, 91, 93];

const SCENARIOS = [
  { id: "mild", label: "MILD STREET",    bias: { spark: 0.4, boost: 0.25, fuel: 0.3 } },
  { id: "tow",  label: "HEAVY TOW",      bias: { spark: 0.2, boost: 0.15, fuel: 0.4, trans: "firm" } },
  { id: "perf", label: "PERFORMANCE",    bias: { spark: 0.8, boost: 0.7,  fuel: 0.6, trans: "firm" } },
  { id: "eco",  label: "ECONOMY",        bias: { spark: 0.3, boost: -0.2, fuel: -0.2 } },
];

// Chart styling — hoisted out of the component so we don't recreate these object
// literals on every render (fixes recharts memoization breakage).
const CHART_TICK = { fill: "#A1A1AA", fontSize: 10, fontFamily: "JetBrains Mono" };
const CHART_XLABEL = { value: "RPM", position: "insideBottom", offset: -2, fill: "#71717A", fontSize: 10 };
const CHART_TOOLTIP = { background: "#0A0A0A", border: "1px solid #27272A", fontFamily: "JetBrains Mono", fontSize: 12 };
const CHART_TOOLTIP_LABEL = { color: "#A1A1AA" };
const CHART_LEGEND = { fontFamily: "JetBrains Mono", fontSize: 11, color: "#A1A1AA" };

export default function Simulator() {
  const loc = useLocation();
  const initial = loc.state || {};
  const [engines, setEngines] = useState([]);
  const [engineId, setEngineId] = useState(initial.engine_id || "");
  const [octane, setOctane] = useState(initial.fuel_octane || 91);
  const [scenario, setScenario] = useState("mild");
  const [params, setParams] = useState(initial.params || {});
  const [sim, setSim] = useState(null);

  useEffect(() => {
    api.listEngines().then((e) => {
      setEngines(e);
      setEngineId((prev) => prev || (e.length ? e[0].id : ""));
    });
  }, []);

  const engine = engines.find((e) => e.id === engineId);

  const applyScenario = (sid) => {
    setScenario(sid);
    if (!engine) return;
    const s = SCENARIOS.find((x) => x.id === sid);
    const p = {};
    for (const [k, spec] of Object.entries(engine.params)) {
      if (spec.min === spec.max) {
        p[k] = spec.stock;
        continue;
      }
      const range = spec.safe_max - spec.stock;
      let bias = 0;
      if (k.startsWith("spark")) bias = s.bias.spark;
      else if (k.startsWith("boost")) bias = s.bias.boost;
      else if (k.startsWith("fuel")) bias = s.bias.fuel;
      else if (k.startsWith("wastegate")) bias = s.bias.boost * 0.6;
      else if (k.startsWith("shift") || k.startsWith("torque")) bias = s.bias.trans === "firm" ? 0.6 : 0.2;
      else bias = 0.2;
      p[k] = clamp(round(spec.stock + range * bias, spec), spec.min, spec.max);
    }
    setParams(p);
  };

  useEffect(() => {
    if (!engine) return;
    setParams((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      const p = {};
      for (const [k, spec] of Object.entries(engine.params)) p[k] = spec.stock;
      return p;
    });
  }, [engine]);

  useEffect(() => {
    if (!engineId || !Object.keys(params).length) return;
    const t = setTimeout(async () => {
      try {
        const data = await api.simulate({ engine_id: engineId, fuel_octane: octane, params });
        setSim(data);
      } catch (err) {
        console.warn("Sim recompute failed:", err);
        toast.error("Sim failed");
      }
    }, 200);
    return () => clearTimeout(t);
  }, [engineId, octane, params]);

  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 03"
        title="PERFORMANCE SIMULATOR"
        subtitle="Project HP/TQ output across the RPM band before you flash. Heuristic-only — verify with a dyno."
        testid="simulator-header"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-px bg-zinc-900">
        {/* Inputs */}
        <aside className="lg:col-span-4 bg-[#0A0A0A] p-6 space-y-5" data-testid="simulator-inputs">
          <Group title="VEHICLE">
            <Lbl>ENGINE</Lbl>
            <Select value={engineId} onValueChange={setEngineId}>
              <SelectTrigger data-testid="sim-engine" className="rounded-none bg-zinc-900 border-zinc-800"><SelectValue/></SelectTrigger>
              <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                {engines.map((e) => <SelectItem key={e.id} value={e.id} className="rounded-none">{e.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Lbl>FUEL OCTANE</Lbl>
            <Select value={String(octane)} onValueChange={(v) => setOctane(parseInt(v))}>
              <SelectTrigger data-testid="sim-octane" className="rounded-none bg-zinc-900 border-zinc-800"><SelectValue/></SelectTrigger>
              <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                {OCTANES.map((o) => <SelectItem key={o} value={String(o)} className="rounded-none">{o} octane</SelectItem>)}
              </SelectContent>
            </Select>
          </Group>

          <Group title="DRIVING SCENARIO">
            <div className="grid grid-cols-2 gap-2">
              {SCENARIOS.map((s) => (
                <button
                  key={s.id}
                  data-testid={`scenario-${s.id}`}
                  onClick={() => applyScenario(s.id)}
                  className={`p-3 border text-xs font-mono-data uppercase tracking-wider transition-colors ${
                    scenario === s.id
                      ? "border-cyan-400 text-cyan-400 bg-cyan-500/10"
                      : "border-zinc-800 text-zinc-400 hover:border-zinc-600"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </Group>

          <div className="border border-zinc-800 bg-zinc-950 p-5" data-testid="sim-readout">
            <Lbl>PROJECTED OUTPUT</Lbl>
            <div className="grid grid-cols-2 gap-4 mt-3">
              <Big label="HP" value={sim?.gains?.estimated_hp} gain={sim?.gains?.hp_gain} />
              <Big label="LB-FT" value={sim?.gains?.estimated_tq} gain={sim?.gains?.tq_gain} />
            </div>
            {sim?.gains?.reliability_penalty_pct > 0 && (
              <div className="mt-4 text-xs text-amber-400 font-mono-data">
                ⚠ RELIABILITY_PENALTY: {sim.gains.reliability_penalty_pct}%
              </div>
            )}
          </div>

          {sim?.gains?.warnings?.length > 0 && (
            <div className="space-y-2" data-testid="sim-warnings">
              {sim.gains.warnings.map((w) => (
                <div key={w} className="border border-amber-900 bg-amber-950/30 text-amber-400 p-3 font-mono-data text-xs">
                  {w}
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Dyno chart */}
        <section className="lg:col-span-8 bg-[#0A0A0A] p-4 sm:p-6 lg:p-8" data-testid="dyno-section">
          <div className="flex justify-between items-end mb-6">
            <div>
              <Lbl>DYNO_CURVE · HP & TQ VS RPM</Lbl>
              <h2 className="font-display text-2xl mt-2">{engine?.label || "—"}</h2>
            </div>
            <Link to="/" className="text-xs font-mono-data text-zinc-500 hover:text-cyan-400 uppercase tracking-widest">
              ← DASHBOARD
            </Link>
          </div>

          <div className="border border-zinc-900 bg-zinc-950/50 p-6 h-[420px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sim?.curve || []}>
                <CartesianGrid stroke="#1f1f23" strokeDasharray="2 4" />
                <XAxis
                  dataKey="rpm"
                  stroke="#52525B"
                  tick={CHART_TICK}
                  label={CHART_XLABEL}
                />
                <YAxis
                  stroke="#52525B"
                  tick={CHART_TICK}
                />
                <Tooltip
                  contentStyle={CHART_TOOLTIP}
                  labelStyle={CHART_TOOLTIP_LABEL}
                />
                <Legend wrapperStyle={CHART_LEGEND} />
                <Line type="monotone" dataKey="hp" stroke="#06B6D4" strokeWidth={2} dot={false} name="HP" />
                <Line type="monotone" dataKey="tq" stroke="#D9F99D" strokeWidth={2} dot={false} name="TQ (lb-ft)" />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Live params readout */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6" data-testid="sim-params-readout">
            {engine && Object.entries(engine.params).filter(([_, s]) => s.min !== s.max).map(([k, s]) => (
              <div key={k} className="border border-zinc-900 p-3">
                <div className="text-[10px] text-zinc-500 uppercase tracking-widest font-mono-data">{s.label}</div>
                <div className="font-mono-data text-lg text-white mt-1">
                  {params[k]} <span className="text-zinc-500 text-xs">{s.unit}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </Layout>
  );
}

function Group({ title, children }) {
  return (
    <div className="space-y-2">
      <div className="font-mono-data text-[10px] uppercase tracking-[0.25em] text-cyan-400 border-b border-zinc-900 pb-2 flex items-center gap-2">
        <Wrench className="w-3 h-3" /> {title}
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Lbl({ children }) {
  return <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 mt-3">{children}</div>;
}

function gainTone(gain) {
  if (gain > 0) return "text-emerald-400";
  if (gain < 0) return "text-red-400";
  return "text-zinc-500";
}

function Big({ label, value, gain }) {
  const sign = gain > 0 ? "+" : "";
  return (
    <div>
      <div className="text-[10px] font-mono-data text-zinc-500">{label}</div>
      <div className="text-4xl font-bold font-mono-data text-white">{value ?? "—"}</div>
      <div className={`text-xs font-mono-data mt-1 ${gainTone(gain)}`}>
        {gain != null ? sign + gain : "—"}
      </div>
    </div>
  );
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function round(v, spec) {
  if (Number.isInteger(spec.stock) && Number.isInteger(spec.min) && Number.isInteger(spec.max)) return Math.round(v);
  return Math.round(v * 10) / 10;
}
