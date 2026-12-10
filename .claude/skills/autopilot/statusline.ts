// Claude Code status line: prints a short summary and stores the account's
// rate-limit usage in ~/.claude/usage-limits.json for usage-check.ts.
// Input is the status line JSON documented at
// https://code.claude.com/docs/en/statusline (rate_limits is present only for
// subscription plans and only after the first API response of a session).
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

type Window = { usedPercentage: number; resetsAt: number };

const readStdin = async (): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
};

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && key in value ? Reflect.get(value, key) : undefined;

const toWindow = (value: unknown): Window | null => {
  const used = field(value, 'used_percentage');
  const resets = field(value, 'resets_at');
  return typeof used === 'number' && typeof resets === 'number'
    ? { usedPercentage: used, resetsAt: resets }
    : null;
};

const percent = (value: number | null): string => (value === null ? '–' : `${Math.round(value)}%`);

const main = async (): Promise<void> => {
  const input: unknown = JSON.parse(await readStdin());
  const rateLimits = field(input, 'rate_limits');
  const fiveHour = toWindow(field(rateLimits, 'five_hour'));
  const sevenDay = toWindow(field(rateLimits, 'seven_day'));

  if (fiveHour !== null || sevenDay !== null) {
    const dir = join(homedir(), '.claude');
    const target = join(dir, 'usage-limits.json');
    const temp = `${target}.${process.pid}.tmp`;
    await mkdir(dir, { recursive: true });
    await writeFile(temp, JSON.stringify({ writtenAt: Date.now(), fiveHour, sevenDay }));
    await rename(temp, target);
  }

  const model = field(field(input, 'model'), 'display_name');
  const context = field(field(input, 'context_window'), 'used_percentage');
  process.stdout.write(
    [
      typeof model === 'string' ? model : 'Claude',
      `ctx ${percent(typeof context === 'number' ? context : null)}`,
      `5h ${percent(fiveHour?.usedPercentage ?? null)}`,
      `7d ${percent(sevenDay?.usedPercentage ?? null)}`,
    ].join(' · '),
  );
};

main().catch((error: unknown) => {
  process.stdout.write('status line error (see stderr)');
  process.stderr.write(`${String(error)}\n`);
});
