import { defineConfig } from "drizzle-kit";
import path from "path";
import { describeMigrationTarget, migrationTargetHints, normalizeDatabaseUrl, pickMigrationUrl } from "./src/connection-url";

// Schema pushes run as the owner role from MIGRATION_DATABASE_URL when it is set (it must reach
// the same database as DATABASE_URL, or this throws before anything is pushed). Without it, the
// direct (unpooled) twin of DATABASE_URL when DATABASE_URL_UNPOOLED matches it (PgBouncer is a
// poor fit for DDL), otherwise DATABASE_URL (Docker, CI, overrides). See docs/database-roles.md.
const target = pickMigrationUrl(process.env);
if (!target) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}
console.log(describeMigrationTarget(target));
for (const hint of migrationTargetHints(target)) console.log(hint);

export default defineConfig({
  schema: path.join(__dirname, "./src/schema/index.ts"),
  dialect: "postgresql",
  dbCredentials: {
    url: normalizeDatabaseUrl(target.url),
  },
});
