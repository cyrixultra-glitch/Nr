/**
 * Pure-JS port of the backend's `x4_mapper.build_guide` — generates the
 * SCT X4 on-device dial-in guide locally so users can use it in the garage
 * without internet.
 *
 * Source of truth: /app/backend/x4_mapper.py
 *
 * For brevity, only the X4-supported parameters get an explicit menu path;
 * everything else is treated as "preset-locked" (requires SCT Advantage III).
 * This matches how the real X4 menu actually works — it only exposes a
 * handful of dial-in knobs on top of a canned preset.
 */
import { getEngine } from "./simulator";

const X4_MAP = {
  spark_advance_deg: {
    menu_path: "Custom Options → Timing Adjust",
    x4_unit: "° (delta from preset)",
    x4_min: -3, x4_max: 4,
    to_x4: (v) => `${v >= 0 ? "+" : ""}${Math.round(v)}`,
    notes: "Applied on top of the loaded preset (87/91/93). Don't add +4 on 87 octane.",
  },
  idle_timing_deg: {
    menu_path: "Custom Options → Idle Timing",
    x4_unit: "° (absolute)",
    x4_min: 5, x4_max: 14,
    to_x4: (v) => `${Math.round(v)}`,
    notes: "Absolute idle timing. Higher = smoother idle but more knock risk.",
  },
  rev_limiter_rpm: {
    menu_path: "Custom Options → Rev Limiter",
    x4_unit: "RPM (absolute)",
    x4_min: 5500, x4_max: 7200,
    to_x4: (v) => `${Math.round(v)}`,
    notes: "Stock limiter is engine-dependent. Don't raise past redline + 200.",
  },
  fan_on_temp_c: {
    menu_path: "Custom Options → Fan On Temp",
    x4_unit: "°C (absolute)",
    x4_min: 80, x4_max: 105,
    to_x4: (v) => `${Math.round(v)}`,
    notes: "Lower = fan kicks on sooner. Useful for towing in heat.",
  },
  shift_firmness_pct: {
    menu_path: "Custom Options → Trans Shift Firmness",
    x4_unit: "% (delta from preset)",
    x4_min: -20, x4_max: 30,
    to_x4: (v) => `${v >= 0 ? "+" : ""}${Math.round(v)}`,
    notes: "Higher = crisper shifts but harsher feel.",
  },
  speed_limiter_mph: {
    menu_path: "Custom Options → Speed Limiter",
    x4_unit: "MPH (absolute)",
    x4_min: 90, x4_max: 155,
    to_x4: (v) => `${Math.round(v)}`,
    notes: "Tire speed-rating-bound. Don't exceed your tires' S/T/H rating.",
  },
};

// Fallback messages for params the X4 can't directly set.
const FALLBACK = {
  high_load_timing_pct: "Choose 93 Performance preset for max high-load timing; X4 can't fine-tune the table.",
  part_throttle_timing_deg: "Part-throttle timing is baked into the SCT preset. Pick 91/93 Performance for more PT advance.",
  knock_sensitivity_pct: "Knock sensor sensitivity isn't exposed by X4 — load a more conservative preset for better margin.",
  afr_wot_target: "WOT AFR baked into the preset — 87 = ~12.8, 91 = ~12.0, 93 = ~11.6. Choose accordingly.",
  cold_start_enrich_pct: "Cold-start is preset-driven; X4 has no dial.",
  afr_high_boost_enrich_pct: "High-boost AFR enrichment is preset-driven.",
  vvt_intake_deg: "Cam timing is locked to the preset.",
  vvt_exhaust_deg: "Cam timing is locked to the preset.",
  ve_low_rpm_pct: "Low-RPM VE table can't be tweaked on X4 — preset only.",
  ve_high_rpm_pct: "High-RPM VE table can't be tweaked on X4 — preset only.",
  boost_target_psi: "Boost target is locked to the loaded preset (87/91/93). X4 can't move boost target — pick the preset that matches your octane.",
  wastegate_duty_pct: "Wastegate duty is preset-locked.",
  boost_ramp_rate_psi_s: "Boost ramp is preset-locked.",
  overboost_protection_psi: "Overboost cutoff is preset-locked.",
};

function recommendPreset(octane, goal) {
  if (/tow|economy/i.test(goal)) {
    if (octane >= 91) return { preset: "91 Tow", reason: "Tow preset on 91 octane — keeps EGTs and trans temps in check under load." };
    return { preset: "87 Tow", reason: "Tow preset on 87 octane — safest for hauling on cheap gas." };
  }
  if (/perf|race|sport/i.test(goal)) {
    if (octane >= 93) return { preset: "93 Performance", reason: "Most aggressive baked-in timing/boost. Requires 93+ octane fuel only." };
    if (octane >= 91) return { preset: "91 Performance", reason: "Mid-tier performance preset — safe on 91 in cooler weather." };
    return { preset: "87 Performance", reason: "Mild performance preset for 87 octane." };
  }
  if (octane >= 93) return { preset: "93 Performance", reason: "Daily on 93 — best timing/torque blend." };
  if (octane >= 91) return { preset: "91 Performance", reason: "Daily 91 octane mainstream pick." };
  return { preset: "87 Performance", reason: "Daily 87 octane — keep expectations realistic." };
}

export function buildX4Guide(tune) {
  const eng = getEngine(tune.engine_id);
  if (!eng) throw new Error(`Unknown engine ${tune.engine_id}`);
  const preset = recommendPreset(tune.fuel_octane, tune.goal);

  const steps = [];
  const unsupported = [];

  let stepNo = 1;
  for (const [key, target] of Object.entries(tune.params || {})) {
    const spec = eng.params[key];
    if (!spec) continue;
    const stock = spec.stock;
    if (target === stock || target === null || target === undefined) continue;  // unchanged

    const x4 = X4_MAP[key];
    if (x4) {
      const x4Input = x4.to_x4(target, stock);
      const numeric = key === "spark_advance_deg" || key === "shift_firmness_pct" ? target - stock : target;
      const inRange = numeric >= x4.x4_min && numeric <= x4.x4_max;
      steps.push({
        step: stepNo++,
        param_key: key,
        label: spec.label,
        menu_path: x4.menu_path,
        x4_input: x4Input,
        x4_unit: x4.x4_unit,
        stock_value: stock,
        target_value: target,
        unit: spec.unit || "",
        in_range: inRange,
        notes: x4.notes,
      });
    } else {
      unsupported.push({
        param_key: key,
        label: spec.label,
        stock_value: stock,
        target_value: target,
        unit: spec.unit || "",
        reason: FALLBACK[key] || "Not exposed by the X4 menu. Requires SCT Advantage III (custom tuner) to apply.",
      });
    }
  }

  return {
    preset,
    steps,
    unsupported,
    summary: {
      total_changes: steps.length + unsupported.length,
      x4_dial_in_count: steps.length,
      require_advantage_iii_count: unsupported.length,
    },
  };
}

export function x4GuideToText(tune, engine, vehicle, guide) {
  const W = 70;
  const bar = "=".repeat(W);
  const dash = "-".repeat(W);
  const lines = [bar, "SCT X4 — ON-DEVICE TUNE DIAL-IN GUIDE".padStart((W + 36) / 2).padEnd(W), bar, ""];
  lines.push(`  Tune Name   : ${tune.name}`);
  lines.push(`  Engine      : ${engine?.label || tune.engine_id}`);
  lines.push(`  Goal        : ${tune.goal}`);
  lines.push(`  Fuel Octane : ${tune.fuel_octane}`);
  if (vehicle) {
    lines.push(`  Vehicle     : ${vehicle.year} ${vehicle.model} · ${vehicle.name || ""}`);
    lines.push(`  VIN         : ${vehicle.vin}`);
  } else {
    lines.push("  Vehicle     : (no vehicle linked)");
  }
  lines.push("", dash, "STEP 0 — LOAD THE BASE PRESET", dash, "");
  lines.push("  On your X4 main menu:");
  lines.push("    Program Vehicle  →  Pre-Loaded Tunes  →  Select Tune");
  lines.push("");
  lines.push(`  Choose: >>> ${guide.preset.preset} <<<`);
  lines.push("");
  lines.push(`  Why: ${guide.preset.reason}`);
  lines.push("");
  lines.push("  Let the X4 flash the preset (4-8 min). When it says");
  lines.push("  'Programming Successful' → KEY OFF for 30 seconds.", "");
  if (guide.steps.length) {
    lines.push(dash, `X4 DIAL-IN STEPS (${guide.steps.length} adjustments)`, dash, "");
    lines.push("  KEY ON, engine OFF. From the X4 main menu:");
    lines.push("    Program Vehicle → Custom Options", "");
    for (const s of guide.steps) {
      lines.push(`  [${String(s.step).padStart(2)}] ${s.label.toUpperCase()}`);
      lines.push(`       Menu  : ${s.menu_path}`);
      lines.push(`       Set to: ${s.x4_input}     (${s.x4_unit})`);
      lines.push(`       Stock : ${s.stock_value}${s.unit}   →   Target: ${s.target_value}${s.unit}`);
      if (!s.in_range) lines.push("       !  Outside the X4's accepted range — clamp to nearest allowed value.");
      if (s.notes) lines.push(`       Note  : ${s.notes}`);
      lines.push("");
    }
  } else {
    lines.push("  (No X4 dial-in adjustments needed — your tune matches the preset.)", "");
  }
  if (guide.unsupported.length) {
    lines.push(dash, `CAN'T BE SET ON X4 (${guide.unsupported.length} parameters)`, dash, "");
    lines.push("  These changes require a real custom tune file (.cef) from a");
    lines.push("  dealer with SCT Advantage III — the X4 alone can't apply them.", "");
    for (const u of guide.unsupported) {
      lines.push(`  • ${u.label}`);
      lines.push(`      Stock ${u.stock_value}${u.unit}  →  Target ${u.target_value}${u.unit}`);
      lines.push(`      ${u.reason}`, "");
    }
  }
  lines.push(dash, "FINAL STEP — VERIFY", dash, "");
  lines.push("  1. Save & Exit the Custom Options menu — X4 will re-flash (~2 min).");
  lines.push("  2. KEY OFF 30 seconds. Start truck. Listen for unusual sounds.");
  lines.push("  3. Easy drive for 5 miles — watch for CELs, knock, hesitation.");
  lines.push("  4. If anything feels wrong, load the X4 'Return to Stock' option.", "");
  lines.push("  ALWAYS pull a fresh stock backup with your X4 before flashing!", "");
  lines.push(bar);
  lines.push(`  Generated by F150//TUNE   ·   ${guide.steps.length} dial-in / ${guide.unsupported.length} preset-only`);
  lines.push(bar);
  return lines.join("\n");
}
