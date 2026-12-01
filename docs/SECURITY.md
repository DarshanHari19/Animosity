# Security: secrets and accounts

How Animosity's secrets are stored, rotated and protected. Names only: no value ever
belongs in this file, the repo, a transcript or a log.

## Secrets inventory

| Where | What (names only) | Notes |
| :- | :- | :- |
| Local `.env` (repo root, gitignored) | `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `EVAL_TOKEN` | Keep it `chmod 600`. Check it with `pnpm env:check`. The Neon CLI also writes `NEON_BRANCH`, `NEON_BRANCH_ID` and `NEON_FUNCTION_HOST_SUFFIX` here; those are not secrets and the app doesn't read them. |
| Local shell or `.env` only | `MIGRATION_DATABASE_URL` (planned) | Owner-role URL for `pnpm db:migrate`. Never set it on Railway. See [database-roles.md](database-roles.md) for the least-privilege app role. |
| Railway, environments `production` and `staging` | Service variables: the app's database URL, model keys and `EVAL_TOKEN`, plus non-secret settings | One set per environment. |
| Neon console | Role passwords, per branch (`production`, `staging`) | A child branch copies its parent's role passwords until you reset them. |
| Anthropic Console | API keys (narration) | Use one key per environment. |
| OpenRouter | API keys (Jev shadow scorer) | Per-key credit limit. |
| Replit secrets | Old v1 deployment's keys and database URL | v1 is still live at animosityarena.replit.app. The owner shuts it down and deletes the secrets. |
| Dev Mac CLI credentials | `gh` (GitHub), `~/.config/neonctl` (Neon), `~/.railway` (Railway) | Logged-in sessions with account access. |
| GitHub Actions secrets | None | CI uses a disposable Postgres service with throwaway credentials. |

## Rotation routine

Rotate quarterly, and immediately after any exposure:

- Anthropic API key
- OpenRouter API key
- Database role passwords (Neon)
- `EVAL_TOKEN`: generate with `openssl rand -hex 32` (32+ characters). The server and the
  place you run `pnpm eval` must use the same value.

Order, one environment at a time (staging first):

1. Create the new key or password.
2. Set it in Railway for that environment (and in local `.env` if you use it there).
3. Redeploy.
4. Check `https://<host>/api/health` shows the new build ID, and that a cached fight still loads.
5. Revoke the old key or password.

Also:

- Reset the owner-role password after each migration session.
- After creating a Neon child branch, reset its role passwords: until then it shares the
  parent's passwords.

## If a secret leaks

A leak is any value that lands in a transcript, log, commit, PR, issue, screenshot or chat.

1. Rotate first (routine above, starting with the affected environment). Cleanup comes after.
2. Then clean up: delete or edit the transcript, log, comment or screenshot where you can.
3. Committed secret: rotation is required even if you rewrite history, because the repo is
   public and history may already be copied. GitHub secret scanning may alert on it; treat an
   alert as a leak.
4. Record what happened and the fix (no values) in the vault note's Gotchas.

## Rules for agents

- Never read `.env` (or `.env.local`, `.env.production` and the like) with `cat`, `grep`,
  `sed`, `head`, `tail`, `awk` or any pipeline. Shell hooks can rewrite command output, and an
  earlier session leaked a database password that way.
- Use `pnpm env:check`. It prints each variable's name and `set` / `blank` / `missing`, never
  a value (Postgres URLs show only `user@host:port/db`). In a worktree, check the main
  checkout's file with `node scripts/env-check.mjs --root ../../..`.
- Never copy `.env` into a worktree. To run tests in a worktree with the real database,
  load the main checkout's `.env` into the process instead (from the worktree root):

  ```sh
  node --input-type=module -e 'const {loadDotEnv}=await import("./scripts/env-file.mjs"); loadDotEnv("../../../.env"); const {spawnSync}=await import("node:child_process"); process.exit(spawnSync("pnpm",["test"],{stdio:"inherit"}).status??1)'
  ```

- Never print a key, token, password or connection string: not in command output, test
  output, commit messages, PR bodies or docs. Tests use obviously fake values.
- Never put real values in `.env.example`; its values stay blank.
- Stop and ask before anything that touches Railway, Neon, Anthropic or OpenRouter settings.

`.claude/settings.json` denies Claude Code reads of real env files (`.env`, `.env.local`,
`.env.production` and similar, at any depth) through the Read tool and through `cat`,
`head`, `tail`, `less`, `more`, `grep`, `rg`, `sed` and `awk`, while leaving `.env.example`
readable. Deny rules are a guardrail, not a guarantee: they match command text, so other
forms (a script that opens the file, `grep -r` over a directory, a different binary path)
are not caught. The rules above still apply.

## Account security checklist (owner)

Gmail comes first: it can reset every other account.

- [ ] Gmail: passkey or TOTP 2FA, current recovery phone and email, review recovery codes
- [ ] GitHub: 2FA, recovery codes stored offline; review personal access tokens, OAuth apps and SSH keys; check the Railway and Claude GitHub app scopes (only this repo)
- [ ] GitHub repo settings: secret scanning, push protection, Dependabot alerts, and a ruleset on `main` (pull request with passing CI, no force-push, no deletion)
- [ ] Railway: 2FA; review team members and tokens
- [ ] Neon: 2FA; review API keys
- [ ] Porkbun: 2FA, transfer lock, auto-renew, API access off unless used, DNSSEC, optional CAA record for `letsencrypt.org`
- [ ] Anthropic: 2FA, a dedicated workspace, separate keys per environment, workspace monthly spend limit about $20 with alerts at $5 and $10
- [ ] OpenRouter: 2FA, per-key credit limit about $5
- [ ] UptimeRobot: 2FA, a monitor on `/api/health`
- [ ] Replit: 2FA, shut down the old deployment, delete its secrets
