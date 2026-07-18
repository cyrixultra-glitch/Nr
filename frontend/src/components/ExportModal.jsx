import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../components/ui/dialog";
import { Button } from "../components/ui/button";
import { Download, FileJson, FileSpreadsheet, FileCode, ShieldCheck, ShieldAlert, Truck, AlertTriangle, Smartphone, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { triggerDownload } from "../lib/download";
import X4GuideModal from "./X4GuideModal";

export default function ExportModal({ open, onOpenChange, tune }) {
  const [vehicle, setVehicle] = useState(null);
  const [x4Open, setX4Open] = useState(false);

  useEffect(() => {
    if (open && tune?.vehicle_id) {
      api.getVehicle(tune.vehicle_id).then(setVehicle).catch(() => setVehicle(null));
    } else {
      setVehicle(null);
    }
  }, [open, tune?.vehicle_id]);

  if (!tune) return null;
  const formats = [
    { fmt: "json", label: "JSON", icon: FileJson, desc: "Universal — import via SCT Advantage III or HP Tuners Editor" },
    { fmt: "csv", label: "CSV", icon: FileSpreadsheet, desc: "Spreadsheet-friendly parameter dump" },
    { fmt: "xml", label: "XML", icon: FileCode, desc: "SCT-compatible structured tune file" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#0F0F10] border border-zinc-800 rounded-none max-w-md" data-testid="export-modal">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl tracking-tight">EXPORT FOR TUNER</DialogTitle>
          <DialogDescription className="text-zinc-500 font-mono-data text-xs uppercase tracking-widest">
            {tune.name} · {tune.engine_id}
          </DialogDescription>
        </DialogHeader>

        {/* What this file actually is — be explicit */}
        <div className="border border-amber-900 bg-amber-950/30 p-3 flex items-start gap-3 text-xs" data-testid="export-disclaimer">
          <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="font-mono-data text-zinc-300 leading-relaxed">
            <strong className="text-amber-400 uppercase tracking-widest text-[10px]">NOT_A_FLASHABLE_CEF</strong> —
            this is a parameter blueprint. Send it to a custom tuner (5StarTuning, Livernois, MPT, Brenspeed) along
            with your stock pull. They compile the actual `.cef` in SCT Advantage III and email it back.
          </div>
        </div>

        {/* VIN lock status */}
        {vehicle ? (
          <div className="border border-emerald-900 bg-emerald-950/30 p-3 flex items-start gap-3" data-testid="export-vin-ok">
            <ShieldCheck className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
            <div className="font-mono-data text-xs">
              <div className="text-emerald-400 uppercase tracking-widest text-[10px]">VIN_LOCKED</div>
              <div className="text-white break-all mt-1 flex items-center gap-2">
                <Truck className="w-3 h-3" /> {vehicle.vin}
              </div>
              <div className="text-zinc-500 mt-0.5">{vehicle.year} {vehicle.model} · {vehicle.name}</div>
            </div>
          </div>
        ) : (
          <div className="border border-amber-900 bg-amber-950/30 p-3 flex items-start gap-3" data-testid="export-vin-missing">
            <ShieldAlert className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="font-mono-data text-xs flex-1">
              <div className="text-amber-400 uppercase tracking-widest text-[10px]">NO_VIN_LINKED</div>
              <div className="text-zinc-300 mt-1">
                This tune isn&apos;t linked to a vehicle. Your SCT X4 / HP Tuners workflow needs the VIN baked into the strategy.
              </div>
              <Link to="/garage" className="text-amber-300 hover:text-white underline mt-1 inline-block">→ Register a vehicle in Garage</Link>
            </div>
          </div>
        )}

        <div className="space-y-2 mt-2">
          <button
            data-testid="open-x4-guide"
            onClick={() => setX4Open(true)}
            className="w-full flex items-center justify-between gap-3 border border-cyan-400 bg-cyan-950/30 hover:bg-cyan-900/40 p-4 transition-colors group text-left"
          >
            <div className="flex items-center gap-3">
              <Smartphone className="w-5 h-5 text-cyan-400" />
              <div>
                <div className="font-mono-data uppercase text-sm tracking-wider text-cyan-300 flex items-center gap-2">
                  X4 ON-DEVICE GUIDE
                  <span className="bg-cyan-400 text-black px-1.5 py-0.5 text-[9px] font-bold tracking-widest rounded-sm">FREE</span>
                </div>
                <div className="text-xs text-zinc-400">Dial in this tune on your X4 — no custom tuner needed</div>
              </div>
            </div>
            <Sparkles className="w-4 h-4 text-cyan-400 group-hover:text-white" />
          </button>

          <div className="font-mono-data text-[10px] uppercase tracking-widest text-zinc-600 pt-3 pb-1">
            // OR EXPORT BLUEPRINT FOR A CUSTOM TUNER
          </div>

          {formats.map((f) => {
            const Icon = f.icon;
            return (
              <button
                key={f.fmt}
                type="button"
                onClick={() => triggerDownload(api.exportUrl(tune.id, f.fmt), `${(tune.name || "tune").replace(/\s+/g, "_")}.${f.fmt}`)}
                data-testid={`export-${f.fmt}`}
                className="w-full text-left flex items-center justify-between gap-3 border border-zinc-800 hover:border-cyan-400 bg-zinc-950 p-4 transition-colors group"
              >
                <div className="flex items-center gap-3">
                  <Icon className="w-5 h-5 text-cyan-400" />
                  <div>
                    <div className="font-mono-data uppercase text-sm tracking-wider">{f.label}</div>
                    <div className="text-xs text-zinc-500">{f.desc}</div>
                  </div>
                </div>
                <Download className="w-4 h-4 text-zinc-600 group-hover:text-cyan-400" />
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-zinc-600 mt-3 font-mono-data leading-relaxed">
          NOTE — actual ECU flashing requires SCT X4, HP Tuners MPVI, or equivalent OBD-II hardware.
          This file is your tune blueprint to import into that tool.
        </p>
      </DialogContent>
      <X4GuideModal open={x4Open} onOpenChange={setX4Open} tune={tune} />
    </Dialog>
  );
}
