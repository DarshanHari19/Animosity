# Database roles

The app connects to Neon as `animosity_app`, a role that can only read and add rows in
`public.narration_cache` (the app's only table). The owner role `neondb_owner` owns every
object and is used only for schema pushes (`pnpm db:migrate` / `pnpm db:push`).

| Role | Used by | Where its URL lives |
|---|---|---|
| `animosity_app` | the server (`DATABASE_URL`, pooled) | Railway (each environment its own password); local `.env` for staging |
| `neondb_owner` | `pnpm db:migrate` only (`MIGRATION_DATABASE_URL`, direct) | local `.env` for **staging** only; production typed into the shell for one command. Never in Railway |

Why: the server is the internet-facing part. If it is ever tricked into running other SQL, or
its `DATABASE_URL` leaks, the damage is limited to reading the narration cache and adding rows to
it. It cannot drop, alter, delete, update or create anything, or manage roles. The cache holds
nothing private.

The server logs a one-line startup warning when `DATABASE_URL` uses an owner role (a username
ending in `_owner`, such as `neondb_owner`).

## How `pnpm db:migrate` picks its connection

1. `MIGRATION_DATABASE_URL`, when set (blank counts as unset). It must reach the same database as
   `DATABASE_URL`: same host once `-pooler` is removed from the first host label (either may be
   pooled or direct; use direct), same database name, same port (none means 5432). The user
   normally differs. If it doesn't match, if `DATABASE_URL` is unset, or if either URL sets `host`
   or `port` as a query parameter, the push stops with an error that names only hosts, database
   names and ports. It is never silently swapped for another URL. It wins over
   `DATABASE_URL_UNPOOLED`.
2. Otherwise the old rule: `DATABASE_URL_UNPOOLED` when it is the `-pooler`-less twin of
   `DATABASE_URL` (same database, port **and user**), else `DATABASE_URL`. CI and Docker set
   only `DATABASE_URL` and are unaffected.

The first line printed names the host, database, role and variable, for example
`[db] schema push target host: ep-....us-east-2.aws.neon.tech, database: neondb, role: neondb_owner, via MIGRATION_DATABASE_URL`.
It never prints a password or a full URL. The push starts right after it: press Ctrl+C at once if
the host or role is wrong.

Once `DATABASE_URL` uses `animosity_app`, an owner `DATABASE_URL_UNPOOLED` is no longer its twin
(different user), so without `MIGRATION_DATABASE_URL` the push would run as `animosity_app` and fail
with permission errors. Set `MIGRATION_DATABASE_URL`.

## Create the role (once per Neon branch)

Production and staging are separate branches; run this on **each**, staging first. Use SQL, not
the Neon console, API or `neon roles create`: roles made there join `neon_superuser`.

Neon copies a parent's roles, with their passwords, into a child branch when the branch is
created (and likely when it is reset from its parent), so `animosity_app` may already exist on a
branch with the parent's password. Check first, in the Neon SQL editor with the right branch
selected:

```sql
SELECT current_user;                                          -- must be neondb_owner
SELECT current_database();                                    -- the database name (normally neondb)
SELECT rolname FROM pg_roles WHERE rolname = 'animosity_app'; -- a row means it already exists
SHOW server_version;
```

If the role already exists, skip the `CREATE ROLE` line, run the rest (every statement is safe to
repeat), and set a new password as below so branches never share one.

The SQL editor keeps a query history, so the password is not set here. Replace `neondb` if
`current_database()` showed another name.

```sql
CREATE ROLE animosity_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT CONNECT ON DATABASE neondb TO animosity_app;
GRANT USAGE ON SCHEMA public TO animosity_app;
GRANT SELECT, INSERT ON public.narration_cache TO animosity_app;

-- Tables neondb_owner creates later in public (including narration_cache if a schema push ever
-- drops and recreates it) get the same two privileges, so a push never leaves the app locked out.
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT, INSERT ON TABLES TO animosity_app;

-- Matches the app's 5 s client-side query timeout; caps runaway queries server-side too.
ALTER ROLE animosity_app SET statement_timeout = '5s';
-- The app pool holds at most 10; staging also serves local dev and tests.
ALTER ROLE animosity_app CONNECTION LIMIT 20;
```

Then set the password from your own machine with `psql`, which hashes it locally so the plain
password never reaches the server, the SQL editor history or `~/.psql_history`:

```sh
openssl rand -hex 32     # the new password; save it in your password manager
read -rs "OWNER_DIRECT?Owner direct URL for this branch: "; echo
psql "$OWNER_DIRECT"     # then: \password animosity_app   (paste the password twice), \q
unset OWNER_DIRECT
```

Hex avoids characters that would need percent-encoding in a connection URL. If Neon rejects the
hashed form, run `\set HISTCONTROL ignorespace` in the same `psql` session and then
` ALTER ROLE animosity_app PASSWORD '<password>';` with a leading space, which keeps the line out of
`~/.psql_history`.

Notes on the grants:

- `INSERT ... ON CONFLICT DO NOTHING` (the cache's `put`) needs only `INSERT`; `DO UPDATE` would
  need `UPDATE`. There is no `RETURNING`.
- No sequence grants: the key is text and `created_at` defaults to `now()`. A future `serial`
  column would also need `GRANT USAGE ON SEQUENCE`.
- The default privileges give every future owner-created table in `public` `SELECT, INSERT` for
  the app. Review the grants whenever a table is added.
- `CONNECT` is also granted to `PUBLIC` by default; the explicit grant keeps the role working if
  that is ever revoked.

## Verify (run as the owner in the SQL editor)

```sql
-- Only rolcanlogin is true; rolconnlimit 20; rolconfig shows statement_timeout=5s.
SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolcreatedb, rolreplication,
       rolbypassrls, rolconnlimit, rolconfig
FROM pg_roles WHERE rolname = 'animosity_app';

-- Member of no role, in particular not neon_superuser: expect zero rows.
SELECT r.rolname FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
WHERE m.member = 'animosity_app'::regrole;

-- Expect SELECT and INSERT true, the rest false.
SELECT p AS privilege, has_table_privilege('animosity_app', 'public.narration_cache', p) AS granted
FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS p;

-- Expect both false. create_in_public is true only on Postgres 14 or older, where PUBLIC may
-- create in public: stop and ask before revoking it, since the owner may rely on that grant.
SELECT has_schema_privilege('animosity_app', 'public', 'CREATE') AS create_in_public,
       has_database_privilege('animosity_app', current_database(), 'CREATE') AS create_schema;

-- Expect neondb_owner (the app must not own the table).
SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'narration_cache';

-- Expect a row for neondb_owner / public / r with animosity_app=ar/neondb_owner.
SELECT defaclrole::regrole, defaclnamespace::regnamespace, defaclobjtype, defaclacl FROM pg_default_acl;
```

Optional live check as the app role (every change is inside a rolled-back transaction):

```sh
read -rs "APP_URL?App pooled URL for this branch: "; echo
psql "$APP_URL"
```

```sql
SELECT count(*) FROM narration_cache;                     -- works
SHOW statement_timeout;                                   -- 5s
BEGIN; CREATE TABLE public.role_check (x int); ROLLBACK;  -- ERROR: permission denied for schema public
BEGIN; DELETE FROM narration_cache WHERE false; ROLLBACK; -- ERROR: permission denied for table narration_cache
BEGIN; DROP TABLE narration_cache; ROLLBACK;              -- ERROR: must be owner of table narration_cache
```

Then `\q` and `unset APP_URL`.

## Switch over: staging first, then production

Build each URL yourself from the branch's owner strings in the Neon console (swap the user and
password, keep host, database and query). Keep them in your password manager. Never paste a
connection string into chat or an agent.

### Staging

1. Create and verify the role on the `staging` branch (above).
2. Railway `staging` environment: set `DATABASE_URL` to the pooled `animosity_app` URL for the
   staging branch, then deploy.
3. Check `https://animosity-staging.up.railway.app/api/health`, and that the deploy logs no longer
   show `DATABASE_URL connects as the database owner role`.
4. Play a matchup twice in the browser. The first time is a model call (paid) if it isn't cached;
   the second must come from the cache (`narration_source: "cache"` in the `/api/fight` response,
   `X-Narration-Attempts: 0`). The logs must show no `Narration cache read failed` or
   `Narration cache write failed`: the site keeps working without the cache, so a missing grant
   only shows up there (and as extra model spend).
5. Local `.env`: `DATABASE_URL` = staging `animosity_app` pooled URL; `MIGRATION_DATABASE_URL` =
   staging `neondb_owner` direct URL; remove `DATABASE_URL_UNPOOLED` (ignored once
   `MIGRATION_DATABASE_URL` is set). Run `pnpm db:migrate` and check the first line says
   `role: neondb_owner, via MIGRATION_DATABASE_URL` and that drizzle-kit reports no changes.

Tests: `pnpm test` strips `MIGRATION_DATABASE_URL`. The Postgres persistence test deletes its own
row afterwards, which `animosity_app` cannot do, so with the app role in `DATABASE_URL` that test
fails at cleanup (`permission denied for table narration_cache`) and leaves one test row. Until that
is resolved, run `pnpm test` with the staging owner URL in `DATABASE_URL` for that command only.

### Production

1. Create and verify the role on the `production` branch, with its own password.
2. Railway `production` environment: set `DATABASE_URL` to the pooled `animosity_app` URL for the
   production branch, then deploy.
3. Check `https://animosity.app/api/health`, the startup warning, and the repeated-fight cache
   check, as for staging.

### Schema pushes to production

Type the owner URL into the shell for this one command; it never goes in `.env` or Railway. Set
both variables so nothing is taken from `.env` (staging). Setting only `DATABASE_URL` stops with a
mismatch error against the staging `MIGRATION_DATABASE_URL` in `.env`, which is safe but not useful.

```sh
read -rs "PROD_OWNER?Production owner direct URL: "; echo
DATABASE_URL="$PROD_OWNER" MIGRATION_DATABASE_URL="$PROD_OWNER" pnpm db:migrate
unset PROD_OWNER
```

The first line must show the production host, `role: neondb_owner, via MIGRATION_DATABASE_URL`.
If drizzle-kit asks to delete, truncate or rename anything, answer no and investigate.

### Rollback

Set `DATABASE_URL` in that Railway environment back to the branch's pooled `neondb_owner` URL and
deploy. The role can stay. To remove it later (as the owner, on that branch):

```sql
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  REVOKE SELECT, INSERT ON TABLES FROM animosity_app;
REVOKE ALL ON public.narration_cache FROM animosity_app;
REVOKE USAGE ON SCHEMA public FROM animosity_app;
REVOKE CONNECT ON DATABASE neondb FROM animosity_app;
DROP ROLE animosity_app;
```

## Rotating the app password

With one role there is a short gap: Postgres checks the password only when a connection opens, so
connections already open keep working, but new ones fail until the server has the new URL. During
the gap fights still work, without the cache (reads and writes log warnings, and every fight is a
model call).

1. Generate a new password (`openssl rand -hex 32`) and build the new pooled URL.
2. In Railway, change `DATABASE_URL` but don't deploy yet.
3. Set the password (`\password animosity_app` in `psql` as the owner, as above).
4. Deploy right away, then run the staging checks above.

A gap-free rotation needs two login roles (for example `animosity_app_a` and `animosity_app_b`,
both with these grants) and alternating between them. Not worth it for a cache today.

The owner password is rotated in the Neon console (Roles, Reset password); then update your local
`.env` `MIGRATION_DATABASE_URL` for staging. Railway does not hold it.
