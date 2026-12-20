# Security

Single-user app, publicly reachable from the internet, hosted on a VPS. Assets worth protecting: personal data (deadlines, budget, notes), the ability to send messages to the owner (Telegram/push), the server itself, and API keys.

## 1. Trust boundaries
| Boundary | Crossing | Control |
|---|---|---|
| Internet → Caddy | all traffic | TLS 1.2+, HSTS, only ports 80/443 published (Caddy) |
| Caddy → backend/web | internal Docker network | backend/web/postgres not published on host ports |
| Browser → API | authenticated requests | session cookie + Origin check + zod validation |
| Telegram → webhook | unauthenticated POST | secret header + chat allowlist + rate limit + dedupe |
| Calendar app → iCal | unauthenticated GET | unguessable rotatable token, schedule-only data |
| Backend → external APIs | outbound | keys from env, timeouts, response validation |
| Server → B2 | backups | encrypted with `age` before upload |

## 2. Threat model (STRIDE-lite)
| # | Threat | Example | Mitigation |
|---|---|---|---|
| S1 | Spoofing the owner | Stolen session cookie, phishing | Passkeys (phishing-resistant, UV required); `__Host-` cookie `HttpOnly; Secure; SameSite=Lax`; 30-day expiry; session list + revoke; step-up for sensitive actions |
| S2 | Spoofing Telegram | Forged webhook POST to add expenses/notes | `X-Telegram-Bot-Api-Secret-Token` compared in constant time; `message.chat.id` and `from.id` must equal `TELEGRAM_ALLOWED_CHAT_ID`, otherwise ignore (200, no reply); rate limit 60/min |
| S3 | First-run takeover | Attacker registers the first passkey before the owner | Setup requires `SETUP_TOKEN` (env, ≥ 32 random bytes) and only works while zero credentials exist; deploy with the token, complete setup immediately, then remove the token from env |
| T1 | Tampering with requests | Mass assignment, invalid values | zod schemas on every body/query/param with `.strict()`; DB CHECK constraints as second line |
| T2 | CSRF | Cross-site form POST using the cookie | `SameSite=Lax`; state-changing routes accept only `application/json`; `Origin` header must equal `APP_ORIGIN` on non-GET requests (else 403); no state changes on GET |
| T3 | XSS | Note/link content injecting script | React escaping; no `dangerouslySetInnerHTML`; strict nonce-based CSP; links rendered with `rel="noopener noreferrer"` and only `http(s)` schemes |
| R1 | Repudiation / unnoticed access | "Was that login me?" | `auth_event` audit log; Telegram alert on new passkey, recovery-code use, setup, iCal rotation |
| I1 | Information disclosure via iCal | Leaked webcal URL | Token 32 bytes base64url, stored hashed; schedule only (no results, no notes, deadline titles only in school feed); rotation in settings; `last_accessed_at` shown |
| I2 | Error/log leakage | Stack traces, tokens in logs | Generic error bodies; pino `redact` for `authorization`, `cookie`, `x-telegram-bot-api-secret-token`, `token`, query `token`; iCal path token masked in Caddy/app logs |
| I3 | Secret leakage | Keys committed or sent to the client | Secrets only in `.env` (git-ignored, `chmod 600`); `.env.example` without values; web gets no keyed secrets (VAPID public key served by API); CI uses GitHub Actions secrets only for registry push |
| I4 | "My IP & headers" tool leaks | Echoing cookies back | Endpoint is authenticated; leaves `cookie`, `authorization`, `proxy-authorization` and the proxy headers `x-forwarded-*`, `x-real-ip`, `forwarded`, `via` out of the echo (`omittedHeaders` in `apps/backend/src/modules/tools/whoami.routes.ts`); the response is not logged |
| D1 | Brute force / flooding | Login, recovery codes, webhook, iCal spam | `@fastify/rate-limit` (see §6); Caddy request body limit 1 MB; recovery codes 80-bit entropy |
| D2 | Upstream quota exhaustion | Bug loops calling football-data | Per-source token bucket below provider limit; jobs are singleton; cache-first reads |
| E1 | Privilege escalation via recovery session | Recovery-scoped session reading data | `scope='recovery'` allows only passkey registration endpoints; 15-min expiry; upgraded to full session only after a new passkey is registered |
| E2 | Server compromise via dependencies | Malicious package | Minimal dependency list (ARCHITECTURE.md §11), lockfile committed, `pnpm audit` in CI, Renovate/Dependabot weekly, containers run as non-root with read-only root FS where possible |
| E3 | SSRF | User-provided URL fetched by server | The server never fetches user-provided URLs (inbox links are stored only); outbound hosts are fixed per integration. Only exception: Web Push endpoints, restricted to the push-service hosts in §4 "Push endpoints" |

## 3. Authentication design
See [ADR 0005](decisions/0005-auth-passkeys.md). Flows:
1. **Setup** (once, again after `auth:reset`): `POST /api/auth/setup/options` with `SETUP_TOKEN` (first setup) or the reset token → registration ceremony → verify → store credential → generate 10 recovery codes (shown once) → full session.
2. **Login**: `POST /api/auth/login/options` (discoverable credentials, no username) → `POST /api/auth/login/verify` → new session (old session rotated).
3. **Step-up**: same assertion flow with existing session → `elevated_until = now + 10 min`.
4. **Recovery**: `POST /api/auth/recovery` with a code → `recovery` session (15 min) → register new passkey → full session; Telegram alert.
5. **Lockout last resort**: on the server, `docker compose run --rm backend node src/cli.ts auth:reset` deletes all credentials, recovery codes, sessions and challenges and prints a one-time `SETUP_TOKEN`-equivalent valid 15 min. Requires physical/SSH access.
6. **Logout**: deletes session row; "log out everywhere" deletes all sessions.

Challenges are single-use, 5-minute TTL, stored server-side. `expectedOrigin = APP_ORIGIN`, `expectedRPID = WEBAUTHN_RP_ID`. Sign counter checked (0 allowed for synced passkeys per spec).

Implementation (P0-06c1): `apps/backend/src/modules/auth/challenge.repository.ts` issues 32 random bytes per ceremony and consumes them with a single `DELETE … RETURNING` matched on challenge + kind, so a challenge is gone after the first verification attempt (success or failure) and of two concurrent attempts only one gets it; an expired row is deleted too and treated like an unknown one. `recovery-codes.ts` generates the codes from `crypto.randomBytes` (10 bytes → 16 RFC 4648 base32 characters, shown as `XXXX-XXXX-XXXX-XXXX`), normalises input (drops whitespace and `-`, upper-cases, then requires exactly 16 base32 characters) and stores only `SHA-256(normalised code)`; a new batch replaces the old one in one transaction. Config: `WEBAUTHN_RP_ID` must be the host of `APP_ORIGIN` or a parent domain of it (`localhost` in dev), `SETUP_TOKEN` is optional and, when set, at least 43 characters of `[A-Za-z0-9_-]`.

Implementation (P0-06c2): `apps/backend/src/modules/auth/webauthn.service.ts` wraps `@simplewebauthn/server`. Registration options use a challenge from the challenge repository, `residentKey: 'required'`, `userVerification: 'required'`, attestation `none`, only ES256 and RS256, and a timeout equal to the 5-minute challenge lifetime. Verification reads the challenge from `clientDataJSON` (zod-parsed), consumes it **before** checking anything else (unknown/consumed/expired → 400 `challenge-expired`), then verifies with `expectedOrigin = APP_ORIGIN`, `expectedRPID = WEBAUTHN_RP_ID`, user presence + verification required and the same two algorithms; every other rejection → 400 `passkey-verification-failed` (the library's reason stays in the error `cause`, never in the response). Tests use the software ES256 authenticator in `apps/backend/test/webauthn-authenticator.ts`.

Implementation (P0-06c3): `apps/backend/src/modules/auth/setup.routes.ts`. Both routes first answer 404 `setup-unavailable` when `SETUP_TOKEN` is unset or a passkey exists, then compare `setupToken` with `timingSafeEqual` over the SHA-256 digests of both values (wrong → 401 `invalid-setup-token`). Options returns registration options for `app_settings.webauthn_user_handle`, which `setup.repository.ts` generates on the first options request (an `UPDATE … WHERE webauthn_user_handle IS NULL`, so concurrent requests agree) and keeps from then on. Verify validates the body with `setupVerifyRequestSchema` (nickname trimmed, 1–60 chars), verifies the passkey (challenge consumed first), rejects a challenge that belongs to a session (`challenge-expired`), then in one transaction locks the `app_settings` row (`SELECT … FOR UPDATE`), re-checks that no credential exists (else 404, nothing written), inserts the credential and replaces the recovery codes. After the commit it creates a full session (`__Host-session` cookie, 30-day `Max-Age`), writes `auth_event` `setup_completed` with the nickname as detail and returns the 10 codes in display form — the only place they ever appear.

Implementation (P0-06d1): `webauthn.service.ts` also runs the authentication ceremony. Options use an `authentication` challenge, `userVerification: 'required'`, the challenge lifetime as timeout and **no `allowCredentials`**, so the authenticator offers the owner's discoverable passkeys without a username. Verification consumes the challenge first (a registration challenge never matches, → 400 `challenge-expired`), looks the passkey up by its credential ID in `credential.repository.ts` (not registered → 400 `unknown-passkey`), then verifies the assertion with `expectedOrigin = APP_ORIGIN`, `expectedRPID = WEBAUTHN_RP_ID`, user presence + verification required and the stored public key and counter. The library rejects a counter that does not grow unless both the stored and the reported counter are 0 (synced passkeys); the use is then recorded with an `UPDATE … WHERE` that repeats this rule (new counter, backup state, `last_used_at`), so of two concurrent assertions with the same counter only one succeeds. Every other rejection → 400 `passkey-verification-failed`, with the reason in the error `cause` only.

Implementation (P0-06d2): `apps/backend/src/modules/auth/login.routes.ts` and `logout.routes.ts`. `POST /api/auth/login/options` takes no body and returns the authentication options (`authenticationOptionsSchema`). `POST /api/auth/login/verify` takes `{ response }` (`loginVerifyRequestSchema`), verifies it with the WebAuthn service and rejects a challenge that belongs to a session (a step-up challenge, → 400 `challenge-expired`). Every verification failure (a 400 from the service) writes `auth_event` `login_failed` with the error code as detail before the error is answered; malformed bodies (400 `validation`) are not recorded. On success the session the request's cookie points at, if any (full or recovery), is deleted, a new full session is created, `login_succeeded` is written with the passkey nickname and the answer is 204 with a fresh `__Host-session` cookie. `POST /api/auth/logout` deletes the request's session, `POST /api/auth/logout/everywhere` deletes every session; both need a full session, answer 204 with the cookie cleared (`Max-Age=0`) and write `session_revoked` (detail `logout` or `logout everywhere: N sessions`). The cookie helpers (`readSessionToken`, `writeSessionCookie`, `clearSessionCookie`) live in `plugins/auth.ts`. A process without the `api` role registers none of these routes.

Implementation (P0-06e1): `apps/backend/src/modules/auth/step-up.routes.ts` and `step-up.ts`. Both routes need a full session. `POST /api/auth/step-up/options` takes no body and returns authentication options (`authenticationOptionsSchema`) on a challenge bound to the request's session. `POST /api/auth/step-up/verify` takes `{ response }` (`stepUpVerifyRequestSchema`) and verifies it like a login (challenge consumed first, then passkey lookup, signature, user verification and counter); a challenge without a session (login) or of another session → 400 `challenge-expired`. On success `session.elevated_until = now + 10 min` and the answer is `{ elevatedUntil }` (ISO 8601 UTC, `stepUpResponseSchema`). Sensitive routes call `assertSteppedUp({ session: sessionOf(request), now })`, which answers 403 `step-up-required` unless `elevated_until` is later than `now`; the client then runs the step-up and retries.

Implementation (P0-06e2): `apps/backend/src/modules/auth/credentials.routes.ts`, persistence in `credential.repository.ts`. Every route needs a full session. `GET /api/auth/passkeys` → `{ passkeys }` oldest first (`passkeyListResponseSchema`: id, nickname, device type, backup state, `createdAt`, `lastUsedAt`; never the credential ID or public key). Adding needs step-up on **both** requests: `POST /api/auth/passkeys/options` (no body) returns registration options for `app_settings.webauthn_user_handle` with every registered passkey in `excludeCredentials`, on a challenge bound to the request's session; `POST /api/auth/passkeys/verify` takes `{ nickname, response }` (`passkeyAddVerifyRequestSchema`), checks the step-up window before the challenge is touched, verifies the registration (challenge consumed first), rejects a challenge without a session (setup) or of another session (400 `challenge-expired`), inserts the passkey with `ON CONFLICT (credential_id) DO NOTHING` (already registered → 409 `passkey-already-registered`), writes `auth_event` `passkey_added` (nickname) and answers 201 with the passkey. `PATCH /api/auth/passkeys/:id` takes `{ nickname }` (trimmed, 1–60 chars) and answers 200 with the passkey. `DELETE /api/auth/passkeys/:id` needs step-up; in one transaction it locks the `app_settings` row (`SELECT … FOR UPDATE`, the same lock setup takes), reads the registered passkeys, answers 404 `passkey-not-found` for an unknown id and 409 `last-passkey` when it is the only one, otherwise deletes it; then `passkey_removed` (nickname) and 204. A malformed id (not a UUID) → 400 `validation`; an unknown one → 404 `passkey-not-found` for both PATCH and DELETE.

Implementation (P0-06e3): `apps/backend/src/modules/auth/sessions.routes.ts`. Both routes need a full session. `GET /api/auth/sessions` → `{ sessions }` (`sessionListResponseSchema`): every session whose `expires_at` is later than now — full and recovery — most recently seen first, each with id, scope, client kind, `createdAt`, `lastSeenAt`, `expiresAt`, user agent, IP and `current: true` for the session of the request; never the token or its hash. `DELETE /api/auth/sessions/:id`: the request's own session is revoked like logout (no step-up, 204 with the cookie cleared, `auth_event` `session_revoked` with detail `logout`); any other id needs step-up first (403 `step-up-required`), then the row is deleted (204, cookie untouched, `session_revoked` with detail `revoked session <id>`); no row with that id → 404 `session-not-found`, a malformed id (not a UUID) → 400 `validation`.

Implementation (P0-06f1): `apps/backend/src/modules/auth/recovery.routes.ts`. `POST /api/auth/recovery` is public (rate limit 5 / hour) and takes `{ code }` (`recoveryRequestSchema`, at most 64 characters). The code is normalised (`normalizeRecoveryCode`) and consumed with one `UPDATE recovery_code SET used_at = now WHERE code_hash = … AND used_at IS NULL RETURNING`, so a code works once and of two concurrent uses only one succeeds. A malformed, unknown, used or replaced code → 400 `invalid-recovery-code` (one answer for all) and `auth_event` `login_failed` with detail `invalid-recovery-code`. On success the session the request's cookie points at, if any, is deleted (other sessions stay), a `recovery` session is created (15 min, never extended, cookie `Max-Age` 900 s), `recovery_code_used` is written and a security alert is sent through the `SecurityAlertSender` hook of `security-alert.ts` (P1-03b4 below); a failing sender is logged and never fails the request. The answer is 204 with the `__Host-session` cookie. The auth hook answers the recovery session with 403 `recovery-session` on every protected route except the passkey registration routes of P0-06f2. The code is never logged or returned.

Implementation (P0-06f2): the recovery passkey routes in `recovery.routes.ts`. The auth hook admits **only** a recovery session to them (a full session → 403 `recovery-session-required`; an expired or missing one → 401). `POST /api/auth/recovery/passkey/options` (no body) returns registration options for `app_settings.webauthn_user_handle` with every registered passkey in `excludeCredentials`, on a challenge bound to the recovery session. `POST /api/auth/recovery/passkey/verify` takes `{ nickname, response }` (`recoveryPasskeyVerifyRequestSchema`), verifies the registration (challenge consumed first) and rejects a challenge without a session (setup) or of another session (400 `challenge-expired`; the recovery session stays, so the owner can start again). Then it deletes the recovery session — if it is already gone (a concurrent verification or a revocation from the sessions list), 401 and nothing is stored — inserts the passkey (`ON CONFLICT DO NOTHING`; already registered → 409 `passkey-already-registered`), creates a full session (30 days), writes `auth_event` `passkey_added` (nickname) and answers 204 with the new `__Host-session` cookie.

Implementation (P0-06f3): `POST /api/auth/recovery-codes` in `recovery.routes.ts` (no body). It needs a full session (a recovery session → 403 `recovery-session`) and an open step-up window (else 403 `step-up-required`, nothing changes). It generates 10 new codes and, in one transaction, deletes every stored code — used and unused — and inserts the new hashes (`issueRecoveryCodes`), so every earlier code answers 400 `invalid-recovery-code` from then on. Then it writes `auth_event` `recovery_codes_regenerated` (no detail), sends a `recovery_codes_regenerated` security alert through the same hook as a code use (a failing sender is logged, never fails the request) and answers 200 `{ recoveryCodes }` (`recoveryCodesResponseSchema`, the shape of the setup answer) — the only place the new codes appear; they are never logged.

Implementation (P0-06g1): `apps/backend/src/modules/auth/reset.ts`, CLI command `auth:reset` in `src/cli.ts`. `resetAuth({ db, now })` runs one transaction that first locks the `app_settings` row (`SELECT … FOR UPDATE`, the lock setup and passkey deletion take; a missing row aborts before anything is deleted), then deletes every WebAuthn challenge, session (full and recovery), passkey and recovery code, stores `SHA-256(token)` of a new token (32 random bytes, base64url, 43 characters) in `app_settings.setup_token_hash` with `setup_token_expires_at = now + 15 min` — replacing the token of an earlier reset — and writes `auth_event` `auth_reset` (ip and user agent NULL, detail `removed N passkeys, N recovery codes, N sessions`). Any failure rolls everything back. `webauthn_user_handle` stays. The CLI prints the counts, the token, its expiry and the next step (`<APP_ORIGIN>/setup`); the token appears only in that output, never in a log or in the database. Setup accepts the token from P0-06g2 on.

Implementation (P0-06g2): `setup.routes.ts` + `setup.repository.ts`. The setup routes are registered in every `api` process, with or without `SETUP_TOKEN` (a worker-only process answers 404 `setup-unavailable`). Each request is checked in this order: a passkey exists → 404 `setup-unavailable`; a reset token is stored → the given token must match it (`timingSafeEqual` over the SHA-256 digests) and `setup_token_expires_at` must be later than now, else 401 `invalid-setup-token` — the env `SETUP_TOKEN` is not consulted at all, also not when the stored token has expired; no reset token stored → the env `SETUP_TOKEN` decides (unset → 404 `setup-unavailable`, wrong → 401). Verify repeats the whole check inside its transaction after locking the `app_settings` row (the lock `auth:reset` takes), so a reset during the ceremony invalidates the replaced token (401, nothing written); on success the same transaction stores the passkey and recovery codes and sets `setup_token_hash` / `setup_token_expires_at` back to NULL, so the reset token works for exactly one completed setup. A failed verification (bad passkey, wrong challenge) leaves the reset token stored for another attempt within its 15 minutes.

Implementation (P1-03b4): security alerts. After a completed setup, a passkey added in Settings or by a recovery session, a used recovery code and regenerated recovery codes, the route calls `sendSecurityAlert` (`modules/auth/security-alert.ts`) once the action and its `auth_event` are stored. The sender, `createSecurityAlertSender` in `modules/notifications/system.ts`, stores one `system` notification with reason `security_event` per event (key `system:security:{uuid}`, due at once, no expiry); the next dispatcher run sends it through the channels enabled for `system`, also in quiet hours. Rejected attempts send none. A failed insert is logged at `error` with the kind of the event and leaves the answer unchanged; `auth_event` is then the only record. The message names the event only, not the IP address or the passkey nickname: both are in Settings → Security.

### Assumptions (P1-03b4, 2026-12-20)
- Switching off every channel of `system` in the notification settings also silences security alerts; the events stay in the security log.

### Assumptions (P0-06g2, 2026-11-30)
- An expired reset token answers 401 like a wrong one, not 404: setup is still pending, and the operator runs `auth:reset` again. A token is valid strictly before `setup_token_expires_at`.
- `SETUP_TOKEN` unset no longer disables the setup routes (replaces the P0-06c1 assumption below): they answer 404 until `auth:reset` stores a token, so recovering from a lockout needs no change to `.env`.
- The `setup_completed` audit entry does not say which token opened setup; the preceding `auth_reset` entry shows that a reset happened.

### Assumptions (P0-06g1, 2026-11-30)
- The reset runs whether or not a passkey exists, so it also works when a first setup never completed.
- An expired token stays stored until the next reset or setup completion; setup rejects it (P0-06g2), and while it is stored the env `SETUP_TOKEN` cannot open setup either (owner decision). The operator runs `auth:reset` again for a fresh token.
- The CLI sends no Telegram alert: it needs shell access to the server, the security-alert hook lives in the API process, and the following setup is audited and alerted (`setup_completed`).
- The audit detail counts passkeys, recovery codes and sessions; deleted challenges are short-lived ceremony state and not counted there.

### Assumptions (P0-06f3, 2026-11-30)
- The answer is 200, not 201: the codes are the result of an action, not an addressable resource.
- The step-up window stays open after a regeneration, as after the other step-up actions.
- The batch is replaced before the audit entry is written: if writing it fails, the request answers 500, the old codes are already gone and the owner regenerates again (while still signed in with a passkey).

### Assumptions (P0-06f2, 2026-11-30)
- The recovery session is deleted before the passkey is stored, so one recovery session can register at most one passkey and a revocation during the ceremony always wins. The price: if storing the passkey fails (e.g. 409 for a passkey that is already registered, which `excludeCredentials` normally prevents), the recovery session is gone and the owner uses another code — or signs in with the passkey that is already registered.
- Verify answers 204 like a login (no passkey in the body); the client loads `GET /api/auth/passkeys` with its new full session.
- A recovery sends two security alerts (P1-03b4): one when the code is used and one when the new passkey is added, because a used code alone does not say that the recovery was completed.
- The new full session keeps the client kind of the recovery session and records the user agent and IP of the verify request.

### Assumptions (P0-06f1, 2026-11-30)
- The code is consumed before the session is created: if creating the session fails, the code is gone and the owner uses the next one. Never letting a code work twice matters more.
- A failed recovery attempt reuses the `login_failed` kind (no own enum kind); the detail `invalid-recovery-code` tells it apart from a failed passkey login.
- The `auth_event` entry of a used code carries no detail: neither the code nor its hash belongs in the audit log, and the remaining number of codes is not counted yet.
- A request that already carries a full session loses it when it uses a code, like a login rotation; using a code while signed in has no use case.

### Assumptions (P0-06e3, 2026-11-30)
- Recovery sessions are listed too, so a recovery session opened by someone else is visible and can be revoked; a recovery session itself cannot call these routes (403 `recovery-session`).
- The step-up check comes before the id lookup: without step-up every other id answers 403, so the route does not reveal which session ids exist.
- User agent and IP are the ones recorded when the session was created; they are not updated on later requests. `lastSeenAt` moves at most once per hour (sliding expiry).
- An expired row that the cleanup job has not purged yet is not listed, but revoking it by id still deletes it (204): the outcome — the session cannot be used — is the same.
- Revoking another session does not notify that client; its next request simply gets 401.

### Assumptions (P0-06e2, 2026-11-30)
- The step-up window is checked on the options request as well as on verify: the client learns that a step-up is needed before the owner goes through the passkey prompt, and verify still rejects a window that closed during the ceremony.
- Deleting a passkey does not end any session: sessions are not bound to the passkey that created them. The owner can revoke sessions separately (P0-06e3).
- Renaming is not written to `auth_event` (the enum has no kind for it, and a nickname is cosmetic); it is logged at `info` with the passkey id.
- There is no upper limit on the number of passkeys: every addition needs a full session plus step-up and is audited.
- Adding a passkey sends a security alert (P1-03b4); renaming and deleting one send none, the `auth_event` entry of a deletion is the record.

### Assumptions (P0-06e1, 2026-11-30)
- Step-up is not written to `auth_event`: the enum has no kind for it, and the sensitive actions it unlocks are audited themselves (`passkey_added`, `passkey_removed`, `session_revoked`, …). Rejected step-ups are logged at `warn` with the error code.
- The session token is not rotated on step-up: the token was issued by the server at login, so there is nothing to fix; only `elevated_until` changes.
- A second step-up restarts the window at `now + 10 min`; the window never stacks. A new login (session rotation) starts without step-up.
- The window ends exactly at `elevated_until`: a request at that instant needs a new step-up.

### Assumptions (P0-06d2, 2026-11-30)
- "Log out everywhere" needs no step-up: a holder of a stolen session can only sign everyone out (themselves included), and the owner signs back in with a passkey.
- Logout reuses the `session_revoked` event kind; the detail tells logout, "everywhere" and the later revocation of a single session (P0-06e) apart.
- Login rotation deletes the request's old session only after the new login is verified; a failed login leaves the old session untouched.
- Login and logout answer 204 without a body; the client learns the result from the status and the cookie.

### Assumptions (P0-06d1, 2026-11-30)
- A passkey that is not registered gets its own code `unknown-passkey`, so the client can tell the owner that this passkey was removed (e.g. after `auth:reset`). Credential IDs are random, so the code reveals nothing useful; the challenge is still consumed.
- The assertion's `userHandle` is not compared with `app_settings.webauthn_user_handle`: there is one owner and every registered passkey belongs to them, so the credential lookup identifies the user.
- A counter regression (possible cloned authenticator) is answered like any failed verification; P0-06d2 records failed logins in `auth_event` (`login_failed`).

### Assumptions (P0-06c3, 2026-11-30)
- The "setup closed" check comes before the token check, so after setup both routes answer 404 whatever token is sent; anonymous callers learn only that setup is over.
- The WebAuthn user handle is stored at the first options request, not at verify: options must already send it, and an abandoned ceremony leaves only this random, non-personal value behind.
- Session and audit event are written after the setup transaction commits. If either fails, setup is still complete (the passkey and codes are stored) and the owner signs in with the passkey; the client gets a 500 and never sees the codes, so it should regenerate them after signing in (P0-06e).
- Transports outside the WebAuthn L3 list are dropped, not rejected, so a browser reporting a new transport can still register.
- A worker-only process (`BACKEND_ROLES=worker`) answers the setup routes with 404.

### Assumptions (P0-06c2, 2026-11-30)
- The passkey's `user.name` and `user.displayName` are `WEBAUTHN_RP_NAME`: the app has one owner and the label must not carry personal data.
- `user.id` is `app_settings.webauthn_user_handle` (32 random bytes from `generateUserHandle()`); P0-06c3 decides when it is generated and stored.
- Transports are stored as reported by the browser (empty array when absent); the request schema in P0-06c3 restricts their values.

### Assumptions (P0-06c1, 2026-11-30)
- Issuing a challenge first deletes all expired challenges, which keeps `webauthn_challenge` small without a cleanup job.
- A verification attempt for the wrong ceremony kind does not match (and does not delete) a challenge of the other kind.
- The config cannot tell a registrable domain from a public suffix (e.g. `co.uk`); browsers reject such an RP ID, so the check only enforces "host or parent domain of `APP_ORIGIN`".
- `SETUP_TOKEN` unset = setup disabled; the routes (P0-06c3) answer 404 like after a completed setup.

## 4. Authorization
Single user → authorization = "has a valid full session". Enforced by a Fastify `onRequest` hook registered globally: **every route is authenticated unless it is on the explicit public allowlist**:

| Public route | Protection |
|---|---|
| `GET /api/health/live`, `/api/health/ready` | no data returned |
| `POST /api/auth/setup/*` | zero credentials + reset token from `auth:reset` (15 min) or, while none is stored, `SETUP_TOKEN` |
| `POST /api/auth/login/*`, `POST /api/auth/recovery` | rate limit |
| `POST /api/telegram/webhook` | secret header + chat allowlist |
| `GET /ical/{feed}/{token}.ics` | token |
| `GET /api/push/vapid-public-key` | public by nature |

A test enumerates all registered routes and fails if a non-allowlisted route answers without a session.

Implementation (P0-06a): the allowlist is `publicRoutes` in `apps/backend/src/plugins/auth.ts` — exact Fastify route patterns, kept in sync with this table (the iCal pattern is added with its route in P3-07). `HEAD` is public exactly when `GET` is. A URL that matches no route also needs a session (401 instead of 404), so anonymous clients cannot map the API. A valid `recovery` session gets 403 `recovery-session` everywhere except the passkey registration routes `POST /api/auth/recovery/passkey/{options,verify}` (`recoverySessionRoutes` in the same file), which in turn accept only a recovery session (full → 403 `recovery-session-required`). The hook runs in `onRequest`, before any body is parsed. Route handlers read the accepted session with `sessionOf(request)`.

Push endpoints (P1-01a3): a Web Push subscription is the one URL the client supplies that the server later POSTs to, so it is the only exception to E3, and a narrow one. `pushSubscribeRequestSchema` (`core-schemas`) accepts an endpoint only when it is `https://`, a lowercase DNS host without port or user info, a path of printable ASCII, at most 2048 characters, and the host is a push service listed in DATA-SOURCES.md §7: exactly `fcm.googleapis.com` or `updates.push.services.mozilla.com`, or a subdomain of `push.apple.com` or `notify.windows.com`. Endpoints that are not already in that form are refused, not normalised, so the host checked is the host connected to. Adding a push service means verifying its host in official docs, adding it to DATA-SOURCES.md §7 and to `pushServiceHosts`. The full endpoint is a capability URL: the API returns only its host (`endpointHost`). The sender (P1-01b) checks the host again before every request, does not follow redirects, and masks the endpoint's path and query in the response samples it logs.

Telegram webhook (P1-04a): `apps/backend/src/modules/telegram/webhook.routes.ts`. The route exists only with the `api` role and `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_ALLOWED_CHAT_ID` and (since P1-04b2, because the bot could not answer without it) `TELEGRAM_BOT_TOKEN` set. Replies (P1-04b2, `modules/telegram/router.ts`) go only to `TELEGRAM_ALLOWED_CHAT_ID`, after the commit; everything interpolated into them is escaped by `tgHtml`, and a failed reply is logged without the token (it is part of the request URL, which is never logged). The secret header is compared with `timingSafeEqual` over the SHA-256 digests in `onRequest`, before the body is read: missing and wrong → the same 401. An update is processed only when both the chat id and the sender id equal `TELEGRAM_ALLOWED_CHAT_ID`; any other gets 200, is not stored and is logged at `warn` with a counter (since process start), without ids, text or names. Accepted updates are recorded in `telegram_update` in the transaction that executes them, so a redelivered or replayed `update_id` does nothing. Message text is never logged.

### Assumptions (P1-04a, 2026-12-13)
- `TELEGRAM_WEBHOOK_SECRET` must have at least 43 characters, stricter than Telegram's 1–256: the route is public, so the secret has to carry 32 random bytes like `SETUP_TOKEN`.
- `TELEGRAM_ALLOWED_CHAT_ID` must be positive, i.e. a private chat: only there is the chat id also the sender's id, which the check requires.
- Setting only one of the two variables is not a startup error, it leaves the webhook off: during setup the secret exists before the chat id is known.

### Assumptions (P1-01a4, 2026-12-11)
- Renaming and deleting a push subscription need a full session but no step-up: a subscription grants no access, and a deleted device subscribes again from its settings.

### Assumptions (P1-01a3, 2026-12-10)
- Besides Apple (the iPhone), the push services of Chrome, Firefox and Edge are allowed, so the desktop browsers can subscribe too; each host is verified in its vendor's docs (DATA-SOURCES.md §7). The legacy pre-VAPID FCM host `android.googleapis.com` is not allowed.
- Keys are accepted with or without `=` padding (web.dev shows padded examples) and stored unpadded; standard-base64 characters (`+`, `/`) are refused.

### Assumptions (P0-06a, 2026-11-30)
- Sliding expiry writes at most once per hour: a full session seen more than an hour ago gets `last_seen_at = now`, `expires_at = now + 30 days` and a fresh cookie `Max-Age`. `last_seen_at` is therefore accurate to an hour.
- The session token is hashed as its base64url string (43 characters); malformed cookie values are rejected without a database query.
- The cookie is always `Secure`; browsers accept that on `http://localhost`, so local development needs no exception.
- Bearer tokens for the future native client (ADR 0005) are not accepted yet.

## 5. Secure headers
Set by Caddy for all responses unless noted:
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` (add `preload` only after confirming all subdomains are HTTPS)
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
- `Cross-Origin-Opener-Policy: same-origin`
- HTML (Next.js proxy, `apps/web/src/proxy.ts`): `Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-{n}' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://cloudflare-dns.com https://dns.google; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`; development adds `'unsafe-eval'` to `script-src`. Style `'unsafe-inline'` was reviewed in P0-07b and stays: the Tailwind CSS is an external file, but Next.js's built-in not-found and error pages render inline `style` attributes and a `<style>` element without a nonce. Scripts stay nonce-only, so the remaining risk is CSS injection, not script execution.
- Page guard (same proxy): a page request without the `__Host-session` cookie is redirected (307) to `/login`; `/login`, `/setup`, `/recovery` and `/offline` are public. Only the presence of the cookie is checked — this is navigation, not access control: pages are rendered without data and the API authenticates every request (§4). In the browser, an `unauthorized` query or mutation loads `/login` as a new document, which drops everything the ended session left in memory (`apps/web/src/features/auth/auth-guard.ts`). The web app manifest and link prefetches skip the proxy.
- Service worker script: `Cache-Control: no-cache, no-store, must-revalidate` (Next.js proxy). The worker stores only the `/offline` page and its static assets, never API responses or other pages. The stored page keeps its CSP header, so its nonce is reused until the next build; the page contains no data and no user input.
- API (backend, `apps/backend/src/plugins/cache-control.ts`): `Cache-Control: no-store` on every answer, errors included; a route whose answer may be cached replaces it (iCal: `private, max-age=900`)

## 6. Rate limits (`@fastify/rate-limit`, in-memory store, key = client IP from trusted proxy)
| Route group | Limit |
|---|---|
| `/api/auth/login/*`, `/api/auth/setup/*` | 10 / min, 50 / day |
| `/api/auth/recovery` | 5 / hour |
| `/api/telegram/webhook` | 60 / min |
| `/ical/*` | 60 / hour per IP |
| Authenticated API | 300 / min |
Fastify `trustProxy` is set to the Caddy container network only, so `X-Forwarded-For` cannot be spoofed from outside.

Implementation (P0-06b): the groups are `rateLimitGroups` in `apps/backend/src/plugins/rate-limit.ts`, matched against the route pattern (keep both in sync); everything else — including unknown URLs and anonymous requests to protected routes — uses the 300 / min budget. One global `onRequest` hook calls `createRateLimit()` limiters of `@fastify/rate-limit`; over the limit → 429 `rate-limited` with `Retry-After` (seconds). The CSRF rule of §2 (T2) is `apps/backend/src/plugins/csrf-origin.ts`: every method except GET/HEAD needs `Origin` exactly equal to `APP_ORIGIN` (else 403 `origin-mismatch`), and Fastify's default `text/plain` parser is removed, so any body that is not `application/json` gets 415. The only Origin exemption is `POST /api/telegram/webhook` (server-to-server, no cookies, secret header). `onRequest` hooks run as rate limit → Origin → session, so floods and foreign requests never reach the session lookup.

### Assumptions (P0-06b, 2026-11-30)
- A group's limits are checked in order and a request counts towards a limit only if all earlier ones let it through: requests rejected by the 10 / min limit do not use up the 50 / day budget.
- Counters live in process memory: a restart resets them, and each backend process counts on its own (one API process is planned).
- IPv6 clients are counted per /64 (plugin default), so one host cannot rotate addresses within its prefix to escape the limit.
- Requests without a body and without `Content-Type` (e.g. a bodyless DELETE) are accepted; the Origin check still applies to them.
- The future native client (bearer tokens, ADR 0005) will need its own rule for the Origin check; until then non-browser clients cannot send state-changing requests.

## 7. Secrets handling
| Secret | Where | Rotation |
|---|---|---|
| `DATABASE_URL` / `POSTGRES_PASSWORD` | server `.env` | manual, on suspicion |
| `SETUP_TOKEN` | server `.env` during setup only | remove after setup |
| `VAPID_PRIVATE_KEY` | server `.env` | rotation invalidates all push subscriptions → re-subscribe |
| `TELEGRAM_BOT_TOKEN` | server `.env` | via @BotFather `/revoke`, then re-run `telegram:set-webhook` |
| `TELEGRAM_WEBHOOK_SECRET` | server `.env` | re-run `telegram:set-webhook` |
| `FOOTBALL_DATA_API_TOKEN` | server `.env` | via provider account |
| iCal tokens | DB (hashed) | in-app rotate |
| `age` private key | **offline** (password manager), never on the server | — |
| B2 application key | `rclone.conf` (`chmod 600`, bucket-scoped, no delete permission) | yearly |

Backend validates all env vars with zod at startup and exits on missing/invalid values. Secrets are never logged, never returned by the API, never sent to the browser.

## 8. Backups & recovery
- Nightly `pg_dump -Fc` → `age -r <public key>` → `rclone copy` to B2 bucket (lifecycle: keep 30 days). The server holds only the public key, so a server compromise cannot decrypt old backups.
- B2 key without delete rights + lifecycle rules → ransomware on the server cannot wipe backups.
- Monthly restore drill into a scratch container (`ops/restore-test.sh`), result recorded in `backup_run`.
- Details: [DEPLOYMENT.md](DEPLOYMENT.md#backups).

## 9. Host (VPS)
Host hardening (SSH, firewall, OS updates) is the owner's responsibility and is managed outside this repository (PLAN D15). What the project itself guarantees on the host:
- Only Caddy publishes ports (80/443); `web`, `backend` and `postgres` are reachable only on the internal Docker network. Docker-published ports bypass `ufw`, so this holds whatever the host firewall does.
- Containers run as non-root with `no-new-privileges`.
- Secrets live in `/opt/projectu/.env` and `rclone.conf` (both `chmod 600`); the `age` private key is never on the server (§7).

## 10. Per-change checklist (also in CLAUDE.md)
- [ ] New route is authenticated, or added to the public allowlist with a written reason.
- [ ] Input parsed with zod at the boundary; output serialised through a response schema.
- [ ] No secret in code, logs, client bundle or error messages.
- [ ] External data validated; failures degrade gracefully.
- [ ] Spoiler rule applied for any output containing results.
