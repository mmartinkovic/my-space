# Feature: Quick capture (inbox)

## User stories
- As the owner, I capture a thought or link in two taps (app) or one message (Telegram).
- As the owner, I triage the inbox later: turn an item into a deadline or an expense, or archive it.

## Rules
- Item = `body` (1–4000 chars) + optional first `http(s)` URL extracted from the body. Source `app` | `telegram`.
- Capture UI: floating "+" button on every screen → single textarea, Enter (desktop) / "Save" (mobile). Optimistic insert.
- Inbox list: open items, newest first; badge with count on the nav item.
- Triage actions:
  - **→ Deadline**: opens the deadline form pre-filled (title = first line of body, notes = body); on save, item `status=converted`, `converted_deadline_id` set — in one transaction.
  - **→ Expense**: opens the expense form; body parsed with the same amount/category parser as Telegram for pre-fill.
  - **Archive**: `status=archived`.
  - **Delete**: hard delete.
- Archived/converted list available under a "History" tab (last 90 days).
- Links are displayed (`rel="noopener noreferrer"`), never fetched by the server (no previews — SSRF avoidance).

## Edge cases
- Converting fails validation → item stays open.
- Target deadline later deleted → item keeps `converted` status with null reference ("target deleted").

## Assumptions (P2-03a2, 2026-12-20)
- A link ends at whitespace, quotes or angle brackets. Punctuation after it and a closing bracket it did not open are not part of it; the scheme is stored in lower case, the rest as typed.
- `http(s)` inside a compound scheme (`git+https://`) counts as another scheme and is ignored, and so is a domain without a scheme (`www.example.com`).
- `GET /api/inbox` takes `view` = `open` (default) or `history`.
- Only an open item can be archived or converted; an item in any status can be deleted. Deleting a converted item keeps its deadline.

## Assumptions (P2-03a3, 2026-12-20)
- `POST /api/inbox/:id/archive` answers 200 with the item, `POST /api/inbox/:id/convert-to-deadline` 200 with `{ item, deadline }`: both change an existing item. An item that is no longer open gets 409 `inbox-item-not-open`, a missing one 404 `inbox-item-not-found`.

## Acceptance criteria
- [ ] Capture from app and Telegram both appear in the inbox.
- [x] Conversion is atomic (integration test: failing deadline insert leaves item open).
- [x] URL extraction unit-tested (no URL, one URL, multiple URLs → first, non-http schemes ignored).
