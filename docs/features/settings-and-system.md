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

## Telegram status (P1-04b4)
`GET /api/telegram/status` (full session) → one `status`:

| `status` | Meaning | Also returns |
|---|---|---|
| `not-configured` | The server lacks the bot token, the webhook secret or the allowed chat id; Telegram is not asked | — |
| `unreachable` | No usable answer from Telegram within 5 s | — |
| `registered` | Telegram delivers to this app | `pendingUpdateCount`, `lastDeliveryError` (`{ at, message }` or `null`) |
| `other-url` | Telegram delivers to another address | `pendingUpdateCount` |
| `not-registered` | The bot has no webhook | `pendingUpdateCount` |

Assumptions (2026-12-20):
- `not-configured` covers every case in which the server does not accept the webhook, also a token without the secret or the chat id.
- `unreachable` also covers a token Telegram refused and a request to wait (429). The test message tells these apart.
- For `other-url` the last delivery error is left out: it belongs to the other address and its text could name it.
- `lastDeliveryError` can be older than the last successful delivery, so the UI shows its time.
- The 5 s limit covers the request. Before it, the call can wait for other calls to Telegram in the shared limiter (1.1 s each).
- A failed check counts as a failure of the `telegram` source on the System page, like any other call.

In Settings → Notifications (P1-04b5) the "Telegram" section shows the state in words, the number of waiting updates and the last delivery error with its time. When messages do not reach the app, it also shows the commands to run on the server: `telegram:whoami` and `telegram:set-webhook` for `not-configured`, only `telegram:set-webhook` for `other-url` and `not-registered`.

Assumptions (P1-04b5, 2026-12-20):
- `not-configured`, `other-url` and `not-registered` use the `warning` colour, `unreachable` the `accent` like a failed request, with a button to try again.
- The text of the delivery error is shown as Telegram wrote it, in English.
- The test message stays available in every state: it needs no webhook.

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
