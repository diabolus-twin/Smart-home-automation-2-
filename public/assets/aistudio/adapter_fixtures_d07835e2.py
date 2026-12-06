"""Only used by subprocess timeout/error tests."""
import time

def slow(snapshot):
    time.sleep(2)
    return {"schema_version": "1.0", "snapshot_id": snapshot["snapshot_id"], "actions": []}

def broken(snapshot):
    raise RuntimeError("Intentional test failure")
