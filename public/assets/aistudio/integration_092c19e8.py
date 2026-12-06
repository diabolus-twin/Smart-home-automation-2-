"""Additive authenticated API routes; original app routes remain supported."""
import json
import time
from fastapi import Depends, HTTPException, Query
from .automation import adapter_name, run_dict
from .commands import cancel_automatic, settings
from .contracts import AutomationConfig, DeviceIntegration
from .storage import db, event

def require_device(connection, device_id):
    row = connection.execute("SELECT * FROM devices WHERE id=?", (device_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Device not found")
    return row

def register_routes(app, user):
    @app.post("/api/devices/{device_id}/integration", tags=["Integration"])
    def configure_device(device_id: str, body: DeviceIntegration, uid=Depends(user)):
        with db() as connection:
            require_device(connection, device_id)
            settings(connection, device_id)
            connection.execute("UPDATE devices SET room_id=?,data_source=? WHERE id=?", (body.room_id, body.data_source, device_id))
            connection.execute("UPDATE automation_settings SET mode='manual',revision=revision+1 WHERE device_id=?", (device_id,))
            cancel_automatic(connection, device_id, "Controller integration settings changed", time.time())
            event(connection, device_id, "integration_configured", "Room/source configured; mode reset to manual", time.time())
        return {"device_id": device_id, **body.model_dump(), "mode": "manual"}

    @app.get("/api/devices/{device_id}/snapshot", tags=["Integration"])
    def latest_snapshot(device_id: str, uid=Depends(user)):
        with db() as connection:
            require_device(connection, device_id)
            row = connection.execute("SELECT payload FROM snapshots WHERE device_id=? ORDER BY telemetry_id DESC LIMIT 1", (device_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No versioned snapshot yet; send a new telemetry sample")
        return json.loads(row["payload"])

    @app.get("/api/snapshots/{snapshot_id}", tags=["Integration"])
    def get_snapshot(snapshot_id: str, uid=Depends(user)):
        with db() as connection:
            row = connection.execute("SELECT payload FROM snapshots WHERE id=?", (snapshot_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Snapshot not found")
        return json.loads(row["payload"])

    @app.get("/api/devices/{device_id}/automation", tags=["Integration"])
    def get_mode(device_id: str, uid=Depends(user)):
        with db() as connection:
            require_device(connection, device_id)
            return {**settings(connection, device_id), "adapter": adapter_name()}

    @app.post("/api/devices/{device_id}/automation", tags=["Integration"])
    def set_mode(device_id: str, body: AutomationConfig, uid=Depends(user)):
        with db() as connection:
            device = require_device(connection, device_id)
            settings(connection, device_id)
            owned = {row[0] for row in connection.execute("SELECT id FROM appliances WHERE device_id=?", (device_id,))}
            if len(set(body.allowed_appliance_ids)) != len(body.allowed_appliance_ids) or not set(body.allowed_appliance_ids) <= owned:
                raise HTTPException(422, "Allowlist must contain unique appliances belonging to this controller")
            if body.mode == "automatic":
                if adapter_name() == "disabled":
                    raise HTTPException(409, "Configure AUTOMATION_ADAPTER on the backend first")
                if device["room_id"] == "unassigned" or device["data_source"] == "unknown":
                    raise HTTPException(409, "Configure controller room and source first")
                if not body.allowed_appliance_ids:
                    raise HTTPException(422, "Automatic mode requires an appliance allowlist")
                if adapter_name() == "mock" and device["data_source"] not in ("simulation", "mock"):
                    raise HTTPException(409, "Mock adapter is restricted to simulation/mock controllers")
            connection.execute("""UPDATE automation_settings SET mode=?,enabled_by=?,revision=revision+1,
                max_age_seconds=?,min_switch_seconds=?,allow_unreliable_clock=?,allowed_appliance_ids=? WHERE device_id=?""",
                (body.mode, uid, body.max_age_seconds, body.min_switch_seconds, int(body.allow_unreliable_clock), json.dumps(body.allowed_appliance_ids), device_id))
            cancel_automatic(connection, device_id, "Automation mode/configuration changed", time.time())
            event(connection, device_id, "automation_configured", f"Mode set to {body.mode}", time.time())
            return {**settings(connection, device_id), "adapter": adapter_name()}

    @app.get("/api/devices/{device_id}/automation/runs", tags=["Integration"])
    def list_runs(device_id: str, limit: int = Query(default=50, ge=1, le=200), uid=Depends(user)):
        with db() as connection:
            require_device(connection, device_id)
            rows = connection.execute("SELECT * FROM automation_runs WHERE device_id=? ORDER BY created DESC,id LIMIT ?", (device_id, limit)).fetchall()
        return [run_dict(row) for row in rows]

    @app.get("/api/automation/runs/{run_id}", tags=["Integration"])
    def get_run(run_id: str, uid=Depends(user)):
        with db() as connection:
            row = connection.execute("SELECT * FROM automation_runs WHERE id=?", (run_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Automation run not found")
        return run_dict(row)
