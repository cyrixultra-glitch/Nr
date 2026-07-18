import "@/App.css";
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "sonner";
import Dashboard from "@/pages/Dashboard";
import Editor from "@/pages/Editor";
import Simulator from "@/pages/Simulator";
import AIBuilder from "@/pages/AIBuilder";
import Compare from "@/pages/Compare";
import Garage from "@/pages/Garage";
import VehicleDetail from "@/pages/VehicleDetail";
import Dash from "@/pages/Dash";
import Diagnostics from "@/pages/Diagnostics";
import ECUTools from "@/pages/ECUTools";
import About from "@/pages/About";
import Pro from "@/pages/Pro";
import Privacy from "@/pages/Privacy";
import Terms from "@/pages/Terms";
import Support from "@/pages/Support";
import PaymentSuccess from "@/pages/PaymentSuccess";
import PaymentCancel from "@/pages/PaymentCancel";
import Download from "@/pages/Download";
import Onboarding from "@/components/Onboarding";
import ErrorBoundary from "@/components/ErrorBoundary";

const TOAST_OPTIONS = {
  style: {
    background: "#0A0A0A",
    border: "1px solid #27272A",
    borderRadius: "0",
    color: "#fff",
    fontFamily: "JetBrains Mono, monospace",
    fontSize: "12px",
  },
};

// Use HashRouter inside a Capacitor native shell — BrowserRouter can hang on
// black screen if the underlying webview's URL doesn't match what React Router
// expects. HashRouter uses `#/...` which works identically across schemes.
function isNativeCapacitor() {
  try { return !!window.Capacitor?.isNativePlatform?.(); } catch { return false; }
}
const Router = isNativeCapacitor() ? HashRouter : BrowserRouter;

function App() {
  return (
    <ErrorBoundary>
      <div className="App">
        <Router>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/garage" element={<Garage />} />
            <Route path="/garage/:id" element={<VehicleDetail />} />
            <Route path="/dash/:id" element={<Dash />} />
            <Route path="/editor" element={<Navigate to="/" replace />} />
            <Route path="/editor/:id" element={<Editor />} />
            <Route path="/simulator" element={<Simulator />} />
            <Route path="/ai" element={<AIBuilder />} />
            <Route path="/compare" element={<Compare />} />
            <Route path="/diag" element={<Diagnostics />} />
            <Route path="/ecu" element={<ECUTools />} />
            <Route path="/pro" element={<Pro />} />
            <Route path="/about" element={<About />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/support" element={<Support />} />
            <Route path="/payment/success" element={<PaymentSuccess />} />
            <Route path="/payment/cancel" element={<PaymentCancel />} />
            <Route path="/download" element={<Download />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <Onboarding />
        </Router>
        <Toaster position="bottom-right" theme="dark" toastOptions={TOAST_OPTIONS} />
      </div>
    </ErrorBoundary>
  );
}

export default App;
