# Redirecting the old Replit link (Phase 7)

This branch (`replit-redirect`) is only for Replit. Never merge it to `main`, and never merge `main` into it. It replaces the v1 app with `scripts/replit-redirect.mjs`, which sends every request to the same path and query on `https://animosity.app`. It needs no install, no build, no database and no secrets. The old `scripts/post-merge.sh` (which ran `pnpm install` and a database push) is deleted on this branch.

Replit's UI labels change often. Where a label below differs, look for the closest match. The Replit Shell may be bash, not zsh; the commands below work in both.

Do not let Replit Agent help with any of this. It may reinstall packages, run `db push`, or rewrite `.replit`. Use only the Shell and the Publishing pane. If something fails, ask Claude Code (not Replit Agent).

## Publish

1. Open the Replit Shell. Commit or stash any local Replit changes first.
2. Record where you are, so you can roll back:
   ```
   git rev-parse --abbrev-ref HEAD; git rev-parse HEAD
   ```
   Write down both lines. Also note the current build and run commands in the Publishing pane.
3. Check the remote with `git remote -v`. `origin` must be `https://github.com/DarshanHari19/Animosity.git`. If it is missing or different, add or fix it: `git remote add origin https://github.com/DarshanHari19/Animosity.git` (or `git remote set-url origin ...`).
4. Switch branches from the Shell: `git fetch origin && git checkout replit-redirect`. Do not use the Pull button or a merge from main.
5. Confirm `.replit` starts with the comment "Redirect-only config" and that `artifacts/*/.replit-artifact/` no longer exists.
6. Open **Publishing** (also called **Deployments**). Choose **Autoscale**, the smallest machine (lowest CPU and memory) and the lowest maximum number of servers (1). The run command should read `sh -c "PORT=8080 node scripts/replit-redirect.mjs"` and the build command should be empty. If the UI still shows an old build command (`pnpm ... build`), clear it.
7. Publish (**Republish** if already published).

## Verify

From any terminal (not a browser first, which may cache the redirect):

```
curl -sI "https://animosityarena.replit.app/share/lion-vs-grizzly-bear-land.html?a=Lion&b=Grizzly+bear&environment=land&mode=forced_fight"
```

Expect `301` and `location: https://animosity.app/share/lion-vs-grizzly-bear-land.html?a=Lion&b=Grizzly+bear&environment=land&mode=forced_fight`. Then open that old link in a browser and confirm the new site shows Lion vs Grizzly bear, land, forced fight. Also try `https://animosityarena.replit.app/?a=Lion&b=Grizzly+bear&environment=land&mode=forced_fight`.

## If publishing fails or the redirect misbehaves (rollback)

1. In the Shell: `git checkout <the commit you recorded>` (or `git checkout <recorded branch>`).
2. Restore the old build and run settings in Publishing if you changed them.
3. Republish. If Publishing offers a previous-deployment rollback, you can use that instead.

This only works while the old Secrets and database still exist, which is why cleanup comes last.

Likely causes of a failed publish:

- **Port.** `.replit` must keep `localPort = 8080` and `externalPort = 80`. The server listens on 0.0.0.0.
- **Health check got a redirect.** Replit's promotion check has been seen to request the app root directly on 127.0.0.1 and to fail on a 301 (forum thread: https://replit.discourse.group/t/…/9492). So the server answers **200** with a small page (meta refresh plus a link to the same animosity.app URL) when a request has no `X-Forwarded-Proto` header, meaning it did not come through Replit's proxy. Real visitors come through the proxy, carry that header, and get the 301. Trade-off: a client that bypasses the proxy gets a 200 page that forwards by refresh, not a 301. If the check still fails, copy the Publishing log to Claude Code (not Replit Agent).

## Cleanup (point of no return)

Cleanup removes the rollback. Do it only after the redirect has worked for about a day.

1. Delete all Secrets in **both** the workspace Secrets pane and the deployment (Publishing) secrets. The redirect uses none: this covers the old database URL, model keys and AI Integrations keys.
2. Delete the Replit database, both the development and production ones if both exist. This cannot be undone; keep any export you want first.
3. Turn off anything else drawing credits: Agent subscriptions or add-ons, always-on or Boost settings, other deployments.
4. Check Billing / Usage: the deployment should show the smallest Autoscale tier, the database and integrations no usage, and no unexpected recurring charge. Look again the next day.
5. Set a reminder now for about two months out: **unpublish** the deployment, then delete the Replit app, and confirm no ongoing charges. Old links stop working after that.

## What the redirect does

- Requests through Replit's proxy (any method, including HEAD and POST) get a 301 to `https://animosity.app` plus the original path and query. The host is a constant in the script, never taken from the request or environment.
- Over-long (more than 2048 characters), malformed or non-path request targets go to `https://animosity.app/`.
- Redirect responses carry `Cache-Control: public, max-age=86400` (one day), so a mistake can be corrected within a day. The 200 fallback page is `no-store`.
- Logs only method and path, never the query string.
