import React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../components/ui/dialog";
import { Button } from "../components/ui/button";
import { Download, FileJson, FileSpreadsheet, FileCode } from "lucide-react";
import { api } from "../lib/api";

export default function ExportModal({ open, onOpenChange, tune }) {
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
          <DialogTitle className="font-display text-2xl tracking-tight">EXPORT_TUNE</DialogTitle>
          <DialogDescription className="text-zinc-500 font-mono-data text-xs uppercase tracking-widest">
            {tune.name} · {tune.engine_id}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 mt-2">
          {formats.map((f) => {
            const Icon = f.icon;
            return (
              <a
                key={f.fmt}
                href={api.exportUrl(tune.id, f.fmt)}
                download
                data-testid={`export-${f.fmt}`}
                className="flex items-center justify-between gap-3 border border-zinc-800 hover:border-cyan-400 bg-zinc-950 p-4 transition-colors group"
              >
                <div className="flex items-center gap-3">
                  <Icon className="w-5 h-5 text-cyan-400" />
                  <div>
                    <div className="font-mono-data uppercase text-sm tracking-wider">{f.label}</div>
                    <div className="text-xs text-zinc-500">{f.desc}</div>
                  </div>
                </div>
                <Download className="w-4 h-4 text-zinc-600 group-hover:text-cyan-400" />
              </a>
            );
          })}
        </div>
        <p className="text-[11px] text-zinc-600 mt-3 font-mono-data leading-relaxed">
          NOTE — actual ECU flashing requires SCT X4, HP Tuners MPVI, or equivalent OBD-II hardware.
          This file is your tune blueprint to import into that tool.
        </p>
      </DialogContent>
    </Dialog>
  );
}
