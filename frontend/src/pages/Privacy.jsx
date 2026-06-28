import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Truck } from "lucide-react";

/**
 * Privacy Policy — required for Google Play Store listing AND linked
 * inside the app for any data-collection feature.
 *
 * This is a real, app-specific policy reflecting what F150//TUNE actually
 * does (offline-first, local IndexedDB, no PII transmission unless the
 * user explicitly invokes the AI tune builder).
 */
const LAST_UPDATED = "February 22, 2026";

export default function Privacy() {
  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white" data-testid="privacy-page">
      <header className="border-b border-zinc-800 px-6 py-4 flex items-center justify-between sticky top-0 bg-[#0A0A0A] z-10">
        <Link to="/" data-testid="privacy-back" className="flex items-center gap-2 text-zinc-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" />
          <span className="font-mono-data text-xs uppercase tracking-widest">Back</span>
        </Link>
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-cyan-400" />
          <span className="font-display font-bold text-sm tracking-tighter">F150//TUNE</span>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-6 py-12 prose-invert">
        <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-500">// LEGAL · DOC_01</div>
        <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tighter mt-2">Privacy Policy</h1>
        <p className="text-xs font-mono-data text-zinc-500 mt-2">Last updated: {LAST_UPDATED}</p>

        <Section title="Summary in one paragraph">
          F150//TUNE is an offline-first app. Your tunes, vehicles, datalogs, and OBD-II readings
          are stored on <strong className="text-white">your device only</strong>. We do not run accounts, we do not
          have a server-side database of your data, and we do not sell or share information with third parties.
          The single exception is the optional <strong className="text-white">AI Tune Builder</strong>: when
          you press &quot;Generate&quot;, your text prompt and target engine/octane are sent to an LLM provider so the
          model can compose a response.
        </Section>

        <Section title="What we collect on-device">
          <ul>
            <li><strong>Tune profiles</strong> (spark, boost, fuel, rev limit, parameters) you create.</li>
            <li><strong>Vehicle records</strong> you add to the Garage (VIN, year, model, engine, mods).</li>
            <li><strong>Datalogs</strong> recorded from the Live Dash (CSV of RPM, MPH, coolant, IAT, MAF, boost, TPS, etc.).</li>
            <li><strong>OBD-II Bluetooth adapter address</strong> (only if you tick &quot;Remember this adapter&quot;).</li>
            <li>App preferences (theme, last-used vehicle, onboarding completion).</li>
          </ul>
          <p>
            All of the above lives in your browser/app local storage (IndexedDB + localStorage). Uninstalling the app
            or clearing app storage erases it permanently and irreversibly.
          </p>
        </Section>

        <Section title="What we transmit (and when)">
          <ul>
            <li>
              <strong>AI Tune Builder request:</strong> only when you tap &quot;Generate&quot;. We send your text prompt,
              target engine ID, target octane, and use-case (Daily/Tow/Performance) to an LLM API
              (OpenAI / Anthropic / Google, depending on configuration) via our serverless proxy. The response is
              returned to you and saved locally; we do not retain a server-side copy.
            </li>
            <li>
              <strong>Datalog AI analysis:</strong> only when you press &quot;Auto-Analyze on Stop&quot; or explicitly request
              analysis. The CSV is sent to our backend just long enough for the LLM to read it; it is not retained.
            </li>
            <li>
              <strong>Crash reports:</strong> none. We do not embed any analytics or crash-reporting SDK.
            </li>
          </ul>
        </Section>

        <Section title="Bluetooth & Location permissions">
          Android requires apps that scan for Bluetooth devices to declare the Location permission, because Bluetooth
          beacons can theoretically reveal location. <strong className="text-white">We do not read your GPS or location.</strong>
          We use the Bluetooth permissions solely to discover OBD-II adapters and exchange diagnostic data with them.
          You can revoke either permission at any time in Android Settings → Apps → F150//TUNE → Permissions.
        </Section>

        <Section title="Children">
          F150//TUNE is intended for vehicle owners and is not directed at children under 13. We do not knowingly
          collect data from anyone in that age range.
        </Section>

        <Section title="Data deletion">
          To delete every byte of data this app has stored: open Android Settings → Apps → F150//TUNE → Storage →
          &quot;Clear storage&quot;, or simply uninstall the app. Because we do not maintain a server-side copy, this is
          immediate and complete.
        </Section>

        <Section title="Contact">
          Questions or concerns? Email <a className="text-cyan-300 underline" href="mailto:legal@f150tune.app">legal@f150tune.app</a>.
          We respond within 14 business days.
        </Section>

        <Section title="Changes to this policy">
          We may update this policy as new features ship. Material changes are surfaced inside the app on next launch
          and the date above is bumped.
        </Section>
      </article>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="mt-10" data-testid={`privacy-section-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
      <h2 className="font-display text-2xl font-bold tracking-tight text-cyan-300">{title}</h2>
      <div className="text-zinc-300 text-sm leading-relaxed mt-3 space-y-3">{children}</div>
    </section>
  );
}
