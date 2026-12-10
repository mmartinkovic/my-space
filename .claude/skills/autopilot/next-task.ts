// Picks the next PLAN.md subtask for /autopilot from origin/main.
// Usage: node .claude/skills/autopilot/next-task.ts [--skip P1-02a,P3-01b]
// Prints one JSON object: { next, eligible, skipped, conflictingPrs }.
//
// A subtask is eligible when, on origin/main, it is "[ ]", every Deps entry is
// "[x]", it does not need the owner's hands, it needs no API credential, no
// open PR or remote branch exists for it, and it is not in --skip. Phase 9
// (polish) waits until phases 0-8 have no open subtasks. Only one open PR may
// carry a database migration at a time (parallel migrations conflict).
import { execFileSync } from 'node:child_process';

type Task = {
  id: string;
  title: string;
  state: ' ' | 'x' | '~';
  phase: number;
  deps: string[];
  files: string;
  body: string;
};

type PullRequest = {
  number: number;
  url: string;
  headRefName: string;
  mergeable: string;
  touchesMigrations: boolean;
};

const MIGRATIONS_DIR = 'apps/backend/src/db/migrations/';

const run = (command: string, args: string[]): string =>
  execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && key in value ? Reflect.get(value, key) : undefined;

const parseState = (raw: string | undefined): Task['state'] | null =>
  raw === ' ' || raw === 'x' || raw === '~' ? raw : null;

const parseTasks = (plan: string): Task[] => {
  const heading = /^#### \[([ x~])\] (P(\d+)-\S+) (.*)$/gm;
  const matches = [...plan.matchAll(heading)];
  return matches.flatMap((match, index) => {
    const state = parseState(match[1]);
    const id = match[2];
    const phase = Number(match[3]);
    const title = match[4];
    if (state === null || id === undefined || title === undefined) return [];
    const start = match.index;
    const next = matches[index + 1]?.index ?? plan.length;
    const rest = plan.slice(start, next);
    const headingEnd = rest.indexOf('\n') + 1;
    const sectionEnd = rest.slice(headingEnd).search(/^#{1,3} /m);
    const body = sectionEnd === -1 ? rest : rest.slice(0, headingEnd + sectionEnd);
    const depsLine = /\*\*Deps:\*\*([^\n]*)/.exec(body)?.[1] ?? '';
    const filesLine = /\*\*Files:\*\*([^\n]*)/.exec(body)?.[1] ?? '';
    return [
      {
        id,
        title: title.trim(),
        state,
        phase,
        deps: depsLine.match(/P\d+-\d+[a-z0-9]*/g) ?? [],
        files: filesLine,
        body,
      },
    ];
  });
};

const parsePullRequests = (json: string): PullRequest[] => {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data)) throw new Error('gh pr list did not return an array');
  return data.flatMap((item: unknown) => {
    const number = field(item, 'number');
    const url = field(item, 'url');
    const headRefName = field(item, 'headRefName');
    const mergeable = field(item, 'mergeable');
    const files = field(item, 'files');
    if (typeof number !== 'number' || typeof url !== 'string' || typeof headRefName !== 'string') {
      return [];
    }
    const paths = Array.isArray(files) ? files.map((file: unknown) => field(file, 'path')) : [];
    return [
      {
        number,
        url,
        headRefName,
        mergeable: typeof mergeable === 'string' ? mergeable : 'UNKNOWN',
        touchesMigrations: paths.some(
          (path) => typeof path === 'string' && path.startsWith(MIGRATIONS_DIR),
        ),
      },
    ];
  });
};

const parseSkip = (argv: string[]): Set<string> => {
  const index = argv.indexOf('--skip');
  const value = index === -1 ? undefined : argv[index + 1];
  return new Set(
    (value ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id !== ''),
  );
};

// "(owner)" and "(owner checklist)" need the owner's hands; "(owner test)"
// subtasks are code the agent writes, which the owner then tries out.
const needsOwner = (task: Task): boolean => /\(owner(?! test\))[^)]*\)/i.test(task.title);

const needsCredential = (task: Task): boolean => /needs (the|an?) API (token|key)/i.test(task.body);

const main = (): void => {
  const skip = parseSkip(process.argv.slice(2));
  run('git', ['fetch', 'origin', 'main', '--quiet']);
  const tasks = parseTasks(run('git', ['show', 'origin/main:docs/PLAN.md']));
  const pullRequests = parsePullRequests(
    run('gh', [
      'pr',
      'list',
      '--state',
      'open',
      '--limit',
      '200',
      '--json',
      'number,url,headRefName,mergeable,files',
    ]),
  );
  const remoteBranches = run('git', ['ls-remote', '--heads', 'origin'])
    .split('\n')
    .map((line) => line.split('refs/heads/')[1]?.trim() ?? '')
    .filter((name) => name !== '');

  const done = new Set(tasks.filter((task) => task.state === 'x').map((task) => task.id));
  const earlierPhasesOpen = tasks.some((task) => task.phase < 9 && task.state !== 'x');
  const migrationPrOpen = pullRequests.some((pr) => pr.touchesMigrations);
  const branchPrefix = (task: Task): string => `feat/${task.id.toLowerCase()}-`;
  const hasBranch = (task: Task): boolean =>
    remoteBranches.some((name) => name.toLowerCase().startsWith(branchPrefix(task))) ||
    pullRequests.some((pr) => pr.headRefName.toLowerCase().startsWith(branchPrefix(task)));

  const ready = tasks.filter(
    (task) => task.state === ' ' && task.deps.every((dep) => done.has(dep)),
  );
  const skipped: { id: string; reason: string }[] = [];
  const eligible = ready.filter((task) => {
    const reason = hasBranch(task)
      ? 'open PR or branch exists'
      : skip.has(task.id)
        ? 'skipped in this run'
        : needsOwner(task)
          ? 'needs the owner'
          : needsCredential(task)
            ? 'needs an API credential'
            : task.phase === 9 && earlierPhasesOpen
              ? 'phase 9 waits for phases 0-8'
              : migrationPrOpen && /migration/i.test(task.files)
                ? 'another open PR carries a migration'
                : null;
    if (reason !== null) skipped.push({ id: task.id, reason });
    return reason === null;
  });

  const next = eligible[0];
  process.stdout.write(
    `${JSON.stringify(
      {
        next:
          next === undefined
            ? null
            : { id: next.id, title: next.title, phase: next.phase, deps: next.deps },
        eligible: eligible.map((task) => task.id),
        skipped,
        conflictingPrs: pullRequests
          .filter((pr) => pr.headRefName.startsWith('feat/') && pr.mergeable === 'CONFLICTING')
          .map(({ number, url, headRefName }) => ({ number, url, headRefName })),
      },
      null,
      2,
    )}\n`,
  );
};

main();
