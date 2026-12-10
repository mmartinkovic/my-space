// Decides whether /autopilot may start another subtask, from the usage file
// written by statusline.ts. Prints one JSON line; always exits 0.
//   status "ok"      → below both limits
//   status "stop"    → a limit is reached
//   status "unknown" → no fresh data (status line not running or no
//                      subscription rate limits); the caller must not continue
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const FIVE_HOUR_LIMIT = 80;
const SEVEN_DAY_LIMIT = 75;
const MAX_AGE_MS = 15 * 60 * 1000;
// The status line is refreshed (debounced) after the assistant message that
// started this command; give it time so the reading includes the latest
// subagent run.
const SETTLE_MS = 4000;

type Window = { usedPercentage: number; resetsAt: number };

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && key in value ? Reflect.get(value, key) : undefined;

const toWindow = (value: unknown): Window | null => {
  const used = field(value, 'usedPercentage');
  const resets = field(value, 'resetsAt');
  return typeof used === 'number' && typeof resets === 'number'
    ? { usedPercentage: used, resetsAt: resets }
    : null;
};

// A window whose reset time has passed counts as empty. Claude Code drops a
// window from the status line input once it resets, so a missing window
// (statusline.ts writes at least one) also counts as empty.
const currentUse = (window: Window | null, nowMs: number): number => {
  if (window === null) return 0;
  return window.resetsAt * 1000 <= nowMs ? 0 : window.usedPercentage;
};

const print = (result: Record<string, unknown>): void => {
  process.stdout.write(`${JSON.stringify(result)}\n`);
};

const main = async (): Promise<void> => {
  await sleep(SETTLE_MS);
  const file = join(homedir(), '.claude', 'usage-limits.json');
  const limits = { fiveHour: FIVE_HOUR_LIMIT, sevenDay: SEVEN_DAY_LIMIT };

  let data: unknown;
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
  } catch (error: unknown) {
    print({ status: 'unknown', reason: `cannot read ${file}: ${String(error)}`, limits });
    return;
  }

  const nowMs = Date.now();
  const writtenAt = field(data, 'writtenAt');
  if (typeof writtenAt !== 'number' || nowMs - writtenAt > MAX_AGE_MS) {
    print({ status: 'unknown', reason: 'usage data is older than 15 minutes', limits });
    return;
  }

  const fiveHour = currentUse(toWindow(field(data, 'fiveHour')), nowMs);
  const sevenDay = currentUse(toWindow(field(data, 'sevenDay')), nowMs);

  const reached = [
    fiveHour >= FIVE_HOUR_LIMIT ? `5-hour usage ${fiveHour}% ≥ ${FIVE_HOUR_LIMIT}%` : null,
    sevenDay >= SEVEN_DAY_LIMIT ? `7-day usage ${sevenDay}% ≥ ${SEVEN_DAY_LIMIT}%` : null,
  ].filter((reason) => reason !== null);

  print(
    reached.length > 0
      ? { status: 'stop', reason: reached.join('; '), fiveHour, sevenDay, limits }
      : { status: 'ok', fiveHour, sevenDay, limits },
  );
};

await main();
