"""Additive, repeatable migration; existing rows and API identifiers survive."""
from .storage import db

def migrate():
    with db() as connection:
        additions = {
            "devices": {"room_id": "TEXT NOT NULL DEFAULT 'unassigned'", "data_source": "TEXT NOT NULL DEFAULT 'unknown'"},
            "telemetry": {"clock_status": "TEXT NOT NULL DEFAULT 'reliable'", "device_measured": "REAL",
                          "data_source": "TEXT NOT NULL DEFAULT 'unknown'", "room_id": "TEXT NOT NULL DEFAULT 'unassigned'"},
            "commands": {"origin": "TEXT NOT NULL DEFAULT 'manual'", "snapshot_id": "TEXT", "decision_reason": "TEXT"},
        }
        for table, fields in additions.items():
            present = {row["name"] for row in connection.execute(f"PRAGMA table_info({table})")}
            for name, definition in fields.items():
                if name not in present:
                    connection.execute(f"ALTER TABLE {table} ADD COLUMN {name} {definition}")
        statements = [
            """CREATE TABLE IF NOT EXISTS automation_settings (
              device_id TEXT PRIMARY KEY REFERENCES devices(id), mode TEXT NOT NULL DEFAULT 'manual',
              enabled_by INTEGER REFERENCES users(id), revision INTEGER NOT NULL DEFAULT 0,
              max_age_seconds INTEGER NOT NULL DEFAULT 30, min_switch_seconds INTEGER NOT NULL DEFAULT 2,
              allow_unreliable_clock INTEGER NOT NULL DEFAULT 0, allowed_appliance_ids TEXT NOT NULL DEFAULT '[]')""",
            """CREATE TABLE IF NOT EXISTS snapshots (
              id TEXT PRIMARY KEY, telemetry_id INTEGER UNIQUE NOT NULL REFERENCES telemetry(id),
              device_id TEXT NOT NULL REFERENCES devices(id), created REAL NOT NULL, payload TEXT NOT NULL)""",
            "CREATE INDEX IF NOT EXISTS snapshots_device ON snapshots(device_id,telemetry_id)",
            """CREATE TABLE IF NOT EXISTS automation_runs (
              id TEXT PRIMARY KEY, snapshot_id TEXT UNIQUE NOT NULL REFERENCES snapshots(id),
              device_id TEXT NOT NULL REFERENCES devices(id), revision INTEGER NOT NULL, adapter TEXT NOT NULL,
              status TEXT NOT NULL, created REAL NOT NULL, started REAL, finished REAL,
              detail TEXT, output_json TEXT, command_ids TEXT NOT NULL DEFAULT '[]')""",
            "CREATE INDEX IF NOT EXISTS automation_queue ON automation_runs(status,created)",
        ]
        for statement in statements:
            connection.execute(statement)
        connection.execute("PRAGMA user_version=2")
