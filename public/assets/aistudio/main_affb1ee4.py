import asyncio
import hmac
import os
import time
import uuid
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from .energy import summarize
from .models import Acknowledgement, CommandCreate, DeviceCreate, Login, SecurityEvent, Telemetry
from .security import digest, new_token, password_hash, verify_password
from .storage import db, event, init_db
from .commands import command_dict, enqueue, expire
from .snapshots import capture, snapshot_result
from .automation import recover_interrupted, timeout_seconds, worker

@asynccontextmanager
async def lifespan(app):
    init_db()
    timeout_seconds()
    recover_interrupted()
    stop = asyncio.Event()
    task = asyncio.create_task(worker(stop)) if os.getenv("AUTOMATION_WORKER_ENABLED", "1") == "1" else None
    try:
        yield
    finally:
        stop.set()
        if task:
            await task

app = FastAPI(title="Smart Home · Student 2 Backend", version="2.0.0", lifespan=lifespan,
              description="Single-household prototype: four relays per ESP32, confirmed state, sensor history and energy reports. All stored times are UTC.")
origins = [value.strip() for value in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if value.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"],
                   allow_headers=["Authorization", "Content-Type", "Idempotency-Key"])
bearer = HTTPBearer(auto_error=False)
DUMMY_HASH = password_hash("unmatchable-placeholder-password")

@app.exception_handler(RequestValidationError)
async def validation_error(request, error):
    # Avoid echoing secrets, arbitrary payloads, or non-JSON NaN/Infinity inputs.
    return JSONResponse(status_code=422, content={"detail": [
        {"loc": list(item["loc"]), "msg": item["msg"], "type": item["type"]}
        for item in error.errors()
    ]})

def user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
    if not credentials:
        raise HTTPException(401, "Bearer token required")
    with db() as connection:
        row = connection.execute("SELECT user_id FROM sessions WHERE token_hash=? AND expires>?",
                                 (digest(credentials.credentials), time.time())).fetchone()
    if not row:
        raise HTTPException(401, "Invalid or expired session")
    return row["user_id"]

def device(device_id: str, x_device_token: str = Header(default="")):
    with db() as connection:
        row = connection.execute("SELECT * FROM devices WHERE id=?", (device_id,)).fetchone()
    if not row or not hmac.compare_digest(row["token_hash"], digest(x_device_token)):
        raise HTTPException(401, "Invalid device credentials")
    return device_id

@app.get("/health", tags=["System"])
def health():
    with db() as connection:
        connection.execute("SELECT 1").fetchone()
    return {"status": "ok", "transport": "HTTP polling", "hardware": "external or simulator"}

@app.post("/api/auth/login", tags=["Authentication"])
def login(body: Login, request: Request):
    now = time.time()
    address = request.client.host if request.client else "unknown"
    with db() as connection:
        connection.execute("DELETE FROM login_attempts WHERE created<?", (now-60,))
        count = connection.execute("SELECT count(*) FROM login_attempts WHERE address=?", (address,)).fetchone()[0]
        if count >= 10:
            raise HTTPException(429, "Too many login attempts. Try again after one minute.")
        connection.execute("INSERT INTO login_attempts VALUES(?,?)", (address, now))
        row = connection.execute("SELECT * FROM users WHERE username=?", (body.username,)).fetchone()
    valid = verify_password(body.password, row["password_hash"] if row else DUMMY_HASH)
    if not row or not valid:
        raise HTTPException(401, "Invalid username or password")
    token = new_token()
    with db() as connection:
        connection.execute("DELETE FROM sessions WHERE expires<=?", (now,))
        connection.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), row["id"], now+43200))
    return {"access_token": token, "token_type": "bearer", "expires_in": 43200}

@app.post("/api/auth/logout", tags=["Authentication"])
def logout(credentials: HTTPAuthorizationCredentials = Depends(bearer), uid=Depends(user)):
    with db() as connection:
        connection.execute("DELETE FROM sessions WHERE token_hash=?", (digest(credentials.credentials),))
    return {"logged_out": True}

@app.post("/api/devices", status_code=201, tags=["Household"])
def create_device(body: DeviceCreate, uid=Depends(user)):
    identifier, token = str(uuid.uuid4()), new_token()
    with db() as connection:
        connection.execute("INSERT INTO devices(id,name,token_hash,room_id,data_source) VALUES(?,?,?,?,?)", (identifier, body.name, digest(token), body.room_id, body.data_source))
        for channel, name in enumerate(body.appliance_names, 1):
            connection.execute("INSERT INTO appliances(device_id,channel,name) VALUES(?,?,?)", (identifier, channel, name))
        event(connection, identifier, "device_registered", "Controller registered", time.time())
    return {"id": identifier, "device_token": token, "note": "Save this token; only its hash is stored."}

@app.post("/api/devices/{device_id}/rotate-token", tags=["Household"])
def rotate_token(device_id: str, uid=Depends(user)):
    token = new_token()
    with db() as connection:
        if connection.execute("UPDATE devices SET token_hash=? WHERE id=?", (digest(token), device_id)).rowcount == 0:
            raise HTTPException(404, "Device not found")
        event(connection, device_id, "token_rotated", "Controller credential rotated", time.time())
    return {"id": device_id, "device_token": token}

@app.get("/api/devices", tags=["Household"])
def devices(uid=Depends(user)):
    with db() as connection:
        rows = connection.execute("SELECT id,name,last_seen,room_id,data_source FROM devices ORDER BY name").fetchall()
    return [{**dict(row), "online": row["last_seen"] is not None and time.time()-row["last_seen"] < 30} for row in rows]

@app.get("/api/appliances", tags=["Household"])
def appliances(uid=Depends(user)):
    with db() as connection:
        expire(connection, time.time())
        rows = connection.execute("SELECT * FROM appliances ORDER BY id").fetchall()
        result = []
        for row in rows:
            pending = connection.execute("SELECT * FROM commands WHERE appliance_id=? AND status='pending'", (row["id"],)).fetchone()
            result.append({**dict(row), "reported": None if row["reported"] is None else bool(row["reported"]),
                           "pending_command": command_dict(pending) if pending else None})
    return result

@app.post("/api/appliances/{appliance_id}/commands", status_code=202, tags=["Control"])
def send_command(appliance_id: int, body: CommandCreate, uid=Depends(user),
                 idempotency_key: str | None = Header(default=None, min_length=1, max_length=80)):
    with db() as connection:
        return enqueue(connection, appliance_id, body.state, uid, idempotency_key)

@app.get("/api/commands", tags=["Control"])
def commands(limit: int = Query(default=100, ge=1, le=500), before: float | None = None, uid=Depends(user)):
    with db() as connection:
        expire(connection, time.time())
        rows = connection.execute("SELECT * FROM commands WHERE created<? ORDER BY created DESC LIMIT ?", (before or time.time()+1, limit)).fetchall()
    return [command_dict(row) for row in rows]

@app.get("/api/commands/{command_id}", tags=["Control"])
def command_status(command_id: str, uid=Depends(user)):
    with db() as connection:
        expire(connection, time.time())
        row = connection.execute("SELECT * FROM commands WHERE id=?", (command_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Command not found")
    return command_dict(row)

@app.get("/api/hardware/{device_id}/commands", tags=["ESP32 HTTP contract"])
def poll(device_id: str = Depends(device)):
    now = time.time()
    with db() as connection:
        expire(connection, now)
        connection.execute("UPDATE devices SET last_seen=? WHERE id=?", (now, device_id))
        rows = connection.execute("SELECT c.*,a.channel FROM commands c JOIN appliances a ON c.appliance_id=a.id WHERE a.device_id=? AND c.status='pending' ORDER BY c.created", (device_id,)).fetchall()
    return {"server_time": now, "commands": [command_dict(row) for row in rows]}

@app.post("/api/hardware/{device_id}/commands/{command_id}/ack", tags=["ESP32 HTTP contract"])
def acknowledge(command_id: str, body: Acknowledgement, device_id: str = Depends(device)):
    now = time.time()
    with db() as connection:
        row = connection.execute("SELECT c.*,a.device_id FROM commands c JOIN appliances a ON c.appliance_id=a.id WHERE c.id=? AND a.device_id=?", (command_id, device_id)).fetchone()
        if not row:
            raise HTTPException(404, "Command not found")
        target_status = "acknowledged" if body.success else "failed"
        if body.success and (body.reported_state is None or body.reported_state != bool(row["state"])):
            raise HTTPException(422, "Successful acknowledgement must confirm the requested state")
        if row["status"] in ("acknowledged", "failed"):
            if row["status"] != target_status:
                raise HTTPException(409, "Conflicting acknowledgement")
            return {"status": row["status"], "duplicate": True}
        if row["status"] != "pending" or row["expires"] <= now:
            raise HTTPException(409, "Command expired; do not execute it")
        connection.execute("UPDATE commands SET status=?,finished=?,reason=? WHERE id=?", (target_status, now, body.reason, command_id))
        if body.success:
            connection.execute("UPDATE appliances SET reported=?,reported_at=? WHERE id=?", (int(body.reported_state), now, row["appliance_id"]))
        connection.execute("UPDATE devices SET last_seen=? WHERE id=?", (now, device_id))
        event(connection, device_id, "command_"+target_status, f"Command {command_id}: {body.reason or target_status}", now)
    return {"status": target_status, "duplicate": False}

@app.post("/api/hardware/{device_id}/telemetry", tags=["ESP32 HTTP contract"])
def ingest(body: Telemetry, device_id: str = Depends(device)):
    now = time.time()
    measured = body.measured_at.timestamp() if body.measured_at is not None else now
    if measured > now+30 or measured < now-86400:
        raise HTTPException(422, "Sample timestamp must be within the last 24 hours and at most 30 seconds ahead")
    with db() as connection:
        controller = connection.execute("SELECT * FROM devices WHERE id=?", (device_id,)).fetchone()
        if body.device_id is not None and body.device_id != device_id:
            raise HTTPException(403, "Body device_id does not match the authenticated controller")
        if body.room_id is not None and body.room_id != controller["room_id"]:
            raise HTTPException(403, "Room does not match the registered controller")
        if body.source is not None and body.source != controller["data_source"]:
            raise HTTPException(403, "Source does not match the registered controller")
        duplicate = connection.execute("SELECT id FROM telemetry WHERE device_id=? AND sample_id=?", (device_id, body.sample_id)).fetchone()
        if duplicate:
            return {"id": duplicate["id"], "duplicate": True, "snapshot_id": snapshot_result(connection, duplicate["id"])}
        latest = connection.execute("SELECT * FROM telemetry WHERE device_id=? ORDER BY measured DESC LIMIT 1", (device_id,)).fetchone()
        if latest and measured <= latest["measured"]:
            raise HTTPException(409, "Samples must have increasing timestamps; duplicate sample IDs may be retried")
        fields = ["temperature_c", "humidity_pct", "pressure_hpa", "voltage_v", "current_a", "power_w", "energy_kwh", "motion", "door_open"]
        values = [getattr(body, field) for field in fields]
        cursor = connection.execute("INSERT INTO telemetry(device_id,sample_id,measured,received,"+",".join(fields)+") VALUES("+",".join(["?"]*13)+")", (device_id, body.sample_id, measured, now, *values))
        connection.execute("UPDATE devices SET last_seen=? WHERE id=?", (now, device_id))
        for channel, state in enumerate(body.relay_states, 1):
            connection.execute("UPDATE appliances SET reported=?,reported_at=? WHERE device_id=? AND channel=? AND (reported_at IS NULL OR reported_at<=?)", (int(state), measured, device_id, channel, measured))
        for kind in ("motion", "door_open"):
            if getattr(body, kind) and (not latest or not latest[kind]):
                event(connection, device_id, kind, kind.replace("_", " ").capitalize()+" detected", measured)
        if body.energy_kwh is not None:
            previous = connection.execute("SELECT energy_kwh FROM telemetry WHERE device_id=? AND energy_kwh IS NOT NULL AND measured<? ORDER BY measured DESC LIMIT 1", (device_id, measured)).fetchone()
            if previous and body.energy_kwh < previous[0]:
                event(connection, device_id, "meter_reset", "Cumulative energy meter decreased; reset interval excluded from summaries", measured)
        connection.execute("UPDATE telemetry SET clock_status=?,device_measured=?,data_source=?,room_id=? WHERE id=?",
                           (body.clock_status, body.measured_at.timestamp() if body.measured_at else None,
                            controller["data_source"], controller["room_id"], cursor.lastrowid))
        snapshot_id = capture(connection, cursor.lastrowid, body, controller, measured, now)
    return {"id": cursor.lastrowid, "duplicate": False, "snapshot_id": snapshot_id}

@app.post("/api/hardware/{device_id}/events", status_code=201, tags=["ESP32 HTTP contract"])
def hardware_event(body: SecurityEvent, device_id: str = Depends(device)):
    with db() as connection:
        event(connection, device_id, body.kind, body.message, time.time())
    return {"stored": True}

@app.get("/api/telemetry", tags=["History"])
def telemetry_history(device_id: str, limit: int = Query(default=100, ge=1, le=1000), before: float | None = None, uid=Depends(user)):
    with db() as connection:
        rows = connection.execute("SELECT * FROM telemetry WHERE device_id=? AND measured<? ORDER BY measured DESC LIMIT ?", (device_id, before or time.time()+31, limit)).fetchall()
    return [dict(row) for row in rows]

@app.get("/api/events", tags=["History"])
def events(device_id: str | None = None, limit: int = Query(default=100, ge=1, le=1000), before_id: int = 9223372036854775807, uid=Depends(user)):
    with db() as connection:
        rows = connection.execute("SELECT * FROM events WHERE (? IS NULL OR device_id=?) AND id<? ORDER BY id DESC LIMIT ?", (device_id, device_id, before_id, limit)).fetchall()
    return [dict(row) for row in rows]

@app.get("/api/energy/summary", tags=["Energy"])
def energy_summary(device_id: str, start: date, end: date, period: Literal["daily", "monthly"] = "daily",
                   tz: str = "Asia/Kolkata", tariff: float = Query(default=0, ge=0, le=100000, allow_inf_nan=False), uid=Depends(user)):
    if not 0 < (end-start).days <= 366:
        raise HTTPException(422, "Use an end-exclusive date range of 1–366 days")
    try:
        zone = ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, "Unknown IANA timezone")
    lower = datetime.combine(start, datetime.min.time(), zone).timestamp()
    upper = datetime.combine(end, datetime.min.time(), zone).timestamp()
    with db() as connection:
        if not connection.execute("SELECT 1 FROM devices WHERE id=?", (device_id,)).fetchone():
            raise HTTPException(404, "Device not found")
        rows = list(connection.execute("SELECT measured,energy_kwh,data_source FROM telemetry WHERE device_id=? AND energy_kwh IS NOT NULL AND measured>=? AND measured<=? ORDER BY measured", (device_id, lower, upper)).fetchall())
        prior = connection.execute("SELECT measured,energy_kwh,data_source FROM telemetry WHERE device_id=? AND energy_kwh IS NOT NULL AND measured<? ORDER BY measured DESC LIMIT 1", (device_id, lower)).fetchone()
        after = connection.execute("SELECT measured,energy_kwh,data_source FROM telemetry WHERE device_id=? AND energy_kwh IS NOT NULL AND measured>? ORDER BY measured LIMIT 1", (device_id, upper)).fetchone()
    if prior:
        rows.insert(0, prior)
    if after:
        rows.append(after)
    return {"device_id": device_id, "timezone": tz, "start": str(start), "end_exclusive": str(end),
            "tariff_per_kwh": tariff, "cost_unit": "same currency as tariff", "meter_scope": "whole controller meter, not per appliance",
            "data_sources": sorted({row["data_source"] for row in rows}),
            "savings": None, "savings_note": "No comparison baseline is configured; savings are not calculated.",
            "method": "Cumulative meter deltas; uniform allocation between samples. Missing edges and reset intervals are excluded; zero without coverage means unknown.",
            **summarize(rows, start, end, tz, period, tariff)}


from .integration import register_routes
register_routes(app, user)
