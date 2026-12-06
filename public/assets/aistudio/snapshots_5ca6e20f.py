import json
import uuid
from datetime import datetime, timezone
from .commands import expire, settings
from .contracts import SensorSnapshot

def iso(timestamp):
    return None if timestamp is None else datetime.fromtimestamp(timestamp, timezone.utc).isoformat()

def capture(connection, telemetry_id, body, device, measured, received):
    """Immutable snapshot and durable job are inserted in the telemetry transaction."""
    expire(connection, received)
    identifier = str(uuid.uuid4())
    appliances = []
    for row in connection.execute("SELECT * FROM appliances WHERE device_id=? ORDER BY channel", (device["id"],)):
        pending = connection.execute("SELECT id,state FROM commands WHERE appliance_id=? AND status='pending'", (row["id"],)).fetchone()
        appliances.append({"appliance_id": row["id"], "channel": row["channel"], "name": row["name"],
                           "reported_state": None if row["reported"] is None else bool(row["reported"]),
                           "reported_at": iso(row["reported_at"]), "requested_state": bool(pending["state"]) if pending else None,
                           "pending_command_id": pending["id"] if pending else None})
    energy_fields = ["voltage_v", "current_a", "power_w", "energy_kwh"]
    energy = {field: getattr(body, field) for field in energy_fields}
    snapshot = SensorSnapshot.model_validate({
        "snapshot_id": identifier, "reading_id": body.sample_id, "device_id": device["id"], "room_id": device["room_id"],
        "measured_at": body.measured_at, "received_at": iso(received), "effective_at": iso(measured),
        "clock_status": body.clock_status, "timestamp_basis": "device" if body.clock_status == "reliable" else "backend_receipt",
        "source": device["data_source"],
        "readings": {field: getattr(body, field) for field in ["temperature_c", "humidity_pct", "pressure_hpa", "motion", "door_open"]},
        "energy": energy if any(value is not None for value in energy.values()) else None, "appliances": appliances,
    })
    connection.execute("INSERT INTO snapshots VALUES(?,?,?,?,?)", (identifier, telemetry_id, device["id"], received, snapshot.model_dump_json()))
    config = settings(connection, device["id"])
    if config["mode"] == "automatic":
        from .automation import adapter_name
        connection.execute("""INSERT INTO automation_runs(id,snapshot_id,device_id,revision,adapter,status,created)
            VALUES(?,?,?,?,?,'queued',?)""", (str(uuid.uuid4()), identifier, device["id"], config["revision"], adapter_name(), received))
    return identifier

def snapshot_result(connection, telemetry_id):
    row = connection.execute("SELECT id FROM snapshots WHERE telemetry_id=?", (telemetry_id,)).fetchone()
    return row["id"] if row else None
