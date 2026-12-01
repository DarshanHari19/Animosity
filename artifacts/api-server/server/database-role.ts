// Startup check that the app is not connecting to Postgres as the database owner.
// The app should use the least-privilege role from docs/database-roles.md; the owner role
// is only for schema pushes (MIGRATION_DATABASE_URL). Returns role names only, never a URL.

/** Neon names the owner of database X "X_owner" (neondb_owner for the default database). */
const OWNER_ROLE = /_owner$/i;

/** Role pg would connect as: a `user` query parameter wins over the URL's username. */
export function databaseRole(databaseUrl: string | undefined): string | null {
  if (!databaseUrl) return null;
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return null;
  }
  const user = url.searchParams.get("user") || url.username;
  if (!user) return null;
  try {
    return decodeURIComponent(user);
  } catch {
    return user;
  }
}

/** One-line, non-fatal warning when DATABASE_URL uses an owner role such as neondb_owner. */
export function databaseRoleWarning(databaseUrl: string | undefined): string | null {
  const role = databaseRole(databaseUrl);
  return role && OWNER_ROLE.test(role)
    ? `DATABASE_URL connects as the database owner role "${role}". Use the least-privilege app role instead (see docs/database-roles.md).`
    : null;
}
