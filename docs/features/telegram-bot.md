# Feature: Telegram bot

Source facts: [DATA-SOURCES.md §6](../DATA-SOURCES.md#6-telegram-bot-api).

## User stories
- As the owner, I receive notifications in Telegram as a reliable second channel.
- As the owner, I quickly capture notes and expenses from Telegram.

## Setup
1. Create the bot with @BotFather → `TELEGRAM_BOT_TOKEN`.
2. Find own chat id (send `/start` to the bot; `cli telegram:whoami` prints the id of the last private chat from `getUpdates` *before* the webhook is set) → `TELEGRAM_ALLOWED_CHAT_ID`, then restart the backend.
3. `cli telegram:set-webhook` → `setWebhook(url, secret_token=TELEGRAM_WEBHOOK_SECRET, allowed_updates=["message","callback_query"], drop_pending_updates=true)` + `setMyCommands`. Run it again whenever a command is added.

## Commands (Slovak and English aliases; reply language = app locale)
| Command | Example | Effect |
|---|---|---|
| `/note <text>` (`/n`) | `/note pozrieť VLSM cvičenie https://…` | Inbox item (`source=telegram`); URL extracted |
| plain text (no command) | `kúpiť lístky` | Same as `/note` |
| `/expense <amount> <category> [note]` (`/e`, `/vydavok`) | `/expense 4,50 jedlo obed` | Expense today; reply with confirmation + "↩️ Undo" button |
| `/income <amount> <category> [note]` (`/prijem`) | `/income 120 brigada` | Income today |
| `/today` (`/dnes`) | | Today's brief (re-rendered now) |
| `/deadlines` (`/terminy`) | | Overdue and open deadlines of the next 14 days |
| `/budget` (`/rozpocet`) | | This month: spent vs limit per category |
| `/start` | | Command list (the "Start" button of a new chat sends it) |
| `/help` (`/pomoc`) | | Command list |

Parsing lives in `core-domain/telegram-commands` (pure, unit-tested): amount accepts `4.50`, `4,50`, `4`, `€4.50`, `4.50€`; rejects ≤ 0, > 100 000, more than 2 decimals. Category matched by slug or alias, case- and diacritics-insensitive (`skola` = `škola`). Unknown category → reply with the list of categories.

## Webhook handling
1. Constant-time compare of `X-Telegram-Bot-Api-Secret-Token`; mismatch → 401, before the body is read.
2. zod-parse a minimal `Update` subset (`update_id`, `message{chat.id, from.id, text, date}`, `callback_query{id, from.id, data, message{message_id, chat.id}}`); unknown update types → 200 ignored.
3. `chat.id`/`from.id` ≠ allowlisted → 200, no reply, log at `warn` (counter), nothing stored.
4. `INSERT telegram_update(update_id) ON CONFLICT DO NOTHING` — if not inserted, it's a redelivery → 200.
5. Execute command in the same transaction as its DB writes; the Telegram reply is sent after the commit and after the 200 answer (failure to reply is logged; the write stands).
6. A failing command rolls back with its `telegram_update` row and answers 500, so Telegram delivers the update again.
7. Otherwise always return 200 quickly (< 2 s); heavy work (e.g. `/today` rendering) is fine inline because it reads DB only.
- Expense idempotency: `budget_transaction.idempotency_key` = UUIDv5(update_id).
- Callback data: `watch:<eventUuid>`, `undo-tx:<txUuid>` (undo allowed within 10 min).

## Assumptions
- `/pomoc` is the Slovak alias of `/help`; `/start` has none (P1-04b1).
- A message that starts with `/` and a name is always a command, so a typo such as `/ntoe` gets the unknown-command hint and is not saved as a note. A `/` alone or followed by a space is plain text (P1-04b1).
- `/start` and `/help` give the same reply: a bold heading and one line per command with its aliases and description (`telegram.commands` in core-i18n, reused by `setMyCommands`). Messages without text and button presses get no reply (P1-04b2).
- The language of a reply is read after the commit, so a reply always uses the current `app_settings.locale` (P1-04b2).
- `/deadlines` starts with the overdue open deadlines, as the app's list does. The 14 days are calendar days in the owner's time zone, so the list ends with the whole 14th day after today. Text after the command is ignored. A list too long for one message ends with "+N more" (P2-04).
- A note is dated by when its message was sent, not when Telegram delivered it. `/note` without a text and a text over 4000 characters are not stored; the reply says why (P2-04).
- `telegram:whoami` shows the id and the time of the newest private message, and warns when other private chats wrote too, because anyone can write to a bot. It prints no names: a sender chooses them freely (P1-04b3).
- The bot menu lists each command once, under its name; aliases work but are not listed. It is sent without `language_code`, so a change of the app language needs `telegram:set-webhook` again (P1-04b3).
- The two CLIs do not touch `data_source_status`; a failed call is printed with Telegram's description (P1-04b3).

## Edge cases
- Message edited → `edited_message` not subscribed; ignored.
- Telegram 429 on send → retry after `retry_after` (from response `parameters`), max 3.
- Bot blocked by user → delivery fails, System page shows it.

## Acceptance criteria
- [x] Forged request without/with wrong secret → 401; correct secret but foreign chat → ignored, nothing stored.
- [ ] Same `update_id` delivered twice → one inbox item / one expense.
- [ ] Parser unit tests cover all formats above and error replies.
- [ ] Inline "Watched" reveals the result by editing the original message.
