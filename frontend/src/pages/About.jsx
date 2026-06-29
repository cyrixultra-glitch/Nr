import React from "react";
import { Link } from "react-router-dom";
import { Truck, Bluetooth, ShieldCheck, Wrench, Sparkles, Cpu, FileCheck, Download } from "lucide-react";
import Layout, { PageHeader } from "../components/Layout";

const VERSION  = "1.0.0";
const BUILD    = "2026.02.22";

/**
 * About / What's-in-this-app page.
 *
 * Doubles as:
 *  • Marketing material for Play Store screenshots
 *  • Privacy/Terms hub (Google Play requires in-app links)
 *  • Permissions justification (Bluetooth, Location)
 *  • Open-source acknowledgements
 */
export default function About() {
  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 09 · ABOUT"
        title="ABOUT F150//TUNE"
        subtitle="Offline-first tune management for the Ford F-Series."
      />

      <div className="px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-6 max-w-4xl">
        {/* Hero card */}
        <section className="border border-zinc-800 bg-zinc-950 p-5 sm:p-8" data-testid="about-hero">
          <div className="flex items-center gap-3">
            <Truck className="w-7 h-7 text-cyan-400" />
            <div>
              <div className="font-display text-3xl font-black tracking-tighter">F150//TUNE</div>
              <div className="font-mono-data text-[11px] uppercase tracking-widest text-zinc-500 mt-0.5">
                v{VERSION} · build {BUILD}
              </div>
            </div>
          </div>
          <p className="text-zinc-300 mt-5 leading-relaxed max-w-2xl">
            Built for Ford F-150 owners who want full control over their truck&apos;s fueling, spark, and boost without
            paying $1,000+ for a handheld programmer. Author your own tunes, simulate before you flash, log live
            data, and let AI suggest refinements — all offline, all on your phone.
          </p>
        </section>

        {/* Feature grid */}
        <section className="grid sm:grid-cols-2 gap-3" data-testid="about-features">
          <Feature icon={Wrench} title="Tune Editor & Versioning"
            text="Compose, edit, fork, and roll back tune profiles. Every save is a version — never lose a configuration." />
          <Feature icon={Sparkles} title="AI Tune Builder"
            text="Describe what you want in plain English. The AI assembles a starting tune for your engine, octane, and use-case." />
          <Feature icon={Bluetooth} title="Live OBD-II Dash"
            text="13 live gauges over Bluetooth — RPM, MPH, coolant, IAT, boost, fuel trims, timing advance, oil temp." />
          <Feature icon={Cpu} title="ECU Tools (Experimental)"
            text="UDS over CAN. Reads VIN, calibration ID, software version. Foundation for future flash support." />
          <Feature icon={FileCheck} title="Export to SCT / HP Tuners"
            text="Save tunes as JSON/CSV/XML for use with FORScan, SCT X4, HP Tuners VCM Editor, and TunerStudio." />
          <Feature icon={Download} title="100% Offline-First"
            text="Your data lives on your device. No accounts. No cloud lock-in. Works without service." />
        </section>

        {/* Permissions */}
        <section className="border border-zinc-800 bg-zinc-950 p-6" data-testid="about-permissions">
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">PERMISSIONS</div>
          <h3 className="font-display text-xl mt-1">What we ask for — and why</h3>
          <div className="mt-4 space-y-3 text-sm">
            <PermissionRow
              name="Bluetooth (Scan + Connect)"
              why="To discover and talk to your OBD-II adapter (iCar Pro, vLinker, OBDLink, etc.). The app never connects to non-OBD-II devices on its own." />
            <PermissionRow
              name="Location (Coarse)"
              why="Android requires this permission whenever an app does a Bluetooth scan, because beacons can theoretically reveal location. We do not read GPS or your physical location." />
            <PermissionRow
              name="Storage (App-private)"
              why="Stores your tunes, vehicles, and datalogs locally. Uses only the app-private sandbox — no access to the rest of your phone." />
          </div>
        </section>

        {/* Legal links */}
        <section className="grid sm:grid-cols-2 gap-3" data-testid="about-legal-links">
          <Link to="/privacy" data-testid="about-link-privacy"
            className="border border-zinc-800 bg-zinc-950 p-5 hover:border-cyan-500 transition-colors">
            <ShieldCheck className="w-5 h-5 text-cyan-400" />
            <div className="font-display text-lg mt-2">Privacy Policy</div>
            <div className="text-xs text-zinc-500 mt-1">What stays on your device. What gets sent. (Spoiler: almost nothing.)</div>
          </Link>
          <Link to="/terms" data-testid="about-link-terms"
            className="border border-zinc-800 bg-zinc-950 p-5 hover:border-cyan-500 transition-colors">
            <FileCheck className="w-5 h-5 text-cyan-400" />
            <div className="font-display text-lg mt-2">Terms of Service</div>
            <div className="text-xs text-zinc-500 mt-1">License, liability, and why &quot;tune at your own risk&quot; is non-negotiable.</div>
          </Link>
        </section>

        {/* Open-source */}
        <section className="border border-zinc-800 bg-[#050505] p-6" data-testid="about-oss">
          <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">// OPEN_SOURCE_ACKNOWLEDGEMENTS</div>
          <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
            F150//TUNE is built on top of React, Capacitor, Tailwind CSS, shadcn/ui, lucide-react, idb-keyval, and the
            bluetooth-serial Capacitor plugin. The Ford Mode 22 PID catalog reflects research from the FORScan community.
            DTC descriptions are from the public SAE J2012 standard. We are not affiliated with Ford Motor Company.
          </p>
        </section>
      </div>
    </Layout>
  );
}

function Feature({ icon: Icon, title, text }) {
  return (
    <div className="border border-zinc-800 bg-zinc-950 p-5">
      <Icon className="w-5 h-5 text-cyan-400" />
      <div className="font-display text-lg mt-2">{title}</div>
      <div className="text-xs text-zinc-500 mt-1 leading-relaxed">{text}</div>
    </div>
  );
}

function PermissionRow({ name, why }) {
  return (
    <div className="grid sm:grid-cols-[200px_1fr] gap-3 items-baseline border-b border-zinc-900 pb-3 last:border-b-0">
      <div className="font-mono-data text-[11px] uppercase tracking-widest text-cyan-300">{name}</div>
      <div className="text-zinc-300 text-xs leading-relaxed">{why}</div>
    </div>
  );
}
