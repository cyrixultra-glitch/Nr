import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Truck, Bluetooth, Wrench, Sparkles, ArrowRight, Check, X } from "lucide-react";

const KEY = "f150tune:onboarded:v1";

/**
 * First-run onboarding — shown once on the very first launch of the app.
 *
 * Three-step "you can do this in 90 seconds" pitch:
 *   1. What the app does
 *   2. What you need (an OBD-II adapter, optional)
 *   3. Heads-up: tuning has real-world risks; tap I agree
 *
 * Pressing "Get Started" or closing it sets a flag in localStorage so the
 * modal never reappears unless the user explicitly resets it from About.
 */
export default function Onboarding() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    try {
      const seen = localStorage.getItem(KEY);
      if (!seen) setOpen(true);
    } catch (err) {
      // Private browsing mode blocks localStorage. Default to showing onboarding.
      console.debug("[onboarding] localStorage read failed, showing onboarding:", err?.message);
      setOpen(true);
    }
  }, []);

  const dismiss = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch (err) {
      console.debug("[onboarding] localStorage write failed:", err?.message);
    }
    setOpen(false);
  };

  if (!open) return null;

  return (
    <div
      data-testid="onboarding-overlay"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-w-lg w-full border border-zinc-800 bg-[#0A0A0A] shadow-2xl">
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-cyan-400" />
            <span className="font-display font-bold tracking-tighter">F150//TUNE</span>
            <span className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500 ml-2">
              STEP {step + 1} / 3
            </span>
          </div>
          <button
            type="button"
            data-testid="onboarding-close"
            onClick={dismiss}
            className="text-zinc-500 hover:text-white"
            aria-label="Skip"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-7 min-h-[280px]">
          {step === 0 && <StepWelcome />}
          {step === 1 && <StepHardware />}
          {step === 2 && <StepAgree onAgree={dismiss} />}
        </div>

        {step < 2 && (
          <div className="px-6 py-4 border-t border-zinc-800 flex justify-between items-center">
            <button
              type="button"
              data-testid="onboarding-skip"
              onClick={dismiss}
              className="text-zinc-500 hover:text-white font-mono-data text-[11px] uppercase tracking-widest"
            >
              Skip
            </button>
            <button
              type="button"
              data-testid="onboarding-next"
              onClick={() => setStep((s) => s + 1)}
              className="inline-flex items-center gap-2 bg-cyan-500 hover:bg-cyan-400 text-black px-4 py-2 font-bold uppercase tracking-widest text-xs"
            >
              Next <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function StepWelcome() {
  return (
    <div data-testid="onboarding-step-welcome">
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-cyan-400">// WELCOME</div>
      <h2 className="font-display text-3xl font-black tracking-tighter mt-2">
        Tune your truck without a $1,000 programmer.
      </h2>
      <div className="mt-5 space-y-3 text-sm text-zinc-300">
        <Bullet icon={Wrench} text="Build and version tune profiles. Compare 91 vs 93 octane, daily vs tow." />
        <Bullet icon={Bluetooth} text="Read live data from your Bluetooth OBD-II adapter — 13 gauges + Ford PIDs." />
        <Bullet icon={Sparkles} text="Ask the AI for a starting tune in plain English, then refine it from real datalogs." />
      </div>
    </div>
  );
}

function StepHardware() {
  return (
    <div data-testid="onboarding-step-hardware">
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-cyan-400">// HARDWARE</div>
      <h2 className="font-display text-3xl font-black tracking-tighter mt-2">
        Bring any cheap OBD-II adapter.
      </h2>
      <div className="mt-5 text-sm text-zinc-300 space-y-3">
        <p>
          Plug an ELM327-compatible adapter into the port under your steering column. Both <strong className="text-white">Classic Bluetooth (BT 3.0)</strong> and <strong className="text-white">BLE 4.0+</strong> work.
        </p>
        <p>Tested and recommended:</p>
        <ul className="list-disc list-inside text-zinc-400 text-xs space-y-1 pl-2">
          <li>Vgate iCar Pro BT 3.0 / BLE 4.0 — best price/reliability</li>
          <li>OBDLink LX / CX / MX+</li>
          <li>vLinker MC+ / MS+</li>
          <li>Veepeak OBDCheck BLE+</li>
        </ul>
        <p className="text-zinc-500 text-xs">
          No adapter yet? Hit <span className="text-cyan-300">DEMO</span> on the Live Dash to preview the whole experience.
        </p>
      </div>
    </div>
  );
}

function StepAgree({ onAgree }) {
  return (
    <div data-testid="onboarding-step-agree">
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-amber-400">// BEFORE YOU START</div>
      <h2 className="font-display text-3xl font-black tracking-tighter mt-2">
        One last thing.
      </h2>
      <div className="mt-5 text-sm text-zinc-300 space-y-3">
        <p>
          Engine tuning can damage your truck. Misconfigured spark or boost may cause knock, overheating, or catastrophic
          mechanical failure. Disabled emissions controls are <strong className="text-white">illegal on public roads</strong> in most places.
        </p>
        <p>
          By tapping <span className="text-white">I agree</span> you accept our{" "}
          <Link to="/terms" className="text-cyan-300 underline" data-testid="onboarding-terms-link">Terms of Service</Link>
          {" "}and{" "}
          <Link to="/privacy" className="text-cyan-300 underline" data-testid="onboarding-privacy-link">Privacy Policy</Link>.
          Tune at your own risk.
        </p>
      </div>
      <button
        type="button"
        data-testid="onboarding-agree"
        onClick={onAgree}
        className="mt-6 w-full inline-flex items-center justify-center gap-2 bg-cyan-500 hover:bg-cyan-400 text-black px-5 py-3 font-bold uppercase tracking-widest text-xs"
      >
        <Check className="w-4 h-4" /> I agree — let&apos;s go
      </button>
    </div>
  );
}

function Bullet({ icon: Icon, text }) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="w-4 h-4 text-cyan-400 mt-0.5 flex-shrink-0" />
      <p className="text-zinc-300">{text}</p>
    </div>
  );
}
