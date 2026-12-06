# Redirecting the old Replit link (Phase 7)

This branch (`replit-redirect`) is only for Replit. Never merge it to `main`. It replaces the v1 app with `scripts/replit-redirect.mjs`, which answers every request with a 301 to the same path and query on `https://animosity.app`. It needs no install, no build, no database and no secrets.

Replit's UI labels change often. Where a label below differs, look for the closest match.

## Publish

1. In the Replit workspace, open the Git pane (or the Shell). Commit or stash any local Replit changes first, so nothing is lost.
2. Fetch, then switch to the branch: `git fetch origin && git checkout replit-redirect` (or pick `replit-redirect` in the Git pane's branch menu).
3. Open the file list and confirm `.replit` starts with the comment "Redirect-only config" and that `artifacts/*/.replit-artifact/` no longer exists.
4. Open **Publishing** (also called **Deployments**). Choose **Autoscale** and the smallest machine (lowest CPU and memory) with the lowest maximum number of servers (1). Under **Adjust settings** / **Advanced** the run command should read `sh -c "PORT=8080 node scripts/replit-redirect.mjs"` and the build command should be empty. If the UI shows an old build command (`pnpm ... build`), clear it.
5. Publish (**Republish** if the app is already published).

## Verify

From any terminal (do not use a browser first, it may cache the redirect):

```
curl -sI "https://animosityarena.replit.app/?a=Lion&b=Grizzly+bear&environment=land&mode=forced_fight"
```

Expect `HTTP/2 301` and `location: https://animosity.app/?a=Lion&b=Grizzly+bear&environment=land&mode=forced_fight`. Then open that old link in a browser and confirm the new site shows Lion vs Grizzly bear, land, forced fight. Also try one old `share/...html` link.

If publishing fails at the last step ("health check" or "promotion"), the usual cause is the port: `.replit` must keep `localPort = 8080` and `externalPort = 80`, and the server listens on 0.0.0.0 (it does). Tell the agent what the Publishing logs say; do not add Replit Secrets.

## Clean up right after it works

1. Delete **all** Replit Secrets (the Secrets / Tools pane). The redirect uses none. This includes the old database URL, model keys and any AI Integrations keys.
2. Delete any Replit database (PostgreSQL / Database pane), but only after confirming the new site works and you hold any export you want. This cannot be undone.
3. Turn off anything else drawing credits: Agent subscriptions or add-ons, always-on or Boost settings, extra deployments of other apps.

## Check billing

Open Billing / Usage. Confirm the deployment shows the smallest Autoscale tier, the database and old integrations show no usage, and there is no unexpected recurring charge. Look again the next day.

## In about two months

Set a reminder now (for example 2 months from the publish date): **unpublish** the deployment, then delete the Replit app, and check that the account has no ongoing charges. Old links stop working after that.

## What the redirect does

- Every method (GET, HEAD, POST, anything) gets a 301 to `https://animosity.app` plus the original path and query. The target host is a constant in the script, never taken from the request or the environment, so it cannot redirect elsewhere.
- Responses carry `Cache-Control: public, max-age=86400` (one day), so a mistake can be corrected within a day.
- Logs only method and path, never the query string.
