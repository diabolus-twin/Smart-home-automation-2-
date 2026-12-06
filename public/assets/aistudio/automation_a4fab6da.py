"""Durable single-worker automation, with a killable adapter process per decision."""
import asyncio
import json
import logging
import math
import os
import subprocess
import sys
import time
from datetime import datetime
from fastapi import HTTPException
from pydantic import ValidationError
from .commands import enqueue, expire, settings
from .contracts import AlgorithmOutput
from .storage import db, event

log = logging.getLogger(__name__)

def adapter_name():
    return os.getenv("AUTOMATION_ADAPTER", "disabled")

def timeout_seconds():
    value = float(os.getenv("AUTOMATION_TIMEOUT_SECONDS", "5"))
    if not math.isfinite(value) or not 0.1 <= value <= 30:
        raise ValueError("AUTOMATION_TIMEOUT_SECONDS must be between 0.1 and 30")
    return value

def invoke_adapter(snapshot):
    adapter = adapter_name()
    if adapter == "disabled":
        raise RuntimeError("Algorithm adapter is disabled")
    result = subprocess.run([sys.executable, "-m", "app.algorithm_runner", adapter],
                            input=json.dumps(snapshot), capture_output=True, text=True, encoding="utf-8",
                            timeout=timeout_seconds(),
                            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
    if result.returncode:
        raise RuntimeError("Algorithm adapter failed; verify its callable and implementation locally")
    if len(result.stdout.encode("utf-8")) > 65536:
        raise ValueError("Algorithm output exceeds 64 KiB")
    try:
        return json.loads(result.stdout)
    except ValueError:
        raise ValueError("Algorithm returned invalid JSON") from None

def block_reason(connection, run, snapshot, now):
    config = settings(connection, run["device_id"])
    if config["mode"] != "automatic" or config["revision"] != run["revision"]:
        return "Mode or configuration changed after this reading"
    if run["adapter"] != adapter_name() or adapter_name() == "disabled":
        return "Algorithm adapter changed or is disabled"
    if snapshot["source"] == "unknown" or snapshot["room_id"] == "unassigned":
        return "Controller source and room must be configured"
    if adapter_name() == "mock" and snapshot["source"] not in ("simulation", "mock"):
        return "Mock algorithm cannot control a hardware source"
    if snapshot["clock_status"] == "unreliable" and not config["allow_unreliable_clock"]:
        return "Unreliable device clock: automatic decisions are disabled for this reading"
    measured = datetime.fromisoformat(snapshot["effective_at"].replace("Z", "+00:00")).timestamp()
    received = datetime.fromisoformat(snapshot["received_at"].replace("Z", "+00:00")).timestamp()
    if now-measured > config["max_age_seconds"] or now-received > config["max_age_seconds"] or measured > now+2:
        return "Snapshot is stale or its clock is ahead"
    latest = connection.execute("SELECT id FROM snapshots WHERE device_id=? ORDER BY telemetry_id DESC LIMIT 1", (run["device_id"],)).fetchone()
    if not latest or latest["id"] != run["snapshot_id"]:
        return "A newer reading superseded this snapshot"
    device = connection.execute("SELECT last_seen FROM devices WHERE id=?", (run["device_id"],)).fetchone()
    if device["last_seen"] is None or now-device["last_seen"] >= 30:
        return "Controller is offline"
    return None

def finish(connection, run, status, detail, output=None, command_ids=None):
    connection.execute("UPDATE automation_runs SET status=?,finished=?,detail=?,output_json=?,command_ids=? WHERE id=?",
                       (status, time.time(), detail, None if output is None else json.dumps(output), json.dumps(command_ids or []), run["id"]))
    event(connection, run["device_id"], "automation_"+status, detail, time.time())

def recover_interrupted():
    with db() as connection:
        for run in connection.execute("SELECT * FROM automation_runs WHERE status='running'").fetchall():
            finish(connection, run, "failed", "Backend restarted during algorithm evaluation; not replayed")

def process_next():
    with db() as connection:
        row = connection.execute("SELECT * FROM automation_runs WHERE status='queued' ORDER BY created,id LIMIT 1").fetchone()
        if not row:
            return False
        run = dict(row)
        snapshot = json.loads(connection.execute("SELECT payload FROM snapshots WHERE id=?", (run["snapshot_id"],)).fetchone()[0])
        blocked = block_reason(connection, run, snapshot, time.time())
        if blocked:
            finish(connection, run, "skipped", blocked)
            return True
        connection.execute("UPDATE automation_runs SET status='running',started=? WHERE id=?", (time.time(), run["id"]))
    # Never hold a database transaction while teammate code executes.
    try:
        output = AlgorithmOutput.model_validate(invoke_adapter(snapshot))
        if output.snapshot_id != run["snapshot_id"]:
            raise ValueError("Algorithm output refers to a different snapshot")
        ids = [action.appliance_id for action in output.actions]
        if len(set(ids)) != len(ids):
            raise ValueError("Algorithm returned repeated actions for one appliance")
        with db() as connection:
            # Recheck after evaluation: manual override, newer telemetry, clock and
            # offline state may have changed while the algorithm was running.
            blocked = block_reason(connection, run, snapshot, time.time())
            if blocked:
                finish(connection, run, "skipped", blocked, output.model_dump())
                return True
            config = settings(connection, run["device_id"])
            rows = {row["id"]: row for row in connection.execute("SELECT * FROM appliances WHERE device_id=?", (run["device_id"],))}
            for action in output.actions:
                if action.appliance_id not in rows or action.appliance_id not in config["allowed_appliance_ids"]:
                    raise ValueError("Algorithm targeted an unowned or non-allowlisted appliance")
            expire(connection, time.time())
            commands = []
            for action in output.actions:
                appliance = rows[action.appliance_id]
                state = action.action == "ON"
                pending = connection.execute("SELECT state FROM commands WHERE appliance_id=? AND status='pending'", (action.appliance_id,)).fetchone()
                if pending:
                    if bool(pending["state"]) == state:
                        continue  # Existing work already requests this state.
                    raise HTTPException(409, "Conflicting pending command; action batch rejected")
                if appliance["reported"] is not None and bool(appliance["reported"]) == state:
                    continue
                command = enqueue(connection, action.appliance_id, state, config["enabled_by"],
                                  f"auto:{run['id']}:{action.appliance_id}", origin="automatic",
                                  snapshot_id=run["snapshot_id"], reason=action.reason)
                commands.append(command["id"])
            finish(connection, run, "completed", f"Validated decision; queued {len(commands)} command(s)", output.model_dump(), commands)
    except subprocess.TimeoutExpired:
        with db() as connection:
            finish(connection, run, "timed_out", "Algorithm exceeded its deadline; no commands issued")
    except (ValueError, ValidationError, RuntimeError, HTTPException, OSError) as error:
        detail = error.detail if isinstance(error, HTTPException) else (
            "Algorithm output does not match the versioned schema" if isinstance(error, ValidationError) else str(error))
        with db() as connection:
            finish(connection, run, "failed", str(detail)[:300])
    return True

async def worker(stop):
    while not stop.is_set():
        try:
            worked = await asyncio.to_thread(process_next)
        except Exception:
            log.exception("Automation worker error; recovering interrupted decision")
            await asyncio.to_thread(recover_interrupted)
            worked = False
        if not worked:
            try:
                await asyncio.wait_for(stop.wait(), timeout=0.5)
            except TimeoutError:
                pass

def run_dict(row):
    result = dict(row)
    result["output"] = json.loads(result.pop("output_json")) if result["output_json"] else None
    # pop also on null so clients always get the same shape.
    result.pop("output_json", None)
    result["command_ids"] = json.loads(result["command_ids"])
    return result
