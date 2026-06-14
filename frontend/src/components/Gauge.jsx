import React from "react";

const ZONE_COLORS = { danger: "#EF4444", warn: "#F59E0B", safe: "#06B6D4" };

function pickZoneColor(inDanger, inWarn) {
  if (inDanger) return ZONE_COLORS.danger;
  if (inWarn) return ZONE_COLORS.warn;
  return ZONE_COLORS.safe;
}

/**
 * Telemetry gauge — circular arc with needle-free fill style.
 * Designed to feel like a digital instrument cluster.
 */
export default function Gauge({
  label,
  value,
  unit = "",
  min = 0,
  max = 100,
  warn = null,
  danger = null,
  size = 160,
  testid,
}) {
  const safeValue = value == null || Number.isNaN(value) ? 0 : value;
  const pct = Math.max(0, Math.min(1, (safeValue - min) / (max - min || 1)));

  const r = size / 2 - 12;
  const cx = size / 2;
  const cy = size / 2;
  const startAngle = -210; // degrees
  const endAngle = 30;
  const sweep = endAngle - startAngle;

  const polar = (a) => {
    const rad = (a * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  };

  const arc = (fromA, toA) => {
    const p1 = polar(fromA);
    const p2 = polar(toA);
    const large = toA - fromA > 180 ? 1 : 0;
    return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${large} 1 ${p2.x} ${p2.y}`;
  };

  const fillEnd = startAngle + sweep * pct;
  const inDanger = danger != null && safeValue >= danger;
  const inWarn = warn != null && safeValue >= warn;
  const color = pickZoneColor(inDanger, inWarn);

  // Tick marks
  const ticks = [];
  const tickCount = 10;
  for (let i = 0; i <= tickCount; i++) {
    const a = startAngle + (sweep * i) / tickCount;
    const inner = polar(a);
    const outer = {
      x: cx + (r + 6) * Math.cos((a * Math.PI) / 180),
      y: cy + (r + 6) * Math.sin((a * Math.PI) / 180),
    };
    ticks.push(<line key={i} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} stroke="#3F3F46" strokeWidth="1.5" />);
  }

  return (
    <div className="relative" data-testid={testid} style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        {/* Track */}
        <path d={arc(startAngle, endAngle)} fill="none" stroke="#1f1f23" strokeWidth="8" strokeLinecap="round" />
        {/* Fill */}
        {pct > 0 && (
          <path d={arc(startAngle, fillEnd)} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
                style={{ transition: "stroke 0.2s ease-out" }} />
        )}
        {ticks}
        {/* Center value */}
        <text x={cx} y={cy - 4} textAnchor="middle" fill="#FFFFFF"
              fontFamily="JetBrains Mono, monospace" fontSize={size * 0.22} fontWeight="700">
          {value == null ? "—" : value}
        </text>
        <text x={cx} y={cy + size * 0.14} textAnchor="middle" fill="#71717A"
              fontFamily="JetBrains Mono, monospace" fontSize={size * 0.08} letterSpacing="0.15em">
          {unit.toUpperCase()}
        </text>
        <text x={cx} y={cy + size * 0.32} textAnchor="middle" fill={color}
              fontFamily="JetBrains Mono, monospace" fontSize={size * 0.07} letterSpacing="0.25em" fontWeight="700">
          {label}
        </text>
      </svg>
    </div>
  );
}

export function MiniReadout({ label, value, unit = "", testid, warn = false }) {
  return (
    <div className="border border-zinc-800 bg-zinc-950 p-3" data-testid={testid}>
      <div className="font-mono-data text-[9px] uppercase tracking-widest text-zinc-500">{label}</div>
      <div className={`font-mono-data text-2xl font-bold mt-1 ${warn ? "text-amber-400" : "text-white"}`}>
        {value ?? "—"}
        <span className="text-zinc-500 text-xs ml-1">{unit}</span>
      </div>
    </div>
  );
}
