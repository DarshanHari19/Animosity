/**
 * pg 8.23+ treats sslmode=require|prefer|verify-ca as aliases for verify-full and prints a
 * SECURITY WARNING because pg 9 will switch to weaker libpq semantics. Neon serves publicly
 * trusted certificates, so verify-full works and is what pg already enforces today. Rewriting
 * the mode explicitly keeps the same strict TLS checks, silences the warning, and stays strict
 * after the pg 9 upgrade. Other parameters (channel_binding, options, ...) are left untouched.
 * Local Docker URLs without sslmode are returned unchanged (no TLS).
 * pg uses the LAST sslmode when it is repeated, so the decision is made on the last value.
 */
export function normalizeDatabaseUrl(connectionString: string): string {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return connectionString; // let pg report the parse problem
  }
  const mode = url.searchParams.getAll("sslmode").at(-1);
  if (
    (mode === "require" || mode === "prefer" || mode === "verify-ca") &&
    url.searchParams.get("uselibpqcompat") !== "true"
  ) {
    url.searchParams.set("sslmode", "verify-full");
    return url.toString();
  }
  return connectionString;
}

function parseUrl(connectionString: string): URL | null {
  try {
    return new URL(connectionString);
  } catch {
    return null;
  }
}

export type MigrationSource = "MIGRATION_DATABASE_URL" | "DATABASE_URL_UNPOOLED" | "DATABASE_URL";

/** Printable description of the chosen target. Names that fail a safe pattern read "(hidden)". */
export type MigrationTarget = {
  url: string;
  /** Null when the URL is unparseable. */
  hostname: string | null;
  /** Role the push connects as (role names are not secrets). Null when the URL has none. */
  username: string | null;
  /** Database name from the URL path. Null when absent or the URL is unparseable. */
  database: string | null;
  source: MigrationSource;
  usedUnpooled: boolean;
  /** DATABASE_URL_UNPOOLED was set and otherwise a twin of DATABASE_URL, but its user differs. */
  skippedUnpooledUser: boolean;
};

/** Thrown when MIGRATION_DATABASE_URL cannot be confirmed to reach DATABASE_URL's database. */
export class MigrationTargetError extends Error {
  override name = "MigrationTargetError";
}

// Only names matching these conservative patterns are ever printed; anything else (which could
// be a fragment of a mistyped password) prints as "(hidden)".
const SAFE_NAME = /^[A-Za-z0-9_.-]{1,63}$/;
const SAFE_HOST = /^[A-Za-z0-9_.-]{1,253}$/;
const HIDDEN = "(hidden)";

function safeName(value: string | null): string | null {
  return value === null ? null : SAFE_NAME.test(value) ? value : HIDDEN;
}

const SAFE_PORT = /^\d{1,5}$/;

function safePort(url: URL): string {
  const port = url.port || "5432";
  return SAFE_PORT.test(port) ? port : HIDDEN;
}

/**
 * A URL whose credentials may not have parsed as intended. Nothing from such a URL is printed.
 * - More than one "@" anywhere (in particular in the authority): an unencoded "@" in the
 *   password, which can push part of it into the host, port or path
 *   (`user:p@ss1234/rest@host/db` parses with host "ss1234"). Percent-encode it as %40.
 * - An "@" but no parsed user or password: usually an unencoded "/", "?" or "#" in the password.
 */
function looksMalformed(raw: string, url: URL): boolean {
  const ats = raw.split("@").length - 1;
  return ats > 1 || (ats === 1 && !url.username && !url.password);
}

/**
 * Role pg connects as (pg-connection-string 2.14): the LAST `user` query parameter, if non-empty,
 * wins over the URL's username, which is decoded with decodeURIComponent.
 */
function roleOf(url: URL): string | null {
  const query = url.searchParams.getAll("user").at(-1);
  if (query) return query;
  try {
    return decodeURIComponent(url.username) || null;
  } catch {
    return url.username || null;
  }
}

/**
 * Database name as pg-connection-string 2.14 reads it: the path after "/", decoded with
 * decodeURI (so "%2F" stays encoded). Null when the path is empty (pg then defaults the database
 * to the user name). Undefined when the path cannot be decoded (pg would throw).
 */
function databaseOf(url: URL): string | null | undefined {
  const path = url.pathname.slice(1);
  if (!path) return null;
  try {
    return decodeURI(path);
  } catch {
    return undefined;
  }
}

/** Neon's direct host: the host with "-pooler" removed from the first label. */
function directHost(hostname: string): string {
  const [first = "", ...rest] = hostname.toLowerCase().split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

function describeDatabase(url: URL): string {
  const host = url.hostname ? (SAFE_HOST.test(url.hostname) ? url.hostname : HIDDEN) : "(none)";
  const database = databaseOf(url);
  const db = database === null ? "(none)" : database === undefined ? HIDDEN : safeName(database);
  return `host ${host}, database ${db}, port ${safePort(url)}`;
}

const POSTGRES_PROTOCOLS = new Set(["postgres:", "postgresql:"]);

/**
 * MIGRATION_DATABASE_URL must reach the same database as DATABASE_URL: both postgres:// or
 * postgresql:// URLs with a host and a database name, the same host once "-pooler" is removed
 * from the first label (either may be pooled or direct), the same database name (exact, as pg
 * decodes it) and the same port (a missing port counts as 5432). The role may differ.
 * Errors name only hosts, database names and ports that match a safe pattern, never
 * credentials or full URLs.
 */
function assertSameDatabase(appRaw: string, migrationRaw: string): void {
  const app = parseUrl(appRaw);
  const migration = parseUrl(migrationRaw);
  const unchecked = "so MIGRATION_DATABASE_URL cannot be checked against DATABASE_URL. Nothing was pushed.";
  if (!app || !migration) {
    const bad = app ? "MIGRATION_DATABASE_URL" : "DATABASE_URL";
    throw new MigrationTargetError(`${bad} is not a valid connection URL, ${unchecked}`);
  }
  for (const [name, raw, url] of [
    ["DATABASE_URL", appRaw, app],
    ["MIGRATION_DATABASE_URL", migrationRaw, migration],
  ] as const) {
    if (!POSTGRES_PROTOCOLS.has(url.protocol)) {
      throw new MigrationTargetError(`${name} must use the postgres or postgresql scheme, ${unchecked}`);
    }
    if (looksMalformed(raw, url)) {
      throw new MigrationTargetError(
        `${name} looks malformed (is there an unencoded "@", "/", "?" or "#" in the password? Percent-encode it), ${unchecked}`,
      );
    }
    // pg lets query parameters override the host and port, which would defeat this check.
    if (url.searchParams.has("host") || url.searchParams.has("port")) {
      throw new MigrationTargetError(
        `${name} sets host or port as a query parameter; put them in the URL itself, ${unchecked}`,
      );
    }
    if (!url.hostname) {
      throw new MigrationTargetError(`${name} has no host, ${unchecked}`);
    }
    const database = databaseOf(url);
    if (database === null || database === undefined) {
      throw new MigrationTargetError(
        `${name} has no readable database name (${describeDatabase(url)}); pg would pick a database ` +
          `from the role name, which differs between the two URLs, ${unchecked}`,
      );
    }
  }
  if (
    directHost(app.hostname) !== directHost(migration.hostname) ||
    databaseOf(app) !== databaseOf(migration) ||
    (app.port || "5432") !== (migration.port || "5432")
  ) {
    throw new MigrationTargetError(
      "MIGRATION_DATABASE_URL must point at the same database as DATABASE_URL " +
        '(same host apart from "-pooler", same database name and port). ' +
        `DATABASE_URL: ${describeDatabase(app)}. MIGRATION_DATABASE_URL: ${describeDatabase(migration)}. ` +
        "Nothing was pushed. Set both for the same Neon branch (see docs/database-roles.md).",
    );
  }
}

function targetFrom(url: string, source: MigrationSource, skippedUnpooledUser = false): MigrationTarget {
  const parsed = parseUrl(url);
  const readable = parsed && !looksMalformed(url, parsed) ? parsed : null;
  // A malformed URL (see looksMalformed) prints nothing but "(hidden)".
  const database = readable ? databaseOf(readable) : parsed ? undefined : null;
  return {
    url,
    hostname: !parsed ? null : !readable ? HIDDEN : !readable.hostname ? "(none)"
      : SAFE_HOST.test(readable.hostname) ? readable.hostname : HIDDEN,
    username: readable ? safeName(roleOf(readable)) : parsed ? HIDDEN : null,
    database: database === undefined ? HIDDEN : safeName(database),
    source,
    usedUnpooled: source === "DATABASE_URL_UNPOOLED",
    skippedUnpooledUser,
  };
}

/**
 * Which database a schema push should target, and as which role.
 *
 * 1. MIGRATION_DATABASE_URL (the owner role), when set and not blank. It must reach the same
 *    database as DATABASE_URL (see assertSameDatabase), and DATABASE_URL must be set so there
 *    is something to compare against; otherwise this throws MigrationTargetError. It wins over
 *    DATABASE_URL_UNPOOLED and is never silently replaced by another URL.
 * 2. Otherwise DATABASE_URL_UNPOOLED, only when it is the direct twin of DATABASE_URL (same
 *    host with "-pooler" removed from the first label, and the same database, port and user).
 * 3. Otherwise DATABASE_URL, so `DATABASE_URL=<other> pnpm db:migrate` never silently
 *    pushes to the database named in .env.
 *
 * Returns null when neither DATABASE_URL nor MIGRATION_DATABASE_URL is set.
 */
export function pickMigrationUrl(env: {
  DATABASE_URL?: string;
  DATABASE_URL_UNPOOLED?: string;
  MIGRATION_DATABASE_URL?: string;
}): MigrationTarget | null {
  const pooled = env.DATABASE_URL;
  const direct = env.DATABASE_URL_UNPOOLED;
  const migration = env.MIGRATION_DATABASE_URL;
  if (migration !== undefined && migration.trim() !== "") {
    if (!pooled) {
      throw new MigrationTargetError(
        "MIGRATION_DATABASE_URL is set but DATABASE_URL is not. Set DATABASE_URL to the app's URL for the same database so the target can be checked. Nothing was pushed.",
      );
    }
    assertSameDatabase(pooled, migration);
    return targetFrom(migration, "MIGRATION_DATABASE_URL");
  }
  if (!pooled) return null;
  let skippedUnpooledUser = false;
  if (direct) {
    const p = parseUrl(pooled);
    const d = parseUrl(direct);
    if (p && d) {
      const [first = "", ...rest] = p.hostname.split(".");
      const twin = [first.replace(/-pooler$/, ""), ...rest].join(".");
      if (twin === d.hostname && p.pathname === d.pathname && p.port === d.port) {
        if (p.username === d.username) return targetFrom(direct, "DATABASE_URL_UNPOOLED");
        skippedUnpooledUser = true;
      }
    }
  }
  return targetFrom(pooled, "DATABASE_URL", skippedUnpooledUser);
}

/** Extra log lines for the chosen target (no secrets): today only the skipped-unpooled hint. */
export function migrationTargetHints(target: MigrationTarget): string[] {
  return target.skippedUnpooledUser
    ? [
        "[db] DATABASE_URL_UNPOOLED was skipped: its user differs from DATABASE_URL's. To push as the " +
          "owner role, set MIGRATION_DATABASE_URL (see docs/database-roles.md).",
      ]
    : [];
}

/**
 * The log line for the chosen target: host, database, role and the variable it came from.
 * Never includes a password or the full URL.
 */
export function describeMigrationTarget(target: MigrationTarget): string {
  const host = target.hostname ?? "(unparseable URL)";
  const pooled = /-pooler$/.test(target.hostname?.split(".")[0] ?? "") ? " (pooled)" : "";
  return (
    `[db] schema push target host: ${host}${pooled}, database: ${target.database ?? "(none)"}, ` +
    `role: ${target.username ?? "(none in URL)"}, via ${target.source}`
  );
}
