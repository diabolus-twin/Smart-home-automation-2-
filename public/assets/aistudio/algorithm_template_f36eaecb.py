"""Teammate extension point: implement only after agreeing the real algorithm contract.

Configure AUTOMATION_ADAPTER=examples.algorithm_template:decide to exercise this
no-action template. It does not claim to be the team's real algorithm.
"""
def decide(snapshot: dict) -> dict:
    # snapshot follows schemas/sensor-snapshot.schema.json.
    # Return only proposed actions; do not call ESP32s or mutate the database here.
    return {"schema_version": "1.0", "snapshot_id": snapshot["snapshot_id"], "actions": []}
