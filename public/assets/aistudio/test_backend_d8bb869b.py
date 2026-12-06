import time
from datetime import date, datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.security import password_hash
from app.storage import db
from app.energy import summarize

@pytest.fixture
def system(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "test.db"))
    with TestClient(app) as client:
        with db() as connection:
            connection.execute("INSERT INTO users(username,password_hash) VALUES(?,?)", ("student2", password_hash("a-long-test-password")))
        login = client.post("/api/auth/login", json={"username": "student2", "password": "a-long-test-password"})
        auth = {"Authorization": "Bearer "+login.json()["access_token"]}
        device = client.post("/api/devices", headers=auth, json={"name": "Test ESP32", "appliance_names": ["Light", "Fan", "Porch", "Aux"]}).json()
        hardware = {"X-Device-Token": device["device_token"]}
        path = "/api/hardware/"+device["id"]
        yield client, auth, device, hardware, path

def sample(**kwargs):
    return {"sample_id": "sample-1", "measured_at": datetime.now(timezone.utc).isoformat(),
            "temperature_c": 26, "energy_kwh": 10.0, "relay_states": [False]*4, **kwargs}

def test_authentication_and_logout(system):
    client, auth, *_ = system
    assert client.get("/api/appliances").status_code == 401
    assert client.post("/api/auth/login", json={"username": "student2", "password": "wrong"}).status_code == 401
    assert client.get("/api/appliances", headers=auth).status_code == 200
    assert client.post("/api/auth/logout", headers=auth).status_code == 200
    assert client.get("/api/appliances", headers=auth).status_code == 401

def test_expired_session(system):
    client, auth, *_ = system
    with db() as connection:
        connection.execute("UPDATE sessions SET expires=0")
    assert client.get("/api/events", headers=auth).status_code == 401

def test_login_rate_limit(system):
    client, *_ = system
    with db() as connection:
        connection.executemany("INSERT INTO login_attempts VALUES(?,?)", [("testclient", time.time())]*10)
    assert client.post("/api/auth/login", json={"username": "student2", "password": "a-long-test-password"}).status_code == 429

def test_command_round_trip_and_idempotency(system):
    client, auth, device, hardware, path = system
    headers = {**auth, "Idempotency-Key": "request-123"}
    first = client.post("/api/appliances/1/commands", headers=headers, json={"state": True})
    assert first.status_code == 202
    command = first.json()
    assert client.post("/api/appliances/1/commands", headers=headers, json={"state": True}).json()["id"] == command["id"]
    assert client.post("/api/appliances/1/commands", headers=headers, json={"state": False}).status_code == 409
    assert client.get("/api/appliances", headers=auth).json()[0]["reported"] is None
    pending = client.get(path+"/commands", headers=hardware).json()["commands"]
    assert pending[0]["channel"] == 1
    ack = {"success": True, "reported_state": True}
    assert client.post(path+"/commands/"+command["id"]+"/ack", headers=hardware, json=ack).json()["status"] == "acknowledged"
    assert client.post(path+"/commands/"+command["id"]+"/ack", headers=hardware, json=ack).json()["duplicate"]
    assert client.get("/api/appliances", headers=auth).json()[0]["reported"] is True
    assert client.get(path+"/commands", headers=hardware).json()["commands"] == []

def test_pending_and_switching_guards(system):
    client, auth, device, hardware, path = system
    command = client.post("/api/appliances/1/commands", headers=auth, json={"state": True}).json()
    assert client.post("/api/appliances/1/commands", headers=auth, json={"state": False}).status_code == 409
    client.post(path+"/commands/"+command["id"]+"/ack", headers=hardware, json={"success": True, "reported_state": True})
    assert client.post("/api/appliances/1/commands", headers=auth, json={"state": False}).status_code == 429

def test_expired_command_not_executed(system):
    client, auth, device, hardware, path = system
    command = client.post("/api/appliances/1/commands", headers=auth, json={"state": True}).json()
    with db() as connection:
        connection.execute("UPDATE commands SET expires=0")
    assert client.get(path+"/commands", headers=hardware).json()["commands"] == []
    assert client.get("/api/commands/"+command["id"], headers=auth).json()["status"] == "expired"
    assert client.post(path+"/commands/"+command["id"]+"/ack", headers=hardware, json={"success": True, "reported_state": True}).status_code == 409

def test_failed_and_mismatched_ack(system):
    client, auth, device, hardware, path = system
    command = client.post("/api/appliances/1/commands", headers=auth, json={"state": True}).json()
    url = path+"/commands/"+command["id"]+"/ack"
    assert client.post(url, headers=hardware, json={"success": True, "reported_state": False}).status_code == 422
    assert client.post(url, headers=hardware, json={"success": False, "reason": "Safety interlock"}).json()["status"] == "failed"
    assert client.get("/api/appliances", headers=auth).json()[0]["reported"] is None

def test_device_isolation_and_rotation(system):
    client, auth, device, hardware, path = system
    second = client.post("/api/devices", headers=auth, json={"name": "Second", "appliance_names": ["A", "B", "C", "D"]}).json()
    assert client.get(path+"/commands", headers={"X-Device-Token": second["device_token"]}).status_code == 401
    command = client.post("/api/appliances/1/commands", headers=auth, json={"state": True}).json()
    assert client.post("/api/hardware/"+second["id"]+"/commands/"+command["id"]+"/ack", headers={"X-Device-Token": second["device_token"]}, json={"success": True, "reported_state": True}).status_code == 404
    rotated = client.post("/api/devices/"+device["id"]+"/rotate-token", headers=auth).json()
    assert client.get(path+"/commands", headers=hardware).status_code == 401
    assert client.get(path+"/commands", headers={"X-Device-Token": rotated["device_token"]}).status_code == 200
    assert client.get("/api/appliances", headers={"Authorization": "Bearer "+rotated["device_token"]}).status_code == 401

def test_telemetry_dedup_events_and_reset(system):
    client, auth, device, hardware, path = system
    first = sample(measured_at=(datetime.now(timezone.utc)-timedelta(seconds=10)).isoformat(), door_open=True)
    assert client.post(path+"/telemetry", headers=hardware, json=first).status_code == 200
    assert client.post(path+"/telemetry", headers=hardware, json=first).json()["duplicate"]
    second = sample(sample_id="sample-2", energy_kwh=0.1, door_open=True)
    assert client.post(path+"/telemetry", headers=hardware, json=second).status_code == 200
    rows = client.get("/api/telemetry", headers=auth, params={"device_id": device["id"]}).json()
    assert len(rows) == 2
    events = client.get("/api/events", headers=auth).json()
    assert sum(row["kind"] == "door_open" for row in events) == 1
    assert sum(row["kind"] == "meter_reset" for row in events) == 1

@pytest.mark.parametrize("change", [{"humidity_pct": 101}, {"power_w": -1}, {"relay_states": [False]},
    {"relay_states": ["false"]*4}, {"measured_at": "2026-12-05T10:00:00"}, {"unexpected": 4},
    {"measured_at": "2099-01-01T00:00:00Z"}, {"energy_kwh": "NaN"}])
def test_invalid_telemetry_rejected(system, change):
    client, auth, device, hardware, path = system
    assert client.post(path+"/telemetry", headers=hardware, json=sample(**change)).status_code == 422

def test_old_sample_cannot_overwrite_new_state(system):
    client, auth, device, hardware, path = system
    client.post(path+"/telemetry", headers=hardware, json=sample(relay_states=[True]*4))
    old = sample(sample_id="old", measured_at=(datetime.now(timezone.utc)-timedelta(hours=1)).isoformat())
    assert client.post(path+"/telemetry", headers=hardware, json=old).status_code == 409
    assert client.get("/api/appliances", headers=auth).json()[0]["reported"] is True

def test_online_status(system):
    client, auth, device, hardware, path = system
    assert client.get("/api/devices", headers=auth).json()[0]["online"] is False
    client.get(path+"/commands", headers=hardware)
    assert client.get("/api/devices", headers=auth).json()[0]["online"] is True
    with db() as connection:
        connection.execute("UPDATE devices SET last_seen=?", (time.time()-40,))
    assert client.get("/api/devices", headers=auth).json()[0]["online"] is False

def test_energy_boundary_and_reset_math():
    def row(iso, energy):
        return {"measured": datetime.fromisoformat(iso).timestamp(), "energy_kwh": energy}
    rows = [row("2026-01-31T23:00:00+05:30", 100), row("2026-02-01T01:00:00+05:30", 102)]
    result = summarize(rows, date(2026, 1, 31), date(2026, 2, 2), "Asia/Kolkata", "daily", 8)
    assert [x["energy_kwh"] for x in result["buckets"]] == [1, 1]
    assert [x["estimated_cost"] for x in result["buckets"]] == [8, 8]
    monthly = summarize(rows, date(2026, 1, 31), date(2026, 2, 2), "Asia/Kolkata", "monthly", 8)
    assert [x["period"] for x in monthly["buckets"]] == ["2026-01", "2026-02"]
    rows.append(row("2026-02-01T02:00:00+05:30", 0))
    reset = summarize(rows, date(2026, 1, 31), date(2026, 2, 2), "Asia/Kolkata", "daily", 8)
    assert reset["meter_reset_intervals_excluded"] == 1
    assert reset["total_energy_kwh"] == 2

def test_energy_api_and_missing_data(system):
    client, auth, device, *_ = system
    params = {"device_id": device["id"], "start": "2026-01-01", "end": "2026-01-03"}
    response = client.get("/api/energy/summary", headers=auth, params=params)
    assert response.status_code == 200
    assert not response.json()["buckets"][0]["has_data"]
    with db() as connection:
        for sample_id, measured, energy in [("a", "2026-01-01T00:00:00+05:30", 1), ("b", "2026-01-02T00:00:00+05:30", 3)]:
            connection.execute("INSERT INTO telemetry(device_id,sample_id,measured,received,energy_kwh) VALUES(?,?,?,?,?)", (device["id"], sample_id, datetime.fromisoformat(measured).timestamp(), time.time(), energy))
    response = client.get("/api/energy/summary", headers=auth, params={**params, "tariff": 8})
    assert response.json()["total_energy_kwh"] == 2
    assert response.json()["buckets"][0]["estimated_cost"] == 16
    assert client.get("/api/energy/summary", headers=auth, params={**params, "tz": "bad/timezone"}).status_code == 422
    assert client.get("/api/energy/summary", headers=auth, params={**params, "end": "2025-01-01"}).status_code == 422

def test_openapi_contract(system):
    client, *_ = system
    assert client.get("/docs").status_code == 200
    schema = client.get("/openapi.json").json()
    assert "/api/hardware/{device_id}/telemetry" in schema["paths"]
    assert "/api/energy/summary" in schema["paths"]

def test_nonfinite_json_returns_validation_error(system):
    import json
    client, auth, device, hardware, path = system
    body = json.dumps(sample(energy_kwh=float("nan")))
    response = client.post(path+"/telemetry", headers={**hardware, "Content-Type": "application/json"}, content=body)
    assert response.status_code == 422

def test_command_input_validation(system):
    client, auth, *_ = system
    assert client.post("/api/appliances/1/commands", headers=auth, json={"state": "false"}).status_code == 422
    assert client.post("/api/appliances/999/commands", headers=auth, json={"state": True}).status_code == 404

def test_database_persists_across_app_restart(system):
    client, auth, device, hardware, path = system
    client.post(path+"/telemetry", headers=hardware, json=sample())
    with TestClient(app) as restarted:
        history = restarted.get("/api/telemetry", headers=auth, params={"device_id": device["id"]})
        assert history.status_code == 200
        assert len(history.json()) == 1
