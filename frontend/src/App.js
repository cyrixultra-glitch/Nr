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
        </Routes>
      </BrowserRouter>
      <Toaster
        position="bottom-right"
        theme="dark"
        toastOptions={{
          style: {
            background: "#0A0A0A",
            border: "1px solid #27272A",
            borderRadius: "0",
            color: "#fff",
            fontFamily: "JetBrains Mono, monospace",
            fontSize: "12px",
          },
        }}
      />
    </div>
  );
}

export default App;
