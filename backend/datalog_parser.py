"""Datalog CSV parser — accepts FORScan, SCT Livelink, and Torque Pro CSV files.

Each tool uses slightly different column names. We auto-detect known signal columns
case-insensitively and pull out summary statistics + flagged events that matter for tuning.
"""
from __future__ import annotations
import io
import csv
from typing import Dict, List, Any, Optional


# Canonical signals → list of likely column-name patterns (lowercased substrings)
SIGNAL_ALIASES = {
    "rpm":          ["engine rpm", "rpm(rpm)", "rpm", "engine speed"],
    "speed_mph":    ["vehicle speed (mph)", "vss(mph)", "speed (mph)", "vehicle speed"],
    "coolant_f":    ["ect", "coolant temp", "engine coolant"],
    "iat_f":        ["iat", "intake air temp", "iat2", "charge air temp"],
    "map_kpa":      ["map(kpa)", "manifold absolute pressure", "map"],
    "boost_psi":    ["boost(psi)", "tip(psi)", "boost pressure", "boost"],
    "kr_deg":       ["knock retard", "spark retard", "kr(deg)", "kr"],
    "afr":          ["afr", "lambda", "wb afr", "wideband"],
    "tps_pct":      ["tps", "throttle position", "tp(%)", "pedal position"],
    "maf_gs":       ["maf", "mass air flow", "maf(g/s)"],
    "stft_pct":     ["stft", "short term fuel trim"],
    "ltft_pct":     ["ltft", "long term fuel trim"],
    "timing_deg":   ["timing advance", "ign advance", "spark timing"],
    "egt_f":        ["egt", "exhaust gas temp"],
}


def _find_column(headers: List[str], aliases: List[str]) -> Optional[str]:
    low = {h.lower().strip(): h for h in headers}
    # exact match first
    for a in aliases:
        if a in low:
            return low[a]
    # substring match
    for a in aliases:
        for h_low, h_orig in low.items():
            if a in h_low:
                return h_orig
    return None


def parse_csv(content: bytes, source_hint: str = "") -> Dict[str, Any]:
    """Parse the CSV bytes and return summary + flagged events."""
    text = content.decode("utf-8-sig", errors="replace")

    # FORScan files have a comment header block; skip lines that start with '#'
    cleaned_lines = [ln for ln in text.splitlines() if not ln.startswith("#") and ln.strip()]
    if not cleaned_lines:
        raise ValueError("Empty CSV")

    # Try comma first; fall back to tab/semicolon
    sample = "\n".join(cleaned_lines[:3])
    delim = ","
    for d in [",", ";", "\t"]:
        if d in cleaned_lines[0]:
            delim = d
            break
    reader = csv.DictReader(io.StringIO("\n".join(cleaned_lines)), delimiter=delim)
    rows = list(reader)
    if not rows:
        raise ValueError("No data rows")

    headers = list(rows[0].keys())
    found: Dict[str, str] = {}
    for sig, aliases in SIGNAL_ALIASES.items():
        col = _find_column(headers, aliases)
        if col:
            found[sig] = col

    # Build numeric series
    series: Dict[str, List[float]] = {sig: [] for sig in found}
    for r in rows:
        for sig, col in found.items():
            v = r.get(col, "")
            try:
                series[sig].append(float(str(v).replace(",", ".").strip()))
            except (ValueError, TypeError):
                pass

    def stats(arr: List[float]) -> Optional[Dict[str, float]]:
        if not arr:
            return None
        arr = sorted(arr)
        n = len(arr)
        return {
            "min": round(arr[0], 2),
            "max": round(arr[-1], 2),
            "avg": round(sum(arr) / n, 2),
            "p95": round(arr[int(n * 0.95)] if n > 1 else arr[0], 2),
            "samples": n,
        }

    summary = {sig: stats(vals) for sig, vals in series.items()}

    # Flagged events — tuners care most about these
    events: List[str] = []
    if "kr_deg" in series and series["kr_deg"]:
        max_kr = max(series["kr_deg"])
        if max_kr >= 2:
            events.append(f"Knock retard observed up to {max_kr:.1f}° — reduce boost or improve fuel quality")
    if "afr" in series and series["afr"]:
        min_afr = min(series["afr"])
        if min_afr > 0 and min_afr > 13.2 and "boost_psi" in series and series["boost_psi"] and max(series["boost_psi"]) > 5:
            events.append(f"Lean WOT AFR observed ({min_afr:.1f}) under boost — increase fuel trim")
    if "boost_psi" in series and series["boost_psi"]:
        max_boost = max(series["boost_psi"])
        if max_boost > 23:
            events.append(f"Peak boost {max_boost:.1f} psi — high — verify wastegate / overboost protection")
    if "iat_f" in series and series["iat_f"]:
        max_iat = max(series["iat_f"])
        if max_iat > 150:
            events.append(f"Intake air temp peaked at {max_iat:.0f}°F — intercooler heat soak likely")
    if "stft_pct" in series and series["stft_pct"]:
        avg_stft = sum(series["stft_pct"]) / max(1, len(series["stft_pct"]))
        if abs(avg_stft) > 10:
            events.append(f"Average STFT {avg_stft:+.1f}% — fuel system trimming hard, investigate")

    return {
        "rows": len(rows),
        "columns_detected": found,
        "summary": summary,
        "events": events,
        "source_hint": source_hint or _detect_source(headers),
        "duration_estimate_s": None,
    }


def _detect_source(headers: List[str]) -> str:
    h_low = [h.lower() for h in headers]
    blob = " ".join(h_low)
    if "forscan" in blob or "scs" in blob:
        return "FORScan"
    if "sct" in blob or "livelink" in blob:
        return "SCT Livelink"
    if "torque" in blob or "torque pro" in blob:
        return "Torque Pro"
    if any("rpm(rpm)" in h or "tps(%)" in h for h in h_low):
        return "Torque Pro"
    return "Generic CSV"
