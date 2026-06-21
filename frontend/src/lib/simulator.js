/**
 * Pure-JS port of the backend's `engines.estimate_gains` + `dyno_curve`.
 * Lets the Simulator and Tune Builder work fully offline.
 *
 * Source of truth: /app/backend/engines.py
 * Bundled engine specs: /app/frontend/src/data/engines.json
 */
import ENGINES from "../data/engines.json";

const OCTANE_FACTOR = { 87: 1.0, 89: 1.015, 91: 1.035, 93: 1.05, 100: 1.07 };
const num = (v, d = 0) => (typeof v === "number" && !Number.isNaN(v) ? v : d);

export function getEngine(id) {
  return ENGINES.find((e) => e.id === id) || null;
}

export function listEngines() {
  return ENGINES;
}

export function stockParams(engineId) {
  const eng = getEngine(engineId);
  if (!eng) return {};
  const out = {};
  for (const [k, v] of Object.entries(eng.params)) out[k] = v.stock;
  return out;
}

function warningsFor(engineId, params, octane) {
  const eng = getEngine(engineId);
  if (!eng) return [];
  const warns = [];
  for (const [k, v] of Object.entries(params)) {
    const spec = eng.params[k];
    if (!spec || spec.max === spec.min) continue;
    if (spec.safe_max != null && v > spec.safe_max) {
      warns.push(`${spec.label} (${v}${spec.unit}) exceeds safe limit of ${spec.safe_max}${spec.unit}`);
    }
    if (v < spec.min || v > spec.max) {
      warns.push(`${spec.label} (${v}${spec.unit}) is outside hardware range [${spec.min}, ${spec.max}]`);
    }
  }
  if (octane < 91 && num(params.spark_advance_deg) > 3) {
    warns.push(`Spark advance >3° on ${octane} octane — detonation risk. Use 91+ octane.`);
  }
  if (octane < 91 && num(params.idle_timing_deg, 8) > 12) {
    warns.push(`Idle timing >12° on ${octane} octane — pinging at idle likely. Use 91+ octane.`);
  }
  const stockBoost = eng.params.boost_target_psi?.stock ?? 0;
  if (octane < 93 && num(params.boost_target_psi) > stockBoost + 4) {
    warns.push(`Boost target high for ${octane} octane — knock risk.`);
  }
  if (num(params.afr_wot_target, 12.5) > 13.0 && /turbo/.test(eng.aspiration)) {
    warns.push("Lean WOT AFR on a turbocharged engine — high risk of detonation and piston damage.");
  }
  return warns;
}

export function estimateGains(engineId, params, octane) {
  const eng = getEngine(engineId);
  if (!eng) throw new Error(`Unknown engine ${engineId}`);
  const baseHp = eng.stock_hp, baseTq = eng.stock_tq;
  const octFactor = OCTANE_FACTOR[octane] ?? 1.0;

  const spark = num(params.spark_advance_deg);
  const sparkSafe = eng.params.spark_advance_deg?.safe_max ?? 4;
  const sparkGain = Math.max(0, Math.min(spark, sparkSafe)) * 0.012;

  const boost = num(params.boost_target_psi);
  const stockBoost = eng.params.boost_target_psi?.stock ?? 0;
  const isTurbo = /turbo/.test(eng.aspiration);
  const boostGain = isTurbo ? Math.max(0, boost - stockBoost) * 0.035 : 0;

  const fuelGain = Math.max(0, num(params.fuel_trim_pct)) * 0.003;
  const veGain = Math.max(0, num(params.ve_table_threshold_pct, 100) - 100) * 0.008;
  const veLow = Math.max(0, num(params.ve_low_rpm_pct, 100) - 100) * 0.003;
  const veHigh = Math.max(0, num(params.ve_high_rpm_pct, 100) - 100) * 0.006;
  const vvtGain = (Math.max(0, num(params.vvt_intake_deg)) + Math.max(0, num(params.vvt_exhaust_deg))) * 0.002;
  const vvtAgg = Math.max(0, num(params.vvt_aggression_pct, 100) - 100) * 0.001;
  const hltm = Math.max(0, num(params.high_load_timing_pct, 100) - 100) * 0.004;

  let penalty = 0;
  for (const [k, v] of Object.entries(params)) {
    const spec = eng.params[k];
    if (!spec || spec.max === spec.min) continue;
    if (spec.safe_max != null && v > spec.safe_max) penalty += 0.015;
  }

  const totalFactor =
    (1 + sparkGain + boostGain + fuelGain + veGain + veLow + veHigh + vvtGain + vvtAgg + hltm) * octFactor;

  const newHp = Math.round(baseHp * totalFactor * 10) / 10;
  const newTq = Math.round(baseTq * totalFactor * 10) / 10;

  return {
    estimated_hp: newHp,
    estimated_tq: newTq,
    hp_gain: Math.round((newHp - baseHp) * 10) / 10,
    tq_gain: Math.round((newTq - baseTq) * 10) / 10,
    stock_hp: baseHp,
    stock_tq: baseTq,
    reliability_penalty_pct: Math.round(penalty * 100 * 10) / 10,
    warnings: warningsFor(engineId, params, octane),
  };
}

export function dynoCurve(engineId, params, octane) {
  const eng = getEngine(engineId);
  if (!eng) throw new Error(`Unknown engine ${engineId}`);
  const redline = num(params.rev_limiter_rpm, eng.redline_rpm);
  const gains = estimateGains(engineId, params, octane);
  const peakHp = gains.estimated_hp, peakTq = gains.estimated_tq;
  const peakHpRpm = redline * 0.82;
  const peakTqRpm = redline * 0.45;
  const curve = [];
  for (let rpm = 1000; rpm <= redline; rpm += 500) {
    const hp = peakHp * Math.max(0.15, 1 - Math.abs(rpm - peakHpRpm) / (redline * 0.9));
    const tq = peakTq * Math.max(0.40, 1 - Math.abs(rpm - peakTqRpm) / (redline * 0.7));
    curve.push({ rpm, hp: Math.round(hp * 10) / 10, tq: Math.round(tq * 10) / 10 });
  }
  return curve;
}

export function simulate({ engine_id, params, fuel_octane }) {
  return {
    gains: estimateGains(engine_id, params, fuel_octane),
    curve: dynoCurve(engine_id, params, fuel_octane),
  };
}
