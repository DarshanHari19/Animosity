// pnpm env:check: reports which variables the repo-root .env sets, without printing values.
// Usage: node scripts/env-check.mjs [--root <dir>]   (default: the repo root)
// For each variable in .env.example and .env it prints the name and set / blank /
// missing / ignored (plus "not in .env.example" for extras). It never prints a value.
// A Postgres URL shows user@host:port/db and another *_URL value its host, but only
// when each part passes strict checks; anything doubtful prints "(hidden)" instead.
// It also warns about loose .env permissions, .env copies (worktrees, nested,
// symlinks), and database URLs that point at different databases.
// It changes nothing and exits 0 unless a file exists but can't be read.
import { readFileSync, readdirSync, statSync, lstatSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDotEnv } from "./env-file.mjs";

// Node's parser accepts almost any text before "=", so a pasted key could become a
// "name". Names print only when they look like variable names; names that are not in
// .env.example must also look like ordinary config names (see configName).
const PRINTABLE_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/;
const ACTIVE_NAME = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;
const COMMENTED_NAME = /^#\s*([A-Za-z_][A-Za-z0-9_]*)=\s*$/;
// Parts of a URL that may be printed: user and database names, and host labels.
const SAFE_PART = /^[A-Za-z0-9_.-]{1,63}$/;
const HOST_LABEL = /^[a-z0-9-]{1,63}$/;
// Length of the shortest run shared with a password that hides a detail.
const RUN = 4;
const HIDDEN = "(hidden)";
const WORKTREE_ROOT = /^(.*)[\\/]\.claude[\\/]worktrees[\\/][^\\/]+[\\/]?$/;
const SKIP_DIRS = new Set(["node_modules", ".git", ".claude", "dist", ".cache", ".local", ".pnpm-store", "coverage", "screenshots"]);
const MAX_DEPTH = 6;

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

// A name not in .env.example prints only if it looks like an ordinary config name:
// no segment that mixes letters and digits over 8+ characters and none over 16
// characters (pasted keys such as AKIA... tokens fail this).
function configName(name) {
  if (!/^[A-Z][A-Z0-9_]{0,40}$/.test(name)) return false;
  return name.split("_").every((segment) =>
    segment.length <= 16 && !(segment.length >= 8 && /[0-9]/.test(segment) && /[A-Z]/.test(segment)));
}

// Raw .env lines per variable name (a multi-line value can add lines; any name seen
// more than once gets no details).
function rawLines(content) {
  const lines = new Map();
  for (const line of content.split(/\r?\n/)) {
    const match = ACTIVE_NAME.exec(line);
    if (!match) continue;
    const list = lines.get(match[1]) ?? [];
    list.push(line.slice(match[0].length));
    lines.set(match[1], list);
  }
  return lines;
}

// How a value relates to its raw line. "hash": unquoted with "#" (the rest of the line
// is a comment). "mismatch": the parsed value isn't exactly the text on its line (text
// after a closing quote, a folded or multi-line value, a repeated name). "ok": equal.
function rawState(raw, value) {
  if (!raw || raw.length !== 1) return "mismatch";
  const rhs = raw[0].trim();
  const quote = rhs[0];
  if (quote === '"' || quote === "'" || quote === "`") {
    const close = rhs.indexOf(quote, 1);
    if (close < 0 || !/^\s*(#.*)?$/.test(rhs.slice(close + 1))) return "mismatch";
    return rhs.slice(1, close) === value ? "ok" : "mismatch";
  }
  if (rhs.includes("#")) return "hash";
  return rhs === value ? "ok" : "mismatch";
}

// Password candidate from raw text: between "://" and the LAST "@". With a ":" the
// part after the first ":" is the password; without one, all of the userinfo is
// treated as secret (it may be a password pasted without a user).
function secretOf(text) {
  const start = text.indexOf("://");
  const at = text.lastIndexOf("@");
  if (start < 0 || at < start) return null;
  const userinfo = text.slice(start + 3, at);
  const colon = userinfo.indexOf(":");
  const secret = colon < 0 ? userinfo : userinfo.slice(colon + 1);
  return secret.length >= RUN ? secret : null;
}

// True when the detail contains any run of `run` characters (case-insensitive) of the
// secret, or all of it when the secret is shorter than `run`.
function sharesRun(detail, secret, run) {
  if (!secret) return false;
  const d = detail.toLowerCase();
  const s = secret.toLowerCase();
  const n = Math.min(run, s.length);
  for (let i = 0; i + n <= s.length; i++) if (d.includes(s.slice(i, i + n))) return true;
  return false;
}

// Final safeguard: a detail is hidden when it shares a RUN-character run with its own
// line's password candidate, or a CROSS_RUN-character run (or the whole password, if
// shorter) with the password candidate of any line in .env. The longer cross-line run
// keeps ordinary overlaps (such as "pool" in a -pooler host) from hiding details.
const CROSS_RUN = 8;
function repeatsPassword(detail, ownLine, allSecrets) {
  return sharesRun(detail, secretOf(ownLine), RUN) || allSecrets.some((secret) => sharesRun(detail, secret, CROSS_RUN));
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

const safeHost = (hostname) => hostname !== "" && hostname.split(".").every((label) => HOST_LABEL.test(label));

// user@host:port/db for a Postgres URL. The user shows only with a non-empty
// password; user, host and database each show only when they pass the strict checks.
function postgresTarget(value) {
  const info = inspectUrl(value);
  if (!info || (info.scheme !== "postgres" && info.scheme !== "postgresql")) return null;
  if (info.split) return { summary: "Postgres URL, unparseable (percent-encode special characters in the password)" };
  if (!info.url) return { summary: "Postgres URL, unparseable" };
  const { username, password, hostname, port, pathname } = info.url;
  const user = info.hasUserinfo ? `${password && SAFE_PART.test(username) ? username : HIDDEN}@` : "";
  const hostOk = safeHost(hostname);
  const db = pathname.replace(/^\//, "");
  const dbOk = SAFE_PART.test(db);
  const summary = `${user}${hostOk ? hostname : HIDDEN}:${/^\d{1,5}$/.test(port) ? port : port ? HIDDEN : "5432"}/${db === "" ? "(no database)" : dbOk ? db : HIDDEN}`;
  return { summary, derived: true, comparable: hostOk && dbOk, hostname, db };
}

function describe(name, value) {
  const pg = postgresTarget(value);
  if (pg) return pg;
  if (!name.endsWith("_URL")) return null;
  const info = inspectUrl(value);
  if (!info) return { summary: "not a URL" };
  if (info.hasUserinfo) return { summary: "contains credentials" };
  if (!info.url) return { summary: "not a valid URL" };
  const { hostname, port } = info.url;
  if (!safeHost(hostname) || (port && !/^\d{1,5}$/.test(port))) return { summary: HIDDEN };
  return { summary: port ? `${hostname}:${port}` : hostname, derived: true };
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

const isEnvCopy = (name) => name === ".env" || name === ".env~" || (name.startsWith(".env.") && name !== ".env.example");

// Real env files under dir (paths only; symlinks are reported, never followed).
function findEnvFiles(dir, depth = 0, found = []) {
  if (depth > MAX_DEPTH) return found;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return found; }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) findEnvFiles(path, depth + 1, found); }
    else if ((entry.isFile() || entry.isSymbolicLink()) && isEnvCopy(entry.name)) {
      found.push(entry.isSymbolicLink() ? `${path} (symlink)` : path);
    }
  }
  return found;
}

function worktreeEnvCopies(root) {
  const roots = new Set([root]);
  const main = WORKTREE_ROOT.exec(root);
  if (main) roots.add(main[1]);
  const found = [];
  for (const base of roots) {
    const dir = join(base, ".claude", "worktrees");
    let worktrees;
    try { worktrees = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const worktree of worktrees) {
      if (worktree.isDirectory()) findEnvFiles(join(dir, worktree.name), 0, found);
    }
  }
  return [...new Set(found)].sort();
}

function main() {
  const root = parseArgs(process.argv.slice(2));
  const inWorktree = WORKTREE_ROOT.test(root);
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
  const raw = envContent == null ? new Map() : rawLines(envContent);
  // Password candidates from every raw line (including folded and multi-line text).
  const allSecrets = envContent == null ? [] : envContent.split(/\r?\n/).map(secretOf).filter(Boolean);

  const out = [];
  const warnings = [];
  out.push(`Checking ${shown(envFile)} (values are never printed)`);
  if (envContent == null) {
    out.push(inWorktree
      ? "No .env in this worktree (don't copy one here). Check the main checkout's file with: node scripts/env-check.mjs --root ../../.."
      : "No .env found. Create it with: cp .env.example .env, then fill in values.");
  }
  if (exampleContent == null) out.push(`No .env.example found at ${shown(exampleFile)}.`);

  const exampleSet = new Set(example.names.filter((name) => PRINTABLE_NAME.test(name)));
  const env = new Map();
  let nonStandard = 0;
  let unrecognized = 0;
  for (const entry of envEntries) {
    if (!PRINTABLE_NAME.test(entry.name)) nonStandard++;
    else if (!exampleSet.has(entry.name) && !configName(entry.name)) unrecognized++;
    else env.set(entry.name, entry);
  }

  const rows = [];
  const extras = [...env.keys()].filter((name) => !exampleSet.has(name)).sort();
  const targets = new Map();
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
    } else {
      status = "set";
      const state = rawState(raw.get(name), entry.value);
      if (state === "hash") {
        notes.push("has an unquoted '#' (the rest of the line is a comment); quote the value if '#' belongs to it");
      } else {
        const detail = describe(name, entry.value);
        if (detail && state === "mismatch") {
          notes.push("details hidden (the value doesn't match its line: check quotes, line breaks and duplicates)");
        } else if (detail?.derived && repeatsPassword(detail.summary, raw.get(name)[0], allSecrets)) {
          notes.push("details hidden (they would repeat part of the password)");
        } else if (detail?.summary) {
          notes.push(detail.summary);
          if (detail.comparable) targets.set(name, detail);
        }
      }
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
  if (nonStandard) warnings.push(`.env has ${nonStandard} ${nonStandard === 1 ? "entry" : "entries"} with a non-standard name (not shown; names should be UPPER_SNAKE_CASE). Open .env in an editor to fix it.`);
  if (unrecognized) warnings.push(`.env has ${unrecognized} unrecognized ${unrecognized === 1 ? "name" : "names"} hidden (not in .env.example and shaped like a pasted value). Open .env in an editor to check.`);
  if (folded) warnings.push("A line ending in whitespace makes Node's parser fold the next line into its value, so the next variable is lost.");

  if (envContent != null) {
    if (lstatSync(envFile).isSymbolicLink()) warnings.push(".env is a symlink; keep the real file in the repo root with mode 600.");
    const mode = statSync(envFile).mode & 0o777;
    if (mode & 0o077) warnings.push(`.env is accessible to group or others (mode ${mode.toString(8)}). Run: chmod 600 .env`);
  }

  // Same database = same host (ignoring Neon's -pooler suffix) and database name.
  const sameDb = (a, b) => a.hostname.replace(/^([^.]*)-pooler(?=\.|$)/, "$1") === b.hostname.replace(/^([^.]*)-pooler(?=\.|$)/, "$1") && a.db === b.db;
  const app = targets.get("DATABASE_URL");
  for (const other of ["DATABASE_URL_UNPOOLED", "MIGRATION_DATABASE_URL"]) {
    const target = targets.get(other);
    if (app && target && !sameDb(app, target)) {
      warnings.push(`DATABASE_URL and ${other} point at different databases (host or database name differs, ignoring -pooler).`);
    }
  }

  const nested = findEnvFiles(root).filter((file) => file !== envFile && file !== `${envFile} (symlink)`);
  if (nested.length) {
    warnings.push(`Other env files in this checkout (delete or move them; see docs/SECURITY.md):\n${nested.sort().map((file) => `    ${file}`).join("\n")}`);
  }
  // From inside a worktree, its own files are already listed above.
  const copies = worktreeEnvCopies(root).filter((file) => !nested.includes(file));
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
