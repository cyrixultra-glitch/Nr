import React, { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  LayoutDashboard, Settings2, Gauge, Sparkles, GitCompare, Truck,
  Warehouse, Cpu, Info, Zap, Menu, X, Download,
} from "lucide-react";
import PWAInstallButton from "./PWAInstallButton";
import SupportButton from "./SupportButton";

/**
 * Responsive app shell.
 *
 * ── Layout strategy ──────────────────────────────────────────────────────
 *   < lg (mobile + small tablet): sidebar collapses into a slide-in drawer
 *                                 controlled by a hamburger in the top bar.
 *                                 Backdrop closes on outside-tap.
 *   ≥ lg (desktop):              sidebar is inline at w-64 like before.
 *
 * The drawer is rendered via `transform translate-x` rather than
 * conditional mount so the slide animation works and so screen-readers
 * can find the nav items even when closed (aria-hidden flips).
 *
 * Auto-closes on route change (the location object updates → useEffect
 * resets drawerOpen). Prevents the drawer from staying open after a tap.
 */
const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, testid: "nav-dashboard" },
  { to: "/garage", label: "Garage", icon: Warehouse, testid: "nav-garage" },
  { to: "/editor", label: "Tune Editor", icon: Settings2, testid: "nav-editor" },
  { to: "/simulator", label: "Simulator", icon: Gauge, testid: "nav-simulator" },
  { to: "/ai", label: "AI Builder", icon: Sparkles, testid: "nav-ai" },
  { to: "/compare", label: "Compare", icon: GitCompare, testid: "nav-compare" },
  { to: "/ecu", label: "ECU Tools", icon: Cpu, testid: "nav-ecu" },
  { to: "/support", label: "Support", icon: Zap, testid: "nav-support", accent: true },
  { to: "/download", label: "Download", icon: Download, testid: "nav-download" },
  { to: "/about", label: "About", icon: Info, testid: "nav-about" },
];

export default function Layout({ children }) {
  const loc = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Close drawer on every navigation. Avoids the "tap nav item → drawer
  // stays open over the new page" UX bug.
  useEffect(() => { setDrawerOpen(false); }, [loc.pathname]);

  // Prevent body scroll while the drawer is open on mobile.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = drawerOpen ? "hidden" : prev;
    return () => { document.body.style.overflow = prev; };
  }, [drawerOpen]);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#0A0A0A] text-white" data-testid="app-shell">
      {/* Mobile top bar — visible only below lg */}
      <header
        className="lg:hidden flex items-center justify-between px-4 py-3 border-b border-zinc-800 sticky top-0 z-30 bg-[#0A0A0A]"
        data-testid="mobile-topbar"
      >
        <button
          type="button"
          data-testid="mobile-menu-btn"
          aria-label={drawerOpen ? "Close menu" : "Open menu"}
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen((v) => !v)}
          className="p-1.5 -ml-1.5 text-zinc-300 hover:text-white"
        >
          {drawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-cyan-400" />
          <span className="font-display font-black text-base tracking-tighter">F150//TUNE</span>
        </div>
        <span className="w-5" aria-hidden="true" />
      </header>

      {/* Backdrop — only when drawer is open on mobile */}
      {drawerOpen && (
        <button
          type="button"
          aria-label="Close menu"
          data-testid="mobile-drawer-backdrop"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-sm"
        />
      )}

      {/* Sidebar / Drawer */}
      <aside
        data-testid="app-sidebar"
        aria-hidden={!drawerOpen && typeof window !== "undefined" && window.innerWidth < 1024 ? "true" : undefined}
        className={`
          fixed lg:sticky top-0 left-0 z-50 lg:z-auto h-screen
          w-72 lg:w-64
          border-r border-zinc-800 bg-[#0A0A0A] flex flex-col
          transform transition-transform duration-200 ease-out
          ${drawerOpen ? "translate-x-0" : "-translate-x-full"}
          lg:translate-x-0
        `}
      >
        <div className="px-6 py-6 lg:py-7 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Truck className="w-5 h-5 text-cyan-400" />
              <span className="font-display font-black text-xl tracking-tighter">F150//TUNE</span>
            </div>
            <div className="font-mono-data text-[10px] uppercase tracking-[0.25em] text-zinc-500 mt-2">
              2016 Edition · v1.0
            </div>
          </div>
          <button
            type="button"
            data-testid="mobile-drawer-close"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
            className="lg:hidden text-zinc-500 hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <nav className="flex-1 py-4 overflow-y-auto">
          {NAV.map((n) => {
            const Icon = n.icon;
            const active = loc.pathname === n.to || (n.to !== "/" && loc.pathname.startsWith(n.to));
            const accent = n.accent;
            return (
              <NavLink
                key={n.to}
                to={n.to}
                data-testid={n.testid}
                className={() =>
                  `flex items-center gap-3 px-6 py-3 text-sm transition-colors border-l-2 ${
                    active
                      ? accent
                        ? "border-amber-400 bg-amber-950/30 text-amber-300"
                        : "border-cyan-400 bg-zinc-900/60 text-white"
                      : accent
                      ? "border-transparent text-amber-400/80 hover:text-amber-300 hover:bg-amber-950/20"
                      : "border-transparent text-zinc-400 hover:text-white hover:bg-zinc-900/40"
                  }`
                }
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                <span className="uppercase tracking-widest text-xs font-semibold">{n.label}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="p-6 border-t border-zinc-800 space-y-3">
          <SupportButton className="w-full" />
          <PWAInstallButton className="w-full justify-center" />
          <div className="font-mono-data text-[10px] uppercase text-zinc-600 leading-5">
            <div>STATUS</div>
            <div className="text-emerald-400 mt-1">● TELEMETRY ONLINE</div>
          </div>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 min-w-0 w-full overflow-x-hidden" data-testid="main-content">
        {children}
      </main>
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, right, testid }) {
  return (
    <div
      className="border-b border-zinc-800 px-4 sm:px-6 lg:px-8 py-5 lg:py-7 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4"
      data-testid={testid}
    >
      <div className="min-w-0">
        <div className="font-mono-data text-[10px] uppercase tracking-[0.3em] text-zinc-500">{eyebrow}</div>
        <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-black tracking-tighter mt-1.5 lg:mt-2 break-words">
          {title}
        </h1>
        {subtitle && <p className="text-zinc-400 text-xs sm:text-sm mt-2 max-w-xl">{subtitle}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}
