"""Local account/controller provisioning; deliberately no public signup endpoint."""
import argparse
import getpass
import json
import os
import sqlite3
import uuid
from pathlib import Path
from app.security import digest, new_token, password_hash
from app.storage import db, init_db

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["init", "demo"])
    args = parser.parse_args()
    init_db()
    username = "demo" if args.action == "demo" else input("Username: ").strip()
    password = new_token()[:20] if args.action == "demo" else getpass.getpass("Password (at least 12 characters): ")
    if not 1 <= len(username) <= 64 or not 12 <= len(password) <= 256:
        raise SystemExit("Username must have 1–64 characters; password must have 12–256 characters.")
    identifier, token = str(uuid.uuid4()), new_token()
    try:
        with db() as connection:
            connection.execute("INSERT INTO users(username,password_hash) VALUES(?,?)", (username, password_hash(password)))
            connection.execute("INSERT INTO devices(id,name,token_hash,room_id,data_source) VALUES(?,?,?,?,?)",
                               (identifier, "ESP32 living room", digest(token), "living-room", "simulation" if args.action == "demo" else "hardware"))
            for channel, name in enumerate(["Living room light", "Fan", "Porch light", "Auxiliary relay"], 1):
                connection.execute("INSERT INTO appliances(device_id,channel,name) VALUES(?,?,?)", (identifier, channel, name))
    except sqlite3.IntegrityError:
        raise SystemExit("Username already exists. Existing data was preserved; use another username with init.")
    directory = Path(os.environ.get("DATABASE_PATH", "data/smart_home.db")).parent
    config = directory / ("device.json" if not (directory / "device.json").exists() else f"device-{identifier}.json")
    config.write_text(json.dumps({"device_id": identifier, "device_token": token}, indent=2), encoding="utf-8")
    print(f"Created user: {username}")
    if args.action == "demo":
        print(f"Generated demo password (save it now): {password}")
    print(f"Device ID: {identifier}\nPrivate simulator configuration: {config}")
    print("Run: python -m uvicorn app.main:app --host 127.0.0.1 --port 8000")
    print("Then in another terminal: python simulator.py")
    print("Interactive API: http://127.0.0.1:8000/docs")

if __name__ == "__main__":
    main()
