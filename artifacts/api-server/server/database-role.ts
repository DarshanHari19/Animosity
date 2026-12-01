// Startup check that the app is not connecting to Postgres as the database owner.
// The app should use the least-privilege role from docs/database-roles.md; the owner role
// is only for schema pushes (MIGRATION_DATABASE_URL). Returns role names only, never a URL.

/** Neon names the owner of database X "X_owner" (neondb_owner for the default database). */
const OWNER_ROLE = /_owner$/i;
/** Only role names like this are printed; anything else could be part of a mistyped password. */
const SAFE_NAME = /^[A-Za-z0-9_.-]{1,63}$/;

/**
 * Role pg would connect as (pg-connection-string 2.14): the LAST non-empty `user` query
 * parameter wins over the URL's username (decoded with decodeURIComponent). Null when the URL is
 * unparseable, has no role, or its credentials did not parse (an "@" with no user or password,
 * usually an unencoded "/", "?" or "#" in the password).
 */
export function databaseRole(databaseUrl: string | undefined): string | null {
  if (!databaseUrl) return null;
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return null;
  }
  if (databaseUrl.includes("@") && !url.username && !url.password) return null;
  const query = url.searchParams.getAll("user").at(-1);
  if (query) return query;
  try {
    return decodeURIComponent(url.username) || null;
  } catch {
    return url.username || null;
  }
}

/** One-line, non-fatal warning when DATABASE_URL uses an owner role such as neondb_owner. */
export function databaseRoleWarning(databaseUrl: string | undefined): string | null {
  const role = databaseRole(databaseUrl);
  if (!role || !OWNER_ROLE.test(role)) return null;
  const shown = SAFE_NAME.test(role) ? `"${role}"` : "(name hidden)";
  return `DATABASE_URL connects as the database owner role ${shown}. Use the least-privilege app role instead (see docs/database-roles.md).`;
}
