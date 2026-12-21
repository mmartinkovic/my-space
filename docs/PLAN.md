# Technical plan

Status legend: `[ ]` todo · `[~]` in progress · `[x]` done. Update the checkbox on the **subtask** line; a parent task is done when all its subtasks are done.

Related: [ARCHITECTURE](ARCHITECTURE.md) · [DATA-MODEL](DATA-MODEL.md) · [DATA-SOURCES](DATA-SOURCES.md) · [SECURITY](SECURITY.md) · [DEPLOYMENT](DEPLOYMENT.md) · [DESIGN](DESIGN.md) · [features/](features/) · [decisions/](decisions/)

## How to work this plan (LLM-sized subtasks)
The plan is split into **small, self-contained subtasks** (IDs like `P0-06c`) so that each can be finished in one focused session with little context, consistently and cheaply.

- **One subtask per session, branch and PR.** Branch `feat/<id>-<slug>` (e.g. `feat/p0-03a-config-logger`) from an up-to-date `main`; Conventional Commits; open a PR; wait for green CI. The owner tests the PR and merges it. Commit only when the owner asks (CLAUDE.md); `/autopilot` works through eligible subtasks this way unattended (`.claude/skills/autopilot/SKILL.md`).
- **Read only what the subtask lists** under *Ctx* (plus `CLAUDE.md`). Don't scan the whole repo or all docs; open other files only when the code you touch imports them.
- **Stay inside *Files*.** Needing to touch other areas means the subtask is mis-scoped — stop and propose a split or a plan change.
- **Size rule:** one concern, roughly ≤ 8 files changed, tests included. If a subtask turns out bigger, split it here (`P0-06c` → `P0-06c1`, `P0-06c2`) before continuing.
- **Done** = `pnpm typecheck && pnpm lint && pnpm test` (+ `pnpm test:integration` when backend/DB is touched) green, *Done* criteria met, no placeholders/TODOs, docs updated if facts changed, SECURITY.md §10 checklist run, checkbox ticked.
- **(owner)** marks subtasks that need the owner's hands (accounts, server, iPhone). Agents prepare scripts and checklists; the owner executes and reports results, which are recorded under "Deployment records".
- Field keys: **Files** = scope · **Do** = what to build · **Done** = acceptance + tests · **Ctx** = the only docs to read · **Deps** = subtasks merged first.

## Test checkpoints (owner)
At the end of each subtask below, the agent tells the owner exactly how to try it out.
Test instructions always name the exact branch: before the PR is merged they start with `git switch <feature-branch>`; "on `main` after `git pull`" is written only once the PR is actually merged (check `gh pr view <n> --json state`).

| After | What the owner can try | Where |
|---|---|---|
| P0-01d | `pnpm dev` → empty page on :3000, backend answers on :4000 (technical smoke test) | dev PC |
| P0-07c | First real flow: setup + passkey login (Windows Hello) | dev PC, localhost |
| P0-10d | First version on the iPhone: HTTPS on the own domain, Add to Home Screen, Face ID login | iPhone + server |
| P1-01c, P1-03b6 | Test push notification; test message from the Telegram bot | iPhone |
| P2-03b | First useful features: deadlines and inbox | iPhone |
| P3-07c | Sports calendar, spoiler mode, iCal subscription | iPhone |
| P4-04 | **MVP** — morning brief, daily use | iPhone |

## Milestones
| Phase | Theme | Outcome |
|---|---|---|
| 0 | Foundation | Monorepo, CI, DB, auth, PWA shell, jobs, deploy & backups on the production server |
| 1 | Notifications core | Web Push + Telegram delivery pipeline with quiet hours |
| 2 | School & inbox | Deadlines with reminders, quick capture (app + Telegram) |
| 3 | Sports core | Football + F1 schedule/results, spoiler mode, unified calendar, iCal |
| 4 | Morning brief | Weather, brief via push/Telegram/app, dashboard |
| **— MVP cut —** | | Daily-usable app: brief, deadlines, inbox, sports calendar, spoilers, iCal, Telegram |
| 5 | Budget | Transactions, limits, alerts, charts, Telegram quick add |
| 6 | Football extended | Tables, main matches of the round (Liverpool + headline), CL |
| 7 | F1 extended | Standings, driver comparison, track overview |
| 8 | Network tools | Subnet/VLSM, IPv6, DNS, encoders, hashes, whoami, ports |
| 9 | Polish | Upgrades, accessibility, smoke tests |

## Owner prerequisites (prepare before the listed subtask)
| Item | Needed by | Status |
|---|---|---|
| Node 26, pnpm 11, Docker Desktop (WSL2), `gh` login on the dev PC | P0-01a | done 2026-11-26 |
| Public GitHub repo `my-space`, commits with GitHub noreply e-mail | P0-02 | noreply set 2026-11-26; repo published after the docs commit |
| Healthchecks.io account + checks `heartbeat`, `backup` | P0-09b, P0-11b | `heartbeat` created 2026-12-03; `backup` created 2026-12-10 |
| Server: Docker Engine + Compose plugin installed (DEPLOYMENT.md §3) | P0-10d | done 2026-12-09 |
| Server: `age` + `rclone` installed (DEPLOYMENT.md §3) | P0-11b | done 2026-12-09; `rclone` replaced by v1.76.0 from rclone.org 2026-12-10 |
| Backblaze B2 bucket + bucket-scoped key without delete permission | P0-11b | done 2026-12-10 |
| `age` key pair generated on the PC (private key in password manager) | P0-11b | done 2026-12-10 (X25519, `-pq=false`) |
| Telegram bot via @BotFather | P1-03b6 | done 2026-12-20 |
| football-data.org API token (free registration) | P3-01b | done 2026-12-20 (`FOOTBALL_DATA_API_TOKEN` in the local `.env`) |

---

## Phase 0 — Foundation

### P0-01 Monorepo bootstrap
#### [x] P0-01a Workspace root
- **Files:** `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, `.nvmrc`, `.prettierrc.json`, `.prettierignore`, `.editorconfig`, `.gitattributes`
- **Do:** Node 26 pinned (`.nvmrc`, `engines`), pnpm 11 pinned (`packageManager`), lockfile committed; turbo tasks `dev`, `build`, `typecheck`, `lint`, `test`, `test:integration`; `format` / `format:check` run Prettier at the root. pnpm settings (`engineStrict`) live in `pnpm-workspace.yaml` (no `.npmrc`). `.gitattributes` forces LF (`* text=auto eol=lf`) so shell scripts and Docker builds work from a Windows checkout. Markdown docs are excluded from Prettier (hand-formatted tables).
- **Done:** `pnpm install` succeeds; `pnpm typecheck`, `pnpm lint`, `pnpm test` run (no-op) without error.
- **Ctx:** ADR 0001, ADR 0009. **Deps:** —

#### [x] P0-01b `core-config` (tsconfig, ESLint, Vitest presets)
- **Files:** `packages/core-config/**`
- **Do:** tsconfig bases (`base`, `library`, `node`, `nextjs`) with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`. ESLint flat config: `no-explicit-any`, `consistent-type-assertions` (`assertionStyle: never`; confirm `as const` stays allowed, else configure), `no-non-null-assertion`, `switch-exhaustiveness-check`, `no-floating-promises`, `no-misused-promises`, `no-empty` (incl. catch), `no-restricted-imports` for deep `@projectu/*/…`, `no-restricted-exports` default with exceptions for Next.js special files (`page`, `layout`, `loading`, `error`, `not-found`, `route`, `manifest`, `middleware`, config files). Vitest preset.
- **Done:** a lint fixture test proves `any`, `as X`, `!` and a default export fail while `as const` passes.
- **Notes (done 2026-11-26):** exports `@projectu/core-config/eslint` (`createEslintConfig({ rootDir, ignores })`, based on `strictTypeChecked`), `/vitest` (`vitestPreset`), `/tsconfig/*.json`. Extra rules from CLAUDE.md: no `enum`, `type` over `interface`, type-only imports, no `console`. TypeScript pinned to **6.0.3** (typescript-eslint 8.74 supports `<6.1`; TS 7 later). Root dev tools: `typescript`, `eslint`, `vitest`, `vite` (required peer of Vitest). pnpm 11 rejects releases younger than its minimum release age — versions were pinned to the previous release (`vite` 8.3.8, `@types/node` 26.6.10) instead of adding exclusions.
- **Ctx:** CLAUDE.md "Coding conventions", ADR 0001 "Rules". **Deps:** P0-01a

#### [x] P0-01c Core package skeletons
- **Files:** `packages/core-{schemas,domain,nettools,i18n,api-client}/{package.json,tsconfig.json,eslint.config.js,vitest.config.ts,src/index.ts,src/index.test.ts}`, `packages/core-config/{eslint,tsconfig,test}/**`
- **Do:** one entry point each (`exports: { ".": "./src/index.ts" }`), named exports, one sample unit test per package.
- **Done:** `pnpm test` runs 5 green tests; a deep import of a package is a lint error.
- **Notes (done 2026-11-26):** each package ships one small real export instead of a dummy: `localeSchema`/`Locale` (schemas, adds `zod`), `defaultLocale` (i18n, depends on schemas), `assertNever` (domain), `isIpv4Address` (nettools), `joinUrl` (api-client). `core-config` gained: `universal: true` option (forbids `node:*` imports and Node globals in runtime `core-*` code), a tooling tsconfig used by ESLint for root `*.config.*` files (Node types stay out of `src`), `no-undef` off (TypeScript reports it), and `.ts` extensions in relative imports (`allowImportingTsExtensions` + `rewriteRelativeImportExtensions`).
- **Ctx:** ADR 0001. **Deps:** P0-01b

#### [x] P0-01d App skeletons + confirmed commands
- **Files:** `apps/backend/{package.json,tsconfig.json,src/main.ts}`, `apps/web/**` (minimal Next.js 16 App Router page, `next.config.ts` with `transpilePackages`, `output: 'standalone'`), `CLAUDE.md` (Commands section), `README.md` (Local development)
- **Do:** backend runs TypeScript natively on Node 26 (`node --watch src/main.ts`, no build step); web imports one symbol from a core package to prove wiring.
- **Done:** `pnpm dev`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test` work; CLAUDE.md commands table marked confirmed.
- **Notes (done 2026-11-26):** backend = minimal Fastify bootstrap (no routes yet; P0-03 adds config, errors, health), imports `isIpv4Address` to prove wiring; no `tsx` — Node 26 type stripping runs `src/*.ts` and workspace sources directly (ADR 0009), `erasableSyntaxOnly` added to the base tsconfig. Web = Next.js 16.4.6 / React 19.3.1, `<html lang>` from `core-i18n`, `next-env.d.ts` git-ignored, `typecheck` runs `next typegen` first. Apps get `test` scripts with their first tests (P0-03a, P0-07a). Verified: `pnpm dev` serves both apps, `pnpm build` builds the web app. CLI paths in docs changed from `node dist/cli.js` to `node src/cli.ts`. Dev servers bind to `127.0.0.1` (backend via new `BACKEND_HOST`, default `127.0.0.1`; the container sets `0.0.0.0`) — P0-03a moves it into the zod config.
- **Ctx:** ADR 0001, ADR 0009, README "Local development". **Deps:** P0-01c

### P0-02 CI and dependency hygiene
#### [x] P0-02 CI workflow, Dependabot, branch protection
- **Files:** `.github/workflows/ci.yml`, `.github/dependabot.yml`, `README.md`
- **Do:** CI on push/PR: install (pnpm cache) → typecheck → lint → test → build on Node 26; `pnpm audit --prod` (fail on high/critical). Dependabot weekly for npm, GitHub Actions, Docker. Document branch protection on `main` (required CI check) in README.
- **Done:** CI green on this PR; branch protection enabled by the owner.
- **Notes (done 2026-11-26):** single job `verify` (also the required status check); actions pinned to commit SHAs (checkout v7.0.1, pnpm/action-setup v6.1.1, setup-node v7.1.0); pnpm version from `packageManager`, Node from `.nvmrc`; `format:check` added to the pipeline; Next/Turbo telemetry off in CI. Dependabot: npm + github-actions, grouped, relying on its documented default 3-day cooldown; the Docker ecosystem is added in P0-10a (no Dockerfiles yet). `test:integration` joins CI in P0-04b.
- **Ctx:** DEPLOYMENT.md §6. **Deps:** P0-01d

### P0-03 Backend skeleton
#### [x] P0-03a Config & logger
- **Files:** `apps/backend/src/{config.ts,logger.ts,main.ts}`, tests
- **Do:** zod-validated env (process exits with a readable list of missing/invalid vars); pino JSON logger with the `redact` list.
- **Done:** tests: missing var → readable error; redacted keys never appear in log output.
- **Notes (done 2026-11-26):** `loadConfig(env)` returns a `ConfigResult` union; issues contain variable + rule only (never values); empty values count as missing. Variables so far: `NODE_ENV` (required), `LOG_LEVEL`, `BACKEND_HOST`, `BACKEND_PORT` (defaults) — later subtasks add theirs (`BACKEND_ROLES`/`TRUST_PROXY_CIDRS` in P0-03c, `DATABASE_URL` in P0-04a, …). `.env` loaded with Node's `--env-file-if-exists` in `dev` (no dotenv dependency); production env comes from Compose. Logger: pino `redact` paths + request serializer masking iCal path tokens and `token` query params (`maskUrl`). Backend now has a `test` script; `core-nettools` dependency dropped (wiring proof no longer needed).
- **Ctx:** `.env.example`, SECURITY.md §2 (I2), §7. **Deps:** P0-01d

#### [x] P0-03b Errors & validation
- **Files:** `apps/backend/src/{app.ts,errors.ts,plugins/error-handler.ts}`, tests
- **Do:** `buildApp()` factory; `AppError` union + single error handler (`{ error: { code, message } }`, no stack traces); 404 shape; `@fastify/type-provider-zod` wired.
- **Done:** `app.inject` tests for 404 shape, validation error shape, internal error hides details.
- **Notes (done 2026-11-26):** `AppError` class carrying an `AppErrorDetail` union (`validation` with `issues`; other kinds with optional specific `code`, e.g. `last-passkey`), `statusForKind` with `assertNever`. Error handler also covers Zod request validation (dotted issue paths), response-schema violations (generic 500), and Fastify client errors (400 `bad-request`, 413, 415). `errorResponseSchema` / `validationIssueSchema` added to `core-schemas` (API contract). `buildApp({ logger })` factory; main uses it. Uses `@fastify/type-provider-zod` 1.0.3 (official fastify org package).
- **Ctx:** ARCHITECTURE.md §8. **Deps:** P0-03a

#### [x] P0-03c Health, roles, proxy trust, shutdown
- **Files:** `apps/backend/src/{modules/system/health.routes.ts,roles.ts,main.ts}`, tests
- **Do:** `GET /api/health/live`, `/api/health/ready` (checks registered dependencies; DB added in P0-04b); `trustProxy` limited to `TRUST_PROXY_CIDRS`; `BACKEND_ROLES` toggles api/worker; `SIGTERM` closes server, pg-boss and pool within 10 s.
- **Done:** inject tests for both health routes; unit test of role parsing.
- **Notes (done 2026-11-26):** readiness = list of `ReadinessCheck { name, isReady }` passed to `buildApp`, each limited to 2 s; failures/timeouts → 503 `{ status: 'not-ready' }`, failing names only in the log. Response schemas `livenessResponseSchema` / `readinessResponseSchema` added to `core-schemas`. Config gained `BACKEND_ROLES` (default `api,worker`, deduplicated) and `TRUST_PROXY_CIDRS` (CIDR list, empty = trust none → `trustProxy: false`). The HTTP server runs in every role (health serves the container healthcheck); the role switch gets something to toggle with the first API module (P0-06a) and the worker (P0-09a). Graceful shutdown in `shutdown.ts` (SIGTERM/SIGINT, 10 s hard limit, repeated signals ignored); pg-boss and the DB pool close via Fastify `onClose` hooks when they arrive.
- **Ctx:** ARCHITECTURE.md §9, SECURITY.md §6 (last line). **Deps:** P0-03b

### P0-04 Database & migrations
#### [x] P0-04a Drizzle setup & migration CLI
- **Files:** `apps/backend/src/db/{client.ts,schema/index.ts}`, `apps/backend/drizzle.config.ts`, `apps/backend/src/cli.ts` (`db:migrate`), `compose.dev.yaml`, `docs/decisions/0003-orm-drizzle.md`
- **Do:** decide the Drizzle version per ADR 0003 and pin it in the ADR; `compose.dev.yaml` runs `postgres:18`; scripts `db:generate`, `db:migrate`.
- **Done:** `docker compose -f compose.dev.yaml up -d postgres` + `pnpm --filter @projectu/backend db:migrate` work on an empty schema.
- **Notes (done 2026-11-26):** Drizzle 1.0 still RC → `drizzle-orm` 0.45.4 / `drizzle-kit` 0.31.11 / `pg` 8.23.1 (ADR 0003). `DATABASE_URL` (postgres:// URL) is now required config. `db:migrate` = own CLI (`src/cli.ts`) with drizzle-orm's migrator: checks connectivity first (`select 1`), treats a missing/empty journal as "no migrations"; error output shows the cause chain (never the password). `compose.dev.yaml`: `postgres:18`, loopback-only port, password from `.env`, volume at `/var/lib/postgresql` (PG 18 layout). esbuild install script denied (`allowBuilds`). Verified against a real PostgreSQL 18.7 container: no-migrations run, a throwaway migration applied once (idempotent re-run), wrong password and unreachable server fail with exit 1. Automated DB tests start with P0-04b.
- **Ctx:** ADR 0002, ADR 0003, DATA-MODEL.md "Conventions". **Deps:** P0-03c

#### [x] P0-04b Integration test harness
- **Files:** `apps/backend/test/{db.ts,setup-integration.ts}`, `apps/backend/vitest.integration.config.ts`, readiness DB check, `.github/workflows/ci.yml` (add `pnpm test:integration` step)
- **Do:** Testcontainers helper: fresh PostgreSQL per test file with migrations applied; `test:integration` script; `/api/health/ready` checks the DB.
- **Done:** integration test: ready → 200 with DB, 503 when the DB is unreachable.
- **Notes (done 2026-11-26):** one `postgres:18` container per run (`test/setup-integration.ts`, Vitest `globalSetup` + `provide`/`inject`), and per test file a fresh migrated database via `createTestDatabase()` / `drop()` in `test/db.ts` — same isolation as a container per file, much faster. Integration tests are named `*.int.test.ts` (excluded from `pnpm test`). `databaseReadinessCheck(pool)` wired in `main.ts`; the pool closes in an `onClose` hook and idle-client errors are logged (`onPoolError`, otherwise pg's `error` event would crash the process). CI runs `pnpm test:integration`. Testcontainers' optional native build scripts (`cpu-features`, `ssh2`, `protobufjs`) are denied via `allowBuilds`. Verified manually: dev DB up → ready 200, stopped → 503 with `failing: ["database"]` in the log.
- **Ctx:** CLAUDE.md "Testing". **Deps:** P0-04a

#### [x] P0-04c First migration: enums, settings, auth tables
- **Files:** `apps/backend/src/db/schema/{enums.ts,settings.ts,auth.ts}`, generated migration, tests
- **Do:** enums needed so far, `app_settings` (seeded singleton), `webauthn_credential`, `recovery_code`, `webauthn_challenge`, `session`, `auth_event`.
- **Done:** integration tests (`*.int.test.ts` with `createTestDatabase()`): CHECK constraints reject invalid rows (e.g. `app_settings.id = 2`, session `expires_at < created_at`).
- **Notes (done 2026-11-26):** shared column helpers in `schema/columns.ts` (`bytea` custom type — Drizzle 0.45 has none; `uuidv7()` primary key). Two migrations: generated DDL `0000_settings_and_auth` and the custom `0001_seed_app_settings` (`db:generate --custom`). Name UNIQUE constraints explicitly (Drizzle's automatic names keep the camelCase key despite `casing`). Tests assert constraint names via `expectViolation` (`test/violations.ts`). drizzle-kit output is excluded from Prettier. Assumptions recorded in DATA-MODEL.md "Settings & auth". The 1–30 range of reminder offsets is validated by zod when the settings API arrives.
- **Ctx:** DATA-MODEL.md "Conventions", "Enums", "Settings & auth". **Deps:** P0-04b

### P0-05 Shared foundations
#### [x] P0-05a `core-i18n` dictionaries & formatters
- **Files:** `packages/core-i18n/src/**`
- **Do:** `sk` source dictionary, `en` typed via `satisfies` (missing key = type error); parameterised messages; formatters: date/time in zone, relative time, EUR, numbers.
- **Done:** plural tests (sk 1 / 2–4 / 5+), formatter tests with explicit zone.
- **Notes (done 2026-11-26):** `getDictionary(locale)` + `Dictionary` type (shape of `sk.ts`); first messages are `nav.*` (for P0-07a) and `duration.{days,hours,minutes}({ count })`. Later modules add their strings to `sk.ts` and `en.ts`. Formatters: `formatDate` / `formatTime` / `formatDateTime` (`timeZone` required), `formatRelativeTime` (`now` passed in), `formatNumber`, `formatEuro({ cents })` — `cents` is a plain `number` until a `Cents` brand exists. Behaviour choices are recorded in ADR 0008 "Assumptions".
- **Ctx:** ADR 0008. **Deps:** P0-01c

#### [x] P0-05b `core-domain/time`
- **Files:** `packages/core-domain/src/time/**`
- **Do:** `toUtcInstant({ localDate, localTime, zone })`, `startOfLocalDay`, `startOfLocalMonth` with `@date-fns/tz` (ADR 0011).
- **Done:** DST tests (2027-03-28, 2027-10-31 and current-year equivalents); non-existent/ambiguous local times documented and tested.
- **Ctx:** ADR 0011. **Deps:** P0-01c

#### [x] P0-05c `core-domain/quiet-hours`
- **Files:** `packages/core-domain/src/quiet-hours/**`
- **Do:** `isInQuietHours`, `nextQuietHoursEnd` with explicit `now` and zone; windows wrapping midnight.
- **Done:** table-driven tests incl. DST nights and midnight wrap.
- **Notes (done 2026-11-26):** both take `{ now, zone, quietHours: { start, end } }`; times are `HH:mm` or `HH:mm:ss` (the shape of PostgreSQL `time`). `nextQuietHoursEnd` is the next wall-clock occurrence of `end` after `now`, so callers check `isInQuietHours` first. `localDateOf` and the new `addLocalDays` are shared from `time/zone.ts` (not part of the package API). Boundary and DST choices are in features/notifications.md "Assumptions".
- **Ctx:** features/notifications.md "Rules". **Deps:** P0-05b

#### [x] P0-05d `core-schemas` base + `core-api-client`
- **Files:** `packages/core-schemas/src/{common.ts,errors.ts,health.ts}`, `packages/core-api-client/src/**`
- **Do:** branded id helpers (error and health response schemas already exist since P0-03b/P0-03c); client with typed `get/post/patch/delete`, zod-parsed responses, `ApiError` union, injectable auth strategy (cookie / bearer).
- **Done:** client tests with a fake `fetch` (success, API error, network error, schema mismatch).
- **Notes (done 2026-11-28):** ids are declared with `idSchema('DeadlineId')`. The client returns results instead of throwing, so the P0-07a data layer has to unwrap them for TanStack Query; its behaviour and assumptions are in ARCHITECTURE.md §10.
- **Ctx:** ARCHITECTURE.md §8, §10. **Deps:** P0-01c

### P0-06 Authentication backend
#### [x] P0-06a Sessions & global auth hook
- **Files:** `apps/backend/src/plugins/auth.ts`, `apps/backend/src/modules/auth/{session.service.ts,session.repository.ts,auth-event.ts}`, tests
- **Do:** opaque token (SHA-256 hash stored), `__Host-session` cookie with exact flags, 30-day sliding expiry, global `onRequest` hook with the public allowlist, `auth_event` writer; **route-enumeration test**.
- **Done:** every non-allowlisted route → 401 without a session (test iterates all registered routes).
- **Notes (done 2026-11-30):** `buildApp` takes a `sessions: SessionService` (`createSessionService({ repository, clock })`); tests use the in-memory repository and `signIn()` from `test/sessions.ts`. `@fastify/cookie` 11.1.5 is registered with `hook: false` — its own parsing hook would load at `ready()` and run after the auth hook, so the auth hook parses the header itself; later login routes set the cookie with `sessionCookieOptions` + `maxAge`. `sessionOf(request)` gives handlers the accepted session. `createAuthEventWriter(db)` is ready for P0-06c+. Unknown URLs need a session too (401), recovery sessions get 403 `recovery-session`; details and assumptions in SECURITY.md §4. The route-enumeration test (`plugins/auth.test.ts`) collects routes with `onRoute` and adds protected probe routes so it never checks an empty list.
- **Ctx:** ADR 0005, SECURITY.md §3–4, DATA-MODEL.md `session`, `auth_event`. **Deps:** P0-04c

#### [x] P0-06b Origin check, JSON-only, rate limits
- **Files:** `apps/backend/src/plugins/{csrf-origin.ts,rate-limit.ts}`, tests
- **Do:** non-GET requires `Origin == APP_ORIGIN` and `application/json` (remove Fastify's default `text/plain` parser — today a `text/plain` body is parsed and only rejected by validation); rate limits per SECURITY.md §6.
- **Done:** tests: foreign Origin → 403, form content type → 415, limit exceeded → 429.
- **Notes (done 2026-11-30):** `APP_ORIGIN` is now required config (an http(s) origin, no path or trailing slash; `http://localhost:3000` in dev) and a `buildApp` option. `@fastify/rate-limit` 11.3.0 is registered with `global: false`; one root `onRequest` hook applies the groups of SECURITY.md §6 through `createRateLimit()` limiters, created on the first request because the decorator only exists after `ready()`. Hook order: rate limit → Origin → session. `POST /api/telegram/webhook` is the only Origin exemption. Tests build the app with `buildTestApp()` from `test/app.ts` (defaults incl. `testAppOrigin`); state-changing test requests send `origin: testAppOrigin`. Details and assumptions in SECURITY.md §6.
- **Ctx:** SECURITY.md §2 (T2), §6. **Deps:** P0-06a

#### P0-06c Setup flow (first passkey + recovery codes)
Split (2026-11-30) by the size rule into c1–c3. Decisions: `SETUP_TOKEN` travels as `setupToken` in the JSON body of both setup requests (constant-time compare); the first passkey's `nickname` is a required field of the verify body.

##### [x] P0-06c1 Auth config, challenges, recovery codes
- **Files:** `apps/backend/src/config.ts`, `apps/backend/src/modules/auth/{challenge.repository.ts,recovery-codes.ts}`, tests
- **Do:** config `WEBAUTHN_RP_ID` (host of `APP_ORIGIN` or a registrable suffix of it), `WEBAUTHN_RP_NAME`, optional `SETUP_TOKEN` (≥ 43 chars); challenge repository: create (5 min TTL), consume atomically by challenge + kind (deleted on first attempt, expired → `challenge-expired`); recovery codes: 10 × 16-char base32 (80 bits), display grouping, normalisation, SHA-256 hashing, batch insert/replace in one transaction.
- **Done:** tests: challenge reuse rejected, expired challenge rejected, codes stored hashed (no plaintext in DB), normalisation table, config rules for the new variables.
- **Notes (done 2026-11-30):** config now has `webauthnRpId` (required; host of `APP_ORIGIN` or a parent domain, `localhost` in dev), `webauthnRpName` (default `Dashboard`) and `setupToken` (`undefined` = setup disabled). `createChallengeRepository(db)`: `issue({ kind, sessionId, now })` → challenge bytes (purges expired rows first); `consume({ kind, challenge, now })` → `{ sessionId }` or `undefined` for unknown/consumed/expired — the caller maps `undefined` to 400 `challenge-expired`. `recovery-codes.ts`: `issueRecoveryCodes(createRecoveryCodeRepository(db))` returns the 10 display codes and stores only hashes; `normalizeRecoveryCode` + `hashRecoveryCode` are ready for P0-06f. The repository runs its own transaction; P0-06c3 extends it if the setup transaction must include it. Details in SECURITY.md §3.
- **Ctx:** SECURITY.md §3, DATA-MODEL.md `webauthn_challenge`, `recovery_code`, ADR 0005. **Deps:** P0-06b

##### [x] P0-06c2 WebAuthn service & test authenticator
- **Files:** `apps/backend/package.json`, `apps/backend/src/errors.ts` (400 `challenge-expired`), `apps/backend/src/modules/auth/webauthn.service.ts`, `apps/backend/test/webauthn-authenticator.ts`, tests
- **Do:** add `@simplewebauthn/server` (ADR 0005); registration options (`residentKey`/`userVerification: 'required'`, attestation `none`, ES256 + RS256) and verification against a consumed challenge, `expectedOrigin = APP_ORIGIN`, `expectedRPID = WEBAUTHN_RP_ID`; credential row mapping; software ES256 authenticator (minimal CBOR) for tests.
- **Done:** tests: authenticator output verifies; wrong origin / RP ID / challenge rejected; credential mapped to the `webauthn_credential` row.
- **Notes (done 2026-11-30):** `@simplewebauthn/server` 14.1.0. `AppError` has a new kind `bad-request` (400) with codes `challenge-expired` and `passkey-verification-failed`. `createWebAuthnService({ appOrigin, rpId, rpName, challenges })`: `registrationOptions({ userHandle, excludeCredentialIds, sessionId, now })` → options JSON for the browser; `verifyRegistration({ response, nickname, now })` → `{ sessionId, credential }`, where `credential` is a ready `webauthn_credential` insert (`NewCredentialRow`) and `sessionId` is the session the ceremony was started in (`null` for setup). `generateUserHandle()` gives the 32-byte handle for `app_settings`. The service takes `RegistrationResponseJSON`; P0-06c3 parses the body with a zod schema compatible with it and validates `nickname` (1–60 chars). Tests register with `createTestAuthenticator()` from `test/webauthn-authenticator.ts` (`register({ options, origin, … })`); P0-06d adds assertions to it. Details and assumptions in SECURITY.md §3.
- **Ctx:** ADR 0005, SECURITY.md §3, DATA-MODEL.md `webauthn_credential`, `app_settings.webauthn_user_handle`. **Deps:** P0-06c1

##### [x] P0-06c3 Setup routes
- **Files:** `packages/core-schemas/src/auth.ts` (+ index export), `apps/backend/src/modules/auth/setup.routes.ts`, `apps/backend/src/{app.ts,main.ts}`, tests
- **Do:** `POST /api/auth/setup/{options,verify}` guarded by zero credentials (else 404) + `SETUP_TOKEN` (else 401); verify in one transaction (lock `app_settings`, re-check zero credentials, store credential + recovery codes); 10 codes returned once; full session cookie; `auth_event` `setup_completed`.
- **Done:** integration tests: wrong token → 401, second setup → 404, codes stored hashed, challenge reuse rejected, session cookie set.
- **Notes (done 2026-11-30):** besides the listed files: `modules/auth/setup.repository.ts` (DB access of the flow), `recovery-codes.ts` split into `generateRecoveryCodes()` + `replaceRecoveryCodes(transaction, hashes)` (so the batch joins the setup transaction; `issueRecoveryCodes` stays for P0-06e), `db/client.ts` exports the `Transaction` type, `test/app.ts` defaults `setup` to disabled, and `plugins/rate-limit.test.ts` drops its setup probe route (the real route exists now). `buildApp` takes `setup: SetupOptions` — `{ setupToken: undefined }` disables setup and needs no dependencies; `main.ts` enables it only with `SETUP_TOKEN` set and the `api` role. core-schemas: `setupOptionsRequestSchema`, `setupVerifyRequestSchema`, `setupVerifyResponseSchema`, `registrationOptionsSchema`, `registrationResponseSchema` (its parsed type is accepted by the WebAuthn service as `RegistrationResponseJSON`; P0-06f reuses it), `passkeyNicknameSchema`. Error codes: 404 `setup-unavailable`, 401 `invalid-setup-token`. The session cookie is written like the auth hook does (`serializeCookie` + `sessionCookieOptions`); P0-06d can extract a shared helper. Details and assumptions in SECURITY.md §3.
- **Ctx:** features/auth.md, SECURITY.md §3 (1). **Deps:** P0-06c2

#### P0-06d Login & logout
Split (2026-11-30) by the size rule into d1–d2.

##### [x] P0-06d1 WebAuthn authentication service
- **Files:** `apps/backend/src/modules/auth/{webauthn.service.ts,credential.repository.ts}`, `apps/backend/test/webauthn-authenticator.ts`, wiring of the new `credentials` dependency (`apps/backend/src/main.ts`, setup route test), tests
- **Do:** authentication options (discoverable credentials: no `allowCredentials`, `userVerification: 'required'`) on an `authentication` challenge; verification: consume the challenge first, look up the credential by ID, verify against `APP_ORIGIN` / `WEBAUTHN_RP_ID`, sign-counter check (0 allowed for synced passkeys), record `sign_count`, `backed_up`, `last_used_at`; credential repository; assertions in the test authenticator.
- **Done:** tests: assertion verifies and updates the counter; unknown credential, wrong origin / RP ID / signature, missing user verification, counter regression and reused / expired / registration challenge rejected.
- **Notes (done 2026-11-30):** `createWebAuthnService` takes a new dependency `credentials: CredentialRepository` (`createCredentialRepository(db)`: `findByCredentialId`, `recordUse` guarded by the counter rule). `authenticationOptions({ sessionId, now })` → options JSON for `navigator.credentials.get()`; `verifyAuthentication({ response, now })` → `{ sessionId, credential: { id, nickname } }` (`sessionId` = the session the ceremony was started in, `null` for login; P0-06e uses it for step-up). Errors: 400 `challenge-expired`, `unknown-passkey`, `passkey-verification-failed`. The service takes `AuthenticationResponseJSON`; P0-06d2 parses the body with a compatible zod schema. Tests sign in with `authenticator.authenticate({ options, origin, signCount, … })` from `test/webauthn-authenticator.ts`. Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §3 (2), ADR 0005, DATA-MODEL.md `webauthn_credential`. **Deps:** P0-06c3

##### [x] P0-06d2 Login & logout routes
- **Files:** `packages/core-schemas/src/auth.ts`, `apps/backend/src/modules/auth/{login.routes.ts,logout.routes.ts,session.service.ts,session.repository.ts}`, `apps/backend/src/{app.ts,main.ts}`, tests
- **Do:** `POST /api/auth/login/{options,verify}` (public, rate-limited) → new full session, the old session of the request deleted (rotation); `POST /api/auth/logout` deletes the session; "log out everywhere" deletes all sessions; `auth_event` entries.
- **Done:** integration tests: login creates session, unknown credential rejected, logout deletes session, "everywhere" deletes all.
- **Notes (done 2026-11-30):** routes: `POST /api/auth/login/options` (no body) → `authenticationOptionsSchema`; `POST /api/auth/login/verify` `{ response }` → 204 + session cookie; `POST /api/auth/logout` and `POST /api/auth/logout/everywhere` → 204 + cleared cookie. core-schemas: `authenticationOptionsSchema`, `authenticationResponseSchema`, `loginVerifyRequestSchema`. `SessionService` gained `revokeByToken`, `revoke(sessionId)` and `revokeAll()` (P0-06e reuses `revoke` for the sessions list). `buildApp` takes `login: LoginOptions | undefined` (`{ webauthn, authEvents, clock }`; `undefined` = no login/logout routes, the default of `buildTestApp`); `main.ts` builds one WebAuthn service for setup and login. Besides the listed files: `plugins/auth.ts` exports the cookie helpers (`readSessionToken`, `writeSessionCookie`, `clearSessionCookie`) and `setup.routes.ts` uses them; `test/{app,sessions}.ts` follow the new option and repository methods; the route-enumeration test (`plugins/auth.test.ts`) registers login/logout. Audit: `login_succeeded` (nickname), `login_failed` (error code), `session_revoked` (`logout` / `logout everywhere: N sessions`). Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §3 (2, 6), §4. **Deps:** P0-06d1

#### P0-06e Step-up, passkey management, sessions list
Split (2026-11-30) by the size rule into e1–e3. Decisions (owner, 2026-11-30): step-up guards adding and deleting a passkey and revoking another session; listing and renaming passkeys and listing sessions need only a full session; revoking the current session works like logout (no step-up).

##### [x] P0-06e1 Step-up
- **Files:** `packages/core-schemas/src/auth.ts` (+ index export), `apps/backend/src/modules/auth/{step-up.ts,step-up.routes.ts,session.service.ts,session.repository.ts}`, `apps/backend/src/app.ts`, `apps/backend/test/sessions.ts`, tests
- **Do:** `POST /api/auth/step-up/options` (authentication challenge bound to the request's session) and `POST /api/auth/step-up/verify` (the challenge must belong to this session, else 400 `challenge-expired`) → `elevated_until = now + 10 min`, answer `{ elevatedUntil }`; guard `assertSteppedUp` → 403 `step-up-required` when `elevated_until` is missing or past.
- **Done:** integration tests: step-up sets `elevated_until`; a login challenge or another session's challenge is rejected; a probe route behind the guard answers 403 without step-up, 200 within the 10 minutes, 403 after them.
- **Notes (done 2026-11-30):** the step-up routes are registered together with login/logout (`login` option of `buildApp`, no new dependency; `main.ts` unchanged). Sensitive routes of e2/e3 call `assertSteppedUp({ session: sessionOf(request), now: clock() })` from `modules/auth/step-up.ts`. `SessionService.elevate(sessionId)` (+ repository `elevate`) writes `elevated_until` and returns it; `stepUpLifetimeMs` lives in `session.service.ts`. core-schemas: `stepUpVerifyRequestSchema`, `stepUpResponseSchema` — the first timestamp in an API response: ISO 8601 UTC string (`z.iso.datetime()`, handler returns `date.toISOString()`); e2/e3 follow this for `createdAt` / `lastUsedAt` / `lastSeenAt`. Besides the listed files: `login.routes.ts` (doc comment) and the route-enumeration test (`plugins/auth.test.ts`), which now expects both step-up routes. Step-up is logged, not written to `auth_event` (no enum kind). Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §3 (3), features/auth.md. **Deps:** P0-06d

##### [x] P0-06e2 Passkey management
- **Files:** `packages/core-schemas/src/auth.ts`, `apps/backend/src/modules/auth/{credentials.routes.ts,credential.repository.ts}`, `apps/backend/src/{app.ts,main.ts}`, tests
- **Do:** `GET /api/auth/passkeys` (list); `POST /api/auth/passkeys/{options,verify}` (add; step-up; challenge bound to the session; registered passkeys in `excludeCredentials`); `PATCH /api/auth/passkeys/:id` (rename); `DELETE /api/auth/passkeys/:id` (step-up; the last one → 409 `last-passkey`, checked in a transaction that locks `app_settings`); `auth_event` `passkey_added` / `passkey_removed`.
- **Done:** integration tests: add/delete without step-up → 403; deleting the last passkey → 409; add, rename and delete work with step-up; unknown id → 404.
- **Notes (done 2026-11-30):** `buildApp` takes a new option `passkeys: PasskeyOptions | undefined` (`{ webauthn, credentials, authEvents, clock }`; `undefined` = no passkey routes, the default of `buildTestApp`); `main.ts` shares one `createCredentialRepository(db)` between it and the WebAuthn service, whose dependency is narrowed to `Pick<CredentialRepository, 'findByCredentialId' | 'recordUse'>`. `CredentialRepository` gained `list`, `userHandle`, `add` (`undefined` = credential ID already registered), `rename` and `remove` (→ `removed` / `not-found` / `last-passkey`). core-schemas: `passkeyIdSchema` (`idSchema('PasskeyId')`), `passkeySchema`, `passkeyListResponseSchema`, `passkeyAddVerifyRequestSchema`, `passkeyRenameRequestSchema`. Responses: list 200 `{ passkeys }`, add 201 + passkey, rename 200 + passkey, delete 204. Error codes: 404 `passkey-not-found`, 409 `last-passkey`, 409 `passkey-already-registered`. Besides the listed files: `webauthn.service.ts` (+ its unit test) for the narrowed dependency, `test/app.ts` and the route-enumeration test (`plugins/auth.test.ts`), which now expects all five passkey routes. Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §3 (3), features/auth.md, DATA-MODEL.md `webauthn_credential`. **Deps:** P0-06e1

##### [x] P0-06e3 Sessions list
- **Files:** `packages/core-schemas/src/auth.ts`, `apps/backend/src/modules/auth/{sessions.routes.ts,session.service.ts,session.repository.ts}`, `apps/backend/src/app.ts`, `apps/backend/test/sessions.ts`, tests
- **Do:** `GET /api/auth/sessions` (active sessions, the current one marked); `DELETE /api/auth/sessions/:id` — another session needs step-up, the current one works like logout (204 + cleared cookie, no step-up); `auth_event` `session_revoked`.
- **Done:** integration tests: the list marks the current session; revoking another session without step-up → 403, with step-up → 204; revoking the current session clears the cookie; unknown id → 404.
- **Notes (done 2026-11-30):** the sessions routes are registered together with login/logout/step-up (`login` option of `buildApp`, no new dependency; `main.ts` and `test/app.ts` unchanged). `SessionService` gained `listActive()` (+ repository `listActive(now)`: not expired, `last_seen_at` desc), and `revoke` / repository `deleteById` now return `boolean` (`false` = no such session). core-schemas: `sessionIdSchema` (`idSchema('SessionId')`), `sessionSchema`, `sessionListResponseSchema`. Responses: list 200 `{ sessions }` (each with `current`), delete 204 (cookie cleared only for the current session). Error code: 404 `session-not-found`. Audit: `session_revoked` with detail `logout` (current) or `revoked session <id>` (other). Besides the listed files: the route-enumeration test (`plugins/auth.test.ts`) expects both routes. Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §3 (3, 6), features/auth.md. **Deps:** P0-06e1

#### P0-06f Recovery codes flow
Split (2026-11-30) by the size rule into f1–f3. Decisions (owner, 2026-11-30): a recovery session registers its passkey through its own routes `POST /api/auth/recovery/passkey/{options,verify}` (the `/api/auth/passkeys/*` routes stay full-session + step-up only); using a recovery code replaces only the request's own session — other sessions stay and can be revoked from the sessions list.

##### [x] P0-06f1 Recovery sign-in
- **Files:** `packages/core-schemas/src/auth.ts` (+ index export), `apps/backend/src/modules/auth/{recovery.routes.ts,recovery-codes.ts,security-alert.ts}`, `apps/backend/src/plugins/auth.ts` (recovery cookie), `apps/backend/src/{app.ts,main.ts}`, `apps/backend/test/app.ts`, tests
- **Do:** `POST /api/auth/recovery` `{ code }` (public, rate-limited): normalise, consume atomically (`used_at` set once) → the request's old session deleted, new `recovery` session (15 min, cookie `Max-Age` 15 min); wrong/used code → 400 `invalid-recovery-code` + `auth_event` `login_failed`; success → `recovery_code_used`; security-alert hook (no-op until P1-03b; a failing alert is logged, never fails the request).
- **Done:** integration tests: code single-use (incl. concurrent use), normalised input accepted, wrong code rejected and audited, recovery session blocked from other routes (403 `recovery-session`), old session replaced, alert hook called.
- **Notes (done 2026-11-30):** `buildApp` takes a new option `recovery: RecoveryOptions | undefined` (`{ recoveryCodes, authEvents, securityAlerts, clock }`; `undefined` = no recovery routes, the default of `buildTestApp`); `main.ts` passes `createRecoveryCodeRepository(db)` and `discardSecurityAlert`. `RecoveryCodeRepository` gained `consume({ codeHash, now })` → `boolean`; `issueRecoveryCodes` takes only `Pick<RecoveryCodeRepository, 'replaceAll'>` (+ its unit test). `security-alert.ts`: `SecurityAlert` (`{ kind: 'recovery_code_used', ip, at }`; f3 adds `recovery_codes_regenerated`), `SecurityAlertSender`, `discardSecurityAlert`, `sendSecurityAlert({ send, alert, log })` — P1-03b plugs the Telegram sender into `main.ts`. `plugins/auth.ts` exports `writeRecoverySessionCookie` (`Max-Age` 900 s). core-schemas: `recoveryRequestSchema`. Response 204 + cookie; error code 400 `invalid-recovery-code`. Audit: `recovery_code_used`, `login_failed` (detail `invalid-recovery-code`). The route-enumeration test is unchanged: the route is public. Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §2 (E1), §3 (4). **Deps:** P0-06e

##### [x] P0-06f2 Recovery passkey registration
- **Files:** `packages/core-schemas/src/auth.ts`, `apps/backend/src/modules/auth/recovery.routes.ts`, `apps/backend/src/plugins/auth.ts` (recovery-session route allowlist), route-enumeration test, tests
- **Do:** `POST /api/auth/recovery/passkey/{options,verify}` — only a recovery session (full session → 403); registration challenge bound to the recovery session, registered passkeys in `excludeCredentials`; on verify the passkey is stored, the recovery session deleted and a new full session issued; `auth_event` `passkey_added`. The auth hook lets a recovery session reach only these two routes.
- **Done:** integration tests: full recovery → new passkey → full session; recovery session still 403 elsewhere; another session's / setup challenge rejected; expired recovery session → 401.
- **Notes (done 2026-11-30):** `RecoveryOptions` gained `webauthn` (`Pick<WebAuthnService, 'registrationOptions' | 'verifyRegistration'>`) and `credentials` (`Pick<CredentialRepository, 'list' | 'userHandle' | 'add'>`); `main.ts` passes the shared instances. `plugins/auth.ts` has `recoverySessionRoutes` + `isRecoverySessionRoute`: these routes need a recovery session (full → 403 `recovery-session-required`), every other protected route a full one (recovery → 403 `recovery-session`). core-schemas: `recoveryPasskeyVerifyRequestSchema` (`{ nickname, response }`). Responses: options 200 registration options, verify 204 + full session cookie. Verify deletes the recovery session before storing the passkey (already gone → 401); errors 400 `challenge-expired`, 409 `passkey-already-registered`. Audit: `passkey_added` (nickname). Besides the listed files: `main.ts` (wiring), `core-schemas/src/index.ts` (export). Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §2 (E1), §3 (4), §4. **Deps:** P0-06f1

##### [x] P0-06f3 Recovery code regeneration
- **Files:** `packages/core-schemas/src/auth.ts`, `apps/backend/src/modules/auth/recovery.routes.ts`, route-enumeration test, tests
- **Do:** `POST /api/auth/recovery-codes` (full session + step-up) → 10 new codes returned once, old batch replaced; `auth_event` `recovery_codes_regenerated`; security-alert hook.
- **Done:** integration tests: without step-up → 403; regeneration invalidates the old batch (old code → 400 on `/api/auth/recovery`), a new code works.
- **Notes (done 2026-11-30):** the route is registered by `recoveryRoutes` (`recovery` option of `buildApp`; `main.ts` unchanged — the shared `createRecoveryCodeRepository(db)` already has `replaceAll`). `RecoveryOptions.recoveryCodes` is now `Pick<RecoveryCodeRepository, 'consume' | 'replaceAll'>`. `SecurityAlert.kind` gained `recovery_codes_regenerated`. core-schemas: `recoveryCodesResponseSchema` (`{ recoveryCodes }`, shares the 10-code batch schema with `setupVerifyResponseSchema`). Response 200 `{ recoveryCodes }`; errors 403 `step-up-required`, 403 `recovery-session`. Audit: `recovery_codes_regenerated` (no detail). Besides the listed files: `security-alert.ts` (alert kind), `core-schemas/src/index.ts` (export). Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §3 (4), features/auth.md. **Deps:** P0-06f1

#### P0-06g CLI `auth:reset`
Split (2026-11-30) by the size rule into g1–g2: the setup routes only knew the env `SETUP_TOKEN`, and the CLI runs in its own process, so the printed token needs storage the API can read. Decisions (owner, 2026-11-30): the token is stored as a SHA-256 hash + expiry in `app_settings`; after a reset only the CLI token opens setup (the env `SETUP_TOKEN` is for the very first setup only); the reset also deletes every session and WebAuthn challenge (`webauthn_user_handle` stays); it is audited with a new `auth_event_kind` value `auth_reset`.

##### [x] P0-06g1 Reset function & CLI command
- **Files:** `apps/backend/src/db/schema/{settings.ts,enums.ts}`, `apps/backend/src/db/migrations/` (generated migration + meta), `apps/backend/src/modules/auth/reset.ts`, `apps/backend/src/cli.ts`, tests, DATA-MODEL.md
- **Do:** migration: `app_settings.setup_token_hash bytea NULL` + `setup_token_expires_at timestamptz NULL` (both NULL or both set), enum value `auth_reset`. `resetAuth({ db, now })` in one transaction (settings row locked): deletes passkeys, recovery codes, sessions and challenges, stores the hash of a new 32-byte base64url token with expiry `now + 15 min`, writes `auth_event` `auth_reset` (ip NULL, detail with the counts); returns the token and expiry. CLI `auth:reset` prints the token, its expiry and the next step.
- **Done:** integration tests: everything deleted, only the hash stored (never the token), expiry 15 min, audit entry written, a second reset replaces the token; failure leaves the data untouched.
- **Notes (done 2026-11-30):** migration `0002_auth_reset.sql` (`ALTER TYPE … ADD VALUE 'auth_reset'`, two nullable columns, CHECK `app_settings_setup_token_check`). `reset.ts` exports `resetAuth({ db, now })` → `{ setupToken, expiresAt, removed: { passkeys, recoveryCodes, sessions, challenges } }`, `hashSetupToken` (SHA-256; g2 compares with it) and `resetSetupTokenLifetimeMs`. The audit entry is written in the reset transaction (not via `AuthEventWriter`, which takes the pool), so a failed audit rolls the reset back. `cli.ts` commands now receive the whole `Config` (the reset message names `APP_ORIGIN`) and share a `withDatabase` helper. Besides the listed files: `settings.int.test.ts` (CHECK cases), SECURITY.md §3, CLAUDE.md commands row, ADR 0005 (reset command). Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §3 (5), DATA-MODEL.md `app_settings`, `auth_event`. **Deps:** P0-06f

##### [x] P0-06g2 Setup accepts the reset token
- **Files:** `apps/backend/src/modules/auth/{setup.routes.ts,setup.repository.ts}`, `apps/backend/src/{app.ts,main.ts}` (wiring), `apps/backend/test/app.ts`, tests, SECURITY.md
- **Do:** setup is open while no passkey exists and the given token matches either the stored reset token (not expired) or — only while no reset token is stored — the env `SETUP_TOKEN`; setup works without the env token. Completion clears the stored token in its transaction.
- **Done:** integration tests: reset token opens setup and is gone afterwards; expired reset token → 401; env token rejected once a reset token is stored; first setup with the env token unchanged.
- **Notes (done 2026-11-30):** `SetupOptions` is now `{ enabled: false }` (worker-only process and the `buildTestApp` default; routes answer 404) or `{ enabled: true, envSetupToken: string | undefined, repository, webauthn, authEvents, clock }`; `main.ts` enables setup for every `api` process. `SetupRepository.hasCredentials` became `access({ given, envToken, now })` → `open` / `closed` (404) / `invalid-token` (401); `complete` takes the same check as `token`, repeats it under the `app_settings` lock and clears `setup_token_hash` / `setup_token_expires_at` in its transaction (outcome `completed` / `closed` / `invalid-token`). Comparison uses `hashSetupToken` from `reset.ts`. Besides the listed files: `config.ts` (doc comment of `setupToken`). Details and assumptions in SECURITY.md §3.
- **Ctx:** SECURITY.md §3 (1, 5). **Deps:** P0-06g1

#### [x] P0-06h `Cache-Control: no-store` on API answers
Added 2026-12-13: SECURITY.md §5 and ARCHITECTURE.md §7 promised the header, but neither the backend nor Caddy set it (found in P8-04b1).
- **Files:** `apps/backend/src/plugins/cache-control.ts` + test, `apps/backend/src/app.ts`, SECURITY.md, ARCHITECTURE.md
- **Do:** one root `onRequest` hook, registered before the other guards, sets `no-store`; a route can replace it.
- **Done:** tests: `no-store` on 200, 401, 403, 404, 429 and 500; a route's own value wins.
- **Notes (done 2026-12-13):** `registerCacheControl` also covers `/ical/*`, so the iCal route has to set its `private, max-age=900` itself (features/ical-feed.md). ARCHITECTURE.md said `private, no-store`; both docs now say `no-store`, which already forbids every cache.
- **Ctx:** SECURITY.md §5. **Deps:** P0-06b

### P0-07 Web shell
#### [x] P0-07x Visual identity
- **Files:** `docs/DESIGN.md`, `apps/web/public/icons/{icon.svg,logo.svg}`, `docs/PLAN.md`, `CLAUDE.md` (docs link)
- **Do:** owner-chosen name, palette, typography, shape scale, spoiler presentation and logo; colour tokens for light and dark checked against WCAG AA; subject colour presets; SVG sources for the app icon and the in-app logo.
- **Done:** DESIGN.md contrast table verified; icon mark inside the maskable safe zone.
- **Ctx:** —. **Deps:** —

#### P0-07a App shell, i18n, data layer
Split on 2026-11-30 (size rule) into a1–a3. "Deps: P0-07a" elsewhere means all three are merged.

#### [x] P0-07a1 Tailwind, design tokens, base layout
- **Files:** `apps/web/{package.json,postcss.config.js}`, `apps/web/src/app/{globals.css,layout.tsx,page.tsx}`, `apps/web/src/lib/app-name.ts`, ARCHITECTURE.md §11
- **Do:** Tailwind v4 (CSS-first config in `globals.css`) with the DESIGN.md tokens as CSS custom properties (light + dark via `prefers-color-scheme`), mapped into the Tailwind theme together with the type, spacing and radius scales; system font stack; base styles (focus ring, reduced motion, `label` utility); home page shows the wordmark only (no dummy content).
- **Done:** `pnpm build` green; the page renders with the tokens in light and dark mode.
- **Notes (done 2026-11-30):** Tailwind 4.3.5. Raw tokens are `--bg`, `--surface`, … on `:root` (dark values under `prefers-color-scheme: dark`), mapped by `@theme inline` to the utilities `bg-bg`, `text-text`, `text-muted`, `bg-fill`, `text-on-fill`, `bg-soft`, `border-border`, …; Tailwind's default colours, fonts, sizes, weights, radii and tracking are cleared. Scales: `text-xs`…`text-2xl` = 11…28 px, `font-normal|semibold|title|bold` = 400/600/650/700, `rounded-sm|md|lg` = 6/12/16 px, `tracking-tight|label`, `label` utility; spacing keeps Tailwind's 4 px step and numbers use the built-in `tabular-nums`. `appName` (`My Space`) lives in `src/lib/app-name.ts`. `theme-color` meta tags stay in P0-08a.
- **Ctx:** DESIGN.md §2–4, §6. **Deps:** P0-07x

#### [x] P0-07a2 Locale & data layer
- **Files:** `apps/web/src/{i18n,lib,providers}/**`, `apps/web/src/app/layout.tsx`, `apps/web/next.config.ts` (dev `/api` rewrite, `transpilePackages`), `apps/web/{package.json,vitest.config.ts}`, ARCHITECTURE.md §10
- **Do:** locale negotiated from `Accept-Language` (`sk` | `en`, default `sk`) and set on `<html lang>`; API client instance (`cookieAuth`, same origin); `unwrap` helper turning an `ApiResult` error into a thrown error for TanStack Query; `QueryClientProvider` (stale 60 s, refetch on focus); dev rewrite `/api/*` → backend.
- **Done:** unit tests: locale negotiation (q-values, regions, unknown → `sk`), `unwrap` (data, each `ApiError` kind).
- **Assumption:** the saved locale (`app_settings.locale`) wins over `Accept-Language` once a settings endpoint exists; until then only `Accept-Language` decides.
- **Notes (done 2026-11-30):** `@tanstack/react-query` 5.108.4. `negotiateLocale(header | null)` in `src/i18n/negotiate-locale.ts` (malformed or `q=0` entries ignored, ties keep header order, `*` matches nothing); `getRequestLocale()` in `src/i18n/request-locale.ts` reads the header via `next/headers`, so the root layout is async and pages render dynamically. `apiClient` in `src/lib/api-client.ts`; `unwrap(promise)` + `ApiRequestError` in `src/lib/unwrap.ts`; `QueryProvider` in `src/providers/query-provider.tsx`. The dev rewrite targets the fixed `http://127.0.0.1:4000` (the `.env.example` defaults), only when `NODE_ENV=development`. The web app gained a `test` script and depends on `core-api-client`, `core-schemas` and `core-domain` (`assertNever`), all in `transpilePackages`. `agentRules: false` stops `next dev` from writing `apps/web/AGENTS.md`.
- **Ctx:** ADR 0008, ARCHITECTURE.md §7 (Client row), §10. **Deps:** P0-07a1, P0-05a, P0-05d

#### [x] P0-07a3 Navigation
- **Files:** `apps/web/src/features/shell/**`, `apps/web/src/app/layout.tsx`, `apps/web/{package.json,vitest.config.ts}`, ARCHITECTURE.md §11
- **Do:** nav item registry (Dashboard, Calendar, School, Inbox, Budget, F1, Tools, Settings) with an `enabled` flag — all disabled until their feature ships, and the nav is not rendered while empty; mobile-first nav (bottom bar on phones, side rail on desktop), active item in `accent`; component-test tooling (`@testing-library/react`, `jsdom`).
- **Done:** component test: nav renders only enabled items, in sk and en.
- **Assumptions:** page routes are `/`, `/calendar`, `/school`, `/inbox`, `/budget`, `/f1`, `/tools`, `/settings`; items show text labels only (no icons yet); on phones the bottom bar scrolls sideways when the enabled items don't fit — revisit the phone layout once more than five items are enabled.
- **Notes (done 2026-11-30):** `@testing-library/react` 16.3.3, `@testing-library/dom` 10.4.2, `jsdom` 31.0.1. Registry `navItems` + `isActivePath` in `src/features/shell/nav-items.ts`; a feature enables its item there when its page ships. `AppNav` (client, `usePathname`, active link gets `aria-current="page"` and `text-accent`) returns `null` without enabled items; `AppShell` wraps every page from the root layout. The nav is first in the DOM and `sticky`, moved below the content on phones with `order-last` (bottom safe-area padding), a 224 px side rail from `md`. Component tests are `*.test.tsx` with `// @vitest-environment jsdom`; the web Vitest config compiles JSX with the automatic runtime because tsconfig keeps `jsx: preserve`.
- **Ctx:** DESIGN.md §2–4. **Deps:** P0-07a2

#### [x] P0-07b CSP middleware & headers
- **Files:** `apps/web/src/proxy.ts` (Next.js 16 renamed `middleware.ts` to `proxy.ts`), `apps/web/src/lib/csp.ts`, tests
- **Do:** nonce-based CSP per SECURITY.md §5; service worker script served `no-cache`.
- **Done:** test calls the middleware and asserts the CSP header and nonce.
- **Notes (done 2026-11-30):** `proxy` in `src/proxy.ts` sets a fresh nonce (`createNonce`, 16 bytes from WebCrypto) per page request and puts `buildContentSecurityPolicy` (`src/lib/csp.ts`) on both the request (Next.js reads the nonce from it and stamps its scripts) and the response; development adds `'unsafe-eval'` (React rebuilds server error stacks with `eval`). `/sw.js` (`serviceWorkerPath`) gets `Cache-Control: no-cache, no-store, must-revalidate` — verified on `next start` that it survives static file serving. The matcher skips `/api/`, `_next/static/`, `_next/image`, `/icons/`, `/favicon*` and link prefetches; matcher tests use `unstable_doesMiddlewareMatch` from `next/experimental/testing/server`. Style `'unsafe-inline'` stays (SECURITY.md §5).
- **Ctx:** SECURITY.md §5. **Deps:** P0-07a

#### P0-07c Auth pages
Split on 2026-11-30 (size rule) into c1–c4: the original scope (three pages, the recovery-codes view, the WebAuthn wrapper, error texts in core-i18n) was ~18 files. "Deps: P0-07c" elsewhere means all four are merged; the owner checkpoint "after P0-07c" comes after c4.

#### [x] P0-07c1 Passkey ceremonies & auth flows (client)
- **Files:** `apps/web/package.json` (+ lockfile), `apps/web/src/features/auth/{passkey-ceremony.ts,auth-flows.ts,auth-error.ts}` + tests, `packages/core-i18n/src/{sk,en}.ts`, ARCHITECTURE.md §11
- **Do:** `@simplewebauthn/browser` wrapper: `createPasskey(options)` / `getPasskey(options)` → result with the response parsed by the core-schemas response schema, or a ceremony failure (`unsupported` | `cancelled` | `already-registered` | `failed`); auth flows over the API client (`login`, `setup`, `recover`, `registerRecoveryPasskey`), each options → ceremony → verify, returning a result instead of throwing; `authErrorMessage` maps every API error code of the auth routes and every ceremony failure to a sk/en text.
- **Done:** unit tests: ceremony failures classified (browser errors mocked), each flow's happy path and failure at every step (fake `fetch`), error-message table complete in sk and en.
- **Notes (done 2026-11-30):** `@simplewebauthn/browser` 14.0.0; the web app also depends on `zod` directly (`z.undefined()` for 204 answers). `passkey-ceremony.ts`: `createPasskey` / `getPasskey` → `CeremonyResult` (`{ ok, response }` or `{ ok: false, error: CeremonyFailure }`, `kind: 'ceremony'`, `reason`, browser error as `cause`); `NotAllowedError` (dismissed or timed out — WebAuthn does not say which) and an aborted ceremony are `cancelled`, a missing WebAuthn API or an authenticator without resident keys / user verification / a supported algorithm is `unsupported`; a browser result that fails the core-schemas response schema is `failed`. `auth-flows.ts`: `createAuthFlows({ api, ceremonies })` → `AuthFlows` (`login()`, `setup({ setupToken, nickname })` → `{ recoveryCodes }`, `recover(code)`, `registerRecoveryPasskey(nickname)`), each a `FlowResult` whose error is `AuthFailure = ApiError | CeremonyFailure`; pages use the `authFlows` instance (web API client + browser WebAuthn), tests build their own. `auth-error.ts`: `authErrorMessage(error, locale)`; the codes with their own text are `authApiErrorCodes` (dictionary `auth.errors.api`, keyed by the API code), any other code and `invalid-response` get `auth.errors.unexpected`, `network` its own text. A 401 has the generic `unauthorized` text; c4 decides by the code when to go back to step 1.
- **Ctx:** features/auth.md, SECURITY.md §3. **Deps:** P0-07b, P0-06f

#### [x] P0-07c2 Login page
- **Files:** `apps/web/src/app/login/page.tsx`, `apps/web/src/features/auth/login-form.tsx` + test, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** "Sign in with a passkey" button running the `login` flow → `/`; pending state; error text; link to `/recovery`.
- **Done:** component test: success navigates home, a cancelled ceremony and an API error show their texts, the button is disabled while pending.
- **Notes (done 2026-11-30):** `LoginForm({ locale, login? })` (client) defaults to `authFlows.login`; tests pass a fake flow. State `idle` / `pending` / `failed` (message from `authErrorMessage`); on success `router.replace('/')` and the button stays disabled (pending label) until the navigation; the error is a `role="alert"` paragraph and is cleared by the next attempt. `/login` is a server page (locale from `getRequestLocale`, title `auth.login.title · My Space`). Texts under `auth.login` (`title`, `submit`, `pending`, `recoveryLink`). Sending signed-out visitors to `/login` is P0-07e.- **Ctx:** features/auth.md. **Deps:** P0-07c1

#### [x] P0-07c3 Setup page & recovery codes
- **Files:** `apps/web/src/app/setup/page.tsx`, `apps/web/src/features/auth/{setup-form.tsx,recovery-codes.tsx}` + tests, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** setup token + passkey nickname form (validated with the core-schemas rules) running the `setup` flow; then the 10 recovery codes shown once with copy (clipboard) and download (`.txt`), and a "saved them" step leading to `/`. `RecoveryCodes` is reused by P0-07d (regeneration).
- **Done:** component tests: validation messages, invalid token / setup unavailable texts, codes shown after success, copy and download offered.
- **Notes (done 2026-11-30):** besides the listed files: `text-field-check.ts` — `checkTextField(schema, input)` runs a core-schemas string rule (`setupOptionsRequestSchema.shape.setupToken`, `passkeyNicknameSchema`) and returns the parsed value or a `FieldProblem` (`required` | `too-long` with the schema's `max`); c4 reuses it for the nickname. `SetupForm({ locale, setup? })` (client) validates both fields on submit (`noValidate`, per-field message with `aria-invalid` / `aria-describedby`), sends the trimmed nickname, shows API and ceremony failures through `authErrorMessage` (`role="alert"`) and swaps itself for `RecoveryCodes` on success; "Continue" there does `router.replace('/')`. `RecoveryCodes({ locale, codes, onDone })`: ordered list in `font-mono`; "Copy" writes the codes one per line to `navigator.clipboard` and reports success or failure in a `role="status"` line (a missing clipboard outside a secure context counts as failure); "Download (.txt)" is a `data:text/plain` link with `download="my-space-recovery-codes.txt"` (heading line `My Space – …`, then the codes); "Continue" stays disabled until the "saved them" checkbox is ticked. Texts under `auth.setup` and `auth.recoveryCodes` (the field and validation texts moved to `auth.fields` / `auth.validation` in c4). `/setup` is a server page like `/login`; the token is typed in (the `auth:reset` message names `/setup`, no token in the URL).
- **Ctx:** features/auth.md. **Deps:** P0-07c1

#### [x] P0-07c4 Recovery page
- **Files:** `apps/web/src/app/recovery/page.tsx`, `apps/web/src/features/auth/recovery-form.tsx` + test, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** step 1 recovery code (`recover` flow); step 2 nickname + new passkey (`registerRecoveryPasskey` flow) → `/`; an expired recovery session (401) returns to step 1 with its text.
- **Done:** component tests: empty code rejected, invalid code text, passkey step after a valid code, expired recovery session back to step 1.
- **Notes (done 2026-11-30):** `RecoveryForm({ locale, recover?, registerRecoveryPasskey? })` (client) holds the step (`code` with an optional notice | `passkey`); each step is its own form with `noValidate`, a pending label and a `role="alert"` failure line. The code is checked with `recoveryRequestSchema.shape.code.trim().min(1)` (the API schema only caps the length, an empty code would just be "invalid") and sent trimmed, otherwise as typed — the server normalises spaces, dashes and case. Step 2 checks the name with `passkeyNicknameSchema` and sends it trimmed; success → `router.replace('/')`. The way back to step 1 is decided by the error code `unauthorized` (expired or revoked recovery session, 401): step 1 is shown empty with the `auth.errors.api.unauthorized` text; every other failure (cancelled prompt, `challenge-expired`, `passkey-already-registered`, …) stays on step 2. Besides the listed files, to share code with the setup form: `TextField` and `fieldErrorText` moved from `setup-form.tsx` to `text-field.tsx`, `problemOf` to `text-field-check.ts`, and the nickname label/hint and validation texts from `auth.setup` to `auth.fields` / `auth.validation` (adds `codeRequired`). Texts under `auth.recovery`.
- **Ctx:** features/auth.md. **Deps:** P0-07c1

#### P0-07d Settings → Security page
Split on 2026-12-01 (size rule) into d1–d5: the original scope (passkeys list/add/rename/remove, recovery codes count/regenerate, sessions revoke, recent `auth_event`s, step-up prompt UX) was web-only, but the backend had no route for the remaining recovery-code count or for recent `auth_event`s. d4c and d6 were added on 2026-12-02. "Deps: P0-07d" elsewhere means all of d1–d6 are merged.

#### [x] P0-07d1 Security status endpoints (backend)
- **Files:** `packages/core-schemas/src/auth.ts` (+ test), `apps/backend/src/modules/auth/{recovery.routes.ts,auth-event.ts}` + int tests, a new `apps/backend/src/modules/auth/auth-events.routes.ts` + int test (registered next to the other auth routes), `docs/features/auth.md`
- **Do:** `GET /api/auth/recovery-codes` → `{ remaining }` (unused codes of the current batch); `GET /api/auth/events` → the most recent `auth_event`s (newest first, fixed cap, no paging) with type, time and only display-safe details (no ids of other records, no secrets, no raw user agent beyond what the sessions list already shows). Both need a session, no step-up, not on the public allowlist.
- **Done:** int tests: count drops after a code is used and resets after regeneration; events listed newest first and capped; both answer 401 without a session; route-enumeration test green.
- **Notes (done 2026-12-01):** schemas `recoveryCodeStatusResponseSchema` (`{ remaining }`, integer 0–10) and `authEventSchema` / `authEventListResponseSchema` (`id` branded `AuthEventId`, `kind` from `authEventKinds`, `createdAt`, `ip`, `userAgent`, `passkeyNickname`). `RecoveryCodeRepository.countUnused()` counts rows with `used_at IS NULL` (only the current batch is stored). `createAuthEventReader(db)` → `({ limit }) => rows` ordered `created_at DESC, id DESC`; the route returns `authEventListLimit` = 50 entries. `detail` is exposed only as `passkeyNickname` for the four kinds whose detail is a nickname; error codes, revoked session ids and reset counts stay server-side. Besides the listed files: `app.ts` gained the `securityLog` option (registered when the `api` role is on, wired in `main.ts`, `undefined` in `test/app.ts`), and the route-enumeration test in `plugins/auth.test.ts` lists both new routes.
- **Ctx:** features/auth.md, DATA-MODEL.md (`recovery_code`, `auth_event`), SECURITY.md §4. **Deps:** P0-07c

#### [x] P0-07d2 Step-up prompt
- **Files:** `apps/web/src/features/auth/{auth-flows.ts,step-up-prompt.tsx}` + tests, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** `stepUp` flow (options → ceremony → verify); a prompt that wraps a protected action: on a 403 `step-up-required` it asks to confirm with a passkey, runs `stepUp` and retries the action once; cancelling leaves the action undone.
- **Done:** component test: the step-up prompt appears on a `step-up-required` error, a successful step-up retries the action, a cancelled ceremony does not; other errors pass through without the prompt.
- **Notes (done 2026-12-01):** `AuthFlows.stepUp()` → `FlowResult<StepUpResponse>` (`/api/auth/step-up/options` → `getPasskey` → `/api/auth/step-up/verify`). `useStepUp({ locale, stepUp? })` (client hook in `step-up-prompt.tsx`, defaults to `authFlows.stepUp`) → `{ run, prompt }`: a section calls `run(action)` with an action returning a `FlowResult` (an `ApiResult` fits) and renders `prompt` (`null` while closed) near the action. `run` resolves to `ProtectedResult` — `done` with the data, `failed` with the `AuthFailure`, or `cancelled` (the owner declined; show nothing). The action runs first; only 403 `step-up-required` opens the prompt (`role="alertdialog"`, inline, not modal; focus on "confirm", Escape = cancel). The passkey prompt opens only from the "confirm" click, never on its own. A failed passkey prompt (any ceremony failure) keeps the prompt open with its text so the owner can try again or cancel; an API refusal of the step-up (`unauthorized`, `challenge-expired`, …) closes it and ends the action as `failed`; after a successful step-up the action is retried exactly once and its result returned as is (a second `step-up-required` is `failed`). Texts under `auth.stepUp`. `step-up-required` has no own text in `authErrorMessage` (it only reaches the sections after a retry inside the 10-minute window, i.e. practically never) — the sections add the error codes of their routes there.
- **Ctx:** features/auth.md, SECURITY.md §3. **Deps:** P0-07c

#### [x] P0-07d3 Security page & passkeys section
- **Files:** `apps/web/src/app/settings/security/page.tsx`, `apps/web/src/features/auth/{auth-flows.ts,passkeys-section.tsx}` + tests, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** `/settings/security` server page; passkeys list (nickname, created, last used) with add (nickname + ceremony), rename and remove, each through the step-up prompt; removing the last passkey is not offered.
- **Done:** component tests: list rendered, add/rename/remove call the API and refresh the list, the last passkey has no remove action, API errors shown.
- **Assumptions:** nothing links to `/settings/security` yet (the Settings nav item stays disabled until a `/settings` page exists), so the owner opens it by URL; times are shown in the fixed `Europe/Bratislava` zone until the timezone setting exists.
- **Notes (done 2026-12-01):** `createPasskeyManagement({ api, ceremonies })` in `auth-flows.ts` → `PasskeyManagement` (`list()` → `ApiResult` for TanStack Query, `add(nickname)` = `/api/auth/passkeys/options` → `createPasskey` → `/api/auth/passkeys/verify`, `rename({ id, nickname })` = `PATCH`, `remove(id)` = `DELETE /api/auth/passkeys/:id`); the page uses the `passkeyManagement` instance. `PasskeysSection({ locale, management?, stepUp? })` (client) loads the list with `useQuery` (key `['auth', 'passkeys']`) and refreshes it by invalidating that key after a change is done or refused (a refusal such as `passkey-not-found` means the list is stale), not after a cancelled step-up. Each row (`<li>` named by its nickname) and the add form own a `useStepUp` guard and render its prompt next to the action; rename and add share a nickname form checked with `passkeyNicknameSchema` (trimmed); remove asks for an inline confirmation first. The only passkey has no "Remove" button but a hint why. "Created" is a date, "last used" date + time (or "not used yet"). Besides the listed files: `auth-error.ts` gained the codes `passkey-not-found` and `last-passkey` (texts under `auth.errors.api`), and `src/lib/display-time-zone.ts` holds `displayTimeZone`. Texts under `auth.security` (`title`, `passkeys.*`). Known limit to check on the iPhone (P0-10d): when adding needs a step-up first, Safari may refuse the passkey prompt that follows the step-up without a new tap (shown as "cancelled"); pressing "Create passkey" again works because the step-up window is open.
- **Ctx:** features/settings-and-system.md "Settings" (Security row), features/auth.md. **Deps:** P0-07d2

#### P0-07d4 Recovery codes & sessions sections
Split on 2026-12-02 (size rule) into d4a and d4b: both sections need their API calls in `auth-flows.ts`, and the parts they share with the passkeys section had to be extracted first (~12 files together). d4c was added the same day (found in d4b). "Deps: P0-07d" elsewhere includes all three.

#### [x] P0-07d4a Recovery codes section
- **Files:** `apps/web/src/features/auth/{guarded-change.tsx,recovery-codes-section.tsx,auth-flows.ts,auth-error.ts,passkeys-section.tsx}` + tests, `apps/web/src/app/settings/security/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** extract what the security sections share from `passkeys-section.tsx` (no behaviour change); remaining recovery-code count with regenerate (step-up, confirmation, new codes shown once via `RecoveryCodes`).
- **Done:** component tests: count shown, regenerate shows the new codes and refreshes the count, a cancelled step-up generates nothing, API errors shown; the passkeys section tests stay green unchanged.
- **Notes (done 2026-12-02):** `guarded-change.tsx` holds `useGuardedChange`, `ConfirmChange` (inline "are you sure" with the step-up prompt and the failure text), `FailureMessage`, the button classes and the `Submission` / `Refresh` types; `loadErrorMessage(error, locale)` in `auth-error.ts` gives the text of a failed query. `createRecoveryCodeManagement({ api })` → `RecoveryCodeManagement` (`status()`, `regenerate()`); the page uses the `recoveryCodeManagement` instance. `RecoveryCodesSection({ locale, management?, stepUp? })` reads the count with `useQuery` (key `['auth', 'recovery-codes']`). The new codes are kept only in component state, never in the query cache, and are shown as soon as the API answers, before the count is refreshed (the old codes are already gone by then); `RecoveryCodes` replaces the section until the owner confirms they are saved. With 0 codes left the section asks to generate new ones. Texts under `auth.security.recoveryCodes`.
- **Ctx:** features/settings-and-system.md "Settings" (Security row), features/auth.md. **Deps:** P0-07d1, P0-07d3

#### [x] P0-07d4b Active sessions section
- **Files:** `apps/web/src/features/auth/{sessions-section.tsx,auth-flows.ts,auth-error.ts}` + tests, `apps/web/src/app/settings/security/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** active sessions list with the current one marked and revoke for the others (step-up, confirmation), built on `guarded-change.tsx`; own text for the API code `session-not-found`.
- **Done:** component tests: sessions listed with the current one marked and without a revoke action, revoke refreshes the list, API errors shown.
- **Notes (done 2026-12-02):** `createSessionManagement({ api })` in `auth-flows.ts` → `SessionManagement` (`list()`, `revoke(id)` = `DELETE /api/auth/sessions/:id`); the page uses the `sessionManagement` instance. `SessionsSection({ locale, management?, stepUp? })` (query key `['auth', 'sessions']`) keeps the server's order (most recently seen first). A row shows the user agent as recorded ("unknown device" when it is empty), signed in and last active (date + time; the latter is accurate to an hour) and the IP; a recovery session is pointed out. The current session has no action here: ending it is a logout. When a revoke answers `session-not-found`, the refreshed list drops the row, so its text is seen only if the refresh does not. Texts under `auth.security.sessions`.
- **Ctx:** features/settings-and-system.md "Settings" (Security row), features/auth.md. **Deps:** P0-07d4a

#### [x] P0-07d4c Readable device names
Added on 2026-12-02: the sessions list shows the raw user agent, which is hard to read (found in P0-07d4b).
- **Files:** `apps/web/src/features/auth/device-name.ts` + test, `apps/web/src/features/auth/sessions-section.tsx` + test, `packages/core-i18n/src/{sk,en}.ts` (only if a new text is needed)
- **Do:** pure function from a stored user agent (at most 300 characters, possibly empty) to a short name such as "Chrome · Windows" or "Safari · iPhone"; no new dependency. An unrecognised user agent is shown as recorded, an empty one as "unknown device". The sessions list shows the name and keeps the full user agent available. Display only: nothing may be decided by it, the client chooses its user agent.
- **Done:** table-driven tests with real user agents (Chrome, Edge, Firefox and Safari on Windows, macOS, Linux, Android, iPhone; Edge and Chrome not mistaken for Safari), unrecognised and empty input; sessions section tests updated.
- **Notes (done 2026-12-02):** `deviceName(userAgent)` in `device-name.ts` returns "browser · system", or only the recognised part: the app on the iPhone Home Screen sends no browser token, so it is "iPhone". An unrecognised or empty user agent comes back unchanged; the caller shows its own "unknown device" for the empty one. Opera and Samsung Internet are recognised too, because they would otherwise pass for Chrome. An iPad in desktop mode (the iPadOS default) cannot be told from a Mac. A sessions row keeps the full user agent in a `<details>` (a tooltip does not work on touch), left out when the name already is the user agent. Short names repeat more often, so the revoke button is now described by the device and its times. New text `auth.security.sessions.userAgent`.
- **Ctx:** features/auth.md. **Deps:** P0-07d4b

#### [x] P0-07d5 Recent security events section
- **Files:** `apps/web/src/features/auth/{auth-events-section.tsx,auth-flows.ts,guarded-change.tsx}` + tests, `apps/web/src/app/settings/security/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** list of recent `auth_event`s with a sk/en text per event type and the time in Europe/Bratislava.
- **Done:** component test: every event type has a text in sk and en, events shown newest first, empty state.
- **Notes (done 2026-12-02):** `createAuthEventLog({ api })` in `auth-flows.ts` → `AuthEventLog` (`list()` = `GET /api/auth/events`); the page uses the `authEventLog` instance. `AuthEventsSection({ locale, log? })` (query key `authEventsQueryKey` = `['auth', 'events']`) keeps the server's order and shows all entries it sends (at most 50). A row shows the kind with the passkey nickname, the time, and the device (`deviceName`, without the full user agent the sessions list offers) with the IP; an event without an IP comes from the CLI and has no device line. Device and IP are those of the request, so ending another session shows the device it was ended from; the text of `session_revoked` is therefore the neutral "Session ended". `useGuardedChange` reloads the events after a change is done, so the log on the same page shows it at once. Texts under `auth.security.events`; a new `auth_event` kind without a text fails the typecheck. Not in the log: a passkey rename and a step-up (the backend records neither).
- **Ctx:** features/settings-and-system.md "Settings" (Security row). **Deps:** P0-07d1, P0-07d3, P0-07d4c (if the events show the device)

#### [x] P0-07d6 Sign out
Added on 2026-12-02: the backend has both logout routes (P0-06d2), but no subtask gave them a UI (found in P0-07d4b).
- **Files:** `apps/web/src/features/auth/{sign-out-section.tsx,auth-flows.ts}` + tests, `apps/web/src/app/settings/security/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** "Sign out" (`POST /api/auth/logout`) and "Sign out everywhere" (`POST /api/auth/logout/everywhere`, with a confirmation) on the security page; neither needs a step-up. On success the query cache is cleared, so no data of the ended session stays in memory, and the browser goes to `/login`.
- **Done:** flow tests for both calls; component tests: sign out clears the cache and leads to `/login`, "everywhere" only after the confirmation, API errors shown and the owner stays on the page.
- **Notes (done 2026-12-02):** `createSignOut({ api })` in `auth-flows.ts` → `SignOut` (`here()`, `everywhere()`); the page uses the `signOut` instance. `SignOutSection({ locale, actions? })` sits below the sessions list and reuses `ConfirmChange` without a step-up prompt. On success it calls `queryClient.clear()`, then `router.replace('/login')`; the buttons stay disabled until the navigation. A 401 (the session ended meanwhile) is shown like any other error: for "everywhere" it means the other sessions were **not** ended, so it must not look like a success. Like every change on the security page, these are plain client calls, not TanStack mutations, so a 401 from them does not reach a handler on the query or mutation cache (relevant for P0-07e). Texts under `auth.security.signOut`.
- **Ctx:** features/settings-and-system.md "Settings" (Security row), features/auth.md, SECURITY.md §3 (6). **Deps:** P0-07d4b

#### [x] P0-07e Auth guard
Added on 2026-11-30: no subtask sent signed-out visitors to `/login` (found in P0-07c2).
- **Files:** `apps/web/src/proxy.ts` + test, `apps/web/src/providers/query-provider.tsx`, `apps/web/src/features/auth/**` (guard helper + test), `docs/SECURITY.md` §5
- **Do:** the proxy redirects page requests without the `__Host-session` cookie to `/login` (public pages `/login`, `/setup`, `/recovery` excluded; the cookie is only checked for presence — the backend stays the authority); an API `unauthorized` error from any query or mutation sends the client to `/login`, except on the public pages themselves.
- **Done:** proxy test: a protected page without the cookie → redirect to `/login`, with the cookie → passes, public pages pass without it; unit test: a 401 from a query triggers the redirect, other errors do not.
- **Assumption:** a visitor with a stale or revoked cookie reaches the page and is sent to `/login` by the first 401; `/login` does not redirect signed-in visitors away (that would need a session-check endpoint).
- **Notes (done 2026-12-02):** the cookie name, `loginPath` and `isPublicPage` live in `features/auth/page-access.ts` (no imports, shared by the proxy and the client); a new public page is added there. `createGuardedQueryClient` (`features/auth/auth-guard.ts`) builds the client of `query-provider.tsx`: it leaves with `window.location.replace('/login')` and never retries `unauthorized` (the cache reports an error only after the last retry, ~7 s); other errors keep the 3 default retries. `/manifest.webmanifest` is excluded from the proxy matcher, because browsers fetch it without cookies; the offline page of P0-08b must be public too if the service worker caches it while signed out. The plain client calls of the security page do not reach the guard themselves: a refused guarded change refetches its section, and that query's 401 redirects; a 401 from signing out or from the step-up prompt stays a visible message (see P0-07d6). After signing in the owner lands on `/`, not on the page first requested.
- **Ctx:** SECURITY.md §4, §5. **Deps:** P0-07c

### P0-08 PWA basics
#### [x] P0-08a Manifest & icons
- **Files:** `apps/web/src/app/manifest.ts`, `apps/web/public/icons/**`, layout meta tags
- **Do:** `display: standalone`, `id`, `start_url`, name and theme colours per DESIGN.md, 192/512 + maskable + apple-touch-icon generated from `icons/icon.svg`, SVG favicon.
- **Done:** unit test of the manifest object.
- **Notes (done 2026-11-30):** icon paths and sizes live in `src/lib/app-icons.ts`, shared by the manifest, the layout and `scripts/generate-icons.ts` (`pnpm --filter @projectu/web icons`, `sharp` dev dependency, deterministic output; `scripts/` added to the web tsconfig so it is typechecked and linted). PNGs `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (180) are committed, opaque RGB without alpha. Colours in `src/lib/browser-colors.ts`; the layout exports `viewport.themeColor` (light/dark) and the metadata adds the SVG favicon, the apple-touch-icon and `apple-mobile-web-app-title`. Next.js links `/manifest.webmanifest` itself; the proxy already skips `/icons/` and the CSP allows `manifest-src 'self'`.
- **Assumptions:** the maskable icon is `icon-512.png` listed a second time with `purpose: maskable` — `icon.svg` is full-bleed and the mark sits inside the safe zone, so a separate file would be identical. The iOS status bar keeps the `default` style (`black-translucent` would need safe-area padding in the shell); P0-10d checks it on the iPhone. The manifest has no `description`: it is static, and UI text must come from `core-i18n` per locale.
- **Ctx:** DATA-SOURCES.md §7, DESIGN.md §2 (Browser & manifest colours), §6. **Deps:** P0-07a

#### [x] P0-08b1 Service worker & offline page
- **Files:** `apps/web/service-worker/**`, `apps/web/src/app/{sw.js,offline}/**`, `apps/web/src/features/pwa/**`, layout (registration), `apps/web/src/proxy.ts`, `apps/web/src/features/auth/page-access.ts`, `packages/core-i18n`
- **Do:** SW scope `/`, caches app shell + offline fallback page only, versioned per build.
- **Done:** tests of the generated script: only the shell is cached, a page request without a connection gets the offline page, API requests are not handled, caches of older builds are deleted.
- **Notes (done 2026-12-02):** the worker is `service-worker/sw.ts`, with its own tsconfig because the `WebWorker` and `DOM` libs clash; `typecheck` runs both. The static route `/sw.js` renders it once per `next build`: `buildServiceWorkerScript` strips the types with Node's `stripTypeScriptTypes` (prints an `ExperimentalWarning` during the build) and prepends `buildVersion` (random UUID) and `offlinePath`. The worker must therefore stay one file without imports; new constants are added in `buildServiceWorkerScript`. On install it caches `/offline` and the `/_next/static/` and `/icons/` files that page links to. The network always wins and the cache only answers when `fetch` fails, so an HTTP error (e.g. a 502 from Caddy) is shown as it is. `/offline` is a public page. Paths live in `features/pwa/paths.ts`. The worker registers only in production builds. Checked in Chrome against `next start`: with the server stopped, a page shows the offline page with styles, and "Try again" loads the original address once the server is back.
- **Assumption:** the offline page keeps the language it was cached in until the next build.
- **Ctx:** ARCHITECTURE.md §7 (Service worker row). **Deps:** P0-08a, P0-07b

### P0-09 Jobs & integration foundation
#### [x] P0-09a pg-boss & job registry
- **Files:** `apps/backend/src/jobs/{boss.ts,registry.ts}`, tests
- **Do:** pg-boss started in the worker role; typed job names + cron (UTC) registry; stopped on shutdown.
- **Done:** integration test: a registered job is executed.
- **Notes (done 2026-11-30):** `pg-boss` 12.40.0 (own pool of 3, schema `pgboss` created/migrated by pg-boss, LISTEN/NOTIFY off). `JobName` is the union of `jobNames` (ARCHITECTURE.md §4 table); a `JobDefinition` = `{ name, cronUtc?, queue?, handler }`, handler gets `{ jobId, data: unknown, signal }` and throws to fail. Queue defaults: 3 retries, exponential backoff from 30 s (`retryDelayMax` is rejected by pg-boss without backoff, so it is not exposed). `createJobRunner({ connectionString, definitions, log, stopTimeoutMs })` → `start/send/stop`; `start` creates/updates each queue, schedules crons with `tz: 'UTC'`, removes schedules no longer in the registry and logs every run (`job completed` / `job failed` with attempt and duration). `main.ts` starts it only for the `worker` role with `definitions: []` (modules add theirs from P0-09b); one `onClose` hook stops the runner (7 s grace) before the DB pool closes.
- **Ctx:** ADR 0004, ARCHITECTURE.md §4 (job table). **Deps:** P0-04b

#### [x] P0-09b System tables, cleanup, heartbeat
- **Files:** `apps/backend/src/db/schema/system.ts`, migration, `apps/backend/src/modules/system/{cleanup.job.ts,heartbeat.job.ts}`, `docs/DATA-SOURCES.md` §9, tests
- **Do:** tables `api_cache`, `data_source_status`, `backup_run`; `system.cleanup` (expired sessions/challenges for now); `system.heartbeat` pings `HEALTHCHECKS_HEARTBEAT_URL` when set. Verify the Healthchecks ping API and update DATA-SOURCES.md §9.
- **Done:** integration: cleanup deletes only expired rows; heartbeat calls a local fake server and is skipped when the env var is empty.
- **Notes (done 2026-12-03):** migration `0003_system_tables` (enum `data_source` + the three tables). `createCleanupJob({ db, clock, log })` deletes rows with `expires_at <= now` and logs the counts. `createHeartbeatJobs({ pingUrl })` returns no job without a URL, so nothing is scheduled; with one it accepts only 200 with body `OK` (DATA-SOURCES.md §9). Besides the listed files: `config.ts` (`HEALTHCHECKS_HEARTBEAT_URL`, https only) and `main.ts` (both jobs registered). The ping sends `User-Agent: projectu-dashboard` without a version: the app has none yet, P0-09c settles the shared header. `auth_event` rows (kept 1 year, DATA-MODEL.md) are not deleted by any job yet (P0-09d).
- **Ctx:** DATA-MODEL.md "Briefs, cache, system", DATA-SOURCES.md §9. **Deps:** P0-09a

#### [x] P0-09c HTTP integration base
- **Files:** `apps/backend/src/integrations/http/{fetch-json.ts,limiter.ts,source-status.ts}`, tests
- **Do:** token-bucket limiter; `fetchJson({ source, url, schema, limiter, timeoutMs })` → `Result`; failure counting + system-notification hook (no-op until P1-03b).
- **Done:** limiter tests (fake clock); `fetchJson` tests against a local HTTP server: timeout, non-2xx, schema mismatch, 429 `Retry-After`.
- **Notes (done 2026-12-03):** `createLimiter([{ burst, intervalMs }, …])` → `acquire(signal)` / `pauseFor(ms)`, in-process state. `createSourceStatus({ db, clock, log, notifyOutage })` → `recordSuccess` / `recordFailure`, which never reject; `notifyOutage` (`discardSourceOutage` until P1-03b) is called for the 3rd consecutive failure **and every further one**, so P1-03b limits it to once a day. `createFetchJson({ status, log, clock })` → `fetchJson({ source, url: URL, schema, limiter, headers?, timeoutMs?, signal? })` → `IntegrationResult`; only an aborted `signal` rejects. Nothing is wired in `main.ts` yet: the first integration client does that. The shared `userAgent` has no version (also used by `system.heartbeat`). `fetchJson` only does GET and returns only the parsed data: POST and `retry_after` in the body come with P1-03a, quota headers with P3-01b (their *Files* were extended).
- **Ctx:** DATA-SOURCES.md "Common rules", ARCHITECTURE.md §4. **Deps:** P0-09b

#### [x] P0-09d Audit log retention
Added on 2026-12-03: DATA-MODEL.md keeps `auth_event` for 1 year, but no subtask deleted older rows (found in P0-09b). Not urgent: the first rows reach that age at the end of November 2027.
- **Files:** `apps/backend/src/modules/system/cleanup.job.ts` + its test, `docs/ARCHITECTURE.md` §4 (job table)
- **Do:** `system.cleanup` also deletes `auth_event` rows older than 1 year and logs their count.
- **Done:** integration: a row older than 1 year is deleted, a younger one stays.
- **Notes (done 2026-12-03):** "1 year" is a calendar year in UTC, not 365 days; a row exactly one year old stays until the next run. The count is logged as `deletedAuthEvents`.
- **Ctx:** DATA-MODEL.md `auth_event`. **Deps:** P0-09b

### P0-10 Containers, compose, first deploy
#### [x] P0-10a Dockerfiles
- **Files:** `apps/backend/Dockerfile`, `apps/web/Dockerfile`, `.dockerignore`, `.github/dependabot.yml` (add the `docker` ecosystem)
- **Do:** multi-stage, non-root, pnpm pinned, Next.js standalone output; image label with the git SHA.
- **Done:** both images build locally; containers start and answer health / home page.
- **Notes (done 2026-12-04):** the build context is the repository root (`docker build -f apps/<app>/Dockerfile --build-arg GIT_SHA=<sha> .`); `.dockerignore` is an allowlist. Base `node:26.13.1-trixie-slim` pinned by digest, newer than `.nvmrc` (26.1.0) so that production gets current patches (unit and integration tests also pass on it); Dependabot updates both Dockerfiles in one group and skips Node majors. pnpm comes from `packageManager` (Node 26 has no Corepack). The backend image keeps the workspace layout instead of `pnpm deploy`: Node does not strip types under `node_modules`. Its install uses `--filter-prod`, otherwise the `core-config` dev dependency brings ESLint and Vitest along. The images set `BACKEND_HOST=0.0.0.0` and `HOSTNAME=0.0.0.0`, so P0-10b must not override `BACKEND_HOST` with the local-dev value from `.env`. The container healthcheck belongs to `compose.yaml` (P0-10b); the slim image has no `curl`, use `node -e` with `fetch`. The web image contains the native `sharp` of its build platform (P0-10c must build it per architecture). Measured idle memory: backend 75 MB, web 59 MB. Only `linux/amd64` was built.
- **Ctx:** DEPLOYMENT.md §4. **Deps:** P0-08b1, P0-09c

#### [x] P0-10b Compose, Caddyfile, deploy script
- **Files:** `compose.yaml`, `Caddyfile`, `ops/deploy.sh`
- **Do:** services, memory limits, log rotation, `no-new-privileges`; `deploy.sh`: pull → migrate → up → health wait (90 s), last 100 log lines on failure.
- **Done:** local stack runs with `APP_DOMAIN=localhost`; `shellcheck ops/deploy.sh` is clean.
- **Notes (done 2026-12-10):** images are `${IMAGE_PREFIX}-web|backend:${IMAGE_TAG}` (new `.env` variables; the GitHub owner stays out of the repository); `deploy.sh` writes the deployed tag into `.env` after a successful migration, so manual `docker compose` commands keep it. The health wait is `docker compose up --wait --wait-timeout 90` for all services, not only the backend. Fixed network `172.30.0.0/24` → `TRUST_PROXY_CIDRS` set in compose.yaml; the backend gets an explicit variable list. HTTP/3 off (only TCP published). Also touched: `.env.example`, `.editorconfig` (tabs for `Caddyfile`). Tested on Docker Desktop with a local registry: deploy in 14 s; HTTPS via Caddy's internal CA, security headers present, `Server` removed, HTTP→HTTPS 308, 413 above 1 MB, spoofed `X-Forwarded-For` ignored; failure paths (invalid tag, missing tag, wrong DB password, unhealthy backend) exit non-zero and leave `IMAGE_TAG` unchanged where nothing was deployed. Idle memory: caddy 16 MB, web 60 MB, backend 80 MB, postgres 76 MB. `shellcheck` 0.12.0 (run via `koalaman/shellcheck` container; not in CI). DEPLOYMENT.md §8 corrected: Docker does not restart merely unhealthy containers.
- **Ctx:** DEPLOYMENT.md §1, §4–6. **Deps:** P0-10a

#### [x] P0-10c Release workflow
- **Files:** `.github/workflows/release.yml`
- **Do:** on `main` after CI: build `linux/amd64` images (D14), tag `sha-<short>` + `main`, push to GHCR (public).
- **Done:** images visible in GHCR after merge.
- **Notes (2026-12-10):** `workflow_run` after CI (successful `push` run on `main` of this repository only), checks out the commit CI tested; plain `docker build` / `docker push` with `GITHUB_TOKEN`, no new actions; both images are built before anything is pushed. GHCR creates the packages as private and only the UI can change visibility → the owner makes both public once after the first run (DEPLOYMENT.md §3 step 5; P0-10d at the latest). Checked locally with actionlint 1.7.12 (includes shellcheck) and a dry run of the build script with a stubbed `docker`.
- **Notes (done 2026-12-10):** the first run on `main` pushed the web image but GHCR denied the backend push: `projectu-backend` already existed in the namespace without being linked to the repository. After the owner gave `my-space` the Write role under the package's *Manage Actions access*, the re-run pushed both images (`sha-94dda0f` + `main`). Both packages are public; their manifests load without login.
- **Ctx:** DEPLOYMENT.md §6. **Deps:** P0-10b, P0-02

#### [x] P0-10d First production deploy (owner)
- **Files:** `docs/PLAN.md` (Deployment records), `docs/DEPLOYMENT.md` (corrections)
- **Do:** owner follows DEPLOYMENT.md §3 and the §6 first-deploy one-offs; checks from mobile data that 80/443 answer from the internet; records results.
- **Done:** HTTPS certificate issued; headers checked with `curl -I`; `/setup` completed on iPhone; `SETUP_TOKEN` removed; PWA installs on iPhone and shows the offline page in airplane mode; results recorded.
- **Notes (done 2026-12-10):** results under "Deployment records". Corrections: `POSTGRES_PASSWORD` is generated with `openssl rand -hex 32` (base64 characters break `DATABASE_URL`; also `.env.example`); DEPLOYMENT.md §3 says how the stack files reach the server; the `telegram:set-webhook` / `vapid:generate` one-offs wait for P1-04b / P1-01a. Also touched: `Caddyfile` drops the `Via: 1.1 Caddy` response header that `reverse_proxy` adds (owner request; checked in a throwaway `caddy:2` container, `caddy fmt` and `caddy validate` clean).
- **Ctx:** DEPLOYMENT.md, SECURITY.md §9. **Deps:** P0-10c

### P0-11 Backups
#### [x] P0-11a Backup script, systemd units, `backup:record`
- **Files:** `ops/backup.sh`, `ops/systemd/projectu-backup.{service,timer}`, `apps/backend/src/modules/system/backup-record.ts`, `apps/backend/src/cli.ts`, tests
- **Do:** `pg_dump -Fc | age -r` → `rclone copy` → 7-day local retention → `backup:record` → Healthchecks ping (success or `/fail`); weekly encrypted `.env` + `caddy_data` archive.
- **Done:** `shellcheck` clean; integration test of `backup:record`.
- **Notes (done 2026-12-10):** `backup:record --started-at <ISO> --outcome success --size-bytes <n> [--message]` / `--outcome failure --message <text>` stores one finished run (`finished_at` = now; no "running" rows); options parsed with `node:util` `parseArgs` + zod, message trimmed and cut to 1000 characters. CLI commands now receive their arguments. Archive names carry the time (`db-YYYYMMDD-HHMM.dump.age`, `secrets-…tar.age`) so a manual run does not overwrite the nightly one. The weekly archive is due when no local one is younger than 6.5 days (self-healing after a failed week). `rclone.conf` lives in `/opt/projectu` next to `.env`. Script behaviour and install steps: DEPLOYMENT.md §7. Also touched: `docs/DEPLOYMENT.md` §7, `.env.example`, `CLAUDE.md` (CLI commands). Checked with `shellcheck` 0.12.0 (also `deploy.sh`), `systemd-analyze verify` + `calendar` in `ubuntu:24.04` (systemd 255: 02:30 CEST/CET across the October change), and end to end on Docker Desktop against the production `compose.yaml` with a backend image of this branch, from an `ubuntu:24.04` runner (apt `age` 1.1.1, `rclone` 1.60.1 with a `local` remote): dump decrypts and `pg_restore --list` reads it; the secrets archive holds `.env` + `caddy_data.tar`; local retention, the weekly rule, an unknown remote, an invalid `AGE_RECIPIENT`, a held lock and Healthchecks `OK (not found)` behave as described and land in `backup_run`.
- **Ctx:** DEPLOYMENT.md §7, SECURITY.md §8. **Deps:** P0-10b, P0-09b

#### [x] P0-11b B2, age, rclone on the server (owner)
- **Files:** `docs/DEPLOYMENT.md` (record facts)
- **Do:** bucket + 30-day lifecycle + key without delete permission; `age` key pair generated offline, public key on the server; `rclone.conf` (`chmod 600`); timer enabled; Healthchecks `backup` check.
- **Done:** first timer-triggered run succeeded and pinged Healthchecks; object visible in B2.
- **Notes (done 2026-12-10):** instead of waiting for 02:30, the timer got a temporary second `OnCalendar=` (drop-in, removed afterwards), so the real timer → service path ran the same evening. Lifecycle hide 30 d + delete 7 d (owner decision); server key from the B2 CLI without `deleteFiles`; `rclone` from rclone.org (the apt 1.60.1 cannot authorise with a bucket-scoped key); `age` key with `-pq=false` (`age-keygen` 1.4 defaults to post-quantum keys that `age` 1.1.1 cannot use). Facts: DEPLOYMENT.md §2, §3, §7, §10; DATA-SOURCES.md §8; "Deployment records".
- **Ctx:** DEPLOYMENT.md §7, DATA-SOURCES.md §8–9. **Deps:** P0-11a, P0-10d

#### P0-11c Restore drill
Split 2026-12-10 (owner decisions): a drill recorded as a plain `backup_run` row would show on the System page as the last backup and hide a failed nightly run, so runs get a `kind`; the drill runs on the server, and the owner types the `age` identity in at run time (kept in RAM only, never on the server's disk).

#### [x] P0-11c1 `backup_run.kind`
- **Files:** `apps/backend/src/db/schema/{enums,system}.ts`, migration, `apps/backend/src/modules/system/{backup-record,summary.service}.ts`, `apps/backend/src/cli.ts`, tests, `docs/DATA-MODEL.md`
- **Do:** enum `backup_run_kind` (`backup`, `restore_drill`), column `kind NOT NULL DEFAULT 'backup'`; `backup:record --kind` (default `backup`, so the installed `ops/backup.sh` keeps working); the System summary's last backup reads only `kind = 'backup'`.
- **Done:** unit test of the option; integration tests: a recorded drill keeps its kind, and the summary skips a newer drill.
- **Notes (done 2026-12-10):** migration `0004_backup_run_kind` (`CREATE TYPE` + `ADD COLUMN … DEFAULT 'backup' NOT NULL`: a constant default, no table rewrite; the existing rows become backups). The CLI confirmation names the kind. Also touched: `apps/backend/src/db/schema/index.ts` (the barrel must export the enum, or drizzle-kit leaves out `CREATE TYPE`).
- **Ctx:** DATA-MODEL.md (`backup_run`), DEPLOYMENT.md §7. **Deps:** P0-11b

#### [x] P0-11c2 Restore drill script (owner runs it)
- **Files:** `ops/restore-test.sh`, `docs/DEPLOYMENT.md` §7
- **Do:** download the latest `db-*.dump.age` with `rclone`, ask for the `age` identity without echo (temporary file in `/dev/shm`, removed on exit), decrypt, restore into a throwaway `postgres:18` container, run a row-count sanity query, record with `backup:record --kind restore_drill`.
- **Done:** `shellcheck` clean; drill executed once successfully on the server (log excerpt in the PR description).
- **Notes (done 2026-12-10):** the identity is asked first and checked against `AGE_RECIPIENT` (`age-keygen -y`) before the download, so a mistyped key is not recorded as a failed drill. The throwaway container has no network and its data directory on `tmpfs`; the dump is piped from `age -d` into `pg_restore` (single transaction), so no decrypted byte reaches the disk. Sanity: row counts of all tables are printed; the drill fails unless the migrations journal, `app_settings` and `webauthn_credential` have rows. No Healthchecks ping. Checked with `shellcheck` 0.12.0 and end to end on Docker Desktop against the production `compose.yaml` with a backend image of `main`, from an `ubuntu:24.04` runner (apt `age` 1.1.1, `rclone` 1.60.1 with a `local` remote, a pty from `script`): success recorded as `restore_drill`; a wrong identity, a non-identity and a missing terminal stop without a record; a corrupt newest dump, a dump without a passkey, an empty bucket and a `TERM` while the database starts are recorded as failed drills; every exit leaves no container and nothing in `/dev/shm` or `/var/tmp`. The owner's run on the server succeeded ("Deployment records").
- **Ctx:** DEPLOYMENT.md §7 (Restore). **Deps:** P0-11c1 (deployed)

### P0-12 System page (skeleton)
#### [x] P0-12a System summary endpoint
- **Files:** `apps/backend/src/modules/system/{summary.routes.ts,summary.service.ts}`, `packages/core-schemas/src/system.ts`, tests
- **Do:** `data_source_status`, failed pg-boss jobs (7 days), last `backup_run`, app version (image label), DB size.
- **Done:** integration test of the endpoint (session required).
- **Notes (done 2026-12-10):** `GET /api/system/summary` → `{ dataSources, failedJobs: { total, recent }, lastBackup, appVersion, databaseSizeBytes }` (`systemSummaryResponseSchema`). Data sources in enum order, only those already called. Failed jobs: runs in state `failed` (no retries left) with `completed_on` in the last 7 days, the newest 50 listed with the error message (cut to 500 characters, never the stack) and `total` counting all; read with SQL from `pgboss.job` because `findJobs()` cannot filter by state (pg-boss keeps finished jobs 7 days by default). Without the `pgboss` schema (worker never started) the section is empty instead of failing. The integration test runs a real pg-boss, so a change of its table shows up on upgrade. App version: a process cannot read its image labels, so `apps/backend/Dockerfile` also sets `ENV GIT_SHA` from the same build arg; `config.ts` accepts 7–40 lower-case hex or `unknown` (= no version). Checked by building the image: env and label carry the same SHA. The `data_source` values moved to `core-schemas` (`dataSources`), the `pgEnum` takes them from there (no migration change). Also touched: `app.ts`, `main.ts`, `test/app.ts`, `config.ts` + test, `db/schema/enums.ts`, `plugins/auth.test.ts` (route enumeration), ARCHITECTURE.md §9, DEPLOYMENT.md §4. Not included: "next scheduled runs" of features/settings-and-system.md (not in this subtask's *Do*).
- **Ctx:** features/settings-and-system.md "System page". **Deps:** P0-09c, P0-06a

#### [x] P0-12b System page UI
- **Files:** `apps/web/src/features/system/**`, `apps/web/src/app/system/**`, `packages/core-i18n/src/{sk.ts,en.ts,format.ts,index.ts}` + `format.test.ts`
- **Done:** component test: empty states and failing-source highlighting.
- **Notes (done 2026-12-10):** page `/system` (behind the session cookie like every non-public page; no nav link until the Settings page exists). One query of `GET /api/system/summary`; sections Data sources, Failed jobs, Backup, Server, each with its own empty state. A source with `consecutiveFailures > 0` is shown with the `accent` colour and the word "Failing · N failures in a row", a healthy one with `success` and "Healthy" (DESIGN.md: status by word and colour). Backup status: running (`succeeded` null, muted) / succeeded / failed (accent). When `failedJobs.total` exceeds the listed runs, a note says how many are shown. App version as the 7-character short SHA (full SHA in `title`), "Unknown (local run)" for `null`. Load errors reuse `loadErrorMessage` from `features/auth`. Scope extended (approved by the owner): `system.*` texts in `core-i18n` and `formatBytes` (decimal units, one decimal, "5 bytes" written out under 1 kB because the short English unit has no plural). Not included: next scheduled runs (not in the API) and notifications (P1-02e).
- **Ctx:** features/settings-and-system.md "System page". **Deps:** P0-12a, P0-07a

---

## Phase 1 — Notifications core

### P1-01 Web Push subscriptions
P1-01a (push subscription API & VAPID) was split by the size rule into a1–a4 (approved by the owner 2026-12-10). No `service.ts`: nothing would live in it besides pass-through calls.

#### [x] P1-01a1 `push_subscription` table
- **Files:** `apps/backend/src/db/schema/{push,index}.ts`, migration, `apps/backend/src/db/schema/push.int.test.ts`, `docs/DATA-MODEL.md`, `docs/decisions/0006-push-strategy.md`
- **Do:** table per DATA-MODEL.md; `label` NOT NULL (1–64 characters, checked in the database too). Column is `consecutive_failures` (ADR 0006 and P1-01b said `failure_count`; both fixed).
- **Done:** constraint tests (unique `endpoint`, failures `>= 0`, label length, defaults).
- **Notes (done 2026-12-10):** migration `0005_push_subscription` (new table only). Extra checks beyond DATA-MODEL.md, now recorded there: `endpoint LIKE 'https://%'`; `p256dh` / `auth` are stored as unpadded base64url of exactly 65 / 16 bytes (87 / 22 characters of `[A-Za-z0-9_-]`), so P1-01a3 must normalise what the browser sends to that form. `user_agent` is nullable (no header). No `updated_at`, like `webauthn_credential`, which is renamed too. Also touched: DEPLOYMENT.md "Post-first-deploy one-offs" points to P1-01a2 for `vapid:generate`.
- **Ctx:** DATA-MODEL.md `push_subscription`. **Deps:** P0-04b

#### [x] P1-01a2 VAPID keys: `vapid:generate` + config
- **Files:** `apps/backend/src/modules/push/vapid.ts` + test, `apps/backend/src/cli.ts`, `apps/backend/src/config.ts` + `config.test.ts`, `.env.example`
- **Do:** key pair via WebCrypto (ECDSA P-256; public key = uncompressed point, base64url, 65 bytes; private key = scalar `d`, base64url, 32 bytes — the format `web-push` expects), no new dependency. `vapid:generate` prints the three `.env` lines. Config: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` all set or all empty; key formats checked; subject `mailto:` or `https:` URL; issues never echo values.
- **Done:** unit tests: generated keys have the expected lengths and form a valid pair (sign/verify); config accepts all/none and rejects a partial set and malformed keys.
- **Notes (done 2026-12-10):** `config.vapid` is `{ publicKey, privateKey, subject }` or `undefined` (Web Push disabled). Beyond the formats (canonical unpadded base64url, `0x04` prefix), config also checks that the private key belongs to the public key (`node:crypto` ECDH, scalar in [1, n-1]), so a copy-paste mix-up fails at startup instead of at the first push. `vapid:generate` reads no configuration (it works before `.env` is complete or while a partial VAPID set would fail validation); it prints `VAPID_SUBJECT=mailto:<your e-mail>`, which config rejects until it is replaced. Also touched: `compose.yaml` passes the three variables to the backend, DEPLOYMENT.md one-off wording, CLAUDE.md command list.
- **Ctx:** ADR 0006, SECURITY.md §7. **Deps:** —

#### [x] P1-01a3 Push API contract & repository
- **Files:** `packages/core-schemas/src/{push,push.test,index}.ts`, `apps/backend/src/modules/push/repository.ts` + int test, `docs/DATA-SOURCES.md` §7, `docs/SECURITY.md`
- **Do:** zod schemas: subscribe request (`endpoint`, `keys.p256dh` = base64url 65 bytes starting `0x04`, `keys.auth` = base64url 16 bytes, `label`), rename request, subscription response (`id`, `label`, `endpointHost`, `userAgent`, `createdAt`, `lastSuccessAt`, `consecutiveFailures`; the full endpoint is never returned), VAPID public key response. Endpoint = `https` URL whose host belongs to a push service (SSRF guard, the server POSTs to it): hosts verified in official docs and listed in DATA-SOURCES.md §7, rule recorded in SECURITY.md. Repository: upsert by `endpoint` (new keys, user agent and label, failures reset), list, rename, delete.
- **Done:** schema unit tests (allowed/rejected hosts, key lengths); repository int tests (upsert keeps the id, rename/delete of a missing id).
- **Notes (done 2026-12-10):** allowed hosts: subdomains of `push.apple.com` and `notify.windows.com`, exactly `fcm.googleapis.com` and `updates.push.services.mozilla.com` (Apple plus the desktop browsers; sources in DATA-SOURCES.md §7, rule in SECURITY.md §4 "Push endpoints"). The endpoint check is a strict pattern (lowercase host, no port or user info, path of printable ASCII, ≤ 2048 characters) instead of `new URL()`: nothing is normalised, and it needs no URL API in React Native. `pushEndpointHost(endpoint)` is exported for the `endpointHost` field of P1-01a4. Keys accept `=` padding and are stored unpadded; `p256dh` is checked for the `0x04` prefix from its first two characters, without decoding. The response schema is `pushSubscriptionInfoSchema` / `PushSubscriptionInfo`, so it does not shadow the DOM `PushSubscription` in the web app. The repository keeps the first 300 characters of the user agent (like `auth_event`); upsert keeps `id`, `created_at` and `last_success_at`. `remove` returns `false` for a missing id, `rename` `undefined`.
- **Ctx:** DATA-SOURCES.md §7, SECURITY.md §4. **Deps:** P1-01a1

#### [x] P1-01a4 Push routes & wiring
- **Files:** `apps/backend/src/modules/push/{routes.ts,routes.int.test.ts}`, `apps/backend/src/{app,main}.ts`, `apps/backend/test/app.ts`, `apps/backend/src/plugins/auth.test.ts`
- **Do:** `GET /api/push/vapid-public-key` (allowlisted already), `POST /api/push/subscriptions` (upsert, 201), `GET /api/push/subscriptions`, `PATCH /api/push/subscriptions/:id`, `DELETE /api/push/subscriptions/:id` (204). Registered only with the `api` role and VAPID configured.
- **Done:** integration CRUD tests; route-enumeration test lists the push routes and stays green.
- **Notes (done 2026-12-11):** `buildApp` takes `push: { subscriptions, vapidPublicKey } | undefined`; `main.ts` passes it only with the `api` role and `config.vapid` set, so without VAPID keys all five routes are unregistered (the public key route then answers 401 anonymously and 404 with a session, like any unknown URL). The user agent stored on subscribe comes from the `User-Agent` header. No step-up on rename or delete: a subscription is not a credential, and a deleted device simply subscribes again. Unknown ids answer 404 `push-subscription-not-found`, malformed ids 400 `validation`. `endpointHost` is `pushEndpointHost(endpoint)`, falling back to the URL parser's hostname, so a row whose host later leaves the allowlist is still listed and can be deleted. Logs carry the subscription id and push service host, never the endpoint. The route-enumeration test also checks that the public key route answers without a session. Also touched: SECURITY.md §4 (assumption on step-up).
- **Ctx:** SECURITY.md §4. **Deps:** P1-01a2, P1-01a3

#### [x] P1-01b Push sender & payload builder
- **Files:** `packages/core-domain/src/notifications/push-payload.ts`, `apps/backend/src/modules/push/sender.ts`, test-send route, tests
- **Do:** Declarative Web Push payload (< 2 KB) + SW fallback fields; `web-push` send with TTL; 404/410 deletes the subscription, other errors increment `consecutive_failures` (10 in a row delete it, DATA-MODEL.md).
- **Done:** payload unit tests (size, required fields); integration with a fake push endpoint for 201/410.
- **Notes (done 2026-12-13):** `buildPushPayload(content)` returns the JSON text (≤ 2047 bytes; an over-long body is cut, title ≤ 100 characters, `navigate` must be absolute) and `pushTtlSeconds({ now, expiresAt })` the TTL. `notification` can go to `showNotification(title, options)` as it is; the `notificationclick` handler of P1-01c reads `data.navigate`. `createPushSender` returns `sendPush({ message, log })`, which sends to every subscription and resolves with one `PushDelivery` each (`delivered`, or `failed` with an `error` safe to store and `removed`); P1-02d reuses it. `web-push` only encrypts and signs (`generateRequestDetails`, `getVapidHeaders`); the request goes out with `fetch`, for one deadline (10 s) over the whole exchange and no redirects. Any failure counts towards the 10 in a row, also a network error on our side. `app_badge` is top-level (DATA-SOURCES.md §7 corrected). Test route: `POST /api/push/test` → `{ delivered, failed, removed }`. `data_source_status` is not written for `web_push`: `push_subscription` already holds the health per device. A live request with made-up tokens was understood by all three services (Apple 400 `BadWebPushToken`, FCM 410, Mozilla 404). Also touched: push `repository.ts` (`recordSuccess`, `recordFailure`), `modules/settings/locale.ts` (reads `app_settings.locale`), `core-schemas` (response), `core-i18n` (`notifications.test`, first use in the backend), `main.ts`, `test/push-service.ts` (fake push service), `plugins/auth.test.ts`, ARCHITECTURE.md §11, SECURITY.md §4, features/notifications.md.
- **Ctx:** DATA-SOURCES.md §7, ADR 0006. **Deps:** P1-01a4

#### [x] P1-01c Web: enable push on device (owner test)
- **Files:** `apps/web/src/features/notifications/**`, SW `push` + `notificationclick` handlers, `docs/DATA-SOURCES.md` §7
- **Do:** subscribe button only in standalone mode on iOS (hidden otherwise), permission requested on tap, test-notification button; verify the HTTPS requirement in Apple docs and note it in DATA-SOURCES.md §7.
- **Done:** component test of the standalone gate; owner: push received on iPhone with the app closed (recorded).
- **Notes (done 2026-12-13):** the owner's iPhone check needs HTTPS, so it follows the merge and deploy; its result goes to "Deployment records". Page `/settings/notifications` with `PushSection`; `createPushDevice({ api })` in `push-device.ts` has `state()`, `enable()` and `sendTest()`, the iOS gate is the pure `pushSupport`. `enable()` asks for the permission first, while the tap counts, then registers the worker (so it also works under `pnpm dev`), subscribes and saves; a subscription made with an earlier VAPID key is replaced. The device label comes from `deviceName(userAgent)`. The worker shows every push it gets data for (title falls back to the app name) and sets `app_badge`; iOS 18.4+ shows our declarative message itself. Checked in headless Chrome, production build and dev server: pushes delivered through DevTools are shown. The installed app has no address bar, so the page needed a way in: `/settings` lists the existing settings pages and the System page, the `settings` nav item is enabled, and the nav is hidden on pages that work without a session. P1-02e adds its matrix to this page. Listing, renaming and removing subscribed devices (features/settings-and-system.md) has an API but no UI subtask yet. Also touched: `app/settings/{page,notifications/page}.tsx`, `features/shell/{nav-items,app-nav}`, `features/pwa` (shared `registerServiceWorker`, `appName` constant of the worker), `core-i18n`, features/notifications.md.
- **Ctx:** DATA-SOURCES.md §7. **Deps:** P1-01b, P0-08b1

#### [x] P1-01d Web: list of subscribed devices
Added 2026-12-13: features/settings-and-system.md lists "push subscriptions (list, rename, remove)" and the API exists since P1-01a4, but no subtask built the UI (found in P1-01c).
- **Files:** `apps/web/src/features/notifications/{push-subscriptions-section.tsx,push-subscriptions-section.test.tsx,push-section.tsx,push-device.ts}`, `apps/web/src/app/settings/notifications/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** section on `/settings/notifications` with every subscribed device: label, push service host, added, last successful push, a note when pushes keep failing (`consecutiveFailures` > 0), and a mark on the device in use (P1-01c keeps its subscription id in `localStorage`). Rename (1–64 characters) and remove after a confirmation, over the existing `GET` / `PATCH` / `DELETE /api/push/subscriptions`; no step-up (SECURITY.md §4). Interaction and states follow `features/auth/passkeys-section.tsx`. Enabling, testing, renaming and removing refresh both the list and the state of this device, so removing the device in use brings "Enable on this device" back.
- **Done:** component tests: list, empty list, error; rename; remove with confirmation; a device already gone (404 `push-subscription-not-found`) disappears from the list; removing the device in use shows the enable button again; Slovak texts.
- **Notes (done 2026-12-14):** `PushSubscriptionsSection` ("Devices with notifications") below `PushSection`. `createSubscribedDevices({ api })` in `push-device.ts` has `list()`, `rename()` and `remove()`; `list()` marks the device in use (`current`) by the id in `localStorage`, and `PushDevice.state()` uses the same list. Both queries share the key prefix `['push']` (`pushQueryKey`), and every change invalidates it. A rename or removal stays pending until the reload is done, also after a refusal, so a device already gone (404) leaves the list without an error message. Not `useGuardedChange`: there is no step-up and nothing for the security log; `ConfirmChange`, `TextField` and the button styles of `features/auth` are reused. Removing the device in use deletes only the server's row; the browser keeps its subscription, which "Enable on this device" saves again (assumption in features/notifications.md). Without VAPID keys the section says so. Also touched: features/notifications.md.
- **Ctx:** features/settings-and-system.md, SECURITY.md §4, P1-01a4 and P1-01c notes. **Deps:** P1-01c, P1-01a4

### P1-02 Notification pipeline
#### [x] P1-02a Notification tables
- **Files:** `apps/backend/src/db/schema/notifications.ts`, migration (+ seeded preferences), `packages/core-schemas/src/notifications.ts`, tests
- **Do:** `notification`, `notification_delivery`, `notification_preference`, `event_reminder_rule`.
- **Done:** constraint tests (unique `dedupe_key`, unique delivery per channel).
- **Notes (done 2026-12-10):** migrations `0006_notifications` (DDL) and the custom `0007_seed_notification_defaults` (all 16 type × channel preference rows per "Default routing", reminder rules per DATA-MODEL.md). `notification` is created without `sport_event_id` / `deadline_id` / `category_id`: their tables do not exist yet, so P2-01a, P3-01a and P5-01b add the column, FK, index and reference checks (their Files/Do updated). Enums `sport` and `f1_session_type` are created here; the four notification enums derive from `core-schemas`. `core-schemas/notifications.ts` holds the enums, `reminderMinutesBeforeSchema` and `notificationParamsSchema` (`{ type, params }` discriminated union; `system` params carry a `reason` so security events can bypass quiet hours). Extra checks beyond DATA-MODEL.md, now recorded there: `params` must be a JSON object; a delivery has `error` exactly when `failed`. Also touched: `db/schema/{enums,index}.ts`, `core-schemas/src/index.ts`, DATA-MODEL.md (assumptions).
- **Ctx:** DATA-MODEL.md "Notifications", features/notifications.md "Default routing". **Deps:** P1-01a1

#### [x] P1-02b Deferral & expiry decision
- **Files:** `packages/core-domain/src/notifications/dispatch-decision.ts`, tests
- **Do:** pure decision send / defer to quiet-hours end / expire, given the notification, quiet hours, exempt types and `now`.
- **Done:** table-driven tests (exempt types, deferral past expiry, DST).
- **Notes (done 2026-12-11):** `decideDispatch({ now, zone, quietHours, notification })` returns `{ action: 'send' } | { action: 'defer', until } | { action: 'expire' }`; `notification` is `NotificationParams & { expiresAt: Date | null }`, so the P1-02d dispatcher passes the parsed `{ type, params }` of the row. Exempt types are a fixed rule, `isQuietHoursExempt` (also exported): `morning_brief` and `system` with reason `security_event`; everything else is deferred, including types added later. A deferral landing exactly on `expires_at` expires at once (ARCHITECTURE.md §5 now says `>=`, assumption in features/notifications.md). Invalid `now` / `expiresAt` throw `RangeError`, like quiet hours. `core-domain` now depends on the workspace package `core-schemas` (type-only import of `NotificationParams`). Also touched: `core-domain/{package.json,src/index.ts}`, `pnpm-lock.yaml`.
- **Ctx:** ARCHITECTURE.md §5, features/notifications.md "Rules". **Deps:** P0-05c

#### [x] P1-02c Planner `upsertDesired`
- **Files:** `apps/backend/src/modules/notifications/{planner.ts,repository.ts}`, tests
- **Do:** insert / reschedule / cancel by `dedupe_key` within a scope.
- **Done:** integration: reschedule on time change, cancel on removal, idempotent re-run.
- **Notes (done 2026-12-11):** `upsertDesired({ db, scope, desired, now })` returns counts `{ insert, reschedule, revive, cancel }`. A scope is a dedupe-key prefix at a `:` boundary (`football:kickoff:{matchId}` covers `football:kickoff:{matchId}:60`, not `…:{matchId}2:60`; `deadline:{id}`, `brief`); every desired key must lie in it, and pending rows of the scope that are not desired are cancelled. `desired` items are `NotificationParams & { dedupeKey, scheduledFor, expiresAt, sportEventId }` (`sportEventId` added after P3-01a's `notification_sport_event_check`; `null` for non-sport types, a changed event reschedules), parsed with `notificationParamsSchema` before writing; a key outside the scope, a duplicate key, an invalid date or bad params throw (planner bug). The diff is the pure `planChanges` (table-driven unit tests); a re-run with the same input writes nothing. Beyond ARCHITECTURE.md §5 (now updated): a cancelled notification that is desired again is revived as pending with `attempts` 0; a desired notification already expired at `now` counts as not desired; sending/sent/failed/expired rows are never touched (assumptions in features/notifications.md). Runs in its own transaction, or a savepoint when `db` is the caller's transaction, under a transaction-level advisory lock per scope (SHA-256 of the scope) so concurrent planners of one scope cannot both insert the same key; rows are written with `created_at` / `updated_at` = `now`, so the `expires_at > created_at` check follows the injected clock. Also touched: ARCHITECTURE.md §5, features/notifications.md.
- **Ctx:** ARCHITECTURE.md §5, ADR 0004. **Deps:** P1-02a

#### [x] P1-02d Dispatcher job
- **Files:** `apps/backend/src/modules/notifications/{dispatcher.ts,dispatch.repository.ts,dispatch.job.ts,channels/push.ts}`, `apps/backend/src/main.ts`, tests
- **Do:** every minute, `FOR UPDATE SKIP LOCKED LIMIT 20`, decision from P1-02b, per-channel delivery insert-then-send, retries ×3, final statuses.
- **Done:** integration: no double send after a simulated crash between claim and delivery insert; quiet-hours deferral; expired notification never sent.
- **Notes (done 2026-12-13):** `createDispatcher({ db, render, channels, clock })` returns `dispatch({ signal, log })`; job `notifications.dispatch` runs it every minute (no pg-boss retries, expires after 5 min). **Nothing renders notifications yet:** `main.ts` passes `renderNoNotification`, so a due notification fails with `No renderer for "…"`. Each subtask that plans a type (P1-03b `system`, P2-02b, P3-08b, P3-08c, P4-02b, P5-04) has to add its renderer: `NotificationRenderer` gets `{ notification: { id, sportEventId, type, params }, locale, zone, now }`, loads the current facts, applies the spoiler rule and returns `NotificationContent { webPush: { title, body, path, appBadge? } }`. P1-03b adds the `telegram` part of the content and its channel: `NotificationChannel` gets `{ content, locale, expiresAt, log }` and answers `{ status: 'sent', providerMessageId } | { status: 'failed', error }`; until then an enabled Telegram channel records "Channel is not configured". Beyond ARCHITECTURE.md §5 (now updated): a notification `sending` for 10 min is resumed; `notification_delivery` is written as failed before sending and overwritten by retries, a sent row never; a stopped worker releases what it has not started; a type without an enabled channel ends as `expired` (assumptions in features/notifications.md). `attempts` counts started attempts, so a notification that crashes the process every time ends as failed. Also touched: `main.ts` (one push sender for the test route and the dispatcher), ARCHITECTURE.md §5, DATA-MODEL.md, features/notifications.md.
- **Ctx:** ARCHITECTURE.md §5. **Deps:** P1-02b, P1-02c, P1-01b

#### P1-02e Notification settings & recent list
Split on 2026-12-14 (size rule) into e1–e5: a settings API, the effect of new quiet hours on deferred notifications (migration), the settings UI, a list API and the System page section, with tests and sk/en texts, were over 30 files. "Deps: P1-02e" elsewhere means all five are merged. "Settings update re-plans" is e2: the dispatcher reads the matrix and the quiet hours when a notification is due, so the only rows that a change leaves stale are the ones already deferred to the old window end. Deadline reminder defaults and the brief time re-plan in their own subtasks (P2-02b, P4-02b).

#### [x] P1-02e1 Notification settings API
- **Files:** `packages/core-schemas/src/{notifications,notifications.test,index}.ts`, `apps/backend/src/modules/notifications/{settings.repository.ts,settings.routes.ts,settings.routes.int.test.ts}`, `apps/backend/src/{app,main}.ts`, `apps/backend/test/app.ts`, `apps/backend/src/plugins/auth.test.ts`
- **Do:** `GET /api/notifications/settings` → `{ quietHours: { start, end }, preferences: { type, channel, enabled }[] }` (`HH:mm`; all 16 type × channel pairs in the order of `notificationTypes` × `channels`, a missing row reads as disabled). `PATCH /api/notifications/settings` takes `quietHours` and / or a list of `preferences` to change (at least one of them, no pair twice), writes both in one transaction and answers the full settings. Full session, no step-up; registered only with the `api` role.
- **Done:** schema unit tests (time format, duplicate pair, empty body); integration: seeded defaults, a changed pair leaves the other 15 as they were, quiet hours across midnight and equal start and end (= off) are stored, 400 on bad input changes nothing, 401 without a session; the dispatcher uses a changed pair for a notification planned before the change; route-enumeration test stays green.
- **Notes (done 2026-12-14):** schemas `notificationSettingsSchema`, `notificationSettingsUpdateRequestSchema`, `notificationPreferenceSchema` and `quietHoursSchema` in `core-schemas` (e3 uses them in the web). An empty `preferences` list is refused like an empty body; both times of `quietHours` are required together. `createNotificationSettingsRepository(db)` has `read` and `update({ changes, now })`; `update` locks the `app_settings` row first, so concurrent changes run one after another and each answer shows what was stored. e2 adds its step to that transaction. Pairs are upserted, so a missing row is created. The `buildApp` option is `notificationSettings`. Until e2, a notification already deferred keeps its old time. Also touched: features/notifications.md ("Settings API", an assumption).
- **Ctx:** features/notifications.md, DATA-MODEL.md `app_settings` and `notification_preference`. **Deps:** P1-02d, P0-06a

#### [x] P1-02e2 New quiet hours apply to deferred notifications
- **Files:** `apps/backend/src/db/schema/notifications.ts`, migration, `apps/backend/src/modules/notifications/{dispatcher,dispatch.repository,repository,settings.repository}.ts`, tests (`dispatcher.int.test.ts`, `planner.int.test.ts`, `settings.routes.int.test.ts`), `docs/{DATA-MODEL,ARCHITECTURE}.md`, `docs/features/notifications.md`
- **Do:** nullable `notification.deferred_from` (timestamptz): the time the notification was due before quiet hours moved it. The dispatcher sets it when it defers (a second deferral keeps the first value); it is cleared when the notification is claimed, rescheduled, revived or cancelled, so a planned retry never has it. When `PATCH /api/notifications/settings` changes the quiet hours, the same transaction puts every pending notification with `deferred_from` back to that time; the next dispatcher run decides again with the new window (send, defer to the new end, or expire). Changing only the matrix moves nothing.
- **Done:** integration: a notification deferred to 07:00 is sent at the next run after quiet hours are switched off, and is deferred to the new end after the end moves to 06:00 or 08:00; one that expires before the new end becomes `expired`; pending notifications that were not deferred and planned retries keep their time.
- **Notes (done 2026-12-20):** migration `0015_notification_deferred_from` (one nullable column, no backfill: a notification deferred before the deploy keeps its time). In the dispatcher's repository `update` clears `deferred_from` unless the caller gives one, so every outcome but a deferral clears it, `expired` and `failed` included. `NotificationSettingsRepository.update` moves the rows only when the sent quiet hours differ from the stored ones; it leaves `deferred_from` set, and the next dispatcher run keeps or clears it. `readSettings` of the dispatcher's repository became `lockSettings` (`FOR SHARE` on `app_settings` until the claim is committed): without it, a change saved while a tick was deferring would miss that notification (integration test with both in progress). Until the next run, at most a minute, the moved notification is listed with its original, past time.
- **Ctx:** ARCHITECTURE.md §5, DATA-MODEL.md `notification`, features/notifications.md "Rules" and "Assumptions". **Deps:** P1-02e1

#### [x] P1-02e3 Matrix & quiet hours in Settings
- **Files:** `apps/web/src/features/notifications/{notification-settings.ts,channel-matrix-section.tsx,channel-matrix-section.test.tsx,quiet-hours-section.tsx,quiet-hours-section.test.tsx}`, `apps/web/src/app/settings/notifications/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** two sections on `/settings/notifications` over the e1 API. Matrix: one row per notification type, one switch per channel, each saved on its own when changed; a refused change returns to the stored value and says why; a type with both channels off says that it is not sent anywhere. Quiet hours: start and end with one save button, a note that the same time twice switches them off, and that the morning brief and security events ignore them. The type names go to `core-i18n` as a shared group, because e5 shows them too. Usable at 360 px without horizontal scrolling; every switch has an accessible name with its type and channel.
- **Done:** component tests: the matrix shows the stored state, a tap sends exactly the changed pair, a failed save restores the switch, loading and error states; quiet hours save and validation; Slovak texts.
- **Notes (done 2026-12-20):** `createNotificationSettingsApi({ api })` in `notification-settings.ts` (`read`, `update`) with the query key `notificationSettingsQueryKey`, shared by both sections, so they load the settings once. The type and channel names are the top-level i18n group `notificationNames` (`types`, `channels`) for e5. A switch is a native checkbox with `role="switch"` and the name "<type>: <channel>"; while its change is saved it shows the new value and is disabled, then it shows the stored value (the answer, then a reload, since answers of two quick changes can arrive in any order), so a refused change returns by itself and the row says "The change for <channel> was not saved." with the reason. "Not sent anywhere" follows the stored state, not a change still being saved. Quiet hours use two `<input type="time">` fields checked with `quietHoursSchema` before saving; "Quiet hours are off" is shown when the stored start and end are equal. Error texts reuse `loadErrorMessage` of the auth sections. Also touched: features/notifications.md (assumptions).
- **Ctx:** features/notifications.md, features/settings-and-system.md "Settings", DESIGN.md. **Deps:** P1-02e1, P1-01c

#### [x] P1-02e4 Notification list API
- **Files:** `packages/core-schemas/src/{notifications,notifications.test,index}.ts`, `apps/backend/src/modules/notifications/{list.repository.ts,list.routes.ts,list.routes.int.test.ts}`, `apps/backend/src/{app,main}.ts`, `apps/backend/test/app.ts`, `apps/backend/src/plugins/auth.test.ts`
- **Do:** `GET /api/notifications` → `{ upcoming, recent }`. `upcoming`: `pending` and `sending`, soonest first, at most 50; `recent`: the last 50 that are `sent`, `failed`, `expired` or `cancelled`, latest change first (`updated_at`; the `(created_at DESC)` index does not serve this order). Each item: id, type, status, `scheduledFor`, `expiresAt`, `sentAt`, `lastError` and its deliveries (channel, status, error, time), read without one query per notification. No params, event names, texts or results, so there is nothing for the spoiler rule to hide.
- **Done:** integration: order and limits of both lists, deliveries of one, two and no channels, the response of a football result carries no event or score, 401 without a session; route-enumeration test stays green.
- **Notes (done 2026-12-14):** schemas `notificationListResponseSchema`, `notificationListItemSchema`, `notificationDeliverySchema` and `notificationIdSchema` in `core-schemas` (e5 uses them in the web). `createNotificationListReader(db)` reads both lists and their deliveries with three queries in one read-only `repeatable read` transaction, so a notification that the dispatcher finishes meanwhile is in exactly one list. Deliveries come in the order of `channels`, and a channel that was not tried is missing; their time is `attemptedAt`. The Telegram `message_id` is not returned. `lastError` also stays on a notification that a later attempt delivered, so e5 should not show it as the result of a `sent` one. No index for `updated_at` and no migration (reason in DATA-MODEL.md). The `buildApp` option is `notificationList`. Also touched: features/settings-and-system.md, DATA-MODEL.md.
- **Ctx:** features/settings-and-system.md "System page", DATA-MODEL.md `notification` and `notification_delivery`. **Deps:** P1-02d, P0-06a

#### [x] P1-02e5 Notifications on the System page
- **Files:** `apps/web/src/features/system/{notifications-section.tsx,notifications-section.test.tsx,notification-list.ts,system-summary-view.tsx}`, `apps/web/src/app/system/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** section with two lists over the e4 API, upcoming and recent: type, time, status in words and colour, and the result of each channel with its error. Own query, so a failure here leaves the rest of the page readable; empty, loading and error states like the other sections of P0-12b. The error "No push subscription" of the Web Push channel is shown as a translated sentence with a link to `/settings/notifications`.
- **Done:** component tests: both lists, every status, a notification delivered on one channel and failed on the other, the missing push subscription, empty lists, error state; Slovak texts.
- **Notes (done 2026-12-20):** `NotificationsSection` stands last on `/system`, after the sections of the summary, because it has its own query (`createNotificationListSource({ api })`, key `notificationListQueryKey`) and stays readable when the summary fails, and the other way round. `Section`, `Details` and `Time` are exported from `system-summary-view.tsx` for it. Colours: `sent` success, `failed` accent, `expired` warning, the rest muted. A channel reads "Delivered" or "Not delivered · <error>"; the backend's English errors are shown as they are, only "No push subscription" is translated (matched by its text, which `channels/push.ts` writes). `lastError` is shown as "Error" only when no channel's result says it already (for example "Rendering failed") and never for a `sent` notification. `expiresAt` and the time of each channel's attempt are not shown. Also touched: features/settings-and-system.md and features/notifications.md.
- **Ctx:** features/settings-and-system.md "System page", features/notifications.md "Edge cases", P0-12b notes. **Deps:** P1-02e4, P1-02e3 (type names), P0-12b

### P1-03 Telegram outbound
#### [x] P1-03a Telegram client
- **Files:** `apps/backend/src/integrations/telegram/{client.ts,html.ts,schemas.ts}`, `apps/backend/src/integrations/http/fetch-json.ts` (POST, `retry_after` from the body), `docs/DATA-SOURCES.md` §6, tests
- **Do:** verify HTML formatting rules in the Bot API docs and record them; escaping; `sendMessage`, `editMessageText`, `answerCallbackQuery`; 429 `retry_after`; ≤ 4096 truncation helper.
- **Done:** escaping tests (all special chars, user content with `<`, `&`); client tests against a local fake Bot API.
- **Notes (done 2026-12-11):** HTML rules, response envelope, `ResponseParameters` and the used method parameters recorded in DATA-SOURCES.md §6. `fetchJson` gained `body` (JSON POST with `content-type: application/json`) and `readRetryAfterSeconds(json)`: on a 429 a readable `Retry-After` header wins, then the body value, then 60 s. Messages are built with the `tgHtml` template tag, which escapes `& < > "` in every interpolated value and returns an opaque `TelegramHtml` (module-private symbol, so it cannot be forged); `renderHtml` gives the string. The tag is deliberately not named `html`: Prettier formats `html`-tagged templates as HTML and rewrote a `\n`. `truncateText(text, max = 4096)` cuts plain text before escaping, counts UTF-16 code units and never splits a surrogate pair. `createTelegramClient({ fetchJson, token, apiUrl?, limiter? })` → `sendMessage` / `editMessageText` (`{ chatId, text: TelegramHtml, keyboard? }` → `{ messageId, chatId }`) and `answerCallbackQuery` (→ `null`), always `parse_mode: "HTML"`, source `telegram`; it throws at creation for a token that is not `<digits>:<[A-Za-z0-9_-]>`. Default limiter: 1 request per 1.1 s for all calls. Nothing is wired in `main.ts` and `TELEGRAM_BOT_TOKEN` is not read by `config.ts` yet: P1-03b does that. The client does not truncate (cutting HTML could break tags); callers truncate their plain parts.
- **Ctx:** DATA-SOURCES.md §6. **Deps:** P0-09c

#### P1-03b Telegram channel & system alerts
Split on 2026-12-14 (size rule) into b1–b7: the bot token with the dispatcher channel, the first notification renderer, the source and security hooks, and the test message (API and Settings UI), with tests and sk/en texts, were about 30 files. "P1-03b" in notes elsewhere means all of them. Two tracks: b1 → b2 → b3 → b4 and b7 (alerts), b1 → b5 → b6 (test message). b7 is new: features/notifications.md routes "backup failed" to `system`, but no subtask planned it. The iCal rotation alert moved to P3-07b, which builds the rotation.

#### [x] P1-03b1 Bot token & Telegram channel
- **Files:** `apps/backend/src/modules/notifications/channels/{telegram,telegram.test,push.test}.ts`, `apps/backend/src/modules/notifications/{dispatcher,dispatcher.int.test}.ts`, `apps/backend/src/{main,config,config.test}.ts`, `compose.yaml`, `.env.example`
- **Do:** `TELEGRAM_BOT_TOKEN` in `config.ts` (secret; optional, format checked, value never in the message) and in `backend.environment` of `compose.yaml`. `main.ts` creates the first `fetchJson` with its source status (`discardSourceOutage` until b3) and one `TelegramClient` per process, reused by b5 and P1-04b2. `NotificationContent` gains `telegram: { title, body, keyboard? }` in plain text; the channel builds the message with `tgHtml` (bold title, body below), shortens the plain parts to the 4096 limit before escaping and sends it to `TELEGRAM_ALLOWED_CHAT_ID`. It exists when the token and the chat id are set; the webhook secret is not needed for sending. Success records the message id as `providerMessageId`, a failure the line from `describeIntegrationError`.
- **Done:** channel unit tests (escaping, long body, keyboard, every error kind); integration with a local fake Bot API: the delivery is recorded as sent with the message id, a 429 or 5xx as failed and retried, a channel that has delivered is not used again; config tests for the token; the token is not in the logs.
- **Notes (done 2026-12-14):** `config.telegramBotToken` and `config.telegramAllowedChatId` are separate and each optional, because P1-04b3 needs the token before the chat id is known; `config.telegramWebhook` is unchanged. The token format is checked by `isTelegramBotToken`, exported from `integrations/telegram/client.ts` and shared with the client. In `main.ts`, `fetchJson` and `telegram` (`TelegramClient | undefined`) are created before `buildApp`, so b5 and P1-04b2 can pass the client into it; they log through a small `log` object that forwards to `app.log`. `createTelegramChannel({ client, chatId })`: titles are limited to 256 characters so that a body is always shown (assumptions in features/notifications.md). `NotificationContent.telegram` is required: every renderer gives texts for both channels, whichever are enabled. Nothing is sent yet, because `renderNoNotification` stays until b2. New test helper `apps/backend/test/bot-api.ts` (`startFakeBotApi`, `sentMessageReply`, `botApiErrorReply`) for b2, b5 and P1-04b2. Also touched: `integrations/telegram/client.ts`, ARCHITECTURE.md §5, features/notifications.md.
- **Ctx:** ARCHITECTURE.md §5, DATA-SOURCES.md §6, P1-03a and P1-02d notes. **Deps:** P1-03a, P1-02d

#### [x] P1-03b2 Texts of `system` notifications
- **Files:** `packages/core-domain/src/notifications/render/{system,system.test}.ts`, `packages/core-domain/src/index.ts`, `packages/core-i18n/src/{sk,en}.ts`, `apps/backend/src/modules/notifications/{render,render.test,dispatcher,dispatcher.int.test}.ts`, `apps/backend/src/main.ts`
- **Do:** pure `renderSystemNotification` for every `reason`: failing source (source names of the System page), failed backup, security event (event names of the security log, with a line on what to do if it was not the owner). Push texts open `/system`, or `/settings/security` for security events. `render.ts` dispatches on the notification type and replaces `renderNoNotification`; a type without a renderer still answers `undefined`. P2-02b, P3-08b, P3-08c, P4-02b and P5-04 add their types there.
- **Done:** table-driven tests: every reason, source and security event in sk and en; integration: a due `system` notification is sent through both channels, a security event inside quiet hours at once and a failing source after they end.
- **Notes (done 2026-12-20):** `renderSystemNotification({ params, locale })` in `core-domain` returns `{ title, body, path }`, the same text for Web Push and Telegram; texts in `core-i18n` `notifications.system`, source names from `system.dataSources.names`, event names from `auth.security.events.kinds`. `render.ts` exports `renderNotification` (a `switch` over every type ending in `assertNever`, so a new type does not compile without a case); every other type answers `undefined`, so its notification still fails with `No renderer for "…"`. `renderNoNotification` is removed; `main.ts` passes `renderNotification`. The failing-source text has no failure count (rendered later than the 3rd failure) and the security text avoids the owner's grammatical gender (assumptions in features/notifications.md). Also touched: features/notifications.md.
- **Ctx:** features/notifications.md "Default routing" and "Rules", DATA-MODEL.md `notification`. **Deps:** P1-03b1

#### [x] P1-03b3 Alert on a failing source
- **Files:** `apps/backend/src/modules/notifications/{system,system.int.test,repository}.ts`, `apps/backend/src/integrations/http/source-status.ts`, `apps/backend/src/main.ts`
- **Do:** `SourceOutageNotifier` that stores a `system` notification `system:{source}:{date}` (local date in `app_settings.timezone`), due at once and expiring after 24 h. The hook fires for the 3rd failure in a row and for every further one, so the key is inserted only if it is missing: `upsertDesired` would move a notification that waits for a retry or for the end of quiet hours. `main.ts` uses it instead of `discardSourceOutage`, which is removed.
- **Done:** integration through `recordFailure`: nothing for 2 failures, one notification for 3 and more on one day, a new one on the next local day, two sources independent, a deferred one keeps its time; a failing Telegram call does not lead to a loop of notifications.
- **Notes (done 2026-12-20):** `createSourceOutageNotifier(db)` in `modules/notifications/system.ts` returns the `SourceOutageNotifier` and stores the notification through the new `insertIfMissing` of the notification repository (`ON CONFLICT DO NOTHING` on the dedupe key, whatever the status of the stored row, no scope lock needed); b4 and b7 can use both. While Telegram is down, an alert about another source causes at most one more, about `telegram`, per local day. A source that fails on both sides of midnight in quiet hours gives two messages at 07:00 (assumption in features/notifications.md). `discardSourceOutage` is removed; tests that do not check alerts pass a no-op. Also touched: `core-domain` (exports `localDateOf`), the tests that used it (`dispatcher`, `telegram/router`, `telegram/test-message.routes`), ARCHITECTURE.md §5, DATA-SOURCES.md, features/notifications.md.
- **Ctx:** ARCHITECTURE.md §5, DATA-SOURCES.md "Common rules", P0-09c notes. **Deps:** P1-03b2

#### [x] P1-03b4 Security alerts
- **Files:** `apps/backend/src/modules/auth/{security-alert,setup.routes,credentials.routes,recovery.routes}.ts` and their tests, `apps/backend/src/modules/notifications/{system,system.int.test}.ts`, `apps/backend/src/{main.ts,plugins/auth.test.ts}`, `docs/SECURITY.md` §3 (two assumptions)
- **Do:** `SecurityAlertSender` that stores one `system` notification with reason `security_event` per event (key `system:security:{uuid}`, due at once, no expiry), sent by the next dispatcher run even in quiet hours. `SecurityAlert` gets the kinds `setup_completed` and `passkey_added`, for a passkey added in Settings and for one added after a recovery; `recovery_code_used` and `recovery_codes_regenerated` exist. A failed insert is logged and never fails the request. The message carries neither the IP address nor the passkey name: both are in Settings → Security. `discardSecurityAlert` is removed.
- **Done:** integration: each of the four events creates exactly one notification, a rejected attempt creates none, and a failing sender leaves the answer unchanged.
- **Notes (done 2026-12-20):** `createSecurityAlertSender(db)` in `modules/notifications/system.ts` returns the `SecurityAlertSender` and stores the notification with `insertPending` (the key is a new UUID, so nothing can conflict). `SecurityAlert` is now `{ kind, at }`: `ip` is removed, because the message must not carry it. `SetupOptions` (enabled) and `PasskeyOptions` gained `securityAlerts` like `RecoveryOptions`; `main.ts` passes one sender to all three. A recovery gives two messages, the used code and the added passkey. P3-07b adds `ical_token_rotated` to `SecurityAlert.kind`; its text exists already. The route tests use the real sender and check the stored notifications. Also touched: ARCHITECTURE.md §5 (dedupe key), features/notifications.md (assumptions), SECURITY.md §3 (implementation note).
- **Ctx:** SECURITY.md §2 (R1) and §3, features/auth.md. **Deps:** P1-03b3

#### [x] P1-03b5 Telegram test message API
- **Files:** `packages/core-schemas/src/{telegram,index}.ts`, `packages/core-i18n/src/{sk,en}.ts`, `apps/backend/src/modules/telegram/{test-message.routes,test-message.routes.int.test}.ts`, `apps/backend/src/{app,main}.ts`, `apps/backend/test/app.ts`, `apps/backend/src/plugins/auth.test.ts`
- **Do:** `POST /api/telegram/test` (full session, no step-up, no body) sends a short message in `app_settings.locale` to the allowed chat, past quiet hours and the matrix like `POST /api/push/test`. It answers 200 with `delivered`, or `failed` and a reason: `rejected` (Telegram refused the token or the chat), `rate-limited`, `unreachable`. Registered only with the `api` role, the token and the chat id; otherwise 404.
- **Done:** integration with a local fake Bot API: the message in sk and en, every reason, 401 without a session, 403 from a foreign origin, 404 without a bot; the answer and the logs carry no token; the route-enumeration test stays green.
- **Notes (done 2026-12-20):** `telegramTestResponseSchema` in `core-schemas` is a union on `status`: `{ status: 'delivered' }` or `{ status: 'failed', reason }` (`telegramTestFailureReasons`). `telegramTestMessageRoutes({ client, chatId, readLocale })` sends `notifications.telegramTest` (new in `core-i18n`) as a bold title with the body below, like the channel; `main.ts` passes the process's one `TelegramClient` and shares one `LocaleReader` with the push routes. Reasons: a `4xx` other than `429` is `rejected`, a `429` or the limiter's pause after one `rate-limited`, a `5xx`, an unreadable answer, a timeout or a failed connection `unreachable` (assumption in features/notifications.md). The route logs only the outcome; why a call failed is logged by `fetchJson` without the URL, and a failed test counts for the `telegram` source on the System page. Also touched: features/notifications.md.
- **Ctx:** features/notifications.md "Rules", SECURITY.md §4. **Deps:** P1-03b1, P0-06a

#### [x] P1-03b6 Test message in Settings (owner test)
- **Files:** `apps/web/src/features/telegram/{telegram-section,telegram-section.test}.tsx`, `apps/web/src/features/telegram/test-message.ts`, `apps/web/src/app/settings/notifications/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** "Telegram" section on `/settings/notifications` with the button "Send test message" and its outcome in words, including each failure reason and a server without a bot. P1-04b5 adds the webhook status to the same section.
- **Done:** component tests: sending, delivered, every failure reason, no bot, network error; Slovak texts; owner: the message arrives in Telegram on the iPhone (recorded in "Deployment records").
- **Notes (done 2026-12-20):** the owner's iPhone check follows the merge and deploy; its result goes to "Deployment records". `TelegramSection` stands between the subscribed devices and the channel matrix; `createSendTelegramTestMessage({ api })` in `test-message.ts` calls `POST /api/telegram/test`. Texts are in `core-i18n` `settings.notifications.telegram`, one per failure reason in `failures`. A 404 reads as a bot that is not set up (token or chat id missing). P1-04b5 adds the webhook status to this section. Also touched: features/notifications.md.
- **Ctx:** features/settings-and-system.md "Settings", DESIGN.md, P1-01c notes. **Deps:** P1-03b5, P1-01c

#### [x] P1-03b7 Alert on a failed backup
- **Files:** `apps/backend/src/modules/system/{backup-record,backup-record.int.test}.ts`, `apps/backend/src/modules/notifications/{system,system.int.test}.ts`, `docs/ARCHITECTURE.md` §5 (dedupe key)
- **Do:** recording a failed run of kind `backup` also stores a `system` notification with reason `backup_failed`, in the same transaction, at most one per local day (`system:backup:{date}`), due at once and expiring after 24 h. It waits for the end of quiet hours like every notification that is not a security event. A failed `restore_drill` creates none: the owner runs it by hand and sees the result.
- **Done:** integration: a failed backup creates one notification, a second failure on the same day none, a success and a failed drill none.
- **Notes (done 2026-12-20):** `recordBackupRun` runs in a transaction and calls `storeBackupFailureAlert({ db: transaction, at: now })` from `modules/notifications/system.ts`; if the alert cannot be stored, the run is not recorded either and `backup:record` fails. The "at most one per subject and local day" logic of P1-03b3 moved into the private `storeDailyAlert`, shared by both alerts. `ops/backup.sh` and the CLI are unchanged: the alert starts with the first backend image that contains this subtask. Also touched: DEPLOYMENT.md §8, features/notifications.md (assumptions).
- **Ctx:** features/notifications.md "Default routing", DEPLOYMENT.md §7. **Deps:** P1-03b3

### P1-04 Telegram webhook & commands skeleton
#### [x] P1-04a Webhook route
- **Files:** `apps/backend/src/db/schema/telegram.ts`, migration, `apps/backend/src/modules/telegram/webhook.routes.ts`, tests
- **Do:** constant-time secret check, chat allowlist (foreign chats ignored silently), dedupe by `update_id`, rate limit.
- **Done:** integration: missing/wrong secret → 401; foreign chat ignored and nothing stored; duplicate `update_id` processed once.
- **Notes (done 2026-12-13):** migration `0010_telegram_update`. `telegramWebhookRoutes` takes `{ secret, allowedChatId, updates, handleUpdate }`; the secret is compared (SHA-256 digests, `timingSafeEqual`) in a route `onRequest` hook, before the body is read. `telegramUpdateSchema` (`modules/telegram/update.ts`) turns an `Update` into a `message` / `callback` / `unsupported` union. `createTelegramUpdateRepository({ db, clock }).processOnce({ updateId, run })` records the update and runs the handler in one transaction, so a failed handler answers 500 and Telegram delivers again. For P1-04b: `TelegramUpdateHandler` gets `{ update, tx }` and resolves with an optional function that sends the reply; the route calls it after the commit and after the 200, and logs its failure. Until then `main.ts` passes `ignoreTelegramUpdate` (nothing calls the webhook before `telegram:set-webhook` exists). `config.telegramWebhook` needs both `TELEGRAM_WEBHOOK_SECRET` (43–256 characters) and `TELEGRAM_ALLOWED_CHAT_ID`; otherwise the route is not registered. The public allowlist, the Origin exemption and the 60 / min limit existed since P0-06a / P0-06b. Also touched: `config.ts`, `app.ts`, `main.ts`, `compose.yaml` and `.env.example` (the two variables), `system.cleanup` (updates older than 7 days), `plugins/auth.test.ts`, `test/app.ts`, DATA-MODEL.md, DATA-SOURCES.md §6, SECURITY.md §4, ARCHITECTURE.md §4, features/telegram-bot.md.
- **Ctx:** features/telegram-bot.md "Webhook handling", SECURITY.md §2 (S2). **Deps:** P1-03a, P0-06b

#### P1-04b Command router, `/start`, `/help`, CLIs
Split on 2026-12-13 (size rule) into b1–b5: the command parser, the router with the bot wiring, two CLIs with three new Bot API methods, and the webhook status (API and Settings UI), with tests and sk/en texts, were ~25 files. "Deps: P1-04b" elsewhere means all five are merged.

#### [x] P1-04b1 Command parser
- **Files:** `packages/core-domain/src/telegram-commands/**`, `packages/core-domain/src/index.ts`
- **Do:** `as const` catalogue of the commands that work (here `start` and `help`; P2-04, P4-02c and P5-05 add theirs), each with its aliases; `parseTelegramMessage(text)` → discriminated union: a known command with its argument text, `unknown-command` with the name, `text` for a message without a command, `empty`. Command names ignore case, `/help@SomeBot` is accepted, surrounding whitespace is dropped, line breaks inside the arguments are kept. Arguments of a command are parsed by the subtask that adds it.
- **Done:** table-driven tests: names, aliases, case, `@bot` suffix, whitespace and line breaks, `/` alone, unknown command, plain text containing a `/`; catalogue test: names and aliases are unique.
- **Ctx:** features/telegram-bot.md "Commands". **Deps:** P1-04a
- **Notes (done 2026-12-14):** one file, `telegram-commands/parse.ts`: `TELEGRAM_COMMANDS` (`{ name, aliases }`, lowercase, without the `/`) and `parseTelegramMessage` → `{ kind: 'command', command, argumentText }`, `{ kind: 'unknown-command', name }` (as typed, not escaped), `{ kind: 'text', text }` or `{ kind: 'empty' }`. `/pomoc` is the alias of `/help`. Every message starting with `/` and a name is a command, also `/help/start` and `/poznámka`; a `/` without a name is `text`. Also touched: features/telegram-bot.md (command table, new "Assumptions").

#### [x] P1-04b2 Router, `/start`, `/help`
- **Files:** `apps/backend/src/modules/telegram/{router.ts,router.int.test.ts}`, `apps/backend/src/main.ts`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** uses the bot token and the `TelegramClient` that P1-03b1 puts into `main.ts`. Without a token the webhook route is not registered, because the bot could not answer. `createTelegramRouter` implements `TelegramUpdateHandler` and replaces `ignoreTelegramUpdate`: it dispatches on the parser result and returns the reply as `AfterCommit`, in the language of `app_settings.locale`. `/start` and `/help` answer with the command list generated from the catalogue; an unknown command and, until P2-04, plain text get a short hint to send `/help`. Messages without text and button presses get no reply yet (P3-08d and P5-05 add the callbacks). A failed send is logged, the update stays processed.
- **Done:** integration through the webhook route with a local fake Bot API: `/help` and `/start` replies sent once to the allowed chat, in sk and en; unknown command gets the hint with its name escaped; a redelivered update sends nothing; a Bot API error leaves the update recorded and the token out of the logs.
- **Ctx:** features/telegram-bot.md "Commands", "Webhook handling", SECURITY.md §4 (webhook row and note). **Deps:** P1-04b1, P1-03b1
- **Notes (done 2026-12-20):** `createTelegramRouter({ client, chatId, readLocale })` writes nothing in the transaction; its `AfterCommit` reads `app_settings.locale` (`createLocaleReader`), sends to `TELEGRAM_ALLOWED_CHAT_ID` and throws on a failed send with the line from `describeIntegrationError`, which the webhook route logs as `telegram reply failed`. New i18n section `telegram` (`commands.<name>` = one description per catalogue command, also meant for `setMyCommands` in P1-04b3; `commandList`, `unknownCommand`, `notACommand`), sent as escaped plain text. `/start` and `/help` give the same list (`/help, /pomoc – …`). `ignoreTelegramUpdate` was removed from `update.ts` (no longer used). Also touched: `.env.example` (webhook comment), SECURITY.md §4 note, features/telegram-bot.md "Assumptions".

#### [x] P1-04b3 CLIs `telegram:whoami`, `telegram:set-webhook`
- **Files:** `apps/backend/src/integrations/telegram/{client,client.test,schemas}.ts`, `apps/backend/src/modules/telegram/{setup.ts,setup.test.ts}`, `apps/backend/src/cli.ts`, `packages/core-i18n/src/{sk,en}.ts`, `docs/DATA-SOURCES.md` §6, `docs/DEPLOYMENT.md` §6
- **Do:** verify `getUpdates`, `setWebhook` and `setMyCommands` (`BotCommand` limits, language handling) in the Bot API docs and record them, then add them to the client. `telegram:whoami` needs only the token and prints the id of the last private chat that wrote to the bot, or what to do when there is none or a webhook is already set. `telegram:set-webhook` needs the token, the secret and the chat id, and names a missing variable; it registers `{APP_ORIGIN}/api/telegram/webhook` with the parameters in "Setup" step 3 and the commands of the P1-04b1 catalogue, described in the language of `app_settings.locale`. Neither prints the token or the secret. Every later subtask that adds a command tells the owner to run `telegram:set-webhook` again.
- **Done:** tests against a local fake Bot API: exact request bodies, no updates, webhook already set, an origin that is not https refused before any call, a failed call exits with an error without the token.
- **Ctx:** features/telegram-bot.md "Setup", DATA-SOURCES.md §6. **Deps:** P1-04b2
- **Notes (done 2026-12-20):** `modules/telegram/setup.ts` holds `requireBotToken`, `requireWebhookSecret` (they name one missing variable at a time, the chat id before the secret), `findLastPrivateChat` and `setTelegramWebhook`; `cli.ts` only wires them. New client methods `getUpdates({ offset })`, `setWebhook`, `setMyCommands`; `readTelegramErrorDescription` (`schemas.ts`) adds Telegram's explanation to a failed call, also usable by b4. `whoami` asks for the newest 100 updates (`offset: -100`), prints the `.env` line with the time of the message and warns when other private chats wrote too. A webhook that is already set is recognised by HTTP 409, which the Bot API docs do not name (source in DATA-SOURCES.md §6). The CLIs write nothing to `data_source_status`. A test keeps the catalogue within the `BotCommand` limits in both languages. `core-i18n` needed no change: the descriptions exist since b2, and the CLI output is English like the other commands. Also touched: README.md (restart before `set-webhook`), features/telegram-bot.md.

#### [x] P1-04b4 Webhook status API
- **Files:** `packages/core-schemas/src/{telegram,telegram.test,index}.ts`, `apps/backend/src/integrations/telegram/{client,client.test,schemas}.ts`, `apps/backend/src/modules/telegram/{status.routes.ts,status.routes.test.ts}`, `apps/backend/src/{app,main}.ts`, `apps/backend/test/app.ts`, `apps/backend/src/plugins/auth.test.ts`, `docs/DATA-SOURCES.md` §6, `docs/ARCHITECTURE.md` §1
- **Do:** verify the `WebhookInfo` fields in the Bot API docs and record them; `getWebhookInfo` in the client; `GET /api/telegram/status` (full session) → `not-configured` | `unreachable` | the state of the webhook (registered for this app's URL, for another URL, or not at all), waiting updates, time and text of the last delivery error. It asks Telegram on demand with a 5 s limit, an exception to "reads come from DB/cache" that ARCHITECTURE.md §1 then names. The response carries neither the token, the secret nor a foreign URL.
- **Done:** tests with a fake Bot API for every state, a timeout answered with `unreachable`, 401 without a session; the route-enumeration test stays green.
- **Ctx:** features/settings-and-system.md "Settings", DATA-SOURCES.md §6. **Deps:** P1-04b2, P0-06a
- **Notes (done 2026-12-20):** `telegramStatusResponseSchema` is a union on `status` with five values: `not-configured`, `unreachable`, `registered` (`pendingUpdateCount`, `lastDeliveryError`), `other-url` and `not-registered` (`pendingUpdateCount`); their meaning and the assumptions are in features/settings-and-system.md "Telegram status". The route exists in every process with the `api` role, so a server without a bot answers `not-configured` instead of 404; `main.ts` passes the client only when the webhook route exists too. `getWebhookInfo({ timeoutMs })` in the client returns the URL (`null` = no webhook), compared with `{APP_ORIGIN}/api/telegram/webhook` after `URL` normalisation. The tests use the documented shape of `WebhookInfo`, not a recorded response (that needs the bot token). Also touched: features/settings-and-system.md.

#### [x] P1-04b5 Telegram status in Settings
- **Files:** `apps/web/src/features/telegram/**` + tests, `apps/web/src/app/settings/notifications/page.tsx` (section), `packages/core-i18n/src/{sk,en}.ts`
- **Do:** "Telegram" section on the notification settings page of P1-01c: the state in words, waiting updates and the last delivery error with its time; when the bot is not set up, which CLI command to run; loading and error states with retry like the System page (P0-12b). The test-message button belongs to P1-03b6 and goes into the same section.
- **Done:** component tests: every state shown, error state with a working retry.
- **Notes (done 2026-12-20):** `WebhookStatusView` (`webhook-status-view.tsx`, over `createLoadTelegramStatus({ api })` in `webhook-status.ts`, query key `telegramStatusQueryKey`) stands in `TelegramSection` above the test message, so `page.tsx` needed no change. Texts are in `core-i18n` `settings.notifications.telegram.webhook`, one per `status`; the section's `intro` became `testIntro` next to the test button. `not-configured` names the three variables and shows `telegram:whoami` and `telegram:set-webhook` as the full `docker compose run` line, `other-url` and `not-registered` only the second. `unreachable` has the same "Try again" button as a failed request. `Details` and `Time` come from the System page. Also touched: features/settings-and-system.md, features/notifications.md (assumption of P1-03b6).
- **Ctx:** features/settings-and-system.md "Settings". **Deps:** P1-04b4, P1-01c

---

## Phase 2 — School & inbox

### P2-01 Subjects & deadlines
P2-01a (deadlines backend) was split by the size rule into a1–a4 (proposed by autopilot 2026-12-11): the original scope (tables, notification reference, API contract, repository, routes and wiring) touches about 16 files. a4 is new: subject management in Settings (P2-01c) and the subject filter (P2-01b2) need a subjects API that no subtask owned.

#### [x] P2-01a1 School tables & `notification.deadline_id`
- **Files:** `apps/backend/src/db/schema/{school,notifications,enums,index}.ts`, migration, `packages/core-schemas/src/{deadlines,index}.ts` (enums only), `apps/backend/src/db/schema/{school,notifications}.int.test.ts`, `docs/DATA-MODEL.md`
- **Do:** `subject` and `deadline` per DATA-MODEL.md "School" (enums `subject_status`, `deadline_priority`, `deadline_status`; the last two derive from `core-schemas`). Add `notification.deadline_id` (FK ON DELETE CASCADE, index, `deadline_reminder` ⇒ NOT NULL, `num_nonnulls` check over the reference columns that exist) per DATA-MODEL.md `notification`.
- **Done:** constraint tests: `done` ⇔ `completed_at`, title length, subject `code` unique and colour format, subject FK RESTRICT, deleting a deadline cascades to its notifications, `deadline_reminder` without `deadline_id` rejected.
- **Notes (done 2026-12-13):** migration `0011_school`. `subject.status` defaults to `active` (DATA-MODEL.md assumptions). `core-schemas/deadlines.ts` holds `deadlinePriorities` / `deadlineStatuses` with their zod enums; `subject_status` stays a plain `pgEnum` until P2-01a4 moves it to the API contract. The checks on `notification` are `notification_deadline_check` and the extended `notification_reference_check` (at most one of `sport_event_id`, `deadline_id`). The planner does not pass `deadlineId` yet, so a `deadline_reminder` planned through `upsertDesired` would fail the check: P2-02b, its first user, adds it (its Files/Do updated). In `notifications.ts` the doc comment of `params` was moved back to its column.
- **Ctx:** DATA-MODEL.md "School", `notification`. **Deps:** P1-02a

#### [x] P2-01a2 Deadlines API contract & repository
- **Files:** `packages/core-schemas/src/{deadlines,deadlines.test}.ts`, `apps/backend/src/modules/deadlines/{repository.ts,repository.int.test.ts}`
- **Do:** zod schemas: create request (title 1–200 trimmed, `subjectId` nullable, `dueAt` ISO instant, priority default `medium`, notes, `reminderOffsetsDays` nullable array of 1–30 without duplicates), update request (partial, plus `status`), list query (`status`, `subjectId`), deadline response. Repository: list ("Open" sorted by `due_at`; "Done" = completed in the last 60 days, newest first; optional subject filter), get, create, update (status `done` sets `completed_at`, `open` clears it; `updated_at` set), delete; unknown `subjectId` → typed error, not a raw FK violation.
- **Done:** schema unit tests (title bounds, offsets); repository int tests (list order and 60-day window, done/reopen sets/clears `completed_at`, unknown subject, missing id).
- **Notes (done 2026-12-14):** `dueAt` in requests accepts UTC or an offset and is parsed to a `Date`; responses carry ISO 8601 UTC strings. The update request lists its members itself instead of `.partial()`, whose defaults would reset members left out of a PATCH. The list query defaults to `status=open`; notes are limited to 4000 characters (assumptions in features/deadlines.md). Also in `core-schemas/deadlines.ts`: `deadlineListResponseSchema`, `deadlineIdSchema` and `subjectIdSchema` (P2-01a4 reuses it). `create` / `update` return outcome unions (`created` / `updated`, `not-found`, `unknown-subject`) that P2-01a3 maps to status codes; `unknown-subject` comes from the FK violation, so it is race-free. The repository also accepts a transaction (P2-02b, P2-03a2); there the caller must roll back after `unknown-subject`. Also touched: `core-schemas/src/index.ts`, features/deadlines.md.
- **Ctx:** features/deadlines.md "Rules", DATA-MODEL.md "School". **Deps:** P2-01a1

#### [x] P2-01a3 Deadlines routes & wiring
- **Files:** `apps/backend/src/modules/deadlines/{routes.ts,routes.int.test.ts}`, `apps/backend/src/{app,main}.ts`, `apps/backend/test/app.ts`, `apps/backend/src/plugins/auth.test.ts`
- **Do:** `GET /api/deadlines`, `POST /api/deadlines` (201), `GET /api/deadlines/:id`, `PATCH /api/deadlines/:id`, `DELETE /api/deadlines/:id` (204); registered only with the `api` role.
- **Done:** integration CRUD + validation (400 on bad input, 404 on a missing id, 401 without a session); route-enumeration test lists the deadline routes and stays green.
- **Notes (done 2026-12-14):** errors: 404 `deadline-not-found`; a `subjectId` that does not exist → 400 `unknown-subject` (assumption in features/deadlines.md). `DELETE` removes the deadline together with its notifications (FK cascade). Nothing plans reminders yet: P2-02b hooks into create, update and the status change. Also touched: features/deadlines.md.
- **Ctx:** features/deadlines.md. **Deps:** P2-01a2, P0-06a

#### [x] P2-01a4 Subjects API
- **Files:** `packages/core-schemas/src/{subjects,subjects.test,index}.ts`, `apps/backend/src/modules/deadlines/{subjects.repository.ts,subjects.routes.ts,subjects.routes.int.test.ts}`, `apps/backend/src/{app,main}.ts`, `apps/backend/test/app.ts`, `apps/backend/src/plugins/auth.test.ts`
- **Do:** `GET /api/subjects` (active first, then archived), `POST /api/subjects` (201; `code` uppercase letters/digits, unique → 409), `PATCH /api/subjects/:id` (name, colour, code, `status` active/archived). `subjectIdSchema` already exists in `core-schemas/deadlines.ts`. No delete: deadlines reference subjects with RESTRICT, archiving hides them.
- **Done:** schema unit tests (code and colour format); integration: create, duplicate code → 409, archive, 401 without a session; route-enumeration test stays green.
- **Notes (done 2026-12-14):** `code` is 1–16 characters `A-Z0-9` and is not upper-cased by the server; `name` is trimmed, 1–100 characters; `color` is lower-case `#rrggbb` (assumptions in features/settings-and-system.md). Each group of the list is sorted by code. Errors: 409 `subject-code-taken` (the code of an archived subject counts too), 404 `subject-not-found`. An empty PATCH answers 200 with the unchanged subject. `subjectStatuses` lives in `core-schemas/subjects.ts` and `subject_status` derives from it (`db/schema/enums.ts`, no migration). `subjectIdSchema` is reused from `core-schemas/deadlines.ts` (P2-01a2). Also touched: features/settings-and-system.md.
- **Ctx:** features/settings-and-system.md "Settings" (School row), DATA-MODEL.md `subject`. **Deps:** P2-01a1, P0-06a

#### P2-01b School UI
Split on 2026-12-20 (size rule) into b1–b3: the countdown formatter, the page with its navigation entry, the list with its filters, and the form with the status change and deletion, each with tests, and their sk/en texts were ~17 files. "Deps: P2-01b" elsewhere means all three are merged.

#### [x] P2-01b1 Countdown formatter & local time
- **Files:** `packages/core-i18n/src/{format,format.test,index,sk,en}.ts`, `packages/core-domain/src/time/{zone,zone.test}.ts`, `packages/core-domain/src/index.ts`, `docs/features/deadlines.md`
- **Do:** `formatCountdown({ instant, now, locale })` per features/deadlines.md "Rules": days and hours from 1 day up ("in 2 d 4 h"), hours and minutes below ("in 3 h 20 min"), a zero second unit is left out, under a minute "now"; overdue shows only the largest unit ("overdue by 1 d"). It counts elapsed time, rounded towards zero. `Intl.RelativeTimeFormat` formats a single unit only, so the sentence and the short units come from the dictionary (correct the rule in features/deadlines.md). `localTimeOf({ instant, zone })` → `HH:mm`, the counterpart of `localDateOf`, which the edit form of b3 needs to fill in its time input.
- **Done:** table-driven unit tests: sk and en, both sides of 1 day, 1 hour and 1 minute, overdue, invalid date; `localTimeOf` in summer and winter time and on both DST changes.
- **Notes (done 2026-12-20):** `formatCountdown` lives in its own `core-i18n/src/countdown.ts` (with `countdown.test.ts`) instead of `format.ts`: it reads the dictionary, which imports `format.ts`, so it would have been an import cycle. The texts are in `countdown.*` of the dictionary; Slovak says "o 2 d 4 h" and "1 d po termíne" (assumptions in features/deadlines.md). "now" covers the last minute before and the first minute after the instant. An invalid date throws a `RangeError`. `localTimeOf` cuts off the seconds. Also touched: ADR 0008.
- **Ctx:** features/deadlines.md "Rules". **Deps:** P0-05b

#### [ ] P2-01b2 Deadline list & filters
- **Files:** `apps/web/src/features/school/{school-api.ts,school-view.tsx,school-view.test.tsx,deadline-row.tsx}`, `apps/web/src/app/school/page.tsx`, `apps/web/src/features/shell/{nav-items,nav-items.test}.ts`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** page `/school` and its navigation entry. Views "Open" and "Done" and a subject filter (all subjects, or one from `GET /api/subjects`), both sent to `GET /api/deadlines`, which already sorts. A row shows the title, the subject code chip in `subject.color`, the due date and time in Europe/Bratislava and the priority; an open one also the countdown, overdue in `accent`, a done one when it was completed. The countdown refreshes every minute while the page is open. Loading, empty and error states. Read-only.
- **Done:** component tests: switching the view and the subject asks the API for the right list, overdue is said in words as well as in colour, empty list, failed load, Slovak texts.
- **Ctx:** features/deadlines.md, DESIGN.md §2. **Deps:** P2-01b1, P2-01a3, P2-01a4, P0-07a

#### [ ] P2-01b3 Deadline form & status
- **Files:** `apps/web/src/features/school/{school-api.ts,school-view.tsx,deadline-row.tsx,deadline-form.tsx,deadline-form.test.tsx,deadline-row.test.tsx}`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** one form to add and to edit a deadline: title, subject (optional, active ones; a deadline that already has an archived subject keeps it as an option), due date and time (default 23:59, read in Europe/Bratislava with `toUtcInstant`), priority (default medium), notes. Checked with the request schemas of `core-schemas` before it is sent. A row gets mark done / re-open, edit, and delete with an inline confirmation. Every change reloads the lists. The per-deadline reminder offsets are P2-02c.
- **Done:** component tests: create with the defaults, edit fills in the local date and time and sends only what changed, title and date validation, archived subjects not offered, mark done and re-open, delete only after confirmation, a refused save keeps the input.
- **Ctx:** features/deadlines.md. **Deps:** P2-01b2

#### [ ] P2-01c Subjects in settings
- **Files:** `apps/web/src/features/school/settings/**`
- **Done:** component test: an archived subject is hidden from the deadline form.
- **Ctx:** features/settings-and-system.md "Settings" (School row), DESIGN.md §2 (Subject colours). **Deps:** P2-01b3

### P2-02 Deadline reminders
#### [x] P2-02a Reminder rules
- **Files:** `packages/core-domain/src/reminders/**`
- **Done:** unit tests: offsets, past skip, DST, override, empty array.
- **Ctx:** features/deadlines.md "Rules", "Edge cases". **Deps:** P0-05b

#### P2-02b Reminder planner wiring
Split on 2026-12-20 (size rule) into b1–b3 (proposed by autopilot): the notes of P1-02d and P1-03b2 make the subtask that plans a type add its renderer too, and no subtask wrote the `deadline_reminder` texts. Texts, rendering in the dispatcher (which has to load the deadline), the planner, the hooks into create, update and the inbox conversion, and their tests were about 20 files. Order b1 → b2 → b3, so no planned reminder ever fails with `No renderer for "deadline_reminder"`. "Deps: P2-02b" elsewhere means all three are merged.

#### [ ] P2-02b1 Deadline reminder texts
- **Files:** `packages/core-domain/src/notifications/render/{deadline,deadline.test}.ts`, `packages/core-domain/src/index.ts`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** pure `renderDeadlineReminder({ deadline: { title, dueAt, subjectCode }, locale, zone, now })` → `{ title, body, path }`, the same text for Web Push and Telegram, as `renderSystemNotification` does. Text per features/deadlines.md "Rules" ("📚 [PRPR] Zadanie 3 — o 3 dni (pi 28. 11. 23:59)"): the subject code in brackets only when the deadline has a subject, the time left counted from `now` (the send time, which quiet hours may delay, so not from `params.offsetDays`), the due weekday, date and time in `zone`. The push opens `/school`. Record the exact wording (whole days or `formatCountdown` of P2-01b1) under the assumptions of features/deadlines.md.
- **Done:** table-driven tests: sk and en, with and without a subject, due in 3 days, tomorrow and later today, a DST change between `now` and `dueAt`.
- **Ctx:** features/deadlines.md "Rules", features/notifications.md "Rules". **Deps:** P2-01b1, P1-03b2

#### [ ] P2-02b2 Deadline reminders in the dispatcher
- **Files:** `apps/backend/src/modules/notifications/{render,render.test,dispatcher,dispatcher.int.test}.ts`, `apps/backend/src/main.ts`
- **Do:** `DispatchedNotification` carries `deadlineId` next to `sportEventId`. The `deadline_reminder` case loads the deadline with its subject code at send time and renders it with `renderDeadlineReminder`, so the renderer needs the database: `render.ts` exports a factory over `db`, which `main.ts` passes to the dispatcher. `webPush.appBadge` = the number of open deadlines due within 3 days (features/notifications.md "Rules"). Decide what a reminder of a deadline that is already done does (the planner of b3 cancels those, so only a race reaches it) and record it under the assumptions of features/notifications.md.
- **Done:** integration (a `deadline_reminder` row inserted directly): sent through both channels with the deadline's title, subject code and due time in sk; the badge count; the done case as decided.
- **Ctx:** ARCHITECTURE.md §5, features/notifications.md "Rules", P1-02d and P1-03b2 notes. **Deps:** P2-02b1

#### [ ] P2-02b3 Reminder planner wiring
- **Files:** `apps/backend/src/modules/deadlines/{reminders.planner,reminders.planner.int.test,repository}.ts`, `apps/backend/src/modules/notifications/{planner,repository,planner.test,planner.int.test}.ts` (`deadlineId`), `apps/backend/src/modules/inbox/repository.ts` (conversion)
- **Do:** plan `deadline:{id}:{offsetDays}` reminders with `upsertDesired` (scope `deadline:{id}`) from `planDeadlineReminders` of `core-domain`, with `timezone`, `deadline_reminder_offsets_days` and `deadline_reminder_time` read from `app_settings`; a deadline that is done has no desired reminders. Add `deadlineId` to `DesiredNotification` and the planned values like `sportEventId` (required by `notification_deadline_check`). Creating a deadline and every update (due date, offsets, status) plan in the same transaction as the write, and so does a deadline created by converting an inbox item (P2-03a2). Export the planning of one deadline: P2-02c re-plans every open deadline with it when the defaults change.
- **Done:** integration: create plans, update reschedules, done cancels, reopen re-plans, the inbox conversion plans, a write that fails (`unknown-subject`) plans nothing.
- **Ctx:** ARCHITECTURE.md §5, features/deadlines.md "Rules". **Deps:** P2-02b2, P2-02a, P2-01a3, P2-03a2, P1-02c

#### [ ] P2-02c Reminder settings UI
- **Files:** settings defaults + per-deadline override in `apps/web/src/features/school/**`
- **Done:** component test of the override form.
- **Ctx:** features/deadlines.md. **Deps:** P2-02b, P2-01b3

### P2-03 Inbox
P2-03a (inbox backend) was split on 2026-12-14 (size rule) into a1–a3: the table with its migration, the link detection, the API contract, the repository and the routes with their wiring, each with tests, were ~20 files.

#### [x] P2-03a1 Inbox table
- **Files:** `apps/backend/src/db/schema/{inbox,enums,index}.ts`, migration, `packages/core-schemas/src/{inbox,index}.ts` (enums only), `apps/backend/src/db/schema/inbox.int.test.ts`, `docs/DATA-MODEL.md`
- **Do:** `inbox_item` per DATA-MODEL.md "Inbox"; enums `capture_source` and `inbox_status` derive from `core-schemas`. Without `converted_transaction_id`: `budget_transaction` does not exist yet, so P5-01b adds the column, its FK and the `num_nonnulls` check.
- **Done:** constraint tests: body length bounds, `url` without `http(s)://` rejected, `open` ⇔ `triaged_at` NULL, deleting the target deadline keeps the item `converted` with a NULL reference.
- **Notes (done 2026-12-20):** migration `0016_inbox`. `core-schemas/inbox.ts` holds `captureSources` / `inboxStatuses` with their zod enums. `inbox_item_converted_check` (only a `converted` item references a deadline) replaces a planned check that `inbox_item_triaged_at_check` already implies (DATA-MODEL.md assumptions); P5-01b extends it to `converted_transaction_id` (its Files updated).
- **Ctx:** DATA-MODEL.md "Inbox". **Deps:** P2-01a1

#### [x] P2-03a2 Link detection, API contract & repository
- **Files:** `packages/core-domain/src/inbox/**`, `packages/core-domain/src/index.ts`, `packages/core-schemas/src/{inbox,inbox.test,index}.ts`, `apps/backend/src/modules/inbox/{repository.ts,repository.int.test.ts}`
- **Do:** pure `extractFirstUrl(body)` → the first `http(s)` URL or `null`; the result always satisfies the `url` check of the table (lower-case scheme). Schemas: create request (`body` trimmed, 1–4000), list query (`open` by default, or `history`), item response, conversion response. Repository: list (open: newest first; history: archived and converted in the last 90 days by `triaged_at`, newest first), create (`source` comes from the caller, `url` is extracted from the body), archive, delete, convert to a deadline. Conversion locks the item, creates the deadline with `createDeadlineRepository(tx)` and marks the item `converted` in one transaction; `unknown-subject` rolls back. Outcome unions for a missing item and an item that is no longer open, as in the deadline repository. `create` also runs on a caller's transaction (P2-04 stores a note together with its Telegram update).
- **Done:** table-driven URL tests (no URL, one, several → first, other schemes ignored, upper-case scheme, trailing punctuation); repository int tests: list order and 90-day window, archive, delete, a failing deadline insert leaves the item open and no deadline behind, two parallel conversions create one deadline.
- **Notes (done 2026-12-20):** `extractFirstUrl` is in `core-domain/inbox/links.ts`; where a link ends is an assumption in features/inbox.md. The list query is `view=open|history`. The conversion request is `deadlineCreateRequestSchema`, so the inbox adds only `inboxConversionResponseSchema` (`item`, `deadline`). `archive` returns `archived` / `not-found` / `not-open`, `convertToDeadline` returns `converted` / `not-found` / `not-open` / `unknown-subject`; P2-03a3 maps them to status codes. On a caller's transaction the conversion runs in a savepoint, so the caller may continue after `unknown-subject`. The repository does not check the body length: a Telegram text can have 4096 characters, so P2-04 must parse it with `inboxItemCreateRequestSchema` first. Also touched: features/inbox.md.
- **Ctx:** features/inbox.md "Rules", "Edge cases", DATA-MODEL.md "Inbox". **Deps:** P2-03a1, P2-01a2

#### [ ] P2-03a3 Inbox routes & wiring
- **Files:** `apps/backend/src/modules/inbox/{routes.ts,routes.int.test.ts}`, `apps/backend/src/{app,main}.ts`, `apps/backend/test/app.ts`, `apps/backend/src/plugins/auth.test.ts`
- **Do:** `GET /api/inbox`, `POST /api/inbox` (201, `source` is always `app`), `POST /api/inbox/:id/archive`, `POST /api/inbox/:id/convert-to-deadline` (body = the deadline create request; answers with the item and the deadline), `DELETE /api/inbox/:id` (204); registered only with the `api` role. Errors: 404 for a missing item, 409 for archiving or converting an item that is no longer open, 400 `unknown-subject` as in the deadlines API.
- **Done:** integration: capture, list, archive, convert, delete; 400 / 404 / 409 cases; 401 without a session; route-enumeration test lists the inbox routes and stays green.
- **Ctx:** features/inbox.md. **Deps:** P2-03a2, P2-01a3, P0-06a

#### [ ] P2-03b Inbox UI
- **Files:** `apps/web/src/features/inbox/**` (global "+" capture, list, triage → deadline / archive / delete, history)
- **Done:** component tests: capture appears in the list; triage actions.
- **Ctx:** features/inbox.md. **Deps:** P2-03a3, P0-07a

### P2-04 Telegram capture & school commands
#### [ ] P2-04 `/note`, plain text, `/deadlines`
- **Files:** `packages/core-domain/src/telegram-commands/**`, `apps/backend/src/modules/telegram/commands/**`
- **Done:** parser tests (sk/en aliases); integration: note created once per update; replies localised.
- **Ctx:** features/telegram-bot.md "Commands". **Deps:** P1-04b2, P2-03a2

---

## Phase 3 — Sports core

### P3-01 football-data integration & fixtures sync
#### [x] P3-01a Sports tables & seeds
- **Files:** `apps/backend/src/db/schema/{sports,notifications}.ts`, migration, seeds (competitions PL, PD, CL)
- **Do:** `competition`, `team`, `sport_event`, `football_match`; add `notification.sport_event_id` (FK ON DELETE CASCADE, index, per-type reference check, `num_nonnulls` check) per DATA-MODEL.md `notification`. Reuse the `sport` and `f1_session_type` enums from P1-02a.
- **Done:** constraint tests (unique `(provider, external_id)`, one headline per matchday).
- **Notes (done 2026-12-11):** migrations `0008_sports` (enums `event_kind`, `event_status`, `big_match_reason`, the four tables, `notification.sport_event_id` with its FK, index, `notification_reference_check` = `num_nonnulls(sport_event_id) <= 1` and `notification_sport_event_check` for the four sport types) and the custom `0009_seed_competitions` (PL / PD / CL with `provider = 'football_data'` and football-data ids 2021 / 2014 / 2001, verified in the provider's lookup tables and recorded in DATA-SOURCES.md §2, all `followed`). The new enums stay backend-only until the sports API contract (P3-06a) needs them. `provider` uses `data_source` values; `football_match.score_duration` is checked against `REGULAR` / `EXTRA_TIME` / `PENALTY_SHOOTOUT` (both recorded in DATA-MODEL.md assumptions). Also touched: `db/schema/{enums,index}.ts`, `db/schema/notifications.int.test.ts` (sport-event reference tests), DATA-MODEL.md, DATA-SOURCES.md §2.
- **Ctx:** DATA-MODEL.md "Sports" (`competition` … `football_match`), `notification`. **Deps:** P0-04c, P1-02a

#### [x] P3-01b football-data client & mapper (recorded fixtures)
- **Files:** `apps/backend/src/integrations/football-data/{client.ts,schemas.ts,mapper.ts,__fixtures__/*}`, `apps/backend/src/integrations/http/fetch-json.ts` (quota headers), `docs/DATA-SOURCES.md` §2
- **Do:** record real responses (token: `FOOTBALL_DATA_API_TOKEN` from the local `.env`); status mapping; limiter ≤ 8 req/min honouring the quota headers; confirm team ids 64/81; record field semantics (`SCHEDULED` vs `TIMED`).
- **Done:** mapper unit tests on the fixtures.
- **Notes (done 2026-12-20):** `createFootballDataClient({ fetchJson, limiter, token })` → `fetchCompetitionMatches({ competition, from, to })`, `fetchAllMatches({ from, to })` (≤ 10 days) and `fetchCompetitionTeams({ competition })`; days are `YYYY-MM-DD` with both ends included. Create one `createFootballDataLimiter()` per process. `fetchJson` got the optional `readQuotaPauseSeconds(headers)`. Field semantics that differ from the docs are in DATA-SOURCES.md §2. Nothing is wired yet and `FOOTBALL_DATA_API_TOKEN` is not in `config.ts`: P3-01c does both.
- **Ctx:** DATA-SOURCES.md §2. **Deps:** P0-09c

#### [x] P3-01c Fixtures sync job
- **Files:** `apps/backend/src/modules/football/{sync.job.ts,repository.ts}`, `config.ts` + `compose.yaml` (`FOOTBALL_DATA_API_TOKEN`), wiring, tests; `db/schema/sports.ts` + migration if the decisions below need it
- **Do:** idempotent upserts by `(provider, external_id)`; `is_followed` for favourites; teams refreshed weekly. Decide first (found in P3-01b): `sport_event` cannot store `isKickoffTimeKnown: false` (a placeholder at midnight UTC must not trigger a kickoff reminder); `football_match` has no columns for `score.penalties`; `team.tla char(3)` pads the two-letter `FK`; a match already finished at the first sync needs a `finished_at`, which the source does not have.
- **Done:** integration: sync twice → no duplicates; kickoff time change updates the row.
- **Notes (done 2026-12-20):** decisions: migration `0017_football_sync_columns` adds `sport_event.is_start_time_known` (default `true`; `false` for `SCHEDULED` matches, whose `starts_at` is midnight UTC: planners, the calendar and iCal must not use that time), `football_match.home_penalties` / `away_penalties` (checked: both or neither, only after a shootout) and turns `team.tla` into `varchar(3)`; a match already finished when first stored gets `finished_at` = min(kickoff + 3 h, sync time), a match seen finishing gets the sync time (DATA-MODEL.md "Sports" assumptions). `createFootballSyncJobs({ db, footballData, clock, log })` returns two jobs, none without `FOOTBALL_DATA_API_TOKEN`: `football.sync-fixtures` (daily 04:00 UTC, −7 … +60 days, one transaction per competition) and the new `football.sync-teams` (Mondays 03:50 UTC, added to `jobs/registry.ts` and ARCHITECTURE.md §4). `createFootballRepository(db | tx)` (`findCompetitionId`, `upsertTeams`, `upsertMatches`, `postponeUnlisted`) only writes rows that changed and is meant for P3-02b too. Favourites are set when a team is first stored (64, 81) and kept afterwards; a big match stays followed. A `scheduled` match missing from its period becomes `postponed` until listed again (DATA-SOURCES.md §2). Big-match flags are not computed here (P6-02b). The token is validated as printable ASCII, because it goes into a header. Also touched: `config.test.ts`, `db/schema/sports.int.test.ts`, `.env.example`, `main.ts`, DATA-MODEL.md, DATA-SOURCES.md §2, ARCHITECTURE.md §4.
- **Ctx:** features/football.md "Favourites & followed events", "Sync & polling". **Deps:** P3-01a, P3-01b

### P3-02 Football live polling & results
#### [x] P3-02a Polling window rule
- **Files:** `packages/core-domain/src/football/polling.ts`
- **Done:** unit tests of the window logic.
- **Notes (done 2026-12-11):** two exports: `matchdayPollingCadence({ now, matches })` → `{ kind: 'idle' } | { kind: 'poll', everyMinutes: 5 | 15 }` and the self-gating check `isMatchdayPollDue({ now, matches, lastPolledAt })` for P3-02b (polls once per epoch-aligned interval slot, so tick jitter never skips a poll). Matches carry our `event_status` (`EventStatus` type, local to `core-domain` until a shared one exists); `finished`, `postponed` and `cancelled` leave the window. Also touched `core-domain/src/index.ts` (exports) and `polling.test.ts`. Assumptions in DATA-SOURCES.md §2.
- **Ctx:** DATA-SOURCES.md §2 (Matchday polling row). **Deps:** P0-05b

#### [ ] P3-02b `football.poll-live` job
- **Files:** `apps/backend/src/modules/football/poll-live.job.ts`, tests
- **Do:** self-gating; sets `finished_at` on first `FINISHED`/`AWARDED`; emits a result domain event.
- **Done:** integration with fake provider responses TIMED → IN_PLAY → FINISHED.
- **Ctx:** features/football.md "Sync & polling". **Deps:** P3-02a, P3-01c

### P3-03 F1 schedule sync (Jolpica)
#### [x] P3-03a F1 tables
- **Files:** `apps/backend/src/db/schema/f1.ts`, migration
- **Do:** `f1_circuit`, `f1_weekend`, `f1_session`, `f1_driver`, `f1_constructor`, `f1_session_result`.
- **Done:** constraint tests.
- **Notes (done 2026-12-14):** migration `0012_f1` creates the six tables; `f1_circuit_outline` stays with P7-04b2 and the standings tables with Phase 7. Numeric columns are read as numbers (`mode: 'number'`). The F1 `competition` row is not seeded: it arrives with the F1 sync (P3-03c, DATA-MODEL.md "Sports" assumptions). For P3-04b: replace the results of a session by delete + insert in one transaction, because swapped positions break a row-by-row upsert (DATA-MODEL.md "F1" assumptions). Also touched: `db/schema/index.ts`, `db/schema/f1.int.test.ts`, DATA-MODEL.md.
- **Ctx:** DATA-MODEL.md "F1". **Deps:** P3-01a

#### [x] P3-03b Jolpica client & mapper
- **Files:** `apps/backend/src/integrations/jolpica/**` incl. sprint + normal weekend fixtures
- **Do:** custom User-Agent; limiter ≤ 2 req/s and ≤ 400/h; sprint vs normal weekend mapping; session `ends_at` estimates.
- **Done:** mapper tests on both fixtures.
- **Notes (done 2026-12-11):** `createJolpicaClient({ fetchJson, limiter, baseUrl? })` → `fetchSeasonSchedule({ season, signal? })` → `IntegrationResult<ScheduledWeekend[]>` (`GET /{season}/races/?limit=100`; a season outside 1950–9999 throws `RangeError`, a caller bug). `ScheduledWeekend` = season, round, name, circuit (the `f1_circuit` fields except `length_km`), `isSprint`, sessions `{ type, startsAt, endsAt }` sorted by start. `createJolpicaLimiter()` (≤ 2 per second, ≤ 380 per hour); the User-Agent is the shared `projectu-dashboard` set by `fetchJson`. Fixtures are real responses: the whole 2026 schedule (normal weekend round 1, sprint weekend round 2, all 23 rounds checked) and the still empty 2027 schedule, instead of two single-weekend files (no per-round schedule endpoint is listed). Sessions without a published time are left out (assumption in DATA-SOURCES.md §3). Not wired in `main.ts` and no `api_cache` yet: P3-03c registers the job and creates the client and limiter there. Files: `client.ts`, `schemas.ts`, `mapper.ts`, tests (`client-limiter.test.ts` is separate because fake timers would also run fetch's pool timers).
- **Ctx:** DATA-SOURCES.md §3. **Deps:** P0-09c

#### [x] P3-03c F1 schedule sync job
- **Files:** `apps/backend/src/modules/f1/{sync.job,schedule.repository}.ts`, tests, `apps/backend/src/main.ts` (registers the job)
- **Done:** idempotent re-sync integration test; all sessions followed.
- **Notes (done 2026-12-14):** `createF1ScheduleSyncJob({ db, jolpica, clock, log })`, daily 04:20 UTC, season = UTC year of `now`, everything in one transaction. `sport_event.external_id` = `{season}/{round}/{session type}`; the F1 `competition` row (`jolpica` / `f1`, code `F1`) is created by the first sync. The upsert writes only sessions whose time changed or that were cancelled / postponed, keeps `live` and never touches `finished` ones. A session missing from a listed weekend becomes `cancelled`. Jolpica drops a cancelled Grand Prix and renumbers the rounds after it, so a stored weekend whose round is gone or has another circuit is deleted with its events and planned notifications and the new one inserted, unless one of its sessions has finished; event ids of later rounds change then, so P3-08c plans again after every sync. An empty calendar changes nothing; a failed call fails the run, and pg-boss retries it. The schedule is not written to `api_cache` (the tables are the last good data). `main.ts` creates the one Jolpica client and limiter over the shared `fetchJson` (added by P1-03b1), which P3-04b reuses. `f1_circuit.length_km` stays NULL (P7-04c reads `circuit-facts.ts`). Checked once against the real API: 23 weekends, 115 sessions. Also touched: features/f1.md "Edge cases" and "Assumptions", DATA-SOURCES.md §3, DATA-MODEL.md "Sports" assumptions.
- **Ctx:** features/f1.md §1. **Deps:** P3-03a, P3-03b

### P3-04 F1 session results
#### [x] P3-04a OpenF1 sessions & session_result
- **Files:** `apps/backend/src/integrations/openf1/**` (sessions, session_result only), `apps/backend/src/integrations/http/fetch-json.ts` (+ test: `404` as empty result)
- **Done:** `session_key` mapping unit tests on recorded fixtures.
- **Notes (done 2026-12-11):** `createOpenF1Client({ fetchJson, limiter, baseUrl? })` → `fetchSessions({ year })` (`GET /sessions?year=YYYY`, the whole season; years before 2023 throw `RangeError`) → tracked `OpenF1Session[]` (`sessionKey, meetingKey, type, startsAt, endsAt, isCancelled`; testing days left out) and `fetchSessionResult({ sessionKey })` → `OpenF1ResultRow[]` (`driverNumber, position | null, retirement none/dnf/dns/dsq, laps, points | null, timing` overall or Q1–Q3 segments, gap in seconds or laps), classified drivers first. `findOpenF1Session({ sessions, type, startsAt })`: same type, not cancelled, closest start within 24 h. It does not use `country_name` (the plan's `&country_name=…` filter was dropped): OpenF1 and Jolpica name countries differently and the 2026 Miami race start differs by 3 h (DATA-SOURCES.md §4). `createOpenF1Limiter()` (≤ 2 per second, ≤ 27 per minute). OpenF1 answers an empty result with `404 {"detail":"No results found."}`, so `fetchJson` got an optional `notFoundSchema`: a `404` whose body it accepts is a success; *Files* were extended for it. Fixtures are real responses: the 2026 sessions and the session results of the 2026 Abu Dhabi race, Singapore qualifying (`position: "RT"`) and Miami sprint (DSQ, DNS); all 114 published 2026 session results were checked against the schema. Not wired in `main.ts`, no `api_cache` yet: P3-04b creates the client and limiter. `F1SessionType` is declared in `mapper.ts` like in the Jolpica mapper (P3-03b, not merged yet). Also touched: DATA-SOURCES.md §4 (observed fields, empty-result 404, mapping rule, limiter), features/f1.md "Edge cases" (mapping rule).
- **Ctx:** DATA-SOURCES.md §4. **Deps:** P0-09c

#### P3-04b `f1.poll-results` job
Split on 2026-12-20 (size rule) into b1–b4: the Jolpica calls with recorded fixtures, the mapping of an OpenF1 result to our drivers and teams, the storage with a migration, and the job with its polling rule, each with tests, were ~18 files. "Deps: P3-04b" elsewhere means all four are merged. Facts checked against the real APIs on 2026-12-20 that shape the split:
- Jolpica has results for races, sprints and qualifying only. Practice and sprint qualifying exist only at OpenF1, so its result is the final one there.
- OpenF1 identifies a driver by number and three-letter code and a team by name, while `f1_driver` and `f1_constructor` need Jolpica's ids and nationality. The season lists of Jolpica (`/{season}/drivers/`, `/{season}/constructors/`) also contain the reserve drivers of practice sessions.
- Nothing in the tables says whether a stored result is OpenF1's or Jolpica's, so the job could not tell when to stop polling: b3 adds a column for it.

#### [ ] P3-04b1 Jolpica results & season lists
- **Files:** `apps/backend/src/integrations/jolpica/{client,schemas,mapper}.ts` + their tests, recorded fixtures, `docs/DATA-SOURCES.md` §3
- **Do:** `fetchRaceResult`, `fetchSprintResult` and `fetchQualifyingResult` (`GET /{season}/{round}/results/`, `/sprint/`, `/qualifying/`), and `fetchSeasonDrivers` / `fetchSeasonConstructors` (`GET /{season}/drivers/`, `/{season}/constructors/`), all with `limit=100` and a check for a cut-off page. No result yet = `200` with `Races: []` → empty list. Result rows carry the driver and constructor with every column of `f1_driver` / `f1_constructor` plus position, grid, points, status, laps, time text and Q1–Q3. `position` is a number for every driver, so "not classified" comes from a `positionText` that is not a number (`R`, `W`). For status `Lapped`, `Time.time` is not the gap to the winner (2026 Australia: a driver one lap down has `+4.593`): show the laps behind the winner instead, as `+1 LAP` / `+N LAPS`. `permanentNumber` is missing for some drivers (2026: Aron, Herta); qualifying rows miss `Q2` / `Q3` of eliminated drivers.
- **Done:** schema, mapper and client tests on real responses: a race with lapped, retired and not started drivers (2026 round 1), a sprint with a disqualified driver (2026 Miami), a qualifying, both season lists, an empty result; invalid season or round refused without a request.
- **Ctx:** DATA-SOURCES.md §3, DATA-MODEL.md "F1". **Deps:** P3-03b

#### [ ] P3-04b2 OpenF1 result as our classification
- **Files:** `apps/backend/src/modules/f1/{openf1-classification,openf1-classification.test}.ts`, `docs/DATA-SOURCES.md` §4
- **Do:** pure function from `OpenF1ResultRow[]`, `OpenF1Driver[]` and the season lists of b1 to the same row type as b1. Drivers match by three-letter code, **not** by number: in 2026 all 125 sessions matched by code, while the numbers of reserve drivers differed (Aron 97 and 61, Vandoorne 35 and 2). Teams match by name, with a small table for the names that differ (`Red Bull Racing` → `red_bull`, `Racing Bulls` → `rb`, `Alpine` → `alpine`, `Cadillac` → `cadillac`). A row without a match is left out and returned separately, so that the job can log it. Times in seconds become the text formats of Jolpica (`1:23:06.801`, `+2.974`, `1:18.518`; practice: the fastest lap), retirement flags become its status words, missing points become 0, grid stays NULL.
- **Done:** table-driven tests: race, sprint, practice and qualifying rows, lapped driver, DNF / DNS / DSQ, reserve driver with another number, unknown driver and unknown team, rounding at a full minute.
- **Ctx:** DATA-SOURCES.md §4, DATA-MODEL.md "F1". **Deps:** P3-04a, P3-04b1

#### [ ] P3-04b3 F1 result storage
- **Files:** `apps/backend/src/db/schema/f1.ts`, migration, `apps/backend/src/db/schema/f1.int.test.ts`, `apps/backend/src/modules/f1/{results.repository,results.repository.int.test}.ts`, `docs/DATA-MODEL.md`
- **Do:** new column `f1_session.final_result_at timestamptz NULL` (NULL = no result yet, or only the fast one from OpenF1). Repository: list the sessions to poll (ended, not cancelled or postponed, `final_result_at` NULL, ended at most 12 h ago) with season, round, type and OpenF1 key; store the OpenF1 key; store a result in one transaction: upsert drivers and constructors, replace the rows by delete + insert (P3-03a Notes), set `final_result_at` when the result is final, and on the first result only set `status = 'finished'` and `finished_at = now`. The answer says whether this call finished the session. Lock the session row, so that two runs cannot both finish it. A fast result never replaces a final one, and an empty result is refused.
- **Done:** int tests: fast then final result → rows replaced, `finished_at` unchanged, finished reported once; final first, then fast → ignored; two drivers swapping positions; two concurrent calls finish once; a session cancelled, already final or over 12 h old is not listed.
- **Assumption:** `finished_at` is the time of the run that stored the first result (≥ 35 min after the estimated end), not the estimated end: no source gives the real one, and a red-flagged race ends late. The 24 h auto-reveal counts from it, so it can only reveal later, never earlier. `ends_at` keeps its estimate.
- **Ctx:** DATA-MODEL.md "F1", "Sports". **Deps:** P3-03c, P3-04b1

#### [ ] P3-04b4 `f1.poll-results` job
- **Files:** `packages/core-domain/src/f1/{result-polling,result-polling.test}.ts`, `packages/core-domain/src/index.ts`, `apps/backend/src/modules/f1/{poll-results.job,poll-results.job.int.test}.ts`, `apps/backend/src/main.ts`, `docs/features/f1.md` §2
- **Do:** every 10 min. A pure rule decides per session which source to ask: OpenF1 on every run from 35 min after the end until a first result is stored; Jolpica every 30 min in the same window until the final one, for race, sprint and qualifying; nothing after 12 h. With no session in the window no request is sent. OpenF1: map the session once (`findOpenF1Session`; no match is logged), then `fetchSessionResult`, `fetchDrivers` and the season lists → b2 → store as fast result, as final for practice and sprint qualifying. Jolpica: store as final. A failed source or session is logged and does not stop the others. "Result event emitted once": the option `onSessionFinished({ eventId })` is called in the transaction that finishes the session; P3-08c passes the planner there. `main.ts` creates the one OpenF1 client with its limiter and cache and registers the job.
- **Done:** table tests of the rule (34 / 35 min, 30 min slots, 12 h, session types); integration with local fake providers: OpenF1 first, then Jolpica → one finished transition, one `onSessionFinished` call, canonical points stored; OpenF1 down → Jolpica alone finishes it; practice is final after OpenF1; a run outside every window sends no request.
- **Assumption:** results of sessions that ended more than 12 h ago are not fetched later (server down, or the season before the first deploy). Phase 7 needs whole seasons and has to plan its own backfill.
- **Ctx:** features/f1.md §2, DATA-SOURCES.md §3–4. **Deps:** P3-04b2, P3-04b3

### P3-05 Spoiler mode
#### [x] P3-05a Spoiler rule
- **Files:** `packages/core-domain/src/spoiler/**`
- **Done:** table-driven tests (followed/unfollowed, watched, 24 h from finish, spoiler off, not finished).
- **Notes (done 2026-12-11):** `resolveResultVisibility({ event: { isFollowed, finishedAt }, spoilerEnabledForSport, watchedAt, now, autoRevealHours })` → `visible` | `hidden { revealsAt }` | `not-finished`, the signature of ARCHITECTURE.md §6; "finished" means `finishedAt !== null`. `revealsAt = finishedAt + autoRevealHours` in absolute hours, visible from that instant on. `DEFAULT_AUTO_REVEAL_HOURS = 24`. Throws `RangeError` for `autoRevealHours` that is not a whole number ≥ 1 or an invalid `now` / `finishedAt`. The "result unavailable" edge case (no `finished_at` 24 h after `ends_at`) stays with the read endpoints (P3-05c). Also touched: `packages/core-domain/src/index.ts` (exports), features/spoiler-mode.md "Assumptions".
- **Ctx:** features/spoiler-mode.md "Rule", ARCHITECTURE.md §6. **Deps:** P0-05b

#### [x] P3-05b Spoiler settings & watch API
- **Files:** schema `spoiler_setting`, `event_watch`, migration, `apps/backend/src/modules/sports/{spoiler.routes.ts,spoiler.service.ts}`, tests
- **Done:** integration: watch/unwatch idempotent; settings validated.
- **Notes (done 2026-12-14):** routes `GET` / `PATCH /api/sports/spoiler-settings` (switch per sport plus `spoiler_auto_reveal_hours`, 1–720) and `PUT` / `DELETE /api/sports/events/:id/watch` (204); behaviour in features/spoiler-mode.md "API". Migrations `0013_spoilers` (both tables) and the custom `0014_seed_spoiler_settings` (both sports on). `createSpoilerService({ db, clock })` has `readSettings`, `updateSettings`, `markWatched` (`watched` / `event-not-found`) and `unmarkWatched`; it also accepts a transaction, and an unknown event does not abort it, so the Telegram callback (P3-08d) can reuse it. P3-05c joins `event_watch` in its own query. The contract starts `core-schemas/sports.ts` (`sports`, `sportSchema`, `sportEventIdSchema`, the settings schemas), which P3-06a extends; the `sport` enum now takes its values from there (no migration). The `buildApp` option is `spoilers`. No UI yet: no subtask covers the Sports settings section. Also touched: `db/schema/{enums,index}.ts`, `core-schemas/src/{index,sports.test}.ts`, `apps/backend/src/{app,main}.ts`, `apps/backend/test/app.ts`, `plugins/auth.test.ts`, features/spoiler-mode.md.
- **Ctx:** DATA-MODEL.md "Spoilers". **Deps:** P3-05a, P3-01a

#### [ ] P3-05c Redaction in sports read endpoints
- **Files:** `apps/backend/src/modules/sports/{read.service.ts,redact.ts}`, match / F1 result endpoints, tests
- **Done:** integration: hidden result absent from JSON; watch reveals; auto-reveal after 24 h with an injected clock.
- **Ctx:** features/spoiler-mode.md "Where it applies". **Deps:** P3-05b, P3-02b, P3-04b

### P3-06 Unified calendar
#### [ ] P3-06a Events endpoint
- **Files:** `apps/backend/src/modules/sports/events.routes.ts`, `packages/core-schemas/src/sports.ts`, tests
- **Do:** filters + keyset pagination, redaction applied.
- **Done:** integration (filters, pagination, redaction).
- **Ctx:** features/sports-calendar.md. **Deps:** P3-05c

#### [ ] P3-06b Calendar UI
- **Files:** `apps/web/src/features/calendar/**`, `apps/web/src/app/calendar/**`
- **Done:** local-day grouping across DST unit tests; component test of filters.
- **Ctx:** features/sports-calendar.md. **Deps:** P3-06a, P0-07a

### P3-07 iCal feeds
#### [x] P3-07a RFC 5545 writer
- **Files:** `apps/backend/src/modules/ical/writer.ts`, tests
- **Done:** folding at 75 octets incl. multi-byte chars, escaping, CRLF, stable UIDs.
- **Ctx:** features/ical-feed.md "Rules". **Deps:** P0-01d
- **Notes (done 2026-12-11):** pure `writeIcalCalendar({ name, domain, events })` plus the exported helpers `foldIcalLine`, `escapeIcalText`, `formatIcalDateTime`, `icalUid`; it reads no clock. Event kinds (the `UID` prefix) are `sport` and `deadline`, after the source tables, so a UID is `sport-<uuid>@<domain>`. `DTSTAMP` equals `LAST-MODIFIED` (RFC 5545 §3.8.7.2 without `METHOD`: the last revision), which makes the output deterministic for the same data. Folding splits between code points only; escaping turns CRLF/CR/LF into `\n` and drops other control characters (not allowed in TEXT); `DTEND` is left out when the end is not after the start; dates outside years 1–9999 throw `RangeError`. Tests use a hand-written strict reader (CRLF, ≤ 75 octets per physical line, unfolding, nesting, required properties) instead of a parser dependency, plus a byte-exact known-good fixture inlined in the test (an `.ics` file would lose its CRLF to `.gitattributes`). Also touched: features/ical-feed.md (assumptions).

#### [ ] P3-07b Feed endpoints & token rotation
- **Files:** schema `ical_feed_token`, migration, `apps/backend/src/modules/ical/{routes.ts,service.ts}`, Caddyfile log filter, tests
- **Do:** sports + school feeds, hashed tokens, rotation with step-up, `last_accessed_at`. A rotation sends the security alert `ical_token_rotated` (new `SecurityAlert` kind, P1-03b4).
- **Done:** integration: no score in the feed; rotation → old token 404; public allowlist unchanged except the feed route.
- **Ctx:** features/ical-feed.md, SECURITY.md §2 (I1). **Deps:** P3-07a, P3-06a, P2-01a2, P0-06e, P1-03b4

#### [ ] P3-07c Calendar feeds settings UI (owner test)
- **Files:** `apps/web/src/features/settings/calendar-feeds/**`
- **Done:** component test (masked URL, rotate requires step-up); owner: iPhone subscription works (recorded).
- **Ctx:** README "Subscribing to the iCal feeds". **Deps:** P3-07b

### P3-08 Sports notifications
#### [x] P3-08a Sports notification renderers
- **Files:** `packages/core-domain/src/notifications/render/sports.ts` + test, `packages/core-domain/{package.json,src/index.ts,src/assert-never.ts}`, `packages/core-i18n/src/{sk,en}.ts`
- **Done:** renderer tests (spoiler on/off, sk/en, push and Telegram variants).
- **Notes (done 2026-12-13):** `renderSportsNotification({ notification, locale, zone, now })` → `{ webPush: { title, body }, telegram: { title, body, watchButton: string | null } }`. `notification` is a union by notification type with the event's current facts: `football_kickoff` / `f1_session_start` take `startsAt`, `football_result` takes `score` (`null` = none yet) and `f1_result` takes `classification`. The caller runs `resolveResultVisibility` and passes the answer as `visibility`; its type excludes `not-finished`, so the dispatcher context (P3-08b, P3-08c) has to decide what to do with an unfinished event. Output is plain text: the Telegram channel (P1-03b) puts `title` and `body` through `tgHtml` and builds `callback_data`. `params.minutesBefore` is not used: the message shows the start time itself. New workspace dependency `core-domain` → `core-i18n` (ARCHITECTURE.md §5 step 5; `core-i18n` depends only on `core-schemas`, so there is no cycle); texts under `sports.*`. `assertNever` moved from `index.ts` to `assert-never.ts` (same export) so that modules of the package can use it without an import cycle. Also touched: features/notifications.md "Rules" and "Assumptions" (texts, button only while hidden).
- **Ctx:** features/notifications.md, features/spoiler-mode.md. **Deps:** P3-05a, P0-05a

#### [ ] P3-08b Football notification planner
- **Files:** `apps/backend/src/modules/football/notifications.planner.ts`, tests
- **Do:** no kickoff reminder while `sport_event.is_start_time_known` is `false` (P3-01c).
- **Done:** integration: kickoff moved → rescheduled; postponed/cancelled → notifications cancelled; result notification once.
- **Ctx:** features/notifications.md "Default routing". **Deps:** P3-08a, P3-02b, P1-02c, P1-03b2

#### [ ] P3-08c F1 notification planner
- **Files:** `apps/backend/src/modules/f1/notifications.planner.ts`, tests, `apps/backend/src/main.ts` (passes the planner as `onSessionFinished` of P3-04b4)
- **Done:** integration: session time change reschedules; result notification once.
- **Ctx:** features/notifications.md. **Deps:** P3-08a, P3-04b, P1-02c, P1-03b2

#### [ ] P3-08d Telegram "Watched" callback
- **Files:** `apps/backend/src/modules/telegram/callbacks/watched.ts`, tests
- **Done:** integration: callback marks watched idempotently and edits the message to include the result.
- **Ctx:** features/telegram-bot.md, features/spoiler-mode.md. **Deps:** P3-08b, P1-04b2, P3-05b

---

## Phase 4 — Morning brief & dashboard

### P4-01 Weather
#### [x] P4-01a Weather table, client, refresh job
- **Files:** schema `weather_location` (no seed), migration, `apps/backend/src/integrations/open-meteo/**` + multi-location fixture, `apps/backend/src/modules/weather/refresh.job.ts`, tests
- **Done:** mapper test on the fixture; at-most-one-primary constraint test.
- **Notes (done 2026-12-21):** migration `0018_weather_location`. `createOpenMeteoClient({ fetchJson, limiter, baseUrl? })` → `fetchForecasts({ locations, zone, signal? })` → `{ forecasts, callCost }`: one request for all locations, the raw forecasts in the order of the request (a single location is a bare object at the provider). It asks for `timeformat=unixtime`, because ISO times ignore DST changes (DATA-SOURCES.md §1). `mapForecast` → `WeatherForecast { current: { observedAt, temperature, weatherCode, windSpeed }, days: [3 × { localDate, weatherCode, minTemperature, maxTemperature, precipitationProbability | null, sunriseAt, sunsetAt }] }`. `createWeatherRefreshJob` runs at :00 and :30, uses `app_settings.timezone`, and writes through `createForecastRepository({ db, log })` (`modules/weather/forecast.repository.ts`): `replaceAll` stores one `api_cache` entry per location id and drops those of removed locations; `readAll()` → `Map<locationId, { fetchedAt, forecast }>` is what P4-01b, P4-01c and P4-02b read, at any age: staleness (24 h, 6 h) is theirs to decide. Nothing refreshes a new location before the next run, so P4-01b should start one after adding. `sort_order` is `UNIQUE` and checked per row, so reordering in P4-01b needs a step through free positions. `fetchJson` got `onResponseHeaders` (call cost) and `isBodyPrivate` (Open-Meteo repeats the coordinates in its answers, which must not reach the log). `readTimezone` in `modules/settings/timezone.ts` is the same file as in P2-04, which was open at the same time; the private copy in `notifications/system.ts` goes away there. Also touched: `db/schema/{columns,f1,index}.ts` (shared `coordinate` column), `main.ts`, `integrations/http/fetch-json.ts` + test, DATA-SOURCES.md §1, DATA-MODEL.md `api_cache`, features/weather.md.
- **Ctx:** features/weather.md, DATA-SOURCES.md §1, DATA-MODEL.md `weather_location`. **Deps:** P0-09c

#### [ ] P4-01b Locations API & settings UI
- **Files:** geocoding proxy route, location CRUD (primary, show in brief, reorder), `apps/web/src/features/weather/settings/**`
- **Done:** integration: first location becomes primary; deleting the primary promotes the next; duplicate name → 409.
- **Ctx:** features/weather.md "Rules", "Edge cases". **Deps:** P4-01a, P0-07a

#### [ ] P4-01c Weather widget
- **Files:** `apps/web/src/features/weather/widget/**`, WMO labels in `core-i18n`
- **Done:** WMO mapping completeness test (all documented codes in sk/en); component test: primary first, stale badge, empty prompt, attribution.
- **Ctx:** features/weather.md. **Deps:** P4-01b

### P4-02 Morning brief
#### [x] P4-02a `composeBrief` & renderers
- **Files:** `packages/core-domain/src/brief/**`, `packages/core-domain/{package.json,src/index.ts}`, `packages/core-i18n/src/{sk,en}.ts`
- **Done:** unit tests: sections, empty states, truncation, spoiler, weather = primary + `show_in_brief` locations.
- **Notes (done 2026-12-13):** `composeBrief({ generatedAt, now, zone, locations, deadlines, events, outdatedSports, spoiler })` → `Brief { localDate, weather, deadlines, todaySport, yesterdayResults }`, an empty section is `null`; `isBriefEmpty(brief)` is the "Nothing scheduled today." rule for the app page too. The caller passes open deadlines and stored events with raw results; composing filters, sorts and runs `resolveResultVisibility`, and a hidden result is absent from the output type (`BriefResult` = `hidden | score | podium | missing`). Two instants on purpose: `generatedAt` fixes the day, overdue and forecast age, `now` drives the spoiler rule, so P4-02b can store the forecasts and ids with `generated_at`, load the rows again at render time and call the same function (for `/today` both are the current time). `renderBrief({ brief, locale, zone })` → `{ webPush: { title, body }, telegram: { title, body, watchButtons: { eventId, label }[] } }` in plain text: the Telegram channel escapes it with `tgHtml`, puts a blank line between title and body (counted in the 4096 limit) and builds `callback_data`. Weather icons in messages are emoji from a WMO table in `brief/weather-emoji.ts`; the labels stay with P4-01c. New workspace dependency `core-domain` → `core-i18n` (ARCHITECTURE.md §5 step 5; no cycle). Texts under `brief.*`; `sports.f1Sessions` and `sports.notifications.*` use the same keys and texts as P3-08a, which was open at the same time: whichever merges second keeps one copy. Also touched: features/morning-brief.md "Assumptions".
- **Ctx:** features/morning-brief.md. **Deps:** P3-05a, P0-05a

#### [ ] P4-02b Brief planning & generation
- **Files:** schema `morning_brief`, migration, `apps/backend/src/modules/brief/{planner.ts,generate.ts,routes.ts}`, tests
- **Done:** integration: brief time change re-plans; DST-day scheduling; `/api/brief/:date` returns a redacted snapshot.
- **Ctx:** features/morning-brief.md "Rules", "Edge cases". **Deps:** P4-02a, P4-01a, P3-08b, P2-02b

#### [ ] P4-02c Brief page & `/today`
- **Files:** `apps/web/src/app/brief/[date]/**`, `apps/backend/src/modules/telegram/commands/today.ts`
- **Done:** component test of the page; integration test of `/today`.
- **Ctx:** features/morning-brief.md, features/telegram-bot.md "Commands". **Deps:** P4-02b, P1-04b2

### P4-03 Dashboard
#### [x] P4-03a Dashboard layout & widget boundary
- **Files:** `apps/web/src/features/dashboard/{layout,widget-boundary}/**`
- **Done:** component tests: a widget error card or stale indicator doesn't affect sibling widgets.
- **Assumptions:** one column on phones, two from 1024 px; the stale indicator always shows date and time ("Outdated · updated 13 Dec 2026, 18:30"), because an installed PWA can stay open overnight.
- **Notes (done 2026-12-13):** `DashboardLayout({ locale, widgets: { id, title, content }[] })` in `layout/` wraps every widget in its own `WidgetBoundary` (titled card, React error boundary with "Try again", `Suspense` so that a crash during server rendering is contained too). A widget's content passes its TanStack query to `WidgetQuery({ locale, query, children: (data) => … })`, which shows loading, error + retry, or the data; existing data stays visible with `StaleIndicator` when a reload fails or the device is offline. `StaleIndicator({ locale, updatedAt })` can also be used directly for staleness the server reports (weather, P4-01c). Nothing is visible yet: `app/page.tsx` and the `dashboard` nav item stay unchanged until P4-03b adds the first widgets. Also touched: `packages/core-i18n/src/{sk,en}.ts` (`dashboard.widget.*`), ARCHITECTURE.md §8.
- **Ctx:** ARCHITECTURE.md §8 (UI line). **Deps:** P0-07a

#### [ ] P4-03b Dashboard widgets
- **Files:** `apps/web/src/features/dashboard/widgets/**`, `apps/web/src/app/page.tsx` (renders `DashboardLayout`), `apps/web/src/features/shell/nav-items.ts` (enable `dashboard`)
- **Do:** brief summary (link to full), weather, next 3 followed events with countdown, deadlines (next 5 + overdue), inbox count.
- **Done:** component tests per widget (data, empty, error).
- **Ctx:** features/sports-calendar.md, features/deadlines.md. **Deps:** P4-03a, P4-02c, P4-01c, P3-06b, P2-03b

### P4-04 MVP hardening
#### [ ] P4-04 MVP hardening (owner checklist)
- **Do:** SECURITY.md §10 over the codebase; production headers; iPhone checklist (install, login, push with app closed, Telegram, iCal subscribe, brief at 07:00 next morning) recorded; restore drill repeated; README verified end-to-end.
- **Done:** full suite green; route-enumeration test covers all routes.
- **Ctx:** SECURITY.md §10, README. **Deps:** P4-03b, P0-11c

## ═══ MVP cut ═══

---

## Phase 5 — Budget

### P5-01 Budget domain & backend
#### [x] P5-01a Money & budget rules
- **Files:** `packages/core-domain/src/{money,budget}/**`
- **Done:** money parsing/formatting tests (comma decimal, cents); limit status at exact thresholds.
- **Notes (done 2026-12-11):** `money`: branded `Cents` (`toCents` / `isCents`, safe integers), `parseAmount(input)` → `{ ok, cents } | { ok: false, error }` (`empty`, `invalid-format`, `too-many-decimals`, `not-positive`, `too-large`) by string handling only: comma or dot decimal with at most two digits, thousands grouped by space / U+00A0 / U+202F in threes; signs, currency symbols, `,50` and `1.234,56` are rejected. `formatAmount({ cents, decimalSeparator })` gives `1234,56` (field prefill, CSV) and round-trips; display with the currency stays `formatEuro` in `core-i18n` (not duplicated). `budget`: `effectiveLimit`, `limitStatus` (integer comparison, nothing spent is `ok`, limit 0 + any expense is `over`), `limitUsage` (remaining, whole percent rounded down, `null` for limit 0), `monthlyOverview({ categories, transactions })` (expense rows with `limit: LimitUsage | null`, income rows, totals), `localMonthOf`, `budgetAlertThreshold` (takes spending before and after the write; returns the threshold crossed into, so `ok` → `over` alerts once with 100; current Bratislava month only) and `budgetAlertDedupeKey`. `BudgetThresholdPercent` is a local `80 | 100` type because `core-domain` does not depend on `core-schemas`. Also touched: `core-domain/src/index.ts`, features/budget.md (assumptions, acceptance ticks).
- **Ctx:** features/budget.md "Rules". **Deps:** P0-01c

#### [ ] P5-01b Budget backend
- **Files:** schema (`budget_category` + seed, `budget_limit_override`, `budget_transaction`), `notification.category_id` in `apps/backend/src/db/schema/notifications.ts` (FK ON DELETE CASCADE, index, `budget_limit` ⇒ NOT NULL, `num_nonnulls` check), `inbox_item.converted_transaction_id` in `apps/backend/src/db/schema/inbox.ts` (FK ON DELETE SET NULL, index, `num_nonnulls` check, `inbox_item_converted_check` extended, see P2-03a1), migration, `apps/backend/src/modules/budget/**`, tests
- **Done:** integration CRUD, idempotent create, alias uniqueness, monthly overview endpoint.
- **Ctx:** features/budget.md, DATA-MODEL.md "Budget", "Inbox", `notification`. **Deps:** P5-01a, P0-06a, P1-02a, P2-03a1

### P5-02 Budget UI
#### [ ] P5-02a Quick add & transaction list
- **Files:** `apps/web/src/features/budget/{quick-add,transactions}/**`
- **Done:** quick-add validation tests; numeric keypad with comma decimal, usable one-handed on iPhone.
- **Ctx:** features/budget.md. **Deps:** P5-01b, P0-07a

#### [ ] P5-02b Month view, categories & limits, CSV export
- **Files:** `apps/web/src/features/budget/{month,settings,export}/**`
- **Done:** CSV serializer test (escaping, matches the current filter).
- **Ctx:** features/budget.md. **Deps:** P5-02a

### P5-03 … P5-06
#### [ ] P5-03 Charts & dashboard budget widget
- **Files:** `apps/web/src/features/budget/components/charts/**`, dashboard budget widget
- **Done:** scale/axis helper tests; accessible charts (title, `aria` description, data-table toggle); responsive.
- **Ctx:** features/budget.md. **Deps:** P5-02b, P4-03a

#### [ ] P5-04 Budget alerts
- **Files:** `apps/backend/src/modules/budget/alerts.planner.ts`, tests
- **Done:** integration: 80 % / 100 % alert once per category per month.
- **Ctx:** features/budget.md "Acceptance criteria". **Deps:** P5-01b, P1-02c, P1-03b2

#### [ ] P5-05 Telegram budget commands
- **Files:** `packages/core-domain/src/telegram-commands/**` (`/expense`, `/income`, `/budget`), undo callback
- **Done:** parser tests (amount formats, categories with/without diacritics, errors); integration: redelivery creates one transaction; undo within 10 min.
- **Ctx:** features/telegram-bot.md "Commands". **Deps:** P5-01b, P1-04b2

#### [ ] P5-06 Inbox → expense
- **Files:** inbox triage action + pre-fill parser
- **Done:** atomic conversion integration test.
- **Ctx:** features/inbox.md. **Deps:** P5-02a, P2-03b

---

## Phase 6 — Football extended

### P6-01 Standings & tables
#### [ ] P6-01a Standings sync & snapshots
- **Files:** schema `football_standing`, migration, standings mapper in `apps/backend/src/integrations/football-data/`, `apps/backend/src/modules/football/standings.job.ts`
- **Done:** mapper test; snapshot selection unit tests.
- **Ctx:** DATA-MODEL.md `football_standing`, DATA-SOURCES.md §2. **Deps:** P3-01c

#### [ ] P6-01b Tables UI with spoiler `asOf`
- **Files:** standings endpoint, `apps/web/src/features/football/tables/**`
- **Done:** integration: hidden followed match → previous matchday served with `asOf`.
- **Ctx:** features/football.md "Tables", features/spoiler-mode.md. **Deps:** P6-01a, P3-05c

### P6-02 Main matches of the round (Liverpool + headline)
#### [x] P6-02a Main-matches rule
- **Files:** `packages/core-domain/src/football/main-matches.ts`
- **Done:** rule tests listed in features/football.md (tiers, tie-breaks, Liverpool excluded, matchday 1 with promoted teams).
- **Ctx:** features/football.md "Main matches of the PL round". **Deps:** P0-01c
- **Notes (done 2026-12-11):** `selectMainMatches({ fixtures, favouriteTeamIds, topListedTeamIds, standings, extraTopCount })` returns `{ matchId, reason }[]`: the favourite-team matches first, then at most one `round_headline`. Ids are football-data.org integer ids (team and match), which the tie-breaks and the promoted-team order need; P6-02b maps them from `external_id`. Favourites are a list rather than Liverpool alone, so `team.is_favourite` can be passed as is. Every fixture team missing from `standings` ranks below the whole table by team id, so matchday 1 only needs last season's final table; an empty table ranks every team by id. `extraTopCount` must be a whole number ≥ 0 (the 0–10 range is a settings rule), else `RangeError`. Assumptions recorded in features/football.md. Also touched: `core-domain/src/index.ts`, `main-matches.test.ts`, features/football.md.

#### [ ] P6-02b Freeze, settings, markers, notifications
- **Files:** sync hook in `apps/backend/src/modules/football/`, settings (top-listed teams, extra count), calendar/brief markers, planner update
- **Done:** integration: one headline per matchday; decision frozen after a table change; headline gets favourite notifications.
- **Ctx:** features/football.md. **Deps:** P6-02a, P6-01a, P3-08b

#### [ ] P6-03 Champions League view
- **Files:** CL fixtures/results UI; league-phase table if the standings endpoint supports it (verify, update DATA-SOURCES.md §2)
- **Done:** mapper tests on recorded CL fixtures.
- **Ctx:** features/football.md "Tables". **Deps:** P6-01a

---

## Phase 7 — F1 extended

#### [x] P7-01 OpenF1 laps, stints, drivers, location
- **Files:** `apps/backend/src/integrations/openf1/**` extension, permanent cache, limiter 2 req/s & 25 req/min, `docs/DATA-SOURCES.md` §4
- **Done:** field lists verified with live requests and recorded; mapper tests on fixtures.
- **Notes (done 2026-12-13):** `OpenF1Client` got `fetchLaps({ session, driverNumber })`, `fetchStints({ session })`, `fetchDrivers({ session })` and `fetchLocations({ session, driverNumber, from, to })`; `session` = `{ sessionKey, endsAt }` (scheduled end). Results: `OpenF1Lap` (`lapNumber, startsAt, durationSeconds, sectorSeconds, isPitOutLap`), `OpenF1Stint` (`driverNumber, stintNumber, lapStart, lapEnd, compound, tyreAgeAtStart`), `OpenF1Driver` (`driverNumber, code, firstName, lastName, teamName, teamColour` as `#RRGGBB`), `OpenF1Location` (`at, x, y`). OpenF1 marks only out laps; a comparison finds in laps through the stints' `lapEnd` (P7-03). Stints without a lap (tyres changed on the grid) are left out. A location window must be at most 10 minutes (`RangeError`), because a whole session is ≈ 49 MB. Permanent cache = new `cache.ts`, `createOpenF1Cache({ db, clock, log })` on `api_cache`: written only for a non-empty answer from 3 h after the scheduled end, so a session that overran is never frozen incomplete; a cached entry the schema no longer accepts is fetched again; database errors are logged and the call goes to OpenF1. `createOpenF1Client` now requires `cache` (still not wired in `main.ts`: P3-04b creates client, limiter and cache). Limiter lowered from ≤ 27 to ≤ 25 per minute. Fixtures are real responses: laps of one driver and one lap of positions from 2026 Singapore qualifying, stints and drivers of the 2026 Abu Dhabi race. Also touched: DATA-MODEL.md `api_cache`.
- **Ctx:** DATA-SOURCES.md §4. **Deps:** P3-04a

### P7-02 Standings & results UI
#### [ ] P7-02a F1 standings sync & endpoint
- **Done:** snapshot selection unit tests; integration for standings redaction.
- **Ctx:** features/f1.md §2, features/spoiler-mode.md. **Deps:** P3-05c

#### [ ] P7-02b F1 standings & results pages
- **Done:** component tests (hidden state, `asOf` banner).
- **Ctx:** features/f1.md §2. **Deps:** P7-02a

### P7-03 Driver comparison
#### [ ] P7-03a Comparison aggregates
- **Files:** `packages/core-domain/src/f1/comparison.ts`
- **Done:** tests: H2H with missing rounds, DNFs, hidden rounds excluded.
- **Ctx:** features/f1.md §3. **Deps:** P7-01, P7-02a

#### [ ] P7-03b Comparison endpoint & UI
- **Done:** integration test of the endpoint; component test using the chart components.
- **Ctx:** features/f1.md §3. **Deps:** P7-03a, P5-03

### P7-04 Track overview
#### [x] P7-04a Circuit facts & past winners
- **Files:** `apps/backend/src/modules/f1/data/circuit-facts.ts`, past-winners call (verify the Jolpica route, update DATA-SOURCES.md §3)
- **Done:** past-winners mapper test.
- **Notes (done 2026-12-13):** the Jolpica route exists and works like Ergast's. `JolpicaClient.fetchCircuitWinners({ jolpicaCircuitId, signal? })` → `IntegrationResult<WonRace[]>`, every race at the circuit, newest first: `season, round, raceName, date, laps, winners` (1, or 2 for a shared car: `jolpicaDriverId, givenName, familyName, jolpicaConstructorId, constructorName`). An id that is not a Jolpica slug throws `RangeError` (it becomes part of the URL path). All races are returned, not the last 10, because the list includes the current season: the caller first drops races hidden by the spoiler rule (match by season + round), then takes 10; `laps` of the newest visible race is the lap count. `findCircuitLengthKm(jolpicaCircuitId)` in `circuit-facts.ts` covers the 26 circuits of 2025 and 2026 (lengths from formula1.com, DATA-SOURCES.md §3); its test fails when the recorded schedule has a circuit without a length. Nothing is stored or wired yet: `f1_circuit` does not exist (P3-03a), so P7-04c does that. Files: `jolpica/{client,schemas,mapper}.ts` + tests, fixtures `winners-miami.json` and `winners-aintree.json` (real responses). Also touched: features/f1.md §4 (spoiler rule for laps and winners).
- **Ctx:** features/f1.md §4, DATA-SOURCES.md §3. **Deps:** P3-03b

#### P7-04b Track outline generation
Split on 2026-12-13 (size rule) into b1–b3: the geometry, the storage and the generating job, each with tests, were ~15 files. The storage also needs `f1_circuit`, which P3-03a creates and the original Deps did not list. "Deps: P7-04b" elsewhere means all three are merged.

#### [x] P7-04b1 Outline geometry
- **Files:** `packages/core-domain/src/f1/{outline,outline.test}.ts`, `packages/core-domain/src/index.ts`
- **Do:** two pure functions. (1) Pick the fastest clean lap of one driver's laps: start and duration known, not an out lap; none → `null`. (2) Build the outline from the `{ x, y }` positions of that lap: scale both axes by the same factor so that the longer side spans 0..1000 and centre the shorter one; flip y, because it grows downwards in SVG; simplify with Ramer–Douglas–Peucker on the closed loop (split at the point farthest from the start), raising the tolerance until ≤ 600 points are left. The result is `[x, y]` pairs without a repeated first point (the SVG path ends with `Z`). Positions that form no track (fewer than 3 distinct points, zero width and height) → `null`.
- **Done:** normalisation tests (aspect ratio kept, range 0..1000, y flipped, one flat axis); RDP tests (collinear points dropped, corners kept, point limit on a large input, closed loop); lap selection tests (out lap, missing start or duration, no clean lap). Check the orientation of the recorded Singapore lap (`apps/backend/src/integrations/openf1/__fixtures__/location-lap.json`) against the real layout and record the result in DATA-SOURCES.md §4.
- **Notes (done 2026-12-14):** `pickFastestCleanLap(laps)` → `{ startsAt, durationSeconds } | null` (takes `OpenF1Lap[]` as is; the earlier lap wins a tie). `buildTrackOutline(positions)` → `OutlinePoint[] | null`, `[x, y]` in 0..1000 with one decimal, 3–600 points, not closed. It takes `OpenF1Location[]` in time order. Tolerance starts at 0.5 units and grows by 25 % per pass. Distances are measured to the segment, not to the line, so a hairpin in line with a straight is kept; positions that only run along a line can leave fewer than 3 points → `null`. For P7-04b3: OpenF1 gives a stopped session a very long lap; if that is a driver's only clean lap, its window exceeds the 10 minutes `fetchLocations` accepts (`RangeError`), so check `durationSeconds` first and go to the next driver. Orientation checked against the real Marina Bay layout: not mirrored, y up (DATA-SOURCES.md §4). Also touched: features/f1.md §4.
- **Ctx:** features/f1.md §4, DATA-SOURCES.md §4. **Deps:** P7-01

#### [ ] P7-04b2 Outline table & repository
- **Files:** `apps/backend/src/db/schema/{f1,index}.ts`, migration, `apps/backend/src/db/schema/f1.int.test.ts`, `packages/core-schemas/src/{f1,f1.test,index}.ts`, `apps/backend/src/modules/f1/{outline.repository,outline.repository.int.test}.ts`
- **Do:** `f1_circuit_outline` per DATA-MODEL.md "F1"; zod schema of the points (3–600 pairs, each number 0..1000), which P7-04c reuses in its response. Repository: read the outline of a circuit (points parsed by the schema), store one (an existing outline is kept: it is generated once), list the circuits without one.
- **Done:** schema unit tests (range, point limit); int tests: second store keeps the first outline, deleting a circuit deletes its outline, circuits with an outline are not listed.
- **Ctx:** DATA-MODEL.md "F1". **Deps:** P3-03a

#### [ ] P7-04b3 `f1.generate-outlines` job
- **Files:** `apps/backend/src/modules/f1/{generate-outlines.job,generate-outlines.job.int.test}.ts`, `apps/backend/src/main.ts`, `docs/ARCHITECTURE.md` (jobs table), `docs/DATA-SOURCES.md` §4, `docs/features/f1.md` §4
- **Do:** daily after `f1.sync-schedule`: for every circuit without an outline, take its most recent session that ended ≥ 3 h ago and has an `openf1_session_key`. If there is none, take the newest race since 2023 from `fetchCircuitWinners` and find it with `fetchSessions` + `findOpenF1Session`. Go through the classified drivers of `fetchSessionResult` (best first, at most 3) until one has a clean lap (P7-04b1), fetch the positions of that lap and store the outline (P7-04b2). No session since 2023 or no usable lap → no outline, the next run tries again; a failed source call is logged and does not stop the other circuits.
- **Done:** integration tests with local fake providers: outline stored from our session, from an earlier season, next driver used when the first has no clean lap, circuit without a session skipped, second run sends no requests for a stored outline.
- **Assumption:** a daily job instead of "on demand" (DATA-SOURCES.md §4), because requests must not wait for external APIs (ARCHITECTURE.md §1).
- **Ctx:** features/f1.md §4, DATA-SOURCES.md §4, ARCHITECTURE.md §4. **Deps:** P7-04b1, P7-04b2, P7-04a, P3-04b

#### [ ] P7-04c Track overview page
- **Do:** use `findCircuitLengthKm` and `fetchCircuitWinners` from P7-04a (cached in `api_cache`, weekly); drop races hidden by the spoiler rule before taking the last 10 winners and the lap count.
- **Done:** component test (missing outline → graceful fallback; weekend weather shown).
- **Ctx:** features/f1.md §4. **Deps:** P7-04a, P7-04b3, P4-01a

---

## Phase 8 — Network tools

### P8-01 IPv4 subnet calculator & VLSM
#### [x] P8-01a IPv4 subnet library
- **Files:** `packages/core-nettools/src/ipv4/**`
- **Done:** IPv4 part of features/network-tools.md "Acceptance criteria".
- **Ctx:** features/network-tools.md. **Deps:** P0-01c
- **Notes (done 2026-12-11):** `ipv4/address.ts` parses and formats addresses (unsigned 32-bit numbers) and masks; `ipv4/subnet.ts` has `parseIpv4Subnet` (`a.b.c.d/nn`, `a.b.c.d/m.m.m.m` or the two parts separated by whitespace) and `describeIpv4Subnet` (network, broadcast, first/last host, host and address counts, mask dotted/binary, wildcard, class, type, and `hostBitsStart` for the binary view's network/host highlight). Parsers never throw: they return `{ ok: true, value } | { ok: false, error }` with an error code (`empty`, `missingMask`, `invalidFormat`, `invalidAddress`, `invalidMask`) for P8-01c to localise; `describeIpv4Subnet` and `prefixToMask` throw `RangeError` only for out-of-range numbers, which parsed input never has. /31 and /32 report `broadcast: null`. No brand on addresses (no zod in this package; fields are named). The existing `isIpv4Address` moved from `src/index.ts` into `ipv4/address.ts` (its test with it), so `index.ts` is a barrel only. Also touched: features/network-tools.md (assumptions, IPv4 acceptance ticked).

#### [x] P8-01b VLSM library
- **Files:** `packages/core-nettools/src/vlsm/**`
- **Done:** VLSM part of features/network-tools.md "Acceptance criteria".
- **Ctx:** features/network-tools.md. **Deps:** P8-01a
- **Notes (done 2026-12-13):** `vlsm/plan.ts` has `planVlsm({ base, requirements })`: `base` is the parsed subnet from `parseIpv4Subnet`, `requirements` a list of `{ name, hostsNeeded }`. It returns the allocations in address order (largest first, equal requirements in input order), each with `name`, `hostsNeeded`, `wastedHosts` and `subnet` (the `Ipv4SubnetDetails` of P8-01a, so the table has size, range, mask and broadcast). Problems come back as `{ ok: false, error }` with a code for P8-01c to localise: `noRequirements`, `invalidHostsNeeded` (with the row `index`) and `doesNotFit` (with `requiredAddresses` and `availableAddresses`). Names are passed through unchecked. Smallest block is /30, host bits in the base are ignored, waste counts usable addresses (assumptions in the feature doc). Also touched: `src/index.ts` (exports), features/network-tools.md (assumptions, VLSM acceptance ticked).

#### P8-01c Subnet & VLSM UI
Split on 2026-12-13 (size rule) into c1 and c2: the tools page with its navigation entry and package wiring, the subnet page and the VLSM page, each with tests, and their sk/en texts were ~16 files. "The tools page of P8-01c" elsewhere is the one from c1; "Deps: P8-01c" elsewhere means both are merged.

#### [x] P8-01c1 Tools page & subnet calculator UI
- **Files:** `apps/web/src/features/tools/subnet/**` + tests, `apps/web/src/app/tools/page.tsx`, `apps/web/src/app/tools/subnet/page.tsx`, `apps/web/src/features/shell/nav-items.ts` + test, `packages/core-i18n/src/{sk,en}.ts`; one-line wiring of `@projectu/core-nettools` in `apps/web/package.json` (+ lockfile) and `apps/web/next.config.ts` (`transpilePackages`)
- **Do:** `/tools` lists links to the tools that exist (the subnet calculator for now; later subtasks add theirs) and becomes the first enabled item of the main navigation. `/tools/subnet`: one text field for the address with prefix or mask, recalculated while typing with `parseIpv4Subnet` and `describeIpv4Subnet`; shows every value listed in the feature doc ("none" for the missing broadcast of /31 and /32, host counts via `formatNumber`, class and type localised) and a binary view of the address and the mask with the network and host bits told apart by more than colour. Every `Ipv4ParseError` code has a localised message; an empty field shows a hint, not an error. The input is kept in the URL params (`subnet`), so the page can be bookmarked and reloaded.
- **Done:** component tests: results for a /24 with the binary view split at the host bits, /31 without broadcast, one message per error code, empty field without an error, input read from and written to the URL; nav test: only Tools is enabled.
- **Ctx:** features/network-tools.md, DESIGN.md §2–4. **Deps:** P8-01a, P0-07a
- **Notes (done 2026-12-14):** the tools list is the `pages` array in `app/tools/page.tsx`; a later tool adds its entry there. `SubnetCalculator` (client) keeps the text in local state, starts from `useSearchParams` and writes every change with `window.history.replaceState`, which Next.js syncs with its router: no server request and no history entry per key; other params are kept. `SubnetResults` and `BinaryView` only render `Ipv4SubnetDetails`. Network bits are bold and underlined, host bits plain and muted, with a legend in the same styles. Texts are under `tools.subnet`; the messages for P8-01c2 to reuse are `tools.subnet.errors` (no entry for `empty`, the hint covers it). The input is the `TextField` of `features/auth`. Deviations: Settings was already enabled in the navigation (its page shipped earlier), so the nav test expects Tools and Settings; `/tools` has the same link back to the dashboard as `/settings`, because the dashboard nav item is still disabled. Also touched: features/network-tools.md (assumptions).

#### [x] P8-01c2 VLSM planner UI
- **Files:** `apps/web/src/features/tools/vlsm/**` + tests, `apps/web/src/app/tools/vlsm/page.tsx`, `apps/web/src/app/tools/page.tsx` (link), `packages/core-i18n/src/{sk,en}.ts`
- **Do:** `/tools/vlsm`: base network field and a list of rows (name, needed hosts) that can be added and removed, planned while typing with `parseIpv4Subnet` and `planVlsm`; result table with name, needed hosts, allocated size, network/prefix, range, broadcast and waste, which scrolls sideways on a phone without moving the page. Base network errors reuse the messages of c1; `invalidHostsNeeded` is shown at its row, `noRequirements` and `doesNotFit` (needed and available addresses) above the table. The base network and the rows are kept in the URL params.
- **Done:** component tests: results table of a textbook example (largest first), invalid base network, invalid needed hosts at the right row, plan that does not fit, adding and removing a row; URL tests: rows survive a round trip (diacritics, `&` and `,` in a name, empty row), malformed params are ignored.
- **Assumption:** row names end up in the URL because the feature doc asks for shareable state; they are labels, not secrets.
- **Ctx:** features/network-tools.md, DESIGN.md §2–4. **Deps:** P8-01b, P8-01c1
- **Notes (done 2026-12-14):** `plan-input.ts` reads and writes the URL params: `base`, then one `name` and one `hosts` param per row, paired by order, so no separator can clash with a name. Different counts of the two are malformed and give one empty row; other params are kept, and the untouched form adds none. `VlsmPlanner` (client) holds the state like `SubnetCalculator` and stores it with `window.history.replaceState`; `NetworkRow` is one row, `AllocationTable` the result, whose wrapper scrolls sideways and takes keyboard focus. Blank rows are left out of the plan, so the planner's `index` is mapped back to the row. Texts are under `tools.vlsm`; base network errors come from `tools.subnet.errors`. The row fields are own inputs, because `TextField` always shows a hint. Also touched: features/network-tools.md (assumptions).

### P8-02 IPv6 calculator
#### [x] P8-02a IPv6 library
- **Files:** `packages/core-nettools/src/ipv6/**`
- **Do:** besides the calculator functions, `ipv6ReverseName` (nibble form under `ip6.arpa`) for the DNS PTR auto-reverse of P8-03b.
- **Done:** IPv6 part of features/network-tools.md "Acceptance criteria".
- **Ctx:** features/network-tools.md. **Deps:** P8-01a
- **Notes (done 2026-12-13):** addresses are unsigned 128-bit `bigint` values. `ipv6/address.ts` has `parseIpv6Address`, `parseIpv6Prefix`, `formatIpv6Full`, `formatIpv6Compressed` (RFC 5952), `ipv6PrefixToMask` and `ipv6ReverseName(address)` (takes the parsed value, no trailing dot); `ipv6/subnet.ts` has `parseIpv6Subnet` and `describeIpv6Subnet` (full and compressed address, `networkPrefix` with its length, first/last address, `subnet64Count` as `bigint`, type). Same contract as the IPv4 library: parsers return `{ ok: true, value } | { ok: false, error }` with a code for P8-02b to localise (`empty`, `missingPrefix`, `invalidFormat`, `invalidAddress`, `invalidPrefix`); only out-of-range numbers throw `RangeError`. Also touched: `src/index.ts` (exports), features/network-tools.md (assumptions, IPv6 acceptance ticked).

#### [x] P8-02b IPv6 UI
- **Done:** component test (compression/expansion display, invalid input).
- **Ctx:** features/network-tools.md. **Deps:** P8-02a, P8-01c
- **Notes (done 2026-12-20):** the subtask had no *Files*; it followed P8-01c1: `apps/web/src/features/tools/ipv6/ipv6-calculator.tsx` + test, `apps/web/src/app/tools/ipv6/page.tsx`, the link in `app/tools/page.tsx`, texts under `tools.ipv6` in `packages/core-i18n/src/{sk,en}.ts`. `Ipv6Calculator` (client) works like `SubnetCalculator`: one field, recalculated while typing with `parseIpv6Subnet` and `describeIpv6Subnet`, the text kept in the URL param `subnet` via `window.history.replaceState`, an empty field shows the hint. It shows the compressed and the full address (both with the prefix), network, first and last address, number of /64 subnets and the type; each `Ipv6ParseError` except `empty` has a message. The result list lives in the same file, as there is no binary view. Deviation: `formatNumber` in `core-i18n/src/format.ts` (+ test) now also takes a `bigint`, so the /64 count of a short prefix (2^64 for /0) keeps all its digits. Also touched: features/network-tools.md (assumptions).

### P8-03 DNS lookup
Split on 2026-12-11 (size rule) into a and b: the original scope (DoH zod schema, client with fallback, recorded fixtures, PTR auto-reverse, ten record types, and the whole web UI with the compare-both-resolvers toggle and its sk/en texts) was ~14 files. The CSP `connect-src` for both DoH hosts is already in place since P0-07b. "Deps: P8-03" elsewhere means both are merged.

#### [x] P8-03a DoH client library
- **Files:** `packages/core-nettools/{package.json,src/index.ts}` (+ `pnpm-lock.yaml`), `packages/core-nettools/src/doh/**` (incl. recorded fixtures)
- **Do:** `zod` dependency for `core-nettools` (already used in the workspace); record types `A, AAAA, CNAME, MX, TXT, NS, SOA, CAA, PTR, SRV` as an `as const` list with their numeric codes; zod schema of the DoH JSON response (DATA-SOURCES.md §5: `Status, TC, RD, RA, AD, CD, Question[], Answer[{name,type,TTL,data}]`, unknown fields ignored, `Answer` optional) and RCODE → name (`NOERROR`, `NXDOMAIN`, `SERVFAIL`, …); query building (name trimmed and checked, type → URL with `Accept: application/dns-json`); PTR auto-reverse for an IPv4 address (`in-addr.arpa`); `lookupDns({ name, type, fetch })` with `fetch` injected: Cloudflare first, Google on network error or 5xx, returning a `Result` that names the resolver used, or a failure (`network` | `http` | `invalid-response`); `lookupDnsOnResolver` for the compare toggle.
- **Done:** schema tests on recorded responses (Cloudflare and Google, NOERROR with answers, NXDOMAIN, at least MX/TXT/SOA data); fallback test with a fake `fetch` (network error and 5xx fall back, 4xx and a schema failure do not); table tests for name checks and IPv4 reverse names.
- **Ctx:** DATA-SOURCES.md §5. **Deps:** P0-01c
- **Notes (done 2026-12-13):** `doh/codes.ts` has `dnsRecordTypes`, their codes, `dnsRecordTypeName` (`TYPE39` for other types in an answer) and `dnsStatusName` (`RCODE23` for rare codes); `doh/name.ts` has `parseDnsName` (codes `empty`, `nonAscii`, `invalidCharacter`, `invalidLabel`, `tooLong` for P8-03b to localise) and `ipv4ReverseName(address)` (takes the parsed value, no trailing dot); `doh/lookup.ts` has `lookupDns` and `lookupDnsOnResolver`, which never reject: `{ ok: true, resolver, response } | { ok: false, error }`. Besides `network`, `http` and `invalid-response` (each with its `resolver`) there is an `invalid-name` error, returned without a request. A PTR lookup reverses an IPv4 address itself; P8-03b reverses IPv6 before the call. The package has no DOM typings, so a timeout belongs in the injected `fetch` (P8-03b: `AbortSignal.timeout`), otherwise a hanging Cloudflare never falls back. Answer data is kept as each resolver writes it; the differences matter for the compare view and are listed in DATA-SOURCES.md §5. Recorded responses: one JSON file per resolver, ten queries each. Also touched: DATA-SOURCES.md §5, features/network-tools.md (assumptions, DoH acceptance ticked), ARCHITECTURE.md §11.

#### [x] P8-03b DNS lookup UI
- **Files:** `apps/web/src/features/tools/dns/**` + tests, `apps/web/src/app/tools/dns/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`
- **Do:** form with name + record type; shows status name, answers (name, type, TTL, data), the AD (DNSSEC) flag and the resolver that answered; compare-both-resolvers toggle (both queried, shown side by side); PTR auto-reverse for IPv4 and IPv6 addresses (IPv6 via `ipv6ReverseName` from P8-02a); linked from the tools page of P8-01c.
- **Done:** component tests with a fake `fetch`: invalid name rejected, NXDOMAIN status shown, answers table, fallback resolver named, compare toggle shows both.
- **Ctx:** DATA-SOURCES.md §5, features/network-tools.md. **Deps:** P8-03a, P8-02a, P8-01c, P0-07b
- **Notes (done 2026-12-20):** `DnsLookup` (client) is a form (name, record type, compare checkbox) that looks up only when sent; `run-query.ts` calls `lookupDns`, or `lookupDnsOnResolver` for both resolvers when comparing, with the browser `fetch` and `AbortSignal.timeout(5000)` per resolver, and turns a PTR lookup of an IPv6 address into its `ip6.arpa` name with `ipv6ReverseName`. An `invalid-name` result is shown at the field (one message per `DnsNameError`), so no request is made; `ResolverResult` shows one resolver: resolver ("Google (fallback)" when Cloudflare failed), status name, AD flag and the answers table (name, type, TTL, data as the resolver wrote it), or the localised `network` / `http` / `invalid-response` message. Compared results stand side by side from `md` up, which is why the DNS page is `max-w-4xl`. The query is written to the URL params (`name`, `type`, `compare`) when sent and read back into the form, without running it (`query-params.ts`). Texts under `tools.dns`. Tests stub the global `fetch`. Also touched: `app/tools/page.tsx` (link), features/network-tools.md (assumptions).

### P8-04 Encoders, hashes, whoami, ports
#### P8-04a Encoders & hashes
Split on 2026-12-13 (size rule) into a1–a3: the encoding library, the encoders page and the hashes page (text and file input, WebCrypto), each with tests, and their sk/en texts were ~15 files. "Deps: P8-04a" elsewhere means all three are merged.

#### [x] P8-04a1 Encoding library
- **Files:** `packages/core-nettools/src/encoding/**`, `packages/core-nettools/src/index.ts`
- **Do:** bytes ↔ Base64 (standard and URL-safe) and bytes ↔ hex, also used by P8-04a3 to show digests; text ↔ Base64, Base64 URL-safe, hex and URL percent-encoding, always through UTF-8. Pure ES, no new dependency (the package has no DOM typings, so no `TextEncoder`, `atob` or `btoa`). Functions never throw on bad input: they return `{ ok: true, value } | { ok: false, error }` with an error code for P8-04a2 to localise (characters outside the alphabet, wrong length or padding, malformed percent sequence, bytes that are not valid UTF-8, lone surrogate in the text).
- **Done:** table tests with the RFC 4648 §10 vectors; round-trip tests for every encoding incl. UTF-8 (Slovak diacritics, emoji, empty text) and all 256 byte values; one test per error code.
- **Ctx:** features/network-tools.md. **Deps:** P0-01c
- **Notes (done 2026-12-13):** `encoding/bytes.ts` has `bytesToBase64(bytes, variant?)` and `base64ToBytes(text, variant?)` (`base64` by default, or `base64url`), `bytesToHex` and `hexToBytes`; `encoding/text.ts` has `textEncodings` (`base64`, `base64url`, `hex`, `url`) with `encodeText(text, encoding)` and `decodeText(encoded, encoding)`; `encoding/utf8.ts` (not exported) is a strict UTF-8 codec. Byte results are `Uint8Array<ArrayBuffer>`, which `crypto.subtle.digest` accepts. Everything that can fail returns `{ ok: true, value } | { ok: false, error }` with a code for P8-04a2 to localise: `invalidCharacter`, `invalidLength`, `invalidPadding`, `malformedPercent`, `invalidUtf8`, `loneSurrogate`; `encodeText` can only fail with `loneSurrogate`. Decoding is lenient about whitespace, missing Base64 padding and hex case (assumptions in the feature doc). Also touched: features/network-tools.md (assumptions).

#### [x] P8-04a2 Encoders UI
- **Files:** `apps/web/src/features/tools/encoders/**` + tests, `apps/web/src/app/tools/encoders/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`, the tools page of P8-01c (link)
- **Do:** encoding picker (Base64, Base64 URL-safe, hex, URL) with a plain and an encoded field converted live in both directions; invalid input shows the localised message of its error code and leaves the other field alone; linked from the tools page of P8-01c.
- **Done:** component tests: typing in either field updates the other, switching the encoding re-encodes the plain text, invalid encoded input shows its message.
- **Assumption:** only the chosen encoding is kept in the URL params, not the entered text: it may be a token or password, and URLs end up in the browser history and server logs.
- **Notes (done 2026-12-20):** `EncodersForm` (`features/tools/encoders/encoders-form.tsx`) on `/tools/encoders`, linked from the tools page as the third entry. The encoding is a radio group; the URL param `encoding` holds it, and a missing or unknown value means Base64. Both fields are `CodeArea` text areas (`code-area.tsx`, monospace, no spell check or auto-capitalisation), because `TextField` of the auth forms is a single-line input. Only the field being edited can show a message; switching the encoding encodes the text field again and clears a message of the encoded field. Texts under `tools.encoders` in sk/en, one message per `EncodingError`. Also touched: features/network-tools.md (assumptions).
- **Ctx:** features/network-tools.md. **Deps:** P8-04a1, P8-01c, P0-07a

#### [x] P8-04a3 Hashes UI
- **Files:** `apps/web/src/features/tools/hashes/**` + tests, `apps/web/src/app/tools/hashes/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`, the tools page of P8-01c (link)
- **Do:** SHA-1, SHA-256, SHA-384 and SHA-512 of a text (UTF-8) or a local file via `crypto.subtle.digest`, each shown in hex and Base64 (P8-04a1); everything stays in the browser, the file is never uploaded; a result that arrives after the input changed is dropped; linked from the tools page of P8-01c.
- **Done:** tests with known SHA vectors (empty input, `abc`, text with diacritics); component tests: text and file input, an unreadable file shows a message, a late result does not replace a newer one.
- **Assumption:** the entered text is not kept in the URL params (same reason as P8-04a2).
- **Notes (done 2026-12-20):** `HashesForm` (`features/tools/hashes/hashes-form.tsx`) on `/tools/hashes`, linked from the tools page after the encoders. A radio group picks text or file; the URL param `source` holds only that choice. `compute-hashes.ts` has `hashText` and `hashFile`, which return the digests or an error code (`loneSurrogate`, `fileFailed`); the algorithms run one after another, because WebCrypto copies its input and a file may be large. The text field is `CodeArea` of the encoders. While typing, the previous digests stay (dimmed) until the new ones are ready; digests of a file are never shown for another one. Opening the file picker clears the chosen file, otherwise the browser reports no change when the same file is chosen again. Texts under `tools.hashes` in sk/en. Also touched: features/network-tools.md (assumptions).
- **Ctx:** features/network-tools.md. **Deps:** P8-04a1, P8-01c, P0-07a

#### P8-04b Whoami & ports catalogue
Split on 2026-12-13 (size rule) into b1–b4: two unrelated tools, each with a library or API part and a web page, plus tests and sk/en texts, were ~20 files. "Deps: P8-04b" elsewhere means all four are merged.

#### [x] P8-04b1 Whoami route
- **Files:** `packages/core-schemas/src/tools.ts` (+ `index.ts`), `apps/backend/src/modules/tools/whoami.routes.ts` + test, `apps/backend/src/app.ts` (registration), `docs/SECURITY.md` §2 (I4)
- **Do:** `GET /api/tools/whoami` for a full session → `{ ip, ipVersion: 4 | 6, headers: [{ name, value }] }`, headers sorted by name. `ip` is `request.ip` (trusted proxy only); an IPv4-mapped IPv6 address (`::ffff:a.b.c.d`) is returned as IPv4. Left out of the echo: `cookie`, `authorization`, `proxy-authorization` and the proxy headers `x-forwarded-*`, `x-real-ip`, `forwarded`, `via`; the list is named in SECURITY.md I4. The response is not logged.
- **Done:** tests over `app.inject`: no session → 401 (the route-enumeration test covers it too), `cookie`/`authorization`/proxy headers are missing from the response while ordinary ones (`user-agent`, `accept-language`) are returned, IPv4, IPv6 and IPv4-mapped clients, `X-Forwarded-For` used only from a trusted proxy.
- **Ctx:** SECURITY.md §2 (I4) and §4, features/network-tools.md. **Deps:** P0-06a
- **Notes (done 2026-12-13):** contract `whoamiResponseSchema` (`WhoamiResponse`, `RequestHeader`) in `core-schemas`; header names are lower case, a repeated header is one entry joined with `, `. The route has no dependencies, so `buildApp` registers it in every role, like the health and setup routes; it still needs a full session. The interface suffix of a link-local IPv6 client (`%eth0`) is dropped. A trusted proxy that sends something other than an IP address is a misconfiguration and answers 500. Also touched: `plugins/auth.test.ts` (the route is named in the enumeration test), features/network-tools.md.

#### [x] P8-04b2 Whoami UI
- **Files:** `apps/web/src/features/tools/whoami/**` + tests, `apps/web/src/app/tools/whoami/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`, the tools page of P8-01c (link)
- **Do:** page with the IP address, its version and a table of the request headers, loaded through the API client; loading and error states with retry like the System page (P0-12b); linked from the tools page of P8-01c.
- **Done:** component tests: address and headers shown, error state with a working retry.
- **Notes (done 2026-12-20):** `WhoamiView` (`features/tools/whoami/whoami-view.tsx`) on `/tools/whoami`, linked from the tools page after the VLSM planner; `whoami.ts` reads `GET /api/tools/whoami` through the API client, like the System page. The System page has no retry button, so the error state here follows the dashboard widgets instead: the message of `loadErrorMessage` and a "Try again" button that refetches (disabled while loading). Header names and values are shown in monospace and wrap instead of scrolling sideways; a request without headers shows a message instead of an empty table. Texts under `tools.whoami` in sk/en.
- **Ctx:** features/network-tools.md. **Deps:** P8-04b1, P8-01c, P0-07a

#### [x] P8-04b3 Ports catalogue library
- **Files:** `packages/core-nettools/src/consts/**`, `packages/core-nettools/src/index.ts`
- **Do:** `as const` catalogue of ~60 common ports (`id`, `port`, `protocols` TCP/UDP, `service`), checked against the IANA Service Name and Transport Protocol Port Number Registry (an entry whose common use differs from its IANA registration is marked as such); the OSI and TCP/IP layers with their mapping and example protocols; `searchPorts(query)` matching an exact port number, or part of the service name regardless of case. No notes or other sentences here: UI texts live in `core-i18n` under the entry's `id` (P8-04b4).
- **Done:** table tests for the search (number, name, case, surrounding whitespace, empty query returns all, no match); catalogue tests: unique ids, ports within 1–65535, at least one protocol each; every OSI layer maps to a TCP/IP layer.
- **Ctx:** features/network-tools.md. **Deps:** P0-01c
- **Notes (done 2026-12-14):** `consts/ports.ts` has `commonPorts` (64 entries in port order, typed `CommonPort`), `CommonPortId` for the notes of P8-04b4 and `searchPorts`; `consts/layers.ts` has `osiLayers` (7 to 1, each with its `tcpIpLayer` and examples) and `tcpIpLayers`. Every entry was compared with the IANA registry CSV of 2026-12-14. The mark is the optional `ianaMismatch`: `otherService` (Oracle 1521, Kubernetes 6443, HTTPS alternate 8443) or `unassigned` (WireGuard 51820). `protocols` lists what the service really uses, not every protocol IANA registers. Also touched: features/network-tools.md.

#### [x] P8-04b4 Ports & layers UI
- **Files:** `apps/web/src/features/tools/ports/**` + tests, `apps/web/src/app/tools/ports/page.tsx`, `packages/core-i18n/src/{sk,en}.ts`, the tools page of P8-01c (link)
- **Do:** searchable table (port, protocol, service, note) with the search text in the URL params, a message when nothing matches, and the OSI/TCP-IP layer reference below it; sk/en note for every catalogue `id` (a missing note fails the typecheck); linked from the tools page of P8-01c.
- **Done:** component tests: search filters the table, the search is restored from the URL, empty result shows its message.
- **Ctx:** features/network-tools.md. **Deps:** P8-04b3, P8-01c, P0-07a
- **Notes (done 2026-12-20):** `ports-cheat-sheet.tsx` (search field, URL param `search`, message when nothing matches) with `port-table.tsx` and `layer-reference.tsx` (OSI 7 to 1, the TCP/IP cell spans the OSI rows it covers). The note check is `Readonly<Record<CommonPortId, string>>` in the web page rather than an import of `core-nettools` into `core-i18n`, so the dictionaries keep no package dependency; the IANA mark is shown as a sentence under the note (`ianaMismatch` texts). Also touched: features/network-tools.md (Assumptions).

---

## Phase 9 — Polish

#### [ ] P9-01 Drizzle 1.0 upgrade (only if P0-04a pinned 0.x)
- **Done:** full suite green, migration diff empty. **Deps:** Drizzle 1.0 GA

#### [ ] P9-02 Accessibility pass
- **Do:** keyboard navigation, focus states, contrast (WCAG AA), reduced motion, VoiceOver check on iPhone. Split per area (nav, forms, charts) if larger than the size rule.

#### [ ] P9-03 Smoke E2E
- **Do:** Playwright smoke suite (login via virtual authenticator, calendar renders, capture flow) in CI against the compose stack. Adds `@playwright/test` — justify at task start.

---

## Risks & mitigations
| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | Inbound 80/443 blocked by a host or provider firewall (public IPv4 + DNS checked 2026-12-09) | App unreachable, no webhook/TLS | Closed 2026-12-10: Let's Encrypt validated from the internet and the iPhone on mobile data reached 80 and 443 (P0-10d) |
| R2 | Memory pressure (7.8 GB server) | OOM kills | Images built in CI; memory limits; Postgres tuning; single backend process |
| R3 | Server or provider outage | Missed notifications | Expiry semantics; Healthchecks.io alert (D6) |
| R4 | iOS evicts push subscription (ITP) / push unreliable | Missed push | Declarative Web Push; critical types also via Telegram; System page shows subscription health |
| R5 | football-data free scores delayed | Late result notifications | Accepted by the owner (D7); €12/mo plan possible later without code changes |
| R6 | Jolpica limits decrease / volunteer outage | F1 data stale | Low request budget; caching; OpenF1 fallback for schedule/results (2023+ format) |
| R7 | OpenF1 free access changes | Comparison/outline missing | Permanent cache of fetched data; features degrade gracefully |
| R8 | Drizzle 1.0 transition | Upgrade churn | Pin stable; isolated upgrade task P9-01 |
| R9 | Fastify not yet tested on Node 26 | Runtime issue | CI on Node 26 from P0-02; fallback Node 24 image |
| R10 | Lockout (lost passkeys + codes) | No access | Second passkey, recovery codes in password manager, CLI reset via server access |
| R11 | Spoiler leak through a new surface | Ruined match | Single domain rule; integration test covering every surface; checklist item |
| R12 | Scope creep for a solo developer | Never finishing | MVP cut; phases independently shippable; small subtasks (D12) |
| R13 | Another service listening on 80/443 | Caddy cannot bind 80/443 | Closed 2026-12-10: ports were free before the deploy; afterwards only `docker-proxy` listens on 80/443 (P0-10d) |

## Decisions confirmed by the owner
| # | Date | Decision |
|---|---|---|
| D1 | 2026-11-25 | Each PL round has two main matches: Liverpool's match + the headline match ("šláger kola"); if Liverpool would be in the headline, another match is chosen by both teams' table positions. Formal rule: [features/football.md](features/football.md#main-matches-of-the-pl-round--core-domainfootballmain-matches). |
| D2 | 2026-11-25 | The headline match gets the same notifications as favourites (kickoff push 60 min before, result to Telegram). |
| D3 | 2026-11-25 | The morning brief also lists yesterday's results of followed events (spoiler-aware). |
| D4 | 2026-11-25 | Spoiler mode protects **only followed events**; other results are always visible. |
| D5 | 2026-11-25 | Server has a static public IP with the domain's DNS pointing to it; port forwarding available. |
| D6 | 2026-11-26 | Off-site backups to **Backblaze B2** (owner already has an account); outage and backup monitoring with **Healthchecks.io**. |
| D7 | 2026-11-26 | Delayed football scores on the free tier are acceptable (no paid plan). |
| D8 | 2026-11-26 | The app is served at the root of the owner's existing subdomain (`APP_DOMAIN`, kept only in `.env`). The current placeholder page served by Apache on the same server is replaced; Apache is disabled in P0-10d. |
| D9 | 2026-11-26 | Server CPU architecture unknown for now → multi-arch images until the owner confirms it. |
| D10 | 2026-11-26 | Public GitHub repository `my-space`; commits use the GitHub noreply e-mail; no personal data in the repo (real locations, domain, e-mail) — such values live only in `.env` or in app settings. |
| D11 | 2026-11-26 | One branch + PR per subtask (`feat/<id>-<slug>`); the planning docs are committed once as a separate `docs:` commit on `main`. |
| D12 | 2026-11-26 | The plan is split into small, self-contained subtasks (see "How to work this plan"). |
| D13 | 2026-11-26 | The owner already has working remote access to the server and can deploy from anywhere. |
| D14 | 2026-12-09 | The production server is a **VPS** (Ubuntu 24.04, x86_64, 7.8 GB RAM, public IPv4 on its interface), not the home server. Supersedes D5 (port forwarding), the Apache part of D8 (no Apache on the VPS) and D9 (images `linux/amd64` only). Facts: DEPLOYMENT.md §2. |
| D15 | 2026-12-09 | Host security (SSH, firewall, OS updates) is managed by the owner outside this project; project docs and tasks cover only what the app needs on the host. The owner connects over SSH from anywhere (phone). |

### Confirmed assumptions (2026-11-26)
| # | Rule |
|---|---|
| A1 | Headline selection: prefer matches between two teams of {6 listed teams} ∪ {4 highest-placed non-listed teams}; among them the lowest sum of table positions wins; if no such match, the lowest position sum among all non-Liverpool matches. Table = after the previous matchday. |
| A2 | Main-match decisions are frozen per matchday; a postponed headline keeps its status and is not replaced. |
| A3 | Matchday 1 uses the previous season's final table; promoted teams rank below all teams from that table. |
| A5 | Auto-reveal 24 h counts from the event's finish time. |
| A6 | *(Modified by owner.)* One **primary** weather location (always in the brief, first on the dashboard); every other location has a **show in brief** toggle (default off). No seeded locations. |
| A7 | Sports iCal includes all F1 sessions (incl. practice) and followed football matches. |
| A8 | Morning brief time is exempt from quiet hours; deadline reminders default to 08:00. |
| A9 | The server runs 24/7. |

## Open questions
| # | Question | Blocks |
|---|---|---|
| — | *None open. Q4 (server CPU) answered 2026-12-09: x86_64 (D14).* | — |

## Deployment records
*(Filled in by owner subtasks: P0-10d network checks and smoke test, P0-11b backup facts, P1-01c and P3-07c iPhone checks, P4-04 checklist.)*

### 2026-12-09 Server inventory (owner, read-only script)
Production VPS checked before P0-10d; facts recorded in DEPLOYMENT.md §2. Summary: x86_64, 7.8 GB RAM, 94 GB free disk, Ubuntu 24.04.5; public IPv4 on `eth0` and the `APP_DOMAIN` A record matches it; 80/443 free; all external services reachable over HTTPS. The same day the owner installed Docker Engine (official apt repository; `hello-world` ran, service enabled and active), Compose v5.8.1, `age` 1.1.1 and `rclone` 1.60.1 (Ubuntu apt), and created `/opt/projectu`.

### 2026-12-10 First production deploy (P0-10d)
- Stack files fetched from `main` into `/opt/projectu`; `.env` written with generated hex secrets (`chmod 600`, `docker compose config` clean); `./ops/deploy.sh` deployed tag `main`.
- `docker compose ps`: backend, web and postgres `healthy`, caddy `Up` (no healthcheck). Only `docker-proxy` listens on 80/443 (IPv4 and IPv6).
- Let's Encrypt certificate (issuer `YE1`) obtained about 5 s after Caddy created its ACME account; valid until 2027-03-10.
- `curl -I`: HTTP → 308 to HTTPS; `/login` returns 200 with HSTS, `nosniff`, Referrer-Policy, Permissions-Policy, COOP, nonce CSP and `no-store`; no `Server` header. `Via: 1.1 Caddy` was still present → removed in the `Caddyfile` in the same task. `/api/health/ready` → `{"status":"ready"}`.
- Internet scanners probed the domain seconds after issuance (Certificate Transparency); setup was completed right after the deploy.
- iPhone, mobile data: `http://` redirected to the HTTPS login. `/setup` completed with a Face ID passkey; recovery codes stored in the password manager. `SETUP_TOKEN` removed and the backend recreated; `POST /api/auth/setup/options` → 404.
- PWA added to the Home Screen; Face ID login works from the installed app; the status bar is readable with the `default` style (P0-08 assumption confirmed). Airplane mode: the app shows the offline page.
- Healthchecks.io receives the heartbeat.

### 2026-12-10 Backups set up (P0-11b)
- B2: private bucket; custom lifecycle rule for all files: hide 30 days after upload, delete 7 days after hiding. Server key `projectu-server` created with the B2 CLI (throwaway `python:3.13-slim` container), scoped to the bucket with `listBuckets,listFiles,readFiles,writeFiles`; `b2 key list --long` confirmed it (the web UI showed it only later).
- `rclone` 1.60.1 (apt) could not authorise with that key (`not currently supported on API version number 1`); replaced by v1.76.0 from rclone.org after verifying the signed `SHA256SUMS`. With `rclone.conf` (`chmod 600`): test upload and listing worked, `deletefile --b2-hard-delete` failed with `401 unauthorized` as intended.
- `age` key pair generated on the PC with `age` 1.4.0; the first (default post-quantum `age1pq1…`) key was rejected by the server's `age` 1.1.1 and replaced by an X25519 key (`-pq=false`) before anything was encrypted. Round trip checked on the PC; identity in the password manager plus a printed copy.
- Healthchecks check `backup` (period 1 day, grace 2 h); `AGE_RECIPIENT`, `RCLONE_DESTINATION`, `HEALTHCHECKS_BACKUP_URL` in `.env`; `ops/backup.sh` and the systemd units installed.
- The first manual runs failed and were recorded as failures in `backup_run`: the old backend image without `backup:record` (fixed with `./ops/deploy.sh`), the empty `AGE_RECIPIENT` and the post-quantum key. Manual run at 19:38 succeeded: `db-20261210-1937.dump.age` (78 708 B) and `secrets-20261210-1937.tar.age` (30 920 B) in B2, run recorded as success; the Healthchecks `backup` check turned green. `projectu-backup.timer` enabled (next run Fri 2026-12-11 02:30 CET).
- Timer test: a drop-in added a second `OnCalendar=` a few minutes ahead; the timer started the service at 19:57:01 (`list-timers` LAST), the run succeeded (`db-20261210-1957.dump.age`, 79 180 B; no new secrets archive, the weekly rule held), was recorded and pinged Healthchecks. Drop-in removed; next run 02:30.

### 2026-12-10 First restore drill (P0-11c2)
- `ops/restore-test.sh` fetched from the branch `feat/p0-11c2-restore-drill`; run with `sudo` from an SSH terminal on the image with P0-11c1; identity pasted from the password manager.
- Newest dump in B2: `db-20261210-1957.dump.age` (79 180 B, the P0-11b timer test). It restored into the throwaway `postgres:18`: 23 tables, 391 rows, among them 4 applied migrations (the dump predates migration `0004` of P0-11c1), `app_settings` 1, `webauthn_credential` 1, `recovery_code` 10, `backup_run` 3 and the `pgboss` schema (180 jobs, 2 schedules).
- Recorded as `restore_drill`, success, 79 180 bytes.

### 2026-12-14 Web Push on the iPhone (P1-01c)
- After the merge and deploy of P1-01c, Settings → Notifications still said that the server has no VAPID keys. Cause: `/opt/projectu/compose.yaml` was older than P1-01a2 and did not pass `VAPID_*` to the backend; `ops/deploy.sh` does not update the stack files. Fixed by fetching the current `compose.yaml` from `main` (DEPLOYMENT.md §3).
- iPhone, iOS 27.2.1, production: the test notification arrived while the app was open, and a tap on it opened the app.
- 2026-12-20: a push received with the app closed (the *Done* of P1-01c) confirmed by the owner.
