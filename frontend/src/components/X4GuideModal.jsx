import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../components/ui/dialog";
import { Button } from "../components/ui/button";
import { Download, Smartphone, CheckCircle2, AlertTriangle, ChevronRight, Wrench, Fuel, Loader2, BookOpen } from "lucide-react";
import { api } from "../lib/api";
import { triggerDownload } from "../lib/download";
import { toast } from "sonner";

const CATEGORY_LABELS = {
  spark: "SPARK / IGNITION",
  fuel: "FUEL / AFR",
  air: "AIR / VVT",
  boost: "BOOST",
  limiters: "LIMITERS",
  trans: "TRANSMISSION",
  drive: "DRIVABILITY",
};

export default function X4GuideModal({ open, onOpenChange, tune }) {
  const [guide, setGuide] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !tune?.id) {
      setGuide(null);
      return;
    }
    setLoading(true);
    api
      .x4Guide(tune.id)
      .then(setGuide)
      .catch((e) => {
        console.error("X4 guide failed:", e);
        toast.error(e?.response?.data?.detail || "Failed to build X4 guide");
        onOpenChange(false);
      })
      .finally(() => setLoading(false));
  }, [open, tune?.id, onOpenChange]);

  if (!tune) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="x4-guide-modal"
        className="bg-[#0F0F10] border border-zinc-800 rounded-none max-w-3xl max-h-[88vh] overflow-y-auto p-0"
      >
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-zinc-900 sticky top-0 bg-[#0F0F10] z-10">
          <DialogTitle className="font-display text-2xl tracking-tight flex items-center gap-3">
            <Smartphone className="w-6 h-6 text-cyan-400" />
            X4 ON-DEVICE GUIDE
          </DialogTitle>
          <DialogDescription className="text-zinc-500 font-mono-data text-xs uppercase tracking-widest">
            {tune.name} · {tune.engine_id} · {tune.fuel_octane} OCT · {tune.goal}
          </DialogDescription>
        </DialogHeader>

        {loading && (
          <div className="p-16 flex flex-col items-center gap-3 text-zinc-500" data-testid="x4-guide-loading">
            <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
            <div className="font-mono-data text-xs uppercase tracking-widest">COMPILING_GUIDE...</div>
          </div>
        )}

        {!loading && guide && (
          <div className="p-6 space-y-6">
            <FreeTuneBanner />
            <SummaryStrip summary={guide.summary} />
            <PresetCard preset={guide.preset} />
            {guide.steps.length > 0 && <StepsList steps={guide.steps} />}
            {guide.unsupported.length > 0 && <UnsupportedList items={guide.unsupported} />}
            <FinalSteps />

            <div className="border-t border-zinc-900 pt-4 flex gap-2">
              <button
                type="button"
                onClick={() => triggerDownload(api.x4GuideDownloadUrl(tune.id), `${(tune.name || "x4-guide").replace(/\s+/g, "_")}-x4-guide.json`)}
                data-testid="x4-guide-download"
                className="flex-1 flex items-center justify-center gap-2 border border-cyan-400 bg-cyan-950/30 hover:bg-cyan-900/40 px-4 py-3 text-xs font-mono-data uppercase tracking-widest text-cyan-300"
              >
                <Download className="w-4 h-4" /> DOWNLOAD GLOVEBOX TXT
              </button>
              <Button
                data-testid="x4-guide-close"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="rounded-none border-zinc-800 bg-transparent text-zinc-300 hover:border-zinc-600 uppercase tracking-widest text-xs"
              >
                CLOSE
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FreeTuneBanner() {
  return (
    <div
      data-testid="x4-free-banner"
      className="border border-emerald-900 bg-emerald-950/30 p-4 flex items-start gap-3"
    >
      <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
      <div className="text-xs font-mono-data leading-relaxed">
        <div className="text-emerald-400 uppercase tracking-widest text-[10px] mb-1">FREE_TUNE_PATH</div>
        <p className="text-zinc-300">
          Skip the custom-tuner fees. Load the recommended SCT preset, then punch these values
          straight into your X4&apos;s <span className="text-white">Custom Options</span> menu. Zero
          dollars, no email back-and-forth, no waiting on a remote tuner.
        </p>
      </div>
    </div>
  );
}

function SummaryStrip({ summary }) {
  return (
    <div className="grid grid-cols-3 gap-px bg-zinc-800 border border-zinc-800" data-testid="x4-summary-strip">
      <SummaryStat label="TOTAL CHANGES" value={summary.total_changes} />
      <SummaryStat label="X4 DIAL-IN" value={summary.x4_dial_in_count} accent="text-emerald-400" />
      <SummaryStat label="PRESET-ONLY" value={summary.require_advantage_iii_count} accent="text-amber-400" />
    </div>
  );
}

function SummaryStat({ label, value, accent = "text-cyan-400" }) {
  return (
    <div className="bg-[#0A0A0A] p-4">
      <div className="font-mono-data text-[10px] uppercase tracking-[0.2em] text-zinc-500">{label}</div>
      <div className={`font-mono-data ${accent} mt-2 text-2xl font-bold`}>{value}</div>
    </div>
  );
}

function PresetCard({ preset }) {
  return (
    <div className="border border-cyan-900 bg-cyan-950/20 p-5" data-testid="x4-preset-card">
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-cyan-400 flex items-center gap-2">
        <Fuel className="w-3 h-3" /> STEP 0 · LOAD THIS PRESET FIRST
      </div>
      <div className="font-display text-3xl font-bold tracking-tight text-white mt-2">{preset.preset}</div>
      <p className="text-sm text-zinc-400 mt-2">{preset.reason}</p>
      <div className="mt-4 font-mono-data text-[11px] text-zinc-500 leading-relaxed border-t border-zinc-900 pt-3">
        ON_X4: Program Vehicle <ChevronRight className="inline w-3 h-3 -mt-0.5" /> Pre-Loaded Tunes
        <ChevronRight className="inline w-3 h-3 -mt-0.5" /> select <span className="text-cyan-400">{preset.preset}</span>.
        Wait for &quot;Programming Successful&quot;, KEY OFF 30s, then continue below.
      </div>
    </div>
  );
}

function StepsList({ steps }) {
  // Group by category
  const grouped = steps.reduce((acc, s) => {
    const key = s.category || "misc";
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    return acc;
  }, {});
  const order = ["spark", "limiters", "trans", "drive", "air", "fuel", "boost", "misc"];

  return (
    <div data-testid="x4-steps-list">
      <h3 className="font-display text-xl tracking-tight flex items-center gap-2 mb-3">
        <Wrench className="w-5 h-5 text-cyan-400" />
        DIAL-IN STEPS
        <span className="font-mono-data text-xs text-zinc-500 ml-2">({steps.length} adjustments)</span>
      </h3>
      <p className="font-mono-data text-[11px] text-zinc-500 mb-4">
        From X4 main menu: Program Vehicle <ChevronRight className="inline w-3 h-3 -mt-0.5" /> Custom Options
      </p>
      {order.filter((c) => grouped[c]).map((cat) => (
        <div key={cat} className="mb-5">
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-600 mb-2">
            // {CATEGORY_LABELS[cat] || cat.toUpperCase()}
          </div>
          <div className="space-y-2">
            {grouped[cat].map((s) => <StepCard key={s.param_key} step={s} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

function StepCard({ step: s }) {
  return (
    <div
      data-testid={`x4-step-${s.param_key}`}
      className="border border-zinc-800 bg-zinc-950 p-4 hover:border-cyan-700 transition-colors"
    >
      <div className="flex items-start gap-4">
        <div className="font-mono-data text-2xl font-bold text-cyan-400 w-10 text-right">
          {String(s.step).padStart(2, "0")}
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-display text-base font-bold tracking-tight">{s.label}</div>
          <div className="font-mono-data text-[11px] text-zinc-500 mt-1 break-words">{s.menu_path}</div>
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-600">SET TO</div>
            <div className="font-mono-data text-lg font-bold text-emerald-400">{s.x4_input}</div>
            <div className="font-mono-data text-[10px] text-zinc-600">({s.x4_unit})</div>
          </div>
          <div className="mt-2 font-mono-data text-[11px] text-zinc-500">
            stock: <span className="text-zinc-400">{s.stock_value}{s.unit}</span>
            <ChevronRight className="inline w-3 h-3 -mt-0.5 mx-1 text-zinc-700" />
            target: <span className="text-white">{s.target_value}{s.unit}</span>
          </div>
          {!s.in_range && (
            <div className="mt-2 flex items-start gap-2 text-[11px] font-mono-data text-amber-400">
              <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" />
              <span>Outside X4 input range — clamp to nearest allowed value.</span>
            </div>
          )}
          {s.notes && (
            <div className="mt-2 text-[11px] text-zinc-500 leading-relaxed border-l-2 border-zinc-800 pl-2">
              {s.notes}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function UnsupportedList({ items }) {
  return (
    <div data-testid="x4-unsupported-list">
      <h3 className="font-display text-xl tracking-tight flex items-center gap-2 mb-3">
        <AlertTriangle className="w-5 h-5 text-amber-400" />
        CAN&apos;T BE SET ON X4
        <span className="font-mono-data text-xs text-zinc-500 ml-2">({items.length} params)</span>
      </h3>
      <p className="text-xs text-zinc-500 mb-4 leading-relaxed">
        These parameters are baked into the SCT preset and the X4 has no on-device dial for them.
        For most setups you can <span className="text-zinc-300">skip these</span> — the preset&apos;s
        defaults are close enough. If you really need them, that&apos;s the only scenario where a custom
        tuner (Advantage III .cef) is required.
      </p>
      <div className="space-y-2">
        {items.map((u) => (
          <div
            key={u.param_key}
            data-testid={`x4-unsupported-${u.param_key}`}
            className="border border-zinc-900 bg-zinc-950/50 p-3"
          >
            <div className="flex items-baseline justify-between gap-3">
              <div className="font-mono-data text-sm text-zinc-300">{u.label}</div>
              <div className="font-mono-data text-[11px] text-zinc-600 whitespace-nowrap">
                {u.stock_value}{u.unit} → <span className="text-amber-400">{u.target_value}{u.unit}</span>
              </div>
            </div>
            <div className="text-[11px] text-zinc-500 mt-1 leading-relaxed">{u.reason}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function FinalSteps() {
  return (
    <div
      data-testid="x4-final-steps"
      className="border border-zinc-800 bg-[#0A0A0A] p-5"
    >
      <h3 className="font-display text-lg tracking-tight flex items-center gap-2 mb-3">
        <BookOpen className="w-4 h-4 text-cyan-400" />
        FINAL STEP — VERIFY
      </h3>
      <ol className="space-y-2 text-xs text-zinc-400 font-mono-data leading-relaxed list-decimal list-inside marker:text-cyan-400 marker:font-bold">
        <li>Save &amp; Exit Custom Options — X4 re-flashes (~2 min).</li>
        <li>KEY OFF 30 seconds. Start truck. Listen for unusual sounds.</li>
        <li>Easy 5-mile drive — watch for CEL, knock, hesitation.</li>
        <li>If anything feels off → X4 main menu → <span className="text-cyan-400">Return to Stock</span>.</li>
      </ol>
      <div className="mt-3 border-t border-zinc-900 pt-3 text-[11px] text-amber-400 font-mono-data leading-relaxed">
        ⚠ ALWAYS pull a fresh stock backup with your X4 before flashing anything.
      </div>
    </div>
  );
}
