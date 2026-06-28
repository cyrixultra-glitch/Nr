import React from "react";
import { NavLink, useLocation } from "react-router-dom";
import { LayoutDashboard, Settings2, Gauge, Sparkles, GitCompare, Truck, Warehouse, Cpu, Info, Zap } from "lucide-react";
import PWAInstallButton from "./PWAInstallButton";
import SupportButton from "./SupportButton";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, testid: "nav-dashboard" },
  { to: "/garage", label: "Garage", icon: Warehouse, testid: "nav-garage" },
  { to: "/editor", label: "Tune Editor", icon: Settings2, testid: "nav-editor" },
  { to: "/simulator", label: "Simulator", icon: Gauge, testid: "nav-simulator" },
  { to: "/ai", label: "AI Builder", icon: Sparkles, testid: "nav-ai" },
  { to: "/compare", label: "Compare", icon: GitCompare, testid: "nav-compare" },
  { to: "/ecu", label: "ECU Tools", icon: Cpu, testid: "nav-ecu" },
  { to: "/pro", label: "Pro", icon: Zap, testid: "nav-pro", accent: true },
  { to: "/about", label: "About", icon: Info, testid: "nav-about" },
];

export default function Layout({ children }) {
  const loc = useLocation();
  return (
    <div className="min-h-screen flex bg-[#0A0A0A] text-white" data-testid="app-shell">
      {/* Sidebar */}
      <aside className="w-64 border-r border-zinc-800 bg-[#0A0A0A] flex flex-col sticky top-0 h-screen">
        <div className="px-6 py-7 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-cyan-400" />
            <span className="font-display font-black text-xl tracking-tighter">F150//TUNE</span>
          </div>
          <div className="font-mono-data text-[10px] uppercase tracking-[0.25em] text-zinc-500 mt-2">
            2016 Edition · v1.0
          </div>
        </div>
        <nav className="flex-1 py-4">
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
                <Icon className="w-4 h-4" />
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
      <main className="flex-1 min-w-0" data-testid="main-content">
        {children}
      </main>
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, right, testid }) {
  return (
    <div className="border-b border-zinc-800 px-8 py-7 flex items-end justify-between gap-6" data-testid={testid}>
      <div>
        <div className="font-mono-data text-[10px] uppercase tracking-[0.3em] text-zinc-500">{eyebrow}</div>
        <h1 className="font-display text-4xl font-black tracking-tighter mt-2">{title}</h1>
        {subtitle && <p className="text-zinc-400 text-sm mt-2 max-w-xl">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}
