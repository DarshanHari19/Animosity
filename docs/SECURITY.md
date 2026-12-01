# Security: secrets and accounts

How Animosity's secrets are stored, rotated and protected. Names only: no value ever
belongs in this file, the repo, a transcript or a log.

## Secrets inventory

| Where | What (names only) | Notes |
| :- | :- | :- |
| Local `.env` (repo root, gitignored) | `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `EVAL_TOKEN` | Keep it `chmod 600`. Check it with `pnpm env:check`. The Neon CLI also writes `NEON_BRANCH`, `NEON_BRANCH_ID` and `NEON_FUNCTION_HOST_SUFFIX` here; those are not secrets and the app doesn't read them. |
| Local shell or `.env` only | `MIGRATION_DATABASE_URL` | Owner-role URL for `pnpm db:migrate`. Never set it on Railway. See [database-roles.md](database-roles.md). |
| Nowhere (normally unset) | `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_CUSTOM_HEADERS` | The Anthropic SDK reads them and adds request headers. The server logs a startup warning when either is set, and `pnpm test` strips both. Unset them unless intended. |
| Railway, environments `production` and `staging` | Service variables: the app's database URL, model keys and `EVAL_TOKEN`, plus non-secret settings | One set per environment. |
| Neon console | Role passwords, per branch (`production`, `staging`) | A child branch copies its parent's role passwords until you reset them. |
| Anthropic Console | API keys (narration) | Use one key per environment. |
| OpenRouter | API keys (Jev shadow scorer) | Per-key credit limit. |
| Replit secrets | Old v1 deployment's keys and database URL | v1 is still live at animosityarena.replit.app. The owner shuts it down and deletes the secrets. |
| Dev Mac CLI credentials | `gh` (GitHub), `~/.config/neonctl` (Neon), `~/.railway` (Railway) | Logged-in sessions with account access. |
| GitHub Actions secrets | None | CI uses a disposable Postgres service with throwaway credentials. |

## Rotation routine

Rotate quarterly, and immediately after any exposure: the Anthropic API key, the
OpenRouter API key, the Neon role passwords and `EVAL_TOKEN`.

New `EVAL_TOKEN` (32+ characters; the server and the place you run `pnpm eval` must use
the same value). Run this yourself, not through an agent, so the value never lands in a
transcript; it goes straight to the clipboard:

```sh
openssl rand -hex 32 | pbcopy
```

### API keys and `EVAL_TOKEN`

One environment at a time, staging first:

1. Create the new key (or token).
2. Set it in Railway for that environment (and in local `.env` if you use it there).
3. Redeploy.
4. Check that environment's Railway deploy logs: the startup line `Narration provider configured`
   (narration host and model), and none of the startup config warnings such as
   `ANTHROPIC_API_KEY is not set; narration will be unavailable`,
   `... contains whitespace or "="; treating it as unset`, or `... is not a valid base URL`.
   The build ID doesn't help here (it is the commit SHA, so a same-commit redeploy keeps it),
   and a cached fight never calls the model.
5. The startup check proves the key is present and well formed, not that it works. Proving
   the new model key works takes one fresh fight, which is a paid model call: ask the owner
   first. If narration fails, the fight shows narration status `unavailable` with a code
   such as `LLM_NOT_CONFIGURED` or `LLM_PROVIDER_FAILURE`. `EVAL_TOKEN` is proven the next time the owner runs `pnpm eval`.
6. Revoke the old key only after step 5.

### Neon role passwords

Resetting a Neon role password changes it in place: the old password stops working at
once, so the app loses its database until Railway has the new URL. Expect a brief outage
and keep it short:

1. Staging first. Reset the role password in the Neon console.
2. Immediately set the new `DATABASE_URL` in Railway for that environment and redeploy.
3. Check the deploy logs for database errors, then load a fight that is already cached
   (this reads the database without a model call).
4. Repeat for production.

To rotate without downtime, use two app roles and switch between them; see
[database-roles.md](database-roles.md).

Also:

- Reset the owner-role password after each migration session.
- After creating a Neon child branch, reset its role passwords: until then it shares the
  parent's passwords.

## If a secret leaks

A leak is any value that lands in a transcript, log, commit, PR, issue, screenshot or chat.

1. Rotate first (routine above, starting with the affected environment). Cleanup comes after.
2. Check for misuse: the Anthropic and OpenRouter usage dashboards, and Neon's connection
   activity and monitoring for the affected branch.
3. Clean up copies. Leaked command output can live in several places on the dev Mac:
   - Claude Code transcripts and saved tool results under `~/.claude/projects/` (one folder
     per project).
   - The rtk shell hook's tee logs: rtk saves the full output of commands it truncates or that
     fail. On this Mac they are in `~/Library/Application Support/rtk/tee/`; `rtk config`
     shows the `[tee]` settings.
   - Any PR, issue, commit message, log or screenshot that quoted it.
4. Committed secret: rotation is required even if you rewrite history, because the repo is
   public and history may already be copied. GitHub secret scanning may alert on it; treat an
   alert as a leak.
5. Record what happened and the fix (no values) in the vault note's Gotchas.

## Rules for agents

- Never read `.env` (or `.env.local`, `.env.production` and the like) with `cat`, `grep`,
  `sed`, `head`, `tail`, `awk` or any pipeline. Shell hooks can rewrite command output, and an
  earlier session leaked a database password that way.
- Use `pnpm env:check`. It prints each variable's name and `set` / `blank` / `missing`, never
  a value. A Postgres URL shows `user@host:port/db` and other `*_URL` values their host, only
  when each part passes strict checks; otherwise `(hidden)`. In a worktree, check the main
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

### Claude Code deny rules

`.claude/settings.json` denies:

- **Read rules** (`Read(//**/.env)` and similar): the Read tool, and the file commands
  Claude Code recognizes in Bash (such as `cat`, `head`, `tail`, `sed`), for real env files
  at any path: `.env`, `.env.local`, `.env.*.local`, `.env.development`, `.env.production`,
  `.env.staging`, `.env.test`, backups such as `.env.bak` and `.env~`, and `*.env`.
  `.env.example` stays readable.
- **Bash rules**: any command with a real env file as an argument, where the name starts
  the argument (after a space, `/` or `=`) or is quoted on its own (`".env"`). This covers
  `cat`, `grep`, `diff`, `git diff --no-index`, `cp`, `mv`, `sort`, `base64`, `tee`,
  `source`, `.` and every other reader at once. `process.env`, `import.meta.env`,
  `.env.example`, `.env.prod.example` and `.env.test.log` are not matched.

Why the Bash rules exist: the rtk shell hook rewrites command output, which is how a
password leaked before, and it only stands down for commands that match a Bash deny rule.
The Read rules alone don't stop the hook, so keep the Bash rules; don't trim them.

Known false positives (blocked even though they don't print values):

- A commit message or PR body that mentions `.env` as a word, including heredoc forms such
  as `git commit -m "$(cat <<'EOF' ... .env ... EOF)"`. Workaround: write the message to a
  file and use `git commit -F <file>` or `gh pr create --body-file <file>`.
- A Bash heredoc that writes a script containing `".env"`, such as `join(root, ".env")` in
  a test fixture. Workaround: write the script with the Write tool, and have the script
  create its fixture `.env` files itself.
- `ls -la .env`, `chmod 600 .env`, `test -f .env`, `rm` of a worktree copy,
  `git check-ignore .env`, `docker compose --env-file .env`. Use `pnpm env:check` for
  existence and permissions; the owner runs `chmod` and deletions.

Not covered:

- Wildcard and obfuscated names: `cat .env*`, `grep X .env*`, `cat .en?` and `cat .en""v`
  match no deny rule, and the rtk hook rewrites their output.
- A quoted path such as `cat "./.env"` (the Read rules still stop `cat`).
- Any program that opens the file itself (a Node or Python script, `grep -r` over a
  directory, a binary called by another path or through `sh -c`). The `loadDotEnv`
  one-liner above is deliberately allowed.

Proposed follow-up, pending the owner's decision: a repo PreToolUse hook that refuses any
Bash command naming `.env` in any form (except `.env.example`) would close the wildcard and
obfuscation gap. It is not implemented.

Deny rules are a guardrail, not a security boundary. They match command text, so the
rules above still apply.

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
