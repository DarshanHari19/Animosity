// pnpm env:check: reports which variables the repo-root .env sets, without printing values.
// Usage: node scripts/env-check.mjs [--root <dir>]   (default: the repo root)
// For each variable in .env.example and .env it prints the name and set / blank /
// missing (plus "not in .env.example" for extras). It never prints a value: Postgres
// URLs show only user@host:port/db, other *_URL values only their host (or
// "contains credentials"). It also warns about loose .env permissions, .env copies
// in .claude/worktrees/*/, and DATABASE_URL vs MIGRATION_DATABASE_URL mismatches.
// It changes nothing and exits 0 unless the file can't be read.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDotEnv } from "./env-file.mjs";

// Names are printed only when they look like ordinary variable names. Node's
// parser accepts almost any text before "=", so a pasted key could become a "name".
const PRINTABLE_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/;
const ACTIVE_NAME = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;
const COMMENTED_NAME =/^#\s*([A-Za-z_][A-Za-z0-9_]*)=\s*$/;
const MIN_FRAGMENT = 4;

function parseArgs(argv) {
  let root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root" && argv[i + 1]) root = resolve(argv[++i]);
    else {
      console.error("Usage: node scripts/env-check.mjs [--root <dir>]");
      process.exit(2);
    }
  }
  return root;
}

function readText(file) {
  try { return readFileSync(file, "utf8"); }
  catch (error) {
    if (error?.code === "ENOENT") return null;
    console.error(`Could not read ${file} (${error?.code ?? "error"}).`);
    process.exit(1);
  }
}

function entriesOf(content, file) {
  try { return parseDotEnv(content); }
  catch { console.error(`Could not parse ${file}.`); process.exit(1); }
}

// Splits scheme://authority from the rest the way the URL parser does. An unencoded
// "/", "?" or "#" in a password ends the authority early, so part of the password
// would parse as host or port; an "@" after the authority means that happened.
function inspectUrl(value) {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)(.*)$/s.exec(value);
  if (!match) return null;
  const [, scheme, authority, rest] = match;
  const info = { scheme: scheme.toLowerCase(), hasUserinfo: authority.includes("@") || rest.includes("@"), split: rest.includes("@") };
  try { info.url = new URL(value); } catch { info.url = null; }
  return info;
}

// Raw password candidates (text between the first ":" of the userinfo and the last
// "@"), used as a last check that no detail line repeats any part of a password.
function passwordFragment(value) {
  const start = value.indexOf("://");
  const at = value.lastIndexOf("@");
  if (start < 0 || at < start) return null;
  const userinfo = value.slice(start + 3, at);
  const colon = userinfo.indexOf(":");
  const password = colon < 0 ? "" : userinfo.slice(colon + 1);
  return password.length >= MIN_FRAGMENT ? password : null;
}

function postgresTarget(value) {
  const info = inspectUrl(value);
  if (!info || (info.scheme !== "postgres" && info.scheme !== "postgresql")) return null;
  if (info.split) return { summary: "Postgres URL, unparseable (percent-encode special characters in the password)" };
  if (!info.url) return { summary: "Postgres URL, unparseable" };
  const { username, hostname, port, pathname } = info.url;
  const db = pathname.replace(/^\//, "");
  const summary = `${username ? `${username}@` : ""}${hostname || "(no host)"}:${port || "5432"}/${db || "(no database)"}`;
  return { summary, hostname: hostname.toLowerCase(), db };
}

function describe(name, value) {
  const pg = postgresTarget(value);
  if (pg) return pg.summary;
  if (!name.endsWith("_URL")) return "";
  const info = inspectUrl(value);
  if (!info) return "not a URL";
  if (info.hasUserinfo) return "contains credentials";
  if (!info.url) return "not a valid URL";
  return info.url.host || "(no host)";
}

// Names in .env.example, in file order. Commented-out "# NAME=" lines are optional.
function exampleNames(content, file) {
  const names = [];
  const optional = new Set();
  if (content == null) return { names, optional };
  const active = new Set(entriesOf(content, file).map(({ name }) => name));
  for (const line of content.split(/\r?\n/)) {
    const name = ACTIVE_NAME.exec(line)?.[1];
    if (name && active.has(name) && !names.includes(name)) { names.push(name); continue; }
    const commented = COMMENTED_NAME.exec(line.trim())?.[1];
    if (commented && !active.has(commented) && !names.includes(commented)) { names.push(commented); optional.add(commented); }
  }
  for (const name of active) if (!names.includes(name)) names.push(name);
  return { names, optional };
}

function worktreeEnvCopies(root) {
  const roots = new Set([root]);
  const main = /^(.*)[\\/]\.claude[\\/]worktrees[\\/][^\\/]+[\\/]?$/.exec(root);
  if (main) roots.add(main[1]);
  const found = [];
  for (const base of roots) {
    const dir = join(base, ".claude", "worktrees");
    let worktrees;
    try { worktrees = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const worktree of worktrees) {
      if (!worktree.isDirectory()) continue;
      let files;
      try { files = readdirSync(join(dir, worktree.name), { withFileTypes: true }); } catch { continue; }
      for (const file of files) {
        if (!file.isFile()) continue;
        if (file.name === ".env" || (file.name.startsWith(".env.") && file.name !== ".env.example")) {
          found.push(join(dir, worktree.name, file.name));
        }
      }
    }
  }
  return found.sort();
}

// Names whose raw line has an unquoted "#": Node's parser cuts the value there
// (the rest is a comment), so the value is truncated and its parts are not printed.
function hashTruncatedNames(content) {
  const names = new Set();
  for (const line of content.split(/\r?\n/)) {
    const match = ACTIVE_NAME.exec(line);
    if (!match) continue;
    const rhs = line.slice(match[0].length).trimStart();
    if (!/^["'`]/.test(rhs) && rhs.includes("#")) names.add(match[1]);
  }
  return names;
}

function main() {
  const root = parseArgs(process.argv.slice(2));
  const envFile = join(root, ".env");
  const exampleFile = join(root, ".env.example");
  const shown = (file) => {
    const path = relative(process.cwd(), file);
    return path && !path.startsWith("..") ? path : file;
  };
  const envContent = readText(envFile);
  const exampleContent = readText(exampleFile);
  const envEntries = envContent == null ? [] : entriesOf(envContent, envFile);
  const example = exampleNames(exampleContent, exampleFile);

  const out = [];
  const warnings = [];
  out.push(`Checking ${shown(envFile)} (values are never printed)`);
  if (envContent == null) out.push(`No .env found. Create it with: cp .env.example .env, then fill in values.`);
  if (exampleContent == null) out.push(`No .env.example found at ${shown(exampleFile)}.`);

  const env = new Map();
  let hiddenNames = 0;
  for (const entry of envEntries) {
    if (PRINTABLE_NAME.test(entry.name)) env.set(entry.name, entry);
    else hiddenNames++;
  }
  const truncated = envContent == null ? new Set() : hashTruncatedNames(envContent);
  const fragments = envEntries.map(({ value }) => passwordFragment(value)).filter(Boolean);
  const safeDetail = (detail) =>
    fragments.some((fragment) => detail.includes(fragment)) ? "details hidden (could not separate the password safely)" : detail;

  const rows = [];
  const exampleSet = new Set(example.names.filter((name) => PRINTABLE_NAME.test(name)));
  const extras = [...env.keys()].filter((name) => !exampleSet.has(name)).sort();
  let folded = 0;
  for (const name of [...exampleSet, ...extras]) {
    const entry = env.get(name);
    const notes = [];
    let status;
    if (!entry) {
      status = "missing";
      if (example.optional.has(name)) notes.push("optional");
    } else if (entry.folded) {
      status = "ignored";
      folded++;
      notes.push("absorbed the next line; remove trailing whitespace on its line");
    } else if (entry.value === "") {
      status = "blank";
    } else if (truncated.has(name)) {
      status = "set";
      notes.push("has an unquoted '#' (the rest of the line is a comment); quote the value if '#' belongs to it");
    } else {
      status = "set";
      const detail = describe(name, entry.value);
      if (detail) notes.push(safeDetail(detail));
    }
    if (!exampleSet.has(name)) notes.push(name.startsWith("NEON_") ? "not in .env.example (Neon CLI, not read by the app)" : "not in .env.example");
    rows.push({ name, status, notes });
  }

  const width = Math.max(0, ...rows.map((row) => row.name.length));
  out.push("");
  for (const { name, status, notes } of rows) {
    out.push(`  ${name.padEnd(width)}  ${status.padEnd(7)}${notes.length ? `  ${notes.join("; ")}` : ""}`.trimEnd());
  }
  if (rows.length === 0) out.push("  (no variables)");
  if (hiddenNames) warnings.push(`.env has ${hiddenNames} ${hiddenNames === 1 ? "entry" : "entries"} with a non-standard name (not shown; names should be UPPER_SNAKE_CASE). Open .env in an editor to fix it.`);
  if (folded) warnings.push(`A line ending in whitespace makes Node's parser fold the next line into its value, so the next variable is lost.`);

  if (envContent != null) {
    const mode = statSync(envFile).mode & 0o777;
    if (mode & 0o077) warnings.push(`.env is accessible to group or others (mode ${mode.toString(8)}). Run: chmod 600 .env`);
  }

  const migration = env.get("MIGRATION_DATABASE_URL");
  const app = env.get("DATABASE_URL");
  if (app?.value && migration?.value && !app.folded && !migration.folded) {
    const a = postgresTarget(app.value);
    const b = postgresTarget(migration.value);
    const host = (h) => h.replace(/^([^.]*)-pooler(?=\.|$)/, "$1");
    if (a?.hostname != null && b?.hostname != null && (host(a.hostname) !== host(b.hostname) || a.db !== b.db)) {
      warnings.push("DATABASE_URL and MIGRATION_DATABASE_URL point at different databases (host or database name differs, ignoring -pooler).");
    }
  }

  const copies = worktreeEnvCopies(root);
  if (copies.length) {
    warnings.push(`.env copies found in agent worktrees (delete them; see docs/SECURITY.md):\n${copies.map((file) => `    ${file}`).join("\n")}`);
  }

  if (warnings.length) {
    out.push("");
    for (const warning of warnings) out.push(`Warning: ${warning}`);
  }
  out.push("");
  out.push("Variables set in your shell override .env for pnpm scripts; this check reads only the file.");
  console.log(out.join("\n"));
}

main();
