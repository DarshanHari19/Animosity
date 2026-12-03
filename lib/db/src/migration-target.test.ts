import assert from "node:assert/strict";
import { test } from "node:test";
import { describeMigrationTarget, MigrationTargetError, pickMigrationUrl } from "./connection-url";

// Fictional hosts and passwords only.
const APP_POOLED = "postgresql://animosity_app:app-secret-pw@ep-abc-pooler.r.example.test/neondb?sslmode=require";
const APP_DIRECT = "postgresql://animosity_app:app-secret-pw@ep-abc.r.example.test/neondb?sslmode=require";
const OWNER_DIRECT = "postgresql://neondb_owner:owner-secret-pw@ep-abc.r.example.test/neondb?sslmode=require";
const OWNER_POOLED = "postgresql://neondb_owner:owner-secret-pw@ep-abc-pooler.r.example.test/neondb?sslmode=require";

function rejects(env: Parameters<typeof pickMigrationUrl>[0], pattern: RegExp) {
  assert.throws(() => pickMigrationUrl(env), (err: unknown) => {
    assert.ok(err instanceof MigrationTargetError);
    assert.match(err.message, pattern);
    for (const secret of ["app-secret-pw", "owner-secret-pw", "postgresql://"]) {
      assert.ok(!err.message.includes(secret), `error message leaks ${secret}`);
    }
    return true;
  });
}

test("MIGRATION_DATABASE_URL is used for every pooled/direct combination of the same database", () => {
  for (const [app, owner] of [
    [APP_POOLED, OWNER_DIRECT],
    [APP_POOLED, OWNER_POOLED],
    [APP_DIRECT, OWNER_DIRECT],
    [APP_DIRECT, OWNER_POOLED],
  ] as const) {
    const t = pickMigrationUrl({ DATABASE_URL: app, MIGRATION_DATABASE_URL: owner });
    assert.equal(t?.url, owner);
    assert.equal(t?.source, "MIGRATION_DATABASE_URL");
    assert.equal(t?.username, "neondb_owner");
    assert.equal(t?.database, "neondb");
    assert.equal(t?.usedUnpooled, false);
  }
});

test("MIGRATION_DATABASE_URL matches an explicit default port, and host case does not matter", () => {
  const owner = "postgresql://neondb_owner:owner-secret-pw@EP-ABC.r.example.test:5432/neondb";
  assert.equal(pickMigrationUrl({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: owner })?.url, owner);
});

test("MIGRATION_DATABASE_URL wins over a matching DATABASE_URL_UNPOOLED", () => {
  const t = pickMigrationUrl({
    DATABASE_URL: APP_POOLED,
    DATABASE_URL_UNPOOLED: APP_DIRECT,
    MIGRATION_DATABASE_URL: OWNER_DIRECT,
  });
  assert.deepEqual([t?.url, t?.source, t?.usedUnpooled], [OWNER_DIRECT, "MIGRATION_DATABASE_URL", false]);
});

test("a mismatched MIGRATION_DATABASE_URL fails even when DATABASE_URL_UNPOOLED would match", () => {
  rejects(
    {
      DATABASE_URL: APP_POOLED,
      DATABASE_URL_UNPOOLED: APP_DIRECT,
      MIGRATION_DATABASE_URL: "postgresql://neondb_owner:owner-secret-pw@ep-xyz.r.example.test/neondb",
    },
    /same database/,
  );
});

test("MIGRATION_DATABASE_URL for a different host, database or port fails loudly, naming hosts only", () => {
  const cases: [string, RegExp][] = [
    ["postgresql://neondb_owner:owner-secret-pw@ep-xyz.r.example.test/neondb", /host ep-abc-pooler\.r\.example\.test.*host ep-xyz\.r\.example\.test/],
    ["postgresql://neondb_owner:owner-secret-pw@ep-abc.other.example.test/neondb", /host ep-abc\.other\.example\.test/],
    ["postgresql://neondb_owner:owner-secret-pw@ep-abc.r.example.test/otherdb", /database neondb.*database otherdb/],
    ["postgresql://neondb_owner:owner-secret-pw@ep-abc.r.example.test:6543/neondb", /port 5432.*port 6543/],
    ["postgresql://neondb_owner:owner-secret-pw@ep-abc.r.example.test/", /database \(none\)/],
  ];
  for (const [owner, pattern] of cases) {
    rejects({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: owner }, pattern);
  }
});

test("only a -pooler suffix on the first host label is ignored", () => {
  rejects(
    { DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: "postgresql://o:owner-secret-pw@ep-abc.r-pooler.example.test/neondb" },
    /same database/,
  );
});

test("MIGRATION_DATABASE_URL without DATABASE_URL fails instead of pushing unchecked", () => {
  rejects({ MIGRATION_DATABASE_URL: OWNER_DIRECT }, /DATABASE_URL is not/);
  rejects({ DATABASE_URL: "", MIGRATION_DATABASE_URL: OWNER_DIRECT }, /DATABASE_URL is not/);
});

test("unparseable URLs and host or port query parameters fail without echoing the URL", () => {
  rejects({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: "not a url owner-secret-pw" }, /^MIGRATION_DATABASE_URL is not a valid/);
  rejects({ DATABASE_URL: "host=localhost password=app-secret-pw", MIGRATION_DATABASE_URL: OWNER_DIRECT }, /^DATABASE_URL is not a valid/);
  rejects({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: `${OWNER_DIRECT}&host=elsewhere.example.test` }, /^MIGRATION_DATABASE_URL sets host or port/);
  rejects({ DATABASE_URL: `${APP_POOLED}&port=6543`, MIGRATION_DATABASE_URL: OWNER_DIRECT }, /^DATABASE_URL sets host or port/);
  rejects({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: "postgresql:///neondb" }, /^MIGRATION_DATABASE_URL has no host/);
  rejects({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: "postgresql://o:owner-secret-pw@/neondb" }, /^MIGRATION_DATABASE_URL is not a valid/);
});

test("a blank MIGRATION_DATABASE_URL counts as unset and keeps the old rules", () => {
  for (const blank of ["", "   "]) {
    const twin = pickMigrationUrl({ DATABASE_URL: APP_POOLED, DATABASE_URL_UNPOOLED: APP_DIRECT, MIGRATION_DATABASE_URL: blank });
    assert.deepEqual([twin?.url, twin?.source, twin?.usedUnpooled], [APP_DIRECT, "DATABASE_URL_UNPOOLED", true]);
    const plain = pickMigrationUrl({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: blank });
    assert.deepEqual([plain?.url, plain?.source], [APP_POOLED, "DATABASE_URL"]);
    assert.equal(pickMigrationUrl({ MIGRATION_DATABASE_URL: blank }), null);
  }
});

test("without MIGRATION_DATABASE_URL the source and role are reported for the old rules", () => {
  const ownerTwin = pickMigrationUrl({ DATABASE_URL: OWNER_POOLED, DATABASE_URL_UNPOOLED: OWNER_DIRECT });
  assert.deepEqual([ownerTwin?.source, ownerTwin?.username], ["DATABASE_URL_UNPOOLED", "neondb_owner"]);
  // An app-role DATABASE_URL with an owner unpooled URL is not a twin (different user): old rule.
  const notTwin = pickMigrationUrl({ DATABASE_URL: APP_POOLED, DATABASE_URL_UNPOOLED: OWNER_DIRECT });
  assert.deepEqual([notTwin?.url, notTwin?.source, notTwin?.username], [APP_POOLED, "DATABASE_URL", "animosity_app"]);
});

test("the log line names host, database, role and source, never a password or URL", () => {
  const lines = [
    describeMigrationTarget(pickMigrationUrl({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: OWNER_DIRECT })!),
    describeMigrationTarget(pickMigrationUrl({ DATABASE_URL: APP_POOLED, MIGRATION_DATABASE_URL: OWNER_POOLED })!),
    describeMigrationTarget(pickMigrationUrl({ DATABASE_URL: OWNER_POOLED, DATABASE_URL_UNPOOLED: OWNER_DIRECT })!),
    describeMigrationTarget(pickMigrationUrl({ DATABASE_URL: APP_POOLED })!),
    describeMigrationTarget(pickMigrationUrl({ DATABASE_URL: "host=localhost password=app-secret-pw" })!),
    describeMigrationTarget(pickMigrationUrl({ DATABASE_URL: "postgresql://localhost:5433/animosity" })!),
  ];
  assert.deepEqual(lines, [
    "[db] schema push target host: ep-abc.r.example.test, database: neondb, role: neondb_owner, via MIGRATION_DATABASE_URL",
    "[db] schema push target host: ep-abc-pooler.r.example.test (pooled), database: neondb, role: neondb_owner, via MIGRATION_DATABASE_URL",
    "[db] schema push target host: ep-abc.r.example.test, database: neondb, role: neondb_owner, via DATABASE_URL_UNPOOLED",
    "[db] schema push target host: ep-abc-pooler.r.example.test (pooled), database: neondb, role: animosity_app, via DATABASE_URL",
    "[db] schema push target host: (unparseable URL), database: (none), role: (none in URL), via DATABASE_URL",
    "[db] schema push target host: localhost, database: animosity, role: (none in URL), via DATABASE_URL",
  ]);
  for (const line of lines) assert.ok(!/secret-pw|postgresql:/.test(line));
});

test("a user query parameter is reported as the role, as pg would use it", () => {
  const t = pickMigrationUrl({ DATABASE_URL: "postgresql://ignored:pw@localhost/db?user=real_role" });
  assert.equal(t?.username, "real_role");
});
