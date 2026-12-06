# Smart Home Automation — Student 2 backend

**Version 2 integration update:** Start with [TEAMMATE_HANDOFF.md](TEAMMATE_HANDOFF.md) for the complete sensor → snapshot → replaceable algorithm → command → ESP32 acknowledgement → app flow, exact examples, migration and setup. Run `python demo_integration.py` for a self-contained HTTP demonstration. The real teammate app and algorithm have not been supplied; the included mock is labelled and opt-in.

A runnable backend for a five-student smart home prototype. Your subsystem receives user requests, queues appliance commands for an ESP32, records confirmed relay states, stores sensor/security history, and produces daily/monthly energy reports.

**Implemented:** Python/FastAPI, SQLite persistence, user sessions, separate device credentials, four relays per controller, HTTP polling, acknowledgement tracking, versioned sensor snapshots, a durable automation queue with replaceable mock adapter, manual/automatic mode, security events, energy summaries, simulator, interactive API documentation, frontend client example, Docker and HTTPS deployment configuration.

**Scope:** one shared household. All locally provisioned users can control that household. This is a working educational backend, not a multi-tenant hosted service. The included ESP32 is simulated; real firmware and electrical interlocks belong to Students 3 and 4. MQTT, Firebase, Home Assistant, PPO and LLM decision making are not implemented. The reference image marks some of those as optional; HTTP and SQLite satisfy the stated transport/database choices.

## 1. Run on Windows

Install Python 3.11 or newer. Open a terminal in this folder. A Python installation is required; the Windows Store alias alone is insufficient.

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe manage.py demo
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`manage.py demo` creates the `demo` account with a **random password printed once**, one controller and four appliances. Save the password. Setup will not overwrite an existing account. Use `manage.py init` for an additional account with a password you choose; it also provisions another controller.

Alternatively, `powershell -ExecutionPolicy Bypass -File .\start.ps1` runs installation, first-time setup and the server in the current terminal. The process-scoped execution policy applies only to this script invocation.

In a second terminal, in the same folder:

```powershell
.\.venv\Scripts\python.exe simulator.py
```

Open **http://127.0.0.1:8000/docs**. This is your interactive demonstration interface. `/health` checks availability, `/openapi.json` exposes the machine-readable contract. Swagger UI assets load from a CDN, so the documentation page needs internet access; API endpoints and simulator work locally without it after installation.

On Linux/macOS use `python3 -m venv .venv` and `.venv/bin/python` in place of the Windows Python commands.

## 2. Five-minute demonstration

1. In `/docs`, expand `POST /api/auth/login`, select **Try it out**, and enter `{"username":"demo","password":"YOUR_GENERATED_PASSWORD"}`.
2. Execute and copy `access_token`. Click **Authorize** near the top and paste only the token (without the word `Bearer`).
3. Execute `GET /api/devices` and `GET /api/appliances`. Record the real controller and appliance IDs returned. A fresh database normally starts appliance IDs at 1.
4. Execute `POST /api/appliances/{appliance_id}/commands` with `{"state":true}`. Optional `Idempotency-Key` can be any unique request identifier. You receive `202` and a **pending** command.
5. The simulator prints `Channel 1 -> ON`, acknowledges it, and reports increased power. `GET /api/commands/{command_id}` becomes `acknowledged`. `GET /api/appliances` shows the confirmed state.
6. View `GET /api/telemetry` using the controller ID. View `GET /api/events` for command, motion and door history.
7. After at least two simulator samples, request `GET /api/energy/summary` with the controller ID, today's local date as `start`, tomorrow as `end`, `period=daily`, `tz=Asia/Kolkata`, and your tariff. Use `period=monthly` and a wider date range for a month report. End dates are exclusive. A short run consumes a very small fraction of one kWh.
8. Stop the simulator with Ctrl+C. After 30 seconds the controller is offline. A new command remains pending, then expires after 30 seconds; the backend never invents a successful relay action.

The simulator produces clearly synthetic BME280/PIR/MC-38/PZEM-style data. It starts all relays OFF on restart and persists its cumulative energy counter. It does not backfill fabricated historical readings. Configuration and simulator state live under `data/` and are excluded from source control.

## 3. Architecture and responsibility boundary

```mermaid
flowchart LR
  F[Student 1: mobile/web app] -->|User bearer token / HTTPS| B[Student 2: FastAPI]
  B <--> D[(SQLite database)]
  E[Student 3: ESP32 communication and rules] -->|Poll pending commands| B
  E -->|Telemetry and acknowledgement| B
  E --> H[Student 4: sensors and 4-channel relay]
  H --> P[Student 5: physical home prototype]
```

| Teammate | What you give them | What you need from them |
|---|---|---|
| Student 1, frontend | API base URL, `/docs`, `examples/frontend.js`, user login | Frontend origin for CORS; agreed labels and screens |
| Student 3, IoT/logic | `INTEGRATION.md`, device ID/token, HTTP contracts | Poll/ack implementation, synchronized ESP32 clock, safety validation, automation/manual-override rules |
| Student 4, electrical | Logical channels 1–4 and sensor units | Physical channel mapping, relay polarity, readings, electrical limits and local interlocks |
| Student 5, mechanical | Controller and appliance labels | Enclosure layout and placement for reliable Wi-Fi/sensors |

Your backend validates algorithm proposals and queues them through the same processor as manual requests. See the handoff for manual-override policy and configuring the trusted algorithm adapter. Physical safety and switching limits must also be enforced locally by firmware. The default two-second API guard is a demonstration debounce, not a load-specific safety guarantee.

## 4. Data model

| Table | Purpose |
|---|---|
| `users` | Username and salted PBKDF2 password hash |
| `sessions` | SHA-256 hashes of random bearer tokens, user reference, 12-hour expiry |
| `devices` | Controller identity, hashed device credential, last contact |
| `appliances` | Four logical channels per controller, last confirmed state/time |
| `commands` | Requested state, requester, pending/acknowledged/failed/expired status, expiry and idempotency key |
| `telemetry` | Temperature, humidity, pressure, voltage, current, power, cumulative energy, motion and door state |
| `events` | Command audit, rising motion/door events, meter resets, device/safety messages |
| `login_attempts` | Short-lived login rate-limit records |
| `snapshots` | Immutable canonical sensor JSON linked to each new telemetry record |
| `automation_settings` | Per-controller mode, revision, allowlist and limits |
| `automation_runs` | Durable decisions, outcomes and correlated command IDs |

Foreign keys link users → sessions/commands, devices → appliances/telemetry/events, and appliances → commands. The SQL schema is in `app/storage.py`. All database times are UTC epoch seconds; incoming sample timestamps must contain a timezone. Appliance state starts `null` (unknown), never assumed OFF before feedback.

## 5. API reference

| Method and route | Authentication | Purpose |
|---|---|---|
| `GET /health` | None | Availability |
| `POST /api/auth/login` | Username/password | Obtain 12-hour user session |
| `POST /api/auth/logout` | User bearer token | Revoke current session |
| `GET /api/devices` | User | Online/offline status; online means last contact under 30 seconds |
| `POST /api/devices` | User | Provision controller with four appliance names |
| `POST /api/devices/{id}/rotate-token` | User | Revoke old device credential and issue another |
| `GET /api/appliances` | User | Confirmed state and pending command |
| `POST /api/appliances/{id}/commands` | User | Queue an ON/OFF command |
| `GET /api/commands` | User | Command history, `limit` and `before` cursor |
| `GET /api/commands/{id}` | User | One command's outcome |
| `GET /api/telemetry` | User | Controller history, newest first; `device_id`, `limit`, `before` |
| `GET /api/events` | User | Events; optional `device_id`, `limit`, `before_id` |
| `GET /api/energy/summary` | User | Daily/monthly metered consumption and estimated cost |
| `GET /api/hardware/{id}/commands` | Device token | Poll active commands and heartbeat |
| `POST /api/hardware/{id}/commands/{command_id}/ack` | Device token | Confirm action or report rejection |
| `POST /api/hardware/{id}/telemetry` | Device token | Store one sensor sample and relay feedback |
| `POST /api/hardware/{id}/events` | Device token | Store safety/device/security event |

History endpoints are bounded. Use the last row's `measured`, `created` or `id` as the corresponding next-page cursor. Telemetry is ordered within each controller. Command timestamps are not a guaranteed unique cursor under simultaneous requests; use individual command IDs to track actions reliably.

## 6. Energy model

For successive cumulative meter readings, `delta_kWh = current_counter - previous_counter`. **Do not sum cumulative counters.** Cost is `delta_kWh × tariff_per_kWh`. Example: 10.0 → 10.2 kWh at 8 currency units/kWh gives 0.2 kWh and 1.6 currency units.

Intervals crossing local midnight/month boundaries are divided proportionally by elapsed seconds, assuming constant average consumption between readings. This allocation is an estimate; longer sampling gaps mean less precise timing. Intervals whose counters decrease are excluded and logged as resets. Version 2 also excludes intervals where source labels change. There is no extrapolation before the first or after the last sample. Each report bucket includes `coverage_seconds` and `has_data`; zero with no coverage means **unknown**, not proven zero usage. Monthly coverage may be partial when the selected date range includes part of a month. `savings` is null because no comparison baseline exists.

The PZEM reading represents the entire controller's meter. Per-appliance energy cannot be measured from a single shared meter without separate metering or an explicit estimation model. The API deliberately does not claim per-appliance measurements. Tariff is supplied per report; tiered/time-of-use billing and tariff history are outside this prototype.

## 7. Run tests

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest -q
```

Tests use isolated temporary databases. They verify login/revocation/expiry, device credential isolation and rotation, command idempotency/expiry/confirmation, input validation, duplicate/out-of-order telemetry, event generation, persistence and energy boundaries/reset handling. `VALIDATION.md` records the performed checks.

## 8. Files to protect and configuration

`data/device.json` contains the controller's private token. Do not commit or send it to Student 1. Only Students 2 and 3 need it. User sessions remain separate. There are no shared default passwords, public signup or hardcoded cloud secrets.

| Setting | Default | Use |
|---|---|---|
| `DATABASE_PATH` | `data/smart_home.db` | Persistent SQLite location |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated frontend origins; set before server starts |
| `DOMAIN` | None | Public hostname used by optional Caddy deployment |
| `AUTOMATION_ADAPTER` | `disabled` | `mock` for labelled simulation, or trusted `module:callable` |
| `AUTOMATION_TIMEOUT_SECONDS` | `5` | Algorithm subprocess deadline, 0.1–30 seconds |

For local Python, set variables in your shell; `.env` is not automatically loaded. Docker Compose reads `.env`. Example: `$env:CORS_ORIGINS='https://dashboard.example.com'`. Access from a LAN ESP32 requires binding the backend to `0.0.0.0` and using the computer's LAN IP, with the appropriate local firewall rule. Loopback is the safer default for the software demonstration.

## 9. Cloud/remote access

The source includes deployment configuration; **no cloud account, DNS record or public service has been created**. Follow `DEPLOYMENT.md` for a single-server HTTPS deployment with persistent storage. Run only one backend instance against the SQLite file. For multiple homes/replicas, add tenant authorization and migrate persistence to a server database first.

## Reference documentation

Implementation references: [FastAPI lifecycle](https://fastapi.tiangolo.com/advanced/events/), [FastAPI Docker deployment](https://fastapi.tiangolo.com/deployment/docker/), and [Pydantic field validation](https://docs.pydantic.dev/latest/concepts/fields/). The attached slides supplied the sensors, four-relay architecture and team boundaries; this repository defines the concrete HTTP contract.
