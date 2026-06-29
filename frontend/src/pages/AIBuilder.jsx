import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import Layout, { PageHeader } from "../components/Layout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { toast } from "sonner";
import { Sparkles, Send, Save, Zap } from "lucide-react";

const GOALS = ["Daily", "Tow", "Performance", "Economy", "Off-Road"];
const OCTANES = [87, 89, 91, 93];

const SUGGESTIONS = [
  "Build me a tow tune for 87 octane — I'm pulling 8,000 lbs in the mountains.",
  "Maximum performance street tune, 93 octane, all the safe gains I can get.",
  "Conservative economy tune for daily commute on 87 octane.",
  "Off-road / overlanding tune — low-end torque priority, sand/mud capable.",
];

const NUDGE_KEY = "f150tune:tip_nudge_shown";
const DONATION_URL = process.env.REACT_APP_DONATION_URL || "https://buymeacoffee.com/f150tune";

/** Show the "if this helped, tip the dev" toast at most once per device,
 *  and only after a successful AI generation. Polite, dismissable, and
 *  links directly to the configured Buy-Me-A-Coffee / Stripe URL. */
function maybeShowTipNudge() {
  try {
    if (localStorage.getItem(NUDGE_KEY) === "1") return;
    localStorage.setItem(NUDGE_KEY, "1");
  } catch { return; }
  // Fire on the next tick so it appears AFTER the success toast.
  setTimeout(() => {
    toast("Helpful? Throw us a coffee.", {
      duration: 9000,
      action: {
        label: "BUY US ONE",
        onClick: () => window.open(DONATION_URL, "_blank", "noopener,noreferrer"),
      },
    });
  }, 1200);
}

/**
 * Extract a human-readable error message from whatever shape the API/network
 * decided to throw. Handles:
 *   • Axios-style `{ response: { status, data } }`
 *   • CapacitorHttp native errors that bubble up as `{ status, data, message }`
 *   • slowapi 429 responses (body shape: `{ error: "..." }`, NOT `{ detail }`)
 *   • Plain `Error` objects (`.message`)
 * Returns a tuple [shortLabel, longExplanation] so the UI can render a tight
 * header + an actionable body.
 */
function extractError(e) {
  const status = e?.response?.status ?? e?.status;
  const body   = e?.response?.data   ?? e?.data;
  const detail = body?.detail || body?.error || (typeof body === "string" ? body : null);

  if (status === 429) {
    return [
      "Rate limit reached (20 / hour)",
      "Free-tier AI is capped at 20 builds per hour per device. Wait a few minutes and retry — or unlock Pro for unlimited builds.",
    ];
  }
  if (status === 502 || status === 503 || status === 504) {
    return [
      "AI service temporarily unreachable",
      detail || "The model endpoint timed out or is restarting. Try again in 30 seconds.",
    ];
  }
  if (status === 500 && detail?.includes("EMERGENT_LLM_KEY")) {
    return ["AI service not configured", "Server-side LLM key is missing — try BYOK in Pro for now."];
  }
  if (status === 400 || status === 422) {
    return ["Bad request", detail || "Check your inputs and retry."];
  }
  if (status) {
    return [`HTTP ${status}`, detail || e?.message || "Unknown error"];
  }
  return ["Network failure", e?.message || "Could not reach the AI service. Check your connection."];
}

export default function AIBuilder() {
  const [engines, setEngines] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [vehicleId, setVehicleId] = useState("");
  const [engineId, setEngineId] = useState("");
  const [goal, setGoal] = useState("Performance");
  const [octane, setOctane] = useState(93);
  const [elevation, setElevation] = useState(0);
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  // v23.6 fix: persistent inline error state. The old code only fired a
  // toast (which on phones is a tiny pop-up that disappears in 4s — the
  // user lands back on "READY. Awaiting parameters." and thinks the page
  // is broken). Now we capture the error so the output panel renders it
  // until the user retries or edits the prompt.
  const [error, setError] = useState(null);
  const nav = useNavigate();

  useEffect(() => {
    Promise.all([api.listEngines(), api.listVehicles()]).then(([e, v]) => {
      setEngines(e);
      setVehicles(v);
      if (!engineId && e.length) setEngineId(e[0].id);
    });
  }, []); // eslint-disable-line

  const handleVehicleChange = (vid) => {
    if (vid === "__none__") {
      setVehicleId("");
      return;
    }
    setVehicleId(vid);
    const v = vehicles.find((x) => x.id === vid);
    if (v) setEngineId(v.engine_id);
  };

  const engine = engines.find((e) => e.id === engineId);

  const generate = async () => {
    if (!engineId) return;
    setLoading(true);
    setResult(null);
    setError(null);
    try {
      const data = await api.aiSuggest({
        engine_id: engineId,
        fuel_octane: octane,
        goal,
        elevation_ft: parseInt(elevation) || 0,
        prompt,
      });
      setResult(data);
      toast.success("Tune generated by Claude Sonnet 4.5");
      // Polite tip nudge — fires ONCE per device, only after the user has
      // actually felt the value. Skipped entirely if dismissed.
      maybeShowTipNudge();
    } catch (e) {
      const [label, body] = extractError(e);
      setError({ label, body });
      // Still show a brief toast for users who DO catch it.
      toast.error(label);
    } finally {
      setLoading(false);
    }
  };

  const saveAsTune = async () => {
    if (!result) return;
    setSaving(true);
    try {
      const t = await api.createTune({
        name: result.tune_name || `${goal} ${octane}oct`,
        engine_id: engineId,
        vehicle_id: vehicleId || null,
        fuel_octane: octane,
        goal,
        notes: result.rationale,
        params: result.params,
      });
      toast.success("Saved to dashboard");
      nav(`/editor/${t.id}`);
    } catch {
      toast.error("Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 04 · CLAUDE SONNET 4.5"
        title="AI TUNE BUILDER"
        subtitle="Describe what you want. The AI calibrator drafts every parameter inside safe limits for your engine."
        testid="ai-header"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-px bg-zinc-900">
        {/* Input panel */}
        <section className="lg:col-span-5 bg-[#0A0A0A] p-6 space-y-5" data-testid="ai-input-panel">
          <Field label="LINK TO VEHICLE (LOCKS ENGINE)">
            <Select value={vehicleId || "__none__"} onValueChange={handleVehicleChange}>
              <SelectTrigger data-testid="ai-vehicle" className="rounded-none bg-zinc-900 border-zinc-800">
                <SelectValue placeholder="No vehicle" />
              </SelectTrigger>
              <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                <SelectItem value="__none__" className="rounded-none">— No vehicle (template tune) —</SelectItem>
                {vehicles.map((v) => (
                  <SelectItem key={v.id} value={v.id} className="rounded-none">
                    {v.name} · VIN {v.vin.slice(-6)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label={vehicleId ? "ENGINE (LOCKED)" : "ENGINE"}>
              <Select value={engineId} onValueChange={setEngineId} disabled={!!vehicleId}>
                <SelectTrigger data-testid="ai-engine" className="rounded-none bg-zinc-900 border-zinc-800 disabled:opacity-70"><SelectValue/></SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                  {engines.map((e) => <SelectItem key={e.id} value={e.id} className="rounded-none">{e.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="GOAL">
              <Select value={goal} onValueChange={setGoal}>
                <SelectTrigger data-testid="ai-goal" className="rounded-none bg-zinc-900 border-zinc-800"><SelectValue/></SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                  {GOALS.map((g) => <SelectItem key={g} value={g} className="rounded-none">{g}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="OCTANE">
              <Select value={String(octane)} onValueChange={(v) => setOctane(parseInt(v))}>
                <SelectTrigger data-testid="ai-octane" className="rounded-none bg-zinc-900 border-zinc-800"><SelectValue/></SelectTrigger>
                <SelectContent className="rounded-none bg-[#0F0F10] border-zinc-800">
                  {OCTANES.map((o) => <SelectItem key={o} value={String(o)} className="rounded-none">{o}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="ELEVATION (FT)">
              <Input
                data-testid="ai-elevation"
                type="number"
                value={elevation}
                onChange={(e) => setElevation(e.target.value)}
                className="rounded-none bg-zinc-900 border-zinc-800"
              />
            </Field>
          </div>

          <Field label="DESCRIBE YOUR TUNE">
            <textarea
              data-testid="ai-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={5}
              placeholder="e.g. Aggressive 93 octane street tune, prefer mid-RPM torque..."
              className="w-full bg-zinc-900 border border-zinc-800 p-3 text-sm focus:border-cyan-400 focus:outline-none rounded-none font-mono-data"
            />
          </Field>

          <div data-testid="suggestions">
            <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 mb-2">QUICK_PROMPTS</div>
            <div className="space-y-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  data-testid={`suggestion-${s.slice(0, 20)}`}
                  onClick={() => setPrompt(s)}
                  className="block w-full text-left text-xs border border-zinc-900 hover:border-cyan-400/60 p-2.5 text-zinc-400 hover:text-white transition-colors font-mono-data"
                >
                  → {s}
                </button>
              ))}
            </div>
          </div>

          <Button
            data-testid="ai-generate-btn"
            onClick={generate}
            disabled={loading || !engineId}
            className="w-full rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs h-11"
          >
            {loading ? (
              <span className="flex items-center gap-2"><Zap className="w-4 h-4 animate-pulse" /> GENERATING_TUNE...</span>
            ) : (
              <span className="flex items-center gap-2"><Send className="w-4 h-4" /> GENERATE TUNE</span>
            )}
          </Button>
        </section>

        {/* Output panel — terminal style */}
        <section className="lg:col-span-7 bg-[#0A0A0A] p-6" data-testid="ai-output-panel">
          <div className="border border-zinc-800 bg-zinc-950 min-h-[500px] p-6 font-mono-data text-sm relative grain">
            <div className="flex items-center justify-between border-b border-zinc-900 pb-3 mb-4">
              <div className="flex gap-1.5">
                <span className="w-2.5 h-2.5 bg-red-500" />
                <span className="w-2.5 h-2.5 bg-amber-500" />
                <span className="w-2.5 h-2.5 bg-emerald-500" />
              </div>
              <span className="text-[10px] uppercase tracking-widest text-zinc-600">claude-sonnet-4-5 // tune.daemon</span>
            </div>

            {!result && !loading && !error && (
              <div className="text-zinc-500" data-testid="ai-idle">
                <div className="text-emerald-400 mb-2">$ tune.builder --init</div>
                <div>READY. Awaiting parameters...</div>
                <div className="mt-2 text-cyan-400 inline-flex">_<span className="blink">█</span></div>
              </div>
            )}

            {error && !loading && (
              <div className="text-red-300" data-testid="ai-error-block">
                <div className="text-red-400 mb-2">$ tune.builder --error</div>
                <div className="font-bold uppercase tracking-wider text-red-200 text-xs">// {error.label}</div>
                <div className="mt-3 text-red-300/90 text-xs leading-relaxed whitespace-pre-wrap">{error.body}</div>
                <Button
                  data-testid="ai-error-retry"
                  onClick={generate}
                  className="mt-5 rounded-none bg-amber-500 hover:bg-amber-400 text-black font-bold uppercase tracking-widest text-xs"
                >
                  <Zap className="w-3 h-3" /> RETRY
                </Button>
              </div>
            )}

            {loading && (
              <div className="text-zinc-400">
                <div className="text-emerald-400">$ calibrating {engine?.label}...</div>
                <div className="mt-2 text-cyan-400">→ analyzing octane envelope...</div>
                <div className="mt-1 text-cyan-400">→ mapping torque curve...</div>
                <div className="mt-1 text-cyan-400">→ checking knock risk...</div>
                <div className="mt-2 inline-flex">_<span className="blink">█</span></div>
              </div>
            )}

            {result && (
              <div className="reveal space-y-4" data-testid="ai-result">
                <div>
                  <div className="text-emerald-400">$ tune.generated // {engine?.label}</div>
                  <div className="mt-3 text-cyan-400 text-lg font-bold tracking-tight font-display">
                    {result.tune_name}
                  </div>
                </div>
                <div className="border-t border-zinc-900 pt-4">
                  <div className="text-[10px] uppercase tracking-widest text-zinc-500 mb-2">RATIONALE</div>
                  <p className="text-zinc-300 leading-relaxed">{result.rationale}</p>
                </div>
                <div className="border-t border-zinc-900 pt-4">
                  <div className="text-[10px] uppercase tracking-widest text-zinc-500 mb-2">PARAMETERS</div>
                  <div className="grid grid-cols-2 gap-2">
                    {engine && Object.entries(result.params).map(([k, v]) => {
                      const spec = engine.params[k];
                      if (!spec || spec.min === spec.max) return null;
                      const isWarn = v > spec.safe_max;
                      return (
                        <div key={k} className="flex justify-between border border-zinc-900 px-3 py-2" data-testid={`ai-param-${k}`}>
                          <span className="text-zinc-500 text-[11px] uppercase">{spec.label}</span>
                          <span className={`${isWarn ? "text-amber-400" : "text-cyan-400"} font-bold`}>
                            {v}<span className="text-zinc-600 text-[10px] ml-1">{spec.unit}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <Button
                  data-testid="ai-save-btn"
                  onClick={saveAsTune}
                  disabled={saving}
                  className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-bold uppercase tracking-widest text-xs mt-2"
                >
                  <Save className="w-4 h-4" />
                  {saving ? "SAVING..." : "SAVE & OPEN IN EDITOR"}
                </Button>
              </div>
            )}
          </div>
        </section>
      </div>
    </Layout>
  );
}

function Field({ label, children }) {
  return (
    <div className="space-y-1.5">
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">{label}</div>
      {children}
    </div>
  );
}
