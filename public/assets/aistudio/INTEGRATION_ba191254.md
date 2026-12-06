# Integration handoff for Students 1, 3 and 4

**Version 2:** [TEAMMATE_HANDOFF.md](TEAMMATE_HANDOFF.md) is the current complete app/algorithm contract. This file retains the original HTTP hardware reference. Payloads below remain accepted; v2 adds optional identity/source/clock metadata and snapshot IDs. The real teammate app/algorithm have not yet been supplied.

## Student 1: frontend

1. Set the backend base URL and ask Student 2 to allow your exact origin in `CORS_ORIGINS`.
2. Log in with `POST /api/auth/login` and keep the returned session token in application memory.
3. Add `Authorization: Bearer <access_token>` to household API calls. Re-authenticate on `401`; do not embed user passwords or device tokens in source code.
4. Get device and appliance IDs from the API, not from assumed numeric values.
5. Submit `{"state":true}` or `{"state":false}` and a unique `Idempotency-Key`. Reuse that key only when retrying the same operation after a network error.
6. Display `pending` until command feedback arrives. Poll command status every 1–2 seconds until `acknowledged`, `failed` or `expired`. `202 Accepted` means queued, not switched.
7. Present the appliance's `reported` and `reported_at`, together with controller online status. A last-known state may be stale when offline. `null` means unknown.

Use `examples/frontend.js` as a starting point. `409` means an outstanding/conflicting operation; `429` means a request/switching guard; `422` means invalid payload. Handle these visibly rather than forcing a switch to appear successful.

## Student 3: controller HTTP contract

Every controller call includes `X-Device-Token: <controller_secret>`. Use the matching device ID in the URL. The credential authorizes only that controller, never the household/user routes. Use HTTPS with certificate verification for remote access; never disable certificate verification in ESP32 firmware. Synchronize the clock using NTP before reporting samples or checking command expiry.

### Poll every two seconds

```http
GET /api/hardware/DEVICE_ID/commands
X-Device-Token: CONTROLLER_SECRET
```

Example response (timestamps are illustrative UTC epoch seconds):

```json
{
  "server_time": 1796464800,
  "commands": [{
    "id": "command-uuid",
    "appliance_id": 1,
    "user_id": 1,
    "channel": 1,
    "state": true,
    "status": "pending",
    "created": 1796464800,
    "expires": 1796464830,
    "finished": null,
    "reason": null,
    "request_key": "frontend-request-uuid"
  }]
}
```

The same pending command can be returned repeatedly. Treat `state` as **set ON/OFF**, never as toggle. Cache completed command IDs, including across reconnects where practical. Check expiry before acting; apply local interlocks, switching limits and manual-override rules before touching a relay. Retry a lost acknowledgement without repeating physical action. Polling updates the controller heartbeat; it does not confirm any relay state.

### Acknowledge success

```http
POST /api/hardware/DEVICE_ID/commands/COMMAND_ID/ack
Content-Type: application/json
X-Device-Token: CONTROLLER_SECRET

{"success": true, "reported_state": true}
```

A successful acknowledgement must match the requested state. Repeated identical acknowledgements are accepted without repeating the update. A wrong-controller request cannot acknowledge another controller's command. An expired acknowledgement returns `409`; telemetry still reconciles actual physical state.

For an interlock or other rejection:

```json
{"success": false, "reason": "Local safety interlock rejected request"}
```

`reported_state` means the controller's reported relay state. It is not proof that an appliance drew power; that requires current/power feedback.

### Upload telemetry

```http
POST /api/hardware/DEVICE_ID/telemetry
Content-Type: application/json
X-Device-Token: CONTROLLER_SECRET
```

```json
{
  "sample_id": "boot-uuid-000042",
  "measured_at": "2026-12-05T10:00:00Z",
  "temperature_c": 26.5,
  "humidity_pct": 54.2,
  "pressure_hpa": 1012.6,
  "voltage_v": 230.1,
  "current_a": 0.31,
  "power_w": 71.3,
  "energy_kwh": 12.534,
  "motion": true,
  "door_open": false,
  "relay_states": [true, true, false, false]
}
```

Replace the example time with the current timestamp. Samples may be up to 24 hours old and at most 30 seconds ahead. All four logical relay states are required, in channel order. Sensor values may be omitted or `null` when unavailable; do not substitute fabricated zeros for sensor failures. Counters are in **kWh**, power in **W**, current in **A**, pressure in **hPa**.

Use a unique sample ID and increasing timestamp per controller. A retry with the same sample ID returns the original ID without inserting another reading; the first payload wins, so reuse the ID only for an identical retry. Different IDs with equal/older timestamps return `409` to avoid corrupting current state and energy ordering. Offline queues must be uploaded oldest first before new live samples. Records older than 24 hours need a separate import design; there is no bulk archive-import API.

Rising `motion` and `door_open` readings create events automatically. A cumulative energy decrease logs a meter reset. If physical wiring or polarity changes, Student 4 must keep the logical `true=ON` mapping consistent.

### Report a safety/device event

`POST /api/hardware/DEVICE_ID/events` with:

```json
{"kind": "safety_trip", "message": "Local interlock opened relay channel 2"}
```

Allowed kinds: `motion`, `door_open`, `safety_trip`, `device_error`. These are stored events, not SMS/push notifications. Explicit events are append-only and not deduplicated; use telemetry edge events for repeated sensor readings.

## Student 4: hardware agreement

Agree a channel map with Student 3: channels 1–4 are logical identifiers, **not GPIO numbers**. Supply real GPIO assignments, active-high/active-low relay mapping, sensing units, approved operating ranges and local shutdown behavior. This project does not include mains wiring instructions or claim that backend validation provides electrical protection.

## Automation and integration acceptance

The real occupancy rules, comfort thresholds and schedules remain Student 3's responsibility. Version 2 provides a trusted adapter boundary and an explicit manual-override policy: a successful manual command pauses automatic mode for that controller. Use the adapter for algorithm actions so their source, snapshot, allowlist and mode checks remain enforced. An external service calling the manual command endpoint is treated as a manual override. Device credentials do not grant access to user routes.

Accept the integration when a frontend command appears at the correct controller/channel, the controller confirms its actual result, telemetry reaches history, offline commands expire, and a known meter change matches the energy summary. Verify Student 4's interlocks independently on the physical prototype.
