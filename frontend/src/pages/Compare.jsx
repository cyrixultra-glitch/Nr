import React, { useEffect, useState } from "react";
import { api } from "../lib/api";
import Layout, { PageHeader } from "../components/Layout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { ArrowRight } from "lucide-react";

function deltaColor(delta) {
  if (delta > 0) return "text-emerald-400";
  if (delta < 0) return "text-rose-400";
  return "text-zinc-600";
}

export default function Compare() {
  const [tunes, setTunes] = useState([]);
  const [engines, setEngines] = useState([]);
  const [aId, setAId] = useState("");
  const [bId, setBId] = useState("");

  useEffect(() => {
    api.listTunes().then(setTunes);
    api.listEngines().then(setEngines);
  }, []);

  const a = tunes.find((t) => t.id === aId);
  const b = tunes.find((t) => t.id === bId);

  // Pick the engine spec from A (must match B for fair compare)
  const engine = engines.find((e) => e.id === (a?.engine_id || b?.engine_id));

  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 05"
        title="TUNE COMPARISON"
        subtitle="Diff two tunes parameter-by-parameter. Identify deltas before merging the best of both."
        testid="compare-header"
      />

      <div className="p-4 sm:p-6 lg:p-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8" data-testid="compare-selectors">
          <PickTune label="TUNE A" value={aId} onChange={setAId} tunes={tunes} testid="pick-a" />
          <PickTune label="TUNE B" value={bId} onChange={setBId} tunes={tunes} testid="pick-b" />
        </div>

        {!a || !b ? (
          <div className="border border-dashed border-zinc-800 p-12 text-center font-mono-data text-zinc-500 text-sm">
            SELECT_TWO_TUNES_TO_COMPARE
          </div>
        ) : a.engine_id !== b.engine_id ? (
          <div className="border border-amber-900 bg-amber-950/30 p-6 text-amber-400 font-mono-data text-sm">
            ⚠ Engines differ — comparison limited to common parameter keys.
          </div>
        ) : (
          <div className="border border-zinc-800" data-testid="compare-table">
            <div className="grid grid-cols-12 bg-zinc-950 border-b border-zinc-800 font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">
              <div className="col-span-4 px-4 py-3">PARAMETER</div>
              <div className="col-span-3 px-4 py-3 text-right">{a.name}</div>
              <div className="col-span-2 px-4 py-3 text-center">DELTA</div>
              <div className="col-span-3 px-4 py-3 text-right">{b.name}</div>
            </div>
            {engine && Object.entries(engine.params).map(([k, spec]) => {
              if (spec.min === spec.max) return null;
              const va = a.params[k] ?? spec.stock;
              const vb = b.params[k] ?? spec.stock;
              const delta = vb - va;
              const color = deltaColor(delta);
              const sign = delta > 0 ? "+" : "";
              return (
                <div key={k} className="grid grid-cols-12 border-b border-zinc-900 hover:bg-zinc-950/60" data-testid={`compare-${k}`}>
                  <div className="col-span-4 px-4 py-3 text-sm">{spec.label}</div>
                  <div className="col-span-3 px-4 py-3 text-right font-mono-data text-cyan-400">
                    {va}<span className="text-zinc-600 text-[10px] ml-1">{spec.unit}</span>
                  </div>
                  <div className={`col-span-2 px-4 py-3 text-center font-mono-data font-bold ${color}`}>
                    {delta === 0 ? "—" : `${sign}${Math.round(delta * 100) / 100}`}
                  </div>
                  <div className="col-span-3 px-4 py-3 text-right font-mono-data text-cyan-400">
                    {vb}<span className="text-zinc-600 text-[10px] ml-1">{spec.unit}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Layout>
  );
}

function PickTune({ label, value, onChange, tunes, testid }) {
  return (
    <div>
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 mb-2 flex items-center gap-2">
        {label} <ArrowRight className="w-3 h-3" />
      </div>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger data-testid={testid} className="rounded-none bg-zinc-900 border-zinc-800 h-11">
          <SelectValue placeholder="Choose a tune…" />
        </SelectTrigger>
        <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
          {tunes.map((t) => (
            <SelectItem key={t.id} value={t.id} className="rounded-none">
              {t.name} · {t.goal} · {t.fuel_octane}oct
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
