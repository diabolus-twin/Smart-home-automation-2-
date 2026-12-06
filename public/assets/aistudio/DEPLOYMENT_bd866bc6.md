# Local container and internet deployment

For the version 2 integration, set `AUTOMATION_ADAPTER` in `.env` (`disabled` by default) and keep one backend worker/instance. `mock` is restricted to controllers labelled simulation/mock; a trusted Python adapter must be included in the image before enabling real automation. `AUTOMATION_TIMEOUT_SECONDS` defaults to 5. See `TEAMMATE_HANDOFF.md` for the additive migration and override rules. No new cloud deployment was performed for this extension.

## Local Docker demonstration

Install Docker with Compose, then from the project folder:

```sh
docker compose up -d --build
docker compose exec backend python manage.py demo
```

Save the printed random demo password. API docs are available at `http://127.0.0.1:8000/docs`. Run the simulator inside the container in another terminal:

```sh
docker compose exec backend python simulator.py --config /app/data/device.json
```

For chosen credentials, use `docker compose exec backend python manage.py init` instead of `demo`. Provisioning is interactive and local; it is not an unauthenticated remote endpoint. The named `smart-home-data` volume retains the SQLite database through container replacement. `docker compose down` preserves it; `down -v` deletes it.

## Public HTTPS deployment on one Linux server

Prerequisites: a Linux host with Docker Compose, a domain whose DNS resolves to that host, and inbound TCP 80/443 allowed. Copy the source files to the server. Do not copy development passwords or device tokens into a public repository.

1. Copy `.env.example` to `.env` and replace `DOMAIN=home.example.com` with your real domain. Set `CORS_ORIGINS` to your frontend's actual HTTPS origin.
2. Start the backend and HTTPS proxy:

```sh
docker compose -f compose.yaml -f compose.cloud.yaml up -d --build
docker compose exec backend python manage.py init
```

3. Open `https://YOUR_DOMAIN/health` and `/docs`. The proxy is configured for automatic certificate management when the domain and network are correctly configured.
4. Point the frontend and ESP32 to `https://YOUR_DOMAIN`. Transfer only the matching controller ID/token to that ESP32. Validate the certificate chain in firmware and synchronize its clock.
5. Confirm the command/acknowledgement flow before using physical loads. Check `docker compose logs backend` and `docker compose -f compose.yaml -f compose.cloud.yaml logs proxy` for connection problems.

The backend host port binds only to `127.0.0.1`; public traffic enters through HTTPS. Proxy headers are disabled in the backend, so clients cannot spoof the login limiter via forwarded headers. The simple IP limiter consequently treats clients behind this proxy as one address (ten login attempts per minute); replace it with a properly configured shared limiter if the project grows.

## Persistence, backup and limits

Run one backend container/worker using the included SQLite volume. This design does not support separate server replicas with independent SQLite files. The application intentionally uses short serialized transactions for this small prototype.

Use SQLite's online backup API inside the running container:

```sh
docker compose exec backend python -c "import sqlite3; src=sqlite3.connect('/app/data/smart_home.db'); dst=sqlite3.connect('/app/data/backup.db'); src.backup(dst); dst.close(); src.close()"
docker compose cp backend:/app/data/backup.db ./smart-home-backup.db
```

The backup includes user/session/device credential hashes and sensor history. Store it privately. Restore only with the backend stopped and correct file ownership (`10001`). Device secret JSON files require a separate private backup if needed; hashed device credentials cannot recover the original token. Rotate a lost device token through the authenticated API.

Before a larger deployment, add tenant-aware authorization, account recovery/roles, database migrations, retention policies, stronger gateway rate limits, monitoring and a server database. Public hosting and physical ESP32 communication have not been verified in this delivery; credentials, domain and real hardware must be supplied by the team.

Official deployment reference: [FastAPI in containers](https://fastapi.tiangolo.com/deployment/docker/).
