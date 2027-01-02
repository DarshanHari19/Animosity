# Security: secrets and accounts

How Animosity's secrets are stored, rotated and protected. Names only: no value ever
belongs in this file, the repo, a transcript or a log.

## Secrets inventory

| Where | What (names only) | Notes |
| :- | :- | :- |
| Local `.env` (repo root, gitignored) | `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `EVAL_TOKEN` | Keep it `chmod 600`. Check it with `pnpm env:check`. The Neon CLI also writes `NEON_BRANCH`, `NEON_BRANCH_ID` and `NEON_FUNCTION_HOST_SUFFIX` here; those are not secrets and the app doesn't read them. |
| Local shell or `.env` only | `MIGRATION_DATABASE_URL` | Owner-role URL for `pnpm db:migrate`. Never set it on Railway. See [database-roles.md](database-roles.md). |
| Nowhere (normally unset) | `ANTHROPIC_CUSTOM_HEADERS`, `ANTHROPIC_AUTH_TOKEN` | The Anthropic SDK reads `ANTHROPIC_CUSTOM_HEADERS`, but the narrator sends exactly five request headers (`accept`, `content-type`, `user-agent`, `anthropic-version`, `x-api-key`), each with a value of its own (the pinned API version, its own key), so the variable changes nothing that is sent. A malformed value (an empty `Authorization`, a bad header name) still makes the SDK throw before a request: that narration attempt fails and spends its reservation. The server logs a startup warning when it is set. The narrator passes its API key explicitly, so the SDK never reads `ANTHROPIC_AUTH_TOKEN`. `pnpm test` strips both. Unset them. |
| Railway, environments `production` and `staging` | Service variables: the app's database URL, model keys and `EVAL_TOKEN`, plus non-secret settings | One set per environment. |
| Neon console | Role passwords, per branch (`production`, `staging`) | A child branch copies its parent's role passwords until you reset them. |
| Anthropic Console | API keys (narration) | Use one key per environment. |
| OpenRouter | API keys (Jev shadow scorer) | Per-key credit limit. |
| Replit secrets | Old v1 deployment's keys and database URL | v1 is still live at animosityarena.replit.app. The owner shuts it down and deletes the secrets. |
| Dev Mac CLI credentials | `gh` (GitHub), `~/.config/neonctl` (Neon), `~/.railway` (Railway) | Logged-in sessions with account access. |
| GitHub Actions secrets | None | CI uses a disposable Postgres service with throwaway credentials. |

**What narration failure reports contain.** The Anthropic response is not logged. When a narration attempt fails, the log warning, the diagnostic journal (`generated-artifacts/narration-diagnostics/attempts.jsonl`), the eval diagnostic callback and the corrective retry request carry only fixed checks, plus one exception: if the response has exactly one call to the forced narration tool with an object input, that input is the model's own output, and the strings in it appear in those four places through the validation messages (an unknown key, a bad enum value, `fact_ids` and `fact_used` strings) and the offending text, because the retry shows the model its own mistake. If the response has no such call, or its envelope is malformed, nothing of it is passed on (`raw_model_text` is `null`). The rest of a response (`model`, `stop_reason`, ids, thinking and text blocks) never is, and the usage log takes only the configured model, a fixed set of stop reasons and integer counts.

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
- Never run `scripts/with-env.mjs` (or another script that loads `.env`) with an arbitrary
  command such as `printenv`; use the package scripts (`pnpm test`, `pnpm db:migrate`).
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

### Env-read hook

The deny rules match exact names, so `.claude/settings.json` also registers a PreToolUse
hook, `scripts/claude-hooks/block-env-reads.mjs`, for the Bash and Grep tools (a Bash
matcher also sees commands started with the Monitor tool). It adds to the deny rules; it
doesn't replace them. When a command is ambiguous it blocks: these are agent commands, and
each false positive below has a workaround.

#### When this is active

Claude Code loads hooks and deny rules from the settings in the directory a session starts
in, and `$CLAUDE_PROJECT_DIR` stays at that directory (the main checkout) even for agents
working in `.claude/worktrees/`. So none of this protects anything until it is on the main
checkout's branch (merged to `main`) and sessions are restarted. If the main checkout
switches to a branch without the script while these settings are loaded, `onFailure:
"block"` refuses every Bash and Grep call; recover with `disableAllHooks` (see "To turn
the hook off" below).

#### What it blocks

- **Bash**: it reads the command as both bash and zsh would, as a superset:
  - removes quoting (`''`, `""`, `$'...'` with its escapes decoded, backslashes);
  - splits words on whitespace and `; & | ( ) < >`, inside quotes too (text that
    `sh -c`, `bash -c` or `eval` re-parses is still seen);
  - turns every value it can't see into "anything": `$x`, `${...}`, `$(...)`, backticks,
    a zsh alternation, glob flag or extglob group in the middle of a word (`.e(n|x)v`,
    `.e(#i)NV`, `.e@(n)v`), and `$` inside single quotes. It also scans the text inside
    `$(...)`, backticks and `(...)`, and the part after a `${}` operator
    (`${X:-.env}`, `${X#...}`, `${X//a/b}` and the rest). Without an operator, a `${}`
    is only an unknown value: `${process.env.X}` is a "bad substitution" in both shells,
    so it passes;
  - reads a simpler zsh group as its one alternative (`.e(n)v` is `.env`), and a group at
    the end of a word also as a qualifier that adds nothing to the name (`*(D)`), so a
    markdown link such as `[a](README.md).` passes;
  - also checks what follows an unknown value as a word of its own (`cat${IFS}.env`);
  - skips a `#` comment, then rescans every line with fresh quote state, so an apostrophe
    in a comment or heredoc body (`don't`, `it's`) can't hide the next line;
  - splits each word on `/ = : @ ,`, except inside a bracket expression (`.[!=]nv`).

  It blocks when a piece is a real env file name (`.env`, `.env.<anything>`, `.env~`, any
  case, except names ending in `.example`), or a glob, brace pattern or unknown value that
  could match one. So `cat .env*`, `cat .en?`, `cat .en""v`, `cat '.e'nv`, `cat .[e]nv`,
  `cat .{env,x}`, `cat .*`, `cat "./.env"`, `cat ${X:-.env}`, `cat .e$()nv`,
  `node --env-file=.env x.js` and `f=.env; cat $f` are all refused.
- **Grep**: a `path` or `glob` that is, or could match, a real env file. Grep runs
  ripgrep, whose globs let a leading `*` match dotfiles and override `.gitignore`, so
  `glob: "*"`, `"**/*"`, `"*env*"` and `"*local"` are refused as well as `".env*"`. Without
  a `glob`, ripgrep skips the gitignored `.env`. A negated glob (`!**/node_modules/**`)
  only excludes files, so it is skipped. The search `pattern` is not checked.

Glob rules:

- `?` and `[...]` may match a leading dot (stricter than the shell, so `?env` is refused).
  Bracket expressions understand `!`/`^`, ranges and `[:class:]`, `[=c=]`, `[.c.]` (taken
  as "any character"), and compare case-insensitively.
- A leading `*` in a Bash command follows the shell default and never matches a leading
  dot, so `ls *`, `ls *.md` and `*env*` pass.
- That stops being true under zsh `globdots`/`extendedglob`, bash `dotglob`/`extglob`, a
  non-empty `GLOBIGNORE`, and with zsh glob flags or qualifiers (`(#i)`, `*(D)`). The hook
  switches to strict mode for the whole command when it sees:
  - one of those names (any case, underscores ignored) in the command or in a dequoted
    word, so `setopt globdot''s`, `shopt -s dot\glob` and `bash -c 'shopt -s dot""glob'`
    count;
  - a short-flag cluster containing `4` or `6`, or an unknown value, after `set`, `setopt`
    or `zsh` (`set -4`, `zsh -4fc`, `setopt $o`; `-4` is zsh's GLOB_DOTS);
  - `(#` followed by a letter, or a qualifier containing `D` right after a `*` or `?`
    with no space in between. Prose such as "(#12)" or "(Docker)" doesn't count.

  Strict mode drops the exemption, treats zsh's `^ # ~` as glob operators, and refuses
  `cat *`.
- Wherever a leading `*` (or a leading unknown value, as in `$X.local`) may match a dot,
  the pattern is checked against a list of common env names (`.env`, `.env.local`,
  `.env.production`, `.env.bak` and so on, in the script) instead of every possible
  `.env.<anything>`, so Grep's `*.ts` and a command's `$f.txt` still pass.

Allowlist (whole command only, so `pnpm env:check && cat .env*` is still refused), each
with an optional `export PATH=<dir>:$PATH && ` prefix:

- the `loadDotEnv` test one-liner above, in its relative form (`./scripts/env-file.mjs`
  with `../../../.env`) and its absolute form (`<root>/scripts/env-file.mjs` with
  `<root>/.env`, the same root), optionally after `cd <dir> && ` and followed by
  `2>&1 | tail -<n>`;
- `pnpm env:check`;
- `node scripts/env-check.mjs`, with an optional `--root <path>`.

When it blocks, Claude sees a short reason naming the rule (`env-name`, `env-glob`,
`too-complex` or `hook-error`) and a pointer to `pnpm env:check` and this file. It never
repeats the command. Every check spends from a work budget proportional to the command's
size; a pathological command that exhausts it is refused (`too-complex`). If the input
isn't valid JSON or the script fails, it blocks only when the input mentions `env`, and
lets everything else through, so a hook bug doesn't stop all work. The settings entry sets
`onFailure: "block"` and a 5-second timeout, so a hook that can't start or times out
refuses the call. `onFailure` needs Claude Code 2.1.295 or later; on older versions a
failing or timed-out hook silently allows the call. A run takes about 25 ms, almost all of
it Node startup.

With the rtk hook: when several PreToolUse hooks decide, deny wins (the documented
precedence is deny > defer > ask > allow), and rtk returns only a rewrite with no decision,
so a block here stops the call whatever rtk proposed. Matching hooks run in parallel, so this
hook checks the command as Claude wrote it, not rtk's rewrite; that part is inferred from
the docs, not tested in a live session.

#### To turn the hook off

The owner isn't affected: the hook only governs Claude's tool calls. To read a real env
file deliberately, do it in your own terminal, outside Claude Code. To turn the hook off:

- for one session: `claude --settings '{"disableAllHooks": true}'` (this turns off every
  hook, including rtk);
- for yourself in this project: `"disableAllHooks": true` in `.claude/settings.local.json`
  (same caveat);
- for everyone: remove the `hooks` entry from `.claude/settings.json` in a reviewed change.

#### Known false positives

Blocked even though they don't print values:

- A commit message or PR body that mentions `.env` as a word, including heredoc forms such
  as `git commit -m "$(cat <<'EOF' ... .env ... EOF)"`. Workaround: write the message to a
  file and use `git commit -F <file>` or `gh pr create --body-file <file>`.
- A Bash heredoc that writes a script containing `".env"`, such as `join(root, ".env")` in
  a test fixture. Workaround: write the script with the Write tool, and have the script
  create its fixture `.env` files itself.
- `ls -la .env`, `chmod 600 .env`, `test -f .env`, `rm` of a worktree copy,
  `git check-ignore .env`, `docker compose --env-file .env`. Use `pnpm env:check` for
  existence and permissions; the owner runs `chmod` and deletions.
- From the hook:
  - any word that is a real env name or could match one, even when it isn't a file
    argument (`grep -rn ".env" artifacts`, `echo .env`, `perl -ne 'print if /\.env/'`);
  - a quoted glob the shell wouldn't expand (`cat ".env*"`), and `?` or `[...]` patterns
    the shell wouldn't match against a dotfile (`?env`, `.[!e]nv`);
  - an unknown value next to a common env suffix (`cp $f.bak x`, `echo $X.local`);
  - `cat *` or `ls *` in a command that mentions `globdots`, `dotglob` or extended
    globbing or `GLOBIGNORE`, a `(#x` glob flag or a `*(...D...)` qualifier, and any zsh `^`
    pattern there;
  - Grep globs that begin with `*` and match a common env name (`*`, `**/*`, `*.bak`,
    `*local`).

  Same workarounds: search for `process.env` or `env-file` instead of `.env`, name files
  explicitly, give Grep a `glob` such as `*.ts`.

#### Not covered (by the deny rules or the hook)

- Names computed when the command runs: `$(printf ...)`, `$(echo ... | base64 -d)`, `rev`,
  a variable set outside the command (`cat $F`), a name split across separate assignments
  (`a=.e; b=nv; cat $a$b`: neither part is a real name and `$a$b` is two unknown values),
  or a string built inside an interpreter (`python -c "open('.e'+'nv')"`).
- Names found by one command and piped into another: `ls -a | grep env | xargs cat`,
  `cat $(ls -a | grep '^.env$')`.
- Any program that opens the file itself: a Node or Python script; `grep -r`, `cp -r`,
  `tar` or `rsync` over a directory; a binary called by another path or through
  `sh -c "$(...)"`. The `loadDotEnv` one-liner above is deliberately allowed.
- This repo's own scripts that load `.env` (through `scripts/load-env.mjs`):
  `scripts/with-env.mjs`, `scripts/dev.mjs`, `scripts/screenshots.mjs`, and the root
  `pnpm test`, `db:migrate`, `db:push` and `eval` scripts built on `with-env.mjs`. They put
  the values in a child process's environment, so `node scripts/with-env.mjs printenv`
  would print them. Agents must never run `with-env.mjs` with an arbitrary command (only
  through the package scripts above), and must never print the environment of a process
  started by these scripts.
- Tools whose own globs let a leading `*` match a dotfile, used from Bash: `find . -name
  '*env*' -exec cat`, `grep -r --include='*env*'`, `rg --hidden -g '*env*'`. The hook reads
  command arguments with shell rules so that `ls *` and `ls *.md` stay usable.
- A leading `*` (in a Grep glob, or with dotfile globbing on) or a leading unknown value
  that matches only an uncommon env name: Grep `glob: "*.foo"` would return a `.env.foo`.
- Dotfile or extended globbing turned on in a way the command text doesn't show: in a zsh
  startup file, through a command held in a variable (`$cmd`), an alias or function, by
  `emulate`, or in a script the command runs. The hook only sees the command text.
- Names such as `prod.env` (`*.env`): the Read rules cover them; the hook doesn't, because
  `process.env` has the same shape.
- The Read tool for env names outside the Read rule list (such as `.env.foo`); the hook
  doesn't check Read.

The deny rules and the hook are guardrails, not a security boundary. They match command
text, so the rules for agents above still apply.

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
