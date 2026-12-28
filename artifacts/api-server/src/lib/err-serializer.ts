// The `err` serializer and the line redaction for the logger.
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
// plain object, or any other thrown value, is allowlisted the same way.
//
// A message is read once and coerced to a string: a string stays, a number, boolean or bigint goes
// through String(), anything else (an object with config and headers in it, say) becomes
// "[non-string message]".
//
// Redaction is by line, not by span. Every string that is kept (type, message, stack, code,
// syscall, address) is cut to its cap first, then split into lines, and a line that holds a secret
// marker is replaced whole with "[redacted: possible secret]". Chasing the exact extent of a
// secret inside a line is how earlier versions leaked, so no attempt is made. The markers
// (case-insensitive):
//   - "://" with an "@" anywhere later on the line;
//   - a postgres, postgresql, redis, rediss, mysql, mongodb or amqp(s) scheme, with or without a
//     "+" suffix such as postgresql+asyncpg or mongodb+srv;
//   - password, passwd, pwd=, secret, token, authorization, bearer, api-key, api_key, apikey,
//     cookie, sk-, private_key.
// In a stack, a frame line ("    at fn (file:line:col)") is only redacted for a URL with
// credentials in its authority (user:pass@host, :pass@host) or a database scheme, never for a
// keyword, so paths such as node_modules/.pnpm/@scope+pkg@1.0.0 stay readable.
// A line with "://" and no "@" is followed by up to three lines looking for the "@": credentials
// can run over a line break, and the lines between are redacted with it.
// Cutting first means a cut only shortens a line, so a marker that is still there still redacts it.
// The last line of a cut text is redacted if it holds "://", ":", "=" or "sk-" whatever else it
// holds, because the cut may have removed the marker and left the start of a secret.
//
// What this is not: a guarantee. It is a coarse heuristic. A secret that sits on a different line
// from its keyword, or that has none of the markers (a bare token in prose), is not caught. Text a
// caller writes itself is not touched: logger.error("failed " + err.message) and format arguments
// bypass the serializer, so always pass the error as `err`.
//
// Every step is a single pass over the lines or a bounded look at them (indexOf, a literal
// alternation, at most 32 characters back from a "://"), so the cost is linear in the length.

const MAX_MESSAGE = 2_000;
const MAX_STACK = 4_000;
const MAX_TYPE = 200;
const MAX_FIELD = 200; // code, syscall, address
const MAX_CAUSE_DEPTH = 3;
const MAX_AGGREGATE_ERRORS = 3;
const MAX_NODES = 10;
const MAX_LINE_BREAKS_IN_CREDENTIALS = 3;
const MAX_SCHEME_LENGTH = 32;
const REDACTED_LINE = "[redacted: possible secret]";
const NON_STRING_MESSAGE = "[non-string message]";

// \r\n, \n, \r and the Unicode line and paragraph separators (U+2028, U+2029), by code point so no escape is needed in source.
const LINE_BREAK = new RegExp(`\\r\\n|[\\n\\r${String.fromCharCode(0x2028, 0x2029)}]`);
// A real frame ends in file:line:col, <anonymous>, (native) or (index N), optionally in a ")".
const FRAME = /^\s+at .+(?::\d+:\d+\)?|<anonymous>\)?|\(native\)|\(index \d+\))$/;
const KEYWORD = /password|passwd|pwd=|secret|token|authorization|bearer|api-key|api_key|apikey|cookie|sk-|private_key/i;
const DATABASE_SCHEMES = new Set(["postgres", "postgresql", "redis", "rediss", "mysql", "mongodb", "amqp", "amqps"]);

function isSpace(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13) || code === 0xa0 || code === 0x2028 || code === 0x2029 || code === 0xfeff;
}

function isSchemeChar(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 43 || code === 45 || code === 46;
}

function isDatabaseScheme(line: string, colon: number): boolean {
  let start = colon;
  while (start > 0 && colon - start < MAX_SCHEME_LENGTH && isSchemeChar(line.charCodeAt(start - 1))) start--;
  const scheme = line.slice(start, colon).toLowerCase();
  const plus = scheme.indexOf("+");
  return DATABASE_SCHEMES.has(plus === -1 ? scheme : scheme.slice(0, plus));
}

// The text between "://" and the next "/", "?", "#", ")" or whitespace holds an "@".
function authorityHasAt(line: string, from: number): boolean {
  for (let i = from; i < line.length; i++) {
    const code = line.charCodeAt(i);
    if (code === 64) return true;
    if (code === 47 || code === 63 || code === 35 || code === 41 || isSpace(code)) return false;
  }
  return false;
}

// Whether the line holds a database scheme or a URL with credentials, and where its first "://" is.
function inspectUrls(line: string, frame: boolean): { marker: boolean; first: number } {
  let first = -1;
  let credentials = false;
  for (let from = 0; ;) {
    const colon = line.indexOf("://", from);
    if (colon === -1) break;
    if (first === -1) first = colon;
    if (isDatabaseScheme(line, colon)) return { marker: true, first };
    if (frame && authorityHasAt(line, colon + 3)) credentials = true;
    from = colon + 3;
  }
  if (!frame && first !== -1 && line.indexOf("@", first + 3) !== -1) credentials = true;
  return { marker: credentials, first };
}

function isBoundaryRisk(line: string): boolean {
  return line.includes(":") || line.includes("=") || line.includes("sk-");
}

export function redactLines(text: string, max: number, options: { frames?: boolean } = {}): string {
  const truncated = text.length > max;
  const lines = (truncated ? text.slice(0, max) : text).split(LINE_BREAK);
  const frames = lines.map((line) => options.frames === true && FRAME.test(line));
  const hit = lines.map(() => false);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const frame = frames[i]!;
    const { marker, first } = inspectUrls(line, frame);
    if (marker || (!frame && KEYWORD.test(line)) || (truncated && i === lines.length - 1 && isBoundaryRisk(line))) hit[i] = true;
    if (!frame && first !== -1 && line.indexOf("@", first + 3) === -1) {
      // "://" and no "@": the credentials may carry on after a line break.
      for (let j = i + 1; j < lines.length && j <= i + MAX_LINE_BREAKS_IN_CREDENTIALS && !frames[j]; j++) {
        if (lines[j]!.includes("@")) {
          for (let k = i; k <= j; k++) hit[k] = true;
          break;
        }
      }
    }
  }
  const joined = lines.map((line, i) => (hit[i] ? REDACTED_LINE : line)).join("\n");
  return joined.length > max ? joined.slice(0, max) : joined;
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

function describeType(source: object): string {
  if (source instanceof Error) {
    const name = read(read(source, "constructor") as object, "name");
    return typeof name === "string" && name ? name : "Error";
  }
  // An error-shaped plain object: its own `type`, if it is a string.
  const type = read(source, "type");
  return typeof type === "string" && type ? type : "Object";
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
  if (typeof value !== "object" || value === null) {
    return { type: typeof value, message: redactLines(coerceMessage(value), MAX_MESSAGE) };
  }
  walk.seen.add(value);
  const result: Record<string, unknown> = { type: redactLines(describeType(value), MAX_TYPE) };
  result["message"] = redactLines(coerceMessage(read(value, "message")), MAX_MESSAGE);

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
  if (typeof stack === "string") result["stack"] = redactLines(stack, MAX_STACK, { frames: true });

  if (depth < MAX_CAUSE_DEPTH) {
    const cause = read(value, "cause");
    if (cause !== undefined && cause !== null && !(typeof cause === "object" && walk.seen.has(cause)) && walk.nodes < MAX_NODES) {
      result["cause"] = allow(cause, depth + 1, walk);
    }
    if (value instanceof AggregateError) {
      const kept: Array<Record<string, unknown>> = [];
      for (const entry of aggregateEntries(value)) {
        if (walk.nodes >= MAX_NODES || (typeof entry === "object" && entry !== null && walk.seen.has(entry))) continue;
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
// bypasses the err serializer. undefined means "leave it to pino": there is no message property.
// Otherwise it is always a string, read once; a getter that throws gives "", because pino would read
// it again and throw.
export function safeLogMessage(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    if (!("message" in value)) return undefined;
    return redactLines(coerceMessage((value as { message?: unknown }).message), MAX_MESSAGE);
  } catch {
    return "";
  }
}
