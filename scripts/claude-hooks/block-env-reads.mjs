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
// command computes at run time, or files a program opens by itself. When the text
// is ambiguous it blocks: these are agent commands, and every false positive has a
// documented workaround.
//
// Plain Node with no dependencies, compatible with Node 20 (the default shell node).

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SEE = "Use `pnpm env:check` for names and set/blank/missing; see docs/SECURITY.md.";

// ---------------------------------------------------------------------------
// Work budget
//
// Every loop below spends from one budget, proportional to the input size, so a
// pathological command (50k unclosed `[`, deeply nested `$(`) can't stall the hook.
// Running out blocks the call ("too-complex").

class TooComplex extends Error {}
let budget = Infinity; // unlimited outside decide(), e.g. in unit tests
function spend(n = 1) {
  budget -= n;
  if (budget < 0) throw new TooComplex();
}
const resetBudget = (size) => {
  budget = 64 * size + 200_000;
};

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

// Common real env file names. Used only where a leading `*` may match a leading dot
// (ripgrep globs, zsh globdots / bash dotglob): checking those against every
// possible `.env.<anything>` would refuse `*.ts`, so they are checked against this
// list instead.
const COMMON_ENV_NAMES = [
  ".env", ".env~", ".env.local", ".env.dev", ".env.dev.local", ".env.development",
  ".env.development.local", ".env.prod", ".env.prod.local", ".env.production",
  ".env.production.local", ".env.staging", ".env.staging.local", ".env.test",
  ".env.test.local", ".env.preview", ".env.ci", ".env.docker", ".env.neon",
  ".env.railway", ".env.vault", ".env.keys", ".env.secret", ".env.secrets", ".env.bak",
  ".env.backup", ".env.old", ".env.orig", ".env.save", ".env.tmp", ".env.copy", ".env.swp",
];

// ---------------------------------------------------------------------------
// Glob patterns
//
// Supports `*`, `?`, `[...]` (with `!`/`^` negation, ranges, `\` escapes and
// `[:class:]`, `[=c=]`, `[.c.]`, all treated as "any character") and `{a,b}` brace
// expansion. Matching is case-insensitive per character. `?` and `[...]` may match
// a leading dot (stricter than the shell, so `?env` is refused). A leading `*`:
// - shell mode: never matches a leading dot, as in bash and zsh by default, so `*`,
//   `*.md` and `*env*` pass;
// - dot mode (Grep/ripgrep, or a command that turns on globdots, dotglob or
//   extended globbing): may match one, so a stars-only pattern is refused and the
//   rest are checked against COMMON_ENV_NAMES.

// VAR marks a value the hook can't see (`$x`, `${x}`, `$(...)`, a zsh `(...)`
// group): like `*`, but it may be empty or start with a dot.
export const VAR = "\u0002";
const LIT_OPEN = "\u0000"; // literal `{` kept by brace expansion
const LIT_CLOSE = "\u0001"; // literal `}`
const GLOB_CHARS = /[*?[\]{}\u0002]/;
const DISTINGUISHED = new Set([...PREFIX, "~", ...EXCLUDED_SUFFIX]);
const OTHER = "z"; // not in DISTINGUISHED: stands for every other character
const ALPHABET = [...DISTINGUISHED, OTHER];
const MAX_EXPANSIONS = 256;

/**
 * Parse a bracket expression opening at `open`. Returns { end, test, any, items,
 * negated } or null when it doesn't close (then `[` is a literal).
 */
function parseClass(pattern, open, lastClose = pattern.lastIndexOf("]")) {
  let i = open + 1;
  let negated = false;
  if (pattern[i] === "!" || pattern[i] === "^") {
    negated = true;
    i++;
  }
  if (i + 1 > lastClose) return null; // no `]` left that could close it
  const items = [];
  let any = false;
  let first = true;
  for (; i < pattern.length; i++) {
    spend();
    const c = pattern[i];
    if (c === "]" && !first) {
      const test = (ch) => {
        if (any) return true;
        const hit = items.some(([lo, hi]) => ch >= lo && ch <= hi);
        return negated ? !hit : hit;
      };
      return { end: i, test, any, items, negated };
    }
    first = false;
    if (c === "[" && (pattern[i + 1] === ":" || pattern[i + 1] === "=" || pattern[i + 1] === ".")) {
      const term = pattern.indexOf(pattern[i + 1] + "]", i + 2);
      spend(term === -1 ? pattern.length - i : term - i);
      if (term !== -1) {
        any = true;
        i = term + 1;
        continue;
      }
    }
    if (c === "\\") {
      // A backslash left in a word was quoted, so it is a literal member (bash reads
      // `.e[!\\]v`). Count the next character as a member too, in case a tool treats
      // the backslash as an escape, but don't consume it: `]` still closes.
      items.push([c, c]);
      if (i + 1 < pattern.length) items.push([pattern[i + 1], pattern[i + 1]]);
      continue;
    }
    if (pattern[i + 1] === "-" && pattern[i + 2] !== undefined && pattern[i + 2] !== "]") {
      items.push([c, pattern[i + 2]]);
      i += 2;
    } else items.push([c, c]);
  }
  return null;
}

/** Split on any of `seps` outside bracket expressions. Optionally drop `"`, `'`, `\` there. */
function splitOutside(text, seps, dropQuotes) {
  const out = [];
  let cur = "";
  const lastClose = text.lastIndexOf("]");
  for (let i = 0; i < text.length; i++) {
    spend();
    const c = text[i];
    if (c === "[") {
      const cls = parseClass(text, i, lastClose);
      if (cls) {
        cur += text.slice(i, cls.end + 1);
        i = cls.end;
        continue;
      }
    }
    if (seps.includes(c)) {
      out.push(cur);
      cur = "";
    } else if (!(dropQuotes && (c === '"' || c === "'" || c === "\\"))) cur += c;
  }
  out.push(cur);
  return out;
}

/** Split a word into path-like segments on `/ = : @`, keeping `[...]` intact. */
export function segments(word) {
  return splitOutside(word, "/=:@", true).filter((s) => s !== "");
}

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

// First `{...}` group outside bracket expressions. With a top-level comma it splits
// into alternatives; without one (`{x}`, `{1..3}`) it is kept literally and also
// replaced by `*`, which covers bash sequence expansion conservatively.
function findBraceGroup(p) {
  const stack = [];
  let best = null;
  const lastClose = p.lastIndexOf("]");
  for (let i = 0; i < p.length; i++) {
    spend();
    const c = p[i];
    if (c === "[") {
      const cls = parseClass(p, i, lastClose);
      if (cls) {
        i = cls.end;
        continue;
      }
    }
    if (c === "{") stack.push({ start: i, commas: [] });
    else if (c === "," && stack.length > 0) stack[stack.length - 1].commas.push(i);
    else if (c === "}" && stack.length > 0) {
      const frame = stack.pop();
      if (best === null || frame.start < best.start) best = { ...frame, end: i };
    }
  }
  if (best === null) return null;
  const { start, end, commas } = best;
  if (commas.length === 0) {
    return { start, end, parts: [LIT_OPEN + p.slice(start + 1, end) + LIT_CLOSE, "*"] };
  }
  const parts = [];
  let from = start + 1;
  for (const c of commas) {
    parts.push(p.slice(from, c));
    from = c + 1;
  }
  parts.push(p.slice(from, end));
  return { start, end, parts };
}

// Tokens: { kind: "lit", c } | { kind: "any" } | { kind: "star", dot } | class token
function parseGlob(pattern) {
  const tokens = [];
  const lastClose = pattern.lastIndexOf("]");
  for (let i = 0; i < pattern.length; i++) {
    spend();
    const c = pattern[i];
    if (c === LIT_OPEN) tokens.push({ kind: "lit", c: "{" });
    else if (c === LIT_CLOSE) tokens.push({ kind: "lit", c: "}" });
    else if (c === "*") tokens.push({ kind: "star", dot: false });
    else if (c === VAR) tokens.push({ kind: "star", dot: true });
    else if (c === "?") tokens.push({ kind: "any" });
    else if (c === "[") {
      const cls = parseClass(pattern, i, lastClose);
      if (cls) {
        tokens.push({ kind: "class", ...cls });
        i = cls.end;
      } else tokens.push({ kind: "lit", c });
    } else tokens.push({ kind: "lit", c });
  }
  return tokens;
}

const classMatches = (token, ch) => token.test(ch) || token.test(ch.toUpperCase());

function classHasOther({ items, negated, any }) {
  if (negated || any) return true;
  return items.some(([lo, hi]) => {
    const from = lo.codePointAt(0);
    const to = hi.codePointAt(0);
    if (to - from > 64) return true;
    for (let cp = from; cp <= to; cp++) {
      if (!DISTINGUISHED.has(String.fromCodePoint(cp).toLowerCase())) return true;
    }
    return false;
  });
}

// Lowercase representative characters a token can stand for.
function tokenChars(token) {
  if (token.kind === "lit") return [token.c.toLowerCase()];
  if (token.kind === "any" || token.kind === "star") return ALPHABET;
  const chars = ALPHABET.filter((c) => c !== OTHER && classMatches(token, c));
  if (classHasOther(token)) chars.push(OTHER);
  return chars;
}

// Search over (token index, automaton state): can the tokens spell a real env name?
function tokensCouldMatchEnv(tokens) {
  spend(tokens.length * 16);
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

// Does the token list match this exact (lowercase) name?
function tokensMatchName(tokens, name) {
  let positions = new Set([0]);
  for (const token of tokens) {
    spend(name.length);
    const next = new Set();
    if (token.kind === "star") {
      const min = Math.min(...positions);
      for (let p = min; p <= name.length; p++) next.add(p);
    } else {
      for (const p of positions) {
        if (p >= name.length) continue;
        const ch = name[p];
        const ok =
          token.kind === "any" ||
          (token.kind === "lit" && token.c.toLowerCase() === ch) ||
          (token.kind === "class" && classMatches(token, ch));
        if (ok) next.add(p + 1);
      }
    }
    positions = next;
    if (positions.size === 0) return false;
  }
  return positions.has(name.length);
}

/** True when some name matched by glob `pattern` (braces expanded) is a real env file. */
function globCouldMatchEnv(pattern, mode) {
  const tokens = parseGlob(pattern);
  if (tokens[0]?.kind === "star") {
    // A leading `*` matches no dotfile in shell mode. A leading `*` in dot mode, or a
    // leading unknown value (`$X.local`), is checked against the common names, so
    // `$f.txt` and awk's `$1}` pass while `$X.env` and `$X.local` don't.
    if (!tokens[0].dot && !mode.dotStar) return false;
    return COMMON_ENV_NAMES.some((n) => tokensMatchName(tokens, n));
  }
  return tokensCouldMatchEnv(tokens);
}

/** Rule name if this path segment is, or as a pattern could match, a real env file. */
export function segmentRule(segment, mode = SHELL_MODE) {
  let seg = segment;
  if (mode.extended) {
    // zsh extendedglob: `^` negates, `#` repeats, `~` excludes. Refuse negation;
    // treat the others as "anything".
    if (seg.includes("^")) return "env-glob";
    seg = seg.replace(/[#~]/g, VAR);
  }
  const expanded = seg.includes("{") ? expandBraces(seg) : [seg];
  if (expanded === null) return "env-glob"; // too large to check: refuse
  for (const raw of expanded) {
    // Commas also separate names (`--files a,.env`), once braces are expanded.
    for (const p of splitOutside(raw, ",", false)) {
      if (p === "") continue;
      if (/^[*\u0002]+$/.test(p)) {
        // Only stars and unknown values: `cat *` and `cat $f` say nothing in shell
        // mode, but `*` matches dotfiles in dot mode.
        if (mode.dotStar && p.includes("*")) return "env-glob";
        continue;
      }
      if (!GLOB_CHARS.test(p)) {
        if (isEnvFileName(p.replace(/\u0000/g, "{").replace(/\u0001/g, "}"))) return "env-name";
      } else if (globCouldMatchEnv(p, mode)) return "env-glob";
    }
  }
  return null;
}

const SHELL_MODE = { dotStar: false, extended: false };
const RELAXED_MODE = { dotStar: true, extended: true };
const RG_MODE = { dotStar: true, extended: false };

// A command that may turn on dotfile or extended globbing gets RELAXED_MODE:
// - an option name (zsh ignores case and underscores), in the raw text or in a
//   dequoted word (`globdot''s`, `dot\glob`, `"glob"dots`, also inside `-c` strings);
// - GLOBIGNORE, which turns on bash dotglob when set non-empty;
// - a short-flag cluster with 4 or 6 passed to set, setopt or zsh (`-4` is GLOB_DOTS),
//   or an unknown value there (`setopt $o`, `set -$n`);
// - a zsh glob flag such as `(#i)`, or a qualifier with D right after a `*` or `?`
//   (`*(D)`, `*.md(.D)`). Prose such as "(#12)" or "(Docker)" doesn't count.
const OPTION_NAMES = /globdots|dotglob|extendedglob|extglob|kshglob|globignore/;
const normOption = (s) => s.toLowerCase().replace(/["'\\_]/g, "");
export function relaxedGlobbing(command, words = []) {
  if (OPTION_NAMES.test(normOption(command))) return true;
  if (words.some((w) => OPTION_NAMES.test(normOption(w)))) return true;
  if (/\(#[a-zA-Z]/.test(command)) return true;
  if (/[*?][^\s()]*\([^\s()]*D[^\s()]*\)/.test(command)) return true;
  for (let i = 0; i < words.length; i++) {
    const base = normOption(words[i]).split("/").pop();
    if (base !== "set" && base !== "setopt" && base !== "zsh") continue;
    // Flags (and, for setopt, the first argument) that hold an unknown value count too:
    // `setopt $o`, `set -$n`.
    for (let j = i + 1; j < words.length; j++) {
      const flag = /^[-+]/.test(words[j]);
      if (!flag && !(base === "setopt" && j === i + 1)) break;
      if (words[j].includes(VAR)) return true;
      if (flag && /^[-+][a-z0-9]*[46]/.test(normOption(words[j]))) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Shell words
//
// Not a full shell parser: it recovers, as a superset, the text a command could
// use as file names under bash or zsh.
// - Quotes are removed (`.en""v`, `'.e'nv` and `.e\nv` become `.env`) and `$'...'`
//   escapes are decoded.
// - Words break on whitespace and `; & | ( ) < >`, inside quotes too, so text that
//   `sh -c` or `eval` would re-parse is still seen.
// - A value the hook can't see becomes VAR: `$x`, `${...}`, `$(...)`, backticks, and
//   a zsh `(...)` group in the middle of a word (`.e(n|x)v`). `$` counts inside
//   single quotes too, for `sh -c '...'`. The text inside `$(...)`, backticks,
//   `(...)` and the default/alternative part of `${...}` is scanned as well.
// - After a VAR, the rest of the word is also checked as a word of its own
//   (`cat${IFS}.env`), and so is the part up to and including the VAR.
// - A `#` that starts a word starts a comment (first pass only).
// A second pass rescans every line with fresh quote state, because comments and
// heredoc bodies (`don't`, `it's`) can throw the quote tracking off; both passes'
// words are checked, so the second pass can only add blocks.

const BREAK = new Set([" ", "\t", "\n", "\r", ";", "&", "|", "(", ")", "<", ">"]);
const MAX_VAR_SPLITS = 32;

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

// Index of the closing `"` of a double-quoted string starting at `start`.
function skipDouble(text, start) {
  for (let j = start; j < text.length; j++) {
    spend();
    if (text[j] === "\\") j++;
    else if (text[j] === '"') return j;
  }
  return text.length;
}

// Index of the `)` closing a `(` whose content starts at `start`.
function findCloseParen(text, start) {
  let depth = 1;
  for (let j = start; j < text.length; j++) {
    spend();
    const c = text[j];
    if (c === "\\") j++;
    else if (c === "'") {
      const k = text.indexOf("'", j + 1);
      if (k === -1) return text.length;
      spend(k - j);
      j = k;
    } else if (c === '"') j = skipDouble(text, j + 1);
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return j;
  }
  return text.length;
}

function findBacktickClose(text, start) {
  for (let j = start; j < text.length; j++) {
    spend();
    if (text[j] === "\\") j++;
    else if (text[j] === "`") return j;
  }
  return text.length;
}

// Index of the `}` closing `${` whose content starts at `start`: the first unquoted
// `}` outside nested `${...}`, `$(...)` and backticks, as bash does.
function findParamClose(text, start, quoteAware) {
  let depth = 0;
  for (let j = start; j < text.length; j++) {
    spend();
    const c = text[j];
    if (c === "\\") j++;
    else if (quoteAware && c === "'") {
      const k = text.indexOf("'", j + 1);
      if (k === -1) return text.length;
      spend(k - j);
      j = k;
    } else if (quoteAware && c === '"') j = skipDouble(text, j + 1);
    else if (c === "$" && text[j + 1] === "{") {
      depth++;
      j++;
    } else if (c === "$" && text[j + 1] === "(") j = findCloseParen(text, j + 2);
    else if (c === "`") j = findBacktickClose(text, j + 1);
    else if (c === "}") {
      if (depth === 0) return j;
      depth--;
    }
  }
  return text.length;
}

// Optional zsh flags `(...)` and modifiers, then a name, a special parameter or a
// nested `${...}` or `$(...)`, then an optional subscript.
const PARAM_NAME =
  /^(?:\([^()]*\))?[#!=~^+]*(?:\$\{[^{}]*\}|\$\([^()]*\)|[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[@*#?$!-])(\[[^\]]*\])?/;
const PARAM_OP = /^(?::?[-=+?]|##?|%%?|\/[/#%]?|\^\^?|,,?|@|:)/;

function scanWords(text, out, skipComments) {
  let w = "";
  let varStarts = [];
  let mode = "none"; // none | single | double
  const emit = () => {
    if (w !== "") {
      out.push(w);
      for (const p of varStarts) {
        spend(w.length - p);
        out.push(w.slice(p));
      }
    }
    w = "";
    varStarts = [];
  };
  const addVar = () => {
    if (w !== "") {
      spend(w.length);
      out.push(w + VAR);
    }
    if (varStarts.length < MAX_VAR_SPLITS) varStarts.push(w.length);
    w += VAR;
  };
  const scanInner = (from, to) => scanWords(text.slice(from, to), out, skipComments);

  for (let i = 0; i < text.length; i++) {
    spend();
    const c = text[i];
    if (c === "`") {
      const j = findBacktickClose(text, i + 1);
      scanInner(i + 1, j);
      addVar();
      i = j;
      continue;
    }
    if (c === "$") {
      const n = text[i + 1];
      if (n === "'" && mode === "none") {
        // $'...': ANSI-C quoting. Find the closing quote, honoring \' escapes.
        let j = i + 2;
        while (j < text.length && text[j] !== "'") {
          spend();
          j += text[j] === "\\" ? 2 : 1;
        }
        for (const ch of decodeAnsiC(text.slice(i + 2, j))) {
          if (BREAK.has(ch)) emit();
          else w += ch;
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
        const j = findCloseParen(text, i + 2);
        scanInner(i + 2, j);
        addVar();
        i = j;
        continue;
      }
      if (n === "{") {
        const j = findParamClose(text, i + 2, mode !== "single");
        const inner = text.slice(i + 2, j);
        const name = PARAM_NAME.exec(inner);
        const op = name && PARAM_OP.exec(inner.slice(name[0].length));
        if (op) {
          // ${X:-.env} and friends: the text after the operator can become the value.
          const body = inner.slice(name[0].length + op[0].length);
          if (body) scanWords(body, out, skipComments);
        }
        // Substitutions inside run even in forms bash rejects (zsh accepts
        // ${(f)"$(cat x)"}), so scan the whole text when it has any. Without them and
        // without an operator the rest is no file name: ${process.env.X} is a "bad
        // substitution" in both shells.
        if (/[$`]/.test(inner)) scanWords(inner, out, skipComments);
        addVar();
        i = j;
        continue;
      }
      const name = /^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])/.exec(text.slice(i + 1, i + 256));
      if (name) {
        addVar();
        i += name[0].length;
        continue;
      }
      w += c;
      continue;
    }
    if (mode === "single") {
      if (c === "'") mode = "none";
      else if (BREAK.has(c)) emit();
      else w += c;
      continue;
    }
    if (c === "\\") {
      const n = text[i + 1];
      i++;
      if (n === undefined || n === "\n") continue;
      if (mode === "double" && !'$`"\\'.includes(n)) w += "\\";
      w += n;
      continue;
    }
    if (c === '"') {
      mode = mode === "double" ? "none" : "double";
      continue;
    }
    if (mode === "none") {
      if (c === "'") {
        mode = "single";
        continue;
      }
      if (c === "#" && skipComments && w === "" && (i === 0 || /[\s;&|()<>]/.test(text[i - 1]))) {
        const k = text.indexOf("\n", i);
        spend(k === -1 ? text.length - i : k - i);
        i = k === -1 ? text.length : k - 1;
        continue;
      }
      if (c === "(" && w !== "") {
        // A zsh group or glob qualifier, or a bash extglob, mid-word.
        const j = findCloseParen(text, i + 1);
        const content = text.slice(i + 1, j);
        scanInner(i + 1, j);
        if (
          content.includes("|") || // alternation: `.e(n|x)v`
          content.startsWith("#") || // zsh glob flag: `(#i)`
          "@!+*?".includes(w[w.length - 1]) || // extglob: `@(n)`
          !/^[^\s;&|()<>'"`$\\]*$/.test(content) // anything harder to read
        ) {
          addVar();
        } else {
          // A single alternative (`.e(n)v` is `.env` in zsh) or a trailing qualifier
          // (`*(D)`): check the word with the content inline and, at the end of the
          // word, without it. So a markdown link (`[a](README.md).`) stays readable.
          const atEnd = j + 1 >= text.length || BREAK.has(text[j + 1]);
          if (atEnd) out.push(w);
          w += content;
        }
        i = j;
        continue;
      }
    }
    if (BREAK.has(c)) emit();
    else w += c;
  }
  emit();
}

// All candidate words of a command, from both passes, in order, with repeats.
function collectWords(command) {
  const out = [];
  scanWords(command, out, true);
  if (command.includes("\n")) {
    for (const line of command.split("\n")) scanWords(line, out, false);
  }
  return out;
}

/** All candidate words of a command, from both passes. */
export function shellWords(command) {
  return [...new Set(collectWords(command))];
}

// ---------------------------------------------------------------------------
// Allowlist: whole-command matches only, so `pnpm env:check && cat .env*` is not
// allowed. These are the sanctioned commands from docs/SECURITY.md and CLAUDE.md.

const SAFE_PATH = "[A-Za-z0-9._~/-]+";
const ABS_ROOT = "(/[A-Za-z0-9._/-]*[A-Za-z0-9._-])";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Optional `cd <dir> && ` and `export PATH=<dir>:$PATH && ` (or `; `) prefixes, which
// agents need when the default shell node has no pnpm.
const CD_PREFIX = `(?:cd ${SAFE_PATH} && )?`;
const PATH_PREFIX = `(?:export PATH=${SAFE_PATH}:\\$PATH(?: && |; ))?`;
const TAIL_SUFFIX = "(?: 2>&1)?(?: \\| tail -(?:n )?[0-9]+)?";
const oneLiner = (importPath, envPath) =>
  "node --input-type=module -e '" +
  esc('const {loadDotEnv}=await import("') +
  importPath +
  esc('"); loadDotEnv("') +
  envPath +
  esc(
    '"); const {spawnSync}=await import("node:child_process"); process.exit(spawnSync("pnpm",["test"],{stdio:"inherit"}).status??1)\'',
  );

const ALLOWLIST = [
  // loadDotEnv test one-liner, relative form (from a worktree root).
  new RegExp(
    `^${CD_PREFIX}${PATH_PREFIX}${oneLiner(esc("./scripts/env-file.mjs"), "(?:\\.\\./)+\\.env")}${TAIL_SUFFIX}$`,
  ),
  // loadDotEnv test one-liner, absolute form (same root for the loader and the file).
  new RegExp(
    `^${CD_PREFIX}${PATH_PREFIX}${oneLiner(`${ABS_ROOT}/scripts/env-file\\.mjs`, "\\1/\\.env")}${TAIL_SUFFIX}$`,
  ),
  new RegExp(`^${PATH_PREFIX}pnpm env:check$`),
  new RegExp(`^${PATH_PREFIX}node scripts/env-check\\.mjs(?: --root ${SAFE_PATH})?$`),
];

export function isAllowlisted(command) {
  const c = command.trim();
  return ALLOWLIST.some((re) => re.test(c));
}

// ---------------------------------------------------------------------------
// Decisions

const REASONS = {
  "env-name": "this command names a real env file.",
  "env-glob": "a wildcard, brace pattern or unknown value in this command could match a real env file.",
  "too-complex": "this command is too complex to check for env file reads.",
};

function decideBash(command) {
  if (isAllowlisted(command)) return null;
  resetBudget(command.length);
  const words = collectWords(command);
  const mode = relaxedGlobbing(command, words) ? RELAXED_MODE : SHELL_MODE;
  for (const word of new Set(words)) {
    for (const seg of segments(word)) {
      const rule = segmentRule(seg, mode);
      if (rule) return `Blocked (${rule}): ${REASONS[rule]} ${SEE}`;
    }
  }
  return null;
}

// Grep runs ripgrep, whose globs let a leading `*` match dotfiles and override
// .gitignore, so `path` and `glob` are checked in dot mode. For `glob`, only the
// last path component names files.
function decideGrep({ path, glob }) {
  resetBudget((typeof path === "string" ? path.length : 0) + (typeof glob === "string" ? glob.length : 0));
  const block = (field, rule) => `Blocked (${rule}): this Grep ${field} could match a real env file. ${SEE}`;
  if (typeof path === "string") {
    for (const seg of splitOutside(path, "/", true)) {
      if (seg === "") continue;
      const rule = segmentRule(seg, RG_MODE);
      if (rule) return block("path", rule);
    }
  }
  if (typeof glob === "string") {
    for (const g of glob.split(/\s+/)) {
      // A negated glob (`!**/node_modules/**`) only excludes files.
      if (g === "" || g.startsWith("!")) continue;
      const expanded = expandBraces(g);
      if (expanded === null) return block("glob", "env-glob");
      for (const e of expanded) {
        for (const p of splitOutside(e, ",", false)) {
          const parts = splitOutside(p, "/", true).filter((s) => s !== "");
          const last = parts[parts.length - 1];
          if (last === undefined) continue;
          const rule = segmentRule(last, RG_MODE);
          if (rule) return block("glob", rule);
        }
      }
    }
  }
  return null;
}

/** Returns null to allow, or a short reason (never containing the command). */
export function decide(input) {
  const tool = input?.tool_name;
  const toolInput = input?.tool_input ?? {};
  try {
    // A Bash matcher also receives Monitor commands, as Bash calls.
    if (tool === "Bash") {
      return decideBash(typeof toolInput.command === "string" ? toolInput.command : "");
    }
    if (tool === "Grep") return decideGrep(toolInput);
  } catch (e) {
    if (e instanceof TooComplex) return `Blocked (too-complex): ${REASONS["too-complex"]} ${SEE}`;
    throw e;
  } finally {
    budget = Infinity;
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
