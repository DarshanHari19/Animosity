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

export type MigrationTarget = {
  url: string;
  hostname: string | null;
  /** Role the push connects as (role names are not secrets). Null when the URL has none. */
  username: string | null;
  /** Database name from the URL path. Null when absent or the URL is unparseable. */
  database: string | null;
  source: MigrationSource;
  usedUnpooled: boolean;
};

/** Thrown when MIGRATION_DATABASE_URL cannot be confirmed to reach DATABASE_URL's database. */
export class MigrationTargetError extends Error {
  override name = "MigrationTargetError";
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Role pg connects as: a `user` query parameter wins over the URL's username, as in pg. */
function roleOf(url: URL): string | null {
  return url.searchParams.get("user") || safeDecode(url.username) || null;
}

function databaseOf(url: URL): string | null {
  return safeDecode(url.pathname.slice(1)) || null;
}

/** Neon's direct host: the host with "-pooler" removed from the first label. */
function directHost(hostname: string): string {
  const [first = "", ...rest] = hostname.toLowerCase().split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

function describeDatabase(url: URL): string {
  return `host ${url.hostname || "(none)"}, database ${databaseOf(url) ?? "(none)"}, port ${url.port || "5432"}`;
}

/**
 * MIGRATION_DATABASE_URL must reach the same database as DATABASE_URL: the same host once
 * "-pooler" is removed from the first label (either may be pooled or direct), the same
 * database name and the same port (a missing port counts as 5432). The role may differ.
 * Errors name only hosts, database names and ports, never credentials or full URLs.
 */
function assertSameDatabase(appRaw: string, migrationRaw: string): void {
  const app = parseUrl(appRaw);
  const migration = parseUrl(migrationRaw);
  if (!app || !migration) {
    const bad = app ? "MIGRATION_DATABASE_URL" : "DATABASE_URL";
    throw new MigrationTargetError(
      `${bad} is not a valid connection URL, so MIGRATION_DATABASE_URL cannot be checked against DATABASE_URL. Nothing was pushed.`,
    );
  }
  for (const [name, url] of [["DATABASE_URL", app], ["MIGRATION_DATABASE_URL", migration]] as const) {
    // pg lets query parameters override the host and port, which would defeat this check.
    if (url.searchParams.has("host") || url.searchParams.has("port")) {
      throw new MigrationTargetError(
        `${name} sets host or port as a query parameter; put them in the URL itself so MIGRATION_DATABASE_URL can be checked against DATABASE_URL. Nothing was pushed.`,
      );
    }
    if (!url.hostname) {
      throw new MigrationTargetError(
        `${name} has no host, so MIGRATION_DATABASE_URL cannot be checked against DATABASE_URL. Nothing was pushed.`,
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

function targetFrom(url: string, source: MigrationSource): MigrationTarget {
  const parsed = parseUrl(url);
  return {
    url,
    hostname: parsed?.hostname ?? null,
    username: parsed ? roleOf(parsed) : null,
    database: parsed ? databaseOf(parsed) : null,
    source,
    usedUnpooled: source === "DATABASE_URL_UNPOOLED",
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
  if (direct) {
    const p = parseUrl(pooled);
    const d = parseUrl(direct);
    if (p && d) {
      const [first = "", ...rest] = p.hostname.split(".");
      const twin = [first.replace(/-pooler$/, ""), ...rest].join(".");
      if (
        twin === d.hostname &&
        p.pathname === d.pathname &&
        p.port === d.port &&
        p.username === d.username
      ) {
        return targetFrom(direct, "DATABASE_URL_UNPOOLED");
      }
    }
  }
  return targetFrom(pooled, "DATABASE_URL");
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
