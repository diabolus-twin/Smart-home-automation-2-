"""Simulated ESP32: polls commands, acknowledges relays, sends BME/PIR/PZEM data."""
import argparse
import json
import math
import random
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

def call(base, path, token, payload=None):
    headers = {"X-Device-Token": token, "Content-Type": "application/json"}
    request = Request(base.rstrip("/")+path, data=None if payload is None else json.dumps(payload).encode(), headers=headers)
    with urlopen(request, timeout=10) as response:
        return json.load(response)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    parser.add_argument("--config", default="data/device.json")
    parser.add_argument("--interval", type=float, default=2)
    parser.add_argument("--cycles", type=int, default=0, help="0 runs until Ctrl+C")
    parser.add_argument("--temperature", type=float, default=26, help="Use 30 for the mock automation demo")
    args = parser.parse_args()
    if not math.isfinite(args.interval) or args.interval < 0.2 or args.cycles < 0 or not -40 <= args.temperature <= 85:
        parser.error("interval must be >= 0.2 seconds and cycles must be >= 0")
    config_path = Path(args.config)
    config = json.loads(config_path.read_text(encoding="utf-8"))
    state_path = config_path.with_name(config_path.stem+"-simulator-state.json")
    saved = json.loads(state_path.read_text()) if state_path.exists() else {}
    energy = saved.get("energy_kwh", 0.0)
    # Start OFF on simulator restart. Persist energy so restarts do not fabricate resets.
    states, last, count = [False]*4, time.monotonic(), 0
    pending_acks = {}
    path = "/api/hardware/"+config["device_id"]
    print("SIMULATION ONLY — no physical appliances are connected. Ctrl+C stops.")
    try:
        while not args.cycles or count < args.cycles:
            now = time.monotonic()
            power = sum(watts for watts, on in zip([12, 60, 9, 25], states) if on)
            energy += power * (now-last)/3_600_000
            last = now
            state_path.write_text(json.dumps({"energy_kwh": energy}), encoding="utf-8")
            try:
                # Retry acknowledgement without re-applying the command.
                for command_id, payload in list(pending_acks.items()):
                    try:
                        call(args.url, path+"/commands/"+command_id+"/ack", config["device_token"], payload)
                        del pending_acks[command_id]
                    except HTTPError as error:
                        if error.code in (404, 409):
                            del pending_acks[command_id]
                        else:
                            raise
                response = call(args.url, path+"/commands", config["device_token"])
                for command in response["commands"]:
                    if command["id"] in pending_acks or command["expires"] <= time.time():
                        continue
                    states[command["channel"]-1] = command["state"]
                    payload = {"success": True, "reported_state": command["state"]}
                    pending_acks[command["id"]] = payload
                    call(args.url, path+"/commands/"+command["id"]+"/ack", config["device_token"], payload)
                    del pending_acks[command["id"]]
                    print(f"Channel {command['channel']} -> {'ON' if command['state'] else 'OFF'}")
                power = sum(watts for watts, on in zip([12, 60, 9, 25], states) if on)
                payload = {"sample_id": str(uuid.uuid4()), "measured_at": datetime.now(timezone.utc).isoformat(),
                           "source": "simulation", "temperature_c": args.temperature, "humidity_pct": 55,
                           "pressure_hpa": 1013, "voltage_v": 230, "current_a": round(power/230, 4),
                           "power_w": power, "energy_kwh": energy, "motion": count % 15 == 0,
                           "door_open": count % 20 == 0, "relay_states": states}
                call(args.url, path+"/telemetry", config["device_token"], payload)
                print(f"Telemetry #{count+1}: {power} W, {energy:.6f} kWh, relays={states}")
            except (HTTPError, URLError, TimeoutError, OSError) as error:
                print(f"Connection/API error; retrying: {error}")
            count += 1
            if not args.cycles or count < args.cycles:
                time.sleep(args.interval)
    except KeyboardInterrupt:
        print("\nSimulator stopped.")

if __name__ == "__main__":
    main()
