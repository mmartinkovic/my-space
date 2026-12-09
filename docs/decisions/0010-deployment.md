# ADR 0010 — Deployment: Docker Compose + Caddy on a single server

- Status: Accepted
- Date: 2026-11-25

## Context
Physical Ubuntu server at home, 2 GB RAM, port forwarding available, own domain, no existing reverse proxy, no external storage.

## Decision
- **Docker Compose** with services: `caddy`, `web`, `backend`, `postgres`. Backend runs API and worker in one process (`BACKEND_ROLES=api,worker`), splittable later.
- **Caddy** as reverse proxy: automatic HTTPS (Let's Encrypt), HSTS, single origin — `/api/*` and `/ical/*` → backend, everything else → web. Same origin removes CORS and simplifies CSRF.
- **Images are built in GitHub Actions** and pushed to GHCR; the server only pulls (a Next.js build does not fit comfortably in 2 GB RAM).
- **Deploy** = `ops/deploy.sh` run on the server: pull images → run migrations (one-off container) → `docker compose up -d` → readiness check. No inbound SSH from the internet.
- **Backups**: nightly `pg_dump` → `age` encryption → `rclone` to **Backblaze B2 free tier (10 GB)**, lifecycle rule keeps 30 days; monthly restore drill.
- **Swap**: 2 GB swap file as OOM safety net.

## Alternatives
- Bare-metal systemd services — less reproducible. Rejected.
- Nginx + certbot — more moving parts than Caddy. Rejected.
- Cloudflare Tunnel — fallback if the ISP uses CGNAT or blocks 80/443 (see DEPLOYMENT.md).

## Consequences
- + Reproducible, one command to update.
- − Home internet/power outages = missed notifications; mitigated by an external dead-man's-switch (Healthchecks.io free) alerting by e-mail.

## Amendment (2026-12-09)
The production server is a **VPS**, not the home server (PLAN D14): Ubuntu 24.04, x86_64, 7.8 GB RAM, public IPv4 on its own interface, no web server installed. The decision above stands; what changes:
- No router, port forwarding or Apache to disable; the Cloudflare Tunnel fallback no longer applies.
- Images are built for `linux/amd64` only. Building in CI stays: the server remains pull-only.
- No swap file: the memory limits total ≈ 1.1 GB.
- The owner deploys over SSH from anywhere; host hardening (SSH, firewall, OS updates) is managed outside the repository (D15).
- Outages are now the provider's rather than the home's; Healthchecks.io still detects them.
