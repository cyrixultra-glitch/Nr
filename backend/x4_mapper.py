"""SCT X4 On-Device Adjustment Mapper.

Translates a tune's parameter blueprint into the actual button-presses
on the SCT X4's `Custom Options` menu — so the owner can dial in their
tune WITHOUT paying a custom tuner for a `.cef` file.

The X4 (when married to a vehicle and loaded with a stock SCT preset:
87 / 91 / 93 Performance) exposes a limited subset of ECU adjustables
via its on-device LCD menu. The menus differ slightly between F150
model years and engine families, so this mapper produces conservative,
widely-applicable instructions.

If a tune parameter cannot be set on the X4 directly, it's flagged as
`require_advantage_iii` so the owner knows they'd need a paid tuner
(SCT Advantage III dealer) for that specific change.

Source for menu structure — SCT X4 User Manual & community guides
(PerformanceAutosport, F150Forum, EcoBoostPerformance).
"""
from typing import Dict, List, Any


# Each entry maps a tune param-key to an X4 menu item.
#
#   menu_path:   the breadcrumb you tap on the X4 device
#   x4_unit:     unit the X4 actually accepts (sometimes deltas, sometimes absolute)
#   to_x4(val, stock): function that converts our absolute param value into
#                      what you type into the X4 (e.g. timing is expressed as
#                      "+2" relative to the canned preset, not absolute degrees)
#   in_range(val, stock, x4_min, x4_max): whether the dialled value is within the X4's allowed range
#   notes:       short caveat to show the user
X4_PARAM_MAP: Dict[str, Dict[str, Any]] = {
    # ── SPARK ────────────────────────────────────────────────
    "spark_advance_deg": {
        "menu_path": "Custom Options → Timing Adjust",
        "x4_unit": "° (delta from preset)",
        "x4_min": -3,
        "x4_max": 4,
        "to_x4": lambda v, _stock: f"{'+' if v >= 0 else ''}{int(round(v))}",
        "supported": True,
        "notes": "Applied on top of the loaded preset (87/91/93). Don't add +4 on 87 octane.",
    },
    "high_load_timing_pct": {
        "supported": False,
        "fallback_hint": "Choose 93 Performance preset for max high-load timing; X4 can't fine-tune the table.",
    },
    "part_throttle_timing_deg": {
        "supported": False,
        "fallback_hint": "Part-throttle timing is baked into the SCT preset. Pick 91/93 Performance for more PT advance.",
    },
    "knock_sensitivity_pct": {
        "supported": False,
        "fallback_hint": "Knock sensor sensitivity isn't exposed by X4 — load a more conservative preset (e.g. 91 Tow) for better margin.",
    },

    # ── FUEL ─────────────────────────────────────────────────
    "fuel_trim_pct": {
        "supported": False,
        "fallback_hint": "LTFT is closed-loop on stock ECUs — X4 won't expose it. Datalog + custom tuner if you need this.",
    },
    "afr_wot_target": {
        "supported": False,
        "fallback_hint": "WOT AFR baked into the preset — 87 = ~12.8, 91 = ~12.0, 93 = ~11.6. Choose accordingly.",
    },
    "cold_start_enrich_pct": {
        "supported": False,
        "fallback_hint": "Cold-start is preset-driven; X4 has no dial.",
    },
    "injector_scaling_pct": {
        "supported": False,
        "fallback_hint": "Injector scaling is for upgraded injectors — that requires Advantage III + custom file.",
    },
    "e85_blend_pct": {
        "supported": False,
        "fallback_hint": "E85 blend support requires a flex-fuel custom tune from a dealer.",
    },
    "afr_cruise_target": {
        "supported": False,
        "fallback_hint": "Cruise AFR is closed-loop on stock ECUs — X4 doesn't expose it.",
    },
    "afr_high_boost_enrich_pct": {
        "supported": False,
        "fallback_hint": "High-boost AFR enrichment is preset-driven (87/91/93 tunes already enrich differently).",
    },
    "dfco_rpm": {
        "supported": False,
        "fallback_hint": "DFCO threshold isn't exposed via X4 menu.",
    },

    # ── AIR ──────────────────────────────────────────────────
    "ve_table_threshold_pct": {
        "supported": False,
        "fallback_hint": "VE table tweaks are out of reach on X4 — load 93 Performance for the most aggressive baked-in VE.",
    },
    "vvt_intake_deg": {
        "supported": False,
        "fallback_hint": "Cam timing is locked to the preset.",
    },
    "vvt_exhaust_deg": {"supported": False, "fallback_hint": "Cam timing is locked to the preset."},
    "ve_low_rpm_pct": {
        "supported": False,
        "fallback_hint": "Low-RPM VE table can't be tweaked on X4 — preset only.",
    },
    "ve_high_rpm_pct": {
        "supported": False,
        "fallback_hint": "High-RPM VE table can't be tweaked on X4 — load 93 Performance for the most aggressive top-end.",
    },
    "vvt_aggression_pct": {
        "supported": False,
        "fallback_hint": "VVT slew rate isn't exposed by X4.",
    },
    "maf_scaling_pct": {
        "supported": False,
        "fallback_hint": "MAF scaling is for CAI/upgraded MAF housings — needs custom tune.",
    },
    "throttle_response_pct": {
        "menu_path": "Custom Options → Throttle Booster (newer X4 firmware)",
        "x4_unit": "level (1-5)",
        "x4_min": 1,
        "x4_max": 5,
        # 100% = level 3, scale linearly
        "to_x4": lambda v, _stock: f"Level {max(1, min(5, round(((v - 70) / 80) * 4 + 1)))}",
        "to_x4_numeric": lambda v, _stock: max(1, min(5, round(((v - 70) / 80) * 4 + 1))),
        "supported": True,
        "notes": "Only available on X4 firmware ≥ 4.4. Older units skip this — pedal commander does it externally.",
    },

    # ── BOOST ────────────────────────────────────────────────
    "boost_target_psi": {
        "supported": False,
        "fallback_hint": "Boost target is locked to the loaded preset (87/91/93). X4 can't move boost target — pick the preset that matches your octane.",
    },
    "wastegate_duty_pct": {"supported": False, "fallback_hint": "Wastegate duty is preset-locked."},
    "boost_ramp_rate_psi_s": {"supported": False, "fallback_hint": "Boost ramp is preset-locked."},
    "overboost_protection_psi": {"supported": False, "fallback_hint": "Overboost cutoff is preset-locked."},

    # ── LIMITERS ────────────────────────────────────────────
    "rev_limiter_rpm": {
        "menu_path": "Custom Options → Rev Limiter",
        "x4_unit": "RPM (absolute)",
        "x4_min": 5000,
        "x4_max": 7200,
        "to_x4": lambda v, _stock: f"{int(round(v / 50) * 50)} RPM",
        "supported": True,
        "notes": "X4 typically allows +/-500 RPM from stock in 100 RPM increments.",
    },
    "speed_limiter_mph": {
        "menu_path": "Custom Options → Top Speed Limiter",
        "x4_unit": "MPH (absolute)",
        "x4_min": 90,
        "x4_max": 180,
        "to_x4": lambda v, _stock: f"{int(round(v / 5) * 5)} MPH",
        "supported": True,
        "notes": "Required for tire upgrades. Check your tire's load/speed rating before raising it.",
    },

    # ── TRANSMISSION ────────────────────────────────────────
    "shift_firmness_pct": {
        "menu_path": "Custom Options → WOT Shift Firmness",
        "x4_unit": "% (0-100)",
        "x4_min": 0,
        "x4_max": 100,
        "to_x4": lambda v, _stock: f"{int(round(v / 5) * 5)}%",
        "supported": True,
        "notes": "Applied at WOT only. 60-80% is the sweet spot for towing.",
    },
    "torque_management_pct": {
        "menu_path": "Custom Options → Torque Management",
        "x4_unit": "% reduction (0=none, 100=stock)",
        "x4_min": 0,
        "x4_max": 100,
        "to_x4": lambda v, _stock: f"{int(round(v / 5) * 5)}%",
        "supported": True,
        "notes": "100 = stock cut. Lower = more linear pull (harder on the trans).",
    },
    "tc_lockup_rpm": {
        "menu_path": "Custom Options → TC Lockup RPM",
        "x4_unit": "RPM",
        "x4_min": 1200,
        "x4_max": 3000,
        "to_x4": lambda v, _stock: f"{int(round(v / 50) * 50)} RPM",
        "supported": True,
        "notes": "Lower = better MPG; higher = harder shifts.",
    },
    "line_pressure_pct": {
        "supported": False,
        "fallback_hint": "Line pressure isn't exposed via X4 — needs Advantage III or HP Tuners.",
    },
    "shift_point_wot_rpm": {
        "menu_path": "Custom Options → WOT Shift Point",
        "x4_unit": "RPM",
        "x4_min": 4500,
        "x4_max": 6800,
        "to_x4": lambda v, _stock: f"{int(round(v / 50) * 50)} RPM",
        "supported": True,
        "notes": "Per-gear adjustment on newer X4 firmware; older units apply globally.",
    },

    # ── DRIVABILITY ─────────────────────────────────────────
    "fan_on_temp_f": {
        "menu_path": "Custom Options → Cooling Fan ON Temp",
        "x4_unit": "°F",
        "x4_min": 180,
        "x4_max": 220,
        "to_x4": lambda v, _stock: f"{int(round(v))} °F",
        "supported": True,
        "notes": "Lower = fan runs more (better for towing); higher = quieter.",
    },
    "fan_off_temp_f": {
        "menu_path": "Custom Options → Cooling Fan OFF Temp",
        "x4_unit": "°F",
        "x4_min": 170,
        "x4_max": 215,
        "to_x4": lambda v, _stock: f"{int(round(v))} °F",
        "supported": True,
        "notes": "Must be ≥ 5°F below Fan ON temp or X4 will reject the value.",
    },
    "cold_idle_rpm": {
        "menu_path": "Custom Options → Cold Idle RPM",
        "x4_unit": "RPM",
        "x4_min": 700,
        "x4_max": 1300,
        "to_x4": lambda v, _stock: f"{int(round(v / 25) * 25)} RPM",
        "supported": True,
        "notes": "Only on firmware ≥ 4.6. Skip if your X4 menu doesn't have it.",
    },
    "pedal_map_aggression_pct": {
        "menu_path": "Custom Options → Pedal Map",
        "x4_unit": "level (1-5)",
        "x4_min": 1,
        "x4_max": 5,
        "to_x4": lambda v, _stock: f"Level {max(1, min(5, round(((v - 50) / 100) * 4 + 1)))}",
        "to_x4_numeric": lambda v, _stock: max(1, min(5, round(((v - 50) / 100) * 4 + 1))),
        "supported": True,
        "notes": "Aliased with Throttle Response on some firmwares — set whichever your X4 shows.",
    },
    "anti_lag_enable": {
        "supported": False,
        "fallback_hint": "Anti-lag is custom tune only.",
    },
}


def recommend_preset(fuel_octane: int, goal: str) -> Dict[str, str]:
    """Pick which canned SCT preset to load on the X4 BEFORE applying adjustments."""
    g = (goal or "").lower()
    # Tow/Economy goals → use the Tow preset on whatever octane fits
    if "tow" in g or "econ" in g:
        if fuel_octane >= 91:
            return {"preset": "91 Tow", "reason": "Tow preset on 91 octane — keeps EGTs and trans temps in check under load."}
        return {"preset": "87 Tow", "reason": "Tow preset on 87 octane — safest for hauling on cheap gas."}
    # Performance / Off-road goals
    if "perf" in g or "off" in g or "race" in g:
        if fuel_octane >= 93:
            return {"preset": "93 Performance", "reason": "Most aggressive baked-in timing/boost. Requires 93+ octane fuel only."}
        if fuel_octane >= 91:
            return {"preset": "91 Performance", "reason": "Mid-tier performance preset — safe on 91 in cooler weather."}
        return {"preset": "87 Performance", "reason": "Mild performance preset for 87 octane."}
    # Daily / default
    if fuel_octane >= 93:
        return {"preset": "93 Performance", "reason": "Daily on 93 — best timing/torque blend."}
    if fuel_octane >= 91:
        return {"preset": "91 Performance", "reason": "Daily 91 octane mainstream pick."}
    return {"preset": "87 Performance", "reason": "Daily 87 octane — keep expectations realistic."}


def _changed_from_stock(val: Any, stock: Any) -> bool:
    try:
        return round(float(val) - float(stock), 3) != 0
    except (TypeError, ValueError):
        return False


def build_guide(tune: dict, engine_spec: dict) -> dict:
    """Return a structured X4 dial-in guide for a tune.

    Output shape:
    {
      preset: {preset, reason},
      steps: [
        {
          step: 1,
          param_key, label, category,
          target_value, stock_value, unit,
          menu_path, x4_input, x4_unit, in_range, notes,
        },
        ...
      ],
      unsupported: [
        { param_key, label, category, target_value, stock_value, unit, reason },
        ...
      ],
      summary: {
        total_changes: int,
        x4_dial_in_count: int,
        require_advantage_iii_count: int,
      }
    }
    """
    params = tune.get("params", {})
    octane = tune.get("fuel_octane", 91)
    goal = tune.get("goal", "Daily")
    specs = engine_spec.get("params", {})

    preset = recommend_preset(octane, goal)
    steps: List[dict] = []
    unsupported: List[dict] = []
    step_num = 1

    # Sort by category for natural workflow on the X4 menu
    category_order = ["spark", "limiters", "trans", "drive", "air", "fuel", "boost"]
    sorted_keys = sorted(
        params.keys(),
        key=lambda k: (
            category_order.index(specs.get(k, {}).get("category", "")) if specs.get(k, {}).get("category", "") in category_order else 99,
            k,
        ),
    )

    for k in sorted_keys:
        val = params.get(k)
        spec = specs.get(k, {})
        if not spec or spec.get("max") == spec.get("min"):
            continue  # N/A param for NA engines
        stock = spec.get("stock", 0)
        if not _changed_from_stock(val, stock):
            continue  # unchanged from stock — nothing to dial in
        mapping = X4_PARAM_MAP.get(k)
        unit = spec.get("unit", "")
        label = spec.get("label", k)
        category = spec.get("category", "")
        if mapping and mapping.get("supported"):
            try:
                x4_input = mapping["to_x4"](val, stock)
            except Exception:
                x4_input = str(val)
            # When the X4 input is a remapped scale (e.g. level 1-5), compare the
            # converted value against x4_min/x4_max — not the raw param value.
            range_check_val: Any = val
            if "to_x4_numeric" in mapping:
                try:
                    range_check_val = mapping["to_x4_numeric"](val, stock)
                except Exception:
                    range_check_val = val
            try:
                in_range = mapping["x4_min"] <= float(range_check_val) <= mapping["x4_max"]
            except (TypeError, ValueError):
                in_range = True
            steps.append({
                "step": step_num,
                "param_key": k,
                "label": label,
                "category": category,
                "target_value": val,
                "stock_value": stock,
                "unit": unit,
                "menu_path": mapping["menu_path"],
                "x4_input": x4_input,
                "x4_unit": mapping.get("x4_unit", ""),
                "in_range": in_range,
                "notes": mapping.get("notes", ""),
            })
            step_num += 1
        else:
            reason = (mapping or {}).get(
                "fallback_hint",
                "This parameter isn't exposed by the SCT X4 on-device menu.",
            )
            unsupported.append({
                "param_key": k,
                "label": label,
                "category": category,
                "target_value": val,
                "stock_value": stock,
                "unit": unit,
                "reason": reason,
            })

    return {
        "preset": preset,
        "steps": steps,
        "unsupported": unsupported,
        "summary": {
            "total_changes": len(steps) + len(unsupported),
            "x4_dial_in_count": len(steps),
            "require_advantage_iii_count": len(unsupported),
        },
    }


def guide_to_text(tune: dict, engine_spec: dict, vehicle: dict | None, guide: dict) -> str:
    """Render the guide as a printable, monospaced text file (toss it in your truck's glovebox)."""
    lines: List[str] = []
    width = 70
    lines.append("=" * width)
    lines.append("SCT X4 — ON-DEVICE TUNE DIAL-IN GUIDE".center(width))
    lines.append("=" * width)
    lines.append("")
    lines.append(f"  Tune Name   : {tune.get('name')}")
    lines.append(f"  Engine      : {engine_spec.get('label')}")
    lines.append(f"  Goal        : {tune.get('goal')}")
    lines.append(f"  Fuel Octane : {tune.get('fuel_octane')}")
    if vehicle:
        lines.append(f"  Vehicle     : {vehicle.get('year')} {vehicle.get('model')} · {vehicle.get('name','')}")
        lines.append(f"  VIN         : {vehicle.get('vin')}")
    else:
        lines.append("  Vehicle     : (no vehicle linked)")
    lines.append("")
    lines.append("-" * width)
    lines.append("STEP 0 — LOAD THE BASE PRESET")
    lines.append("-" * width)
    lines.append("")
    lines.append("  On your X4 main menu:")
    lines.append("    Program Vehicle  →  Pre-Loaded Tunes  →  Select Tune")
    lines.append("")
    lines.append(f"  Choose: >>> {guide['preset']['preset']} <<<")
    lines.append("")
    lines.append(f"  Why: {guide['preset']['reason']}")
    lines.append("")
    lines.append("  Let the X4 flash the preset (4-8 min). When it says")
    lines.append("  'Programming Successful' → KEY OFF for 30 seconds.")
    lines.append("")

    if guide["steps"]:
        lines.append("-" * width)
        lines.append(f"X4 DIAL-IN STEPS ({len(guide['steps'])} adjustments)")
        lines.append("-" * width)
        lines.append("")
        lines.append("  KEY ON, engine OFF. From the X4 main menu:")
        lines.append("    Program Vehicle → Custom Options")
        lines.append("")
        for s in guide["steps"]:
            lines.append(f"  [{s['step']:>2}] {s['label'].upper()}")
            lines.append(f"       Menu  : {s['menu_path']}")
            lines.append(f"       Set to: {s['x4_input']}     ({s['x4_unit']})")
            lines.append(f"       Stock : {s['stock_value']}{s['unit']}   →   Target: {s['target_value']}{s['unit']}")
            if not s["in_range"]:
                lines.append("       ⚠  Outside the X4's accepted range — clamp to nearest allowed value.")
            if s.get("notes"):
                lines.append(f"       Note  : {s['notes']}")
            lines.append("")
    else:
        lines.append("  (No X4 dial-in adjustments needed — your tune matches the preset.)")
        lines.append("")

    if guide["unsupported"]:
        lines.append("-" * width)
        lines.append(f"CAN'T BE SET ON X4 ({len(guide['unsupported'])} parameters)")
        lines.append("-" * width)
        lines.append("")
        lines.append("  These changes require a real custom tune file (.cef) from a")
        lines.append("  dealer with SCT Advantage III — the X4 alone can't apply them.")
        lines.append("  You can either: (a) skip these (the preset covers the basics)")
        lines.append("  or (b) email this blueprint to a remote tuner.")
        lines.append("")
        for u in guide["unsupported"]:
            lines.append(f"  • {u['label']}")
            lines.append(f"      Stock {u['stock_value']}{u['unit']}  →  Target {u['target_value']}{u['unit']}")
            lines.append(f"      {u['reason']}")
            lines.append("")

    lines.append("-" * width)
    lines.append("FINAL STEP — VERIFY")
    lines.append("-" * width)
    lines.append("")
    lines.append("  1. Save & Exit the Custom Options menu — X4 will re-flash (~2 min).")
    lines.append("  2. KEY OFF 30 seconds. Start truck. Listen for unusual sounds.")
    lines.append("  3. Easy drive for 5 miles — watch for CELs, knock, hesitation.")
    lines.append("  4. If anything feels wrong, load the X4 'Return to Stock' option.")
    lines.append("")
    lines.append("  ALWAYS pull a fresh stock backup with your X4 before flashing!")
    lines.append("")
    lines.append("=" * width)
    lines.append(f"  Generated by F150//TUNE   ·   {len(guide['steps'])} dial-in / "
                 f"{len(guide['unsupported'])} preset-only")
    lines.append("=" * width)
    return "\n".join(lines)
