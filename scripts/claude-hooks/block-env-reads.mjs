#!/usr/bin/env node
// Claude Code PreToolUse hook: refuse agent Bash and Grep calls that could read a
// real env file, including wildcard and obfuscated names (`cat .env*`, `cat .en?`,
// `cat .en""v`). Registered in .claude/settings.json; see docs/SECURITY.md.
//
// Protocol (https://code.claude.com/docs/en/hooks): the tool call arrives as JSON on
// stdin. Exit 0 lets it through to the normal permission flow; exit 2 blocks it and
// shows stderr to Claude as the reason. Nothing is printed on stdout.
//
// This is a guardrail, not a sandbox. It reads command text; it can't see names a
// command computes at run time, or files a program opens by itself.
//
// Plain Node with no dependencies, compatible with Node 20 (the default shell node).

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SEE = "Use `pnpm env:check` for names and set/blank/missing; see docs/SECURITY.md.";

// ---------------------------------------------------------------------------
// Env file names
//
// A real env file is `.env`, `.env.<anything>` or `.env~` (compared lowercase,
// because macOS filesystems are case-insensitive), except names ending in
// `.example`. The check is a small automaton so the glob test below can ask
// "could any name this pattern matches be a real env file?".

const PREFIX = ".env";
const EXCLUDED_SUFFIX = ".example";
const DEAD = -1;
const AT_ENV = 4; // consumed ".env" (accepting)
const AT_TILDE = 5; // consumed ".env~" (accepting, nothing may follow)
const SUFFIX_BASE = 6; // consumed ".env" + "." + more: SUFFIX_BASE + k, k = KMP state on ".example"

function kmpStep(k, c) {
  // Longest prefix of EXCLUDED_SUFFIX that is a suffix of (EXCLUDED_SUFFIX[0..k) + c).
  const s = EXCLUDED_SUFFIX.slice(0, k) + c;
  for (let len = Math.min(s.length, EXCLUDED_SUFFIX.length); len > 0; len--) {
    if (s.endsWith(EXCLUDED_SUFFIX.slice(0, len))) return len;
  }
  return 0;
}

function step(state, c) {
  if (state === DEAD) return DEAD;
  if (state < AT_ENV) return c === PREFIX[state] ? state + 1 : DEAD;
  if (state === AT_ENV) {
    if (c === "~") return AT_TILDE;
    if (c === ".") return SUFFIX_BASE + kmpStep(0, c);
    return DEAD;
  }
  if (state === AT_TILDE) return DEAD;
  return SUFFIX_BASE + kmpStep(state - SUFFIX_BASE, c);
}

function accepting(state) {
  return (
    state === AT_ENV ||
    state === AT_TILDE ||
    (state >= SUFFIX_BASE && state - SUFFIX_BASE !== EXCLUDED_SUFFIX.length)
  );
}

/** True when `name` (one path segment) is a real env file name. */
export function isEnvFileName(name) {
  let state = 0;
  for (const c of name.toLowerCase()) state = step(state, c);
  return accepting(state);
}

// ---------------------------------------------------------------------------
// Glob patterns
//
// Supports `*`, `?`, `[...]` (with `!`/`^` negation and ranges) and `{a,b}` brace
// expansion. A leading `*` follows the shell and never matches a leading dot, so
// `*` and `*.txt` stay allowed. `?` and `[...]` are treated more strictly than the
// shell and may match one, so `?env` and `[.]env` are blocked. Tools with their own
// glob rules (find -name, rg -g, grep --include) can match dotfiles with a leading
// `*`; that is a known gap (docs/SECURITY.md).

// VAR marks a parameter expansion (`$x`, `${x}`): like `*`, but it may be empty or
// start with a dot, so `$X.env` and `.e${X}nv` count.
export const VAR = "\u0002";
const GLOB_CHARS = /[*?[\]{}\u0002]/;
// Characters the automaton distinguishes, plus "z" standing for every other char.
const DISTINGUISHED = new Set([...PREFIX, "~", ...EXCLUDED_SUFFIX]);
const OTHER = "z"; // not in DISTINGUISHED, so the automaton treats it like any other char
const ALPHABET = [...DISTINGUISHED, OTHER];
const MAX_EXPANSIONS = 256;

/** Brace-expand like bash: `.{env,x}` -> [".env", ".x"]. Returns null if too large. */
export function expandBraces(pattern) {
  let results = [pattern];
  for (let rounds = 0; rounds < 32; rounds++) {
    const next = [];
    let changed = false;
    for (const p of results) {
      const group = findBraceGroup(p);
      if (!group) {
        next.push(p);
        continue;
      }
      changed = true;
      const { start, end, parts } = group;
      for (const part of parts) next.push(p.slice(0, start) + part + p.slice(end + 1));
      if (next.length > MAX_EXPANSIONS) return null;
    }
    results = next;
    if (!changed) return results;
  }
  return null;
}

// First `{...}` group. With a top-level comma it splits into alternatives; without
// one (`{x}`, `{1..3}`) it is kept literally and also replaced by `*`, which covers
// bash sequence expansion conservatively.
function findBraceGroup(p) {
  // One pass with a stack (linear time); keep the matched group that opens first.
  const stack = [];
  let best = null;
  for (let i = 0; i < p.length; i++) {
    if (p[i] === "{") stack.push({ start: i, commas: [] });
    else if (p[i] === "," && stack.length > 0) stack[stack.length - 1].commas.push(i);
    else if (p[i] === "}" && stack.length > 0) {
      const frame = stack.pop();
      if (best === null || frame.start < best.start) best = { ...frame, end: i };
    }
  }
  if (best === null) return null;
  const { start, end, commas } = best;
  if (commas.length === 0) return { start, end, parts: ["\u0000" + p.slice(start + 1, end) + "\u0001", "*"] };
  const parts = [];
  let from = start + 1;
  for (const c of commas) {
    parts.push(p.slice(from, c));
    from = c + 1;
  }
  parts.push(p.slice(from, end));
  return { start, end, parts };
}

// Tokens: { kind: "lit", c } | { kind: "any" } | { kind: "star", dot } | { kind: "class", test, items, negated }
function parseGlob(pattern) {
  const tokens = [];
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\u0000" || c === "\u0001") {
      // Markers around a literal `{...}` kept by findBraceGroup.
      tokens.push({ kind: "lit", c: c === "\u0000" ? "{" : "}" });
    } else if (c === "*") tokens.push({ kind: "star", dot: false });
    else if (c === VAR) tokens.push({ kind: "star", dot: true });
    else if (c === "?") tokens.push({ kind: "any" });
    else if (c === "[") {
      const cls = parseClass(pattern, i);
      if (cls) {
        tokens.push({ kind: "class", test: cls.test, items: cls.items, negated: cls.negated });
        i = cls.end;
      } else tokens.push({ kind: "lit", c });
    } else tokens.push({ kind: "lit", c });
  }
  return tokens;
}

function parseClass(pattern, open) {
  let i = open + 1;
  let negated = false;
  if (pattern[i] === "!" || pattern[i] === "^") {
    negated = true;
    i++;
  }
  const items = [];
  let first = true;
  for (; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "]" && !first) {
      const test = (ch) => {
        const hit = items.some(([lo, hi]) => ch >= lo && ch <= hi);
        return negated ? !hit : hit;
      };
      return { end: i, test, items, negated };
    }
    first = false;
    if (pattern[i + 1] === "-" && pattern[i + 2] !== undefined && pattern[i + 2] !== "]") {
      items.push([c, pattern[i + 2]]);
      i += 2;
    } else items.push([c, c]);
  }
  return null; // unterminated: `[` is literal
}

// Representative characters a token can stand for.
function tokenChars(token) {
  if (token.kind === "lit") return [token.c];
  if (token.kind === "any" || token.kind === "star") return ALPHABET;
  const chars = ALPHABET.filter((c) => c !== OTHER && token.test(c));
  // OTHER stands for every character outside the distinguished set: include it if
  // the class contains any such character.
  if (classHasOther(token)) chars.push(OTHER);
  return chars;
}

function classHasOther({ items, negated }) {
  if (negated) return true; // a negated class always admits some other character
  return items.some(([lo, hi]) => {
    const from = lo.codePointAt(0);
    const to = hi.codePointAt(0);
    if (to - from > 64) return true;
    for (let cp = from; cp <= to; cp++) {
      if (!DISTINGUISHED.has(String.fromCodePoint(cp))) return true;
    }
    return false;
  });
}

/** True when some name matched by glob `pattern` (no braces) is a real env file. */
function globCouldMatchEnv(pattern) {
  const tokens = parseGlob(pattern.toLowerCase());
  // A leading `*` never matches a leading dot in bash or zsh (without dotglob), and
  // every env file name starts with one.
  if (tokens[0]?.kind === "star" && !tokens[0].dot) return false;
  // Breadth-first search over (token index, automaton state).
  const seen = new Set();
  const queue = [[0, 0]];
  while (queue.length > 0) {
    const [i, state] = queue.pop();
    const key = i * 64 + state;
    if (seen.has(key) || state === DEAD) continue;
    seen.add(key);
    if (i === tokens.length) {
      if (accepting(state)) return true;
      continue;
    }
    const token = tokens[i];
    if (token.kind === "star") {
      queue.push([i + 1, state]); // empty match
      for (const c of ALPHABET) queue.push([i, step(state, c)]);
      continue;
    }
    for (const c of tokenChars(token)) queue.push([i + 1, step(state, c)]);
  }
  return false;
}

/** Rule name if this path segment is, or as a pattern could match, a real env file. */
export function segmentRule(segment) {
  const expanded = segment.includes("{") ? expandBraces(segment) : [segment];
  if (expanded === null) return "env-glob"; // too large to check: refuse
  for (const raw of expanded) {
    // Commas also separate names (`--files a,.env`), once braces are expanded.
    for (const p of raw.split(",")) {
      // Empty, or only stars and expansions (`*`, `$f`): nothing to check.
      if (/^[*\u0002]*$/.test(p)) continue;
      if (!GLOB_CHARS.test(p)) {
        if (isEnvFileName(p.replace(/\u0000/g, "{").replace(/\u0001/g, "}"))) return "env-name";
      } else if (globCouldMatchEnv(p)) return "env-glob";
    }
  }
  return null;
}

/**
 * Split a word or path into segments on `/ = : @`. Stray quote characters and
 * backslashes are dropped first, so a tool that unescapes its own arguments
 * (`--include=\.env`) is still seen.
 */
export function segments(word) {
  return word
    .replace(/["'\\]/g, "")
    .split(/[/=:@]/)
    .filter((s) => s !== "");
}

// ---------------------------------------------------------------------------
// Shell words
//
// Not a full shell parser: it only needs to recover the text a command would see
// as file names. Quotes are removed (`.en""v`, `'.e'nv` and `.e\nv` become `.env`),
// `$'...'` escapes are decoded, a parameter expansion (`$x`, `${x}`) becomes VAR,
// and words break on whitespace and the operators `; & | ( ) < >`, `$(` and
// backticks, inside quotes as well, so `"$(cat .env)"` is still seen.

const BREAK = new Set([" ", "\t", "\n", "\r", ";", "&", "|", "(", ")", "<", ">", "`"]);

function decodeAnsiC(body) {
  return body.replace(
    /\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|[0-7]{1,3}|c.|.)/gs,
    (_, e) => {
      const simple = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v" };
      if (e[0] === "x" || e[0] === "u" || e[0] === "U") {
        try {
          return String.fromCodePoint(parseInt(e.slice(1), 16));
        } catch {
          return "";
        }
      }
      if (/^[0-7]+$/.test(e)) return String.fromCharCode(parseInt(e, 8));
      if (e[0] === "c") return String.fromCharCode(e.charCodeAt(1) & 31);
      return simple[e] ?? e;
    },
  );
}

export function shellWords(command) {
  const words = [];
  let word = "";
  let mode = "none"; // none | single | double
  const flush = () => {
    if (word !== "") words.push(word);
    word = "";
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (mode === "single") {
      if (c === "'") mode = "none";
      else if (BREAK.has(c)) flush();
      else word += c;
      continue;
    }
    if (c === "\\") {
      const n = command[i + 1];
      i++;
      if (n === undefined || n === "\n") continue;
      if (mode === "double" && !'$`"\\'.includes(n)) word += "\\";
      word += n;
      continue;
    }
    if (c === '"') {
      mode = mode === "double" ? "none" : "double";
      continue;
    }
    if (c === "'" && mode === "none") {
      mode = "single";
      continue;
    }
    if (c === "$") {
      const n = command[i + 1];
      if (n === "'" && mode === "none") {
        // $'...': ANSI-C quoting. Find the closing quote, honoring \' escapes.
        let j = i + 2;
        while (j < command.length && command[j] !== "'") j += command[j] === "\\" ? 2 : 1;
        for (const ch of decodeAnsiC(command.slice(i + 2, j))) {
          if (BREAK.has(ch)) flush();
          else word += ch;
        }
        i = j;
        continue;
      }
      if (n === '"' && mode === "none") {
        mode = "double";
        i++;
        continue;
      }
      if (n === "(") {
        flush();
        continue;
      }
      if (n === "{") {
        let depth = 0;
        let j = i + 1;
        for (; j < command.length; j++) {
          if (command[j] === "{") depth++;
          else if (command[j] === "}" && --depth === 0) break;
        }
        word += VAR;
        i = j;
        continue;
      }
      const name = /^([A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])/.exec(command.slice(i + 1));
      if (name) {
        word += VAR;
        i += name[0].length;
        continue;
      }
      word += c;
      continue;
    }
    if (BREAK.has(c)) flush();
    else word += c;
  }
  flush();
  return words;
}

// ---------------------------------------------------------------------------
// Allowlist: whole-command matches only, so `pnpm env:check && cat .env*` is not
// allowed. These are the sanctioned commands from docs/SECURITY.md and CLAUDE.md.

const SAFE_PATH = "[A-Za-z0-9._~/-]+";
const ABS_ROOT = "(/[A-Za-z0-9._/-]*[A-Za-z0-9._-])";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Optional `export PATH=<dir>:$PATH && ` (or `; `) prefix, which agents need when the
// default shell node has no pnpm.
const PATH_PREFIX = `(?:export PATH=${SAFE_PATH}:\\$PATH(?: && |; ))?`;
const oneLiner = (importPath, envPath) =>
  "node --input-type=module -e '" +
  esc("const {loadDotEnv}=await import(\"") +
  importPath +
  esc("\"); loadDotEnv(\"") +
  envPath +
  esc(
    "\"); const {spawnSync}=await import(\"node:child_process\"); process.exit(spawnSync(\"pnpm\",[\"test\"],{stdio:\"inherit\"}).status??1)'",
  );

const ALLOWLIST = [
  // loadDotEnv test one-liner, relative form (from a worktree root).
  new RegExp(`^${PATH_PREFIX}${oneLiner(esc("./scripts/env-file.mjs"), "(?:\\.\\./)+\\.env")}$`),
  // loadDotEnv test one-liner, absolute form (same root for the loader and the file).
  new RegExp(`^${PATH_PREFIX}${oneLiner(`${ABS_ROOT}/scripts/env-file\\.mjs`, "\\1/\\.env")}$`),
  new RegExp(`^${PATH_PREFIX}pnpm env:check$`),
  new RegExp(`^${PATH_PREFIX}node scripts/env-check\\.mjs(?: --root ${SAFE_PATH})?$`),
];

export function isAllowlisted(command) {
  const c = command.trim();
  return ALLOWLIST.some((re) => re.test(c));
}

// ---------------------------------------------------------------------------
// Decisions

/** Returns null to allow, or a short reason (never containing the command). */
export function decide(input) {
  const tool = input?.tool_name;
  const toolInput = input?.tool_input ?? {};
  // A Bash matcher also receives Monitor commands, as Bash calls.
  if (tool === "Bash") {
    const command = typeof toolInput.command === "string" ? toolInput.command : "";
    if (isAllowlisted(command)) return null;
    for (const word of shellWords(command)) {
      for (const seg of segments(word)) {
        const rule = segmentRule(seg);
        if (rule === "env-name") return `Blocked (env-name): this command names a real env file. ${SEE}`;
        if (rule === "env-glob") {
          return `Blocked (env-glob): a wildcard or brace pattern in this command could match a real env file. ${SEE}`;
        }
      }
    }
    return null;
  }
  if (tool === "Grep") {
    for (const field of ["path", "glob"]) {
      const value = toolInput[field];
      if (typeof value !== "string") continue;
      for (const seg of segments(value)) {
        const rule = segmentRule(seg);
        if (rule) return `Blocked (${rule}): this Grep ${field} could match a real env file. ${SEE}`;
      }
    }
    return null;
  }
  return null;
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (d) => chunks.push(d));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}

async function main() {
  let raw = "";
  try {
    raw = await readStdin();
    const reason = decide(JSON.parse(raw));
    if (reason) {
      process.stderr.write(`env-read hook: ${reason}\n`);
      process.exitCode = 2;
    }
  } catch {
    // Fail closed only when the call might be about env files; otherwise let it
    // through so a hook bug doesn't stop every command. Never echo the input.
    if (/env/i.test(raw)) {
      process.stderr.write(
        `env-read hook: Blocked (hook-error): could not check this tool call and it mentions env. ${SEE}\n`,
      );
      process.exitCode = 2;
    } else {
      process.stderr.write("env-read hook: could not parse the tool call; allowed.\n");
    }
  }
}

const isMain = (() => {
  try {
    return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isMain) await main();
