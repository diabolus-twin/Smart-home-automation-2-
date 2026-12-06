from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator

class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

class Login(Model):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)

class DeviceCreate(Model):
    name: str = Field(min_length=1, max_length=80)
    appliance_names: list[str] = Field(min_length=4, max_length=4)
    room_id: str = Field(default="unassigned", min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    data_source: Literal["hardware", "simulation", "mock"] = "hardware"

    @field_validator("appliance_names")
    @classmethod
    def names(cls, names):
        if any(not name.strip() or len(name) > 80 for name in names):
            raise ValueError("Each appliance name must contain 1–80 characters")
        return names

class CommandCreate(Model):
    state: StrictBool

class Acknowledgement(Model):
    success: StrictBool
    reported_state: StrictBool | None = None
    reason: str | None = Field(default=None, max_length=300)

class Telemetry(Model):
    sample_id: str = Field(min_length=1, max_length=80)
    measured_at: datetime | None = None
    schema_version: Literal["1.0"] = "1.0"
    device_id: str | None = Field(default=None, min_length=1, max_length=80)
    room_id: str | None = Field(default=None, min_length=1, max_length=80)
    source: Literal["hardware", "simulation", "mock"] | None = None
    clock_status: Literal["reliable", "unreliable"] = "reliable"
    temperature_c: float | None = Field(default=None, ge=-40, le=85)
    humidity_pct: float | None = Field(default=None, ge=0, le=100)
    pressure_hpa: float | None = Field(default=None, ge=300, le=1100)
    voltage_v: float | None = Field(default=None, ge=0, le=300)
    current_a: float | None = Field(default=None, ge=0, le=100)
    power_w: float | None = Field(default=None, ge=0, le=30000)
    energy_kwh: float | None = Field(default=None, ge=0)
    motion: StrictBool | None = None
    door_open: StrictBool | None = None
    relay_states: list[StrictBool] = Field(min_length=4, max_length=4)

    @field_validator("temperature_c", "humidity_pct", "pressure_hpa", "voltage_v", "current_a", "power_w", "energy_kwh", mode="before")
    @classmethod
    def sensors_are_not_booleans(cls, value):
        if isinstance(value, bool):
            raise ValueError("Numeric sensor readings cannot be booleans")
        return value

    @field_validator("measured_at")
    @classmethod
    def timezone_required(cls, value):
        if value is not None and value.tzinfo is None:
            raise ValueError("Include a timezone, e.g. 2026-12-05T10:00:00Z")
        return value

    @model_validator(mode="after")
    def clock_contract(self):
        if self.clock_status == "reliable" and self.measured_at is None:
            raise ValueError("A reliable clock requires measured_at")
        if self.clock_status == "unreliable" and self.measured_at is not None:
            raise ValueError("Set measured_at to null when the clock is unreliable")
        return self

class SecurityEvent(Model):
    kind: Literal["motion", "door_open", "safety_trip", "device_error"]
    message: str = Field(min_length=1, max_length=300)
