# Feature: Notifications (channels, routing, quiet hours)

Pipeline: [ARCHITECTURE.md §5](../ARCHITECTURE.md#5-notification-pipeline). Channels: [ADR 0006](../decisions/0006-push-strategy.md).

## User stories
- As the owner, I choose per notification type whether it goes to Web Push, Telegram, both, or nowhere.
- As the owner, I am not disturbed between 22:00 and 07:00, but nothing important is lost.
- As the owner, I enable Web Push on my iPhone from the installed Home Screen app.

## Default routing
| Type | Web Push | Telegram | Lead time / trigger | Quiet hours |
|---|---|---|---|---|
| `morning_brief` | ✅ | ✅ | `brief_time` (07:00) | exempt (explicitly scheduled) |
| `deadline_reminder` | ✅ | ✅ | D-3 and D-1 at 08:00 | deferred |
| `football_kickoff` | ✅ | ❌ | 60 min before (favourites + PL headline match) | deferred; expires at kickoff |
| `football_result` | ❌ | ✅ | when status becomes finished (favourites + PL headline match) | deferred to 07:00 |
| `f1_session_start` | ✅ | ❌ | 30 min before Q, SQ, Sprint, Race; +120 min before Race | deferred; expires at session start |
| `f1_result` | ❌ | ✅ | when results are available (Q, SQ, Sprint, Race) | deferred to 07:00 |
| `budget_limit` | ✅ | ✅ | category crosses 80 % and 100 % of monthly limit | deferred |
| `system` | ❌ | ✅ | source failing ×3, backup failed, security events | **security events exempt**, others deferred |

All of the above editable in Settings → Notifications (type × channel matrix, lead times via `event_reminder_rule`, quiet hours start/end).

## Rules
- Quiet hours window may wrap midnight (22:00–07:00). A notification due inside the window is moved to the window end; if that is after `expires_at`, it is marked `expired` (shown on the System page, not sent).
- Rendering happens at send time in the user's locale; spoiler rule applied (see spoiler-mode.md).
- Web Push payload: Declarative Web Push JSON (`web_push: 8030`, `notification.title`, `.body`, `.lang`, `.navigate` absolute deep link, repeated in `.data.navigate` for the service worker; top-level `app_badge` = number of open deadlines due within 3 days), below 2 KB: a longer body is cut with "…", a title at 100 characters. `TTL` = seconds until `expires_at` (default 12 h).
- Telegram messages use HTML parse mode with escaped dynamic text; messages with a hidden result include an inline button "👀 Watched" (`callback_data = watch:<eventId>`).
- Push subscription UI: shown only when `display-mode: standalone` on iOS; permission requested only on button tap.
- Test button per channel ("Send test notification"). Web Push: `POST /api/push/test` sends to every subscribed device and returns how many deliveries succeeded, failed, or removed a dead subscription. Telegram: `POST /api/telegram/test` sends one message to the allowed chat and returns `{ status: "delivered" }` or `{ status: "failed", reason }` with reason `rejected`, `rate-limited` or `unreachable`; without the bot token or the allowed chat the route does not exist (404).

## Settings API
- `GET /api/notifications/settings` → `{ quietHours: { start, end }, preferences: { type, channel, enabled }[] }`: times as `HH:mm`, all 16 type × channel pairs, a pair without a row as disabled.
- `PATCH /api/notifications/settings` takes `quietHours` (both times) and / or the `preferences` to change, stores them in one transaction and answers the full settings. Pairs left out keep their state. An empty body, an empty list or the same pair twice is refused with 400. Full session, no step-up. Changed quiet hours also apply to notifications already deferred (see Assumptions).

## Assumptions
- A quiet hours window includes its start and excludes its end: with 22:00–07:00, 22:00 is quiet and 07:00 is not.
- Equal start and end mean an empty window (quiet hours off), not a 24-hour one.
- A deferral that would land exactly on `expires_at` expires right away: the notification would already be stale when the dispatcher picks it up again.
- Quiet-hours exemption is a fixed rule in `core-domain` (`isQuietHoursExempt`), not a setting: `morning_brief` and `system` notifications with reason `security_event` are sent at once; every other type, including any added later, is deferred.
- DST follows [ADR 0011](../decisions/0011-time-handling.md): a skipped boundary moves forward by the gap, a repeated one counts at its first occurrence only. A window lying entirely in the skipped hour does not occur that night.
- Planning: a cancelled notification that becomes desired again (a match un-postponed, a reminder offset added back) is revived as pending with a clean retry count; a notification whose expiry has already passed when it is planned is not created, and a pending one is cancelled; sent, failed, expired and sending notifications are never changed by a planner.
- Web Push is always sent with `Urgency: high` (P1-01b): every push is something to show now, and Apple may hold back lower urgencies to save battery.
- Retries (P1-02d): when no channel delivers, the notification is tried again after 1, 5 and 15 minutes, then it is failed; no retry is planned past `expires_at`. When one of two channels delivers, the notification counts as sent and the other one is not retried.
- A due notification whose type has no enabled channel is closed as `expired`, not `cancelled`: a cancelled one would be revived by the next planning run, and switching a channel on later would send old notifications.
- The channels are read when a notification is sent, so a change of the matrix also applies to notifications planned or deferred earlier.
- New quiet hours count from the next dispatcher run, also for notifications already deferred (P1-02e2): the change puts them back to the time they were due before the deferral, and the next run sends them, defers them to the new end or closes them as expired. Saving the same quiet hours again or changing only the matrix moves nothing, and a planned retry keeps its time.
- After a crash while sending, the notification is resumed 10 minutes later, for the channels that have not delivered yet.
- Telegram messages (P1-03b1) show the title in bold and the body below it. A title over 256 characters is shortened with "…", then the body, so that the whole message fits Telegram's 4096 characters.
- A Telegram message whose answer is lost (timeout, broken connection) counts as failed like any other error. If no other channel delivered, the retry may send it a second time: the Bot API has no key to recognise a repeated message.
- The test notification ignores quiet hours and the type × channel matrix, opens the app's start page and is rendered in `app_settings.locale`.
- The Telegram test message (P1-03b5) follows the same rules and has the same layout as a notification (bold title, body below). Telegram refusing the call with a `4xx` other than `429` (wrong token, unknown chat, bot blocked) is `rejected`; a `5xx`, an answer that cannot be read, a timeout or a failed connection is `unreachable`. A failed test counts as a failure of the `telegram` source on the System page, like any other call.
- Web Push is "on" for a device when the browser has a subscription and the server still lists it; after the server deleted a dead one, the button to enable it is offered again. The server's id of the device's subscription is kept in `localStorage`, because the API never returns the endpoint.
- Removing a device from the list (P1-01d) deletes only the server's subscription, so nothing is sent to it any more. The browser's own subscription and the notification permission stay: the server cannot reach another device's browser, and on the device in use "Enable on this device" saves the same subscription again without a prompt. An enabled device gets its automatic label back, not an earlier rename.
- Where push cannot be enabled (iPhone browser tab, unsupported browser, blocked permission), one line says why instead of the button. The test button is always there, because it sends to every subscribed device.
- A tap on a notification shown by the service worker reuses an open window of the app; a URL outside the app opens the start page.
- The "Telegram" section of Settings → Notifications (P1-03b6) always offers the test button, whatever the webhook status above it says (P1-04b5): sending needs the bot token and the chat id, but no webhook secret. A missing token or chat id is reported after the tap, like each failure reason.
- Settings → Notifications (P1-02e3): each switch of the type × channel matrix is saved on its own as soon as it is tapped, with no save button; it is disabled while its change is saved. "Not sent anywhere" describes what is stored, so it appears once the change that switched off the last channel is saved.

- System texts (P1-03b2, `renderSystemNotification`): the same title and body on both channels. A failing source says "football-data.org opakovane zlyháva" without a count, because the text is rendered later than the 3rd failure and more may have followed; a failed backup carries no details. Both open `/system`. A security event has the title "Bezpečnostná udalosť" and the event name of the security log as the body, followed by "Ak to nebolo od teba, …" (remove unknown passkeys and end unknown sessions in Settings → Security), and opens `/settings/security`. The wording avoids the grammatical gender of the owner.
- Failing source (P1-03b3): the 3rd failure in a row creates the notification, due at once and expiring after 24 hours; there is at most one per source and day in `app_settings.timezone`, also when the source recovers and fails again. A source that still fails on the next local day is reported again, so one that fails before and after midnight during quiet hours brings two messages at 07:00. There is no message when a source recovers.
- Security events (P1-03b4): a completed setup, an added passkey, a used recovery code and regenerated recovery codes create one notification each, due at once and without expiry. A recovery therefore brings two messages: the code was used, a passkey was added. The message does not say which passkey or from which IP address; Settings → Security does.
- Failed backup (P1-03b7): recording a failed run of kind `backup` creates the notification in the same transaction, due at once and expiring after 24 hours; at most one per day in `app_settings.timezone`, counted from the time the failure is recorded. The nightly backup runs in the default quiet hours, so the message arrives at 07:00, also when a later manual run succeeded in the meantime. A failed restore drill creates none. When the database cannot be reached, the failure is not recorded and only Healthchecks.io reports it.
- Sports texts (P3-08a, `renderSportsNotification`): kickoff = teams as the title, "Výkop: 18:30 · Premier League" as the body; F1 session = "Monaco Grand Prix · Kvalifikácia", "Začiatok: 15:00". The start is the event's current local time (not "in 60 min", which a deferral would make wrong), with the date when the event is not on the local day of sending.
- Football results have the competition as the title and "Liverpool – Arsenal 2:1" (extra time "po predĺžení", penalties "p. pk.") or, when hidden or without a score yet, "Liverpool – Arsenal skončil" as the body.
- F1 results list the top 3 in a push and the top 10 in Telegram; when hidden or without a classification they say "Výsledky sú k dispozícii".
- The "👀 Watched" button (sk "👀 Pozreté") is added only while the result is hidden; a message that already shows the result has no button.

## Edge cases
- Event time changes after planning → pending notification rescheduled; already-sent kickoff notification is not resent.
- Event cancelled/postponed → pending notifications cancelled; optional Telegram info message "Match postponed".
- All push subscriptions dead (iOS evicted) → delivery fails, Telegram still delivers (for types routed to both); the System page says that notifications are not enabled on any device and links to Settings → Notifications.
- Server down over a scheduled time → after restart, overdue but unexpired notifications are sent; expired ones are not.

## Acceptance criteria
- [ ] Changing a match kickoff by 2 h moves the pending kickoff notification by 2 h (integration test).
- [x] A notification due at 23:30 with no expiry is sent at 07:00; one expiring at 23:45 is marked expired.
- [x] A redelivered dispatch (simulated crash after claim) does not send the same channel twice.
- [ ] iPhone receives a push while the PWA is closed (manual test, recorded in PLAN).
