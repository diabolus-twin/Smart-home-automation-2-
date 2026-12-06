"""Self-contained real HTTP demo. Uses a temporary DB and stops its server on exit."""
import argparse
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from urllib.request import Request, urlopen

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--report", help="Optional JSON result filename; contains no credentials")
    args = parser.parse_args()
    project = Path(__file__).resolve().parent
    env = os.environ.copy()
    env.update(AUTOMATION_ADAPTER="mock", AUTOMATION_WORKER_ENABLED="1", AUTOMATION_TIMEOUT_SECONDS="5")
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    base = f"http://127.0.0.1:{port}"

    def request(path, data=None, token=None, device_token=None):
        headers = {"Content-Type": "application/json"}
        if token: headers["Authorization"] = "Bearer "+token
        if device_token: headers["X-Device-Token"] = device_token
        req = Request(base+path, data=None if data is None else json.dumps(data).encode(), headers=headers)
        with urlopen(req, timeout=10) as response:
            return json.load(response)

    def wait_for(check, timeout=15):
        deadline = time.monotonic()+timeout
        while time.monotonic() < deadline:
            result = check()
            if result: return result
            time.sleep(0.15)
        raise RuntimeError("Timed out waiting for demo step")

    with tempfile.TemporaryDirectory(prefix="smart-home-demo-") as temp:
        env["DATABASE_PATH"] = str(Path(temp) / "demo.db")
        setup = subprocess.run([sys.executable, "manage.py", "demo"], cwd=project, env=env, capture_output=True, text=True, check=True, creationflags=flags)
        password = re.search(r"Generated demo password \(save it now\): (.+)", setup.stdout).group(1).strip()
        config = json.loads((Path(temp) / "device.json").read_text())
        log_path = Path(temp) / "server.log"
        with log_path.open("w", encoding="utf-8") as log:
            server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port), "--workers", "1"], cwd=project, env=env, stdout=log, stderr=log, creationflags=flags)
            try:
                def ready():
                    if server.poll() is not None: raise RuntimeError("Demo server exited; "+log_path.read_text())
                    try: return request("/health")
                    except OSError: return None
                wait_for(ready)
                token = request("/api/auth/login", {"username": "demo", "password": password})["access_token"]
                device_id = config["device_id"]
                appliances = request("/api/appliances", token=token)
                fan = next(item for item in appliances if item["device_id"] == device_id and item["channel"] == 2)
                request(f"/api/devices/{device_id}/automation", {"mode": "automatic", "allowed_appliance_ids": [fan["id"]]}, token)
                print("1. Enabled the clearly labelled mock adapter for a simulation controller.")
                path = f"/api/hardware/{device_id}"
                body = {"schema_version": "1.0", "device_id": device_id, "room_id": "living-room", "source": "simulation",
                        "sample_id": "demo-reading-1", "clock_status": "reliable", "measured_at": datetime.now(timezone.utc).isoformat(),
                        "temperature_c": 30, "humidity_pct": 55, "pressure_hpa": 1013, "motion": True,
                        "door_open": False, "relay_states": [False]*4}
                received = request(path+"/telemetry", body, device_token=config["device_token"])
                duplicate = request(path+"/telemetry", body, device_token=config["device_token"])
                assert duplicate["duplicate"] and duplicate["snapshot_id"] == received["snapshot_id"]
                print("2. Stored sensor JSON; an identical retry reused the snapshot.")
                def completed():
                    rows = request(f"/api/devices/{device_id}/automation/runs", token=token)
                    if rows and rows[0]["status"] in ("failed", "timed_out", "skipped"):
                        raise RuntimeError(str(rows[0]))
                    return rows[0] if rows and rows[0]["status"] == "completed" else None
                run = wait_for(completed)
                pending = request(path+"/commands", device_token=config["device_token"])["commands"]
                assert len(pending) == 1 and pending[0]["appliance_id"] == fan["id"] and pending[0]["state"]
                command = pending[0]
                assert command["id"] in run["command_ids"] and command["snapshot_id"] == received["snapshot_id"]
                assert request("/api/appliances", token=token)[1]["reported"] is False
                print("3. Algorithm proposed fan ON; shared processor queued one correlated command.")
                # ESP32 mock applies the requested boolean state, then acknowledges its command ID.
                request(path+f"/commands/{command['id']}/ack", {"success": True, "reported_state": True}, device_token=config["device_token"])
                print("4. ESP32 mock confirmed the relay action.")
                # Pause new decisions to demonstrate state feedback independently.
                request(f"/api/devices/{device_id}/automation", {"mode": "manual"}, token)
                body.update(sample_id="demo-reading-2", measured_at=datetime.now(timezone.utc).isoformat(), relay_states=[False, True, False, False])
                request(path+"/telemetry", body, device_token=config["device_token"])
                snapshot = request(f"/api/devices/{device_id}/snapshot", token=token)
                status = request(f"/api/commands/{command['id']}", token=token)
                current = request("/api/appliances", token=token)[1]
                assert status["status"] == "acknowledged" and current["reported"] and snapshot["appliances"][1]["reported_state"]
                assert not request(path+"/commands", device_token=config["device_token"])["commands"]
                assert len(request(f"/api/devices/{device_id}/automation/runs", token=token)) == 1
                report = {"result": "PASS", "transport": "real loopback HTTP", "adapter": "mock subprocess",
                          "reading_receipt": "stored", "duplicate_reading": "same snapshot, one decision",
                          "algorithm_status": run["status"], "command_status": status["status"],
                          "app_reported_fan_state": current["reported"], "updated_snapshot_state": True,
                          "actual_hardware_tested": False, "teammate_app_tested": False}
                if args.report:
                    Path(args.report).write_text(json.dumps(report, indent=2)+"\n", encoding="utf-8")
                print("5. App endpoints show acknowledged command and confirmed fan ON. PASS.")
            finally:
                server.terminate()
                try: server.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(timeout=5)

if __name__ == "__main__":
    main()
