import assert from "node:assert/strict";
import { test } from "node:test";
import { describeMigrationTarget, MigrationTargetError, migrationTargetHints, pickMigrationUrl } from "./connection-url";

// Fictional hosts and passwords only. An unencoded "@" in the password moves part of it into the
// host or port: "user:p@ss1234/rest@host" parses with host "ss1234", "user:p@ss:4321/rest@host"
// with host "ss" and port 4321.
const PASSWORDS = ["p@ss1234/rest", "p@ss:4321/rest"];
const VALID_APP = "postgresql://animosity_app:fine-pw@ep-abc-pooler.r.example.test/neondb";
const VALID_OWNER = "postgresql://neondb_owner:fine-pw@ep-abc.r.example.test/neondb";
const withPassword = (pw: string) => `postgresql://neondb_owner:${pw}@ep-abc.r.example.test/neondb`;

/** Every piece of the password of 4 or more characters. */
function fragments(pw: string): string[] {
  const out: string[] = [];
  for (let len = 4; len <= pw.length; len++) for (let i = 0; i + len <= pw.length; i++) out.push(pw.slice(i, i + len));
  return out;
}

function assertNoFragment(text: string, pw: string) {
  for (const piece of fragments(pw)) assert.ok(!text.includes(piece), `"${piece}" appears in: ${text}`);
}

function errorOf(env: Parameters<typeof pickMigrationUrl>[0]): string {
  try {
    pickMigrationUrl(env);
  } catch (err) {
    assert.ok(err instanceof MigrationTargetError);
    return err.message;
  }
  return assert.fail("expected a MigrationTargetError");
}

test("an unencoded @ in the password: the no-MIGRATION log line hides host, database and role", () => {
  for (const pw of PASSWORDS) {
    const target = pickMigrationUrl({ DATABASE_URL: withPassword(pw) })!;
    const line = describeMigrationTarget(target);
    assert.equal(line, "[db] schema push target host: (hidden), database: (hidden), role: (hidden), via DATABASE_URL");
    for (const text of [line, ...migrationTargetHints(target)]) assertNoFragment(text, pw);
  }
});

test("an unencoded @ in the password: the same-database check fails without printing any of it", () => {
  for (const pw of PASSWORDS) {
    const asMigration = errorOf({ DATABASE_URL: VALID_APP, MIGRATION_DATABASE_URL: withPassword(pw) });
    assert.match(asMigration, /^MIGRATION_DATABASE_URL looks malformed/);
    assertNoFragment(asMigration, pw);
    const asApp = errorOf({ DATABASE_URL: withPassword(pw).replace("ep-abc.", "ep-abc-pooler."), MIGRATION_DATABASE_URL: VALID_OWNER });
    assert.match(asApp, /^DATABASE_URL looks malformed/);
    assertNoFragment(asApp, pw);
  }
});

test("a well-formed port still passes the safe-port check and is printed", () => {
  const err = errorOf({ DATABASE_URL: VALID_APP, MIGRATION_DATABASE_URL: "postgresql://neondb_owner:fine-pw@ep-abc.r.example.test:6543/neondb" });
  assert.match(err, /port 5432.*port 6543/);
});
