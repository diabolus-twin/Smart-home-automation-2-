import json
import sqlite3
import time
import uuid
from datetime import datetime, timedelta, timezone
import pytest
from app import automation
from app.storage import db, init_db, SCHEMA
from app.contracts import SensorSnapshot
from .test_backend import system, sample

@pytest.fixture
def integrated(monkeypatch, request):
    monkeypatch.setenv("AUTOMATION_ADAPTER", "mock")
    monkeypatch.setenv("AUTOMATION_WORKER_ENABLED", "0")
    client, auth, device, hardware, path = request.getfixturevalue("system")
    config = client.post(f"/api/devices/{device['id']}/integration", headers=auth,
                         json={"room_id": "living-room", "data_source": "simulation"})
    assert config.status_code == 200
    result = client.post(f"/api/devices/{device['id']}/automation", headers=auth,
                         json={"mode": "automatic", "allowed_appliance_ids": [2]})
    assert result.status_code == 200, result.text
    return client, auth, device, hardware, path

def upload(system, **changes):
    client, auth, device, hardware, path = system
    return client.post(path+"/telemetry", headers=hardware,
                       json=sample(sample_id=str(uuid.uuid4()), temperature_c=30, **changes))

def runs(system):
    client, auth, device, *_ = system
    return client.get(f"/api/devices/{device['id']}/automation/runs", headers=auth).json()

def proposal(snapshot, actions=None):
    return {"schema_version": "1.0", "snapshot_id": snapshot["snapshot_id"],
            "actions": actions if actions is not None else [{"appliance_id": 2, "action": "ON", "reason": "test"}]}

def test_end_to_end_real_mock_adapter(integrated):
    client, auth, device, hardware, path = integrated
    response = upload(integrated)
    assert response.status_code == 200
    snapshot_id = response.json()["snapshot_id"]
    snapshot = client.get(f"/api/devices/{device['id']}/snapshot", headers=auth).json()
    SensorSnapshot.model_validate(snapshot)
    assert snapshot["snapshot_id"] == snapshot_id
    assert snapshot["source"] == "simulation"
    assert snapshot["readings"]["temperature_c"] == 30
    assert automation.process_next()
    run = runs(integrated)[0]
    assert run["status"] == "completed", run
    command = client.get(path+"/commands", headers=hardware).json()["commands"][0]
    assert command["origin"] == "automatic" and command["snapshot_id"] == snapshot_id
    assert command["appliance_id"] == 2 and command["state"] is True
    assert client.get("/api/appliances", headers=auth).json()[1]["reported"] is False
    ack = client.post(path+f"/commands/{command['id']}/ack", headers=hardware, json={"success": True, "reported_state": True})
    assert ack.json()["status"] == "acknowledged"
    appliances = client.get("/api/appliances", headers=auth).json()
    assert appliances[1]["reported"] is True and appliances[1]["pending_command"] is None
    assert client.get(f"/api/commands/{command['id']}", headers=auth).json()["status"] == "acknowledged"
    assert client.get(f"/api/automation/runs/{run['id']}", headers=auth).json()["command_ids"] == [command["id"]]
    upload(integrated, relay_states=[False, True, False, False])
    assert client.get(f"/api/devices/{device['id']}/snapshot", headers=auth).json()["appliances"][1]["reported_state"] is True

@pytest.mark.parametrize("changes,status", [
    ({"device_id": "different"}, 403), ({"room_id": "another-room"}, 403), ({"source": "hardware"}, 403),
    ({"schema_version": "7"}, 422), ({"humidity_pct": 150}, 422), ({"pressure_hpa": -100}, 422),
    ({"motion": "yes"}, 422), ({"energy_kwh": "NaN"}, 422),
    ({"power_w": True}, 422),
    ({"clock_status": "unreliable"}, 422), ({"measured_at": None}, 422),
])
def test_input_contract_rejects_malformed_and_identity_spoof(integrated, changes, status):
    assert upload(integrated, **changes).status_code == status
    assert runs(integrated) == []

def test_duplicate_reading_creates_one_snapshot_and_decision(integrated):
    client, auth, device, hardware, path = integrated
    body = sample(temperature_c=30)
    first = client.post(path+"/telemetry", headers=hardware, json=body).json()
    second = client.post(path+"/telemetry", headers=hardware, json=body).json()
    assert second["duplicate"] and first["snapshot_id"] == second["snapshot_id"]
    assert len(runs(integrated)) == 1
    automation.process_next()
    assert not automation.process_next()
    assert len(client.get("/api/commands", headers=auth).json()) == 1

def test_unknown_fields_and_missing_sensors(integrated):
    client, auth, device, hardware, path = integrated
    payload = {"sample_id": "sparse", "measured_at": datetime.now(timezone.utc).isoformat(), "relay_states": [False]*4}
    assert client.post(path+"/telemetry", headers=hardware, json={**payload, "arbitrary": 2}).status_code == 422
    assert client.post(path+"/telemetry", headers=hardware, json=payload).status_code == 200
    snapshot = client.get(f"/api/devices/{device['id']}/snapshot", headers=auth).json()
    assert snapshot["energy"] is None and snapshot["readings"]["temperature_c"] is None
    automation.process_next()
    assert runs(integrated)[0]["command_ids"] == []

def test_unreliable_clock_receipt_and_default_skip(integrated):
    client, auth, device, *_ = integrated
    assert upload(integrated, clock_status="unreliable", measured_at=None).status_code == 200
    snapshot = client.get(f"/api/devices/{device['id']}/snapshot", headers=auth).json()
    assert snapshot["measured_at"] is None and snapshot["effective_at"] == snapshot["received_at"]
    assert snapshot["timestamp_basis"] == "backend_receipt"
    automation.process_next()
    assert runs(integrated)[0]["status"] == "skipped"

def test_unreliable_clock_opt_in(integrated):
    client, auth, device, *_ = integrated
    client.post(f"/api/devices/{device['id']}/automation", headers=auth,
                json={"mode": "automatic", "allowed_appliance_ids": [2], "allow_unreliable_clock": True})
    upload(integrated, clock_status="unreliable", measured_at=None)
    automation.process_next()
    assert runs(integrated)[0]["status"] == "completed"

@pytest.mark.parametrize("case", ["wrong_snapshot", "bad_action", "unknown_appliance", "duplicate_target", "missing_version", "too_many", "wrong_device"])
def test_invalid_algorithm_output_sends_no_commands(integrated, monkeypatch, case):
    client, auth, device, *_ = integrated
    second = client.post("/api/devices", headers=auth, json={"name": "Other", "appliance_names": ["a", "b", "c", "d"]}).json()
    def invalid(snapshot):
        result = proposal(snapshot)
        if case == "wrong_snapshot": result["snapshot_id"] = "other"
        if case == "bad_action": result["actions"][0]["action"] = "TOGGLE"
        if case == "unknown_appliance": result["actions"][0]["appliance_id"] = 999
        if case == "wrong_device": result["actions"][0]["appliance_id"] = 5
        if case == "duplicate_target": result["actions"] *= 2
        if case == "missing_version": result.pop("schema_version")
        if case == "too_many": result["actions"] *= 5
        return result
    monkeypatch.setattr(automation, "invoke_adapter", invalid)
    upload(integrated)
    automation.process_next()
    assert runs(integrated)[0]["status"] == "failed"
    assert client.get("/api/commands", headers=auth).json() == []

@pytest.mark.parametrize("adapter,status", [("tests.adapter_fixtures:broken", "failed"), ("tests.adapter_fixtures:slow", "timed_out")])
def test_algorithm_subprocess_failure_and_timeout(integrated, monkeypatch, adapter, status):
    client, auth, *_ = integrated
    monkeypatch.setenv("AUTOMATION_ADAPTER", adapter)
    monkeypatch.setenv("AUTOMATION_TIMEOUT_SECONDS", "0.3" if status == "timed_out" else "5")
    upload(integrated)
    automation.process_next()
    assert runs(integrated)[0]["status"] == status
    assert client.get("/api/commands", headers=auth).json() == []

def test_offline_device_before_decision(integrated):
    client, auth, *_ = integrated
    upload(integrated)
    with db() as connection:
        connection.execute("UPDATE devices SET last_seen=0")
    automation.process_next()
    assert runs(integrated)[0]["status"] == "skipped"
    assert "offline" in runs(integrated)[0]["detail"]
    assert client.get("/api/commands", headers=auth).json() == []

def test_offline_after_dispatch_expires_and_rejects_late_ack(integrated):
    client, auth, device, hardware, path = integrated
    upload(integrated)
    automation.process_next()
    command = client.get("/api/commands", headers=auth).json()[0]
    with db() as connection:
        connection.execute("UPDATE commands SET expires=0")
        connection.execute("UPDATE devices SET last_seen=0")
    assert client.get(f"/api/commands/{command['id']}", headers=auth).json()["status"] == "expired"
    assert client.get(path+"/commands", headers=hardware).json()["commands"] == []
    assert client.post(path+f"/commands/{command['id']}/ack", headers=hardware, json={"success": True, "reported_state": True}).status_code == 409
    assert client.get("/api/appliances", headers=auth).json()[1]["reported"] is False

def test_stale_reading_skipped(integrated):
    upload(integrated, measured_at=(datetime.now(timezone.utc)-timedelta(seconds=60)).isoformat())
    automation.process_next()
    assert runs(integrated)[0]["status"] == "skipped"
    assert "stale" in runs(integrated)[0]["detail"]

def test_newer_snapshot_prevents_old_algorithm_result(integrated, monkeypatch):
    def newer(snapshot):
        upload(integrated)
        return proposal(snapshot)
    monkeypatch.setattr(automation, "invoke_adapter", newer)
    upload(integrated)
    automation.process_next()
    assert any(row["status"] == "skipped" and "newer" in row["detail"] for row in runs(integrated))
    client, auth, *_ = integrated
    assert client.get("/api/commands", headers=auth).json() == []

def test_manual_override_while_algorithm_running(integrated, monkeypatch):
    client, auth, device, *_ = integrated
    def override(snapshot):
        assert client.post("/api/appliances/1/commands", headers=auth, json={"state": True}).status_code == 202
        return proposal(snapshot)
    monkeypatch.setattr(automation, "invoke_adapter", override)
    upload(integrated)
    automation.process_next()
    assert runs(integrated)[0]["status"] == "skipped"
    assert client.get(f"/api/devices/{device['id']}/automation", headers=auth).json()["mode"] == "manual"
    assert [row["origin"] for row in client.get("/api/commands", headers=auth).json()] == ["manual"]

def test_manual_mode_cancels_pending_auto_commands(integrated):
    client, auth, device, hardware, path = integrated
    upload(integrated)
    automation.process_next()
    assert client.post(f"/api/devices/{device['id']}/automation", headers=auth, json={"mode": "manual"}).status_code == 200
    assert client.get(path+"/commands", headers=hardware).json()["commands"] == []
    assert client.get("/api/commands", headers=auth).json()[0]["status"] == "failed"

def test_repeated_decision_noop(integrated):
    client, auth, *_ = integrated
    upload(integrated)
    automation.process_next()
    upload(integrated)
    automation.process_next()
    assert len(client.get("/api/commands", headers=auth).json()) == 1
    assert runs(integrated)[0]["command_ids"] == []

def test_action_batch_is_atomic_when_later_action_hits_guard(integrated, monkeypatch):
    client, auth, device, *_ = integrated
    client.post(f"/api/devices/{device['id']}/automation", headers=auth, json={"mode": "automatic", "allowed_appliance_ids": [1, 2]})
    with db() as connection:
        connection.execute("UPDATE appliances SET last_requested=? WHERE id=2", (time.time(),))
    monkeypatch.setattr(automation, "invoke_adapter", lambda snapshot: proposal(snapshot, [{"appliance_id": 1, "action": "ON"}, {"appliance_id": 2, "action": "ON"}]))
    upload(integrated)
    automation.process_next()
    assert runs(integrated)[0]["status"] == "failed"
    assert client.get("/api/commands", headers=auth).json() == []

def test_new_routes_require_user_auth(integrated):
    client, auth, device, hardware, *_ = integrated
    for suffix in ("snapshot", "automation", "automation/runs"):
        assert client.get(f"/api/devices/{device['id']}/{suffix}", headers=hardware).status_code == 401

def test_mock_cannot_enable_on_real_hardware(integrated):
    client, auth, device, *_ = integrated
    client.post(f"/api/devices/{device['id']}/integration", headers=auth, json={"room_id": "living-room", "data_source": "hardware"})
    assert client.post(f"/api/devices/{device['id']}/automation", headers=auth, json={"mode": "automatic", "allowed_appliance_ids": [2]}).status_code == 409

def test_configuration_and_restart_safety(integrated):
    client, auth, device, *_ = integrated
    assert client.post(f"/api/devices/{device['id']}/automation", headers=auth, json={"mode": "automatic", "allowed_appliance_ids": [999]}).status_code == 422
    upload(integrated)
    with db() as connection:
        connection.execute("UPDATE automation_runs SET status='running'")
    automation.recover_interrupted()
    assert runs(integrated)[0]["status"] == "failed"
    assert not automation.process_next()

def test_additive_migration_preserves_legacy_rows(tmp_path, monkeypatch):
    path = tmp_path / "legacy.db"
    connection = sqlite3.connect(path)
    connection.executescript(SCHEMA)
    connection.execute("INSERT INTO users VALUES(1,'original','existing-password-hash')")
    connection.execute("INSERT INTO devices VALUES('legacy','original device','existing-token-hash',NULL)")
    connection.execute("INSERT INTO appliances VALUES(1,'legacy',1,'Light',1,10,10)")
    connection.execute("INSERT INTO commands VALUES('old-command',1,1,1,'acknowledged',10,40,11,NULL,'old-key')")
    connection.commit()
    connection.close()
    monkeypatch.setenv("DATABASE_PATH", str(path))
    init_db()
    init_db()
    with db() as connection:
        assert connection.execute("PRAGMA user_version").fetchone()[0] == 2
        assert connection.execute("SELECT token_hash FROM devices").fetchone()[0] == "existing-token-hash"
        assert connection.execute("SELECT data_source FROM devices").fetchone()[0] == "unknown"
        assert connection.execute("SELECT reported FROM appliances").fetchone()[0] == 1
        assert connection.execute("SELECT origin FROM commands").fetchone()[0] == "manual"

def test_energy_excludes_source_switch_and_does_not_invent_savings(integrated):
    from app.energy import summarize
    from datetime import date
    first = datetime.fromisoformat("2026-12-06T00:00:00+05:30").timestamp()
    rows = [{"measured": first, "energy_kwh": 5, "data_source": "simulation"},
            {"measured": first+3600, "energy_kwh": 100, "data_source": "hardware"},
            {"measured": first+7200, "energy_kwh": 101, "data_source": "hardware"}]
    result = summarize(rows, date(2026, 12, 6), date(2026, 12, 7), "Asia/Kolkata", "daily", 8)
    assert result["total_energy_kwh"] == 1
    assert result["source_change_intervals_excluded"] == 1
    assert result["buckets"][0]["estimated_cost"] == 8
    client, auth, device, *_ = integrated
    response = client.get("/api/energy/summary", headers=auth, params={"device_id": device["id"], "start": "2026-12-06", "end": "2026-12-07"})
    assert response.json()["savings"] is None
