"""Versioned, provisional algorithm boundary. No teammate interface supplied yet."""
from datetime import datetime
from typing import Literal
from pydantic import Field, StrictBool, StrictInt
from .models import Model

class EnvironmentReadings(Model):
    temperature_c: float | None
    humidity_pct: float | None
    pressure_hpa: float | None
    motion: StrictBool | None
    door_open: StrictBool | None

class EnergyReadings(Model):
    voltage_v: float | None
    current_a: float | None
    power_w: float | None
    energy_kwh: float | None

class ApplianceSnapshot(Model):
    appliance_id: StrictInt
    channel: int
    name: str
    reported_state: StrictBool | None
    reported_at: datetime | None
    requested_state: StrictBool | None
    pending_command_id: str | None

class SensorSnapshot(Model):
    schema_version: Literal["1.0"] = "1.0"
    snapshot_id: str
    reading_id: str
    device_id: str
    room_id: str
    measured_at: datetime | None
    received_at: datetime
    effective_at: datetime
    clock_status: Literal["reliable", "unreliable"]
    timestamp_basis: Literal["device", "backend_receipt"]
    source: Literal["hardware", "simulation", "mock", "unknown"]
    readings: EnvironmentReadings
    energy: EnergyReadings | None
    appliances: list[ApplianceSnapshot]

class ProposedAction(Model):
    appliance_id: StrictInt = Field(gt=0)
    action: Literal["ON", "OFF"]
    reason: str | None = Field(default=None, max_length=300)

class AlgorithmOutput(Model):
    schema_version: Literal["1.0"]
    snapshot_id: str = Field(min_length=1, max_length=80)
    actions: list[ProposedAction] = Field(max_length=4)

class DeviceIntegration(Model):
    room_id: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    data_source: Literal["hardware", "simulation", "mock"]

class AutomationConfig(Model):
    mode: Literal["manual", "automatic"]
    allowed_appliance_ids: list[StrictInt] = Field(default_factory=list, max_length=4)
    max_age_seconds: int = Field(default=30, ge=5, le=300)
    min_switch_seconds: int = Field(default=2, ge=2, le=3600)
    allow_unreliable_clock: StrictBool = False
