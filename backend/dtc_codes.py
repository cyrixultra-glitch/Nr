"""OBD-II Diagnostic Trouble Code reference.

Subset of common P-codes (powertrain). Manufacturer-specific codes (P1xxx, P3xxx, etc.)
included for Ford trucks where well-known.
"""

DTC_CODES = {
    # P00xx — Fuel & Air Metering / Auxiliary Emissions
    "P0011": "A Camshaft Position Timing Over-Advanced (Bank 1)",
    "P0012": "A Camshaft Position Timing Over-Retarded (Bank 1)",
    "P0016": "Crankshaft / Camshaft Correlation (Bank 1 Sensor A)",
    "P0021": "A Camshaft Position Timing Over-Advanced (Bank 2)",
    "P0102": "Mass Air Flow Circuit Low Input",
    "P0103": "Mass Air Flow Circuit High Input",
    "P0106": "Manifold Absolute Pressure Range/Performance",
    "P0113": "Intake Air Temperature Sensor High Input",
    "P0118": "Engine Coolant Temperature High Input",
    "P0128": "Coolant Temp Below Thermostat Regulating Temp",
    "P0131": "O2 Sensor Circuit Low Voltage (B1S1)",
    "P0133": "O2 Sensor Circuit Slow Response (B1S1)",
    "P0171": "System Too Lean (Bank 1)",
    "P0172": "System Too Rich (Bank 1)",
    "P0174": "System Too Lean (Bank 2)",
    "P0175": "System Too Rich (Bank 2)",
    "P0190": "Fuel Rail Pressure Sensor Circuit",
    # P02xx — Injectors
    "P0200": "Injector Circuit Malfunction",
    "P0234": "Turbocharger Overboost Condition",
    "P0299": "Turbocharger Underboost Condition",
    # P03xx — Misfire
    "P0300": "Random / Multiple Cylinder Misfire Detected",
    "P0301": "Cylinder 1 Misfire Detected",
    "P0302": "Cylinder 2 Misfire Detected",
    "P0303": "Cylinder 3 Misfire Detected",
    "P0304": "Cylinder 4 Misfire Detected",
    "P0305": "Cylinder 5 Misfire Detected",
    "P0306": "Cylinder 6 Misfire Detected",
    "P0307": "Cylinder 7 Misfire Detected",
    "P0308": "Cylinder 8 Misfire Detected",
    "P0316": "Misfire Detected on Startup",
    "P0325": "Knock Sensor 1 Circuit",
    "P0335": "Crankshaft Position Sensor Circuit",
    "P0340": "Camshaft Position Sensor Circuit",
    # P04xx — Auxiliary Emissions
    "P0420": "Catalyst System Efficiency Below Threshold (Bank 1)",
    "P0430": "Catalyst System Efficiency Below Threshold (Bank 2)",
    "P0440": "Evaporative Emission Control System",
    "P0455": "Evap Emission System Large Leak",
    # P05xx — Idle & VSS
    "P0506": "Idle Air Control RPM Lower Than Expected",
    "P0507": "Idle Air Control RPM Higher Than Expected",
    "P0521": "Engine Oil Pressure Sensor Range/Performance",
    # P07xx — Transmission
    "P0700": "Transmission Control System Malfunction",
    "P0715": "Input/Turbine Speed Sensor Circuit",
    "P0720": "Output Speed Sensor Circuit",
    "P0741": "Torque Converter Clutch Solenoid Performance",
    "P0750": "Shift Solenoid A Malfunction",
    # Ford-specific P1xxx (F150 EcoBoost common)
    "P1450": "Unable to Bleed-Up Fuel Tank Vacuum",
    "P1518": "Intake Manifold Runner Control Stuck Open",
    "P144A": "EVAP Canister Purge Valve Open",
    "P024C": "Throttle Actuator Control Range/Performance",
    "P0299": "Turbocharger Underboost — common on EcoBoost when intercooler is iced or wastegate sticks",
    "P0087": "Fuel Rail / System Pressure Too Low",
    # Diesel-specific (6.7L Powerstroke)
    "P132B": "Turbocharger Boost Control Position Performance",
    "P226C": "Turbocharger Boost Control 'A' Cooling Agent Temperature Too High",
    "P0671": "Cylinder 1 Glow Plug Circuit",
}


def lookup(code: str) -> dict:
    code = (code or "").upper().strip()
    return {
        "code": code,
        "description": DTC_CODES.get(code, f"Unknown DTC ({code}) — consult dealer or Ford workshop manual"),
        "known": code in DTC_CODES,
    }
