# Architecture

Single-user personal dashboard. The **server is the source of truth**: all scheduling, data fetching and notification dispatch happen in the backend; clients (PWA now, Expo later) only render and mutate through the API.

## 1. Components

```mermaid
flowchart LR
  subgraph Clients
    PWA["iPhone PWA / desktop browser<br/>apps/web (Next.js)"]
    CAL["iOS Calendar<br/>(webcal subscription)"]
    TG["Telegram app"]
    EXPO["Expo app (future)"]
  end

  subgraph Server["Server (VPS, Docker Compose)"]
    CADDY["Caddy<br/>TLS, HSTS, routing"]
    WEB["web<br/>Next.js standalone"]
    subgraph BE["backend (Fastify)"]
      API["HTTP API<br/>/api/*"]
      ICAL["iCal endpoint<br/>/ical/*"]
      HOOK["Telegram webhook<br/>/api/telegram/webhook"]
      WORKER["Worker<br/>pg-boss jobs"]
      DISP["Notification dispatcher"]
    end
    PG[("PostgreSQL 18<br/>app data + pg-boss + api_cache")]
  end

  subgraph External
    OM["Open-Meteo"]
    FD["football-data.org"]
    JOL["Jolpica F1"]
    OF1["OpenF1"]
    TGAPI["Telegram Bot API"]
    APNS["Push services<br/>(APNs / FCM / Mozilla)"]
    DOH["Cloudflare / Google DoH"]
    B2["Backblaze B2 (backups)"]
  end

  PWA -->|HTTPS| CADDY
  CAL -->|HTTPS + token| CADDY
  EXPO -.->|HTTPS + bearer| CADDY
  CADDY -->|/| WEB
  CADDY -->|/api, /ical| BE
  PWA -->|DoH JSON, client-side| DOH
  TGAPI -->|webhook + secret header| CADDY
  API --> PG
  ICAL --> PG
  HOOK --> PG
  WORKER --> PG
  WORKER --> OM & FD & JOL & OF1
  DISP --> PG
  DISP --> TGAPI
  DISP --> APNS
  APNS --> PWA
  TGAPI --> TG
  PG -. nightly encrypted dump .-> B2
```

| Component | Responsibility | Must not |
|---|---|---|
| Caddy | TLS termination, HSTS, path routing (`/api/*`, `/ical/*` → backend; rest → web), request size limits, access log | contain app logic |
| `apps/web` | UI, PWA manifest, service worker, push subscription UI, passkey ceremonies (browser side), client-side tools (subnet calc, DoH, hashes) | call keyed external APIs, hold secrets, implement business rules (those live in `core-domain`) |
| `apps/backend` API | Auth, CRUD, read models with spoiler redaction, Telegram webhook, iCal, health | block on external APIs inside a request (reads come from DB/cache). One exception: `GET /api/telegram/status` asks Telegram on demand with a 5 s limit, because only Telegram knows the state of the webhook (P1-04b4) |
| `apps/backend` worker | Sync jobs, notification planning & dispatch, morning brief, cleanup | run in a request handler |
| PostgreSQL | Data, job queue (`pgboss` schema), API cache | — |

## 2. Backend structure

```
apps/backend/src/
  main.ts                 # composition root: config → db → plugins → modules → roles
  config.ts               # zod-validated env (fails fast on startup)
  db/                     # drizzle schema, migrations, client
  plugins/                # auth (session), rate-limit, security headers, error handler, request logging
  integrations/http/      # shared base: fetchJson, rate limiter, data_source_status
  integrations/<source>/  # client.ts (fetch + limiter), schemas.ts (zod), mapper.ts (→ domain)
  modules/<module>/       # routes.ts, service.ts, repository.ts, jobs.ts
     auth, settings, notifications, push, telegram, brief, weather,
     sports (unified events, spoiler), football, f1, ical, deadlines, inbox, budget, tools, system
  jobs/registry.ts        # pg-boss job names, cron schedules (UTC), queue retry options
  jobs/boss.ts            # pg-boss lifecycle (worker role only): queues, schedules, handlers
```
Layering inside a module: `routes → service → repository/integration`. Business rules are called from `@projectu/core-domain`; services orchestrate I/O around them.

## 3. Request flow (read)

1. Browser `GET /api/sports/events?from&to&sport` with `__Host-session` cookie.
2. Caddy → backend. `auth` plugin resolves session (hash lookup), rejects 401 otherwise.
3. Fastify validates query with zod (`@fastify/type-provider-zod`).
4. Service loads events from DB (never calls the provider inline), loads spoiler state, applies `core-domain` `resolveResultVisibility()` to every event → results stripped server-side when hidden.
5. Response serialised through the zod response schema (extra fields dropped) + `freshness: { fetchedAt, stale }` per source.

## 4. Data sync flow

```
pg-boss cron (UTC) → sync job → integration client (rate limiter, timeout) → zod parse
   → mapper → upsert domain tables (idempotent ON CONFLICT by provider external id)
   → api_cache update → data_source_status success
   → post-sync hooks: notification planner(s) for changed events
on failure: retry with backoff (pg-boss), data_source_status.consecutive_failures++,
            ≥3 → system notification; module serves last good data with stale=true
```

| Job | Schedule (UTC) | Notes |
|---|---|---|
| `football.sync-teams` | Mondays 03:50 | teams of PL, PD, CL |
| `football.sync-fixtures` | daily 04:00 | PL, PD, CL window −7 d…+60 d |
| `football.sync-standings` | daily 04:10 + triggered after matchday ends | stores matchday snapshots |
| `football.poll-live` | every 5 min, self-gating | only runs work if a followed match is in its live/result window; without pg-boss retries |
| `f1.sync-schedule` | daily 04:20 | current season |
| `f1.poll-results` | every 10 min, self-gating | from session end +35 min until results stored (max +12 h) |
| `weather.refresh` | every 30 min | all locations in one call |
| `notifications.dispatch` | every minute | claims due rows |
| `brief.prepare` | materialised as notification | content built at send time |
| `system.cleanup` | daily 03:00 | expired sessions/challenges, `auth_event` older than 1 year, Telegram updates older than 7 days, delivered notifications > 90 d |
| `system.heartbeat` | every 5 min | pings Healthchecks.io (optional) |

## 5. Notification pipeline

```
          ┌──────────── planners (idempotent) ────────────┐
event/deadline/settings change ──► compute desired notifications (core-domain)
                                   ──► UPSERT notification (dedupe_key UNIQUE)
                                       · new → pending
                                       · time changed & still pending → update scheduled_for
                                       · no longer desired (cancelled/postponed/deleted) → cancelled
                                       · cancelled & desired again → pending (attempts reset)
                                       · already expired → not desired; sending/sent/failed/expired untouched
quiet hours changed ──► same transaction: pending with deferred_from → scheduled_for = deferred_from
                                   (the next tick decides again with the new window)
          └────────────────────────────────────────────────┘
dispatch tick (every minute):
  BEGIN; SELECT … WHERE status='pending' AND scheduled_for<=now()
                     OR status='sending' for ≥ 10 min (its process died)
         FOR UPDATE SKIP LOCKED LIMIT 20;
  for each:
    1. expired? (expires_at <= now) → status=expired
    2. quiet hours? (core-domain isInQuietHours, type not exempt)
         → defer: scheduled_for = quiet end, deferred_from = the first scheduled_for;
           if >= expires_at → expired
       (steps 1–2 = core-domain decideDispatch → send | defer until | expire)
    3. no channel enabled for the type → expired; else mark sending, attempts + 1; COMMIT
    4. load fresh context (event, spoiler state, locale)
    5. render per channel (core-domain renderers + core-i18n), spoiler filter applied HERE
    6. for each enabled channel (notification_preference):
         INSERT notification_delivery (notification_id, channel) as failed "interrupted"
           ON CONFLICT DO UPDATE only where it had failed (never where it was sent)
         → only if a row was written: send (Telegram / Web Push to every subscription)
         → record result (provider message id, error)
    7. ≥ 1 channel delivered → sent; all failed → pending again in 1, 5, 15 min, then failed
       (failed at once when the retry would come after expires_at)
```
Guarantees:
- **No duplicates**: `notification.dedupe_key` unique; per-channel `notification_delivery` unique; a crash between send and record can at worst duplicate one channel message (accepted, logged as "resuming interrupted notification"), and so can a Telegram or push request whose answer is lost, because it counts as failed.
- **Nothing gets stuck**: a notification left `sending` by a dead process is claimed again after 10 minutes and skips the channels that have delivered; a worker that is stopped gives the ones it has not started back as pending.
- **Quiet hours changes miss nothing**: a tick share-locks `app_settings` while it decides, and the settings update locks the same row first, so a deferral by the old window is either visible to the update or made with the new one.
- **Spoiler safety**: content is rendered at send time from current spoiler state; result notifications for spoiler-protected sports never contain the score (they say "finished" + "Watched" button).
- **No stale alerts**: pre-event notifications have `expires_at = event start`; after downtime they expire instead of firing late.

Dedupe keys: `football:kickoff:{matchId}:{minutes}`, `football:result:{matchId}`, `f1:session:{sessionId}:{minutes}`, `f1:result:{sessionId}`, `deadline:{deadlineId}:{offsetDays}`, `brief:{localDate}`, `budget:{categoryId}:{month}:{threshold}`, `system:{source}:{date}` and `system:backup:{date}` (local date; only inserted when missing, never rescheduled), `system:security:{uuid}` (one per security event).

## 6. Spoiler filtering (single rule, applied everywhere)

`resolveResultVisibility({ event, spoilerEnabledForSport, watchedAt, now, autoRevealHours })` in `core-domain` returns
`{ kind: 'visible' } | { kind: 'hidden', revealsAt: Date } | { kind: 'not-finished' }`.

Visible iff event finished AND (event not followed OR spoiler off for sport OR watched OR `now ≥ finishedAt + 24 h`). Only followed events (favourite teams, PL headline match, F1 sessions) are protected.

| Surface | Enforcement point |
|---|---|
| API (events, match detail, F1 results) | backend service before serialisation; hidden fields are **absent** in JSON |
| Standings (PL/La Liga table, F1 championships) | if any followed event of the competition is hidden → serve snapshot as of the last fully-visible matchday/round + flag `asOf` |
| Morning brief | rendered at read/send time with the same function |
| Web Push / Telegram | rendered at send time; result notifications redacted |
| iCal | schedule only, never results (independent of spoiler state) |
| Driver comparison | season aggregates computed only from rounds whose race is visible |

## 7. Caching strategy

| Layer | What | TTL / invalidation |
|---|---|---|
| Domain tables | normalised events, teams, standings snapshots, results | upserted by sync jobs; the read model |
| `api_cache` | raw provider responses keyed by `(source, cache_key)` | per source (weather 30 min, fixtures 24 h, OpenF1 historical ∞); used for stale fallback and to avoid re-fetching immutable data |
| HTTP | API JSON: `Cache-Control: no-store`; static assets: immutable hashed; iCal: `Cache-Control: private, max-age=900` | — |
| Client | TanStack Query (stale 60 s, refetch on focus) | invalidated after mutations |
| Service worker | app shell (the assets of the offline page) + offline fallback page only; network first; no API caching | versioned per build; older caches are deleted when the new worker activates |

## 8. Error handling

- Typed errors: `AppError` discriminated union (`kind: 'not-found' | 'validation' | 'bad-request' | 'unauthorized' | 'forbidden' | 'conflict' | 'rate-limited' | 'upstream-unavailable'`) mapped to HTTP status in one Fastify error handler; response body `{ error: { code, message, issues? } }` (`errorResponseSchema` in `core-schemas`) without stack traces. `code` defaults to the kind (`not-found`, `validation`, …) or a specific code (`last-passkey`, 400 `challenge-expired` / `passkey-verification-failed` of kind `bad-request`); framework client errors map to `bad-request`, `payload-too-large`, `unsupported-media-type`; everything unexpected becomes `internal` (500) and is logged with details.
- Every `catch` either handles (with a log entry including context) or rethrows with `cause`. No empty catch.
- Integrations return `IntegrationResult<T>` (data or an `IntegrationError`); sync jobs throw (`describeIntegrationError`) to let pg-boss retry.
- Unhandled rejections / uncaught exceptions → log fatal, exit (Docker restarts the container).
- UI: each dashboard widget is an independent boundary; failure renders a compact error card, never blanks the page. `DashboardLayout` (`apps/web/src/features/dashboard`) gives each widget its boundary; `WidgetQuery` keeps already loaded data on screen, marked as stale, when reloading it fails.

## 9. Observability

- Structured JSON logs (Fastify's pino) with `reqId`, `jobName`, `jobId`, `notificationId`; secrets/cookies/tokens redacted via pino `redact`.
- `GET /api/health/live` (process up) and `GET /api/health/ready` (DB query + pg-boss started) — unauthenticated, no details beyond status.
- In-app **System** page: `data_source_status`, failed jobs (last 7 days, read from `pgboss.job` because the pg-boss API cannot filter by state), last notifications with delivery results, last `backup_run` (written by the backup script via the CLI), app version (`GIT_SHA` of the image), DB size. `GET /api/system/summary` (session required) serves all of it except the notifications, which P1-02e adds.
- External dead-man's switch: `system.heartbeat` → Healthchecks.io; backup script pings its own check. Outage of the server → e-mail.
- Docker log rotation (`json-file`, 10 MB × 5).

## 10. Expo readiness

| Concern | Prepared by |
|---|---|
| Types & validation | `core-schemas` (zod) |
| API access | `core-api-client` (fetch-based, base URL + auth strategy injected: cookie for web, bearer for native) |
| Business rules (spoiler, budget, subnet calc, formatting) | `core-domain`, `core-nettools`, `core-i18n` — no DOM/Node APIs |
| Auth | session table supports bearer tokens (`client_kind`); passkeys on native need Associated Domains (`/.well-known/apple-app-site-association` served by web) |
| Push | native push would be a third channel (`expo`) in `notification_preference`; pipeline unchanged |
| Data hooks | when Expo starts, TanStack Query hooks move from `apps/web/src/features/*/hooks` to `packages/feature-*` |

`core-api-client`: `createApiClient({ baseUrl, auth, fetch })` offers `get/post/patch/delete`, parses every body with the schema the caller passes (`z.undefined()` for 204) and returns `{ ok: true, data }` or `{ ok: false, error }` with `error.kind`: `network` (no response), `api` (the error body of §8 + status) or `invalid-response` (anything else, including proxy error pages). `auth` is `cookieAuth` or `bearerAuth(getToken)`; only a failing `getToken` rejects.

Web data layer (`apps/web/src`): `lib/api-client.ts` exports the one `apiClient` (`baseUrl: ''`, `cookieAuth`, global `fetch`); `lib/unwrap.ts` turns an `ApiResult` promise into its data or throws `ApiRequestError` (carrying the `ApiError` as `error`), so query and mutation functions read `() => unwrap(apiClient.get(path, { schema }))`; `providers/query-provider.tsx` holds the `QueryClient` (stale 60 s, refetch on focus, §7) and wraps the root layout. The UI locale comes from `i18n/negotiate-locale.ts` (`Accept-Language`, highest-weighted supported language, regions ignored, default `sk`) and is set on `<html lang>`; reading the request header makes every page dynamically rendered. In development `next.config.ts` rewrites `/api/*` to the backend at `http://127.0.0.1:4000`; in production Caddy routes it.

Assumptions:
- Web and API share one origin (ADR 0010), so cookie auth sends `credentials: 'same-origin'`; a dev setup on two ports needs a proxy, not CORS.
- Every non-GET request is sent as `application/json`, with `{}` when there is nothing to send (Fastify rejects an empty JSON body).
- `fetch` is injected and typed structurally, because `core-*` packages build without DOM or Node typings. Request cancellation (`AbortSignal`) is not supported yet.

## 11. Dependencies (with reasons)

| Package | Where | Reason |
|---|---|---|
| `turbo` | root (dev) | task orchestration + caching |
| `typescript`, `eslint`, `prettier`, `turbo` | root (dev) | typecheck, lint, format |
| `vitest`, `vite` | root (dev) | tests (`vite` is a required peer of Vitest 5) |
| `@eslint/js`, `typescript-eslint` | core-config | shared flat ESLint config (recommended + `strictTypeChecked`) |
| `@types/node` | core-config, backend (dev) | Node typings for tooling and the backend only (never in runtime `core-*`) |
| `@testcontainers/postgresql` | backend (dev) | integration tests against real PostgreSQL (one container per run, one database per test file). Its optional native install scripts (`cpu-features`, `ssh2`, `protobufjs`) are denied in `pnpm-workspace.yaml` |
| `zod` | core-schemas, core-api-client, core-nettools, backend, web | boundary validation, type derivation |
| `fastify`, `@fastify/type-provider-zod` | backend | HTTP server, schema-validated routes. The provider declares `@fastify/swagger` and `openapi-types` as required peers (type-only use), so pnpm installs them too; accepted — both are small and from the fastify org |
| `@fastify/cookie` | backend | session cookie parsing/setting |
| `@fastify/rate-limit` | backend | rate limits on auth, webhook, iCal (in-memory store; used through `createRateLimit()` in one global hook, SECURITY.md §6) |
| `drizzle-orm`, `drizzle-kit` (dev), `pg` | backend | query layer, migrations, driver (ADR 0003) |
| `pg-boss` | backend | jobs (ADR 0004); 12.40.0. Its required peer `@opentelemetry/api` (tracing API only, a no-op without an SDK) is installed with it — accepted, no SDK is added |
| `@simplewebauthn/server` / `@simplewebauthn/browser` | backend / web | WebAuthn ceremonies (ADR 0005); server 14.1.0, browser 14.0.0 (its latest release — the two are released separately; it has no dependencies of its own) |
| `web-push`, `@types/web-push` (dev) | backend | VAPID + payload encryption (ADR 0006); the request itself is sent with `fetch`. 4.0.0 (ESM, same API as 3.x); its typings exist only for 3.6 |
| `@date-fns/tz` | core-domain | zone offsets from the runtime's `Intl` data for DST-safe zone math (ADR 0011) |
| `next`, `react`, `react-dom` | web | UI framework (given) |
| `@tanstack/react-query` | web | server-state caching, retries, focus refetch; portable to Expo |
| `tailwindcss`, `@tailwindcss/postcss` (dev) | web | styling without a component library; v4 is configured in CSS (`src/app/globals.css`) and runs as a PostCSS plugin in the Next.js build. Its native engine ships as prebuilt per-platform optional packages without install scripts |
| `sharp` | web (dev) | renders the committed PWA PNG icons from `public/icons/icon.svg` (`pnpm --filter @projectu/web icons`, P0-08a); 0.35.5, the version Next.js already installs as its optional image-optimisation dependency, so the lockfile gains no new package. Its prebuilt per-platform `@img/*` binaries need no install script |
| `@testing-library/react`, `@testing-library/dom`, `jsdom` | web (dev) | component tests that query the rendered DOM by role and text, as a user would; `@testing-library/dom` is a required peer of the React package. Only files with `// @vitest-environment jsdom` load jsdom |

Deliberately **not** added: Telegram SDK, HTTP client libs (native `fetch`), chart library (hand-written SVG charts — bar/line/donut are small), i18n library, iCal library (RFC 5545 subset hand-written with tests), helmet (headers set in Caddy + small hook), Redis.
