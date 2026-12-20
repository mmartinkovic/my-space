# Deployment

Target: a VPS (Ubuntu 24.04 LTS, x86_64) with a static public IPv4 on its own network interface, Docker + Docker Compose, own domain. The app is served at the **root of the owner's existing subdomain** (`APP_DOMAIN`; the real name lives only in the server `.env`, never in the repository); its DNS A record already points to the server. See [ADR 0010](decisions/0010-deployment.md).

## 1. Topology

```
Internet ──► server (public IPv4; inbound TCP 80, 443)
               └─ docker compose
                  ├─ caddy    :80 :443  (only published ports)
                  ├─ web      :3000     (internal)
                  ├─ backend  :4000     (internal)
                  └─ postgres :5432     (internal, volume pgdata)
```
Routing (single origin `https://<APP_DOMAIN>`): `/api/*`, `/ical/*` → backend; everything else → web.

## 2. Server facts (inventory by the owner, 2026-12-09)
| Item | Value |
|---|---|
| Machine | KVM virtual server: 4 vCPU (AMD EPYC), **x86_64**, 7.8 GB RAM, no swap, 100 GB SSD (94 GB free) |
| OS | Ubuntu 24.04.5 LTS, kernel 6.8 |
| Network | Public IPv4 assigned directly to `eth0` — no router, NAT or port forwarding. One global IPv6 address; no AAAA record (not needed: Telegram webhooks are IPv4-only) |
| DNS | `APP_DOMAIN` A record resolves to the server's public IPv4 |
| Ports 80/443 | Free: no web server installed (no Apache/nginx); only SSH listens |
| Outbound HTTPS | Reachable: GHCR, Let's Encrypt, Telegram, football-data.org, Open-Meteo, Jolpica, OpenF1, Healthchecks.io, Backblaze B2, Apple and FCM push |
| Time | NTP synchronised; host zone `Europe/Berlin` (same rules as `Europe/Bratislava`) |
| Tools | `curl`, `jq`, `git`, `openssl` present. Installed 2026-12-09 (§3): Docker Engine from Docker's apt repository (service enabled), Compose v5.8.1 and `age` 1.1.1 from Ubuntu apt; `/opt/projectu` created. 2026-12-10 (P0-11b): `rclone` 1.60.1 from apt replaced by v1.76.0 from rclone.org (`.deb`, signed checksums verified) |

## 3. Server preparation (one-time)
Host security (SSH, firewall, OS updates) is managed by the owner outside this repository (PLAN D15). The project needs only:
1. Docker Engine + Compose plugin from Docker's official apt repository (not the Ubuntu `docker.io` package, not snap).
2. `apt install age`; `rclone` **≥ 1.73 from rclone.org** (`.deb` from `https://downloads.rclone.org/v<version>/`, checked against the signed `SHA256SUMS` as described on rclone.org/release_signing). Ubuntu's `rclone` 1.60.1 cannot use the bucket-scoped B2 key of §7: authorisation fails with `This request is not currently supported on API version number 1 (400 bad_request)`.
3. Inbound TCP 80 and 443 reachable from the internet (Let's Encrypt HTTP-01/TLS-ALPN-01, Telegram webhook, the PWA) and nothing else listening on them. If a host or provider firewall is enabled, it must allow both. Docker-published ports bypass `ufw`; only Caddy publishes ports, intentionally.
4. `mkdir -p /opt/projectu && cd /opt/projectu`; place `compose.yaml`, `Caddyfile`, `ops/`, `.env` (`chmod 600`). The first three come from `main` of the public repository (`curl -fsSLO https://raw.githubusercontent.com/<github-owner>/my-space/main/<file>`; `chmod +x ops/deploy.sh ops/update.sh`) and are fetched again when they change. Generate `POSTGRES_PASSWORD` with `openssl rand -hex 32`: it is embedded in `DATABASE_URL`, where `/`, `+` or `=` from base64 would have to be percent-encoded, and Compose would interpolate a `$`. In `.env` set `IMAGE_PREFIX=ghcr.io/<github-owner>/projectu` and `DATABASE_URL` with host `postgres`; `BACKEND_HOST`, `BACKEND_PORT` and `TRUST_PROXY_CIDRS` are not read there (compose.yaml and the image set them).
5. After the first release run (§6), make both packages public once: GitHub → profile → Packages → `projectu-web` / `projectu-backend` → Package settings → Change visibility → Public. GHCR creates new packages as private, and `GITHUB_TOKEN` cannot change visibility. Public images need no `docker login` on the server. A package that existed before the workflow first pushed to it (e.g. pushed by hand) rejects the workflow's push with `denied` until `my-space` gets the Write role under its Package settings → Manage Actions access.

## 4. Compose services (`compose.yaml`)
| Service | Image | Memory limit | Notes |
|---|---|---|---|
| `caddy` | `caddy:2` | 64 MB | volumes `caddy_data`, `caddy_config`; `Caddyfile` mounted read-only |
| `web` | `${IMAGE_PREFIX}-web:${IMAGE_TAG}` | 320 MB | Next.js `output: 'standalone'`, `node server.js`, non-root; healthcheck `GET /manifest.webmanifest` |
| `backend` | `${IMAGE_PREFIX}-backend:${IMAGE_TAG}` | 320 MB | `BACKEND_ROLES=api,worker`; healthcheck `GET /api/health/ready`; starts after `postgres` is healthy |
| `postgres` | `postgres:18` | 384 MB | `shared_buffers=128MB`, `effective_cache_size=384MB`, `work_mem=4MB`, `maintenance_work_mem=64MB`, `max_connections=30`; volume `pgdata`; healthcheck `pg_isready` |

Compose project name `projectu` (containers `projectu-<service>-1`, volumes `projectu_<name>`). All services share the network `internal` with the fixed subnet `172.30.0.0/24`; the backend trusts `X-Forwarded-For` only from it (`TRUST_PROXY_CIDRS` is set in compose.yaml), and Caddy replaces any client-sent `X-Forwarded-For`. The backend receives an explicit list of variables from `.env` (`backend.environment`), not the whole file: a new backend variable must be added there too. Healthchecks use `node -e` with `fetch` (the slim images have no `curl`).

Images are built from the repository root with `apps/web/Dockerfile` and `apps/backend/Dockerfile` (Node.js slim base pinned by digest, user `node`); the label `org.opencontainers.image.revision` holds the git SHA: `docker inspect -f '{{json .Config.Labels}}' <image>`. The backend image also sets `GIT_SHA` to the same value (a process cannot read its labels); the System page shows it as the app version (`GET /api/system/summary`), and `unknown` (local build without `--build-arg`) shows as no version.

All services (YAML anchor `x-service-defaults`): `restart: unless-stopped`, `security_opt: [no-new-privileges:true]`, log driver `json-file` with `max-size: 10m, max-file: 5`. Expected steady-state total ≈ 0.8–1.1 GB of the server's 7.8 GB, so no swap file is set up; the limits are guard rails against a runaway process and can be raised if a service needs more.

## 5. Caddyfile
`Caddyfile` in the repository root (tabs, `caddy fmt` style); shape:
```
{
  email {$ACME_EMAIL}
  servers { protocols h1 h2 }          # HTTP/3 off: only TCP 80/443 are published
}
{$APP_DOMAIN} {
  encode zstd gzip
  header {
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    X-Content-Type-Options "nosniff"
    Referrer-Policy "strict-origin-when-cross-origin"
    Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"
    Cross-Origin-Opener-Policy "same-origin"
    -Server
    -Via                               # added by reverse_proxy (P0-10d)
  }
  request_body { max_size 1MB }
  handle /api/* { reverse_proxy backend:4000 }
  handle /ical/* { reverse_proxy backend:4000 }
  handle { reverse_proxy web:3000 }
  log { output stdout  format json }   # iCal tokens masked by a log filter (P3-07b)
}
```
Certificates: Let's Encrypt via HTTP-01 (port 80) / TLS-ALPN-01 (port 443), automatic renewal. With `APP_DOMAIN=localhost` Caddy uses its internal CA instead (local test: `curl -k https://localhost/api/health/ready`). HTTP redirects to HTTPS (308).

## 6. CI/CD
GitHub Actions (`.github/workflows/`):
1. `ci.yml` on every push/PR: install (pnpm, cached) → `typecheck` → `lint` → `test` (unit) → `test:integration` (Testcontainers PostgreSQL) → `build`.
2. `release.yml` on push to `main` (after CI green): build `web` and `backend` images (multi-stage, `linux/amd64` only — the server is x86_64, D14), tag `sha-<short>` + `main`, push to GHCR.
   - Trigger: `workflow_run` of CI, only for a successful `push` run on `main` of this repository (a fork's pull request can have a head branch named `main` too); it checks out the exact commit CI tested.
   - Images: `ghcr.io/<github-owner, lowercase>/projectu-web|backend`, tags `sha-<first 7 hex of the commit>` and `main`; the label `org.opencontainers.image.source` links the packages to the repository, `org.opencontainers.image.revision` carries the full SHA.
   - Both images are built before anything is pushed, so a failed build never leaves `main` pointing at images of two commits. Runs are queued (`concurrency: release`), not cancelled.
   - Plain `docker build` / `docker push` with `GITHUB_TOKEN` (`packages: write` for this job only); no third-party actions and no build cache (a release takes a few minutes, which is fine for a manual deploy).

Deploy (manual, on the server, from the owner's SSH session — possible from anywhere, D13):
```
cd /opt/projectu && ./ops/deploy.sh [tag]   # default: main
```
`deploy.sh` steps:
1. `docker compose pull web backend` (with `IMAGE_TAG=<tag>`; an invalid or missing tag stops here)
2. `docker compose run --rm backend node src/cli.ts db:migrate` (starts `postgres` if needed; forward-only migrations; abort on failure)
3. Write `IMAGE_TAG=<tag>` into `.env`, so later manual commands such as `docker compose up -d backend` keep the deployed images
4. `docker compose up -d --remove-orphans --wait --wait-timeout 90` → every service running/healthy, print status; on failure print `docker compose ps` and the last 100 log lines per service and exit non-zero.
Usual update after a merge: `cd /opt/projectu && ./ops/update.sh`. It resolves the newest commit on `main` (GitHub API, owner taken from `IMAGE_PREFIX`), fetches the stack files (`compose.yaml`, `Caddyfile`, `ops/*`, `ops/systemd/*`) of that exact commit (by commit id, because the raw CDN caches `/main/` for minutes) and replaces only the changed ones, waits up to 30 min until `web` and `backend` images tagged `sha-<short>` exist on GHCR (right after a merge CI + release are still running and the `main` tag still points to the previous commit), runs `./ops/deploy.sh sha-<short>`, then reloads Caddy if the `Caddyfile` changed (Compose does not restart it for a bind-mounted file) and prints the install command if the systemd units changed.
Rollback: `./ops/deploy.sh sha-<previous>` (only safe if the migration was backward compatible — migrations follow expand/contract: never drop/rename a column in the same release that stops using it).

Post-first-deploy one-offs (the first deploy, P0-10d, does only the setup step; the other ones are run once their CLI commands are deployed):
- Telegram bot, with `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` in `.env`:
  1. Send `/start` to the bot, then `docker compose run --rm backend node src/cli.ts telegram:whoami` and put the printed `TELEGRAM_ALLOWED_CHAT_ID` line into `.env`.
  2. `docker compose up -d backend`, so that the backend accepts the webhook.
  3. `docker compose run --rm backend node src/cli.ts telegram:set-webhook` (registers `{APP_ORIGIN}/api/telegram/webhook` with the secret and sets the command menu; drops messages waiting at Telegram). Run it again after a change of the domain, the token, the secret or the app language, and after a deploy that adds a bot command.
- `docker compose run --rm backend node src/cli.ts vapid:generate` (prints the `VAPID_*` lines to put into `.env`; set `VAPID_SUBJECT` to `mailto:<address>` or an https URL; run once, new keys invalidate every push subscription), then `docker compose up -d backend`.
- Open `https://<APP_DOMAIN>/setup`, register the first passkey with `SETUP_TOKEN`, store recovery codes, remove `SETUP_TOKEN` from `.env`, `docker compose up -d backend`.

## 7. Backups
`ops/backup.sh`, run as root by `projectu-backup.timer` at 02:30 `Europe/Bratislava` (the zone is written into `OnCalendar=`, so the host's time zone does not matter; `Persistent=true` catches up a run missed while the server was off):
```
Healthchecks ping /start
docker compose exec -T postgres pg_dump -Fc | age -r "$AGE_RECIPIENT" → /var/backups/projectu/db-YYYYMMDD-HHMM.dump.age
weekly: .env + caddy_data volume (tar) | age -r "$AGE_RECIPIENT"  → /var/backups/projectu/secrets-YYYYMMDD-HHMM.tar.age
rclone copy /var/backups/projectu "$RCLONE_DESTINATION" --include '/*.age' --max-age 48h
find /var/backups/projectu -name '*.age' -mtime +7 -delete      # keep 7 days locally
docker compose run --rm -T backend node src/cli.ts backup:record --started-at <ISO> --outcome success --size-bytes <n> --message <files>
Healthchecks ping (success)
```
- Configuration from `/opt/projectu/.env`: `AGE_RECIPIENT`, `RCLONE_DESTINATION` (e.g. `b2-projectu:projectu-backups`), `HEALTHCHECKS_BACKUP_URL` (optional), `POSTGRES_USER`/`POSTGRES_DB`. rclone reads `/opt/projectu/rclone.conf` (`chmod 600`) unless `RCLONE_CONFIG` is set.
- Any failing step (including missing configuration) records a failed run (`--outcome failure --message "backup failed during <step> …"`, if the database is reachable), pings `/fail` with that message and exits non-zero; the details are in `journalctl -u projectu-backup`. A ping counts only when Healthchecks answers `OK` (DATA-SOURCES.md §9). A failed upload leaves the archive locally; the next night uploads it (`--max-age 48h`). The success ping comes after `backup:record`, so a run whose ping fails is recorded as successful but the unit ends as failed.
- Weekly archive: created when no `secrets-*.tar.age` younger than 6.5 days exists locally (first run, then every 7 nights). `caddy_data` is read with `tar` inside the running `caddy` container.
- A lock (`/run/lock/projectu-backup.lock`) refuses a second concurrent run; files are created with `umask 077`, the directory is `chmod 700`; an interrupted run leaves no `*.partial` file behind.
- Install (P0-11b): the running backend image must already contain `backup:record` (`./ops/deploy.sh` first). Fetch `ops/backup.sh` (`chmod +x`) and `ops/systemd/projectu-backup.{service,timer}` like the other stack files, then `install -m 644 ops/systemd/projectu-backup.* /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now projectu-backup.timer`. Manual run: `systemctl start projectu-backup` (or `./ops/backup.sh`); next run: `systemctl list-timers projectu-backup.timer`.
- Storage: **Backblaze B2** free 10 GB, private bucket. Lifecycle: custom rule for all files (empty prefix), **hide 30 days after upload, delete 7 days after hiding**. The preset "keep only the last version" would never delete our archives: their names are unique, so no file is ever replaced and hidden by a newer version.
- Server key: scoped to the bucket with exactly `listBuckets,listFiles,readFiles,writeFiles`, **no `deleteFiles`** (`readFiles` for the restore drill; the archives are encrypted). The web UI offers only the access types Read and Write / Read Only / Write Only, so the key is created with the B2 CLI in a throwaway container and the master key is typed only into its prompt: `docker run --rm -it python:3.13-slim sh -c "pip install --quiet b2 && b2 account authorize && b2 key create --bucket <bucket> projectu-server listBuckets,listFiles,readFiles,writeFiles"`. Check: `rclone deletefile --b2-hard-delete <remote>:<bucket>/<file>` must fail with `401 unauthorized`. `writeFiles` still allows *hiding* files; the 7 days between hiding and deletion are the window to notice a compromised server hiding the backups (hidden files can be restored with the master key).
- `rclone.conf` (`chmod 600`): one remote `[b2-projectu]` with `type = b2`, `account = <keyID>`, `key = <applicationKey>`, written with an editor so the key stays out of the shell history.
- Encryption: `age` key pair generated on your PC with **`age-keygen -pq=false`**; **only the public key** (`AGE_RECIPIENT`) is on the server; the private key lives in your password manager (+ a printed copy). `age-keygen` 1.4 creates a post-quantum `age1pq1…` key by default, which Ubuntu's `age` 1.1.1 cannot use (`pq plugin: … "age-plugin-pq": executable file not found in $PATH`). Before use, encrypt a test string to the public key and decrypt it with the identity file.
- Also back up `.env` and `caddy_data` (encrypted, same flow, weekly — see above).
- Restore: `rclone copy` → `age -d -i key.txt` → `pg_restore --clean --if-exists -d projectu`.
- Monthly restore drill: `cd /opt/projectu && sudo ./ops/restore-test.sh` from an SSH terminal (fetch `ops/restore-test.sh` like the other stack files, `chmod +x`; the running backend image must accept `backup:record --kind`, i.e. P0-11c1 deployed). Steps:
  1. Asks for the `age` identity: paste only the `AGE-SECRET-KEY-1…` line from the password manager; it is not echoed and goes into a `mktemp` file in `/dev/shm` (RAM, `umask 077`), deleted on exit. `age-keygen -y` must turn it into `AGE_RECIPIENT`, otherwise the script stops before downloading anything.
  2. `rclone lsf` → the newest `db-*.dump.age` by name (hidden B2 files are not listed) → `rclone copyto` into a temporary directory under `/var/tmp` (the file is still encrypted; `copyto` checks the hash).
  3. Starts a throwaway `postgres:18` container `projectu-restore-test` with `--network none`, `no-new-privileges` and its data directory on a 2 GB `tmpfs`, so the decrypted data stays in RAM; waits up to 60 s for it.
  4. `age -d | pg_restore --no-owner --no-privileges --single-transaction --exit-on-error` through `docker exec` (the decrypted dump is never a file).
  5. Prints the exact row count of every table and fails unless `drizzle.__drizzle_migrations`, `app_settings` and `webauthn_credential` have rows.
  6. `backup:record --kind restore_drill --outcome success --size-bytes <encrypted size> --message "<file>: <n> tables, <n> rows restored"`.
  - Every exit removes the identity file, the download and the container; a container left by a killed run is removed by the next run. A failure after the identity was accepted is recorded as a failed drill (`restore drill failed during <step> (exit <n>)`); a wrong or mistyped identity is not. A lock (`/run/lock/projectu-restore-test.lock`) refuses a second concurrent drill. No Healthchecks ping (the `backup` check belongs to the nightly run); the System page's last backup ignores drills (P0-11c1).

## 8. Monitoring
| What | How |
|---|---|
| Liveness/readiness | Docker healthcheck on `/api/health/ready` (`docker compose ps` shows `healthy`/`unhealthy`; `deploy.sh` waits for it). `restart: unless-stopped` restarts a container whose process exits; plain Docker does **not** restart a container that is only unhealthy |
| Server/internet down | Healthchecks.io (free; chosen, D6) heartbeat from `system.heartbeat` every 5 min; e-mail after 15 min silence |
| Backup failure | backup script pings Healthchecks.io `/fail`; System page shows last `backup_run`; recording a failed backup stores a `system` notification (Telegram by default, after quiet hours, at most one per local day). A failed restore drill creates none |
| Data source failures | `data_source_status` + Telegram system notification after 3 consecutive failures |
| Job failures | System page (pg-boss failed jobs, last 7 days) |
| Logs | `docker compose logs -f backend` (JSON; pipe through `jq`) |
| Disk | System page shows DB size; cleanup job keeps tables bounded |

## 9. Updates
- App: merge to `main` → images built → `./ops/update.sh` (or `./ops/deploy.sh [tag]` for a specific tag).
- OS: managed by the owner outside this repository (D15); `unattended-upgrades` is already active on the server.
- Base images: Renovate/Dependabot PRs; Postgres minor upgrades by pulling `postgres:18` (same major). Major upgrade = dump/restore, planned task.

## 10. Facts and assumptions
- The production server is the VPS of §2, not the originally planned home server. *(Owner decision D14, 2026-12-09.)*
- CPU is x86_64 → images are built for `linux/amd64` only (D14, replaces D9).
- The server runs 24/7. *(A9.)*
- Correction (P0-10b): §8 earlier said Compose restarts unhealthy containers; it only restarts exited ones. An unhealthy backend is visible in `docker compose ps` and through the missing Healthchecks.io heartbeat.
- Static public IPv4 and DNS A record checked on the server (§2).
- The owner connects over SSH from anywhere (phone) and deploys from there; host access and hardening are managed outside this repository. *(D13, D15.)*
- Off-site backups: Backblaze B2 (owner already has an account). Outage/backup monitoring: Healthchecks.io. *(Owner decision D6.)*
- B2 lifecycle: hidden 30 days after upload, deleted 7 days after hiding (instead of 1), as a buffer against a compromised server hiding the backups. *(Owner decision, P0-11b, 2026-12-10.)*
- Correction (P0-11b): §7 earlier said lifecycle "keep only last 30 days" and §3 allowed the apt `rclone`; neither works (see §3 and §7).
- Telegram sending verified in production: a test message sent from Settings in the PWA on iPhone reaches the owner's Telegram chat. *(Owner check, P1-03b6, 2026-12-20.)*
