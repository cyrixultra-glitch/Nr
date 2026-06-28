import React from "react";
import { Coffee } from "lucide-react";

/**
 * Sidebar "Support development" button.
 *
 * Wired against an env-configured donation URL — defaults to a
 * Buy-Me-A-Coffee placeholder that the app owner claims separately.
 * Opens in a new tab so the Capacitor WebView routes it to the
 * Android browser (where Stripe / BMC checkout flows expect to run).
 *
 * Why this lives in the sidebar:
 *   - Always-visible without nagging
 *   - Adjacent to "STATUS" footer where users naturally glance
 *   - Tiny enough to be ignorable by people who won't pay
 *
 * Set REACT_APP_DONATION_URL in /app/frontend/.env to override the
 * default; common values:
 *   • https://buymeacoffee.com/<your-handle>
 *   • https://buy.stripe.com/<your-payment-link-id>
 *   • https://ko-fi.com/<your-handle>
 */
const DONATION_URL = process.env.REACT_APP_DONATION_URL || "https://buymeacoffee.com/f150tune";

export default function SupportButton({ className = "", compact = false }) {
  return (
    <a
      href={DONATION_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="support-button"
      className={`group flex items-center justify-center gap-2 border border-amber-700/60 bg-amber-950/20 hover:bg-amber-500 hover:text-black hover:border-amber-400 transition-colors text-amber-300 font-mono-data ${
        compact ? "px-2.5 py-1.5 text-[10px]" : "px-3 py-2 text-[11px]"
      } uppercase tracking-widest font-bold ${className}`}
    >
      <Coffee className={`${compact ? "w-3 h-3" : "w-3.5 h-3.5"} group-hover:scale-110 transition-transform`} />
      <span>Buy me a coffee</span>
    </a>
  );
}
