import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

// Review follow-up: leak paths found in review. Each asserts that no run of 4 or more
// characters from a planted fake secret appears in stdout+stderr (case-insensitive).
function assertNoRun(output, secret) {
  const text = output.toLowerCase();
  const s = secret.toLowerCase();
  for (let i = 0; i + 4 <= s.length; i++) {
    assert.equal(text.includes(s.slice(i, i + 4)), false, `output repeats part of fake secret #${i}`);
  }
}

function runAt(setup) {
  const root = mkdtempSync(join(tmpdir(), "env-check-test-"));
  try {
    const target = setup(root) ?? root;
    const result = spawnSync(process.execPath, [SCRIPT, "--root", target], { encoding: "utf8" });
    return { status: result.status, output: `${result.stdout}${result.stderr}`, root };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test("text after a closing quote hides URL details", () => {
  const { status, output } = run({
    env: [
      'DATABASE_URL="postgresql://owner:4321"xyzHunter@db.example.com/app"',
      'ANTHROPIC_BASE_URL="https://hunter2secret.example"@proxy.example.com"',
      "",
    ].join("\n"),
  });
  assert.equal(status, 0);
  assertNoRun(output, '4321"xyzHunter');
  assertNoRun(output, "hunter2secret");
  assert.match(line(output, "DATABASE_URL"), /set\s+details hidden/);
  assert.match(line(output, "ANTHROPIC_BASE_URL"), /set\s+details hidden/);
});

test("a bare URL line absorbed by a folded line shows no details, with or without '#'", () => {
  const { status, output } = run({
    env: [
      "NARRATION_MODEL= ",
      "postgresql://fqzuser:Fq7Qx9Pw@db.example.com/app",
      "LOG_LEVEL= ",
      "postgresql://u:Hx5#Kd2Lm@db.example.com/app",
      "",
    ].join("\n"),
  });
  assert.equal(status, 0);
  assertNoRun(output, "Fq7Qx9Pw");
  assertNoRun(output, "Hx5#Kd2Lm");
  assert.doesNotMatch(output, /db\.example\.com/);
});

test("userinfo without a password, or with an empty one, never prints as the user", () => {
  const { status, output } = run({
    env: [
      "DATABASE_URL=postgresql://neondb_owner@npgSECRETa1@ep-x.neon.tech/neondb",
      "DATABASE_URL_UNPOOLED=postgresql://npgSECRETb2@host.example.com/db",
      "MIGRATION_DATABASE_URL=postgresql://npgSECRETc3:@host.example.com/db",
      "OTHER_PG_URL=postgresql://u:pw12345@h.example.com/db;password=SECRETd4",
      "",
    ].join("\n"),
  });
  assert.equal(status, 0);
  for (const secret of ["npgSECRETa1", "npgSECRETb2", "npgSECRETc3", "SECRETd4", "pw12345"]) assertNoRun(output, secret);
  assert.match(line(output, "DATABASE_URL_UNPOOLED"), /set\s+\(hidden\)@host\.example\.com:5432\/db$/);
  assert.match(line(output, "MIGRATION_DATABASE_URL"), /set\s+\(hidden\)@host\.example\.com:5432\/db/);
  assert.match(line(output, "OTHER_PG_URL"), /set\s+u@h\.example\.com:5432\/\(hidden\)/);
});

test("hosts of other *_URL values print only when every label looks normal", () => {
  const { output } = run({
    env: [
      "ANTHROPIC_BASE_URL=https://Hk8_Zp3Wq.example.com",
      "EVAL_BASE_URL=http://localhost:8080",
      "PUBLIC_BASE_URL=https://[::1]:3000",
      "",
    ].join("\n"),
  });
  assertNoRun(output, "Hk8_Zp3Wq");
  assert.match(line(output, "ANTHROPIC_BASE_URL"), /set\s+\(hidden\)$/);
  assert.match(line(output, "EVAL_BASE_URL"), /set\s+localhost:8080/);
  assert.match(line(output, "PUBLIC_BASE_URL"), /set\s+\(hidden\)/);
});

test("an all-caps token pasted as a name is counted, not printed", () => {
  const { output } = run({ env: "AKIASECRETG7XYZ0123=x\nGHQZWXVBNMLKJHGFDSAPOIUYTR=y\nNEON_BRANCH_ID=z\n" });
  assertNoRun(output, "AKIASECRETG7XYZ0123");
  assertNoRun(output, "GHQZWXVBNMLKJHGFDSAPOIUYTR");
  assert.match(output, /2 unrecognized names hidden/);
  assert.match(line(output, "NEON_BRANCH_ID"), /set\s+not in \.env\.example/);
});

test("in a worktree without .env it points at the main checkout, not cp", () => {
  const { status, output } = runAt((root) => {
    const worktree = join(root, ".claude", "worktrees", "agent-z");
    mkdirSync(worktree, { recursive: true });
    writeFileSync(join(worktree, ".env.example"), "A=\n");
    return worktree;
  });
  assert.equal(status, 0);
  assert.match(output, /node scripts\/env-check\.mjs --root \.\.\/\.\.\/\.\./);
  assert.doesNotMatch(output, /cp \.env\.example/);
});

test("reports symlinked and nested env files by path only", () => {
  const { output, root } = runAt((root) => {
    writeFileSync(join(root, ".env.example"), "A=\n");
    writeFileSync(join(root, "real-env"), "A=Lk4Vb8Nq2\n");
    chmodSync(join(root, "real-env"), 0o600);
    symlinkSync(join(root, "real-env"), join(root, ".env"));
    mkdirSync(join(root, "artifacts", "api"), { recursive: true });
    writeFileSync(join(root, "artifacts", "api", ".env"), "B=Rt6Yh3Jc9\n");
    writeFileSync(join(root, "artifacts", "api", ".env.example"), "B=\n");
    mkdirSync(join(root, "node_modules", "pkg"), { recursive: true });
    writeFileSync(join(root, "node_modules", "pkg", ".env"), "C=1\n");
    const worktree = join(root, ".claude", "worktrees", "agent-s");
    mkdirSync(join(worktree, "lib"), { recursive: true });
    symlinkSync(join(root, "real-env"), join(worktree, ".env"));
    writeFileSync(join(worktree, "lib", ".env.local"), "D=1\n");
  });
  assertNoRun(output, "Lk4Vb8Nq2");
  assertNoRun(output, "Rt6Yh3Jc9");
  assert.match(output, /\.env is a symlink/);
  assert.ok(output.includes(join(root, "artifacts", "api", ".env")));
  assert.equal(output.includes(join(root, "artifacts", "api", ".env.example")), false);
  assert.equal(output.includes(join(root, "node_modules")), false);
  assert.ok(output.includes(`${join(root, ".claude", "worktrees", "agent-s", ".env")} (symlink)`));
  assert.ok(output.includes(join(root, ".claude", "worktrees", "agent-s", "lib", ".env.local")));
});

test("warns when DATABASE_URL_UNPOOLED points at a different database, without printing passwords", () => {
  const app = "DATABASE_URL=postgresql://app:Qm3Tz8Wd1@ep-a-1-pooler.us-east-2.aws.neon.tech/neondb\n";
  const twin = run({ env: `${app}DATABASE_URL_UNPOOLED=postgresql://app:Qm3Tz8Wd1@ep-a-1.us-east-2.aws.neon.tech/neondb\n` });
  assert.doesNotMatch(twin.output, /point at different databases/);
  const other = run({ env: `${app}DATABASE_URL_UNPOOLED=postgresql://app:Vc7Ns2Kp5@ep-b-2.us-east-2.aws.neon.tech/neondb\n` });
  assert.match(other.output, /DATABASE_URL and DATABASE_URL_UNPOOLED point at different databases/);
  for (const { output } of [twin, other]) {
    assertNoRun(output, "Qm3Tz8Wd1");
    assertNoRun(output, "Vc7Ns2Kp5");
  }
});

test("another variable's host that repeats DATABASE_URL's password is hidden", () => {
  const { output } = run({
    env: [
      "DATABASE_URL=postgresql://app:npgcrossm13@ep-a-1-pooler.us-east-2.aws.neon.tech/neondb",
      "X_URL=https://npgcrossm13.example.com",
      "",
    ].join("\n"),
  });
  assertNoRun(output, "npgcrossm13");
  assert.match(line(output, "X_URL"), /set\s+details hidden/);
  assert.match(line(output, "DATABASE_URL"), /set\s+app@ep-a-1-pooler\.us-east-2\.aws\.neon\.tech:5432\/neondb$/);
});

test("another variable's database name that equals DATABASE_URL's password is hidden", () => {
  const { output } = run({
    env: [
      "DATABASE_URL=postgresql://app:Wy6Gd4Mr8@ep-a-1-pooler.us-east-2.aws.neon.tech/neondb",
      "DATABASE_URL_UNPOOLED=postgresql://app:Pz2Hc9Lv5@ep-a-1.us-east-2.aws.neon.tech/Wy6Gd4Mr8",
      "",
    ].join("\n"),
  });
  assertNoRun(output, "Wy6Gd4Mr8");
  assertNoRun(output, "Pz2Hc9Lv5");
  assert.match(line(output, "DATABASE_URL_UNPOOLED"), /set\s+details hidden/);
});

test("a normal pooler host still prints when another variable's password contains \"pool\"", () => {
  const { output } = run({
    env: [
      "DATABASE_URL=postgresql://app:Kq3Rz5Nx7@ep-a-1-pooler.us-east-2.aws.neon.tech/neondb",
      "DATABASE_URL_UNPOOLED=postgresql://app:Unpooled-Fake-Pw@ep-a-1.us-east-2.aws.neon.tech/neondb",
      "",
    ].join("\n"),
  });
  assert.match(line(output, "DATABASE_URL"), /set\s+app@ep-a-1-pooler\.us-east-2\.aws\.neon\.tech:5432\/neondb$/);
  assert.match(line(output, "DATABASE_URL_UNPOOLED"), /set\s+app@ep-a-1\.us-east-2\.aws\.neon\.tech:5432\/neondb$/);
  assert.equal(output.includes("Kq3Rz5Nx7"), false);
  assert.equal(output.includes("Unpooled-Fake-Pw"), false);
});

test("from a worktree, each env file is listed once", () => {
  const { output, root } = runAt((root) => {
    const worktree = join(root, ".claude", "worktrees", "agent-d");
    mkdirSync(join(worktree, "lib"), { recursive: true });
    writeFileSync(join(worktree, ".env.example"), "A=\n");
    writeFileSync(join(worktree, ".env"), "A=1\n");
    writeFileSync(join(worktree, "lib", ".env.local"), "B=1\n");
    return worktree;
  });
  const warnings = output.slice(output.indexOf("Warning:"));
  for (const file of [join(root, ".claude", "worktrees", "agent-d", "lib", ".env.local"), join(root, ".claude", "worktrees", "agent-d", ".env")]) {
    assert.equal(warnings.split(`${file}\n`).length - 1, 1, "each path is listed exactly once");
  }
});
