# Data sources

Verified against official documentation on **2026-11-25**. "Unverified" means the docs did not state it; verify before relying on it (the implementing task lists the check). Never call an endpoint not listed here without first checking official docs and adding it here.

Common rules for every backend integration:
- HTTP via `fetchJson` (`apps/backend/src/integrations/http/`): native `fetch`, 10 s timeout, `User-Agent: projectu-dashboard` (no version, no personal data), redirects are not followed. URLs never appear in logs or errors: they can hold secrets (Telegram) or coordinates.
- Every response parsed with a zod schema in `apps/backend/src/integrations/<source>/schemas.ts`; parse failure = source failure (logged with sample, never crashes the process).
- Per-source token-bucket limiter (`createLimiter`) set **below** the documented limit; a bucket lets through `burst + window / intervalMs` requests per window, so count the burst in (10/min → e.g. burst 2, one token per 7.5 s). A source with two limits gets two buckets. `429` pauses the source for `Retry-After` (60 s without it); calls during the pause fail at once without a request.
- Responses cached in `api_cache`; on failure serve last good data with `stale: true`.
- Health tracked in `data_source_status` by `fetchJson`; from 3 consecutive failures → system notification (Telegram), at most one per source and local day. Calls refused during a pause and calls aborted by the worker are not failures.

---

## 1. Open-Meteo (weather)

| | |
|---|---|
| Docs | <https://open-meteo.com/en/docs>, terms <https://open-meteo.com/en/terms>, licence <https://open-meteo.com/en/licence> |
| Auth | None (free tier) |
| Limits | < 10 000 calls/day, 5 000/h, 600/min, 300 000/month; per IP. >10 variables or >2 weeks per location counts as multiple calls |
| Pricing | Free = **non-commercial only**, no uptime guarantee |
| Licence | Data CC BY 4.0 — **UI must show "Weather data by Open-Meteo.com" linking to https://open-meteo.com/** next to weather data |
| CORS | `access-control-allow-origin: *` (tested 2026-11-25) — but we call it from the backend to cache |

Endpoints we use:
- `GET https://api.open-meteo.com/v1/forecast?latitude=<lat1>,<lat2>,<lat3>&longitude=<lon1>,<lon2>,<lon3>&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=Europe/Bratislava&forecast_days=3`
  - Comma-separated coordinates → **one call for all configured locations**; response is an array in the same order (tested). Real coordinates are never stored in the repository — locations are added in the app (Settings → Weather).
  - `current` identifiers are the hourly variable names (docs list labels; identifiers confirmed by a live request).
  - `forecast_days` 0–16 → F1 weekend forecast available when the race is ≤ 16 days away.
- `GET https://geocoding-api.open-meteo.com/v1/search?name=<q>&count=5&language=sk&countryCode=SK` — for adding locations in settings. Attribution "location data based on GeoNames" (CC BY).
- WMO weather codes (0, 1–3, 45/48, 51–57, 61–67, 71–77, 80–86, 95–99) mapped to icons/text in `core-i18n`.

Cache: 30 min (current), 3 h (daily/weekend). Calls/day ≈ 50 → far below limits.
Fallback: last cached forecast with "stale" badge; brief omits weather section with a note if older than 6 h.

---

## 2. football-data.org (football)

| | |
|---|---|
| Docs | <https://docs.football-data.org/general/v4/index.html>, coverage <https://www.football-data.org/coverage>, pricing <https://www.football-data.org/pricing>, policies <https://docs.football-data.org/general/v4/policies.html> |
| Auth | Header `X-Auth-Token: <token>` (free registration) |
| Limits | Free: **10 requests/min**. Quota headers on every response (recorded 2026-12-20): `X-Requests-Available-Minute` and `X-RequestCounter-Reset` (seconds). The docs call the first one `X-RequestsAvailable`, which is not sent. The remainder can be one too high (the 1st and 2nd request of a minute both reported 9) |
| Free tier | 12 competitions: **PL, PD (La Liga), CL**, BL1, SA, FL1, DED, PPL, ELC, BSA, WC, EC. "Scores delayed", "Schedules delayed" (delay not documented). No line-ups/scorers/bookings (that is "Free + Deep Data", €29/mo) |
| Not covered | FA Cup (FAC), League Cup (FLC), Copa del Rey (CDR) — paid tiers only (exact tier unverified). **Out of scope** by user decision |
| Terms | No terms/attribution page found (unverified). Personal use, cache aggressively, show "Football data provided by football-data.org" as courtesy |

IDs: Liverpool FC = **64** (TLA `LIV`), FC Barcelona = **81** (TLA `FCB`) — confirmed 2026-12-20 via `/v4/teams/64` and `/v4/teams/81`.
Competition ids (verified 2026-12-11 in the lookup tables <https://docs.football-data.org/general/v4/lookup_tables.html>): PL = **2021**, PD = **2014**, CL = **2001**; the codes can be used wherever an id is accepted. Seeded into `competition` (P3-01a).
Big-list teams (PL): IDs resolved at runtime from `/v4/competitions/PL/teams` by TLA (`LIV, MUN, MCI, CHE, TOT, ARS`) and stored in `team`.

Endpoints (base `https://api.football-data.org/v4`):
| Purpose | Endpoint | Cadence |
|---|---|---|
| Fixtures + results window | `GET /competitions/{PL\|PD\|CL}/matches?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD` (`dateTo` **inclusive**) | daily 04:00 UTC, window −7 d … +60 d → 3 requests |
| Matchday polling | `GET /matches?competitions=PL,PD,CL&dateFrom=<today>&dateTo=<tomorrow>` (`dateTo` **exclusive**, period at most 10 days, otherwise `400`) | every 5 min while a followed match is in `[kickoff, kickoff+3h]`, then every 15 min until `FINISHED` (max +8 h) |
| Standings | `GET /competitions/{PL\|PD}/standings` (current); `?matchday=N` for snapshots; `?season=YYYY` for previous season | daily + after last match of a matchday |
| Teams | `GET /competitions/{PL\|PD\|CL}/teams` (current season) | weekly |
| Single match | `GET /matches/{id}` | on demand (rare) |

Matchday polling rule: `matchdayPollingCadence` / `isMatchdayPollDue` in `core-domain` (`football/polling.ts`). Assumptions:
- Window boundaries are inclusive: 5 min in `[kickoff, kickoff+3h]`, 15 min in `(kickoff+3h, kickoff+8h]`, nothing before kickoff or after +8 h. With several followed matches the shortest interval wins.
- A match stops counting once our status is `finished` (incl. `AWARDED`), `postponed` or `cancelled`; `scheduled` and `live` keep it in the window (scores are delayed, so the status may still read `scheduled` after kickoff).
- The job ticks every 5 min and polls once per interval slot aligned to the Unix epoch (15-min slots at :00, :15, :30, :45), so a poll that started a few seconds late never makes the next tick skip.

Match `status` enum: `SCHEDULED, TIMED, IN_PLAY, PAUSED, EXTRA_TIME, PENALTY_SHOOTOUT, FINISHED, SUSPENDED, POSTPONED, CANCELLED, AWARDED` → mapped to our `event_status` (`football-data/mapper.ts`). Fields used: `id, utcDate, status, matchday, stage, homeTeam{id,name,shortName,tla}, awayTeam{…}, score{duration,fullTime,regularTime,extraTime,penalties}, competition{code}, season{startDate}`.

Field semantics (responses recorded 2026-12-20, docs pages `match.html` and `overtime.html`):
- `SCHEDULED` = only the date is set: `utcDate` is then a placeholder, midnight UTC (all 48 such La Liga matches). `TIMED` = date and time are final. The mapper returns `isKickoffTimeKnown: false` for `SCHEDULED`.
- `score.fullTime` is also the running score and `null` before kickoff. After a shootout it **includes the shootout goals** (CL final 2026: `5:4` for 1:1 and 4:3 on penalties), so the mapper adds up `regularTime` + `extraTime` and returns `penalties` separately. `regularTime`, `extraTime` and `penalties` are missing in matches of 90 minutes.
- `matchday` is the round only for the stages `REGULAR_SEASON` and `LEAGUE_STAGE`. In CL two-legged ties it is the leg (1 / 2), in the final `null`; the mapper returns `null` for all knockout stages. `LEAGUE_STAGE` is missing in the documented list of stages, so `stage` is read as free text.
- The season is the year of `season.startDate`; `filters.season` is sometimes text and sometimes a number.
- `tla` can be shorter than 3 letters (Bodø/Glimt: `FK`).
- `lastUpdated` also changes days or months after a match, so it is not the time of full time.
- CL knockout matches of 2026/27 are not listed before their draw.

Client (`apps/backend/src/integrations/football-data/`): day ranges include both ends for both endpoints. The limiter lets through 3 requests at once and 8 per minute; it also pauses until the reset when at most 1 request remains, because the quota belongs to the token and a development PC may share it. Fixtures are real responses cut down to a few matches, without referees, squads and coaches.

Assumptions (P3-01b):
- `SUSPENDED` (an interrupted match) maps to `live`, so it stays in the polling window until the source finishes, postpones or cancels it.
- A match whose team has no `id` yet is left out. No such match was recorded; the docs only say that unknown values are `null`.

Sync (P3-01c, `apps/backend/src/modules/football/`): `football.sync-fixtures` (daily 04:00 UTC) stores the matches of PL, PD and CL from 7 days before to 60 days after today (UTC days), each competition in its own transaction; `football.sync-teams` (Mondays 03:50 UTC) stores the teams of the three competitions, which matches also bring along. Without `FOOTBALL_DATA_API_TOKEN` neither job exists. Assumptions:
- A `scheduled` match that the source no longer lists in the synced period has been moved out of it or dropped; it becomes `postponed`, so it gets no kickoff reminder, and returns to `scheduled` when it is listed again. An empty answer postpones nothing (normal between seasons).
- An unusable response concerns one competition, so the others are still synced; any other failure (network, timeout, HTTP status, rate limit) stops the run, and pg-boss retries it. The run fails when any competition was not synced.

Budget: ≈ 5 req/day baseline + ≈ 40 per match-day window → well under 10/min with limiter at 8/min.
Fallback: cached data, "stale" badge. If delay is unacceptable: "Free w/ Livescores" €12/mo (same API, 20 req/min) — config change only.
Unverified: whether `competitions` filter works on `/teams/{id}/matches` (not needed — we use competition endpoints).

---

## 3. Jolpica F1 API (schedule, results, standings)

| | |
|---|---|
| Docs | <https://github.com/jolpica/jolpica-f1/blob/main/docs/README.md>, rate limits <https://github.com/jolpica/jolpica-f1/blob/main/docs/rate_limits.md>, terms <https://github.com/jolpica/jolpica-f1/blob/main/TERMS.md> |
| Base | `https://api.jolpi.ca/ergast/f1/` (JSON) |
| Auth | None (token auth "in progress"). **Custom User-Agent required** |
| Limits | 4 req/s burst, **500 req/h** sustained; "will decrease in the future"; 429 on excess |
| Licence | Data CC BY-NC-SA 4.0, non-commercial; volunteer project, no uptime guarantee |
| Pagination | `limit` (default 30, max 100), `offset`; `MRData.total` |

Endpoints:
| Purpose | Endpoint | Cadence |
|---|---|---|
| Season schedule incl. sessions | `GET /{season}/races/` → `FirstPractice, SecondPractice, ThirdPractice, Qualifying, Sprint, SprintQualifying` each `{date, time}` (UTC, `Z`) | daily |
| Race results | `GET /{season}/{round}/results/` | after race, poll every 30 min up to +12 h |
| Qualifying | `GET /{season}/{round}/qualifying/` (`Q1,Q2,Q3`) | after qualifying |
| Sprint | `GET /{season}/{round}/sprint/` | after sprint |
| Drivers of a season | `GET /{season}/drivers/` → `driverId, code, permanentNumber, givenName, familyName, nationality` | with the fast result (P3-04b) |
| Constructors of a season | `GET /{season}/constructors/` → `constructorId, name, nationality` | with the fast result (P3-04b) |
| Driver standings | `GET /{season}/driverstandings/`, snapshot `GET /{season}/{round}/driverstandings/` | after race |
| Constructor standings | `GET /{season}/constructorstandings/`, `/{season}/{round}/constructorstandings/` | after race |
| Circuits | `GET /{season}/circuits/` → `circuitId, circuitName, url, Location{lat,long,locality,country}` | weekly |
| Past winners at circuit | `GET /circuits/{circuitId}/results/1/?limit=100` → per race `season, round, raceName, date, Results[]{position, laps, Driver, Constructor}` | weekly |

Gaps: **no circuit length, no lap count** in the circuit object. Lap count = `laps` of the winner in the last race at the circuit. Circuit length = curated file `apps/backend/src/modules/f1/data/circuit-facts.ts` (facts, no images), reviewed each season. Its values are the "Circuit Length" of the race pages `https://www.formula1.com/en/racing/{season}/{country}`, checked on 2026-12-13 for every 2025 and 2026 circuit; the app itself never calls that site.
Budget: < 50 req/day (schedule + results), well under 500/h. Limiter (`createJolpicaLimiter`): buckets `{ burst 1, 1 s }` + `{ burst 20, 10 s }` = at most 2 requests in any second and 380 in any hour.

Schedule response, observed on 2026-12-11 (fixtures `apps/backend/src/integrations/jolpica/__fixtures__/`, recorded with `?limit=100`):
- All numbers are strings (`season`, `round`, `MRData.total`, `Location.lat/long`). The race itself is `date`/`time` on the race object; `Circuit{circuitId, url, circuitName, Location}` is embedded, so the schedule also feeds `f1_circuit`.
- Sprint weekend = `FirstPractice, SprintQualifying, Sprint, Qualifying`; normal weekend = `FirstPractice, SecondPractice, ThirdPractice, Qualifying`. Keys appear in no fixed order. 2026: 23 rounds, sprints in rounds 2, 4, 5, 9, 12, 17.
- A season whose calendar is not published yet answers `200` with `total: "0"` and `Races: []` (2027 on 2026-12-11).
- A cancelled Grand Prix is not marked: it is missing and the later rounds are renumbered (observed on 2026-12-14 in the 2023 schedule: no Emilia Romagna round, Monaco is round 6). A round number therefore does not identify a Grand Prix for good; the sync compares the circuit too (features/f1.md "Edge cases").
- The schedule is stored in the F1 tables only, not in `api_cache`: they are the last good data when a sync fails.
- Mapping: `isSprint` = the race has a `Sprint`; `ends_at` estimated per session type (features/f1.md §1).
- **Assumption:** a session (or race) without `time` is left out of the mapped weekend instead of failing the schedule, because old seasons have no times and a new calendar may list dates before times; the daily sync picks it up once the time is published. A response with `MRData.total` greater than the races received is invalid (cut off by pagination).

Past winners response, observed on 2026-12-13 (fixtures `winners-miami.json`, `winners-aintree.json`; the winners of all 26 circuits of 2025 and 2026 match the schema):
- Races come oldest first and fit in one page (Monza has the most: 76). The current season is included once a result is in, so the list contains results: **apply the spoiler rule before showing it**.
- `Results` has one entry, or two when drivers shared the winning car (Reims 1951, Buenos Aires 1956, Aintree 1957). `MRData.total` counts winners, so a shared win counts twice.
- An unknown `circuitId` answers `200` with `total: "0"` and `Races: []`.
- A `circuitId` consists of `a-z`, `0-9`, `_` and `-` (all 78 circuits).
- A manual run over 30 circuits at about one request per second got some `429` answers near its end; they succeeded a few minutes later. A job that walks many circuits has to expect that.

Result and season list responses, observed on 2026-12-21 (fixtures `results-2026-1.json`, `sprint-2026-4.json`, `qualifying-2026-1.json`, `drivers-2026.json`, `constructors-2026.json`, `results-2027-1-empty.json`; every 2026 result, 9 rounds of 2025 and the lists of 2024–2026 match the schemas):
- The rows are in `Races[0].Results`, `SprintResults` or `QualifyingResults`; `MRData.total` counts rows. No result yet, or a round without a sprint, is `200` with `total: "0"` and `Races: []`.
- `position` is a number for every driver. In races and sprints `positionText` repeats it, or is a letter for a driver who is not classified (`R`, `W`, `D` seen). Qualifying rows have no `positionText`, `status`, `points`, `grid` or `laps`.
- `status` is `Finished`, `Lapped`, `Retired`, `Did not start` or `Disqualified`. It does not say whether a driver is classified: `Lapped` also occurs with `positionText: "R"`, and a driver who retired near the end is `Retired` with a position.
- `Time.time` is the total time of the winner and the gap of the others (`+2.974`, `+1:16.067`). For `Lapped` it leaves out the missing laps (`+4.593` one lap down), so the mapper shows `+1 LAP` / `+N LAPS` from the lap counts instead. It is an empty string for a classified driver who retired, and `Time` is missing for drivers who are not classified.
- `Q2` and `Q3` are missing for eliminated drivers; a driver without a time in a segment has an empty string there.
- `permanentNumber` is missing for some drivers (2026: Aron, Herta). The driver list includes the reserve drivers of practice sessions, and 7 of the 36 entries of 2025 have only `driverId`, `givenName` and `familyName`.
- A manual run at one request every 3 seconds still got a `429` about every 25 requests; the retry 20 seconds later succeeded.

Assumptions (P3-04b1, 2026-12-21): a qualifying row gets the status `Finished`, 0 points and no lap count, grid or time text (its times are Q1–Q3). A driver listed without a nationality is left out of the season list, because `f1_driver` needs one and the entry has no code to match a result by.

---

## 4. OpenF1 (laps, stints, positions, track outline)

| | |
|---|---|
| Docs | <https://openf1.org/docs>, auth <https://openf1.org/auth.html> |
| Base | `https://api.openf1.org/v1/` (JSON; `csv=true` for CSV) |
| Free | **Historical data from 2023**, no key. Data becomes "historical" **30 min after a session ends** |
| Live | Paid (€9.90/mo, OAuth2 token, MQTT/WebSocket) — **not used** |
| Limits | Free: **3 req/s, 30 req/min**. Limiter (`createOpenF1Limiter`): buckets `{ burst: 1, intervalMs: 1000 }` + `{ burst: 3, intervalMs: 2750 }` → ≤ 2 per second, ≤ 25 per minute |
| Licence | CC BY-NC-SA 4.0, personal/non-commercial; credit not required (we credit anyway) |

Endpoints (filters: any attribute, operators `= < <= > >=`, `session_key=latest`):
| Purpose | Endpoint |
|---|---|
| Map our sessions → OpenF1 | `GET /sessions?year=YYYY` (whole season, one request) → `session_key, meeting_key, session_name, date_start, date_end, country_name, location, year, is_cancelled` |
| Fast session result | `GET /session_result?session_key=K` → `position, driver_number, number_of_laps, points, dnf, dns, dsq, duration, gap_to_leader` |
| Laps | `GET /laps?session_key=K&driver_number=N` → `lap_number, date_start, lap_duration, duration_sector_1…3, is_pit_out_lap` (unused: `i1_speed, i2_speed, st_speed, segments_sector_1…3`) |
| Tyre strategy | `GET /stints?session_key=K` → `driver_number, stint_number, lap_start, lap_end, compound, tyre_age_at_start` |
| Track outline | `GET /location?session_key=K&driver_number=N&date>=T1&date<=T2` → `date, x, y` (unused: `z`; ≈ 3.7 Hz, arbitrary origin) — one fast lap of one driver |
| Drivers (number ↔ name) | `GET /drivers?session_key=K` → `driver_number, name_acronym, first_name, last_name, team_name, team_colour` (unused: `broadcast_name, full_name, headshot_url`, and `country_code`, which the docs announce for removal after the 2026 season) |

Usage: fetched on demand when the user opens a comparison/track view, then cached **permanently** in `api_cache` (historical data is immutable): laps, stints, drivers and locations, only the fields above, key = endpoint + query, `expires_at` = 9999-12-31, never an empty answer, and only from 3 h after the scheduled end of the session (before that every call asks OpenF1). `sessions` and `session_result` are not cached there: they still change. Circuit outline computed once per circuit (≈ 300–400 points for one lap), downsampled, stored in `f1_circuit_outline`.
Observed in live responses (P3-04a, 2026-12-11; fixtures in `apps/backend/src/integrations/openf1/__fixtures__/`):
- **Empty result = `404`** with body `{"detail":"No results found."}` (e.g. `session_result` before the data is there, or the 2026 Las Vegas FP1, which has none). The client treats exactly this body as an empty list (`fetchJson` option `notFoundSchema`), so it is not counted as a source failure; any other `404` is.
- `sessions`: times carry an offset (`2026-03-08T04:00:00+00:00`). `session_name` is `Practice 1/2/3`, `Sprint Qualifying`, `Sprint`, `Qualifying`, `Race`; pre-season testing is `Day 1` … (left out). Cancelled sessions stay listed with `is_cancelled: true` (2026: Bahrain, Saudi Arabia). The 2027 calendar was already listed in December 2026 with 8-digit keys (`92713091`), while 2026 sessions have 5-digit keys: **unverified whether keys of future sessions stay the same**, so a session is mapped only once it has taken place (P3-04b).
- `country_name` does not match Jolpica (`United States` vs `USA`, `United Kingdom` vs `UK`; the 2026 Kuala Lumpur round is listed under `Bahrain`), and start times can differ (2026 Miami race: OpenF1 17:00 UTC, Jolpica 20:00 UTC). Mapping rule (`findOpenF1Session`): same session type, not cancelled, closest `date_start` within 24 h of our start (sessions of one type are ≥ 6 days apart).
- `session_result`: `position` is an integer, `null` or a string such as `RT` (both = not classified; a classified driver can still have `dnf: true`). `points` only in races and sprints. Race/sprint/practice: `duration` and `gap_to_leader` are seconds or `null`, `gap_to_leader` of a lapped driver is `"+1 LAP"` / `"+N LAPS"`; qualifying and sprint qualifying: both are 3-item arrays (Q1–Q3) of seconds or `null`. `number_of_laps` can be `null` (a disqualified driver). All 114 session results of 2026 parse with the schema.
- The whole 2026 season (131 sessions, ≈ 48 KB) came in one response; pagination/result-size limits are still undocumented.

Observed in live responses (P7-01, 2026-12-13; races, qualifying, practice and sprints of 2023–2026):
- Rows of all four endpoints also carry `session_key`, `meeting_key` and `driver_number`. An unknown driver or session, and a time window without data, is the empty-result `404`.
- `laps`: `date_start`, `lap_duration` and each sector can be `null` (often sector 1 of an out lap, and the last lap). `lap_duration` of an out lap includes the time in the pits, and a stopped session gave a lap of 2,102 s. Only out laps are marked; a lap into the pits is the last lap of a stint (`lap_end`) that another stint follows.
- `stints`: `compound` is `SOFT`, `MEDIUM`, `HARD`, `INTERMEDIATE`, `WET` or (rarely) `UNKNOWN`. Tyres changed before they did a lap, e.g. on the grid, are a stint with `lap_end` = `lap_start` − 1 (so `lap_end: 0` at the start); the mapper leaves them out, the other stints of a driver follow each other without gaps. `tyre_age_at_start` > 0 = used tyres.
- `drivers`: `team_colour` is `RRGGBB` without `#`; colours and teams differ between seasons.
- `location`: integers, sorted by `date`, 334–347 points for one fast lap (≈ 44 KB). The operator filters work percent-encoded (`date%3E=…`). **Without the date filter one session is ≈ 49 MB**, so the client requires a window of at most 10 minutes.
- `location` orientation (P7-04b1, 2026-12-14): `y` points up and the plane is not mirrored, so an SVG drawing needs `y` flipped. The recorded Singapore lap was fitted to the public map of Marina Bay (longitude/latitude, `bacinger/f1-circuits` on GitHub): it matches to 8 m (RMS) with north up (1° rotation) and a unit of 0.1 m, while a mirrored lap does not fit (≥ 196 m). Only Singapore was checked; whether north is up at every circuit is **unverified**, and the outline does not rely on it.
- Sessions can run past `date_end` (2026 Singapore qualifying: fastest lap 19 minutes after it).
- Stints and drivers of all 2026 sessions and of a sample of 2024 were checked against the schemas; laps of 28 sessions of 2023–2026 were checked for types and `null`s.

Assumptions (P3-04a): the 24 h match tolerance; any string `position` means not classified; a `gap_to_leader` text other than `+N LAP(S)` is mapped to no gap instead of failing the response.
Assumptions (P7-01): data is final 3 h after the scheduled end; any other or missing `compound` is mapped to `unknown` and an invalid `team_colour` to none instead of failing the response.
Fallback: comparison falls back to Jolpica-only metrics (points, quali H2H, avg finish); track view shows no outline.

---

## 5. DNS-over-HTTPS (network tools, client-side)

| | Cloudflare | Google |
|---|---|---|
| Docs | <https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/> | <https://developers.google.com/speed/public-dns/docs/doh/json> |
| Endpoint | `GET https://cloudflare-dns.com/dns-query?name=<n>&type=<t>` + header `Accept: application/dns-json` | `GET https://dns.google/resolve?name=<n>&type=<t>` |
| Params | `name`, `type`, `do`, `cd` | `name`, `type`, `cd`, `do`, `edns_client_subnet` |
| Response | `Status, TC, RD, RA, AD, CD, Question[], Answer[{name,type,TTL,data}]` | same schema |
| CORS | `Access-Control-Allow-Origin: *` (**tested 2026-11-25**) | `Access-Control-Allow-Origin: *` (**tested**) |
| Limits | not documented | 429 + `Retry-After` |

Called directly from the browser (no backend involvement, no key). CSP `connect-src` must allow both hosts. Primary Cloudflare, fallback Google on network error/5xx. Response parsed with zod in `core-nettools`.

Verified 2026-12-13 (docs and recorded responses, fixtures in `packages/core-nettools/src/doh/__fixtures__/`):
- DNS failures are HTTP 200 with the RCODE in `Status` (NXDOMAIN 3, SERVFAIL 2) and no `Answer`. An invalid name or type is HTTP 400 (Cloudflare `{"error": "…"}`, Google an HTML page).
- Names: 1–253 characters without the optional trailing dot, labels of 1–63; non-ASCII names must be sent as punycode (both answer 400 otherwise).
- `type` in the response is numeric. An `A` query for an alias also returns the `CNAME` records of the chain.
- Text differences between the two: Google writes names with a trailing dot, Cloudflare without; TXT `data` is quoted by Cloudflare (`"v=spf1 -all"`) and bare from Google; the SRV target ends with a dot only at Google. `Comment` is an array at Cloudflare and a string at Google (not used).
- Google also accepts the `Accept: application/dns-json` header, so the client sends it to both.

---

## 6. Telegram Bot API

| | |
|---|---|
| Docs | <https://core.telegram.org/bots/api>, webhooks <https://core.telegram.org/bots/webhooks>, FAQ <https://core.telegram.org/bots/faq> |
| Auth | Bot token in URL path `https://api.telegram.org/bot<token>/<method>` (secret) |
| Webhook | `setWebhook{url, secret_token (1–256 chars, A-Z a-z 0-9 _ -), allowed_updates: ["message","callback_query"], drop_pending_updates, max_connections}`; Telegram sends header **`X-Telegram-Bot-Api-Secret-Token`** |
| Ports / TLS | Only **443, 80, 88, 8443**; TLS ≥ 1.2; no redirects; CN/SAN must match; **IPv4 only** (no IPv6 webhooks) |
| Source IPs | 149.154.160.0/20, 91.108.4.0/22 ("might change") — logged, not enforced |
| Retries | Non-2xx → retried "a reasonable number of attempts"; updates kept ≤ 24 h. `update_id` is sequential → used for dedupe |
| Requests | GET or POST; parameters as query string, form, `application/json` (used: JSON POST) or multipart (uploads only); UTF-8; method names case-insensitive |
| Responses | Always JSON with `ok`. Success: `{ ok: true, result }`. Failure: `{ ok: false, description, error_code, parameters? }` with the HTTP status of the error; `error_code` "subject to change" (not relied on); `parameters` is `ResponseParameters { migrate_to_chat_id?, retry_after? }` |
| Rate limits | ~1 msg/s per chat (bursts OK, then 429). A 429 carries `parameters.retry_after` (seconds of flood control left) in the body; the client limiter allows 1 request per 1.1 s |
| Limits | Message text 1–4096 chars after entity parsing; entity offsets/lengths are UTF-16 code units, so the app truncates to 4096 UTF-16 code units. `answerCallbackQuery.text` 0–200 chars; `callback_data` 1–64 bytes |

Methods used: `getUpdates`, `setWebhook`, `getWebhookInfo`, `sendMessage`, `editMessageText`, `answerCallbackQuery`, `setMyCommands`. Parameters the app sends (verified 2026-12-11):
- `sendMessage{chat_id, text, parse_mode: "HTML", reply_markup?: { inline_keyboard: [[{ text, callback_data }]] }}` → the sent `Message` (`message_id`, `chat.id`, `date` used; `message_id` is 0 for ephemeral or server-scheduled messages, neither of which the app sends).
- `editMessageText{chat_id, message_id, text, parse_mode: "HTML", reply_markup?}` → the edited `Message` (`true` only for inline messages, which the app does not use).
- `answerCallbackQuery{callback_query_id, text?}` → `true`; without `text` nothing is shown, but the client stops its progress indicator.

Methods of the setup CLIs (verified 2026-12-20):
- `getUpdates{offset}` → array of `Update` (by default at most 100, short polling). All parameters are optional. A negative `offset` starts that many updates from the end of the queue, and all earlier updates are forgotten; the app sends `-100`. It "will not work if an outgoing webhook is set up": the docs name no error, Telegram's own server ([tdlib/telegram-bot-api](https://github.com/tdlib/telegram-bot-api), `Client.cpp`) answers 409 with a description that points to `deleteWebhook`, and 409 also when another `getUpdates` call is running. `Chat.type` is `private`, `group`, `supergroup` or `channel`.
- `setWebhook{url, secret_token, allowed_updates, drop_pending_updates}` → `true`. `url` must be https (an empty string removes the webhook); without `allowed_updates` the previous setting stays; `max_connections` (1–100, default 40) is not sent.
- `setMyCommands{commands: [{ command, description }]}` → `true`. At most 100 commands; `command` 1–32 characters of lowercase English letters, digits and `_`; `description` 1–256 characters. `scope` defaults to all chats. Without `language_code` the list applies to every user for whose language there is no own list; the app sends neither, so there is one menu in the language of `app_settings.locale`.

**Incoming `Update`** (webhook body, fields the app reads, verified 2026-12-13):
- `update_id`: positive integer, increases sequentially; after a week without updates the next one is random. At most one of the optional fields is present.
- `message?`: `Message{chat.id, from?.id, date, text?}`. `from` can be missing for messages sent to channels, `text` for photos, stickers etc.; `date` is Unix time.
- `callback_query?`: `CallbackQuery{id, from.id, message?, data?}`. `message` is a `Message` or, when deleted or otherwise inaccessible, an `InaccessibleMessage{chat, message_id, date: 0}`; it is missing for buttons of inline messages, `data` for game buttons.
- Update types outside `allowed_updates` can still arrive for a short time after `setWebhook`. Any status other than 2xx makes Telegram repeat the request.

**`WebhookInfo`** (result of `getWebhookInfo`, which has no parameters; verified 2026-12-20 in the docs and in Telegram's own server, [tdlib/telegram-bot-api](https://github.com/tdlib/telegram-bot-api) `Client.cpp`):
- Read by the app: `url` (empty when no webhook is set), `pending_update_count` (updates awaiting delivery), `last_error_date?` (Unix time) and `last_error_message?` (human-readable) of the most recent failed delivery. The server sends both error fields or neither, and clears them when a webhook is set or removed; a later successful delivery does not clear them.
- Not read: `has_custom_certificate`, `ip_address?`, `last_synchronization_error_date?`, `max_connections?`, `allowed_updates?`. The secret is not part of the result.

**HTML formatting** (`parse_mode: "HTML"`, "Formatting options" → "HTML style", verified 2026-12-11):
- Supported tags only: `b`/`strong`, `i`/`em`, `u`/`ins`, `s`/`strike`/`del`, `span class="tg-spoiler"`/`tg-spoiler`, `a href`, `tg-emoji emoji-id`, `tg-time unix format`, `code`, `pre` (language via nested `<code class="language-…">`), `blockquote` (optionally `expandable`).
- Every `<`, `>` and `&` that is not part of a tag or entity must be replaced by `&lt;`, `&gt;`, `&amp;`. All numeric entities are supported; the only named entities are `&lt;`, `&gt;`, `&amp;`, `&quot;`.
- Nesting: entities sharing characters must nest fully; bold/italic/underline/strikethrough/spoiler may nest with anything except `pre`/`code`; blockquotes cannot nest; other entities cannot contain each other.
- No other tag is accepted, so there is no `<br>`: line breaks are newline characters in the text (as in the docs' multi-line `blockquote` example).
- In the app: `tgHtml` template tag (`integrations/telegram/html.ts`) escapes `& < > "` in every interpolated value, so user content (task titles, notes) can never open a tag; `truncateText` shortens plain text before it is escaped, so no entity or tag is cut.

Unverified: whether a 429 also carries a `Retry-After` header (`fetchJson` prefers the header when present, then `parameters.retry_after`, then 60 s).
Assumptions (P1-03a): one limiter bucket of 1 request per 1.1 s is shared by all Bot API calls, since only one chat is allowed; the client refuses a token that does not match `<digits>:<A-Z a-z 0-9 _ ->`, because the token is put into the URL path.

---

## 7. Web Push / Apple requirements

| Requirement | Source |
|---|---|
| iOS/iPadOS **16.4+**, only for **Home Screen web apps**; manifest `display: standalone` (or `fullscreen`) | [WebKit 13878](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) |
| Permission request must follow a **user gesture** (tap "Enable notifications") | WebKit 13878 |
| `userVisibleOnly: true`; **every push must display a notification** — violations revoke the subscription | [WebKit 12945](https://webkit.org/blog/12945/meet-web-push/), [16535](https://webkit.org/blog/16535/meet-declarative-web-push/) |
| Uses APNs; no Apple Developer account needed; allow `*.push.apple.com` outbound | WebKit 13878 |
| Badging API (`setAppBadge`) supported | WebKit 13878 |
| **Declarative Web Push** (iOS/iPadOS 18.4+): JSON payload `{"web_push":8030,"notification":{"title","navigate","body"},"app_badge"}` shown without a service worker; SW `push` handler still works and may replace it. For such a message the `push` event has `data === null` and the proposed `notification`; if the handler shows nothing, the browser shows the original, without a penalty | WebKit 16535; WebKit `ServiceWorkerThread.cpp` (`queueTaskToFireDeclarativePushEvent`) |
| ITP may delete service-worker registrations of sites not visited for a while → classic push breaks; declarative push still shows notifications | WebKit 16535 |
| Focus modes apply; multiple installs allowed | WebKit 13878 |
| HTTPS required: without it the Push API does not exist on the page. Apple's [Sending web push notifications](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) does not state it; it only refers to the cross-browser standards | verified 2026-12-13: [Push API](https://www.w3.org/TR/push-api/) (`PushManager` is `[SecureContext]`, `subscribe()` refuses a scope that is not `https`) and WebKit's `PushManager.idl` (`SecureContext`). Browsers also accept `http://localhost` for development |
| "When the user completes the gesture, call the push subscription method immediately from the gesture's event handler code"; once the permission is granted, `subscribe()` needs no gesture | the same Apple page; WebKit `PushManager.cpp` |
| `subscribe()` with another VAPID key than the existing subscription → `InvalidStateError`; unsubscribe first | Push API (`subscribe()` steps); WebKit `PushService.mm` |
| VAPID (RFC 8292) + payload encryption (RFC 8291) | handled by `web-push` library; Next.js PWA guide also uses `web-push` ([guide](https://nextjs.org/docs/app/guides/progressive-web-apps)) |

**Allowed push-service hosts** (SSRF guard, SECURITY.md §4 "Push endpoints"; `pushServiceHosts` in `core-schemas`), verified 2026-12-10. A subscription endpoint whose host matches none of these is refused:

| Host rule | Browser | Source |
|---|---|---|
| subdomain of `push.apple.com` (e.g. `web.push.apple.com`) | Safari, iOS/iPadOS Home Screen apps | WebKit 13878: "allow URLs from `*.push.apple.com` if you are in control of your server push endpoints" |
| `fcm.googleapis.com` | Chrome | [Chrome: Web Push interoperability wins](https://developer.chrome.com/blog/web-push-interop-wins) (origin of FCM endpoints) |
| `updates.push.services.mozilla.com` | Firefox | [Mozilla autopush docs](https://mozilla-services.github.io/autopush-rs/) ("the production environment used by Firefox") |
| subdomain of `notify.windows.com` (e.g. `wns2-par02p.notify.windows.com`) | Edge (WNS) | [Microsoft WNS overview](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/push-notifications/wns-overview): always check the domain `notify.windows.com`; the subdomain changes |

`PushSubscription.toJSON()` reports `keys.p256dh` (65-byte uncompressed P-256 point) and `keys.auth` (16 bytes) in base64url, with or without `=` padding ([web.dev example](https://web.dev/articles/push-notifications-subscribing-a-user) is padded); the server stores them unpadded.

**Sending** (`modules/push/sender.ts`), verified 2026-12-13 against [Apple: Sending web push notifications](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers), [RFC 8030](https://www.rfc-editor.org/rfc/rfc8030) and the WebKit source (`NotificationJSONParser.cpp`):
- 201 = accepted. 404 (RFC 8030 §7.3) and 410 (Apple: "The device token has expired") = the subscription is dead. Apple explains errors in a JSON `reason` (e.g. 400 `BadTtl`, 403 `BadJwtToken`).
- Payload limit of Apple: 4 KB; RFC 8030 forbids a 413 up to 4096 bytes. We stay < 2 KB before encryption.
- `TTL` is mandatory and for Apple must be positive; Apple stores a push for at most 30 days. We send `expires_at − now`, clamped to 1 s – 28 days, 12 h without an expiry.
- `Urgency: high` = "attempt to deliver the notification immediately" (Apple).
- Apple: "Don't refresh your JWT more frequently than once per hour" → one VAPID token per push service is reused for 6 h (`web-push` signs them for 12 h).
- `title` (non-empty) and `navigate` (absolute URL) are required. `app_badge` (number or digits) is read from the **top level** since May 2025 ([WebKit bug 293457](https://bugs.webkit.org/show_bug.cgi?id=293457)); older builds, like the example in WebKit 16535, had it inside `notification`.

---

## 8. Backup storage (ops, not app)

**Chosen (D6): Backblaze B2** — owner already has an account. First **10 GB free**, free egress up to 3× stored, class A/B/C API calls free, lifecycle rules supported ([pricing](https://www.backblaze.com/cloud-storage/pricing), [lifecycle](https://www.backblaze.com/docs/cloud-storage-lifecycle-rules)). Accessed via `rclone` (B2 backend, tier 1). Encryption with `age` (`apt install age` on Ubuntu 22.04+).

Verified 2026-12-10 (P0-11b) against <https://www.backblaze.com/docs/cloud-storage-lifecycle-rules>, <https://www.backblaze.com/docs/cloud-storage-application-key-capabilities>, <https://www.backblaze.com/docs/cloud-storage-native-api-versions>, the B2 CLI `key create` reference and <https://rclone.org/b2/>; the answers marked † also on the production server:
- Lifecycle rules work on the upload time per file name. A file is hidden only when a newer version with the same name is uploaded or when `daysFromUploadingToHiding` elapses; `daysFromHidingToDeleting` (≥ 1) then deletes it. With unique archive names only the custom rule (hide after N days) expires anything.
- Capabilities: `writeFiles` covers uploads and also `b2_hide_file` and `b2_cancel_large_file`; deleting a file version needs `deleteFiles`. The web UI offers only the access types Read and Write / Read Only / Write Only; exact capability lists are set with `b2 key create [--bucket BUCKET] keyName cap1,cap2` (needs a key with `writeKeys`, e.g. the master key).
- Native API: current version v4; Backblaze has no plans to drop older versions. A bucket-scoped key from the current B2 CLI does not work with an old client: rclone 1.60.1 fails with `This request is not currently supported on API version number 1 (400 bad_request)` †, rclone 1.76.0 works † (rclone 1.73.0 changelog: support for bucket-restricted application keys).
- rclone: `account` = application key ID (not the master account ID), `key` = application key. Without `deleteFiles`, `rclone deletefile --b2-hard-delete` fails with `401 unauthorized` †.

## 9. Healthchecks.io (ops monitoring)

**Chosen (D6).** Free hosted dead-man's switch: a check expects a ping every *period*; after *period + grace* without a ping it e-mails the owner. Two checks: `heartbeat` (period 5 min, grace 10 min — pinged by `system.heartbeat`) and `backup` (period 1 day, grace 2 h — pinged by `ops/backup.sh`). Ping URLs are secrets-light but kept in `.env` (`HEALTHCHECKS_HEARTBEAT_URL`, `HEALTHCHECKS_BACKUP_URL`).

Ping API (verified 2026-12-03 against <https://healthchecks.io/docs/http_api/>; the answers marked † also with live requests):
- `<ping-url>` is the UUID form `https://hc-ping.com/<uuid>` shown in the web UI. Success `GET <ping-url>`, start `<ping-url>/start`, failure `<ping-url>/fail`; `HEAD` and `POST` work too, a `POST` body is stored as diagnostics (first 100 kB).
- **Status 200 alone does not mean the ping counted.** Body `OK` = accepted; `OK (not found)` † = no check with this UUID; `OK (rate limited)` = ignored. A malformed URL → 400 `invalid url format` †.
- Limit: at most 5 pings per minute per check.
- Slug URLs (`https://hc-ping.com/<ping-key>/<slug>`) answer with other status codes (201, 404, 409, 429); we do not use them.

`system.heartbeat` (`apps/backend/src/modules/system/heartbeat.job.ts`) sends the success ping with a 10 s timeout and fails on anything but 200 with body `OK`, so a wrong URL shows up in the log as a failed job; pg-boss retries it. Without `HEALTHCHECKS_HEARTBEAT_URL` (https only) the job is not registered.
