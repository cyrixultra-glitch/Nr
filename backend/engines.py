"""F150 engine specifications and safe parameter ranges.

These ranges are conservative estimates derived from public tuner forums (SCT, HP Tuners,
5StarTuning, Livernois). Values are approximate baselines for hobbyist tune editing —
they are NOT a substitute for a dyno or a professional calibrator.
"""

ENGINES = {
    "3.5L_ECOBOOST": {
        "id": "3.5L_ECOBOOST",
        "label": "3.5L EcoBoost V6 (Twin-Turbo)",
        "displacement_l": 3.5,
        "aspiration": "twin-turbo",
        "stock_hp": 365,
        "stock_tq": 420,
        "redline_rpm": 6000,
        "params": {
            "spark_advance_deg": {"min": -3, "max": 6, "stock": 0, "safe_max": 4, "unit": "°", "label": "Spark Advance"},
            "boost_target_psi": {"min": 14, "max": 28, "stock": 18, "safe_max": 24, "unit": "psi", "label": "Boost Target"},
            "fuel_trim_pct": {"min": -10, "max": 15, "stock": 0, "safe_max": 10, "unit": "%", "label": "Fuel Trim"},
            "wastegate_duty_pct": {"min": 50, "max": 95, "stock": 75, "safe_max": 90, "unit": "%", "label": "Wastegate Duty"},
            "rev_limiter_rpm": {"min": 5800, "max": 6800, "stock": 6000, "safe_max": 6500, "unit": "RPM", "label": "Rev Limiter"},
            "speed_limiter_mph": {"min": 100, "max": 155, "stock": 109, "safe_max": 150, "unit": "MPH", "label": "Speed Limiter"},
            "shift_firmness_pct": {"min": 0, "max": 100, "stock": 40, "safe_max": 90, "unit": "%", "label": "Shift Firmness"},
            "torque_management_pct": {"min": 0, "max": 100, "stock": 70, "safe_max": 100, "unit": "%", "label": "Torque Management"},
        },
    },
    "2.7L_ECOBOOST": {
        "id": "2.7L_ECOBOOST",
        "label": "2.7L EcoBoost V6 (Twin-Turbo)",
        "displacement_l": 2.7,
        "aspiration": "twin-turbo",
        "stock_hp": 325,
        "stock_tq": 375,
        "redline_rpm": 6250,
        "params": {
            "spark_advance_deg": {"min": -3, "max": 6, "stock": 0, "safe_max": 4, "unit": "°", "label": "Spark Advance"},
            "boost_target_psi": {"min": 12, "max": 25, "stock": 17, "safe_max": 22, "unit": "psi", "label": "Boost Target"},
            "fuel_trim_pct": {"min": -10, "max": 15, "stock": 0, "safe_max": 10, "unit": "%", "label": "Fuel Trim"},
            "wastegate_duty_pct": {"min": 50, "max": 95, "stock": 72, "safe_max": 90, "unit": "%", "label": "Wastegate Duty"},
            "rev_limiter_rpm": {"min": 6000, "max": 7000, "stock": 6250, "safe_max": 6700, "unit": "RPM", "label": "Rev Limiter"},
            "speed_limiter_mph": {"min": 100, "max": 155, "stock": 109, "safe_max": 150, "unit": "MPH", "label": "Speed Limiter"},
            "shift_firmness_pct": {"min": 0, "max": 100, "stock": 40, "safe_max": 90, "unit": "%", "label": "Shift Firmness"},
            "torque_management_pct": {"min": 0, "max": 100, "stock": 70, "safe_max": 100, "unit": "%", "label": "Torque Management"},
        },
    },
    "5.0L_COYOTE": {
        "id": "5.0L_COYOTE",
        "label": "5.0L Coyote V8 (NA)",
        "displacement_l": 5.0,
        "aspiration": "naturally-aspirated",
        "stock_hp": 385,
        "stock_tq": 387,
        "redline_rpm": 6500,
        "params": {
            "spark_advance_deg": {"min": -3, "max": 8, "stock": 0, "safe_max": 6, "unit": "°", "label": "Spark Advance"},
            "boost_target_psi": {"min": 0, "max": 0, "stock": 0, "safe_max": 0, "unit": "psi", "label": "Boost Target (N/A)"},
            "fuel_trim_pct": {"min": -10, "max": 15, "stock": 0, "safe_max": 10, "unit": "%", "label": "Fuel Trim"},
            "wastegate_duty_pct": {"min": 0, "max": 0, "stock": 0, "safe_max": 0, "unit": "%", "label": "Wastegate Duty (N/A)"},
            "rev_limiter_rpm": {"min": 6300, "max": 7200, "stock": 6500, "safe_max": 7000, "unit": "RPM", "label": "Rev Limiter"},
            "speed_limiter_mph": {"min": 100, "max": 165, "stock": 109, "safe_max": 155, "unit": "MPH", "label": "Speed Limiter"},
            "shift_firmness_pct": {"min": 0, "max": 100, "stock": 40, "safe_max": 90, "unit": "%", "label": "Shift Firmness"},
            "torque_management_pct": {"min": 0, "max": 100, "stock": 70, "safe_max": 100, "unit": "%", "label": "Torque Management"},
        },
    },
    "3.5L_NA": {
        "id": "3.5L_NA",
        "label": "3.5L Ti-VCT V6 (NA)",
        "displacement_l": 3.5,
        "aspiration": "naturally-aspirated",
        "stock_hp": 282,
        "stock_tq": 253,
        "redline_rpm": 6500,
        "params": {
            "spark_advance_deg": {"min": -3, "max": 6, "stock": 0, "safe_max": 4, "unit": "°", "label": "Spark Advance"},
            "boost_target_psi": {"min": 0, "max": 0, "stock": 0, "safe_max": 0, "unit": "psi", "label": "Boost Target (N/A)"},
            "fuel_trim_pct": {"min": -10, "max": 12, "stock": 0, "safe_max": 8, "unit": "%", "label": "Fuel Trim"},
            "wastegate_duty_pct": {"min": 0, "max": 0, "stock": 0, "safe_max": 0, "unit": "%", "label": "Wastegate Duty (N/A)"},
            "rev_limiter_rpm": {"min": 6300, "max": 7000, "stock": 6500, "safe_max": 6800, "unit": "RPM", "label": "Rev Limiter"},
            "speed_limiter_mph": {"min": 100, "max": 155, "stock": 109, "safe_max": 145, "unit": "MPH", "label": "Speed Limiter"},
            "shift_firmness_pct": {"min": 0, "max": 100, "stock": 40, "safe_max": 90, "unit": "%", "label": "Shift Firmness"},
            "torque_management_pct": {"min": 0, "max": 100, "stock": 70, "safe_max": 100, "unit": "%", "label": "Torque Management"},
        },
    },
    "5.4L_TRITON": {
        "id": "5.4L_TRITON",
        "label": "5.4L Triton V8 (NA, older)",
        "displacement_l": 5.4,
        "aspiration": "naturally-aspirated",
        "stock_hp": 360,
        "stock_tq": 380,
        "redline_rpm": 5750,
        "params": {
            "spark_advance_deg": {"min": -3, "max": 5, "stock": 0, "safe_max": 3, "unit": "°", "label": "Spark Advance"},
            "boost_target_psi": {"min": 0, "max": 0, "stock": 0, "safe_max": 0, "unit": "psi", "label": "Boost Target (N/A)"},
            "fuel_trim_pct": {"min": -10, "max": 12, "stock": 0, "safe_max": 8, "unit": "%", "label": "Fuel Trim"},
            "wastegate_duty_pct": {"min": 0, "max": 0, "stock": 0, "safe_max": 0, "unit": "%", "label": "Wastegate Duty (N/A)"},
            "rev_limiter_rpm": {"min": 5500, "max": 6200, "stock": 5750, "safe_max": 6000, "unit": "RPM", "label": "Rev Limiter"},
            "speed_limiter_mph": {"min": 100, "max": 150, "stock": 100, "safe_max": 140, "unit": "MPH", "label": "Speed Limiter"},
            "shift_firmness_pct": {"min": 0, "max": 100, "stock": 40, "safe_max": 90, "unit": "%", "label": "Shift Firmness"},
            "torque_management_pct": {"min": 0, "max": 100, "stock": 70, "safe_max": 100, "unit": "%", "label": "Torque Management"},
        },
    },
}


def stock_params(engine_id: str) -> dict:
    eng = ENGINES[engine_id]
    return {k: v["stock"] for k, v in eng["params"].items()}


def estimate_gains(engine_id: str, params: dict, octane: int) -> dict:
    """Rough HP/TQ gain estimator. Heuristic only — not a dyno."""
    eng = ENGINES[engine_id]
    base_hp = eng["stock_hp"]
    base_tq = eng["stock_tq"]

    # Octane multiplier (87 = baseline, higher octane allows more advance/boost benefit)
    octane_factor = {87: 1.0, 89: 1.015, 91: 1.035, 93: 1.05, 100: 1.07}.get(octane, 1.0)

    # Spark advance contribution: +1° ~= +1.2% HP up to safe range
    spark = params.get("spark_advance_deg", 0)
    spark_gain = max(0, min(spark, eng["params"]["spark_advance_deg"]["safe_max"])) * 0.012

    # Boost contribution (turbo only): +1 psi above stock ~= +3.5% HP
    boost = params.get("boost_target_psi", 0)
    stock_boost = eng["params"]["boost_target_psi"]["stock"]
    boost_gain = max(0, (boost - stock_boost)) * 0.035 if eng["aspiration"].endswith("turbo") else 0

    # Fuel trim slight contribution
    fuel = params.get("fuel_trim_pct", 0)
    fuel_gain = max(0, fuel) * 0.003

    # Penalty if exceeds safe ranges
    penalty = 0.0
    for k, v in params.items():
        spec = eng["params"].get(k)
        if not spec:
            continue
        if spec.get("safe_max") and v > spec["safe_max"]:
            penalty += 0.02  # 2% reliability cost per exceeded limit

    total_factor = (1 + spark_gain + boost_gain + fuel_gain) * octane_factor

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
        if not spec:
            continue
        if spec.get("safe_max") and v > spec["safe_max"]:
            warns.append(f"{spec['label']} ({v}{spec['unit']}) exceeds safe limit of {spec['safe_max']}{spec['unit']}")
        if v < spec["min"] or v > spec["max"]:
            warns.append(f"{spec['label']} ({v}{spec['unit']}) is out of hardware range [{spec['min']}, {spec['max']}]")
    if octane < 91 and params.get("spark_advance_deg", 0) > 3:
        warns.append(f"Spark advance >3° on {octane} octane risks detonation. Use 91+ octane.")
    if octane < 93 and params.get("boost_target_psi", 0) > eng["params"]["boost_target_psi"]["stock"] + 4:
        warns.append(f"Boost target high for {octane} octane — knock risk.")
    return warns


def dyno_curve(engine_id: str, params: dict, octane: int) -> list:
    """Return a synthetic HP/TQ vs RPM curve for the dyno graph."""
    eng = ENGINES[engine_id]
    redline = params.get("rev_limiter_rpm", eng["redline_rpm"])
    gains = estimate_gains(engine_id, params, octane)
    peak_hp = gains["estimated_hp"]
    peak_tq = gains["estimated_tq"]
    # Peak HP near 80% of redline, peak TQ around 45% redline
    peak_hp_rpm = redline * 0.82
    peak_tq_rpm = redline * 0.45

    curve = []
    rpm = 1000
    while rpm <= redline:
        # Triangle-shaped curves around peaks
        hp = peak_hp * max(0.15, 1 - abs(rpm - peak_hp_rpm) / (redline * 0.9))
        tq = peak_tq * max(0.4, 1 - abs(rpm - peak_tq_rpm) / (redline * 0.7))
        curve.append({"rpm": rpm, "hp": round(hp, 1), "tq": round(tq, 1)})
        rpm += 500
    return curve
