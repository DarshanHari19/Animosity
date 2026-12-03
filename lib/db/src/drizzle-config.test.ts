// Loads the real drizzle.config.ts in a child process (as drizzle-kit does, through a CommonJS
// require) with fictional URLs, and checks everything it prints. No database is contacted:
// the config only builds dbCredentials.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";

const dbDir = path.resolve(import.meta.dirname, "..");
const loader = [
  'const { register } = await import("tsx/cjs/api");',
  "register();",
  'const { createRequire } = await import("node:module");',
  `const config = createRequire(import.meta.url)(${JSON.stringify(path.join(dbDir, "drizzle.config.ts"))});`,
  'console.log("loaded user=" + new URL(config.default.dbCredentials.url).username);',
].join("\n");

function loadConfig(vars: Record<string, string>) {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) if (!/DATABASE_URL/.test(name)) env[name] = value;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", loader], {
    cwd: dbDir, env: { ...env, ...vars }, encoding: "utf8", timeout: 60_000,
  });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
}

const SECRET = "SECRETTAIL";
function leaks(text: string): boolean {
  for (let i = 0; i + 4 <= SECRET.length; i++) if (text.includes(SECRET.slice(i, i + 4))) return true;
  return false;
}

test("drizzle.config.ts never prints any fragment of a mistyped password", () => {
  const bad = `postgresql://user:1234/${SECRET}@host/neondb`;
  const valid = "postgresql://neondb_owner:owner-pw@ep-abc.r.example.test/neondb";
  const runs = [
    loadConfig({ DATABASE_URL: bad }), // old path: the log line
    loadConfig({ DATABASE_URL: bad, DATABASE_URL_UNPOOLED: bad }),
    loadConfig({ DATABASE_URL: valid, MIGRATION_DATABASE_URL: bad }), // error path
    loadConfig({ DATABASE_URL: bad, MIGRATION_DATABASE_URL: valid }),
  ];
  assert.match(runs[0]!.output, /\[db\] schema push target host: \(hidden\), database: \(hidden\), role: \(hidden\), via DATABASE_URL/);
  assert.match(runs[2]!.output, /MIGRATION_DATABASE_URL looks malformed/);
  assert.notEqual(runs[2]!.status, 0);
  for (const run of runs) {
    assert.ok(!leaks(run.output), "output contains part of the password");
    assert.ok(!run.output.includes("owner-pw"));
  }
});

test("drizzle.config.ts pushes as the MIGRATION_DATABASE_URL role and prints the skipped-unpooled hint", () => {
  const appPooled = "postgresql://animosity_app:app-pw@ep-abc-pooler.r.example.test/neondb?sslmode=require";
  const ownerDirect = "postgresql://neondb_owner:owner-pw@ep-abc.r.example.test/neondb?sslmode=require";
  const migrate = loadConfig({ DATABASE_URL: appPooled, DATABASE_URL_UNPOOLED: ownerDirect, MIGRATION_DATABASE_URL: ownerDirect });
  assert.equal(migrate.status, 0, migrate.output);
  assert.match(migrate.output, /role: neondb_owner, via MIGRATION_DATABASE_URL/);
  assert.match(migrate.output, /loaded user=neondb_owner/);
  assert.doesNotMatch(migrate.output, /skipped/);

  const skipped = loadConfig({ DATABASE_URL: appPooled, DATABASE_URL_UNPOOLED: ownerDirect });
  assert.equal(skipped.status, 0, skipped.output);
  assert.match(skipped.output, /role: animosity_app, via DATABASE_URL\n\[db\] DATABASE_URL_UNPOOLED was skipped/);
  for (const run of [migrate, skipped]) assert.ok(!/app-pw|owner-pw/.test(run.output));
});
