"""Tune export — JSON / CSV / XML for SCT Advantage III / HP Tuners workflows."""
import json
from typing import Optional
from xml.sax.saxutils import escape as xml_escape
from fastapi import APIRouter, Query
from fastapi.responses import PlainTextResponse, Response

from core import get_tune_or_404, now_iso, vehicle_for_tune
from engines import ENGINES

router = APIRouter()


def _to_csv(tune: dict, vehicle: Optional[dict]) -> str:
    lines = []
    if vehicle:
        lines.append(f"# VIN,{vehicle['vin']}")
        lines.append(f"# Vehicle,{vehicle['year']} {vehicle['model']} {vehicle.get('trim','')}")
        lines.append(f"# Odometer_mi,{vehicle.get('odometer_mi', 0)}")
    else:
        lines.append("# VIN,UNASSIGNED — link to a vehicle in Garage before flashing")
    lines.append(f"# Tune,{tune['name']}")
    lines.append(f"# Engine,{tune['engine_id']}")
    lines.append(f"# Goal,{tune['goal']}")
    lines.append(f"# Octane,{tune['fuel_octane']}")
    lines.append("parameter,value,unit,category")
    eng = ENGINES.get(tune["engine_id"], {})
    specs = eng.get("params", {})
    for k, v in tune["params"].items():
        s = specs.get(k, {})
        lines.append(f'{k},{v},{s.get("unit","")},{s.get("category","")}')
    return "\n".join(lines)


def _to_xml(tune: dict, vehicle: Optional[dict]) -> str:
    eng = ENGINES.get(tune["engine_id"], {})
    specs = eng.get("params", {})
    e = xml_escape
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<CustomTune format="SCT-Compatible" version="1.1">',
        "  <Vehicle>",
        f"    <VIN>{e(vehicle['vin']) if vehicle else 'UNASSIGNED'}</VIN>",
        f"    <Year>{vehicle['year'] if vehicle else ''}</Year>",
        f"    <Model>{e(vehicle['model']) if vehicle else ''}</Model>",
        f"    <Trim>{e(vehicle.get('trim','')) if vehicle else ''}</Trim>",
        f"    <Odometer>{vehicle.get('odometer_mi', 0) if vehicle else 0}</Odometer>",
        "  </Vehicle>",
        f'  <Name>{e(tune["name"])}</Name>',
        f"  <Engine>{e(tune['engine_id'])}</Engine>",
        f"  <Goal>{e(tune['goal'])}</Goal>",
        f"  <FuelOctane>{tune['fuel_octane']}</FuelOctane>",
        "  <Parameters>",
    ]
    for k, v in tune["params"].items():
        s = specs.get(k, {})
        lines.append(
            f'    <Param name="{e(k)}" unit="{e(s.get("unit",""))}" category="{e(s.get("category",""))}">{v}</Param>'
        )
    lines.append("  </Parameters>")
    lines.append(f'  <Notes>{e(tune.get("notes",""))}</Notes>')
    lines.append("</CustomTune>")
    return "\n".join(lines)


@router.get("/tunes/{tune_id}/export")
async def export_tune(tune_id: str, format: str = Query("json", pattern="^(json|csv|xml)$")):
    tune = await get_tune_or_404(tune_id)
    vehicle = await vehicle_for_tune(tune)
    safe_name = tune["name"].replace(" ", "_")
    vin_suffix = f"_{vehicle['vin'][-6:]}" if vehicle else ""
    filename = f"{safe_name}{vin_suffix}"
    if format == "csv":
        return PlainTextResponse(
            _to_csv(tune, vehicle),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{filename}.csv"'},
        )
    if format == "xml":
        return Response(
            content=_to_xml(tune, vehicle),
            media_type="application/xml",
            headers={"Content-Disposition": f'attachment; filename="{filename}.xml"'},
        )
    payload = {
        "format": "SCT-Compatible-JSON",
        "version": "1.1",
        "vehicle": {
            "vin": vehicle["vin"] if vehicle else None,
            "year": vehicle["year"] if vehicle else None,
            "model": vehicle["model"] if vehicle else None,
            "trim": vehicle.get("trim", "") if vehicle else None,
            "odometer_mi": vehicle.get("odometer_mi", 0) if vehicle else None,
        },
        "name": tune["name"],
        "engine": tune["engine_id"],
        "goal": tune["goal"],
        "fuel_octane": tune["fuel_octane"],
        "params": tune["params"],
        "notes": tune.get("notes", ""),
        "exported_at": now_iso(),
        "warning": None if vehicle else "TUNE NOT LINKED TO A VIN — link to a Garage vehicle before flashing via SCT X4 / HP Tuners",
    }
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}.json"'},
    )
