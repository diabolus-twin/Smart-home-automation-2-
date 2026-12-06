"""One command processor shared by manual requests and algorithm actions."""
import json
import time
import uuid
from fastapi import HTTPException
from .storage import event

def expire(connection, now):
    connection.execute("UPDATE commands SET status='expired',finished=? WHERE status='pending' AND expires<=?", (now, now))

def command_dict(row):
    result = dict(row)
    result["state"] = bool(result["state"])
    return result

def settings(connection, device_id):
    connection.execute("INSERT OR IGNORE INTO automation_settings(device_id) VALUES(?)", (device_id,))
    result = dict(connection.execute("SELECT * FROM automation_settings WHERE device_id=?", (device_id,)).fetchone())
    result["allowed_appliance_ids"] = json.loads(result["allowed_appliance_ids"])
    result["allow_unreliable_clock"] = bool(result["allow_unreliable_clock"])
    return result

def cancel_automatic(connection, device_id, reason, now):
    connection.execute("""UPDATE commands SET status='failed',reason=?,finished=?
        WHERE origin='automatic' AND status='pending' AND appliance_id IN
        (SELECT id FROM appliances WHERE device_id=?)""", (reason, now, device_id))

def enqueue(connection, appliance_id, state, uid, request_key=None, *, origin="manual", snapshot_id=None, reason=None):
    now = time.time()
    expire(connection, now)
    if request_key:
        old = connection.execute("SELECT * FROM commands WHERE user_id=? AND request_key=?", (uid, request_key)).fetchone()
        if old:
            if old["appliance_id"] != appliance_id or bool(old["state"]) != state:
                raise HTTPException(409, "Idempotency key already used for a different command")
            return command_dict(old)
    appliance = connection.execute("SELECT * FROM appliances WHERE id=?", (appliance_id,)).fetchone()
    if not appliance:
        raise HTTPException(404, "Appliance not found")
    config = settings(connection, appliance["device_id"])
    if origin == "manual" and config["mode"] == "automatic":
        # Only committed if the whole manual request succeeds; explicit mode changes
        # can also pause automation independently of a relay switching guard.
        connection.execute("UPDATE automation_settings SET mode='manual',revision=revision+1 WHERE device_id=?", (appliance["device_id"],))
        cancel_automatic(connection, appliance["device_id"], "Cancelled by manual override", now)
        event(connection, appliance["device_id"], "manual_override", "Automatic mode paused by a manual command", now)
    if connection.execute("SELECT 1 FROM commands WHERE appliance_id=? AND status='pending'", (appliance_id,)).fetchone():
        raise HTTPException(409, "Wait for the outstanding command to finish or expire")
    minimum = config["min_switch_seconds"]
    if appliance["last_requested"] is not None and now-appliance["last_requested"] < minimum:
        raise HTTPException(429, f"Relay switching guard: wait {minimum} seconds between requests")
    identifier = str(uuid.uuid4())
    connection.execute("""INSERT INTO commands(id,appliance_id,user_id,state,status,created,expires,request_key,origin,snapshot_id,decision_reason)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)""", (identifier, appliance_id, uid, int(state), "pending", now, now+30, request_key, origin, snapshot_id, reason))
    connection.execute("UPDATE appliances SET last_requested=? WHERE id=?", (now, appliance_id))
    event(connection, appliance["device_id"], "command_requested", f"Channel {appliance['channel']} requested {'ON' if state else 'OFF'} ({origin})", now)
    return command_dict(connection.execute("SELECT * FROM commands WHERE id=?", (identifier,)).fetchone())
