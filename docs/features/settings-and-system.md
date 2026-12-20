# Feature: Settings & System page

## Settings (all persisted server-side)
| Section | Items |
|---|---|
| General | Language (Slovenčina / English), timezone (default Europe/Bratislava) |
| Notifications | Type × channel matrix, quiet hours, morning brief time, deadline reminder offsets + time, event lead times, push subscriptions (list, rename, remove, "Enable on this device", test), Telegram status (webhook info, test) |
| Sports | Spoiler mode per sport, auto-reveal hours, favourite teams, top-listed PL teams, extra top count |
| School | Subjects (code, name, colour, archive) |
| Budget | Categories (name, slug, aliases, default limit, order, archive), monthly overrides |
| Weather | Locations (search, add, reorder, remove), primary location, "show in brief" toggle per location |
| Calendar feeds | Sports & school feed: masked URL, rotate (step-up), last accessed |
| Security | Passkeys (list, add, rename, remove), recovery codes (remaining count, regenerate), active sessions (revoke), sign out (here / everywhere), recent `auth_event`s |

## Assumptions (P2-01a4, 2026-12-14)
- A subject code has 1–16 characters, uppercase letters `A-Z` and digits only (no diacritics, spaces or hyphens). The API rejects lower case instead of converting it.
- A subject name has 1–100 characters.
- A code stays taken while its subject is archived: reusing it means activating or renaming the archived subject.

## System page
- Data sources: last success/failure, consecutive failures, last error.
- Jobs: failed jobs in the last 7 days (name, error, time), next scheduled runs.
- Notifications: last 50 with status and per-channel delivery result; pending upcoming. `GET /api/notifications` → `{ upcoming, recent }`: `upcoming` holds the `pending` and `sending` ones, soonest first; `recent` the `sent`, `failed`, `expired` and `cancelled` ones, latest change first; at most 50 each. An item has its type, status, times, last error and the result of each channel tried. It never names the event or deadline it is about, so the list needs no spoiler rule.
- Backups: last `backup_run`.
- App version (git SHA from image label), DB size.

## Assumptions (P1-02e5, 2026-12-20)
- The notifications stand last on the System page, below the server facts: they load on their own, and up to 100 rows above the other sections would push those out of sight.
- An `expired` notification uses the `warning` colour (it was not sent, but nothing broke), a `failed` one the `accent`.
- The error of an attempt before the successful one is not shown for a `sent` notification.

## Acceptance criteria
- [ ] Every setting change validated by zod and reflected immediately in scheduling (re-plan where relevant).
- [ ] Language switch changes UI and next notification texts.
