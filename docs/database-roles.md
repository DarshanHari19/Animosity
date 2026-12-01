# Database roles

Target state, after the switch below: the deployed server connects to Neon as `animosity_app`, a
role that can only read and add rows in `public.narration_cache` (the app's only table). The owner
role `neondb_owner` owns every object and is used for schema pushes (`pnpm db:migrate` /
`pnpm db:push`) and, for now, local development. Until the switch, Railway still uses
`neondb_owner`.

| Role | Used by | Where its URL lives |
|---|---|---|
| `animosity_app` | the deployed server (`DATABASE_URL`, pooled) | Railway only, each environment with its own password |
| `neondb_owner` | `pnpm db:migrate`, local dev and tests on staging | local `.env` for **staging** only; production typed into the shell for one command. Never in Railway after the switch |

Why: the server is the internet-facing part. If it is ever tricked into running other SQL, or its
`DATABASE_URL` leaks, the damage is limited to reading the narration cache and adding rows to it.
It cannot drop, alter, delete, update or create tables, or manage roles. The cache holds nothing
private.

The server logs a one-line startup warning when `DATABASE_URL` uses an owner role (a username
ending in `_owner`, such as `neondb_owner`). Locally that warning is expected for now (see
"Local development" below).

## How `pnpm db:migrate` picks its connection

1. `MIGRATION_DATABASE_URL`, when set (blank counts as unset). Both it and `DATABASE_URL` must be
   `postgres://` or `postgresql://` URLs with a host and a database name, and must reach the same
   database: same host once `-pooler` is removed from the first host label (either may be pooled or
   direct; use direct), same database name (exact, as pg decodes it), same port (none means 5432).
   The user normally differs. Otherwise, or if `DATABASE_URL` is unset, or either URL sets `host`
   or `port` as a query parameter, or looks malformed (more than one `@`, or an `@` but no parsed
   user or password: usually an unencoded `@`, `/`, `?` or `#` in the password; percent-encode
   it), the push stops with an error. It is
   never silently swapped for another URL. It wins over `DATABASE_URL_UNPOOLED`.
2. Otherwise the old rule: `DATABASE_URL_UNPOOLED` when it is the `-pooler`-less twin of
   `DATABASE_URL` (same database, port **and user**), else `DATABASE_URL`. CI and Docker set only
   `DATABASE_URL` and are unaffected. If `DATABASE_URL_UNPOOLED` is skipped only because its user
   differs, an extra line says so and suggests `MIGRATION_DATABASE_URL`.

The first line printed names the host, database, role and variable, for example
`[db] schema push target host: ep-....us-east-2.aws.neon.tech, database: neondb, role: neondb_owner, via MIGRATION_DATABASE_URL`.
Names are printed only if they look like plain names (letters, digits, `_`, `.`, `-`); anything
else prints as `(hidden)`, so a mistyped password can't end up in the output. The push starts
right after this line: press Ctrl+C at once if the host or role is wrong.

## Shell notes

Commands below use zsh, the macOS default. `read -rs "VAR?Prompt: "` is zsh syntax; in bash use
`read -rsp "Prompt: " VAR`. `-s` keeps the value off the screen and out of shell history.

The SQL and checks need `psql` 16 or later (for `\getenv` and `PGSSLROOTCERT=system`); check with
`psql --version`. It isn't on stock macOS; installing it (for example Homebrew `libpq`) is the
owner's call. Connect with `PG*` environment variables, never a URL on the command line, which
other processes can read from `ps`. Run the `psql` steps in a separate terminal and close it
afterwards: exported `PG*` variables (for example `PGSSLMODE` or `PGPASSWORD`) also affect node
`pg`, `pnpm` scripts and other tools started from that shell.

```sh
# Owner connection to one branch. The host is the DIRECT host (no -pooler) from the Neon console.
read -r  "PGHOST?Direct host for this branch: "
read -rs "PGPASSWORD?neondb_owner password for this branch: "; echo
export PGHOST PGPASSWORD PGUSER=neondb_owner PGDATABASE=neondb PGSSLMODE=verify-full PGSSLROOTCERT=system
psql
# afterwards:
unset PGHOST PGPASSWORD PGUSER PGDATABASE PGSSLMODE PGSSLROOTCERT
```

## Create the role (once per Neon branch)

Production and staging are separate branches; run this on **each**, staging first. Use SQL, not
the Neon console, API or `neon roles create`: roles made there join `neon_superuser`.

Neon copies a parent's roles, with their passwords, into a child branch when the branch is
created, so `animosity_app` may already exist on a branch with the parent's password. A reset of
a child branch from its parent replaces it with the parent's state: treat its roles and passwords
as reverted, and run this section again (including a new password) after any reset.

Check first, in `psql` as the owner (above) or the Neon SQL editor with the right branch selected:

```sql
SELECT current_user;                                          -- must be neondb_owner
SELECT current_database();                                    -- the database name (normally neondb)
SELECT rolname FROM pg_roles WHERE rolname = 'animosity_app'; -- a row means it already exists
SHOW server_version;
```

If the role already exists, skip the `CREATE ROLE` line and run the rest (every statement is safe
to repeat), then set a new password so branches never share one. Replace `neondb` if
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
-- See "Connection limit" below.
ALTER ROLE animosity_app CONNECTION LIMIT 30;
```

### Set the password

Neon accepts only plain-text passwords ("Hashed passwords are not supported"), so `\password`
(which sends a hash) does not work. Pass the password to `psql` through an environment variable so
it stays out of shell and `psql` history:

```sh
openssl rand -hex 32     # the new password; save it in your password manager first
read -rs "APP_PW?New animosity_app password: "; echo
export APP_PW
psql                     # owner connection, PG* variables as above
```

```sql
\getenv pw APP_PW
ALTER ROLE animosity_app PASSWORD :'pw';
\unset pw
\q
```

```sh
unset APP_PW
```

Hex avoids characters that would need percent-encoding in a connection URL.

Be aware: the server receives the statement with the password in it. It can show up in Neon's
query monitoring and `pg_stat_statements`, in `pg_stat_activity` while it runs, and in any
statement logs. If you can, reset the query statistics afterwards (`SELECT
pg_stat_statements_reset();` if the owner is allowed to); if you think the statement text was
exposed, rotate the password. Do
not type the password into the Neon SQL editor: it also keeps a query history.

### Notes on the grants

- `INSERT ... ON CONFLICT DO NOTHING` (the cache's `put`) needs only `INSERT`; `DO UPDATE` would
  need `UPDATE`. There is no `RETURNING`.
- No sequence grants: the key is text and `created_at` defaults to `now()`. A future `serial`
  column would also need `GRANT USAGE ON SEQUENCE`.
- Trade-off of the default privileges: every future table `neondb_owner` creates in `public` gets
  `SELECT, INSERT` for the app automatically. Review the grants whenever a table is added.
- `CONNECT` is also granted to `PUBLIC` by default; the explicit grant keeps the role working if
  that is ever revoked.
- `TEMPORARY` is granted to `PUBLIC` by default, so `animosity_app` can create temporary tables
  (private to its session, dropped at disconnect). This is left as is; revoking it from `PUBLIC`
  could affect other roles, so it needs a separate decision.

### Connection limit

Neon's pooler keeps a separate pool of server connections per user and database, and opens them as
`animosity_app`, so they count against the role's limit. One app process holds at most 10 client
connections (`max: 10` in `lib/db/src/index.ts`), and during a Railway deploy the old and new
process overlap, so up to 20. 30 leaves room for a manual `psql` check and for idle server
connections the pooler hasn't closed yet, while still capping a runaway well below the compute's
own limit. Each branch has its own compute, so production and staging don't share it. Raise it if
replicas are ever added.

## Verify (as the owner)

```sql
-- Only rolcanlogin is true; rolconnlimit 30; rolconfig shows statement_timeout=5s.
SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolcreatedb, rolreplication,
       rolbypassrls, rolconnlimit, rolconfig
FROM pg_roles WHERE rolname = 'animosity_app';

-- Member of no role, in particular not neon_superuser: expect zero rows.
SELECT r.rolname FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
WHERE m.member = 'animosity_app'::regrole;

-- Expect SELECT and INSERT true, the rest false. Drop 'MAINTAIN' from the list before
-- Postgres 17, where it doesn't exist and the query errors.
SELECT p AS privilege, has_table_privilege('animosity_app', 'public.narration_cache', p) AS granted
FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) AS p;

-- Expect both false. create_in_public is true only on Postgres 14 or older, where PUBLIC may
-- create in public: stop and ask before revoking it, since the owner may rely on that grant.
SELECT has_schema_privilege('animosity_app', 'public', 'CREATE') AS create_in_public,
       has_database_privilege('animosity_app', current_database(), 'CREATE') AS create_schema;

-- Expect neondb_owner (the app must not own the table).
SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'narration_cache';

-- Expect a row for neondb_owner / public / r with animosity_app=ar/neondb_owner.
SELECT defaclrole::regrole, defaclnamespace::regnamespace, defaclobjtype, defaclacl FROM pg_default_acl;
```

Optional live check as the app role, through the pooled host (every change is inside a
rolled-back transaction):

```sh
read -r  "PGHOST?Pooled host for this branch: "
read -rs "PGPASSWORD?animosity_app password: "; echo
export PGHOST PGPASSWORD PGUSER=animosity_app PGDATABASE=neondb PGSSLMODE=verify-full PGSSLROOTCERT=system
psql
```

```sql
SELECT count(*) FROM narration_cache;                     -- works
SHOW statement_timeout;                                   -- 5s
BEGIN; CREATE TABLE public.role_check (x int); ROLLBACK;  -- ERROR: permission denied for schema public
BEGIN; DELETE FROM narration_cache WHERE false; ROLLBACK; -- ERROR: permission denied for table narration_cache
BEGIN; DROP TABLE narration_cache; ROLLBACK;              -- ERROR: must be owner of table narration_cache
```

Then `\q` and unset the `PG*` variables.

## Switch over: staging first, then production

Build each app URL yourself: take the branch's pooled owner string from the Neon console and swap
the user for `animosity_app` and the password for the new one, keeping host, database and query.
Keep it in your password manager. Never paste a connection string into chat or an agent.

### Staging

1. Create, set the password for, and verify the role on the `staging` branch (above).
2. Railway `staging` environment: set `DATABASE_URL` to the pooled `animosity_app` URL for the
   staging branch, then deploy.
3. Check `https://animosity-staging.up.railway.app/api/health`, and that the deploy logs no longer
   show `DATABASE_URL connects as the database owner role`.
4. Play a matchup twice in the browser. The first time is a model call (paid) if it isn't cached;
   the second must come from the cache (`narration_source: "cache"` in the `/api/fight` response,
   `X-Narration-Attempts: 0`). The logs must show no `Narration cache read failed` or
   `Narration cache write failed`: the site keeps working without the cache, so a missing grant
   only shows up there (and as extra model spend).
5. Reset the `neondb_owner` password on the `staging` branch in the Neon console (Roles), because
   the old owner URL lived in Railway variables and their history, local `.env`, and maybe the old
   Replit deploy. Then update the local `.env` owner strings for staging (`DATABASE_URL`, and
   `DATABASE_URL_UNPOOLED` or `MIGRATION_DATABASE_URL`) and confirm `pnpm db:migrate` prints the
   staging host and `role: neondb_owner` and drizzle-kit reports no changes.

### Production

1. Create, set the password for, and verify the role on the `production` branch, with its own
   password.
2. Railway `production` environment: set `DATABASE_URL` to the pooled `animosity_app` URL for the
   production branch, then deploy.
3. Check `https://animosity.app/api/health`, the startup warning, and the repeated-fight cache
   check, as for staging.
4. Confirm no Replit deployment still uses this URL first (Replit changes need the owner's
   sign-off). Then reset the `neondb_owner` password on the `production` branch in the Neon console
   (same reason). Nothing local holds the production owner URL.

### Local development

For now local `.env` keeps `DATABASE_URL` on the **staging owner** role (pooled), with
`DATABASE_URL_UNPOOLED` (or `MIGRATION_DATABASE_URL`) on the staging owner direct string, so local
dev and `pnpm test` behave as before and the startup warning appears locally. The reason: the
Postgres persistence test deletes its own row afterwards, and `animosity_app` has no `DELETE`, so
`pnpm test` would fail with the app role. Moving local dev to `animosity_app` is pending an owner
decision between granting `DELETE` on the staging branch only, or an approved change to that
test's cleanup.

### Schema pushes to production

Type the owner URL into the shell for this one command; it never goes in `.env` or Railway. Set
both variables so nothing is taken from `.env` (staging). If `.env` has a staging
`MIGRATION_DATABASE_URL`, setting only `DATABASE_URL` stops with a mismatch error, which is safe
but not useful.

```sh
read -rs "PROD_OWNER?Production owner direct URL: "; echo
DATABASE_URL="$PROD_OWNER" MIGRATION_DATABASE_URL="$PROD_OWNER" pnpm db:migrate
unset PROD_OWNER
```

The first line must show the production host, `role: neondb_owner, via MIGRATION_DATABASE_URL`.
If drizzle-kit asks to delete, truncate or rename anything, answer no and investigate.

### Rollback

1. Set `DATABASE_URL` in that Railway environment back to the branch's pooled `neondb_owner` URL
   (with the current owner password) and deploy. Check `/api/health`.
2. The role can stay. To remove it, as the owner on that branch:

```sql
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM animosity_app;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  REVOKE SELECT, INSERT ON TABLES FROM animosity_app;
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
3. Set the password (see "Set the password").
4. Deploy right away, then run the staging checks above.

A gap-free rotation needs two login roles (for example `animosity_app_a` and `animosity_app_b`,
both with these grants) and alternating between them. Not worth it for a cache today.

The owner password is rotated in the Neon console (Roles, Reset password; `neondb_owner` is a
console-managed role). Then update the local `.env` staging owner strings. Railway holds no owner
URL after the switch.
