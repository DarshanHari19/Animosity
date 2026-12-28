// The `err` serializer and the redaction of what it keeps.
//
// pino's default serializer prints every own property of an error. A database or provider error
// can carry a connection string, query parameters or a whole request config with headers, so this
// one is an allowlist. Per error it keeps type (constructor name), message, code, status,
// statusCode, errno, syscall, address, port and stack. It follows `cause` up to three levels deep
// (cycle safe) and, on a real AggregateError only, keeps the first three entries of `errors`, each
// allowlisted the same way, and never more than MAX_NODES errors in all. Everything else is
// ignored: config, headers, request, response, detail, params, query and so on.
//
// It expects the real Error, not pino-std-serializers' flattened copy of it (which folds the whole
// cause chain into message and stack): app.ts sets pino-http up so it is not wrapped. An error-shaped
// plain object, a function, or any other thrown value is allowlisted the same way.
//
// A message is read once and coerced to a string: a string stays, a number, boolean or bigint goes
// through String(), anything else (an object with config and headers in it, say) becomes
// "[non-string message]". "Once" is once per consumer, not once per log call: the serializer, the
// `msg` hook in lib/logger.ts (safeLogMessage) and V8 (which reads the getter again when it builds
// error.stack) each read it. A getter that answers differently each time can therefore give each of
// them a different value, so every consumer redacts what it gets.
//
// Redaction is coarse, by line, and never tries to find where a secret starts and ends.
//
// Fields (message, code, type, syscall, address): the text is cut to four times its cap, which bounds
// the cost, and then:
//   - a non-file "://" with an "@" anywhere after it, on any later line too, redacts the whole field;
//   - otherwise it is split into lines (\r\n, \n, \r, U+2028, U+2029) and each line that holds a
//     secret marker is replaced with "[redacted: possible secret]";
//   - the last non-blank line of a cut text (and the blank lines after it) is replaced if it holds
//     "://", ":", "=" or "sk-", because the cut may have removed the marker and the end of the
//     secret and left its start;
//   - the result is cut to the cap. Redaction comes first, so the final cut cannot expose a secret.
//
// Strong markers redact a line on their own (case-insensitive):
//   a database scheme (postgres, postgresql, redis, rediss, mysql, mongodb, amqp, amqps, with a "+"
//   suffix such as postgresql+asyncpg or mongodb+srv); bearer + a value; basic + 8 or more base64
//   characters; authorization followed by ":" or "="; api-key, api_key, apikey (x-api-key included);
//   private key, private_key, a PEM private key block (every line up to its END line); sk- followed by
//   8 or more characters, a JWT (eyJ..., a dot), a GitHub token (ghp_ and its siblings); set-cookie or
//   cookie followed by ":"; and, on a line with "://", a query parameter named key, sig, signature,
//   x-amz-signature, auth, access_key, access_token, token, password or pw.
// Weak markers redact a line only in `name: value` / `name=value` form, with the name optionally
// quoted: token, secret, password, passwd, pwd, pass, passphrase, access_token, refresh_token,
// client_secret. The name must be followed directly by the quote, spaces, ":" or "=", so a message
// that merely mentions a token ("Unexpected token '<'", "250000 tokens > 200000", "max_tokens: 5",
// "password authentication failed") is kept.
//
// Stacks are rebuilt, not scanned as they are. The first lines of a stack are the `Type: message`
// header, as many lines as the message has; they are replaced by the type and the redacted message,
// and never treated as frames. Each remaining line is a frame only if it has the strict V8 shape: "at "
// then anything, ending in :line:column, (<anonymous>), (native) or (index N), and in that case it is
// redacted only if it holds a non-file "://" with an "@" later on the line, or a database scheme, so
// paths such as file:///app/node_modules/.pnpm/@scope+pkg@1.0.0/... stay readable. Any other line
// gets the same rules as a field, as one block: a "://"-then-"@" in it redacts all of those lines.
//
// What this is not: a guarantee. A secret on a different line from its keyword, or one with none of
// the markers (a bare token in prose), is not caught, and a field that holds a URL and, later, any
// "@" is redacted whole, which loses diagnosability on purpose. Text a caller writes itself is not
// touched: logger.error("failed " + err.message) and format arguments bypass the serializer, so
// always pass the error as `err`.
//
// Every step is a single pass over the text or a bounded look at it (indexOf, a literal
// alternation, at most 32 characters back from a "://", a run scan that resumes where it stopped),
// so the cost is linear in the length.

const MAX_MESSAGE = 2_000;
const MAX_STACK = 4_000;
const MAX_TYPE = 200;
const MAX_FIELD = 200; // code, syscall, address
const PRE_CAP_FACTOR = 4;
const MAX_CAUSE_DEPTH = 3;
const MAX_AGGREGATE_ERRORS = 3;
const MAX_NODES = 10;
const MAX_SCHEME_LENGTH = 32;
const REDACTED_LINE = "[redacted: possible secret]";
const NON_STRING_MESSAGE = "[non-string message]";

// \r\n, \n, \r and the Unicode line and paragraph separators (U+2028, U+2029), by code point so no escape is needed in source.
const LINE_BREAK = new RegExp(`\\r\\n|[\\n\\r${String.fromCharCode(0x2028, 0x2029)}]`);
// A V8 frame: "at ..." ending in :line:column, (<anonymous>), (native) or (index N).
const FRAME = /^\s+at .+(?::\d+:\d+\)?|\(<anonymous>\)|\(native\)|\(index \d+\))$/;

const DATABASE_SCHEMES = new Set(["postgres", "postgresql", "redis", "rediss", "mysql", "mongodb", "amqp", "amqps"]);

// Strong markers: each one redacts its line.
const STRONG_PATTERNS = [
  /bearer\s+\S/i,
  /\bbasic\s+[A-Za-z0-9+/=]{8,}/i,
  /authorization\s*[:=]/i,
  /api[-_]?key/i, // includes x-api-key
  /private[_ ]key/i, // includes -----BEGIN ... PRIVATE KEY-----
  /\bsk-[\w-]{8,}/i,
  /\bgh[pousr]_\w{10,}/i,
  /set-cookie\s*:|\bcookie\s*:/i,
];
const URL_QUERY_SECRET = /[?&](?:key|sig|signature|x-amz-signature|auth|access_key|access_token|token|password|pw)=/i;
// Weak markers: a name that is followed, directly, by an optional quote, spaces and ":" or "=".
const WEAK_PATTERN = /(?:token|secret|password|passwd|pwd|pass|passphrase|access_token|refresh_token|client_secret)["']?\s*[:=]/i;

function isSpace(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13) || code === 0xa0 || code === 0x2028 || code === 0x2029 || code === 0xfeff;
}

function isSchemeChar(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 43 || code === 45 || code === 46;
}

function isWordChar(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 95;
}

// The lower-cased scheme that ends at `colon` (the index of a "://"), at most MAX_SCHEME_LENGTH long.
function schemeBefore(text: string, colon: number): string {
  let start = colon;
  while (start > 0 && colon - start < MAX_SCHEME_LENGTH && isSchemeChar(text.charCodeAt(start - 1))) start--;
  return text.slice(start, colon).toLowerCase();
}

function hasDatabaseScheme(text: string): boolean {
  for (let from = 0; ;) {
    const colon = text.indexOf("://", from);
    if (colon === -1) return false;
    const scheme = schemeBefore(text, colon);
    const plus = scheme.indexOf("+");
    if (DATABASE_SCHEMES.has(plus === -1 ? scheme : scheme.slice(0, plus))) return true;
    from = colon + 3;
  }
}

// A "://" that is not file:// with an "@" anywhere after it, on this or a later line. Only the first
// such "://" matters: any later one has fewer characters after it.
function hasUrlCredentials(text: string): boolean {
  for (let from = 0; ;) {
    const colon = text.indexOf("://", from);
    if (colon === -1) return false;
    if (schemeBefore(text, colon) !== "file") return text.indexOf("@", colon + 3) !== -1;
    from = colon + 3;
  }
}

// /\beyJ[\w-]{10,}\./i without backtracking: a candidate that fails shares its run with the
// candidates inside it, so the search resumes at the end of the run.
function hasJwt(line: string): boolean {
  const lower = line.toLowerCase();
  for (let from = 0; ;) {
    const at = lower.indexOf("eyj", from);
    if (at === -1) return false;
    let end = at + 3;
    while (end < lower.length && (isWordChar(lower.charCodeAt(end)) || lower.charCodeAt(end) === 45)) end++;
    const boundary = at === 0 || !isWordChar(lower.charCodeAt(at - 1));
    if (boundary && end - (at + 3) >= 10 && lower.charCodeAt(end) === 46) return true;
    from = Math.max(end, at + 3);
  }
}

function isSecretLine(line: string): boolean {
  if (hasDatabaseScheme(line) || hasUrlCredentials(line)) return true;
  for (const pattern of STRONG_PATTERNS) if (pattern.test(line)) return true;
  if (line.includes("://") && URL_QUERY_SECRET.test(line)) return true;
  return hasJwt(line) || WEAK_PATTERN.test(line);
}

// What a cut can leave of a secret or of its marker: the start of a strong marker, a weak-marker
// name (pass covers password, passwd and passphrase; token covers access_token and refresh_token;
// secret covers client_secret), or the "://", ":" and "=" that introduce a value. Lower case.
const BOUNDARY_FRAGMENTS = [
  "://", ":", "=",
  "ghp_", "gho_", "ghu_", "ghs_", "ghr_", "eyj", "bearer", "basic", "-----begin", "sk-", "x-api-key", "authorization",
  "api-key", "api_key", "apikey",
  "token", "secret", "pass", "pwd",
];

function isBoundaryRisk(line: string): boolean {
  const lower = line.toLowerCase();
  return BOUNDARY_FRAGMENTS.some((fragment) => lower.includes(fragment));
}

// Marks the lines that hold a secret. `frames[i]` lines get the frame rule, the others the line
// rules; a PEM private key block is marked from its BEGIN line to its END line.
function markLines(lines: string[], frames: boolean[]): boolean[] {
  const hit = lines.map(() => false);
  let inPem = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (frames[i]) {
      hit[i] = hasUrlCredentials(line) || hasDatabaseScheme(line);
    } else if (inPem) {
      hit[i] = true;
      if (line.includes("-----END")) inPem = false;
    } else if (line.includes("-----BEGIN") && /private[_ ]key/i.test(line)) {
      hit[i] = true;
      inPem = true;
    } else {
      hit[i] = isSecretLine(line);
    }
  }
  return hit;
}

// The last non-blank line of a cut text, and the blank lines after it, may hold the start of a secret.
function markCutBoundary(lines: string[], hit: boolean[]): void {
  let i = lines.length - 1;
  while (i > 0 && lines[i]!.trim() === "") i--;
  for (; i < lines.length; i++) if (isBoundaryRisk(lines[i]!)) hit[i] = true;
}

function joinLines(lines: string[], hit: boolean[]): string {
  return lines.map((line, i) => (hit[i] ? REDACTED_LINE : line)).join("\n");
}

function capText(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

export function redactLines(text: string, max: number): string {
  const limit = max * PRE_CAP_FACTOR;
  const truncated = text.length > limit;
  const cut = truncated ? text.slice(0, limit) : text;
  if (hasUrlCredentials(cut)) return capText(REDACTED_LINE, max);
  const lines = cut.split(LINE_BREAK);
  const hit = markLines(lines, lines.map(() => false));
  if (truncated) markCutBoundary(lines, hit);
  return capText(joinLines(lines, hit), max);
}

// Rebuilds a stack: the header (as many lines as the raw message has) becomes the type and the
// redacted message, and each line after it is a frame or gets the field rules.
export function redactStack(stack: string, type: string, rawMessage: string, redactedMessage: string): string {
  const limit = MAX_STACK * PRE_CAP_FACTOR;
  const truncated = stack.length > limit;
  const lines = (truncated ? stack.slice(0, limit) : stack).split(LINE_BREAK);
  const rest = lines.slice(Math.min(rawMessage.split(LINE_BREAK).length, lines.length));
  const frames = rest.map((line) => FRAME.test(line));
  const hit = markLines(rest, frames);
  // The lines that are not frames are one block, as a field is: credentials can run over a line break.
  if (hasUrlCredentials(rest.filter((_, i) => !frames[i]).join("\n"))) {
    for (let i = 0; i < rest.length; i++) if (!frames[i]) hit[i] = true;
  }
  if (truncated && rest.length > 0) markCutBoundary(rest, hit);
  const body = rest.length > 0 ? `\n${joinLines(rest, hit)}` : "";
  return capText(`${type}: ${redactedMessage}${body}`, MAX_STACK);
}

// A property read that cannot throw: a getter on a hostile error must not break logging.
function read(source: object, key: string): unknown {
  try {
    return (source as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

function coerceMessage(message: unknown): string {
  if (typeof message === "string") return message;
  if (message === undefined) return "";
  if (typeof message === "number" || typeof message === "boolean" || typeof message === "bigint") return String(message);
  return NON_STRING_MESSAGE;
}

function isObjectLike(value: unknown): value is object {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

function describeType(source: object): string {
  if (source instanceof Error) {
    const name = read(read(source, "constructor") as object, "name");
    return typeof name === "string" && name ? name : "Error";
  }
  // An error-shaped plain object, or a function: its own `type`, if it is a string.
  const type = read(source, "type");
  if (typeof type === "string" && type) return type;
  return typeof source === "function" ? "Function" : "Object";
}

type Walk = { seen: Set<object>; nodes: number };

function aggregateEntries(error: object): unknown[] {
  const entries: unknown[] = [];
  const list = read(error, "errors");
  if (!Array.isArray(list)) return entries;
  for (let i = 0; i < Math.min(list.length, MAX_AGGREGATE_ERRORS); i++) {
    try {
      entries.push(list[i]);
    } catch {
      // An index getter that throws: skip that entry, keep the others.
    }
  }
  return entries;
}

function allow(value: unknown, depth: number, walk: Walk): Record<string, unknown> {
  walk.nodes++;
  if (!isObjectLike(value)) {
    return { type: typeof value, message: redactLines(coerceMessage(value), MAX_MESSAGE) };
  }
  walk.seen.add(value);
  const type = redactLines(describeType(value), MAX_TYPE);
  const rawMessage = coerceMessage(read(value, "message"));
  const message = redactLines(rawMessage, MAX_MESSAGE);
  const result: Record<string, unknown> = { type, message };

  const code = read(value, "code");
  if (typeof code === "string") result["code"] = redactLines(code, MAX_FIELD);
  else if (typeof code === "number") result["code"] = code;
  for (const key of ["status", "statusCode", "errno"]) {
    const number = read(value, key);
    if (typeof number === "number") result[key] = number;
  }
  for (const key of ["syscall", "address"]) {
    const text = read(value, key);
    if (typeof text === "string") result[key] = redactLines(text, MAX_FIELD);
  }
  const port = read(value, "port");
  if (typeof port === "number") result["port"] = port;

  const stack = read(value, "stack");
  if (typeof stack === "string") result["stack"] = redactStack(stack, type, rawMessage, message);

  if (depth < MAX_CAUSE_DEPTH) {
    const cause = read(value, "cause");
    if (cause !== undefined && cause !== null && !(isObjectLike(cause) && walk.seen.has(cause)) && walk.nodes < MAX_NODES) {
      result["cause"] = allow(cause, depth + 1, walk);
    }
    if (value instanceof AggregateError) {
      const kept: Array<Record<string, unknown>> = [];
      for (const entry of aggregateEntries(value)) {
        if (walk.nodes >= MAX_NODES || (isObjectLike(entry) && walk.seen.has(entry))) continue;
        kept.push(allow(entry, depth + 1, walk));
      }
      if (kept.length > 0) result["errors"] = kept;
    }
  }
  return result;
}

export function errSerializer(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  return allow(value, 0, { seen: new Set(), nodes: 0 });
}

// The message pino puts in the top-level `msg` when it is not given one: err.message, which
// bypasses the err serializer. pino reads err.message for any err that is truthy, whatever it is and
// whatever `"message" in err` says, so this does too: it reads `message` for any object or function.
// undefined (leave it to pino) only when that read gives undefined. A getter that throws gives "",
// because pino would read it again and throw.
export function safeLogMessage(value: unknown): string | undefined {
  if (!isObjectLike(value)) return undefined;
  let message: unknown;
  try {
    message = (value as { message?: unknown }).message;
  } catch {
    return "";
  }
  if (message === undefined) return undefined;
  return redactLines(coerceMessage(message), MAX_MESSAGE);
}
