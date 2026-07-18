/**
 * /download — public page that hosts the latest signed APK for direct
 * sideload. Bypasses Play Store entirely.
 *
 * The actual APK file is uploaded to `/public/downloads/` (or the user
 * can update DOWNLOAD_URL to point at the GitHub Releases asset).
 */
import React from "react";
import { useNavigate } from "react-router-dom";
import { Download, ShieldCheck, Smartphone, AlertTriangle, Github } from "lucide-react";
import Layout, { PageHeader } from "../components/Layout";
import { Button } from "../components/ui/button";

// Where to serve the APK from. Priority order:
//  1) REACT_APP_DOWNLOAD_URL — auto-injected by the GitHub Actions workflow
//     to the "latest release" URL of the repo (e.g.
//     https://github.com/<owner>/<repo>/releases/latest/download/app-release-signed.apk).
//     This is the recommended path — no manual re-uploads ever.
//  2) /downloads/f150tune-latest.apk — legacy manual-drop fallback, in case
//     the repo isn't public or someone wants to self-host the APK.
const DOWNLOAD_URL = process.env.REACT_APP_DOWNLOAD_URL || "/downloads/f150tune-latest.apk";
const GITHUB_RELEASES_URL = process.env.REACT_APP_GITHUB_RELEASES_URL || "";

export default function DownloadPage() {
  const nav = useNavigate();
  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 10 · SIDELOAD"
        title="Get the Android App"
        subtitle="Direct APK download. No Play Store required."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 border border-zinc-800 bg-zinc-950 p-6">
          <div className="flex items-start gap-4 mb-6">
            <div className="w-14 h-14 shrink-0 border border-cyan-800 bg-cyan-950/30 flex items-center justify-center">
              <Smartphone className="w-7 h-7 text-cyan-400" />
            </div>
            <div>
              <div className="text-white text-lg font-bold">F150//TUNE — Android</div>
              <div className="text-xs text-zinc-500 mt-1 font-mono-data">
                LATEST_SIGNED_APK · Android 8+ · ~5 MB
              </div>
            </div>
          </div>

          <a href={DOWNLOAD_URL} download data-testid="download-apk-btn" className="block">
            <Button className="w-full bg-cyan-500 hover:bg-cyan-400 text-black font-mono-data uppercase tracking-widest text-sm py-6">
              <Download className="w-4 h-4 mr-2" /> DOWNLOAD APK
            </Button>
          </a>

          {GITHUB_RELEASES_URL && (
            <a href={GITHUB_RELEASES_URL} target="_blank" rel="noreferrer" data-testid="github-releases-link">
              <Button variant="outline" className="w-full mt-2 bg-transparent border-zinc-700 text-zinc-300 hover:text-white font-mono-data uppercase tracking-widest text-xs">
                <Github className="w-3.5 h-3.5 mr-2" /> ALL RELEASES ON GITHUB
              </Button>
            </a>
          )}

          <div className="mt-6 space-y-4">
            <div>
              <div className="text-[10px] uppercase tracking-widest text-cyan-400 font-mono-data mb-2">
                // INSTALLATION_STEPS
              </div>
              <ol className="text-sm text-zinc-300 space-y-2 list-decimal ml-5">
                <li>Tap the DOWNLOAD APK button above on your Android phone.</li>
                <li>When prompted, tap <span className="text-cyan-300">Download anyway</span>. This is a signed APK from us — same signature as future updates.</li>
                <li>Open the downloaded file. Android will ask permission to install from unknown sources — enable it for your browser (one-time).</li>
                <li>Tap <span className="text-cyan-300">Install</span>. Done.</li>
                <li>Open F150//TUNE. Pair your OBD adapter in Android Settings → Bluetooth first, then connect from Live Dash.</li>
              </ol>
            </div>

            <div className="border border-amber-900 bg-amber-950/30 p-3 flex gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-200 leading-relaxed">
                <div className="font-bold mb-1">SafetyNet warning is normal</div>
                Some Android security tools will flag any APK not from Play Store.
                Our APK is signed with the same certificate every release — if your
                phone already trusts one, it&apos;ll trust the next.
              </div>
            </div>
          </div>
        </div>

        {/* Right column — Trust */}
        <div className="space-y-3">
          <div className="border border-zinc-800 bg-zinc-950 p-4">
            <div className="flex items-center gap-2 text-emerald-400 mb-2">
              <ShieldCheck className="w-4 h-4" />
              <span className="text-[10px] uppercase tracking-widest font-mono-data">SIGNED_BY</span>
            </div>
            <div className="text-xs text-zinc-400 leading-relaxed font-mono-data break-all">
              CN=andrew burton<br />
              OU=entriquit<br />
              O=same<br />
              L=bluesprings, ST=missouri, C=us
            </div>
          </div>

          <div className="border border-zinc-800 bg-zinc-950 p-4">
            <div className="text-[10px] uppercase tracking-widest text-cyan-400 font-mono-data mb-2">
              WHY_NOT_PLAY_STORE?
            </div>
            <div className="text-xs text-zinc-400 leading-relaxed">
              We&apos;ll be on Play Store soon. Google ID verification is
              slow (up to 7 days). Meanwhile you can install directly here
              — same APK, same signing key, no waiting.
            </div>
          </div>

          <div className="border border-zinc-800 bg-zinc-950 p-4">
            <div className="text-[10px] uppercase tracking-widest text-cyan-400 font-mono-data mb-2">
              WEB_APP_ALTERNATIVE
            </div>
            <div className="text-xs text-zinc-400 leading-relaxed mb-3">
              Skip the APK entirely — the whole app runs in your phone browser.
              Bluetooth OBD requires the APK though.
            </div>
            <Button
              data-testid="download-open-web-btn"
              variant="outline"
              onClick={() => nav("/")}
              className="w-full bg-transparent border-zinc-700 text-zinc-300 hover:text-white font-mono-data uppercase tracking-widest text-xs"
            >
              OPEN WEB APP
            </Button>
          </div>
        </div>
      </div>
    </Layout>
  );
}
