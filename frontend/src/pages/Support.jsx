/**
 * Support / Pro Unlock page — Stripe-powered checkout.
 *
 * Fetches the catalog from /api/payments/products then renders a card
 * per product. Tap → creates a checkout session → redirects to Stripe
 * Checkout. On return, /payment/success polls until confirmed.
 *
 * IMPORTANT — Play Store policy: this page must NOT be reachable from
 * inside the Android APK (Google requires Play Billing for in-app digital
 * unlocks). We gate the whole page behind `isNativeCapacitor()` and show
 * a "web only" notice in the native shell.
 */
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { toast } from "sonner";
import { Coffee, Beer, Fuel, Sparkles, ShieldCheck, Info } from "lucide-react";
import Layout, { PageHeader } from "../components/Layout";
import { Button } from "../components/ui/button";

const API_BASE = process.env.REACT_APP_BACKEND_URL || "";

function isNativeCapacitor() {
  try { return !!(window.Capacitor && window.Capacitor.isNativePlatform?.()); } catch { return false; }
}

const ICONS = {
  pro_unlock: <Sparkles className="w-6 h-6 text-cyan-400" />,
  support_coffee: <Coffee className="w-6 h-6 text-amber-400" />,
  support_beer: <Beer className="w-6 h-6 text-yellow-400" />,
  support_gas: <Fuel className="w-6 h-6 text-red-400" />,
};

export default function Support() {
  const nav = useNavigate();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [checkingOut, setCheckingOut] = useState(null); // lookup_key of item mid-flight
  const isNative = isNativeCapacitor();

  useEffect(() => {
    axios.get(`${API_BASE}/api/payments/products`)
      .then((r) => setProducts(r.data.products || []))
      .catch((e) => toast.error("Couldn't load products: " + (e?.message || e)))
      .finally(() => setLoading(false));
  }, []);

  const checkout = async (lookup_key) => {
    setCheckingOut(lookup_key);
    try {
      const { data } = await axios.post(`${API_BASE}/api/payments/checkout`, {
        lookup_key,
        origin_url: window.location.origin,
        email: email || undefined,
      });
      if (data.checkout_url) {
        window.location.href = data.checkout_url;
      } else {
        toast.error("Checkout failed — no URL returned");
        setCheckingOut(null);
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.message || "Checkout failed");
      setCheckingOut(null);
    }
  };

  const unlockItems = products.filter((p) => p.kind === "unlock");
  const tipItems = products.filter((p) => p.kind === "tip");

  return (
    <Layout>
      <PageHeader
        eyebrow="// SECTOR 09 · SUPPORT"
        title="Support F150//TUNE"
        subtitle="This app is free and open. If it saved you a trip to the dealer, throw a tip. Or unlock Pro for the AI-heavy features."
      />

      {isNative && (
        <div className="border border-amber-900 bg-amber-950/40 text-amber-200 text-xs p-4 mb-4 font-mono-data flex gap-2" data-testid="native-webonly-notice">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold mb-1">WEB ONLY</div>
            <div>Purchases work on the web version at <span className="text-cyan-300">truck-tune-builder-1.emergent.host/support</span>. Google Play Store policy requires us to use Play Billing for in-app purchases — that&apos;s on the roadmap.</div>
          </div>
        </div>
      )}

      {loading && (
        <div className="text-zinc-500 text-sm font-mono-data" data-testid="support-loading">LOADING_CATALOG…</div>
      )}

      {!isNative && !loading && (
        <>
          <div className="mb-6">
            <label className="text-[10px] uppercase tracking-widest text-zinc-500 font-mono-data block mb-2">
              EMAIL (OPTIONAL — RECEIPT ONLY)
            </label>
            <input
              type="email"
              data-testid="support-email-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full bg-zinc-950 border border-zinc-800 text-white text-sm px-3 py-2 font-mono-data focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {unlockItems.length > 0 && (
            <>
              <div className="text-[10px] uppercase tracking-widest text-cyan-400 font-mono-data mb-3">
                // UNLOCK
              </div>
              <div className="grid grid-cols-1 gap-3 mb-8">
                {unlockItems.map((p) => (
                  <ProductCard key={p.lookup_key} p={p} onBuy={() => checkout(p.lookup_key)} loading={checkingOut === p.lookup_key} />
                ))}
              </div>
            </>
          )}

          {tipItems.length > 0 && (
            <>
              <div className="text-[10px] uppercase tracking-widest text-cyan-400 font-mono-data mb-3">
                // TIP THE DEV
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {tipItems.map((p) => (
                  <ProductCard key={p.lookup_key} p={p} onBuy={() => checkout(p.lookup_key)} loading={checkingOut === p.lookup_key} />
                ))}
              </div>
            </>
          )}

          <div className="mt-8 border border-zinc-800 bg-zinc-950 p-4">
            <div className="flex items-center gap-2 text-emerald-400 mb-2">
              <ShieldCheck className="w-4 h-4" />
              <span className="text-[10px] uppercase tracking-widest font-mono-data">SECURE_PAYMENT</span>
            </div>
            <div className="text-xs text-zinc-500 leading-relaxed">
              Payments processed by Stripe. We never see your card number.
              This is currently in <span className="text-amber-400">TEST_MODE</span> —
              use card <span className="text-cyan-300 font-mono-data">4242 4242 4242 4242</span>,
              any future expiry, any 3-digit CVC.
            </div>
          </div>
        </>
      )}

      <div className="mt-6">
        <Button
          data-testid="support-back-btn"
          variant="outline"
          onClick={() => nav(-1)}
          className="bg-transparent border-zinc-700 text-zinc-400 hover:text-white font-mono-data uppercase tracking-widest text-xs"
        >
          ← BACK
        </Button>
      </div>
    </Layout>
  );
}

function ProductCard({ p, onBuy, loading }) {
  return (
    <div
      className="border border-zinc-800 bg-zinc-950 p-4 flex items-center gap-4"
      data-testid={`support-product-${p.lookup_key}`}
    >
      <div className="shrink-0 w-12 h-12 flex items-center justify-center border border-zinc-800 bg-zinc-900">
        {ICONS[p.lookup_key] || <Sparkles className="w-5 h-5 text-zinc-500" />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-3">
          <div className="text-white font-bold truncate">{p.label}</div>
          <div className="text-cyan-400 font-mono-data text-sm shrink-0">${p.price_usd.toFixed(2)}</div>
        </div>
        <div className="text-xs text-zinc-500 leading-relaxed mt-0.5">{p.blurb}</div>
      </div>
      <Button
        data-testid={`support-buy-${p.lookup_key}`}
        onClick={onBuy}
        disabled={loading}
        className="bg-cyan-500 hover:bg-cyan-400 text-black font-mono-data uppercase tracking-widest text-xs shrink-0"
      >
        {loading ? "…" : "BUY"}
      </Button>
    </div>
  );
}
