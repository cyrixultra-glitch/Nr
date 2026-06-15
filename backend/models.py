"""Pydantic models for F150//TUNE backend."""
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field, ConfigDict


class VehicleCreate(BaseModel):
    name: str
    vin: str
    year: int
    model: str  # F150, F250, F350, RANGER, BRONCO
    trim: str = ""
    engine_id: str
    modifications: List[str] = Field(default_factory=list)
    odometer_mi: int = 0
    notes: str = ""


class VehicleUpdate(BaseModel):
    name: Optional[str] = None
    vin: Optional[str] = None
    year: Optional[int] = None
    model: Optional[str] = None
    trim: Optional[str] = None
    engine_id: Optional[str] = None
    modifications: Optional[List[str]] = None
    odometer_mi: Optional[int] = None
    notes: Optional[str] = None


class Vehicle(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    name: str
    vin: str
    year: int
    model: str
    trim: str
    engine_id: str
    modifications: List[str] = Field(default_factory=list)
    odometer_mi: int
    notes: str
    created_at: str
    updated_at: str


class TuneCreate(BaseModel):
    name: str
    engine_id: str
    vehicle_id: Optional[str] = None
    fuel_octane: int = 91
    goal: str = "Daily"  # Daily | Tow | Performance | Economy
    notes: str = ""
    params: Dict[str, float] = Field(default_factory=dict)


class TuneUpdate(BaseModel):
    name: Optional[str] = None
    vehicle_id: Optional[str] = None
    fuel_octane: Optional[int] = None
    goal: Optional[str] = None
    notes: Optional[str] = None
    params: Optional[Dict[str, float]] = None


class Tune(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    name: str
    engine_id: str
    vehicle_id: Optional[str] = None
    fuel_octane: int
    goal: str
    notes: str
    params: Dict[str, float]
    revisions: List[Dict[str, Any]] = Field(default_factory=list)
    created_at: str
    updated_at: str


class SimulateRequest(BaseModel):
    engine_id: str
    fuel_octane: int = 91
    params: Dict[str, float]


class AISuggestRequest(BaseModel):
    engine_id: str
    fuel_octane: int = 91
    goal: str = "Daily"
    elevation_ft: int = 0
    prompt: str = ""


class StockFileCreate(BaseModel):
    filename: str
    source_tool: str = "SCT X4"
    file_kind: str = "bin"
    saved_at: str = ""
    storage_location: str = ""
    notes: str = ""
    file_size_kb: int = 0
