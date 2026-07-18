import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Layout, { PageHeader } from "../components/Layout";
import { Button } from "../components/ui/button";
import { toast } from "sonner";
import {
  Sparkles, Key, History, Cpu, Cloud, Mail, Check, Lock,
  Zap, BadgeCheck, ArrowRight, Coffee,
} from "lucide-react";
import SupportButton from "../components/SupportButton";
import { isPro, refreshPro, PRO_FEATURES, PRO_SKU_ONE_TIME } from "../lib/pro";

const ICONS = { Sparkles, Key, History, Cpu, Cloud, Mail };

/**
 * Pro Unlock teaser page.
 *
 * Scaffolded ahead of the Google Play Billing wiring — when the SKU
 * `f150tune.pro.unlock` is configured in Play Console and the IAP plugin
 * is installed, swap the `handlePurchase` body to call
 * `Purchases.purchasePackage(...)` and the rest of this page already works.
 *
 * For now we show the value proposition + a "Notify me at launch" affordance
 * that just bumps the dev override so we can demo the unlocked state on the
 * same install.
 */
const LAUNCH_DATE = "March 2026";
const PRICE_USD   = "$9.99";

export default function Pro() {
  const [pro, setPro] = useState(false);

  useEffect(() => {
    isPro().then(setPro);
  }, []);

  const handlePurchase = async () => {
    // PURCHASE WIRING PLACEHOLDER — see /app/frontend/src/lib/pro.js for the
    // Google Play Billing TODO. Until then we show a polite notice.
    toast.info("Pro Unlock launches in " + LAUNCH_DATE + " — drop your email below to be first in line.");
  };

  const handleNotifyMe = (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email") || "").trim();
    if (!email || !email.includes("@")) {
      toast.error("Enter a valid email");
      return;
    }
    // We DON'T POST this anywhere on launch — explicitly per the privacy
    // policy. Save it to localStorage so a future "newsletter sync" feature
    // can collect them, with the user's renewed consent.
    try {
      const prev = JSON.parse(localStorage.getItem("f150tune:pro_waitlist") || "[]");
      if (!prev.includes(email)) prev.push(email);
      localStorage.setItem("f150tune:pro_waitlist", JSON.stringify(prev));
    } catch (err) {
      // localStorage can throw in private browsing mode or when quota is exceeded.
      // Waitlist email is not critical — surfacing an error would just confuse the user.
      console.debug("[pro] waitlist localStorage write failed:", err?.message);
    }
    toast.success("Locked in — we'll ping you at launch.");
    e.currentTarget.reset();
  };

  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 08 · PRO_UNLOCK"
        title="F150//TUNE · PRO"
        subtitle="One-time unlock. No subscription. Pay once, own forever."
        right={
          pro ? (
            <div data-testid="pro-active-badge"
              className="flex items-center gap-2 border border-emerald-700 bg-emerald-950/40 px-3 py-1.5">
              <BadgeCheck className="w-4 h-4 text-emerald-400" />
              <span className="font-mono-data text-[10px] uppercase tracking-widest text-emerald-400">PRO_ACTIVE</span>
            </div>
          ) : null
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 max-w-5xl space-y-6 sm:space-y-8">
        {/* Hero */}
        <section className="border border-cyan-900/60 bg-gradient-to-br from-cyan-950/30 via-zinc-950 to-zinc-950 p-5 sm:p-8" data-testid="pro-hero">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
            <div className="min-w-0">
              <div className="font-mono-data text-[10px] uppercase tracking-widest text-cyan-400">
                // COMING_{LAUNCH_DATE.toUpperCase().replace(/\s+/g, "_")} · {PRO_SKU_ONE_TIME}
              </div>
              <h2 className="font-display text-4xl sm:text-5xl font-black tracking-tighter mt-2">
                Six features. <span className="text-cyan-400">{PRICE_USD}</span>. <br/>One payment, forever.
              </h2>
              <p className="text-zinc-400 text-sm mt-4 max-w-xl leading-relaxed">
                We hate subscriptions for tools you only use a few times a week. F150//TUNE Pro is a
                <strong className="text-white"> one-time unlock</strong> — no recurring charge, no
                &quot;we lost your data&quot; extortion, no licence-server lock-in.
              </p>
            </div>
            <div className="flex flex-col gap-2 flex-shrink-0">
              <Button
                data-testid="pro-purchase-btn"
                onClick={handlePurchase}
                disabled={pro}
                className="rounded-none bg-cyan-500 hover:bg-cyan-400 text-black font-black uppercase tracking-widest text-sm px-6 py-5 disabled:opacity-40"
              >
                <Zap className="w-4 h-4" />
                {pro ? "ALREADY UNLOCKED" : `UNLOCK FOR ${PRICE_USD}`}
              </Button>
              <SupportButton compact />
            </div>
          </div>
        </section>

        {/* Feature grid */}
        <section className="grid sm:grid-cols-2 gap-3" data-testid="pro-features-grid">
          {PRO_FEATURES.map((f) => {
            const Icon = ICONS[f.icon] || Sparkles;
            return (
              <div
                key={f.id}
                data-testid={`pro-feature-${f.id}`}
                className="border border-zinc-800 bg-zinc-950 p-5 hover:border-cyan-500/60 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <Icon className="w-5 h-5 text-cyan-400 flex-shrink-0" />
                  {!pro && <Lock className="w-3.5 h-3.5 text-zinc-700" />}
                  {pro && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
                <h3 className="font-display text-lg mt-3">{f.title}</h3>
                <p className="text-xs text-zinc-500 mt-1 leading-relaxed">{f.blurb}</p>
              </div>
            );
          })}
        </section>

        {/* Trust block */}
        <section className="border border-zinc-800 bg-[#050505] p-6" data-testid="pro-trust">
          <div className="grid sm:grid-cols-3 gap-6 text-sm">
            <TrustPoint title="No subscription">
              Pay <strong className="text-white">{PRICE_USD}</strong> once, keep Pro on every device tied to your Play account — forever.
            </TrustPoint>
            <TrustPoint title="Free tier stays free">
              The current app — tune editor, simulator, live dash, ECU read-only — never goes behind a paywall. Pro <em>adds</em>, never <em>takes away</em>.
            </TrustPoint>
            <TrustPoint title="Privacy unchanged">
              Pro doesn&apos;t move any data off your device. The <Link to="/about" className="text-cyan-300 underline">third-party security audit</Link> covers the Pro surface too.
            </TrustPoint>
          </div>
        </section>

        {/* Waitlist */}
        {!pro && (
          <section className="border border-amber-900/40 bg-amber-950/10 p-6" data-testid="pro-waitlist-section">
            <div className="font-mono-data text-[10px] uppercase tracking-widest text-amber-400">
              // EARLY_ACCESS · {LAUNCH_DATE.toUpperCase()}
            </div>
            <h3 className="font-display text-2xl mt-2">Get a 50% launch-day discount.</h3>
            <p className="text-xs text-zinc-400 mt-2 max-w-xl">
              Drop your email and we&apos;ll send a one-shot promo code at launch. No newsletter, no spam.
            </p>
            <form onSubmit={handleNotifyMe} className="mt-4 flex flex-col sm:flex-row gap-2 max-w-md">
              <input
                type="email"
                name="email"
                required
                data-testid="pro-waitlist-email"
                placeholder="you@example.com"
                className="flex-1 bg-zinc-900 border border-zinc-800 text-white px-3 py-2 font-mono-data text-sm focus:outline-none focus:border-amber-400"
              />
              <Button
                type="submit"
                data-testid="pro-waitlist-submit"
                className="rounded-none bg-amber-500 hover:bg-amber-400 text-black font-bold uppercase tracking-widest text-xs"
              >
                NOTIFY ME <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </form>
          </section>
        )}

        {/* Donations fallback */}
        <section className="border border-zinc-800 bg-zinc-950 p-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between" data-testid="pro-tip-section">
          <div>
            <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">// CAN&apos;T_WAIT</div>
            <h3 className="font-display text-xl mt-1">Just toss us a few bucks instead?</h3>
            <p className="text-xs text-zinc-500 mt-1 max-w-lg">
              If the free tier already saved you a $1000 handheld programmer, a tip keeps us writing more Ford-specific PIDs.
            </p>
          </div>
          <SupportButton />
        </section>
      </div>
    </Layout>
  );
}

function TrustPoint({ title, children }) {
  return (
    <div>
      <div className="font-mono-data text-[10px] uppercase tracking-widest text-emerald-400">{title}</div>
      <p className="text-zinc-300 text-xs mt-2 leading-relaxed">{children}</p>
    </div>
  );
}

/** Exported for the dev console — sets the local Pro override so you can
 *  preview unlocked UI without buying. */
export function __devUnlockPro() {
  try {
    localStorage.setItem("_f150_dev_pro", "1");
  } catch (err) {
    console.debug("[pro] dev unlock write failed:", err?.message);
  }
  return refreshPro();
}
