import React from "react";
import { Coffee } from "lucide-react";
import { Link } from "react-router-dom";

/**
 * Sidebar "Support development" button.
 *
 * Now routes to the in-app Stripe-powered /support page (Pro Unlock +
 * tip tiers). Previously used an external Buy-Me-A-Coffee URL — replaced
 * with our own paywall so payments stay on our production URL.
 */

export default function SupportButton({ className = "", compact = false }) {
  return (
    <Link
      to="/support"
      data-testid="support-button"
      className={`group flex items-center justify-center gap-2 border border-amber-700/60 bg-amber-950/20 hover:bg-amber-500 hover:text-black hover:border-amber-400 transition-colors text-amber-300 font-mono-data ${
        compact ? "px-2.5 py-1.5 text-[10px]" : "px-3 py-2 text-[11px]"
      } uppercase tracking-widest font-bold ${className}`}
    >
      <Coffee className={`${compact ? "w-3 h-3" : "w-3.5 h-3.5"} group-hover:scale-110 transition-transform`} />
      <span>Support the dev</span>
    </Link>
  );
}
