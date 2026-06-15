import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "sonner";
import Dashboard from "@/pages/Dashboard";
import Editor from "@/pages/Editor";
import Simulator from "@/pages/Simulator";
import AIBuilder from "@/pages/AIBuilder";
import Compare from "@/pages/Compare";
import Garage from "@/pages/Garage";
import VehicleDetail from "@/pages/VehicleDetail";
import Dash from "@/pages/Dash";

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

function App() {
  return (
    <div className="App">
      <BrowserRouter>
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
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      <Toaster position="bottom-right" theme="dark" toastOptions={TOAST_OPTIONS} />
    </div>
  );
}

export default App;
