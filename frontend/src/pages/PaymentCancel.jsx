/**
 * /payment/cancel — reached when user backs out of Stripe Checkout.
 */
import React from "react";
import { useNavigate } from "react-router-dom";
import { XCircle } from "lucide-react";
import Layout, { PageHeader } from "../components/Layout";
import { Button } from "../components/ui/button";

export default function PaymentCancel() {
  const nav = useNavigate();
  return (
    <Layout>
      <PageHeader eyebrow="// PAYMENT" title="Checkout cancelled" />
      <div className="border border-zinc-800 bg-zinc-950 p-6" data-testid="payment-cancelled">
        <div className="flex items-center gap-3 mb-3">
          <XCircle className="w-6 h-6 text-zinc-400" />
          <div className="text-white font-bold">No worries — no charge was made.</div>
        </div>
        <div className="text-sm text-zinc-400 leading-relaxed mb-4">
          You backed out of Stripe Checkout. If this was unintentional, hit
          Try Again below. Otherwise, the app is fully free to use.
        </div>
        <div className="flex gap-2">
          <Button
            data-testid="cancel-retry-btn"
            onClick={() => nav("/support")}
            className="bg-cyan-500 hover:bg-cyan-400 text-black font-mono-data uppercase tracking-widest text-xs"
          >
            TRY AGAIN
          </Button>
          <Button
            data-testid="cancel-home-btn"
            variant="outline"
            onClick={() => nav("/")}
            className="bg-transparent border-zinc-700 text-zinc-400 hover:text-white font-mono-data uppercase tracking-widest text-xs"
          >
            BACK TO APP
          </Button>
        </div>
      </div>
    </Layout>
  );
}
