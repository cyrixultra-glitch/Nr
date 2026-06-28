/**
 * Pro entitlement store — single source of truth for "is this user Pro?".
 *
 * Architecture overview
 * ─────────────────────
 * We currently ship a STUB that always reports the user as non-Pro and is
 * never set to Pro. This intentionally keeps the surface frozen until the
 * Google Play Billing SKU is configured in Play Console and the
 * `@capacitor-community/in-app-purchases` plugin is wired in.
 *
 * When that lands, replace `_checkEntitlement()` with the real plugin
 * lookup. Everything else — `isPro()`, `gate()`, the Pro page CTA — is
 * already in place and will start unlocking automatically.
 *
 * Why this lives behind a getter (not a context)
 * ───────────────────────────────────────────────
 * Entitlement reads happen rarely (page mounts, modal opens). A reactive
 * context would add render churn for zero benefit. A simple async getter
 * keeps the call sites trivial and lets the future IAP plugin's own
 * cache do the heavy lifting.
 */
import { getMeta, setMeta } from "./local-db";

const ENTITLEMENT_KEY = "pro_entitlement";

// Google Play SKU — must match the product ID configured in Play Console.
// Use a single one-time IAP for the launch (matches user pick from option b
// of the monetization plan: scaffold the one-time unlock, wire later).
export const PRO_SKU_ONE_TIME = "f150tune.pro.unlock";

// Optional future SKUs — not surfaced in the UI yet.
export const PRO_SKU_MONTHLY = "f150tune.pro.monthly";
export const PRO_SKU_ANNUAL  = "f150tune.pro.annual";

export const PRO_FEATURES = [
  {
    id: "unlimited-ai",
    title: "Unlimited AI Tune Generation",
    icon: "Sparkles",
    blurb: "Free tier caps at 20 AI calls per hour via our hosted key. Pro lifts the cap and prioritises your requests.",
  },
  {
    id: "byok",
    title: "Bring Your Own API Key (BYOK)",
    icon: "Key",
    blurb: "Paste your own OpenAI / Anthropic / Gemini key — encrypted on-device, never seen by our servers. Zero per-call cost.",
  },
  {
    id: "datalog-history",
    title: "AI Datalog History",
    icon: "History",
    blurb: "Save every AI analysis on-device, side-by-side. Trend knock-retard across drives, compare AFR before and after each refinement.",
  },
  {
    id: "ecu-flash-tools",
    title: "ECU Flash Prep Tools",
    icon: "Cpu",
    blurb: "Beyond read-only: simulated security-access dialogue, audit-log of every UDS frame, multi-frame ISO-TP framing helpers.",
  },
  {
    id: "cloud-sync",
    title: "Optional Cloud Sync",
    icon: "Cloud",
    blurb: "Encrypted, end-to-end, opt-in. Move your Garage between devices without leaking VINs to anyone — including us.",
  },
  {
    id: "priority-support",
    title: "Priority Email Support",
    icon: "Mail",
    blurb: "First-class response on tune issues, datalog interpretation help, and feature requests. ~24-hour turn-around.",
  },
];

/**
 * Internal entitlement check. Stubbed until IAP wiring lands.
 *
 * Wire-up plan:
 *   1. `yarn add @capacitor-community/in-app-purchases`
 *   2. import { Purchases } from "@capacitor-community/in-app-purchases"
 *   3. const offerings = await Purchases.getOfferings();
 *   4. const owned = await Purchases.getCustomerInfo();
 *      return owned.entitlements.active[PRO_SKU_ONE_TIME] != null;
 */
async function _checkEntitlement() {
  // Honour a developer override so QA can flip Pro on/off without buying.
  // Set via the DevTools console: localStorage.setItem("_f150_dev_pro", "1")
  try {
    if (typeof window !== "undefined" && window.localStorage?.getItem("_f150_dev_pro") === "1") {
      return true;
    }
  } catch { /* private mode */ }

  // Cache key in IndexedDB — populated by the future IAP plugin restore flow.
  const cached = await getMeta(ENTITLEMENT_KEY);
  return cached?.active === true;
}

let _cached = null;

/** Returns true if the user has the Pro entitlement. Cached for the session. */
export async function isPro() {
  if (_cached !== null) return _cached;
  _cached = await _checkEntitlement();
  return _cached;
}

/** Optimistic refresh — call after a purchase or restore. */
export async function refreshPro() {
  _cached = null;
  return isPro();
}

/** Manually set entitlement (used by the IAP success callback). */
export async function _grantPro({ sku, transactionId } = {}) {
  await setMeta(ENTITLEMENT_KEY, {
    active: true,
    sku: sku || PRO_SKU_ONE_TIME,
    transactionId: transactionId || null,
    activated_at: new Date().toISOString(),
  });
  return refreshPro();
}

/**
 * Wraps a UI action that requires Pro. If the user is Pro, runs `whenPro`.
 * Otherwise pops a callback to show the upsell modal (or navigate to /pro).
 *
 *   gate(() => doExpensiveAIThing(), () => nav("/pro"))
 */
export async function gate(whenPro, whenNotPro) {
  const pro = await isPro();
  return pro ? whenPro() : whenNotPro();
}
