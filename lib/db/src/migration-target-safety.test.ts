import assert from "node:assert/strict";
import { test } from "node:test";
import { describeMigrationTarget, MigrationTargetError, migrationTargetHints, pickMigrationUrl } from "./connection-url";

// Fictional hosts and passwords only.
const APP_POOLED = "postgresql://animosity_app:app-secret-pw@ep-abc-pooler.r.example.test/neondb?sslmode=require";
const APP_DIRECT = "postgresql://animosity_app:app-secret-pw@ep-abc.r.example.test/neondb?sslmode=require";
const OWNER_DIRECT = "postgresql://neondb_owner:owner-secret-pw@ep-abc.r.example.test/neondb?sslmode=require";

const SECRET = "SECRETTAIL";
/** True when any 4-character piece of the secret appears in text. */
function leaks(text: string, secret = SECRET): boolean {
  for (let i = 0; i + 4 <= secret.length; i++) if (text.includes(secret.slice(i, i + 4))) return true;
  return false;
}

function errorOf(env: Parameters<typeof pickMigrationUrl>[0]): string {
  try {
    pickMigrationUrl(env);
  } catch (err) {
    assert.ok(err instanceof MigrationTargetError);
    for (const secret of ["app-secret-pw", "owner-secret-pw", "postgresql://"]) {
      assert.ok(!err.message.includes(secret), `error message leaks ${secret}`);
    }
    return err.message;
  }
  return assert.fail("expected a MigrationTargetError");
}

test("a URL without a database name is rejected (pg would default the database to the role name)", () => {
  const noDb = "postgresql://neondb_owner:owner-secret-pw@ep-abc.r.example.test";
  assert.match(errorOf({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: noDb }), /^MIGRATION_DATABASE_URL has no readable database name/);
  assert.match(
    errorOf({ DATABASE_URL: "postgresql://animosity_app:app-secret-pw@ep-abc-pooler.r.example.test", MIGRATION_DATABASE_URL: OWNER_DIRECT }),
    /^DATABASE_URL has no readable database name/,
  );
  // Both missing: null === null must not count as a match.
  assert.match(
    errorOf({ DATABASE_URL: "postgresql://animosity_app:app-secret-pw@ep-abc-pooler.r.example.test/", MIGRATION_DATABASE_URL: noDb }),
    /^DATABASE_URL has no readable database name/,
  );
});

test("database names are compared exactly as pg decodes them (decodeURI, case-sensitive)", () => {
  const owner = (path: string) => `postgresql://neondb_owner:owner-secret-pw@ep-abc.r.example.test/${path}`;
  const app = (path: string) => `postgresql://animosity_app:app-secret-pw@ep-abc-pooler.r.example.test/${path}`;
  assert.equal(pickMigrationUrl({ DATABASE_URL: app("my%20db"), MIGRATION_DATABASE_URL: owner("my db") })?.source, "MIGRATION_DATABASE_URL");
  // decodeURI leaves %2F encoded, so pg sees "db%2Fx" and "db/x" as different databases.
  assert.match(errorOf({ DATABASE_URL: app("db%2Fx"), MIGRATION_DATABASE_URL: owner("db/x") }), /same database/);
  assert.match(errorOf({ DATABASE_URL: app("NeonDB"), MIGRATION_DATABASE_URL: owner("neondb") }), /database NeonDB.*database neondb/);
  assert.match(errorOf({ DATABASE_URL: app("neondb"), MIGRATION_DATABASE_URL: owner("db%E0%A4%A") }), /^MIGRATION_DATABASE_URL has no readable database name/);
});

test("the same-database check accepts only postgres:// and postgresql:// URLs", () => {
  const owner = "postgres://neondb_owner:owner-secret-pw@ep-abc.r.example.test/neondb";
  assert.equal(pickMigrationUrl({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: owner })?.url, owner);
  for (const scheme of ["socket", "mysql", "http"]) {
    assert.match(
      errorOf({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: `${scheme}://neondb_owner:owner-secret-pw@ep-abc.r.example.test/neondb` }),
      /^MIGRATION_DATABASE_URL must use the postgres or postgresql scheme/,
    );
    assert.match(
      errorOf({ DATABASE_URL: `${scheme}://animosity_app:app-secret-pw@ep-abc-pooler.r.example.test/neondb`, MIGRATION_DATABASE_URL: OWNER_DIRECT }),
      /^DATABASE_URL must use the postgres or postgresql scheme/,
    );
  }
});

test("the role is the last non-empty user query parameter, as in pg", () => {
  const role = (query: string) => pickMigrationUrl({ DATABASE_URL: `postgresql://from_url:pw@localhost/db?${query}` })?.username;
  assert.equal(role("user=first&user=neondb_owner"), "neondb_owner");
  assert.equal(role("user=neondb_owner&user=animosity_app"), "animosity_app");
  assert.equal(role("user=neondb_owner&user="), "from_url");
});

test("no fragment of a mistyped password reaches the log line, hints or errors", () => {
  // Unencoded "/" in the password: WHATWG URL reads host "user", port 1234, path "/SECRETTAIL@host/neondb".
  const bad = `postgresql://user:1234/${SECRET}@host/neondb`;
  const oldPath = pickMigrationUrl({ DATABASE_URL: bad })!;
  const line = describeMigrationTarget(oldPath);
  assert.equal(line, "[db] schema push target host: (hidden), database: (hidden), role: (hidden), via DATABASE_URL");
  const badMigration = errorOf({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: bad });
  const badApp = errorOf({ DATABASE_URL: bad, MIGRATION_DATABASE_URL: OWNER_DIRECT });
  const outputs = [
    line,
    ...migrationTargetHints(oldPath),
    describeMigrationTarget(pickMigrationUrl({ DATABASE_URL: bad, DATABASE_URL_UNPOOLED: bad })!),
    badMigration,
    badApp,
  ];
  for (const text of outputs) assert.ok(!leaks(text) && !text.includes("1234"), text);
  assert.match(badMigration, /^MIGRATION_DATABASE_URL looks malformed/);
  assert.match(badApp, /^DATABASE_URL looks malformed/);
});

test("names outside the safe pattern print as (hidden)", () => {
  const t = pickMigrationUrl({ DATABASE_URL: "postgresql://we%21rd:pw@localhost/db%20with%20space" })!;
  assert.equal(describeMigrationTarget(t), "[db] schema push target host: localhost, database: (hidden), role: (hidden), via DATABASE_URL");
  const err = errorOf({
    DATABASE_URL: `postgresql://a:app-secret-pw@ep-abc-pooler.r.example.test/${SECRET}%21x`,
    MIGRATION_DATABASE_URL: OWNER_DIRECT,
  });
  assert.match(err, /database \(hidden\)/);
  assert.ok(!leaks(err));
});

test("a skipped DATABASE_URL_UNPOOLED with a different user prints one hint, without secrets", () => {
  const skipped = pickMigrationUrl({ DATABASE_URL: APP_POOLED, DATABASE_URL_UNPOOLED: OWNER_DIRECT })!;
  assert.equal(skipped.url, APP_POOLED);
  const hints = migrationTargetHints(skipped);
  assert.equal(hints.length, 1);
  assert.match(hints[0]!, /DATABASE_URL_UNPOOLED was skipped.*set MIGRATION_DATABASE_URL/);
  assert.ok(!/secret-pw|postgresql:|example\.test/.test(hints[0]!));
  for (const env of [
    { DATABASE_URL: APP_POOLED, DATABASE_URL_UNPOOLED: APP_DIRECT },
    { DATABASE_URL: APP_POOLED, DATABASE_URL_UNPOOLED: "postgresql://neondb_owner:pw@ep-xyz.r.example.test/neondb" },
    { DATABASE_URL: APP_POOLED, DATABASE_URL_UNPOOLED: OWNER_DIRECT, MIGRATION_DATABASE_URL: OWNER_DIRECT },
    { DATABASE_URL: APP_POOLED },
  ]) {
    assert.deepEqual(migrationTargetHints(pickMigrationUrl(env)!), [], Object.keys(env).join(","));
  }
});
