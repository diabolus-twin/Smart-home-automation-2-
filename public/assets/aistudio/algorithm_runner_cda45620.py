"""Trusted adapter subprocess: JSON on stdin -> JSON on stdout.

Replace the mock with a server-configured Python callable decide(snapshot: dict).
This is a provisional contract, not an assertion about the teammate's code.
"""
import contextlib
import importlib
import json
import sys

def mock_decide(snapshot):
    # Demonstration only: temperature >= 28 C turns logical channel 2 ON.
    # No trained model, no Gemini invocation, no electrical safety claim.
    actions = []
    temperature = snapshot["readings"]["temperature_c"]
    fan = next((item for item in snapshot["appliances"] if item["channel"] == 2), None)
    if temperature is not None and fan:
        actions.append({"appliance_id": fan["appliance_id"], "action": "ON" if temperature >= 28 else "OFF",
                        "reason": "MOCK ONLY: channel 2 follows a 28 C demonstration threshold"})
    return {"schema_version": "1.0", "snapshot_id": snapshot["snapshot_id"], "actions": actions}

def main():
    adapter = sys.argv[1]
    snapshot = json.load(sys.stdin)
    with contextlib.redirect_stdout(sys.stderr):
        if adapter == "mock":
            result = mock_decide(snapshot)
        else:
            module, name = adapter.split(":", 1)
            result = getattr(importlib.import_module(module), name)(snapshot)
    print(json.dumps(result, allow_nan=False))

if __name__ == "__main__":
    main()
