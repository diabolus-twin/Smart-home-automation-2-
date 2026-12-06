# Start here — app and algorithm integration

This package extends the existing Python FastAPI + SQLite backend. It is a backend service, not a frontend project to paste wholesale into Google AI Studio. Keep the backend running separately; the app calls its HTTPS/HTTP endpoints. No Gemini API key is needed by this backend.

**Status of the contract:** no teammate app code, algorithm code, API calls or sample payloads were available. The schemas below are the implemented **provisional contract**, ready for the team to adopt or adapt. Compatibility with the actual app/algorithm has not been established. The mock is explicitly a demonstration, not the teammate's algorithm.

```mermaid
flowchart LR
  E[ESP32 or mock] -->|Authenticated telemetry| B[Backend validation]
  B --> S[(Stored JSON snapshot)]
  S --> A[Replaceable algorithm adapter]
  A -->|Proposed ON/OFF actions| C[Validation and shared command processor]
  C -->|HTTP polling| E
  E -->|Command-ID acknowledgement| R[(Command status and reported state)]
  S --> P[App through authenticated API]
  R --> P
  P -->|Manual command or mode change| C
```

## What to give the teammate

Send the whole `smart-home-backend.zip`. For building the app, give Google AI Studio these specific files as context:

1. `TEAMMATE_HANDOFF.md` — this guide.
2. `openapi.json` — complete exact endpoint and request contract.
3. `schemas/sensor-snapshot.schema.json` and `schemas/algorithm-output.schema.json`.
4. `examples/sensor-snapshot.json`, `examples/algorithm-output.json` and `examples/frontend.js`.

Never upload `data/`, passwords, user session tokens or `data/device.json`. Those are private runtime files, not part of the delivery ZIP.

## Suggested instruction to paste into Google AI Studio

> Integrate our existing app with the attached FastAPI backend contract. Use a configurable backend base URL. Do not replace the backend with Firebase or invent API routes. Implement login with POST /api/auth/login and use the returned bearer token for app requests. Discover device and appliance IDs from GET /api/devices and GET /api/appliances. Show latest readings from GET /api/devices/{device_id}/snapshot, including timestamps and the source label. Use GET /api/appliances for current reported state; a snapshot is immutable and may predate a command acknowledgement. Send manual ON/OFF commands to POST /api/appliances/{appliance_id}/commands with a boolean state and a stable Idempotency-Key when retrying. A 202 response means pending, not successful execution. Poll the returned command ID until acknowledged, failed or expired. Show online/offline state from GET /api/devices and automatic/manual mode from GET /api/devices/{device_id}/automation. Use the documented POST automation endpoint for mode changes. Show algorithm-run errors separately from command outcomes. Do not expose device tokens or Gemini secrets in the browser. Do not display invented energy savings. Handle 401, 409, 422 and 429 errors visibly. The actual team algorithm has not yet been integrated; the included mock is only a demonstration. Follow openapi.json and TEAMMATE_HANDOFF.md exactly, and ask us about mismatches with existing app code.

## Existing functionality assessed

Inspected `app/main.py`, `app/models.py`, `app/storage.py`, `app/security.py`, `app/energy.py`, `simulator.py`, `examples/frontend.js` and the existing tests.

| Capability | Existing implementation | Integration extension |
|---|---|---|
| User access | Hashed passwords, 12-hour bearer sessions, logout, login limiter | Reused |
| Appliance control | Boolean ON/OFF, command UUIDs, idempotency, 30-second expiry | Shared processor for manual and automatic actions |
| Controller communication | HTTP polling with controller-specific token; no MQTT | Same polling and acknowledgements |
| Status | Pending/acknowledged/failed/expired; reported state separate | Adds command origin, snapshot correlation and algorithm-run status |
| Telemetry | Validated BME/PIR/door/PZEM-style values; history and duplicate IDs | Adds room/source/clock metadata and immutable canonical snapshots |
| Energy reports | Cumulative kWh deltas, daily/monthly allocation, tariff costs | Adds source provenance and excludes source-change intervals; no savings baseline |
| Automation | No adapter, job processing or mode/override implementation | Persistent decision queue, bounded adapter process, allowlist and manual override |
| App contract | Example JavaScript client only; no real teammate app supplied | Expanded client, OpenAPI, schemas and examples |

All original 25 tests were retained. See `VALIDATION.md` for the current executed results.

## Run locally, including one-command demonstration

Open PowerShell **inside the extracted `smart-home-backend` folder**. Install Python 3.11+ if needed.

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe demo_integration.py
.\.venv\Scripts\python.exe -m pytest -q
```

`demo_integration.py` launches its own backend on a free loopback port, provisions temporary credentials, sends simulated sensor data, runs the mock algorithm, polls the generated command as an ESP32 mock, acknowledges it, verifies app-visible state, then stops the server and removes its temporary database. It does not change an existing `data/smart_home.db`. No existing server needs to be running.

To run a persistent backend for your teammate's app:

```powershell
# Run provisioning once for a fresh database; save the printed password.
.\.venv\Scripts\python.exe manage.py demo
$env:AUTOMATION_ADAPTER='mock'
$env:CORS_ORIGINS='http://localhost:5173,http://127.0.0.1:5173'
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

Open `http://127.0.0.1:8000/docs`, log in, authorize using the token, and discover the controller/appliance IDs. For an existing account, reuse its credentials; do not rerun `demo` expecting a reset. Existing devices must be configured using the integration endpoint below. New `manage.py demo` controllers are already labelled `simulation` and `living-room`.

Enable automatic mode with the actual fan appliance ID, then in another terminal:

```powershell
.\.venv\Scripts\python.exe simulator.py --temperature 30
```

The mock requests channel 2 ON at 28 C or above, otherwise OFF. It emits no action when temperature is unavailable. It is not a comfort controller, trained model or safety algorithm. Its actions are accepted only for `simulation`/`mock` sources and allowlisted appliance IDs. The normal default adapter is `disabled` and every device initially has manual mode.

For a browser preview from Google AI Studio, set `CORS_ORIGINS` to the **actual preview origin**. Do not guess it from the product name. A hosted/HTTPS preview may not be able to access a laptop's localhost because of browser origin/private-network rules; use a reachable HTTPS backend URL for shared remote integration. See `DEPLOYMENT.md`. Backend hosting, Google AI Studio preview integration and physical hardware remain unverified.

## Authentication and exact app calls

App calls use `Authorization: Bearer <access_token>`. ESP32 calls instead use `X-Device-Token: <private controller token>`. Device credentials cannot call the app routes. The app must never contain the device token.

Login:

```http
POST /api/auth/login
Content-Type: application/json

{"username":"demo","password":"YOUR_GENERATED_PASSWORD"}
```

```json
{"access_token":"SESSION_TOKEN","token_type":"bearer","expires_in":43200}
```

| App need | Call | Response/use |
|---|---|---|
| Discover controllers/connection state | `GET /api/devices` | Array with `id`, `name`, `room_id`, `data_source`, `last_seen`, `online` |
| Discover appliance IDs and current reported state | `GET /api/appliances` | Array; `reported` is boolean/null, `reported_at` is epoch time, `pending_command` is object/null |
| Latest sensor JSON | `GET /api/devices/{device_id}/snapshot` | Canonical snapshot shown below; 404 until the first new reading |
| Specific algorithm input | `GET /api/snapshots/{snapshot_id}` | Same immutable JSON seen by the algorithm |
| Manual control | `POST /api/appliances/{id}/commands` | `{"state":true}` or `{"state":false}`; 202 with command object |
| One command's progress | `GET /api/commands/{command_id}` | `status`, requested `state`, `origin`, `snapshot_id`, expiry and reason |
| Command history | `GET /api/commands?limit=100` | Newest first |
| Read mode/limits | `GET /api/devices/{device_id}/automation` | Settings plus configured adapter |
| Set mode/limits | `POST /api/devices/{device_id}/automation` | Full configuration payload below |
| Algorithm progress/errors | `GET /api/devices/{device_id}/automation/runs` | Run history, output, detail and generated command IDs |
| A specific run | `GET /api/automation/runs/{run_id}` | One run |
| Reading/event history | `GET /api/telemetry?device_id=...`, `GET /api/events?device_id=...` | Original history endpoints |
| Consumption/cost | `GET /api/energy/summary?device_id=...&start=2026-12-01&end=2027-01-01&period=daily&tariff=8&tz=Asia/Kolkata` | Daily buckets for December; `period=monthly` gives monthly aggregation |

Manual request example:

```http
POST /api/appliances/2/commands
Authorization: Bearer SESSION_TOKEN
Idempotency-Key: manual-request-001
Content-Type: application/json

{"state":true}
```

Response fields (illustrative IDs and times):

```json
{"id":"command-uuid","appliance_id":2,"user_id":1,"state":true,"status":"pending","created":1796551200,"expires":1796551230,"finished":null,"reason":null,"request_key":"manual-request-001","origin":"manual","snapshot_id":null,"decision_reason":null}
```

Poll every 1–2 seconds while pending. `acknowledged` means the controller confirmed the requested relay state; it is not proof of electrical power delivery. `failed` and `expired` must be displayed as unsuccessful. Read `/api/appliances` for the current confirmed state and `/api/devices` for its connection context. Do not change an ON/OFF display to confirmed just because the POST returned 202.

## Controller metadata and automatic/manual mode

For a legacy or newly registered real controller, an authenticated household user sets trusted registration metadata:

```http
POST /api/devices/DEVICE_ID/integration
Authorization: Bearer SESSION_TOKEN
Content-Type: application/json

{"room_id":"living-room","data_source":"simulation"}
```

Use `hardware` only for a real controller. These labels are managed configuration, not physical hardware attestation. Updating room/source pauses automatic mode, increments a configuration revision and invalidates pending automatic work. New device registration can also include `room_id` and `data_source`.

Enable automatic mode:

```json
{"mode":"automatic","allowed_appliance_ids":[2],"max_age_seconds":30,"min_switch_seconds":2,"allow_unreliable_clock":false}
```

Send this to `POST /api/devices/DEVICE_ID/automation`. Substitute an actual owned appliance ID; numbers in examples are not global constants. The response includes these settings plus `device_id`, `enabled_by`, `revision` and `adapter`.

Pause automation:

```json
{"mode":"manual"}
```

This is a **full settings replacement**, so omitted limits return to defaults and the omitted allowlist becomes empty. Preserve/read settings in your UI when only changing mode. Re-enabling automation requires a nonempty allowlist.

Policy: a successful manual command switches the whole controller to manual mode until explicitly re-enabled. Pending automatic commands are marked `failed` with an override reason. In-flight algorithm results are discarded using a configuration revision check. Automatic actions never overwrite a conflicting pending manual command. Existing manual commands remain pending until acknowledged/expired. A manual command rejected by a switching guard does not change mode; the explicit mode endpoint can pause automation independently.

The backend cannot recall a command already received by a physical controller. Firmware must enforce local limits and manual override policy, recheck expiry, and reconcile final state through telemetry. A cancelled/expired command acknowledgement returns 409. Repeated identical acknowledgements of a completed command remain idempotent.

## Sensor-to-algorithm contract

The ESP32 still posts to `POST /api/hardware/DEVICE_ID/telemetry` with its device token. The wire payload stays flat to preserve the existing implementation:

```json
{
  "schema_version":"1.0",
  "device_id":"controller-uuid",
  "room_id":"living-room",
  "sample_id":"boot-uuid-000042",
  "measured_at":"2026-12-06T10:00:00Z",
  "clock_status":"reliable",
  "source":"simulation",
  "temperature_c":30,
  "humidity_pct":55,
  "pressure_hpa":1013,
  "motion":true,
  "door_open":false,
  "relay_states":[false,false,false,false]
}
```

Use current timestamps when running the example. The sample ID must be unique per reading per device, including across reboots. Optional body device ID, room and source must match the authenticated URL/controller registration or the backend returns 403. Legacy payloads without those metadata fields still work; the backend supplies registration metadata. Device authentication itself remains mandatory.

Response: `{"id":42,"duplicate":false,"snapshot_id":"snapshot-uuid"}`. An identical retry reuses the existing row/snapshot and does not trigger another decision. Existing duplicate semantics are preserved: first payload wins for an ID; do not reuse an ID for a changed reading. Malformed input returns 422; different IDs with non-increasing effective timestamps return 409.

The backend converts accepted data into the shared **canonical algorithm input**:

```json
{
  "schema_version":"1.0",
  "snapshot_id":"snapshot-uuid",
  "reading_id":"boot-uuid-000042",
  "device_id":"controller-uuid",
  "room_id":"living-room",
  "measured_at":"2026-12-06T10:00:00Z",
  "received_at":"2026-12-06T10:00:00.100000Z",
  "effective_at":"2026-12-06T10:00:00Z",
  "clock_status":"reliable",
  "timestamp_basis":"device",
  "source":"simulation",
  "readings":{"temperature_c":30,"humidity_pct":55,"pressure_hpa":1013,"motion":true,"door_open":false},
  "energy":null,
  "appliances":[
    {"appliance_id":1,"channel":1,"name":"Light","reported_state":false,"reported_at":"2026-12-06T10:00:00Z","requested_state":null,"pending_command_id":null},
    {"appliance_id":2,"channel":2,"name":"Fan","reported_state":false,"reported_at":"2026-12-06T10:00:00Z","requested_state":null,"pending_command_id":null},
    {"appliance_id":3,"channel":3,"name":"Porch","reported_state":false,"reported_at":"2026-12-06T10:00:00Z","requested_state":null,"pending_command_id":null},
    {"appliance_id":4,"channel":4,"name":"Aux","reported_state":false,"reported_at":"2026-12-06T10:00:00Z","requested_state":null,"pending_command_id":null}
  ]
}
```

This schema is defined in `app/contracts.py` and exported to `schemas/sensor-snapshot.schema.json`. Numeric units are explicit in names: Celsius (`_c`), percent (`_pct`), hectopascals (`_hpa`), volts (`_v`), amperes (`_a`), watts (`_w`), kilowatt-hours (`_kwh`). Motion is detected/not detected; door is open/closed. `null` means unavailable/unknown, never a fabricated zero. `energy` is null if no energy/electrical measurements are present; otherwise it contains nullable `voltage_v`, `current_a`, `power_w`, `energy_kwh`.

Reliable measurement times must include an offset, be no more than 24 hours old and at most 30 seconds ahead at ingestion. Automatic evaluation uses a tighter freshness limit (30 seconds default) and rejects timestamps more than two seconds ahead. App code should calculate age from `effective_at` and show `received_at`; the immutable snapshot does not carry a dynamic `is_stale` flag.

For an ESP32 without a reliable clock, explicitly send `"clock_status":"unreliable","measured_at":null`. The backend records its own receipt time as `effective_at`, with `timestamp_basis=backend_receipt`; it never claims that is the true measurement time. Such readings are stored/displayable but excluded from automation by default. `allow_unreliable_clock=true` is an explicit opt-in for live samples only: the backend cannot detect a delayed buffered sample's real age without a trustworthy timestamp. Upload offline samples in order, and do not use that opt-in for buffered data.

## Algorithm output and replaceable boundary

```json
{
  "schema_version":"1.0",
  "snapshot_id":"snapshot-uuid",
  "actions":[{"appliance_id":2,"action":"ON","reason":"Temperature above selected threshold"}]
}
```

Only `ON`/`OFF` are supported. At most four actions, one per appliance. An empty list means no change. The snapshot ID must match the input. Each target must belong to that controller and be on its configured allowlist. Reasons are optional and capped at 300 characters. Unknown fields/invalid action types, foreign appliances, duplicate targets and incorrect snapshot correlation reject the complete output before dispatch.

There is **no unauthenticated algorithm-output submission endpoint**. The backend invokes a trusted adapter locally. To integrate a Python algorithm, implement `decide(snapshot: dict) -> dict` using `examples/algorithm_template.py` and set:

```powershell
$env:AUTOMATION_ADAPTER='examples.algorithm_template:decide'
$env:AUTOMATION_TIMEOUT_SECONDS='5'
```

Restart the backend after changing environment configuration. The callable runs in a subprocess receiving JSON through stdin; its returned dictionary is serialized through stdout and validated. A timeout kills that subprocess and records `timed_out`, with no command batch committed. Adapter exceptions or malformed output record `failed`. The module is server-selected trusted code, not a sandbox for uploaded code; it must not spawn unmanaged subprocesses or issue commands itself. Sensor data, tokens and module names are never interpreted as a user-supplied shell command.

We cannot determine whether the actual algorithm needs a JSON file, an HTTP response or a function argument until its code is provided. The default boundary is a dictionary, and the app gets the same JSON over HTTP. There is no shared mutable `sensor_data.json` file. If the real algorithm needs a file, its wrapper can serialize this exact snapshot into a per-run temporary JSON file and translate its output into this schema. If it is an HTTP service or JavaScript function, implement the corresponding wrapper after inspecting its real contract; do not put control decisions in an unauthenticated frontend-only path.

## Execution, errors and limitations

The database stores the telemetry, snapshot and queued decision atomically. One worker evaluates jobs outside database transactions. It checks mode revision, source, data age, latest snapshot and controller heartbeat both before and after algorithm execution. A newer reading or manual override makes old results `skipped`. Output actions are validated and committed together; a later command guard failure rolls back the entire batch. Requests already pending in the same direction or already reported as satisfied are no-ops. Each accepted command has a UUID, originating snapshot ID and decision reason.

Algorithm-run states: `queued`, `running`, `completed`, `skipped`, `failed`, `timed_out`. **Completed means decision processing finished, not that hardware executed it.** Follow `command_ids` to check `pending`, `acknowledged`, `failed`, `expired`. An offline controller prevents an automatic decision; a controller going offline after dispatch leaves a command pending until its 30-second expiry. Expired commands are excluded from polling. There is no automatic resend after timeout/expiry; a new fresh reading is needed.

Interrupted `running` jobs become failed on server restart and are not replayed. Queued jobs survive and are freshness-checked. Use **one Uvicorn worker, one backend instance** for this SQLite prototype. The job table is deliberately small-scale, without a distributed broker. All household users share the same home permissions; this is not a multi-tenant service. Electrical limits, temperature comfort policy and hardware interlocks still need the team's real firmware/algorithm.

## Energy and cost report interpretation

The report uses the controller's **cumulative meter energy**, not an AI estimate: delta = later `energy_kwh` minus earlier `energy_kwh`; cost = delta × supplied flat tariff. Daily/monthly boundaries use the requested timezone and proportional elapsed-time allocation between samples. Counter reset and source-change intervals are excluded. Missing edges are not extrapolated. `coverage_seconds` and `has_data` distinguish zero consumption from unknown coverage. Report `data_sources` and the source-change count so simulation is not presented as measured real usage; use separate controllers for separate meters/sources.

Unreliable-clock samples are allocated by receipt time, so their time-of-use allocation is approximate. The PZEM is a shared meter; individual appliance consumption is not claimed. Currency follows the supplied tariff. No baseline period/model has been defined, so `savings` is null; neither energy nor cost savings are calculated. A future savings feature needs a specified comparable baseline and sufficient overlapping metered coverage.

## Migration and changed files

Back up an existing SQLite database before upgrading. Startup calls `app/migrations.py`, an additive, repeatable migration to `PRAGMA user_version=2`. It preserves existing users, credential hashes, telemetry, appliance IDs and command records. It adds room/source and clock metadata, command provenance columns, and `automation_settings`, `snapshots`, `automation_runs` tables. Legacy device sources become `unknown` and rooms `unassigned`; explicitly configure them before enabling automation. Historical rows are not relabelled as hardware or backfilled into snapshots. There is no automatic rollback/downgrade migration.

| File | Change |
|---|---|
| `app/main.py` | Reuses shared command processor; captures snapshots during ingestion; worker lifecycle; additive energy fields |
| `app/models.py` | Backward-compatible metadata/clock fields, identity validation inputs and sensor boolean rejection |
| `app/storage.py`, `app/migrations.py` | Startup migration and durable integration tables |
| `app/commands.py` | Extracted shared command mechanism and manual override policy |
| `app/contracts.py`, `app/snapshots.py` | Canonical input/output schemas and immutable snapshot capture |
| `app/automation.py`, `app/algorithm_runner.py` | Queue worker, validation, timeout handling and replaceable mock adapter |
| `app/integration.py` | Additional authenticated snapshot/configuration/run routes |
| `app/energy.py` | Prevents counting deltas across source changes |
| `manage.py`, `simulator.py` | Source labels and temperature-selectable simulator |
| `examples/frontend.js`, `examples/algorithm_template.py` | Teammate integration starting points |
| `demo_integration.py` | Reproducible complete HTTP flow with temporary credentials/database |
| `tests/test_integration.py`, `tests/adapter_fixtures.py` | Integration, malformed-input, duplicate, failure, offline and migration checks |
| `export_contracts.py`, `schemas/*`, `openapi.json` | Generated machine-readable contracts |
| `.env.example`, `compose.yaml`, `Dockerfile` | Adapter deployment configuration; existing cloud setup retained |

No new third-party dependency is required. Existing endpoints, boolean manual payloads, device token authentication and command status names are retained. Responses add metadata fields; frontend parsers should tolerate additional fields. The mock is opt-in, and no real app, algorithm, ESP32, MQTT broker or Gemini service has been assumed to exist.
