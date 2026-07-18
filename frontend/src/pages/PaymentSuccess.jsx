/**
 * /payment/success — polls /api/payments/status/{session_id} until Stripe
 * confirms `paid`. Persists a claim code / unlock flag locally on success.
 */
import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import axios from "axios";
import { CheckCircle2, Loader2, XCircle, Copy } from "lucide-react";
import Layout, { PageHeader } from "../components/Layout";
import { Button } from "../components/ui/button";
import { toast } from "sonner";
import * as localDb from "../lib/local-db";

const API_BASE = process.env.REACT_APP_BACKEND_URL || "";
const POLL_INTERVAL_MS = 2500;
const MAX_POLLS = 24; // ~60 seconds

export default function PaymentSuccess() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const sessionId = sp.get("session_id");
  const [state, setState] = useState("polling"); // polling | paid | failed | timeout
  const [attempts, setAttempts] = useState(0);

  useEffect(() => {
    // Guard against missing session_id up-front so React's exhaustive-deps
    // sees a stable early-return.
    if (!sessionId) { setState("failed"); return; }
    let cancelled = false;
    let attempt = 0;
    async function poll() {
      if (cancelled) return;
      attempt += 1;
      setAttempts(attempt);
      try {
        const { data } = await axios.get(`${API_BASE}/api/payments/status/${sessionId}`);
        if (data.payment_status === "paid") {
          setState("paid");
          // Persist a local unlock flag so the app remembers.
          await localDb.setMeta("f150tune.entitlements", {
            pro_unlock: true,
            session_id: sessionId,
            paid_at: new Date().toISOString(),
          }).catch((persistErr) => console.warn("[payment] entitlement persistence failed:", persistErr?.message));
          return;
        }
        if (data.payment_status === "failed" || data.payment_status === "expired") {
          setState("failed");
          return;
        }
      } catch (err) {
        console.warn("status poll failed:", err?.message);
      }
      if (attempt >= MAX_POLLS) {
        setState("timeout");
        return;
      }
      setTimeout(poll, POLL_INTERVAL_MS);
    }
    poll();
    return () => { cancelled = true; };
    // API_BASE, MAX_POLLS, POLL_INTERVAL_MS are module-level constants (never
    // change between renders). Kept out of deps intentionally.
  }, [sessionId]);

  const copyClaim = async () => {
    try {
      await navigator.clipboard.writeText(sessionId || "");
      toast.success("Claim code copied to clipboard");
    } catch (e) {
      toast.error("Copy failed — long-press the code to select");
    }
  };

  return (
    <Layout>
      <PageHeader eyebrow="// PAYMENT" title="Confirming your payment" />

      {state === "polling" && (
        <div className="border border-zinc-800 bg-zinc-950 p-6 flex items-center gap-4" data-testid="payment-polling">
          <Loader2 className="w-6 h-6 text-cyan-400 animate-spin" />
          <div>
            <div className="text-white text-sm">Waiting for Stripe to confirm…</div>
            <div className="text-xs text-zinc-500 mt-1 font-mono-data">Attempt {attempts}/{MAX_POLLS}</div>
          </div>
        </div>
      )}

      {state === "paid" && (
        <div className="border border-emerald-800 bg-emerald-950/30 p-6" data-testid="payment-success">
          <div className="flex items-center gap-3 mb-4">
            <CheckCircle2 className="w-8 h-8 text-emerald-400" />
            <div>
              <div className="text-emerald-300 font-bold text-lg">Payment received</div>
              <div className="text-xs text-zinc-500 font-mono-data mt-0.5">STATUS_PAID</div>
            </div>
          </div>
          <div className="text-sm text-zinc-300 leading-relaxed">
            Thanks for the support. Your unlock is stored on this device
            (browser). Save the claim code below if you want to unlock on
            another device later.
          </div>
          <div className="mt-4 border border-zinc-800 bg-zinc-900 px-3 py-2 text-[10px] text-cyan-300 font-mono-data break-all">
            {sessionId}
          </div>
          <div className="flex gap-2 mt-4">
            <Button
              data-testid="payment-copy-claim-btn"
              onClick={copyClaim}
              variant="outline"
              className="bg-transparent border-zinc-700 text-zinc-300 hover:text-white font-mono-data uppercase tracking-widest text-xs"
            >
              <Copy className="w-3 h-3 mr-1" /> COPY CLAIM CODE
            </Button>
            <Button
              data-testid="payment-back-home-btn"
              onClick={() => nav("/")}
              className="bg-cyan-500 hover:bg-cyan-400 text-black font-mono-data uppercase tracking-widest text-xs"
            >
              GO TO APP
            </Button>
          </div>
        </div>
      )}

      {state === "failed" && (
        <div className="border border-red-900 bg-red-950/30 p-6" data-testid="payment-failed">
          <div className="flex items-center gap-3 mb-3">
            <XCircle className="w-6 h-6 text-red-400" />
            <div className="text-red-300 font-bold">Payment failed or expired</div>
          </div>
          <div className="text-sm text-zinc-300 mb-4">
            No charge was made. You can try again from the Support page.
          </div>
          <Button
            data-testid="payment-retry-btn"
            onClick={() => nav("/support")}
            className="bg-cyan-500 hover:bg-cyan-400 text-black font-mono-data uppercase tracking-widest text-xs"
          >
            TRY AGAIN
          </Button>
        </div>
      )}

      {state === "timeout" && (
        <div className="border border-amber-900 bg-amber-950/30 p-6" data-testid="payment-timeout">
          <div className="text-amber-300 font-bold mb-2">Still processing…</div>
          <div className="text-sm text-zinc-300 mb-4">
            Stripe is taking longer than usual. Your card may still be charged.
            Save your session ID and email support if you don&apos;t see
            confirmation within a few minutes.
          </div>
          <div className="border border-zinc-800 bg-zinc-900 px-3 py-2 text-[10px] text-cyan-300 font-mono-data break-all mb-4">
            {sessionId}
          </div>
          <Button
            data-testid="payment-back-btn"
            onClick={() => nav("/")}
            className="bg-cyan-500 hover:bg-cyan-400 text-black font-mono-data uppercase tracking-widest text-xs"
          >
            BACK TO APP
          </Button>
        </div>
      )}
    </Layout>
  );
}
