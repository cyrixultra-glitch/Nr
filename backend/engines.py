"""F150 / Ford truck engine specs with expanded ECU parameters organized by category.

Categories:
- spark    : ignition timing & knock control
- fuel     : air/fuel ratio, fuel trim, injection
- air      : volumetric efficiency (VE/exhaust flow), VVT, MAF
- boost    : turbo-only — boost target, wastegate, overboost protection
- limiters : rev, speed, line pressure caps
- trans    : transmission shift behaviour
- drive    : drivability — fan temps, pedal map, cold start

Values are conservative public-tuner approximations (SCT, HP Tuners, 5StarTuning,
Livernois, MPT). They are tune *blueprints* — your final tune still needs to be
VIN-locked onto your truck's strategy code via SCT Advantage III or HP Tuners VCM Suite.
"""
from typing import Dict


def _base_params(aspiration: str, redline: int, top_speed: int) -> Dict[str, dict]:
    """Generate the full parameter dict for an engine.

    The same 30-ish ECU adjustables, with safe ranges keyed off engine attributes.
    Turbo-only params (boost_target_psi, wastegate_duty_pct, boost_ramp_rate_psi_s,
    overboost_protection_psi, anti_lag_enable) are zeroed for NA engines.
    """
    is_turbo = "turbo" in aspiration

    p: Dict[str, dict] = {
        # ── SPARK & KNOCK ─────────────────────────────────────────
        "spark_advance_deg": {"min": -3, "max": 8, "stock": 0, "safe_max": 4,
                              "unit": "°", "label": "Spark Advance (global)", "category": "spark"},
        "high_load_timing_pct": {"min": 80, "max": 120, "stock": 100, "safe_max": 110,
                                 "unit": "%", "label": "High-Load Timing Mult", "category": "spark"},
        "part_throttle_timing_deg": {"min": -3, "max": 6, "stock": 0, "safe_max": 4,
                                     "unit": "°", "label": "Part-Throttle Timing", "category": "spark"},
        "knock_sensitivity_pct": {"min": 50, "max": 150, "stock": 100, "safe_max": 130,
                                  "unit": "%", "label": "Knock Sensor Sensitivity", "category": "spark"},
        # NEW: idle / low-rpm timing
        "idle_timing_deg": {"min": -5, "max": 15, "stock": 8, "safe_max": 14,
                            "unit": "°", "label": "Idle Spark Timing", "category": "spark"},
        # NEW: knock retard threshold (degrees of pull allowed before fuel enrichment kicks in)
        "knock_retard_threshold_deg": {"min": 1, "max": 8, "stock": 3, "safe_max": 5,
                                       "unit": "°", "label": "Knock Retard Threshold", "category": "spark"},

        # ── FUEL & AFR ───────────────────────────────────────────
        "fuel_trim_pct": {"min": -10, "max": 15, "stock": 0, "safe_max": 10,
                          "unit": "%", "label": "Fuel Trim (LTFT)", "category": "fuel"},
        "afr_wot_target": {"min": 10.5, "max": 14.0, "stock": 12.5, "safe_max": 13.2,
                           "unit": "AFR", "label": "WOT AFR Target", "category": "fuel"},
        "cold_start_enrich_pct": {"min": 0, "max": 60, "stock": 25, "safe_max": 50,
                                  "unit": "%", "label": "Cold-Start Enrichment", "category": "fuel"},
        "injector_scaling_pct": {"min": 90, "max": 130, "stock": 100, "safe_max": 120,
                                 "unit": "%", "label": "Injector Scaling", "category": "fuel"},
        "e85_blend_pct": {"min": 0, "max": 85, "stock": 0, "safe_max": 50,
                          "unit": "%", "label": "E85 Blend %", "category": "fuel"},
        # NEW: cruise (low-load) AFR target — separate from WOT
        "afr_cruise_target": {"min": 13.5, "max": 16.5, "stock": 14.7, "safe_max": 15.5,
                              "unit": "AFR", "label": "Cruise AFR Target (stoich/lean)", "category": "fuel"},
        # NEW: per-zone AFR enrichment (gives finer fuel control on boosted engines)
        "afr_high_boost_enrich_pct": {"min": 0, "max": 25, "stock": 8, "safe_max": 18,
                                      "unit": "%", "label": "High-Boost AFR Enrichment", "category": "fuel"},
        # NEW: deceleration fuel cutoff (DFCO) RPM — fuel saving on coast
        "dfco_rpm": {"min": 1000, "max": 2500, "stock": 1500, "safe_max": 2200,
                     "unit": "RPM", "label": "DFCO Activation RPM", "category": "fuel"},

        # ── AIR & EXHAUST FLOW ───────────────────────────────────
        "ve_table_threshold_pct": {"min": 80, "max": 130, "stock": 100, "safe_max": 120,
                                   "unit": "%", "label": "Exhaust Flow Efficiency Threshold (VE)",
                                   "category": "air"},
        "vvt_intake_deg": {"min": -10, "max": 25, "stock": 0, "safe_max": 18,
                           "unit": "°", "label": "VVT Intake Cam Angle", "category": "air"},
        "vvt_exhaust_deg": {"min": -10, "max": 25, "stock": 0, "safe_max": 18,
                            "unit": "°", "label": "VVT Exhaust Cam Angle", "category": "air"},
        "maf_scaling_pct": {"min": 85, "max": 120, "stock": 100, "safe_max": 115,
                            "unit": "%", "label": "MAF Sensor Scaling", "category": "air"},
        "throttle_response_pct": {"min": 70, "max": 150, "stock": 100, "safe_max": 140,
                                  "unit": "%", "label": "Throttle Response Curve", "category": "air"},
        # NEW: low-rpm VE (off-idle) — separate zone
        "ve_low_rpm_pct": {"min": 80, "max": 125, "stock": 100, "safe_max": 118,
                           "unit": "%", "label": "Low-RPM VE (off-idle pull)", "category": "air"},
        # NEW: high-rpm VE (top-end breathing)
        "ve_high_rpm_pct": {"min": 80, "max": 130, "stock": 100, "safe_max": 122,
                            "unit": "%", "label": "High-RPM VE (top-end breathing)", "category": "air"},
        # NEW: VVT aggression curve — how quickly cams move under load
        "vvt_aggression_pct": {"min": 50, "max": 150, "stock": 100, "safe_max": 135,
                               "unit": "%", "label": "VVT Aggression / Cam Slew Rate", "category": "air"},

        # ── BOOST CONTROL (turbo) ────────────────────────────────
        "boost_target_psi": {"min": 14, "max": 28, "stock": 18, "safe_max": 24,
                             "unit": "psi", "label": "Boost Target",
                             "category": "boost"} if is_turbo else
                            {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                             "unit": "psi", "label": "Boost Target (N/A)", "category": "boost"},
        "wastegate_duty_pct": {"min": 50, "max": 95, "stock": 75, "safe_max": 90,
                               "unit": "%", "label": "Wastegate Duty",
                               "category": "boost"} if is_turbo else
                              {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                               "unit": "%", "label": "Wastegate Duty (N/A)", "category": "boost"},
        "boost_ramp_rate_psi_s": {"min": 5, "max": 30, "stock": 12, "safe_max": 22,
                                  "unit": "psi/s", "label": "Boost Ramp Rate",
                                  "category": "boost"} if is_turbo else
                                 {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                                  "unit": "psi/s", "label": "Boost Ramp (N/A)", "category": "boost"},
        "overboost_protection_psi": {"min": 20, "max": 35, "stock": 26, "safe_max": 30,
                                     "unit": "psi", "label": "Overboost Cutoff",
                                     "category": "boost"} if is_turbo else
                                    {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                                     "unit": "psi", "label": "Overboost (N/A)", "category": "boost"},

        # ── LIMITERS ─────────────────────────────────────────────
        "rev_limiter_rpm": {"min": int(redline * 0.95), "max": int(redline * 1.1),
                            "stock": redline, "safe_max": int(redline * 1.06),
                            "unit": "RPM", "label": "Rev Limiter", "category": "limiters"},
        "speed_limiter_mph": {"min": 80, "max": top_speed + 20,
                              "stock": min(109, top_speed), "safe_max": top_speed,
                              "unit": "MPH", "label": "Speed Limiter", "category": "limiters"},

        # ── TRANSMISSION ─────────────────────────────────────────
        "shift_firmness_pct": {"min": 0, "max": 100, "stock": 40, "safe_max": 90,
                               "unit": "%", "label": "Shift Firmness", "category": "trans"},
        "torque_management_pct": {"min": 0, "max": 100, "stock": 70, "safe_max": 100,
                                  "unit": "%", "label": "Torque Management", "category": "trans"},
        "tc_lockup_rpm": {"min": 1200, "max": 3000, "stock": 1800, "safe_max": 2600,
                          "unit": "RPM", "label": "TC Lockup RPM", "category": "trans"},
        "line_pressure_pct": {"min": 90, "max": 140, "stock": 100, "safe_max": 130,
                              "unit": "%", "label": "Line Pressure", "category": "trans"},
        "shift_point_wot_rpm": {"min": int(redline * 0.7), "max": redline,
                                "stock": int(redline * 0.85), "safe_max": int(redline * 0.97),
                                "unit": "RPM", "label": "WOT Shift Point", "category": "trans"},

        # ── DRIVABILITY ──────────────────────────────────────────
        "fan_on_temp_f": {"min": 180, "max": 230, "stock": 215, "safe_max": 225,
                          "unit": "°F", "label": "Cooling Fan ON Temp", "category": "drive"},
        "fan_off_temp_f": {"min": 170, "max": 220, "stock": 200, "safe_max": 215,
                           "unit": "°F", "label": "Cooling Fan OFF Temp", "category": "drive"},
        "cold_idle_rpm": {"min": 600, "max": 1400, "stock": 900, "safe_max": 1300,
                          "unit": "RPM", "label": "Cold Idle RPM", "category": "drive"},
        "pedal_map_aggression_pct": {"min": 50, "max": 150, "stock": 100, "safe_max": 140,
                                     "unit": "%", "label": "Pedal Map Aggression", "category": "drive"},
        "anti_lag_enable": {"min": 0, "max": 1, "stock": 0, "safe_max": 1,
                            "unit": "", "label": "Anti-Lag",
                            "category": "drive"} if is_turbo else
                           {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                            "unit": "", "label": "Anti-Lag (N/A)", "category": "drive"},
    }
    return p


def _engine(eid: str, label: str, disp: float, aspiration: str,
            hp: int, tq: int, redline: int, top_speed: int = 130,
            overrides: dict | None = None) -> dict:
    params = _base_params(aspiration, redline, top_speed)
    if overrides:
        for k, patch in overrides.items():
            if k in params:
                params[k].update(patch)
    return {
        "id": eid, "label": label, "displacement_l": disp, "aspiration": aspiration,
        "stock_hp": hp, "stock_tq": tq, "redline_rpm": redline, "params": params,
    }


ENGINES = {
    "3.5L_ECOBOOST": _engine(
        "3.5L_ECOBOOST", "3.5L EcoBoost V6 (Twin-Turbo)", 3.5, "twin-turbo",
        365, 420, 6000, 150,
        overrides={
            "boost_target_psi": {"max": 28, "stock": 18, "safe_max": 24},
        },
    ),
    "2.7L_ECOBOOST": _engine(
        "2.7L_ECOBOOST", "2.7L EcoBoost V6 (Twin-Turbo)", 2.7, "twin-turbo",
        325, 375, 6250, 150,
        overrides={
            "boost_target_psi": {"min": 12, "max": 25, "stock": 17, "safe_max": 22},
        },
    ),
    "5.0L_COYOTE": _engine(
        "5.0L_COYOTE", "5.0L Coyote V8 (NA)", 5.0, "naturally-aspirated",
        385, 387, 6500, 155,
        overrides={"spark_advance_deg": {"max": 8, "safe_max": 6}},
    ),
    "5.0L_COYOTE_GEN3": _engine(
        # Gen 3 (2018-2023) — Port + Direct Injection, higher CR (12:1), revised intake
        "5.0L_COYOTE_GEN3", "5.0L Coyote Gen-3 V8 (Port+DI, NA)", 5.0, "naturally-aspirated",
        460, 420, 7500, 160,
        overrides={
            "spark_advance_deg": {"max": 8, "safe_max": 6},
            "vvt_intake_deg": {"min": -10, "max": 30, "stock": 0, "safe_max": 22},
            "vvt_exhaust_deg": {"min": -10, "max": 30, "stock": 0, "safe_max": 22},
            "ve_high_rpm_pct": {"max": 135, "safe_max": 128},
            "rev_limiter_rpm": {"safe_max": 7700},
            # Port+DI fuel strategy
            "injector_scaling_pct": {"min": 85, "max": 135, "stock": 100, "safe_max": 125,
                                     "label": "Injector Scaling (DI+Port blend)"},
        },
    ),
    "3.5L_NA": _engine(
        "3.5L_NA", "3.5L Ti-VCT V6 (NA)", 3.5, "naturally-aspirated",
        282, 253, 6500, 145,
    ),
    "5.4L_TRITON": _engine(
        "5.4L_TRITON", "5.4L Triton V8 (NA, older)", 5.4, "naturally-aspirated",
        360, 380, 5750, 140,
        overrides={"spark_advance_deg": {"max": 5, "safe_max": 3}},
    ),
    "2.3L_ECOBOOST": _engine(
        "2.3L_ECOBOOST", "2.3L EcoBoost I4 (Ranger / Bronco)", 2.3, "turbo",
        270, 310, 6500, 150,
        overrides={"boost_target_psi": {"min": 14, "max": 26, "stock": 18, "safe_max": 23}},
    ),
    "6.2L_BOSS_V8": _engine(
        "6.2L_BOSS_V8", "6.2L Boss V8 (F250/F350 gas)", 6.2, "naturally-aspirated",
        385, 430, 5800, 125,
    ),
    "7.3L_GODZILLA": _engine(
        # 7.3L Godzilla V8 gas (2020+ Super Duty / F-250/F-350/F-450) — 16 lbs of cast iron
        "7.3L_GODZILLA", "7.3L Godzilla V8 (Super Duty Gas)", 7.3, "naturally-aspirated",
        430, 475, 5500, 110,
        overrides={
            "spark_advance_deg": {"max": 6, "safe_max": 4},
            # Big push-rod motor — high VE response
            "ve_high_rpm_pct": {"max": 135, "safe_max": 128},
            "ve_low_rpm_pct": {"max": 130, "safe_max": 122},
            "line_pressure_pct": {"max": 150, "safe_max": 135,
                                  "label": "Line Pressure (10R140 trans)"},
            # No VVT on this engine
            "vvt_intake_deg": {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                               "label": "VVT Intake (N/A — pushrod)"},
            "vvt_exhaust_deg": {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                                "label": "VVT Exhaust (N/A — pushrod)"},
            "vvt_aggression_pct": {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                                   "label": "VVT Aggression (N/A — pushrod)"},
        },
    ),
    "6.7L_POWERSTROKE": _engine(
        "6.7L_POWERSTROKE", "6.7L Powerstroke Diesel (F250/F350)", 6.7, "turbo-diesel",
        440, 925, 4000, 120,
        overrides={
            "spark_advance_deg": {"min": -5, "max": 8, "stock": 0, "safe_max": 6,
                                  "label": "Injection Timing"},
            "boost_target_psi": {"min": 18, "max": 42, "stock": 28, "safe_max": 38},
            "wastegate_duty_pct": {"min": 50, "max": 100, "stock": 80, "safe_max": 95,
                                   "label": "VGT Vane Duty"},
            "overboost_protection_psi": {"min": 30, "max": 50, "stock": 42, "safe_max": 46},
            "fuel_trim_pct": {"min": -10, "max": 25, "stock": 0, "safe_max": 18,
                              "label": "Fuel Quantity"},
            "afr_wot_target": {"min": 17.0, "max": 24.0, "stock": 19.5, "safe_max": 22.0,
                               "label": "AFR Target (lambda)"},
            "afr_cruise_target": {"min": 22.0, "max": 35.0, "stock": 27.0, "safe_max": 32.0,
                                  "label": "Cruise Lambda (lean)"},
        },
    ),
    "3.0L_POWERSTROKE": _engine(
        # 3.0L Lion Powerstroke V6 turbo-diesel (2018-2021 F-150 / Expedition)
        "3.0L_POWERSTROKE", "3.0L Powerstroke V6 Diesel (F-150)", 3.0, "turbo-diesel",
        250, 440, 4750, 115,
        overrides={
            "spark_advance_deg": {"min": -5, "max": 8, "stock": 0, "safe_max": 5,
                                  "label": "Injection Timing"},
            "boost_target_psi": {"min": 16, "max": 36, "stock": 24, "safe_max": 32},
            "wastegate_duty_pct": {"min": 50, "max": 100, "stock": 80, "safe_max": 92,
                                   "label": "VGT Vane Duty"},
            "overboost_protection_psi": {"min": 28, "max": 42, "stock": 36, "safe_max": 40},
            "fuel_trim_pct": {"min": -10, "max": 22, "stock": 0, "safe_max": 15,
                              "label": "Fuel Quantity"},
            "afr_wot_target": {"min": 17.0, "max": 24.0, "stock": 19.0, "safe_max": 22.0,
                               "label": "AFR Target (lambda)"},
            "afr_cruise_target": {"min": 22.0, "max": 35.0, "stock": 27.0, "safe_max": 32.0,
                                  "label": "Cruise Lambda (lean)"},
            "vvt_intake_deg": {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                               "label": "VVT Intake (N/A — diesel)"},
            "vvt_exhaust_deg": {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                                "label": "VVT Exhaust (N/A — diesel)"},
            "e85_blend_pct": {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                              "label": "E85 (N/A — diesel)"},
        },
    ),
    "5.2L_PREDATOR": _engine(
        # 5.2L Predator V8 (Mustang Shelby GT500) — supercharged
        "5.2L_PREDATOR", "5.2L Predator V8 (Supercharged, GT500)", 5.2, "supercharged",
        760, 625, 7500, 180,
        overrides={
            "spark_advance_deg": {"max": 6, "safe_max": 4},
            # Treat supercharger boost like turbo for the params
            "boost_target_psi": {"min": 8, "max": 18, "stock": 12, "safe_max": 15,
                                 "label": "Supercharger Boost Target"},
            "wastegate_duty_pct": {"min": 0, "max": 100, "stock": 0, "safe_max": 0,
                                   "label": "Wastegate (N/A — SC bypass)"},
            "boost_ramp_rate_psi_s": {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                                      "label": "Boost Ramp (N/A — instant SC)"},
            "overboost_protection_psi": {"min": 14, "max": 22, "stock": 17, "safe_max": 20},
            "rev_limiter_rpm": {"safe_max": 7700},
            "anti_lag_enable": {"min": 0, "max": 0, "stock": 0, "safe_max": 0,
                                "label": "Anti-Lag (N/A — SC)"},
        },
    ),
}


VEHICLE_CATALOG = {
    "F150":    {"label": "Ford F-150",             "years": list(range(2011, 2027)),
                "engines": ["3.5L_ECOBOOST", "2.7L_ECOBOOST", "5.0L_COYOTE", "5.0L_COYOTE_GEN3",
                            "3.5L_NA", "5.4L_TRITON", "3.0L_POWERSTROKE"]},
    "F250":    {"label": "Ford F-250 Super Duty",  "years": list(range(2011, 2027)),
                "engines": ["6.2L_BOSS_V8", "6.7L_POWERSTROKE", "7.3L_GODZILLA", "5.4L_TRITON"]},
    "F350":    {"label": "Ford F-350 Super Duty",  "years": list(range(2011, 2027)),
                "engines": ["6.2L_BOSS_V8", "6.7L_POWERSTROKE", "7.3L_GODZILLA"]},
    "RANGER":  {"label": "Ford Ranger",            "years": list(range(2019, 2027)),
                "engines": ["2.3L_ECOBOOST"]},
    "BRONCO":  {"label": "Ford Bronco",            "years": list(range(2021, 2027)),
                "engines": ["2.3L_ECOBOOST", "2.7L_ECOBOOST"]},
    "MUSTANG": {"label": "Ford Mustang",           "years": list(range(2015, 2027)),
                "engines": ["5.0L_COYOTE", "5.0L_COYOTE_GEN3", "5.2L_PREDATOR", "2.3L_ECOBOOST"]},
}


# ── helpers ─────────────────────────────────────────────────────
def stock_params(engine_id: str) -> dict:
    eng = ENGINES[engine_id]
    return {k: v["stock"] for k, v in eng["params"].items()}


def estimate_gains(engine_id: str, params: dict, octane: int) -> dict:
    """Rough HP/TQ gain estimator. Heuristic only — not a dyno."""
    eng = ENGINES[engine_id]
    base_hp, base_tq = eng["stock_hp"], eng["stock_tq"]

    octane_factor = {87: 1.0, 89: 1.015, 91: 1.035, 93: 1.05, 100: 1.07}.get(octane, 1.0)

    spark = params.get("spark_advance_deg", 0)
    spark_safe = eng["params"]["spark_advance_deg"]["safe_max"]
    spark_gain = max(0, min(spark, spark_safe)) * 0.012

    boost = params.get("boost_target_psi", 0)
    stock_boost = eng["params"]["boost_target_psi"]["stock"]
    is_turbo = "turbo" in eng["aspiration"]
    boost_gain = max(0, (boost - stock_boost)) * 0.035 if is_turbo else 0

    fuel = params.get("fuel_trim_pct", 0)
    fuel_gain = max(0, fuel) * 0.003

    # New: VE / exhaust flow contribution
    ve = params.get("ve_table_threshold_pct", 100)
    ve_gain = max(0, (ve - 100)) * 0.008  # +1% VE ~= +0.8% HP

    # New: low/high RPM VE zones
    ve_low = params.get("ve_low_rpm_pct", 100)
    ve_high = params.get("ve_high_rpm_pct", 100)
    ve_zone_gain = (max(0, (ve_low - 100)) * 0.003 + max(0, (ve_high - 100)) * 0.006)

    # VVT contribution (small)
    vvt_i = params.get("vvt_intake_deg", 0)
    vvt_e = params.get("vvt_exhaust_deg", 0)
    vvt_gain = (max(0, vvt_i) + max(0, vvt_e)) * 0.002
    # VVT aggression curve — sharper response → small TQ-area gain
    vvt_agg = params.get("vvt_aggression_pct", 100)
    vvt_agg_gain = max(0, (vvt_agg - 100)) * 0.001

    # High-load timing multiplier
    hltm = params.get("high_load_timing_pct", 100)
    hltm_gain = max(0, (hltm - 100)) * 0.004

    # Penalty if exceeds safe ranges
    penalty = 0.0
    for k, v in params.items():
        spec = eng["params"].get(k)
        if not spec or spec.get("max") == spec.get("min"):
            continue
        if spec.get("safe_max") and v > spec["safe_max"]:
            penalty += 0.015  # 1.5% reliability cost per exceeded limit

    total_factor = (1 + spark_gain + boost_gain + fuel_gain + ve_gain + ve_zone_gain
                    + vvt_gain + vvt_agg_gain + hltm_gain) * octane_factor

    new_hp = round(base_hp * total_factor, 1)
    new_tq = round(base_tq * total_factor, 1)

    return {
        "estimated_hp": new_hp,
        "estimated_tq": new_tq,
        "hp_gain": round(new_hp - base_hp, 1),
        "tq_gain": round(new_tq - base_tq, 1),
        "stock_hp": base_hp,
        "stock_tq": base_tq,
        "reliability_penalty_pct": round(penalty * 100, 1),
        "warnings": _warnings(engine_id, params, octane),
    }


def _warnings(engine_id: str, params: dict, octane: int) -> list:
    eng = ENGINES[engine_id]
    warns = []
    for k, v in params.items():
        spec = eng["params"].get(k)
        if not spec or spec.get("max") == spec.get("min"):
            continue
        if spec.get("safe_max") and v > spec["safe_max"]:
            warns.append(
                f"{spec['label']} ({v}{spec['unit']}) exceeds safe limit of {spec['safe_max']}{spec['unit']}"
            )
        if v < spec["min"] or v > spec["max"]:
            warns.append(
                f"{spec['label']} ({v}{spec['unit']}) is outside hardware range [{spec['min']}, {spec['max']}]"
            )
    if octane < 91 and params.get("spark_advance_deg", 0) > 3:
        warns.append(f"Spark advance >3° on {octane} octane — detonation risk. Use 91+ octane.")
    if octane < 91 and params.get("idle_timing_deg", 8) > 12:
        warns.append(f"Idle timing >12° on {octane} octane — pinging at idle likely. Use 91+ octane.")
    if octane < 93 and params.get("boost_target_psi", 0) > eng["params"]["boost_target_psi"]["stock"] + 4:
        warns.append(f"Boost target high for {octane} octane — knock risk.")
    if params.get("afr_wot_target", 12.5) > 13.0 and "turbo" in eng["aspiration"]:
        warns.append("Lean WOT AFR on a turbocharged engine — high risk of detonation and piston damage.")
    return warns


def dyno_curve(engine_id: str, params: dict, octane: int) -> list:
    eng = ENGINES[engine_id]
    redline = params.get("rev_limiter_rpm", eng["redline_rpm"])
    gains = estimate_gains(engine_id, params, octane)
    peak_hp, peak_tq = gains["estimated_hp"], gains["estimated_tq"]
    peak_hp_rpm = redline * 0.82
    peak_tq_rpm = redline * 0.45

    curve, rpm = [], 1000
    while rpm <= redline:
        hp = peak_hp * max(0.15, 1 - abs(rpm - peak_hp_rpm) / (redline * 0.9))
        tq = peak_tq * max(0.40, 1 - abs(rpm - peak_tq_rpm) / (redline * 0.7))
        curve.append({"rpm": rpm, "hp": round(hp, 1), "tq": round(tq, 1)})
        rpm += 500
    return curve
