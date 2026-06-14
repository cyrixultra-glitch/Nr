import React, { useMemo } from "react";
import * as Slider from "@radix-ui/react-slider";

const VALUE_TEXT = { danger: "text-red-400", warn: "text-amber-400", safe: "text-emerald-400" };
const THUMB_COLOR = {
  danger: "border-red-500 bg-red-500",
  warn: "border-amber-400 bg-amber-400",
  safe: "border-cyan-400 bg-cyan-400",
};

function pickZone(isDanger, isWarn) {
  if (isDanger) return "danger";
  if (isWarn) return "warn";
  return "safe";
}

/**
 * ParamSlider — telemetry-style parameter editor.
 * spec: { min, max, stock, safe_max, unit, label }
 * value: current numeric value
 * onChange: (v) => void
 */
export default function ParamSlider({ name, spec, value, onChange }) {
  const sliderValue = useMemo(() => [value], [value]);
  if (spec.min === spec.max) {
    // Disabled / N/A param (e.g. boost on NA engine)
    return (
      <div className="border border-zinc-800 bg-zinc-950/60 p-4" data-testid={`param-${name}-disabled`}>
        <div className="flex items-center justify-between mb-1">
          <span className="font-mono-data text-[11px] uppercase tracking-widest text-zinc-600">
            {spec.label}
          </span>
          <span className="font-mono-data text-xs text-zinc-700">N/A</span>
        </div>
        <div className="h-1.5 bg-zinc-900" />
      </div>
    );
  }

  const range = spec.max - spec.min;
  const safeStart = ((spec.stock - spec.min) / range) * 100;
  const safeEnd = ((spec.safe_max - spec.min) / range) * 100;

  const isWarn = value > spec.safe_max && value <= spec.max;
  const isDanger = value > spec.max || value < spec.min;
  const zone = pickZone(isDanger, isWarn);
  const valueColor = VALUE_TEXT[zone];
  const thumbColor = THUMB_COLOR[zone];

  const stepGuess = Number.isInteger(spec.stock) && Number.isInteger(spec.min) && Number.isInteger(spec.max) ? 1 : 0.1;

  return (
    <div className="border border-zinc-800 bg-zinc-950 p-4 hover:border-zinc-700 transition-colors" data-testid={`param-${name}`}>
      <div className="flex items-center justify-between mb-3">
        <span className="font-mono-data text-[11px] uppercase tracking-widest text-zinc-400">
          {spec.label}
        </span>
        <div className="flex items-baseline gap-2">
          <input
            type="number"
            data-testid={`param-${name}-input`}
            className={`bg-transparent w-20 text-right font-mono-data text-lg font-bold ${valueColor} border-b border-zinc-800 focus:border-cyan-400 focus:outline-none`}
            value={value}
            step={stepGuess}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (!Number.isNaN(v)) onChange(v);
            }}
          />
          <span className="font-mono-data text-xs text-zinc-500">{spec.unit}</span>
        </div>
      </div>

      <div className="relative">
        {/* Zone bar background */}
        <div className="absolute inset-0 h-1.5 top-2 flex">
          <div className="bg-zinc-900" style={{ width: `${safeStart}%` }} />
          <div className="bg-emerald-500/40" style={{ width: `${safeEnd - safeStart}%` }} />
          <div className="bg-amber-500/30" style={{ width: `${100 - safeEnd}%` }} />
        </div>

        <Slider.Root
          className="relative flex h-5 items-center w-full select-none touch-none"
          min={spec.min}
          max={spec.max}
          step={stepGuess}
          value={sliderValue}
          onValueChange={(v) => onChange(v[0])}
          data-testid={`param-${name}-slider`}
        >
          <Slider.Track className="relative h-1.5 grow bg-transparent" />
          <Slider.Thumb
            className={`block h-4 w-4 border-2 ${thumbColor} focus:outline-none focus:ring-2 focus:ring-cyan-400/40`}
          />
        </Slider.Root>
      </div>

      <div className="flex justify-between mt-2 font-mono-data text-[10px] text-zinc-600">
        <span>MIN {spec.min}</span>
        <span>STOCK {spec.stock}</span>
        <span>SAFE {spec.safe_max}</span>
        <span>MAX {spec.max}</span>
      </div>
    </div>
  );
}
