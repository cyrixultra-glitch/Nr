import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Truck, ShieldAlert } from "lucide-react";

const LAST_UPDATED = "February 22, 2026";

/**
 * Terms of Service / End User License — written specifically for an OBD-II
 * + tune-management app. Heavy emphasis on the "we are not responsible
 * for your engine" disclaimer because, well, this is a tuning app.
 */
export default function Terms() {
  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white" data-testid="terms-page">
      <header className="border-b border-zinc-800 px-6 py-4 flex items-center justify-between sticky top-0 bg-[#0A0A0A] z-10">
        <Link to="/" data-testid="terms-back" className="flex items-center gap-2 text-zinc-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" />
          <span className="font-mono-data text-xs uppercase tracking-widest">Back</span>
        </Link>
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-cyan-400" />
          <span className="font-display font-bold text-sm tracking-tighter">F150//TUNE</span>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-6 py-12">
        <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">// LEGAL · DOC_02</div>
        <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tighter mt-2">Terms of Service</h1>
        <p className="text-xs font-mono-data text-zinc-500 mt-2">Last updated: {LAST_UPDATED}</p>

        <div className="mt-8 border border-amber-700 bg-amber-950/30 p-5 flex items-start gap-3" data-testid="terms-warning-box">
          <ShieldAlert className="w-5 h-5 text-amber-400 mt-0.5 flex-shrink-0" />
          <p className="text-sm text-amber-100 leading-relaxed">
            <strong>Engine tuning is risky.</strong> Misconfigured tunes can damage your engine, void factory warranty,
            run afoul of emissions law, and make a vehicle illegal to operate on public roads. You — not us — are
            responsible for what you flash onto your truck.
          </p>
        </div>

        <Section title="1. The agreement">
          By installing or using F150//TUNE (&quot;the App&quot;) you agree to these terms. If you do not agree, uninstall
          the app and stop using it.
        </Section>

        <Section title="2. What the App is — and isn't">
          <p>
            The App is an offline-first OBD-II diagnostics and tune-management tool aimed at hobbyists who own
            Ford F-Series trucks. It helps you:
          </p>
          <ul>
            <li>Build and version tune profiles (parameter sets).</li>
            <li>Simulate the predicted impact of a tune on power, torque, MPG, knock risk, etc.</li>
            <li>Read generic OBD-II live data, DTCs, and (in ECU Tools) Ford Mode 22 PIDs.</li>
            <li>Export tune profiles to JSON/CSV/XML for use with third-party flash tools (SCT, HP Tuners, FORScan, etc.).</li>
          </ul>
          <p>
            <strong>The App does not flash your ECU.</strong> Any actual writing of fuel/spark/boost tables to the
            vehicle is performed by separate hardware and software you provide. The App&apos;s &quot;ECU Tools&quot; page is a
            read-only diagnostic console.
          </p>
        </Section>

        <Section title="3. No warranty — at all">
          The App is provided <strong>&quot;as is&quot;</strong>, without warranty of any kind, express or implied,
          including merchantability, fitness for a particular purpose, and non-infringement. We do not warrant that
          the App is error-free, that simulation numbers are accurate, or that any tune produced by the AI Builder
          is safe to run on your vehicle.
        </Section>

        <Section title="4. Limitation of liability">
          In no event shall the authors or distributors of F150//TUNE be liable for any direct, indirect, incidental,
          special, exemplary, or consequential damages — including engine damage, transmission failure, emissions
          fines, voided warranties, lost profits, or personal injury — arising from the use of the App, even if
          advised of the possibility of such damage. Your sole remedy for dissatisfaction is to uninstall the App.
        </Section>

        <Section title="5. Emissions & road-legality">
          Some tunes can disable or modify emissions controls. <strong>Operating a vehicle with disabled emissions
          equipment on public roads is illegal in most jurisdictions</strong>, including under the U.S. Clean Air
          Act. The App neither encourages nor enables emissions tampering; any decisions you make about your
          vehicle&apos;s legal compliance are yours alone.
        </Section>

        <Section title="6. Acceptable use">
          You may not:
          <ul>
            <li>Reverse-engineer the App or its protocols to extract our LLM API keys or backend credentials.</li>
            <li>Use the App to harm others, distribute malware, or violate laws.</li>
            <li>Republish our PID catalogs, DTC database, or simulator formulas as your own without attribution.</li>
          </ul>
        </Section>

        <Section title="7. Subscriptions / paid features">
          F150//TUNE is free to install. Premium features (advanced AI models, cloud sync, fleet management) may be
          offered as in-app purchases in future versions. Purchases are subject to Google Play&apos;s billing terms
          and any refund requests are handled through Google Play.
        </Section>

        <Section title="8. Termination">
          We may discontinue the App or any feature at any time. Your offline data remains on your device regardless.
        </Section>

        <Section title="9. Changes to these terms">
          We may update these terms. Material changes will be shown inside the app on next launch. Continued use of
          the App after a change constitutes acceptance.
        </Section>

        <Section title="10. Contact">
          <a className="text-cyan-300 underline" href="mailto:legal@f150tune.app">legal@f150tune.app</a>
        </Section>
      </article>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="mt-10" data-testid={`terms-section-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
      <h2 className="font-display text-2xl font-bold tracking-tight text-cyan-300">{title}</h2>
      <div className="text-zinc-300 text-sm leading-relaxed mt-3 space-y-3">{children}</div>
    </section>
  );
}
