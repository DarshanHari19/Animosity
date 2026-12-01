import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./env-check.mjs", import.meta.url));

// Every value below is fake. Each string in SECRETS must never appear in the output.
const SECRETS = [
  "sk-ant-api03-FAKEfake_secret+/=value",
  "quoted secret with spaces#and-hash",
  "single-quoted-fake-secret",
  "sk-or-v1-folded-fake-secret",
  "Fake-Pg-Passw0rd",
  "p@ss/w#rd?x",
  "12345678",
  "Fake-Proxy-Secret",
  "fake-query-secret",
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "a$b`c\"d\\e!@#%^&*()",
  "fake-exported-secret-1",
  "line2secret",
  "sk-ant-pasted-as-name-fake",
  "Unpooled-Fake-Pw",
  "Hash-Fake-12",
  "73519",
  "86420",
];

const EXAMPLE = [
  "# Comment line",
  "DATABASE_URL=",
  "# DATABASE_URL_UNPOOLED=",
  "# MIGRATION_DATABASE_URL=",
  "ANTHROPIC_API_KEY=",
  "# ANTHROPIC_BASE_URL=",
  "# NARRATION_MODEL=",
  "OPENROUTER_API_KEY=",
  "# OPENROUTER_BASE_URL=",
  "# EVAL_TOKEN=",
  "SCREENSHOT_BASE_URL=",
  "",
].join("\n");

const SECRET_ENV = [
  "DATABASE_URL=postgresql://neondb_owner:Fake-Pg-Passw0rd@ep-cool-123-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require",
  "DATABASE_URL_UNPOOLED='postgres://neondb_owner:Unpooled-Fake-Pw@ep-cool-123.us-east-2.aws.neon.tech:5432/neondb'",
  "MIGRATION_DATABASE_URL='postgresql://owner:p@ss/w#rd?x@ep-cool-123.us-east-2.aws.neon.tech/neondb'",
  "HASH_PG_URL=postgresql://owner:Hash-Fake-12/34#tail@db.example.com/app",
  "HASH_NUM_URL=postgresql://owner:73519/86420#tail@db.example.com/app",
  "SPLIT_PG_URL=postgresql://user:12345678/x@db.example.com/app",
  'ANTHROPIC_API_KEY="sk-ant-api03-FAKEfake_secret+/=value"',
  "ANTHROPIC_BASE_URL=https://proxyuser:Fake-Proxy-Secret@proxy.example.com",
  "NARRATION_MODEL= ",
  "OPENROUTER_API_KEY=sk-or-v1-folded-fake-secret",
  "OPENROUTER_BASE_URL=https://openrouter.ai/api?key=fake-query-secret",
  "EVAL_TOKEN=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  'QUOTED_SECRET="quoted secret with spaces#and-hash"',
  "SINGLE_QUOTED='single-quoted-fake-secret'",
  "SPECIAL_CHARS='a$b`c\"d\\e!@#%^&*()'",
  "export EXPORTED_SECRET=fake-exported-secret-1",
  'PRIVATE_KEY="-----BEGIN FAKE-----\nline2secret\n-----END FAKE-----"',
  "sk-ant-pasted-as-name-fake=",
  "",
].join("\n");

function run({ env, example = EXAMPLE, mode = 0o600, worktrees = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "env-check-test-"));
  try {
    if (example != null) writeFileSync(join(root, ".env.example"), example);
    if (env != null) {
      writeFileSync(join(root, ".env"), env);
      chmodSync(join(root, ".env"), mode);
    }
    for (const [name, files] of Object.entries(worktrees)) {
      mkdirSync(join(root, ".claude", "worktrees", name), { recursive: true });
      for (const [file, content] of Object.entries(files)) writeFileSync(join(root, ".claude", "worktrees", name, file), content);
    }
    const result = spawnSync(process.execPath, [SCRIPT, "--root", root], { encoding: "utf8" });
    return { status: result.status, output: `${result.stdout}${result.stderr}`, root };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

function line(output, name) {
  return output.split("\n").find((l) => l.trimStart().startsWith(`${name} `)) ?? "";
}

test("no fake secret in any format appears in the output", () => {
  const { status, output } = run({
    env: SECRET_ENV,
    mode: 0o644,
    worktrees: { "agent-1": { ".env": SECRET_ENV, ".env.example": EXAMPLE } },
  });
  assert.equal(status, 0);
  for (const secret of SECRETS) assert.equal(output.includes(secret), false, `output leaked a fake secret (${SECRETS.indexOf(secret)})`);
  assert.equal(output.includes("sslmode"), false, "query strings are never printed");
  assert.equal(output.includes("BEGIN FAKE"), false);
});

test("URL values show only safe parts", () => {
  const { output } = run({ env: SECRET_ENV });
  assert.match(line(output, "DATABASE_URL"), /set\s+neondb_owner@ep-cool-123-pooler\.us-east-2\.aws\.neon\.tech:5432\/neondb$/);
  assert.match(line(output, "DATABASE_URL_UNPOOLED"), /set\s+neondb_owner@ep-cool-123\.us-east-2\.aws\.neon\.tech:5432\/neondb$/);
  assert.match(line(output, "MIGRATION_DATABASE_URL"), /set\s+Postgres URL, unparseable/);
  assert.match(line(output, "SPLIT_PG_URL"), /set\s+Postgres URL, unparseable/);
  assert.match(line(output, "HASH_PG_URL"), /set\s+has an unquoted '#'/);
  assert.match(line(output, "HASH_NUM_URL"), /set\s+has an unquoted '#'/);
  assert.match(line(output, "ANTHROPIC_BASE_URL"), /set\s+contains credentials$/);
  assert.match(line(output, "OPENROUTER_BASE_URL"), /set\s+openrouter\.ai$/);
  assert.match(line(output, "ANTHROPIC_API_KEY"), /set$/);
  assert.match(line(output, "EVAL_TOKEN"), /set$/);
});

test("a folded line is reported as ignored and the absorbed variable as missing", () => {
  const { output } = run({ env: SECRET_ENV });
  assert.match(line(output, "NARRATION_MODEL"), /ignored\s+absorbed the next line/);
  assert.match(line(output, "OPENROUTER_API_KEY"), /missing$/);
  assert.match(output, /Warning: A line ending in whitespace/);
});

test("names that look like pasted values are counted, not printed", () => {
  const { output } = run({ env: "sk-ant-pasted-as-name-fake=\nlower_case_name=1\nGOOD=1\n" });
  assert.equal(output.includes("sk-ant-pasted-as-name-fake"), false);
  assert.equal(output.includes("lower_case_name"), false);
  assert.match(output, /2 entries with a non-standard name/);
  assert.match(line(output, "GOOD"), /set\s+not in \.env\.example$/);
});

test("set, blank, missing and extras", () => {
  const { status, output } = run({
    example: "A=\n# B=\nC=\nE=\n#   not-a-var: postgresql://x\n",
    env: "A=1\nC=\nD=x\nNEON_BRANCH=main\n",
  });
  assert.equal(status, 0);
  assert.match(line(output, "A"), /^\s+A\s+set$/);
  assert.match(line(output, "B"), /missing\s+optional$/);
  assert.match(line(output, "C"), /blank$/);
  assert.match(line(output, "E"), /missing$/);
  assert.match(line(output, "D"), /set\s+not in \.env\.example$/);
  assert.match(line(output, "NEON_BRANCH"), /set\s+not in \.env\.example \(Neon CLI/);
  const order = ["A", "B", "C", "E", "D", "NEON_BRANCH"].map((n) => output.indexOf(line(output, n)));
  assert.deepEqual(order, [...order].sort((x, y) => x - y), ".env.example order first, then extras");
  assert.equal(output.includes("main"), false);
});

test("a missing .env is fine and lists everything as missing", () => {
  const { status, output } = run({ example: "A=\n# B=\n" });
  assert.equal(status, 0);
  assert.match(output, /No \.env found/);
  assert.match(line(output, "A"), /missing$/);
  assert.match(line(output, "B"), /missing\s+optional$/);
  assert.doesNotMatch(output, /chmod/);
});

test("a missing .env.example is fine", () => {
  const { status, output } = run({ example: null, env: "A=1\n" });
  assert.equal(status, 0);
  assert.match(output, /No \.env\.example found/);
  assert.match(line(output, "A"), /set\s+not in \.env\.example$/);
});

test("warns when .env is readable by group or others", () => {
  const loose = run({ env: "A=1\n", mode: 0o644 });
  assert.match(loose.output, /mode 644\)\. Run: chmod 600 \.env/);
  const tight = run({ env: "A=1\n", mode: 0o600 });
  assert.doesNotMatch(tight.output, /chmod/);
});

test("lists .env copies in agent worktrees by path only", () => {
  const { output, root } = run({
    env: "A=1\n",
    worktrees: { "agent-1": { ".env": "A=fake-worktree-secret\n", ".env.example": "A=\n" }, "agent-2": { ".env.local": "B=2\n", "README.md": "x" } },
  });
  assert.match(output, /\.env copies found in agent worktrees/);
  assert.ok(output.includes(join(root, ".claude", "worktrees", "agent-1", ".env")));
  assert.ok(output.includes(join(root, ".claude", "worktrees", "agent-2", ".env.local")));
  assert.equal(output.includes(join(root, ".claude", "worktrees", "agent-1", ".env.example")), false);
  assert.equal(output.includes("fake-worktree-secret"), false);
});

test("warns when DATABASE_URL and MIGRATION_DATABASE_URL point at different databases", () => {
  const app = "DATABASE_URL=postgresql://app:Fake-Pw-1@ep-a-1-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require\n";
  const same = run({ env: `${app}MIGRATION_DATABASE_URL=postgresql://owner:Fake-Pw-2@ep-a-1.us-east-2.aws.neon.tech/neondb?sslmode=require\n` });
  assert.doesNotMatch(same.output, /point at different databases/);
  const otherHost = run({ env: `${app}MIGRATION_DATABASE_URL=postgresql://owner:Fake-Pw-2@ep-b-2.us-east-2.aws.neon.tech/neondb\n` });
  assert.match(otherHost.output, /point at different databases/);
  const otherDb = run({ env: `${app}MIGRATION_DATABASE_URL=postgresql://owner:Fake-Pw-2@ep-a-1.us-east-2.aws.neon.tech/other\n` });
  assert.match(otherDb.output, /point at different databases/);
  for (const { output } of [same, otherHost, otherDb]) {
    assert.equal(output.includes("Fake-Pw-1"), false);
    assert.equal(output.includes("Fake-Pw-2"), false);
  }
});

test("a detail that would repeat part of a password is hidden", () => {
  // Password equal to the database name: the summary would contain it, so it is hidden.
  const { output } = run({ env: "DATABASE_URL=postgresql://user:secretdb@host.example.com/secretdb\n" });
  assert.match(line(output, "DATABASE_URL"), /details hidden/);
  assert.equal(output.includes("secretdb"), false);
});
