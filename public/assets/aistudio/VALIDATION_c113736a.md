# Validation record

## Version 2 integration — 6 December 2026

Final command: `python -m pytest -q` from the project folder, using the bundled Python 3.12 runtime and workspace-installed requirements. **63 passed in 118.52 seconds**, with one non-failing dependency deprecation warning. All 25 original tests remain in the suite; 38 integration cases were added. Automatic third-party pytest plugin discovery was disabled in this execution environment; no application behavior was mocked by that setting.

The first attempted baseline run was started from the wrong folder and could not import `app`. The correctly located test process was then blocked by the environment's local socket restriction before entering the application. After granting network permission for loopback execution, the tests ran successfully. No workaround to application logic was used.

Executed integration checks cover:

- Real mock-adapter subprocess evaluation, durable decision queue, snapshot correlation, command polling, acknowledgement and app-visible state.
- Malformed sensor values, booleans in numeric fields, identity/source/room mismatches, schema versions and unreliable device clocks.
- Duplicate readings producing one snapshot/decision, repeated decisions becoming no-ops, and all-or-nothing action batches.
- Invalid action output, unsupported actions, wrong snapshot IDs, foreign/non-allowlisted appliances and repeated targets.
- Actual adapter exception and subprocess deadline termination, with no commands committed.
- Manual override while evaluation is running, mode-change cancellation and discarded superseded/stale results.
- Offline before evaluation, offline after dispatch, command expiry and rejected late acknowledgements.
- Legacy database migration twice without losing credential hashes, device/appliance IDs, confirmed state or historical commands.
- Energy source-change exclusion and absence of invented savings.

`python demo_integration.py --report ...` also **passed independently over real loopback HTTP**. It launched Uvicorn, provisioned temporary credentials, submitted a simulated 30 C reading twice, confirmed a single decision and command, polled as an ESP32 mock, acknowledged fan ON, uploaded updated relay state, and checked the app endpoints. It stopped its server and removed the temporary database afterward. The credential-free result is saved in `verification/integration-live-result.json`.

`python export_contracts.py` exported the current OpenAPI and three JSON schemas. The three JSON example files were validated against the same Pydantic models used by the implementation.

Not executed against: teammate frontend or real algorithm (not supplied), a physical ESP32, real sensors/relays, Google AI Studio preview hosting, Docker, public TLS/DNS or cloud infrastructure. The current interface remains provisional pending those materials. Only the mock decision logic is claimed as working. No actual energy-savings baseline exists.

## Previous version — original backend validation

Validated on 5 December 2026 in the supplied Windows workspace, with Python 3.12 and workspace-installed dependencies. No real ESP32 or cloud account was connected.

## Automated tests

`python -m pytest -q` — **25 passed in 11.28 seconds**.

Covered user login/logout/session expiry; login rate limiting; device credential isolation/rotation; command creation and idempotency; reported-state acknowledgement; pending/switching guards; expiry; failed/mismatched acknowledgements; duplicate/out-of-order telemetry; input bounds and nonfinite values; motion/door events; meter resets; online/offline status; energy allocation across midnight/month boundaries; missing data; database persistence across app restart; and OpenAPI generation.

One non-failing dependency deprecation warning was emitted by Starlette's test client about an AnyIO type alias. No application test failed.

## Live HTTP integration

An independent test launched Uvicorn on loopback port 8765, ran `manage.py demo` against a temporary database, logged in over HTTP, queued a light-ON command, and ran `simulator.py` as a separate process for three cycles.

Observed results:

| Check | Result |
|---|---|
| Random account/controller provisioning | Passed |
| User authentication over HTTP | Passed |
| Command status | `acknowledged` |
| Confirmed light state | `true` |
| Persisted telemetry samples | 3 |
| Simulated light power | 12 W |
| Reported accumulated consumption | 0.000002 kWh (rounded) |
| Exported OpenAPI paths | 16 |

The temporary credentials and database were removed after this check. The test server was stopped. The delivery contains no test passwords or device secrets. `openapi.json` was exported from the running application.

## Not verified

Docker image build/runtime (Docker was unavailable), public DNS/TLS/cloud deployment, real ESP32 firmware, electrical interlocks, actual sensor calibration and Student 1's application. Deployment files and the hardware contract are included for those integration steps. No end-user frontend is included; interactive `/docs` is the demonstration interface.
