# Animosity

[![Tests](https://github.com/DarshanHari19/Animosity/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/DarshanHari19/Animosity/actions/workflows/test.yml)

A fact-based animal matchup simulator: pick two animals and an arena, see who
is favored and why, then watch a story that cites its facts. It is a hypothetical
comparison, not a prediction of a real encounter.

## Architecture

```text
React picker → Express /api/fight → Zod input → deterministic engine → verdict
                                                    │
                                build-keyed PostgreSQL narration cache
                                     hit │                  │ miss
                                         │        Anthropic narrator
                                         │                  ↓
                                         │       Zod + evidence/text validator
                                         │          │ pass            │ fail
                                         │          ↓                 ↓
                                         │      save to cache    one retry, then
                                         │          │           story unavailable
                                         └──────────┴───────────────→ UI + verdict
                                                    │
                                fresh validated model text → Jev quality monitor
                                                             (shadow only)
```

The engine owns the outcome and verdict text. The narrator supplies the physical
action and climax, never the verdict. Cache hits make no provider calls. Jev
observes only fresh, validated model text and cannot change acceptance, retries,
or the verdict. A failed story never hides a valid engine result.

## Narration reliability

Story-unavailable rates from successive evaluations. The first six covered
60 fights each; the last three covered 75 fights (25 scenarios × 3 runs).
Evaluations 8 and 9 ran on the project's own Anthropic key; evaluation 9 ran
against Railway staging. See `docs/evals/`.
These are observed narration failure rates, **not** verdict accuracy or win
probabilities.

| Evaluation | Fights | Narration unavailable |
|---|---|---|
| 1 | 60 | 23.3% |
| 2 | 60 | 18.3% |
| 3 | 60 | 11.7% |
| 4 | 60 | 10.0% |
| 5 | 60 | 0.0% |
| 6 | 60 | 1.7% |
| 7 | 75 | 0.0% |
| 8 (own Anthropic key, local) | 75 | 1.3% |
| 9 (own key, Railway staging) | 75 | 2.7% |

## Pages and sharing

The picker lives at `/`, the public explanation at `/how-it-works`, and unknown
paths show a friendly arena-themed page linking back to the picker.
The default title is “Animosity: who's favored, and why”.
The 1200×630 share image is `artifacts/fight-club/public/og-image.png`, with its
editable SVG alongside it; `favicon.svg` is the simple arch icon.

“Share this bout” copies a static share landing-page URL with the selected
animals, terrain and mode. The build emits one HTML landing page for each
ordered animal pair and terrain, including mirror matches, so social crawlers
can read the specific title without running JavaScript. A browser immediately
opens the normal picker URL with those selections and starts the existing bout
flow; these links select a matchup, not a saved narration. Existing query-only
links still work and update the browser title after animals load.
Asset links follow the artifact base path. Set `PUBLIC_BASE_URL` (an origin such as
`https://staging.example.com`) at build time to make `og:image` and `twitter:image` absolute everywhere, and add
`og:url` and canonical links on the `share/*.html` pages (not on `index.html`, which serves every route);
unset keeps everything relative. An invalid value fails the build.

## Production safety

`X-Animosity-Eval-Bypass-Cache` bypasses the cache and adds `jev_shadow` (and, after failed
attempts, `eval_diagnostics`) **only** when its value equals `EVAL_TOKEN` (constant-time
compare). With `EVAL_TOKEN` unset, only `NODE_ENV=development` honors the legacy value `1`;
production ignores the header entirely. With the token set, `1` is no longer accepted.
Tests cover all of these cases.

The configured default daily cap is **200 narration provider calls per UTC day**,
including retries, per server process. `NARRATION_DAILY_CAP` can override it.
The fight limit is **10 requests per minute per client**, including cache hits.
Each client may also trigger at most **20 fresh model narrations per UTC day**
(`NARRATION_PER_CLIENT_DAILY_CAP`; cache hits do not count). A client is the IPv4
address, or for IPv6 its /64 prefix (IPv4-mapped IPv6 counts as the IPv4 address).
All counters are in memory, so restarts reset them and replicas have separate
budgets; this is not a durable global spending limit.

Every response (API, static files, SPA fallback, share pages, 404s) carries security headers
from `artifacts/api-server/src/security-headers.ts`: HSTS (1 year, `includeSubDomains`, no
preload), a Content-Security-Policy (`script-src 'self'`; styles and fonts also from Google
Fonts; no inline scripts), `nosniff`, `Referrer-Policy`, `Permissions-Policy`,
`Cross-Origin-Opener-Policy: same-origin` and `X-Frame-Options: DENY`. The generated
`share/*.html` pages contain an inline redirect script and style, so the static server
gives only those files a CSP that adds the SHA-256 of exactly those two blocks. There is no
CORS (the frontend is same-origin), no `X-Powered-By`, and `POST /api/fight` accepts only
`application/json` (anything else is a 415), so cross-site form posts cannot spend the
narration cap. If you add a third-party script, image or API origin, update the policy.

There is currently **no `JEV_MODE` environment-variable switch**. Jev is wired
as an observation-only quality monitor for fresh validated narrations, including
in production. Its scores never enforce acceptance or alter narration.

A minimal React + Vite page and Node + Express TypeScript API, with Zod validation.
PostgreSQL stores validated narration only. No authentication, hit points, or game loop.

**This is a limited hypothetical model, not a scientific prediction.** The
animal profiles and trait values were entered from user-provided data or, for later
roster batches, from the sources listed in SOURCES.md. The
environment-level references have been reviewed against zoological sources, with
uncertainties recorded; other trait sources and numerical measurements have not
been independently verified or changed. Habitat evidence does not validate
fighting ability or the model's environment levels (see [METHODOLOGY.md](METHODOLOGY.md)). The scoring
v1 scores body mass, environment, and, where comparable, bite force.
No fake results or fallback narration are substituted. Favored/even outcomes
require a configured LLM provider; gate outcomes can return explanations without it.

## Run

Apply the schema once, then run both servers from the repo root (Node 24, pnpm 10.26.1).
The steps below use the Docker fallback database; skip `docker compose up -d` if
`.env` points at Neon staging (see below):

```sh
cp .env.example .env   # edit: set DATABASE_URL; set POSTGRES_PORT (and the DATABASE_URL port) if 5432 is taken
docker compose up -d
pnpm install
pnpm db:migrate        # same as pnpm db:push (drizzle-kit push)
pnpm dev               # API on PORT (default 8080), web on WEB_PORT (default 5173)
```

The Vite dev server proxies `/api` to the API port, so open `http://localhost:5173`.
Neon staging is the default database when `.env` points there: set `DATABASE_URL` to its
pooled connection string (host contains `-pooler`, `sslmode=require`) and optionally
`DATABASE_URL_UNPOOLED` to the direct one, both for the owner role `neondb_owner`, then run
`pnpm db:migrate`. Local dev stays on the owner role for now (the persistence test's cleanup needs
`DELETE`); after the switch in [docs/database-roles.md](docs/database-roles.md), Railway uses the
least-privilege `animosity_app` role. Schema pushes use the optional `MIGRATION_DATABASE_URL` when it is
set and stop with an error unless it reaches the same database as `DATABASE_URL` (host apart from
`-pooler`, database name and port; the user may differ). Without it they use
`DATABASE_URL_UNPOOLED` only when it is the `-pooler`-less twin of `DATABASE_URL` (same database,
port and user), else `DATABASE_URL`. The first line printed names the host, database, role and
variable. Roles, grants and the switch-over: [docs/database-roles.md](docs/database-roles.md).
Docker is the fallback: restore the Docker `DATABASE_URL` and clear `MIGRATION_DATABASE_URL` and
`DATABASE_URL_UNPOOLED`.
Set `ANTHROPIC_API_KEY` in `.env` for narration (and `OPENROUTER_API_KEY` for Jev).
Without a model key, fights return verdicts with narration unavailable, and the
server logs one startup warning per missing key.
Run `pnpm env:check` to see which variables `.env` sets (names and set/blank/missing,
never values). How secrets are stored, rotated and handled is in [docs/SECURITY.md](docs/SECURITY.md).

```sh
pnpm run typecheck
pnpm --filter @workspace/api-server test
pnpm --filter @workspace/fight-club test
```

GitHub Actions runs these checks on every pull request, on every push to
`main`, and on demand, using Node 24 and pnpm 10.26.1. The heavy rig tests run
in their own jobs, and the final `test` job (the required check) passes only if
all of them did. CI creates an isolated PostgreSQL service and applies the
schema so the persistence test runs too. Its fixed test-only database
credentials are not secrets and never connect to the app's database. No
model credentials are required, and all model requests are mocked.

Tests use fictional fixtures and mocked LLM responses only. They do not call
an LLM, require a key, or replace scoring in production. The persistence test
uses the development database and deletes its own test row (skipped when no
`DATABASE_URL` is configured). Before running it for the first time:
`pnpm db:migrate`. Its cleanup needs `DELETE`, which the `animosity_app` role doesn't have, so
local `.env` stays on the staging owner role for now (see
[docs/database-roles.md](docs/database-roles.md)). `pnpm test` strips `MIGRATION_DATABASE_URL`.
Frontend regression tests use test-only HTTP responses with the real API hooks
and fake timers for playback. They run without workflows, `PORT`, or `BASE_PATH`.

## Deploy (Railway)

Railway project `carefree-bravery` has two environments of one service, both deploying from `main`:

| Environment | URL | Neon branch | `PUBLIC_BASE_URL` |
|---|---|---|---|
| `production` | `https://animosity.app` (custom domain) and `animosity-production-49511c67.up.railway.app` | `production` (pooled) | `https://animosity.app` |
| `staging` | `https://animosity-staging.up.railway.app` | `staging` (pooled) | staging's own Railway domain |

History: the staging site originally lived in Railway's default `production` environment. That
environment became real production, and a new `staging` environment was created by duplicating
it. That is why the production Railway hostname starts with `animosity-production-`.

Each environment has its own `EVAL_TOKEN`. Both have `TRUST_PROXY_HOPS=2`, `NARRATION_DAILY_CAP`,
`ANTHROPIC_API_KEY` and `OPENROUTER_API_KEY`, and the build, start command and dashboard settings
below apply to both.

One long-running service: Express serves `/api` and the built frontend (including
`share/*.html`). Railpack reads `railpack.json` from the repo: the build step runs
`pnpm build:deploy` (builds only the API and fight-club, with `BASE_PATH=/` and a dummy `PORT`
for Vite, which throws without them) and the start command runs the bundled server. Railpack
installs with `pnpm install --frozen-lockfile` and keeps devDependencies, and sets
`NODE_ENV=production` at runtime. The Node version comes from `.nvmrc` (24). The root `start`
script is a fallback with the same command. Build locally with `pnpm build:deploy`.

Railway no longer reads service settings from the repo for new services (config-as-code is
deprecated and unavailable to new services), so set these in the dashboard:

| Setting | Value |
|---|---|
| Environments | `production` and `staging`, same settings in both |
| Region | US East |
| Replicas | 1 (the rate limiter and daily cap are in memory, so replicas would split them) |
| Health check path | `/api/health` |
| Health check timeout | 120 seconds |
| App Sleeping (serverless) | off |
| Restart policy | on failure |

Steps:

1. Create a Railway project with a service from this GitHub repo, then give it a `production` and a
   `staging` environment (duplicate one to make the other), both deploying from `main`.
2. Set these service variables (names only): `DATABASE_URL` (the Neon branch for that environment, pooled;
   the owner role today, the `animosity_app` role after the switch in
   [docs/database-roles.md](docs/database-roles.md); never `MIGRATION_DATABASE_URL`),
   `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `NARRATION_DAILY_CAP`, `EVAL_TOKEN`,
   `PUBLIC_BASE_URL`, and `TRUST_PROXY_HOPS=2`. `TRUST_PROXY_HOPS=2` is required on Railway,
   not optional: it was verified on Railway (see the proxy check below). Optional: `BUILD_ID`.
   Railway provides `PORT` and `RAILWAY_GIT_COMMIT_SHA`; do not set them.
3. Use `PUBLIC_BASE_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}` (a Railway reference variable) or
   your own domain. It is read at **build** time, so changing it needs a redeploy.
4. Generate the token with `openssl rand -hex 32` (at least 32 characters; shorter disables
   the eval bypass and logs a warning). Your local `.env` `EVAL_TOKEN` must match the
   environment you run `pnpm eval` against (normally staging).
5. Deploy, then check `https://<host>/api/health`: `commit` is the deployed commit. On Railway
   `build_id` is the commit SHA alone, because `RAILWAY_DEPLOYMENT_ID` is not available at build
   time. A redeploy of the same commit keeps the narration cache; a new commit gets a new one.
   (Hosts that provide a deployment ID at build add it as `<commit>.<deployment prefix>`.)
   A deploy not triggered from GitHub (for example `railway up`) has no commit variable:
   `commit` is omitted and `build_id` falls back to a build timestamp.
6. Eval (paid, ask first; use the target environment's `EVAL_TOKEN`): `EVAL_BASE_URL=https://<host> pnpm eval`. A remote target must
   be https; redirects are refused so the token is never sent elsewhere. It takes the expected
   build ID from `/api/health` at the start and stops if it changes mid-run (a redeploy).

### Production database

Neon project `withered-tooth-68013369` has two branches: `production` (default, used by Railway
production) and `staging` (child of production; used by local dev and Railway staging). Neon child
branches copy the parent's role passwords, so reset the password on a branch right after creating
it. The production connection string never goes in `.env`. After the switch in
[docs/database-roles.md](docs/database-roles.md), Railway connects as `animosity_app` and the
owner role `neondb_owner` is only for schema pushes (and local dev on staging, for now).

Push the schema to production from the shell as the owner, typing the direct string in so it stays
out of `.env` and shell history. `read -rs "VAR?prompt"` is zsh syntax; in bash use
`read -rsp "Production owner direct URL: " PROD_OWNER`. Both variables are set so nothing comes
from `.env` (staging):

```sh
read -rs "PROD_OWNER?Production owner direct URL: "; echo
DATABASE_URL="$PROD_OWNER" MIGRATION_DATABASE_URL="$PROD_OWNER" pnpm db:migrate
unset PROD_OWNER
```

`db:migrate` prints the target host, database, role and variable first and then pushes
immediately, without pausing. Watch that first line and press Ctrl+C at once if it isn't the
production host with `role: neondb_owner, via MIGRATION_DATABASE_URL`. If drizzle-kit asks to
delete, truncate or rename anything, answer no and investigate.

### Custom domain

`animosity.app` is registered at Porkbun (WHOIS privacy and auto-renew on) and uses Porkbun
nameservers.

- DNS: an `ALIAS` record with an empty host pointing to Railway's CNAME target (the root domain
  can't take a plain CNAME), plus a `TXT` record `_railway-verify` holding Railway's verification
  value. Porkbun's default parking records were deleted.
- TLS: Railway issues and renews a Let's Encrypt certificate automatically. Don't use Porkbun's SSL
  product.
- `.app` is on the HSTS preload list, so the site only loads over HTTPS. `http://` redirects (301)
  to `https://`.
- Uptime: an UptimeRobot free monitor checks every 5 minutes with email alerts. It currently checks
  the homepage; `https://animosity.app/api/health` is the recommended target.
- Verified at go-live: `/api/health` returns the deployed commit, refreshing a client route
  (`/how-it-works`) returns 200, the share pages' `og:url`, `canonical` and `og:image` use
  `https://animosity.app`, and a share link shows the preview card in iMessage.

### Verify the proxy setting on Railway

Per-IP rate limiting depends on `trust proxy` (default 1 hop; `TRUST_PROXY_HOPS` overrides;
Railway needs 2).
Railway's docs do not state the `X-Forwarded-For` hop count, so check once per environment. The
probe is free: `POST /api/fight` with `{}` returns 400 and makes no provider call, and the
limiter (10 requests per minute per IP) runs first.

```sh
H=https://<host>
# (i) 11 requests with varying spoofed X-Forwarded-For: the 11th must be 429.
for i in $(seq 1 11); do
  curl -s -o /dev/null -w "%{http_code} " -X POST "$H/api/fight" -H 'content-type: application/json' \
    -H "X-Forwarded-For: 203.0.113.$i" -d '{}'
done; echo
```

- Expected on Railway with `TRUST_PROXY_HOPS=2` (verified): ten `400`s, then `429`.
  Spoofed `X-Forwarded-For` (single or two entries) and `X-Real-IP` were still limited. Spoofing
  does not help an attacker.
- If all eleven are `400`, the limiter is not keying on the client. On Railway this happened at
  one hop, where the key was a changing internal proxy hop and the limiter never fired. Set
  `TRUST_PROXY_HOPS=2` (verified) and rerun. Don't share the staging URL publicly.

(ii) Wait a minute, then send 6 requests from a laptop and 6 from a phone on cellular (no Wi-Fi).
Neither device should get a `429`. If one does early, every client shares one key (the proxy's
address): raise `TRUST_PROXY_HOPS` by one (for example to 2) and rerun both checks.

## Jev shadow observations

After fresh narration passes every existing check, the backend sends one
`jev-latest` request to OpenRouter's TypeSafe System One API
(`https://openrouter.ai/api` by default; override with `OPENROUTER_BASE_URL`),
authenticated with `OPENROUTER_API_KEY`. Without it, Jev reports unavailable; narration is unaffected.
`OPENROUTER_BASE_URL` must be https, or http on a loopback host (`localhost`, `127.0.0.1`, `[::1]`), with no credentials, query or fragment; an invalid value makes Jev unavailable.
Server-only `jev_shadow` logs contain each beat's text and probabilities of an
unsupported causal claim or a contradictory overall winner. Only model-written
text is scored: the finish includes the climax, not the appended engine verdict.
A single dodge, evasion, or successful move is not winning overall. Jev never rejects, rewrites,
or approves narration. Invalid narration never reaches Jev; cache hits make no
provider calls. Jev failures/timeouts log `jev_shadow_unavailable` and leave the
validated narration unchanged. The one shadow call has a 10-second timeout and
no retries; it is separate from the unchanged narration retry and daily cap.
TypeSafe requests use `compression: false`: zstd-compressed
requests over 1 KB were rejected with HTTP 415.

## Fill in the science

The backend folder is **`artifacts/api-server/server/`**:

- `traits.json`: the approved animal profiles. The original twelve are
  Lion, Grizzly bear, Saltwater crocodile, Gorilla, Hippopotamus, Great white
  shark, Rhinoceros, Tiger, Polar bear, African bush elephant, Orca, and Komodo dragon;
  later roster batches are listed in the METHODOLOGY.md changelog (batch 1: Spotted
  hyena, Pantanal jaguar, Gray wolf, American plains bison).
  These are the values now sent to the animal selectors
  and API. Review the supplied numbers and URLs for accuracy before relying on
  them. `bite_force_n` accepts `null` for unknown or not applicable, and
  `field_sources` records `{ citation, tier, note }` per trait. `citation` holds
  public bibliographic attribution and a URL when supplied; unknown titles or
  years are not invented. `note` holds internal review instructions and caveats,
  and never reaches the API, Sources list, or narrator evidence. Restart
  the API after edits because JSON is bundled at startup.
- `profile` is `adult_male` or `adult_female`; the starter records use
  `adult_male`. `fighting_style` is one of `ambush`, `sustained`, `bluff`,
  `grapple`, or `charge`. The result card states “Assumes adult males.”
- `environments` assigns `full`, `hampered`, or `cannot` to `land`,
  `shallow_water`, and `deep_water` per [METHODOLOGY.md](METHODOLOGY.md).
  References distinguish reviewed habitat/locomotion evidence from model assumptions. See the
  functions_in review in [SOURCES.md](SOURCES.md); these are not established
  fighting capabilities. [METHODOLOGY.md](METHODOLOGY.md) defines the engine rules.
- `engine.ts`: `scoreMatchup(a, b, { environment, mode, encounter })` implements
  the exact v1 rules: validate inputs, check function, check realistic behavior,
  then score mass and comparable bites. Both masses must be finite and positive
  before any gate; comparable bites must also be finite and positive. Invalid
  inputs return a named field error, never a fallback result.
- `schemas.ts`: shared Zod-derived types used by the engine, narrator, and routes.
  Exact enums are defined by `lib/api-spec/openapi.yaml`; regenerate contract
  helpers after edits with `pnpm --filter @workspace/api-spec run codegen`.

Return the following structured result; the API validates it before use:

- `outcome`: `{ kind: "favored", animal: "<exact selected name>" }`,
  `{ kind: "even" }`, `{ kind: "indeterminate" }`, `{ kind: "no_contest" }`,
  or `{ kind: "no_engagement", animals: ["<animal that backs off>"] }`.
  Only `favored` includes `animal`; `no_engagement` lists one or both animals.
- `deciding_factor`: `fighting_ability`, `environmental_advantage`, `behavior`,
  or `null`.
- `evidence_quality`: `mostly_higher_tier`, `mixed`, or
  `mostly_lower_tier_or_unknown`. This describes source tiers, not measurement
  quality or method comparability.
- `encounter_label`: `hypothetical`, `ranges_overlap`, or `documented`.
- `advantage_score`: a finite number or `null`, with no predefined bounds.
- `factors`: an array of `{ name: string, value: number, reason: string }`,
  with finite numeric values.

The numerical score is
`0.8 * (log2(massA) - log2(massB))`, plus
`0.5 * (log2(biteA) - log2(biteB))` only when both bites, equal non-null
source tiers, and equal non-null `bite_point` values are present. The bite point
is `canine`, `molar`, `molariform`, `front_teeth`, or unknown (`null`). Otherwise the bite factor is zero. Cutoffs are
`>= 0.5` for A favored, `<= -0.5` for B favored, and even otherwise; with bite
excluded this requires roughly a 1.54x mass advantage. No other physical traits
contribute. Matching tiers do not establish that measurement methods match, and
bites are not compared against defenses.

Function gates run before realistic behavior gates, and gates have no numerical
score. Forced fight skips retreat behavior. Source quality counts only the fields
consulted at each stage: function always, behavior fields when checked, mass when
scored, and bites only when compared. Missing tiers count as lower-tier; a tier-1/2
share at least two-thirds is mostly higher-tier, at most one-third mostly lower-tier
or unknown, and otherwise mixed. Encounter labels are always hypothetical.

`server/engine.test.ts` enables all 15 route scenarios, including Lion vs Lion,
and adds a swap-order check for each. Only narration is mocked. Blue whale and
African elephant remain test-only fixtures, never selectable production animals.
Their masses are explicitly synthetic: 2 kg for Blue whale and 1 kg for African
elephant, not real measurements. The differing masses help catch accidental
numerical scoring at gates; every gated route case asserts a null score and no
factors in both orders. Other zero/null fixture values remain unknowns.
The scenario expectations are not established scientific findings. Additional
tests cover exact scoring rules, validation, routes and mocked provider responses.

## Configure narration

Narration calls the Anthropic API with your own key. Set these in `.env`
(local) or the host's secret settings (production); see `.env.example`.

- `ANTHROPIC_API_KEY`: required for narration. Never sent to the browser or logged.
- `ANTHROPIC_BASE_URL`: optional; defaults to `https://api.anthropic.com`.
  It must be an origin only (no path, query or fragment, no credentials): https, or http on a
  loopback host (`localhost`, `127.0.0.1`, `[::1]`). Anything else gives `LLM_CONFIGURATION`.
- `NARRATION_MODEL`: optional; defaults to **`claude-haiku-5-5`**. A blank value counts as unset.
- If the key is missing, narration returns `LLM_NOT_CONFIGURED`: the verdict is
  still returned with `narration_status: "unavailable"`, and the server logs a
  startup warning.
- Legacy `LLM_API_KEY`, `LLM_API_URL`, and `LLM_MODEL` are no longer read.

The backend assigns stable fight-local IDs (`E1`, `E2`, …) to the filtered
evidence and sends `{id,text,kind}` items. Anthropic must call exactly one forced
`submit_narration` tool whose schema limits `fact_ids` to those IDs. Free text
is not accepted as a fallback. Each beat cites **1–3 distinct IDs**. The server
resolves them in order to the public **`facts_used: string[]`** field, displayed
by the UI. This replaces the old singular `fact_used`; IDs never reach the UI.
Zod and the existing outcome checks remain the final authority.
SDK automatic retries are disabled so they cannot add hidden attempts.

The tool input is `{ "beats": [4–7 non-finish beats], "climax": "one sentence" }`.
Every wire beat has `text`, `action`, `animal`, and `fact_ids`. The tool schema
forbids null actors, any finish action, and a top-level finish field. Non-finish
beats may show the favored animal gaining ground, pushing, driving back, or
pressing its opponent, but must not show the other animal winning or gaining
the upper hand. In even outcomes, neither animal may decisively win. Geographic
phrases such as “the water's edge” are locations, not advantage claims.
The model also supplies one `climax` sentence. The server combines that climax
with its deterministic verdict into exactly one finish beat and maps this
to the existing 5–8 public beats array. Public actions remain `approach`, `charge`,
`bite`, `dodge`, `grapple`, `retreat`, and `finish`. Each `facts_used` entry must
exactly copy an evidence string: a readable scored comparison such as
`Size: Hippopotamus 1500 kg vs Lion 190 kg; Hippopotamus outweighs Lion about 7.9 to 1.`,
or a supplied,
sourced trait reference. Raw `environments` levels are excluded from narrator evidence
regardless of tier. Zero/null numeric traits, tier-null entries, empty
references and `TODO` references are excluded from trait evidence.
The prompt forbids invented facts and requires text to agree with that evidence.
Both supplied masses (or both comparable bite forces in N) are included in
each scored comparison. The engine output and numeric-citation check are
unchanged. Trait source URLs render as links; bibliographic references without
a URL remain text, never an invented link.
Evidence is tagged `scored` for engine comparisons that ran (including equal
comparisons), or `context` for sourced descriptive traits. Factors marked
"Not compared" and their excluded bite traits are removed from the model's
evidence entirely. Unverified raw animal records are not sent to the model.
Only scored evidence may explain ordinary outcomes; an ordinary favored finish
must cite scored evidence. An even finish may not credit any advantage.

The only exception is an environmental-favored engine outcome: a `gate` item
copies only its existing outcome and deciding-factor fields. Its finish must
cite that gate, not scored evidence, and use the selected environment rather
than imply physical superiority. No scores or engine factors
are invented for gates.
Zod validates structure and evidence references; it cannot prove natural-language
claims are scientifically true. Review sources and narration before relying on it.

Finish text is `{model climax} {server verdict}`. The climax is one sentence,
under 25 words, present tense, with no numbers, reasons or gore. In the wild,
the loser escapes hurt, with a concrete escape movement and no death.
In Arena, the favored animal performs a concrete finishing move fitting its
fighting style and the terrain; the loser may die, without blood, wound, or gore
detail. Never use “cannot continue.” These are prompt instructions, not new
validation checks. Even matchups break off
with neither giving ground; environmental finishes show inability to fight in
the setting. Style is choreography, not a new scoring factor.

Server verdict templates (only already-compared evidence is cited):
- Fighting ability, for example: `The Hippopotamus is favored: it outweighs the Lion about 7.9 to 1 (1500 kg vs 190 kg).`
  The phrase after `is` is graded from the size of the engine's unrounded `advantage_score`:
  `narrowly favored` (0.50 to under 1.20), `favored` (1.20 to under 2.40) or `clearly favored` (2.40 and up);
  see "Verdict grades" in METHODOLOGY.md. `verdictGrade` in `artifacts/api-server/server/verdict-grade.ts`
  is the one function the template, the frontend and the share build all use.
  Append the bite comparison only when bite was compared. Ratios are copied
  from the engine's size reason, not recalculated. If the favored animal is
  lighter, the sentence accurately names the other animal as heavier.
  When an Environment factor is present, append `and the {Other} is hampered in {environment}`
  if the other animal is hampered, or `despite being hampered in {environment}`
  if the favored animal is hampered.
- Environmental: `The {Winner} is favored: the {Other} can't function {environment phrase}.`
  Never graded: there is no numeric margin.
  Environment phrases are `on land`, `in shallow water`, and `in deep water`.
  Gate citations use readable text, e.g. `Environment: Great white shark can't function on land.`
- Even: `Too close to call. Scored factors (body mass, comparable bite force, environment) don't separate these two.`

The model receives the engine outcome, mode and fighting styles for the climax.
The public combined finish retains Zod and outcome validation. Hard climax
checks are limited to no numbers, no percentages, no causal phrases (`because`,
`thanks to`, `due to`), no whole-word `hypothetical`, no other animal winning
when favored, and no named winner when even. Length, sentence count, tense,
gore/death, naming both animals, style moves, retreat, decisive endings and
environmental inability are prompt guidance only, not acceptance gates.
All existing wording, citation and grounding checks remain unchanged for the
non-finish beats and server verdict; they do not add extra climax restrictions.
Invalid climaxes use the same single corrective retry.
The verdict is never returned as a finish-only fallback if narration fails.

Only `favored` and `even` outcomes call the narrator. `no_engagement` never does.
The final beat must have
`action: "finish"` and identify the favored animal, or no animal (`null`) for
an even matchup. Any validation failure (JSON, schema, unknown evidence ID, or
outcome mismatch, wording or grounding) receives **one** corrective retry
identifying the failed check and offending text.
A second validation failure raises `INVALID_NARRATION` internally. Provider HTTP/network
failures remain `LLM_PROVIDER_FAILURE` without retries. The route preserves the
validated engine verdict with HTTP 200, `beats: []`,
`narration_status: "unavailable"` and `narration_reason` containing the reason
code. This also covers configuration errors and daily-cap exhaustion; unexpected
narrator exceptions use the sanitized `NARRATION_FAILED` code.
The per-request timeout
is 30 seconds. Raw failed model output is logged only on the server, never in
client error responses; no fallback narration is fabricated.

After Zod validation, deterministic text checks reject unsupported numbers,
percent signs/percentage words, claims that the other animal wins a favored
matchup, and positive winner claims in an even matchup. Numbers are compared
as whole digit-number values, against any of that beat's 1–3 resolved citations,
never uncited evidence. Written cardinal numbers other than "one" and "two" are
forbidden; the latter are allowed as ordinary wording such as "one another".
Beat text cannot mention sources, tiers, missing data or excluded comparisons.
Winner and causal-grounding checks use
explicit English claim patterns and negation, not a semantic language model.
These failures use the same single retry and then `INVALID_NARRATION`.
These deterministic English checks are conservative, not semantic fact proof.

## Page and API
- `POST /api/fight` allows **10 requests per minute per IP**, including invalid
  requests and explanation-only outcomes. Further requests return HTTP 429 with
  `FIGHT_RATE_LIMITED` and a `Retry-After` header. Other endpoints are unaffected.
- `NARRATION_DAILY_CAP` is a backend environment variable (default **200**).
  It limits **provider calls**, not fights: corrective retries, failed provider
  requests, and timeouts each consume a call. All narrated outcomes count,
  including environmental-favored outcomes. No-contest, no-engagement, and
  indeterminate outcomes never consume or check this budget. A blocked first
   attempt or retry preserves the verdict with HTTP 200 and narration reason
   `NARRATION_DAILY_CAP_REACHED`, without a provider call or fallback narration.
   Zero disables provider calls; invalid values give narration reason
   `NARRATION_CAP_CONFIGURATION`, also with the verdict intact.
- `NARRATION_PER_CLIENT_DAILY_CAP` (default **20**) limits fresh model narrations
  (cache misses that reach the narrator) per client per UTC day, counted once per
  narration, not per retry. A client key is the IPv4 address, or the /64 prefix for
  IPv6 (IPv4-mapped IPv6 maps to its IPv4). Cache hits are never blocked. Over the
  limit, the verdict returns with HTTP 200, `narration_status: "unavailable"` and
  `NARRATION_CLIENT_CAP_REACHED`, with no provider call. `0` means no fresh
  narrations for anyone; invalid values give `NARRATION_CAP_CONFIGURATION`. Requests
  with a valid eval token are exempt (but still use the global cap). At most 50,000
  client keys are tracked per day; when full, new clients get
  `NARRATION_CLIENT_CAP_REACHED` until midnight UTC rather than evicting existing
  counters. Each successful Anthropic call logs one `narration_provider_usage` line
  (model, token counts, stop reason; no prompt or output text).
  Grouping by /64 stops address-hopping within one IPv6 network, but a client with a
  larger allocation (/56, /48) or many IPv4 addresses still gets several budgets, so
  the global daily cap remains the real spend ceiling. A reservation refused by the
  global cap before any provider call is refunded to the client.
- The per-minute and daily limits remain **in memory, per server process**, separate from the persistent narration cache. The daily
  budget resets at midnight **UTC**; restarting the server resets both limits.
  Multiple server replicas have separate budgets, so this is not a persistent
  account-wide billing limit. IP resolution trusts `TRUST_PROXY_HOPS` reverse-proxy
  hops (default 1; Railway needs 2, verified on staging), not arbitrary forwarded-header chains;
  review that setting if changing the deployment topology. Expired IP windows are pruned without background timers.

- `GET /api/animals` returns the animal records for the selectors.
- `GET /api/health` returns `{ status: "ok", build_id }` with caching disabled.
  The build timestamp is embedded by esbuild and written to
  `artifacts/api-server/dist/build-id.json`. **Before each live narration test**,
  compare this file's `build_id` to `/api/health`; stop on any mismatch.
  Restart the managed API workflow to build and run current code.
  The existing `/api/healthz` endpoint is unchanged.
- `POST /api/fight` accepts `{ animalA, animalB, environment, mode, encounter }`.
  Animal names are required; identical selections are allowed and passed
  unchanged to the engine, with no special result substituted by the route.
  Environment is `land`, `shallow_water`, or `deep_water` (default `land`).
  Mode is `realistic` or `forced_fight` (default `realistic`); encounter is
  `face_off` only (default `face_off`). Missing/unknown names, invalid enums,
  null context fields and unexpected fields are rejected.
- Success returns `{ result, beats, explanation, narration_status, narration_reason, narration_source }`.
  Status is `available` (5–8 beats, null reason), `unavailable` (no beats, reason
  code), or `not_required` (gated outcome, no beats, null reason).
  The UI shows the verdict immediately with “Narration unavailable.” when needed,
  without fabricating narration. Indeterminate/no-contest results have an
  empty beats array and a one-line explanation of the applicable gate,
  without contacting an LLM. This also applies to no-engagement outcomes.
  Environmental favored results retain narration and include an explanation
  on the result card instead of the numerical scoring-scope note.

## Persistent narration cache

PostgreSQL stores one validated narration per **ordered**
animal A, animal B, environment, mode, build ID, and finish-format revision
(`FINISH_FORMAT_REVISION` in `narration-cache.ts`; bump it whenever the server's verdict
sentence changes, so a reused build ID never serves an older suffix; old rows are left in place). A cache hit returns the
same beats without calling the provider or reserving daily-cap budget. Failed
or unavailable narrations are never cached. Non-narrated outcomes bypass the
cache entirely. Request rate limits still apply to cache hits.

`narration_source` is `cache` for a hit and `model` for the normal non-cache
path; it is not displayed in the UI. Check `narration_status` to determine
whether narration exists: `model` does not mean a provider call necessarily
occurred (for example, a gate or exhausted daily cap).

The cache survives process restarts of the same built artifact. A new build
has a new build ID and automatically misses; restarting the development
workflow rebuilds the API. Cache failures log a server-side warning and use
the normal narration path; a failed cache write never hides a valid verdict.

The database schema is in `lib/db/src/schema/narration-cache.ts`. Apply it to
the target database with `pnpm db:migrate` (drizzle-kit push; it prints the target
host first). Production gets the schema the same way, run against the production
`DATABASE_URL`; no startup-time DDL or custom migration is used. Local development also needs a
PostgreSQL `DATABASE_URL`.
- The page is in `artifacts/fight-club/src/pages/home.tsx`. A successful response
  reveals the first narrated beat immediately, then one every 1.5 seconds. Both SVG
  figures have explicit poses for the seven actions. The end card follows the
  last beat; explanation-only outcomes show their card immediately without a
  playback timer. Even finishes do not show either figure defeated. The mode
  UI defaults to **Arena** (`forced_fight`) with “No retreat. Environmental
  disadvantages still count.” **In the wild** (`realistic`) shows “Animals may
  back off, the way most real encounters end.” API defaults remain unchanged.
  There is no encounter picker yet. Playback timers are cleared on restart and unmount, and late responses
  are ignored. Numerical results show the v1 scoring-scope note; gate results
  show explanations. Narrated playback requires a configured provider; verdicts do not.
  API outcome `even` is displayed as **Too close to call**, with
  “Scored factors (body mass, comparable bite force, environment) don't separate these two.”
  The deterministic finish preserves this distinction; the prompt also forbids
  claims of a stalemate or equally matched animals.

## Live narration evaluation

With the managed API workflow running, use the Shell from the project root:

```sh
pnpm eval                            # 20 baseline + 5 added scenarios × 3 runs
pnpm eval --scenarios 2,10 --runs 1   # just two scenarios once
pnpm eval --help
```

This makes real `POST /api/fight` calls through the running server, using its
normal rate limit and daily provider-call cap. It never reads LLM credentials or
resets/bypasses limits. It sends `X-Animosity-Eval-Bypass-Cache` with `EVAL_TOKEN`
(or `1` when `EVAL_TOKEN` is unset, which only a development server honors); the cache is
bypassed for reads and writes only when the server accepts it. A remote target requires
`EVAL_TOKEN` to match the server's.
Requests start at least 6.5 seconds apart; expect the full
batch to take several minutes and use up to 150 narration-provider calls,
plus one Jev shadow call per accepted narration.

For localhost targets, before every fight it compares `/api/health` against the current
local build manifest and stops on a mismatch. For remote targets it takes the build ID
from `/api/health` at the start and stops if it changes. Failed-check diagnostics come
from the local journal (localhost) or the token-gated `eval_diagnostics` response field (remote). The host is chosen in this order: `--base-url`, `EVAL_BASE_URL`,
then `http://localhost:$PORT` (default 8080). Whatever
origin is selected must serve that same build.
`X-Narration-Attempts` is a server-owned response header counting actual provider
attempts (0–2, including retries). The evaluator uses it rather than guessing
first-attempt results from buffered logs. The public JSON response is unchanged.

The summary prints first-attempt pass rate, final unavailable rate, every
`narration_reason` count, and a per-scenario table. A successful retry is not a
first-attempt pass. Gated/non-narrated scenarios stop the evaluation rather than
inflate pass rates. Validated public responses and summary JSON are saved under
`generated-artifacts/narration-eval/`, excluded from Git and deployment.

It also prints failed-check counts **across all provider attempts**, including
failed first attempts recovered by retry, plus up to three distinct example
sentences per check name. Each check counts once per failed attempt, even if it
affects multiple beats; totals across different checks can overlap.
Structural/JSON failures may have no sentence to display.

These details come from the server-only, synchronous journal at
`generated-artifacts/narration-diagnostics/attempts.jsonl`, not HTTP responses
or buffered console output. Evaluation reads only new records and correlates
server timestamps, animal selections and server-generated narration IDs.
The running API and Shell must share this workspace; `--base-url` does not
retrieve remote logs. Missing, truncated or ambiguous diagnostics stop the run
with an explicit incomplete-summary error instead of reporting invented zeroes.
The saved evaluation JSON includes the matched diagnostics and check summary.
Raw model output remains in server logs and is never sent through the API.

The **Jev shadow** section reports narrations scored, calls failed or timed out,
and narrations not scored (for example, rejected before Jev). For each question,
it counts beats strictly above 0.5, 0.7, and 0.9, and shows up to ten examples
per disjoint band: `0.5 < p <= 0.7`, `0.7 < p <= 0.9`, and `p > 0.9`,
with their probabilities. These counts are
observations, not acceptance thresholds. The saved JSON includes per-run scores
and the Jev summary.

Jev telemetry comes from the `jev_shadow` response extension, returned only when
`X-Animosity-Eval-Bypass-Cache: 1` is sent to a **development** API. Normal
responses (and production responses even with that header) are unchanged. Eval
stops on missing/invalid Jev telemetry instead of assuming zero scores.
Each Jev call now records `elapsed_ms` and `http_status` (null if no HTTP response
was received). Failures include a sanitized `failure_category`: `timeout`,
`http_error`, `parse_error`, or the separate `transport_error`,
`configuration_error`, and `internal_error` categories. Eval prints category
counts, HTTP-error counts by status, and a per-call latency table; the saved JSON
includes these fields too. SDK error messages, headers, and raw error bodies are
never included in this telemetry.
