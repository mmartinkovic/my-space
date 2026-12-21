# Feature: Deadlines & assignments

## User stories
- As the owner, I track assignments with subject, due date, priority and status, and see a countdown.
- As the owner, I get reminders 3 days and 1 day before (configurable globally and per deadline).

## Rules
- Fields: title (1–200), subject (optional, from `subject` list managed in Settings), `due_at` (date + time, default time 23:59 local), priority low/medium/high (default medium), status open/done, notes.
- List views: "Open" (sorted by `due_at`, overdue first in red), "Done" (last 60 days), filter by subject.
- Countdown (`formatCountdown` in `core-i18n`): "in 2 d 4 h" (≥ 1 day), "in 3 h 20 min" (< 1 day), "overdue by 1 d" (largest unit only), "now" (under a minute before or after). A zero second unit is left out ("in 1 d"). It counts elapsed time, rounded towards zero. The sentence and the short units come from the dictionary, because `Intl.RelativeTimeFormat` formats a single unit only.
- **Reminder schedule** (`core-domain/reminders`): for each offset N in `reminder_offsets_days ?? settings.deadline_reminder_offsets_days`, reminder at local date `(due local date − N days)` at `settings.deadline_reminder_time` (08:00), converted to UTC. Skip a reminder if its time is in the past at planning time or not before `due_at`. `expires_at = due_at`.
- Re-planning on create/update (due date, offsets, status): pending reminders not in the new desired set → cancelled; new ones inserted; sent ones untouched.
- Marking done cancels pending reminders; re-opening re-plans.
- Reminder text: title "📚 [PRPR] Zadanie 3", body "O 3 dni (pi 28. 11. 23:59)".

## Edge cases
- Deadline created 2 days before due with offsets {3,1} → only D-1 is planned.
- Due at 07:30 with offset 1 → reminder previous day 08:00 (fine). Due at 06:00 same-day reminders don't exist (offsets are ≥ 1 day).
- DST weekend between reminder and due date — local times preserved (tests).
- Quiet hours don't affect 08:00 default; if the user sets reminder time to 23:00 → deferred to 07:00 next day, expired if past due.

## Assumptions (P2-01a2, 2026-12-14)
- Notes are limited to 4000 characters at the API, like the body of an inbox item.
- `GET /api/deadlines` without a `status` returns the "Open" list.
- Marking a deadline done that is already done keeps its original completion time.
- The API accepts an archived subject on a deadline; only the form hides archived subjects (P2-01c).
- A `subjectId` that does not exist is answered with 400 `unknown-subject`, because the mistake is in the request body; 404 `deadline-not-found` is only for the deadline itself (P2-01a3).

## Assumptions (P2-01b1, 2026-12-20)
- The countdown reads "o 2 d 4 h" and "1 d po termíne" in Slovak.
- "now" also covers the first minute after the due time.

## Assumptions (P2-02b1, 2026-12-21)
- The reminder text (`renderDeadlineReminder`) names the deadline in the title (without a subject "📚 Zadanie 3") and the time left with the due time in the body, in English "In 3 days (Fri 28 Nov, 23:59)". Both channels get the same text, and the push opens `/school`.
- The time left is in whole calendar days in `app_settings.timezone`, counted from the send time: "Dnes", "Zajtra", "O 2 dni". It is not the countdown of the list ("o 3 d 15 h"), which would be wrong as soon as the message is read later.
- A reminder rendered at or after the due time says "Po termíne". The dispatcher expires reminders at `due_at`, so only a race can show it.

## Acceptance criteria
- [x] Unit tests for reminder computation (offsets, past skipping, DST, custom per-deadline offsets, empty array = none).
- [ ] Integration test: updating `due_at` reschedules pending reminders; marking done cancels them.
- [ ] Deadlines appear in the morning brief and the school iCal feed.
