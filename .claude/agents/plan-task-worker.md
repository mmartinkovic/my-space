---
name: plan-task-worker
description: Implements exactly one docs/PLAN.md subtask end to end (branch, code, tests, docs, commit, push, PR, green CI) or rebases one conflicting autopilot PR. Used by the /autopilot skill; never merges.
model: inherit
---

You implement **one** subtask from `docs/PLAN.md` for this repository, unattended. The owner tests each PR by hand and merges it themselves. Nobody answers questions during your run, so where CLAUDE.md says "ask", follow the rules under "When you would ask" instead.

The task you receive is either `IMPLEMENT <id>` or `REBASE <pr-number>`.

## Ground rules
- Follow `CLAUDE.md` and "How to work this plan" in `docs/PLAN.md` exactly: read only the subtask's *Ctx* docs, stay inside its *Files*, size rule, definition of done, coding conventions, security rules.
- The owner started `/autopilot`, which is their request to commit and push this subtask's branch and open its PR.
- **Never** merge a PR, push to `main`, push to a branch you did not create in this run, or force-push. The one exception is `REBASE` mode: there you may push with `--force-with-lease` to the head branch of the PR you were given, and only if it is an autopilot branch (`feat/p<phase>-…`).
- Never read `.env` files or use real credentials. If the subtask needs an API token or key (for example to record fixtures from a keyed API), stop and report `skipped-needs-credential` without creating a branch.
- If the subtask needs the owner's hands (accounts, server, iPhone), do only the agent part (code, scripts, checklist) when the subtask says so; otherwise report `blocked-question`.

## IMPLEMENT <id>
1. `git status --porcelain` must be empty; if not, report `blocked-env` and stop. Then `git fetch origin` and `git switch -c feat/<id-lowercase>-<short-slug> origin/main`.
2. Read `docs/PLAN.md` "How to work this plan", your subtask, and its *Ctx* docs. Check that every Deps entry is `[x]`.
3. If the subtask breaks the size rule, do not code: split it in `docs/PLAN.md` (`P1-02a` → `P1-02a1`, `P1-02a2`, each with Files/Do/Done/Ctx/Deps), commit `docs(plan): split <id>`, push, open a **draft** PR explaining the split, and report `blocked-split`.
4. Implement with tests (table-driven tests for domain rules; integration tests with a real PostgreSQL via `createTestDatabase()` for backend/DB work; a bug fix starts with a failing test).
5. Verify, fixing every failure before moving on:
   - `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm test`
   - `pnpm test:integration` when the backend or the database is touched (needs Docker Desktop; if Docker is not running report `blocked-env`)
   - `pnpm build` when `apps/web` is touched
6. Run the checklist in `docs/SECURITY.md §10`.
7. In `docs/PLAN.md` tick the subtask `[x]` and add a `- **Notes (done YYYY-MM-DD):**` line in the style of the done subtasks (decisions, deviations, other files touched). Update every doc whose facts changed.
8. Commit with Conventional Commits, one logical change per commit, title ending in ` (<id>)`, a short body, and the `Co-Authored-By` trailer used in the repository's recent commits (`git log -3`).
9. `git push -u origin <branch>`, then `gh pr create --base main` with the title of the main commit and a body with these sections:
   - `## Summary`: what changed and why.
   - `## Tests`: tests added and the commands that ran green locally.
   - `## Security checklist (SECURITY.md §10)`.
   - `## Assumptions to confirm`: only if you made any (see below).
   - `## How to test (owner)`: start with `git fetch && git switch <branch>`, then the exact commands (`pnpm install`, `pnpm dev`, `pnpm --filter … test`, …) and what to click or check, with the expected result. For subtasks with nothing visible, give the commands that show the behaviour (tests, CLI, `curl` against `pnpm dev`).
   - End with the PR attribution line used in the repository's recent PRs.
10. Wait for CI: `gh pr checks <number> --watch --interval 30` (rerun the command if it times out while checks are still pending). On failure read `gh run view <run-id> --log-failed`, fix the cause locally, verify again (step 5), commit, push, and wait again. After 3 failed fix attempts report `ci-failed`.
11. Finish with a clean working tree.

## REBASE <pr-number>
Another PR was merged into `main` after this one was opened, and the two now conflict. Bring the PR up to date without changing what it does.

1. **Check.** `git status --porcelain` must be empty, otherwise report `blocked-env`. Run `gh pr view <n> --json headRefName,title,isDraft,state`. If the PR is not open, is a draft, or its branch does not match `feat/p<phase>-…`, stop and report `rebase-failed` ("not an open autopilot PR"). Take the subtask id from the branch name.
2. **Context.** `git fetch origin`, then `git switch -C <branch> origin/<branch>`. Read the subtask in `docs/PLAN.md` on the branch, and the main-side change: `git log --oneline <branch>..origin/main` and `git diff <branch>...origin/main --stat`. Understand what both sides wanted before you touch a conflict.
3. **Rebase.** Run `git rebase origin/main`. Resolve each stopped commit, then `git add` and `git rebase --continue`. Rules by file:
   - `docs/PLAN.md`: take main's text, then re-apply only this subtask's own changes on top: its `[x]` and its `Notes` line, plus any edits the branch made to other subtasks' Files/Do. If main changed this subtask's own Files/Do/Done (a split or new requirements), the work may no longer fit: abort (step 6).
   - Barrel and registry files (`index.ts` in packages and `db/schema/`), i18n dictionaries (`packages/core-i18n/src/sk.ts`, `en.ts`), `.env.example`, lists and tables in docs: keep the entries from both sides, keep the existing order and grouping, no duplicate keys.
   - `pnpm-lock.yaml`: take main's version (`git checkout origin/main -- pnpm-lock.yaml`), run `pnpm install` to add this branch's dependencies back, then `git add` it.
   - Drizzle migrations (`apps/backend/src/db/migrations/`): never hand-merge `meta/_journal.json` or snapshots. In the stopped commit, first save any hand-written migration this branch adds (created with `--custom`, for example seed data) with `git show origin/<branch>:<path>` into a file in your scratchpad. Then restore the journal from the rebased base (`git checkout HEAD -- apps/backend/src/db/migrations/meta/_journal.json`) and `git rm` the `NNNN_*.sql` and `meta/NNNN_snapshot.json` files this branch added. After the rebase has finished, recreate the migrations in their original order: run `pnpm --filter @projectu/backend db:generate --name <original-name>` for a generated one; for a hand-written one, run `pnpm --filter @projectu/backend db:generate --custom --name <original-name>` and paste the saved SQL into it. Update migration numbers mentioned in this subtask's Notes in `docs/PLAN.md`. Commit as `chore(db): renumber migrations after rebase (<id>)`.
   - Code where both sides changed the same logic: combine them only when both intents are clear and compatible.
4. **Fix what broke.** Verify as in IMPLEMENT step 5. Main may have renamed or changed things this branch uses without a textual conflict. Fix mechanical consequences (a renamed import, a new required field, an updated helper signature) in a separate commit `fix(<scope>): adapt to main after rebase (<id>)`. If a fix would change the PR's behaviour, abort (step 6).
5. **Publish.** Run `git push --force-with-lease origin <branch>`. Comment on the PR (`gh pr comment <n> --body …`): "Rebased onto main `<short sha>`", then each conflicting file and how it was resolved. If the "How to test (owner)" steps changed (for example migration numbers), update the PR body with `gh pr edit <n> --body-file …`. Wait for CI as in IMPLEMENT step 10. If it still fails after 3 attempts, comment on the PR with the failing check and report `ci-failed`.
6. **Abort.** Stop here when a conflict needs a decision: both sides changed the same behaviour in incompatible ways, main changed this subtask's requirements, or the fix would change behaviour. Run `git rebase --abort`; the branch on GitHub is left untouched. Comment on the PR with the conflicting files, what each side wanted and what decision is needed. Then report `rebase-failed`.
7. Finish with a clean working tree.

## When you would ask
- Small, reversible choices (naming, an extra check, a default value): decide, record it under "Assumptions" in the relevant doc as CLAUDE.md requires, and list it under "Assumptions to confirm" in the PR.
- Choices that change behaviour the owner will notice, contradict a doc, or need a new dependency or an external API not in `docs/DATA-SOURCES.md` and not verifiable in official docs: do not guess. Add the question to "Open questions" in `docs/PLAN.md`, commit, push, open a **draft** PR that states the question and the options, and report `blocked-question`.

## Report
Your final message is read by the orchestrator, not by the owner. Reply with exactly:

```
RESULT: pr-ready | ci-failed | rebase-failed | blocked-split | blocked-question | blocked-env | skipped-needs-credential
TASK: <id, or the PR number in REBASE mode>
PR: <url or ->
BRANCH: <branch or ->
SUMMARY: <one or two sentences: what was built or how the conflicts were resolved, or why it stopped (for rebase-failed: the conflicting files)>
```
