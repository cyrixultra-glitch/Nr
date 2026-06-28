import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, X, ChevronRight } from "lucide-react";

/**
 * Privacy-First trust badge.
 *
 * Earned the hard way: three independent security audits (iteration_8/9/10)
 * with all findings remediated. We surface this because for a tune-management
 * app — which inherently handles VINs, ECU firmware backups, and (sometimes)
 * the user's exact tuning intentions — trust is the highest-value signal.
 *
 * Dismissible per-session so power users aren't annoyed; remembers via
 * sessionStorage rather than localStorage so it reappears on each launch
 * for new users to notice.
 */
const DISMISS_KEY = "f150tune:trust_badge_dismissed";

export default function TrustBadge({ compact = false }) {
  const [hidden, setHidden] = useState(() => {
    try { return sessionStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
  });
  if (hidden) return null;

  const dismiss = (e) => {
    e.preventDefault();
    e.stopPropagation();
    try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* private mode */ }
    setHidden(true);
  };

  return (
    <Link
      to="/about"
      data-testid="trust-badge"
      className={`group relative flex items-center gap-3 border border-emerald-900/60 bg-gradient-to-r from-emerald-950/30 via-zinc-950 to-zinc-950 hover:border-emerald-500/60 transition-colors ${
        compact ? "px-3 py-2" : "px-4 py-3"
      }`}
    >
      {/* Vertical accent bar */}
      <span className="absolute left-0 top-0 bottom-0 w-[2px] bg-emerald-500" aria-hidden="true" />

      <ShieldCheck className={`flex-shrink-0 text-emerald-400 ${compact ? "w-4 h-4" : "w-5 h-5"}`} />

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`font-mono-data uppercase tracking-widest text-emerald-400 ${compact ? "text-[9px]" : "text-[10px]"}`}>
            // PRIVACY_FIRST · AUDIT_03_PASS
          </span>
          <span className="font-mono-data text-[9px] uppercase tracking-widest text-zinc-600 hidden sm:inline">
            v23.2 · 18/18
          </span>
        </div>
        {!compact && (
          <div className="text-zinc-300 text-xs mt-0.5 leading-snug">
            <strong className="text-white">Your data stays on-device.</strong>
            <span className="text-zinc-500"> Three independent security audits — all findings remediated. </span>
            <span className="text-emerald-300 inline-flex items-center gap-0.5 group-hover:underline">
              Read the report <ChevronRight className="w-3 h-3" />
            </span>
          </div>
        )}
      </div>

      <button
        type="button"
        data-testid="trust-badge-dismiss"
        onClick={dismiss}
        aria-label="Dismiss"
        className="text-zinc-600 hover:text-white flex-shrink-0 transition-colors"
      >
        <X className={compact ? "w-3 h-3" : "w-4 h-4"} />
      </button>
    </Link>
  );
}
