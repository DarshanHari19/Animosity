# Animosity: rules for every agent

Animosity is a fact-based animal matchup simulator. A deterministic engine decides who is favored from sourced data; the AI only narrates. v1 was built on Replit; it is being migrated to self-hosted infrastructure (see docs/MIGRATION_PLAN.md).

## Rules

1. Do not change engine scoring, traits.json values, source tiers, verdict text, or narration validation rules unless the task explicitly says so and METHODOLOGY.md is updated in the same change with a changelog row.
2. While working, run the tests related to your change. Before you report done, run the backend tests, frontend tests, and type checks once, in full (see "Running tests"; the heavy rig tests run on GitHub, not here). If anything fails, stop and report. Never edit, skip, or delete a test to make it pass.
3. Never commit secrets. Keys live in `.env` locally (gitignored) and in the host's secret settings in production. Keep `.env.example` current with every variable, values blank.
4. Stop and ask before creating accounts, spending money, changing DNS, running paid evals, merging to main, or deleting anything on Replit.
5. Stay inside the repo. Stop and ask before installing system software (Homebrew, global npm packages, runtimes), changing files outside the repo (except the vault note in Project memory), or deleting anything outside the repo, including caches. Project dependencies through `pnpm install` are fine.
6. End each task with a short report: what changed, test counts, and anything done that wasn't asked for.
7. Build test-first (TDD). Write the failing test, run it and confirm it fails for the expected reason, write the minimum code to pass, rerun it, then refactor. Bug fixes start with a test that reproduces the bug. Plans list the tests before the code. Rewriting a test is allowed only where a task deliberately replaces the UI or behavior it covers, and each changed expectation is listed in the PR; this never overrides rule 2.

## Secrets

- Never read `.env` or any real env file with `cat`, `grep`, `sed`, `head`, `awk` or any pipeline: shell hooks can rewrite output and leak values. Use `pnpm env:check` (names and set/blank/missing only). Never run `scripts/with-env.mjs` with an arbitrary command (it loads `.env`).
- Never copy `.env` into a worktree; to run tests there with the real database, use the `loadDotEnv` one-liner in `docs/SECURITY.md`.
- Never print a key, token, password or connection string: not in output, tests, commits, PR bodies or docs. `.claude/settings.json` denies commands that name a real env file, and its env-read hook also refuses wildcard and obfuscated forms (`.env*`, `.en?`, `.en""v`); for a commit message that mentions one, use `git commit -F <file>`.
- Stop and ask before touching Railway, Neon, Anthropic or OpenRouter settings. Inventory, rotation and leak response: `docs/SECURITY.md`.

## Workflow

- The main session is the Architect: it plans, assigns, checks results, reports, and updates the vault note when a task finishes. It doesn't edit repo files.
- Match the process to the risk:
  - Small (copy, docs, a one-file style tweak): Fast Worker, no worktree. Run the related tests; no review.
  - Normal (frontend features and fixes, API outside the engine, tooling): Builder in a worktree, then Reviewer. After a small follow-up fix, the Architect checks the diff and reruns the tests; send it back to Reviewer only if the follow-up is substantial.
  - High stakes (engine, `traits.json`, source tiers, verdict text, narration checks, secrets, deploy config): Builder, Reviewer, and a Second Reviewer who doesn't see the first review.
- UI changes: run `pnpm screenshots` and look at the phone and desktop shots before reporting done.
- One task per session. Start a new session for each phase or task; this file, the vault note, and `docs/MIGRATION_PLAN.md` are the handoff. Don't paste old transcripts.

## Running tests

The owner's laptop has no fan, so full test runs overheat it.

- While working, run only the test files related to your change (for example `pnpm --filter @workspace/fight-club exec vitest run src/path/file.test.tsx`). Run the full suite once, at the end.
- Never run two full suites at the same time. This counts across all agents and worktrees on the machine. Before starting any vitest run, check for one already running with `pgrep -fl '[v]itest/vitest.mjs'` (matches only the real vitest process, not a shell whose text mentions vitest, so two agents waiting in a loop on it don't block each other; the brackets are the point) and wait for it to finish. Never kill a run you didn't start.
- Keep `maxWorkers: 2` in `artifacts/fight-club/vitest.config.ts`. Don't raise it in the config or on the command line.
- Don't skip, delete or weaken tests, and don't reduce coverage or iteration counts, without asking the owner.
- The heavy rig tests run on GitHub, not on the laptop. `pnpm test` (and `pnpm --filter @workspace/fight-club test`) runs everything except the six acceptance sweeps. The sweeps (`pnpm test:rig-sweep`) and the dense tier (`pnpm test:rig-dense`) run in full on GitHub for every pull request and every push to its branch, split into shards, in the `rig-sweep` and `rig-dense` jobs of `.github/workflows/test.yml`, so open a draft PR for work in progress. Don't run `test:rig-sweep` or `test:rig-dense` in full locally.
- When you change rig files (rigs, clips, holds, strikes, timeline, scene, acceptance), check the affected pairs locally with a narrowed run, for example `RIG_PAIRS="Grizzly bear|Polar bear;Lion" pnpm --filter @workspace/fight-club test:rig-sweep` (add a path such as `src/components/arena/rig/acceptance-phone-sand.test.tsx` for one floor and size; `test:rig-dense` takes it too). Entries are `A|B`, `A|*`, `*|A` or just `A` (either side). It fails if set on CI or if an entry matches no pair, and it can't be combined with `RIG_SHARD`, which is how CI splits the pairs.
- A rig change isn't done until the `rig-sweep` and `rig-dense` jobs on GitHub are green for that commit. Look at the checks on the pull request, or `gh run list --branch <branch>`. The check named `test` is the last job of the workflow: it waits for `unit`, `rig-sweep` and `rig-dense` and fails unless all three succeeded (a skipped or cancelled one fails it), so it is the one check the ruleset for main requires.
- A new animal squares the pair count. `src/test/test-tiers.test.tsx` fails when the largest shard (as the selector really deals the pairs, for the roster and for twelve animals) would hold more pairs than budgeted: raise the shard count in `src/test/projects.ts` and the matrix and `RIG_SHARD` in the workflow together. The sweeps are sized for twelve animals (6 shards of 24 pairs, and 12 of 12 for the dense tier). The same test fails if a test file is in no vitest project or in two, or if a heavy file takes no share of the pairs (it would run in full on every shard): use `selectPairs` or `selectMirrors`, or put a fixed check in the default tier.

## Layout

- `artifacts/api-server/server/`: API, engine (`engine.ts`), narrator, claim checks, eval (`eval.ts`), `traits.json`
- `artifacts/fight-club/src/`: React + Vite frontend
- `lib/api-spec`, `lib/api-zod`, `lib/api-client-react`: OpenAPI spec and generated types
- `lib/db`: database schema (Drizzle)
- `artifacts/mockup-sandbox`: design sandbox, not part of the app

## Commands

Node 24 (`.nvmrc`) and pnpm 10.26.1 (`packageManager`). Run from the repo root.

- First-time setup: `cp .env.example .env` and edit it (set `DATABASE_URL`), `pnpm install`, `pnpm db:migrate`. Default database is Neon staging when `.env` points there; for the Docker fallback also set `POSTGRES_PORT` and the `DATABASE_URL` port if 5432 is taken and run `docker compose up -d` first
- Dev (API on `PORT`, default 8080; web on `WEB_PORT`, default 5173, proxying `/api`): `pnpm dev`
- Check `.env` without printing values: `pnpm env:check` (in a worktree: `node scripts/env-check.mjs --root ../../..`)
- Screenshots (needs a running frontend): `pnpm screenshots` captures the picker, VS, bout stage and How it works at 360, 390, 768 and 1280 widths into `screenshots/`. It blocks every non-GET request, so it never sends `POST /api/fight` or makes a model call. Target is `--base-url`, then `SCREENSHOT_BASE_URL`, then `http://localhost:$WEB_PORT`. Optional `--pair "Animal A,Animal B"` (or `SCREENSHOT_PAIR`) picks the VS matchup (default Hippopotamus,Lion); `--out <dir>` (or `SCREENSHOT_OUT`) changes the output directory
- Tests (backend + frontend): `pnpm test` (loads `.env` but strips the provider keys and URLs and `MIGRATION_DATABASE_URL`, so tests never use billable keys)
  - Backend only: `pnpm --filter @workspace/api-server test`
  - Frontend only: `pnpm --filter @workspace/fight-club test` (leaves out the six rig acceptance sweeps and the dense tier)
  - Heavy rig tests, run on GitHub and only narrowed locally (see "Running tests"): `pnpm --filter @workspace/fight-club test:rig-sweep` (every pair, floor and size, a look every 33 ms) and `test:rig-dense` (the sweeps every 11 ms, plus the exhaustive contact, framing and footing checks)
- Type checks: `pnpm typecheck`
- Database schema: `pnpm db:migrate` (alias `pnpm db:push`; runs drizzle-kit push over `MIGRATION_DATABASE_URL` (owner role) when set, which must reach the same database as `DATABASE_URL` or the push stops with an error; else over `DATABASE_URL_UNPOOLED` only when it is the `-pooler`-less twin of `DATABASE_URL` (same database, port and user); else `DATABASE_URL`)
- Database: Neon staging is the default (pooled `DATABASE_URL` on the owner role locally, optional direct `DATABASE_URL_UNPOOLED` or `MIGRATION_DATABASE_URL`, the latter for schema pushes only and never in Railway). After the switch in `docs/database-roles.md`, Railway uses the least-privilege `animosity_app` role. Docker is the fallback: set `DATABASE_URL` to the Docker URL and clear `MIGRATION_DATABASE_URL` and `DATABASE_URL_UNPOOLED`. `db:migrate` prints the target host, database, role and variable before pushing
- Narration eval (paid model calls, 75 fights): `pnpm eval` (ask first). Target is `--base-url`, then `EVAL_BASE_URL`, then `http://localhost:$PORT` (default 8080)
- Root scripts load the repo-root `.env`; variables already in the shell win
- Deploy (Railway, `production` = animosity.app and `staging` environments): `railpack.json` (build and start commands); build locally with `pnpm build:deploy`. Health check, region, replicas and sleeping are dashboard settings. Steps and variables are in README "Deploy (Railway)". `EVAL_TOKEN` (32+ characters) must match between server and `pnpm eval`
- CI (`.github/workflows/test.yml`) runs on every pull request (fork or not), on every push to `main`, and by hand. Job `unit` runs the tests and type checks; the heavy rig tests run in their own sharded jobs (`rig-sweep`, `rig-dense`); the final job `test` needs all three and is the required check. Heavy tests run for every pull request and every push to its branch, so open a draft PR for work in progress

## Source of truth

- `METHODOLOGY.md`: scoring rules, outputs, limitations, changelog
- `SOURCES.md`: data provenance and source tiers
- `docs/MIGRATION_PLAN.md`: current work, one phase at a time
- `docs/ARENA_SHOW_PLAN.md`: product roadmap (the Arena show), one phase at a time; design in `docs/superpowers/specs/2026-12-06-arena-show-design.md`

## Project memory

- Before starting, read `~/vault/projects/animosity.md`. The repo docs win if they disagree with it.
- Before ending a session, update the note's Status, Next, and Decisions; add anything that broke and its fix to Gotchas; update the `updated` date. Keep the note under one screen.
- When several agents work on one task, only the agent that finishes the task updates the note.
