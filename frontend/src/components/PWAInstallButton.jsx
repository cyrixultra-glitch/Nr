import React, { useState } from "react";
import { DownloadCloud, Smartphone, Apple, ChevronDown } from "lucide-react";
import usePWAInstall from "../lib/usePWAInstall";

/**
 * PWAInstallButton — surfaces a contextual install CTA.
 * - On supported browsers: native `beforeinstallprompt` flow
 * - On iOS Safari: shows manual instructions (Add to Home Screen) since
 *   iOS doesn't fire beforeinstallprompt.
 * Hides itself when the app is already running standalone.
 */
export default function PWAInstallButton({ className = "" }) {
  const { canInstall, isStandalone, install, installState } = usePWAInstall();
  const [showIosHelp, setShowIosHelp] = useState(false);

  const isIos = typeof navigator !== "undefined"
    && /iPad|iPhone|iPod/.test(navigator.userAgent)
    && !window.MSStream;

  if (isStandalone) return null;

  // Native install path
  if (canInstall) {
    return (
      <button
        data-testid="pwa-install-btn"
        onClick={install}
        disabled={installState === "prompting"}
        className={`flex items-center gap-2 border border-cyan-400 bg-cyan-950/30 hover:bg-cyan-900/50 px-3 py-2 text-[11px] font-mono-data uppercase tracking-widest text-cyan-300 transition-colors disabled:opacity-60 ${className}`}
      >
        <DownloadCloud className="w-3.5 h-3.5" />
        INSTALL APP
      </button>
    );
  }

  // iOS Safari path — no beforeinstallprompt, so show manual instructions
  if (isIos) {
    return (
      <div className={`relative ${className}`} data-testid="pwa-install-ios">
        <button
          onClick={() => setShowIosHelp((s) => !s)}
          className="flex items-center gap-2 border border-cyan-400 bg-cyan-950/30 hover:bg-cyan-900/50 px-3 py-2 text-[11px] font-mono-data uppercase tracking-widest text-cyan-300"
        >
          <Apple className="w-3.5 h-3.5" />
          INSTALL ON iOS
          <ChevronDown className={`w-3 h-3 transition-transform ${showIosHelp ? "rotate-180" : ""}`} />
        </button>
        {showIosHelp && (
          <div
            data-testid="pwa-install-ios-help"
            className="absolute right-0 mt-2 w-72 border border-zinc-800 bg-[#0F0F10] p-4 z-50 font-mono-data text-[11px] leading-relaxed text-zinc-300"
          >
            <div className="text-cyan-400 uppercase tracking-widest text-[10px] mb-2 flex items-center gap-2">
              <Smartphone className="w-3 h-3" /> ADD TO HOME SCREEN
            </div>
            <ol className="space-y-1.5 list-decimal list-inside marker:text-cyan-400">
              <li>Tap the Share icon in Safari&apos;s bottom bar</li>
              <li>Scroll down → tap <span className="text-white">Add to Home Screen</span></li>
              <li>Tap <span className="text-white">Add</span> in the top-right</li>
            </ol>
            <div className="text-zinc-500 text-[10px] mt-3 border-t border-zinc-900 pt-2">
              Once installed, F150//TUNE launches full-screen — perfect for the Live Dash mounted in your truck.
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
}
