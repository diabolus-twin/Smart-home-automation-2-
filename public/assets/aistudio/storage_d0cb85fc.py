"""SQLite persistence for one household. All timestamps are UTC epoch seconds."""
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (address TEXT NOT NULL, created REAL NOT NULL);
CREATE INDEX IF NOT EXISTS login_time ON login_attempts(address, created);
CREATE TABLE IF NOT EXISTS devices (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL, last_seen REAL
);
CREATE TABLE IF NOT EXISTS appliances (
 id INTEGER PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id),
 channel INTEGER NOT NULL CHECK(channel BETWEEN 1 AND 4), name TEXT NOT NULL,
 reported INTEGER, reported_at REAL, last_requested REAL,
 UNIQUE(device_id, channel)
);
CREATE TABLE IF NOT EXISTS commands (
 id TEXT PRIMARY KEY, appliance_id INTEGER NOT NULL REFERENCES appliances(id),
 user_id INTEGER NOT NULL REFERENCES users(id), state INTEGER NOT NULL,
 status TEXT NOT NULL, created REAL NOT NULL, expires REAL NOT NULL,
 finished REAL, reason TEXT, request_key TEXT, UNIQUE(user_id, request_key)
);
CREATE INDEX IF NOT EXISTS commands_appliance ON commands(appliance_id, created);
CREATE TABLE IF NOT EXISTS telemetry (
 id INTEGER PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id),
 sample_id TEXT NOT NULL, measured REAL NOT NULL, received REAL NOT NULL,
 temperature_c REAL, humidity_pct REAL, pressure_hpa REAL,
 voltage_v REAL, current_a REAL, power_w REAL, energy_kwh REAL,
 motion INTEGER, door_open INTEGER, UNIQUE(device_id, sample_id), UNIQUE(device_id, measured)
);
CREATE INDEX IF NOT EXISTS telemetry_device_time ON telemetry(device_id, measured);
CREATE TABLE IF NOT EXISTS events (
 id INTEGER PRIMARY KEY, device_id TEXT REFERENCES devices(id), kind TEXT NOT NULL,
 message TEXT NOT NULL, created REAL NOT NULL
);
"""

@contextmanager
def db():
    path = Path(os.environ.get("DATABASE_PATH", "data/smart_home.db"))
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=15)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    try:
        # Serialize read/modify/write operations, including duplicate requests.
        connection.execute("BEGIN IMMEDIATE")
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()

def init_db():
    with db() as connection:
        connection.executescript(SCHEMA)
    from .migrations import migrate
    migrate()

def event(connection, device_id, kind, message, now):
    connection.execute("INSERT INTO events(device_id,kind,message,created) VALUES(?,?,?,?)",
                       (device_id, kind, message, now))
