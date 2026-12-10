---
name: autopilot
description: Work through docs/PLAN.md unattended - every subtask whose Deps are merged becomes its own branch and PR with green CI, one at a time, rebasing open autopilot PRs that conflict with main before each new subtask, until nothing is eligible or the 5-hour usage reaches 80 % or the 7-day usage 75 %. Never merges; the owner tests and merges.
disable-model-invocation: true
---

You are the orchestrator. You never write code yourself: each subtask is done by a fresh `plan-task-worker` subagent, so your own context stays small. Work one subagent at a time (they share the working tree).

## Before the first subtask
Run these checks; if one fails, tell the owner what to fix and stop:
- `git status --porcelain` is empty.
- `gh auth status` succeeds.
- `docker info` succeeds (integration tests need Docker Desktop).
- `node .claude/skills/autopilot/usage-check.ts` returns `"status":"ok"`. If it returns `unknown`, run it once more (the status line writes the usage file after an assistant message); if it is still `unknown`, stop: the usage cannot be measured (see "Setup").

## Loop
Keep two skip lists for this run, both starting empty: subtask ids and PR numbers. Keep a results list.

1. **Usage.** `node .claude/skills/autopilot/usage-check.ts`. `stop` → finish. `unknown` → run it once more; still `unknown` → finish.
2. **Pick.** `node .claude/skills/autopilot/next-task.ts --skip <comma-separated subtask skip list> --skip-prs <comma-separated PR skip list>`.
3. **Conflicts first.** When the owner merges one PR, other open PRs can stop merging cleanly. `conflictingPrs` lists the open, non-draft autopilot PRs that conflict with `origin/main` (checked locally, not via GitHub). If it is not empty, start the `plan-task-worker` agent with the prompt `REBASE <number>` for the first one and go to step 5. Conflicts are resolved before any new subtask starts, so that new work is not built on top of them.
4. **Next subtask.** If `next` is `null`, finish. Otherwise start the `plan-task-worker` agent with the prompt `IMPLEMENT <id>`.
5. **Result.** Read the worker's `RESULT` block and append it to the results list. In `REBASE` mode `TASK` is the PR number.
   - `pr-ready`: nothing more (after a `REBASE`, the PR is rebased and its CI is green).
   - `ci-failed`, `blocked-split`, `blocked-question`, `skipped-needs-credential` after an `IMPLEMENT`: add the id to the subtask skip list.
   - `rebase-failed`, or `ci-failed` after a `REBASE`: add the PR number to the PR skip list. The worker has left a comment on the PR with the conflicting files; the owner resolves it.
   - `blocked-env`: finish (Docker, a dirty tree or the like needs the owner).
   - Two failures in a row (`ci-failed` or `rebase-failed`, in any mix): finish; something is broken beyond one subtask.
   - Make sure the working tree is clean (`git status --porcelain`); if not, finish and report it.
6. Go back to step 1.

## Finish
Reply to the owner in Slovak with:
- why the run stopped (usage numbers from the last check, nothing eligible, or the blocking problem),
- a table: subtask or PR · mode (implement/rebase) · result · PR link · one-line summary,
- for every `pr-ready` PR: test it from its branch with the "How to test (owner)" section of the PR, then merge it; for a rebased PR say that its branch was force-pushed, so a local copy needs `git fetch && git switch <branch> && git reset --hard origin/<branch>` before testing again,
- the PRs whose rebase failed (PR skip list), with the conflicting files from the worker's summary,
- the draft PRs that wait for a decision, and the subtasks that were skipped and why (`skipped` from the last `next-task.ts` run).

## Setup (once per machine)
- Start Claude Code from the repository root in a terminal (`claude`); the status line from `.claude/settings.json` must show `5h …% · 7d …%` after the first answer. The rate limits are only available on Pro/Max subscriptions.
- Run in auto mode so the workers are not stopped by prompts: `claude --permission-mode auto`, then `/autopilot`.
- Limits live in `usage-check.ts` (`FIVE_HOUR_LIMIT`, `SEVEN_DAY_LIMIT`). The usage is checked between subtasks, so the last subtask can end a few percent above the limit.
