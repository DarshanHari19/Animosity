// The `err` serializer. The rule: the log line may contain only fixed strings from our code,
// integers, IPv4 digits, and values from fixed sets. Nothing else is copied from an error. It does
// not try to spot secrets in text; text that could hold one is never written.
//
// pino's default serializer prints every own property of an error. A database or provider error can
// carry a connection string, query parameters or a whole request config with headers. Here, per
// error, only these are written:
//
//   type       the name of the error's prototype's constructor, only if `err instanceof Error` and the
//              name is on LISTED_TYPES (a trailing bundler suffix such as the 2 in NotFoundError2 is
//              ignored); else "Error". A plain object, a function or a Proxy cannot claim a name.
//   message    a fixed string chosen by a template, see below, else "[message withheld]"
//   code       an integer; or a code from a fixed list (Node's E..., a few ERR_..., undici's UND_ERR_...);
//              or a SQLSTATE of a known class on a DatabaseError; or a code our own FightError throws
//   status, statusCode, errno, port   an integer
//   syscall    a name from a fixed list
//   address    an IPv4 dotted quad, or "localhost" (IPv6 is left out)
//   stack      the type and the message, then the frames, see below
//   cause      the same, up to three levels deep, cycle safe
//   errors     on a real AggregateError only: its first three entries, the same way
//
// At most MAX_NODES errors are written in all, so a wide tree cannot make one huge line. Everything
// else on the error is ignored: config, headers, request, response, detail, params, query, the
// request id the SDK keeps and so on.
//
// Messages. The message is read once and coerced to a string (a string stays, a number or boolean
// goes through String(), anything else is ""). An empty message stays empty. Otherwise the whole
// string is matched against TEMPLATES, in order. A template writes either a fixed text of ours (a
// pg "relation does not exist", a JS "value is not a function", an Anthropic "401 authentication_error"),
// or the input itself when the input is one of our own constant messages, or one of a few shapes made
// only of values from fixed sets (a syscall, a code like ECONNREFUSED, an IPv4 address and a port).
// A name, an identifier, a host, a user or a property name that a template matched is never written.
// Text that matches no template is "[message withheld]": there is no list of bad words or characters
// to get around. Text of more than 300 characters is withheld, except that the fixed-text templates
// are also tried on text up to 20,000 characters.
//
// Stacks are never V8's text. The output is `type: message` and then the frames parsed from
// error.stack. A frame is kept only if it matches FRAME, and its path, once resolved with realpath,
// is a file that exists under the app root (so a symlink that points out of it is dropped), or it is
// a node: builtin (`node:fs`, never `node:internal/...`). It is rewritten from that path alone, as
// `at <path relative to the root>:<line>:<column>`: function names are not written. At most 20 frames
// are kept. The header of the stack must be `<name>: <the message we read>`, else (the message was
// changed after the stack was built, or the getter answers differently each time) no frames are
// taken, and the lines of a multi-line message are never read as frames.
//
// "Once" is once per consumer, not once per log call: the serializer, the `msg` code in
// lib/logger.ts (prepareLogArgs) and V8 (which reads the getter again when it builds error.stack) each
// read it. A getter that answers differently each time can give each of them another value, and each
// of them templates what it gets.
//
// It expects the real Error, not pino-std-serializers' flattened copy of it (which folds the whole
// cause chain into message and stack): app.ts sets pino-http up so it is not wrapped.
//
// What this is not:
//   - Text a caller writes itself is not touched: logger.error("failed " + err.message), format
//     arguments and extra keys on a log object bypass the serializer. Always pass the error as `err`.
//   - The app root is where our code is, so the path of a file in it is written; it is code, not data.
//
// The matching is anchored and every quantifier is bounded, over text of at most 20,000 characters
// (300 for the rest); the stack parser reads at most 20,000 characters, 200 lines and 600 characters
// a line, and looks at the file system for a path at most once (the answer is cached). The cost is
// linear in the length.
import { existsSync, realpathSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, join } from "node:path";

const MAX_TEMPLATE_TEXT = 300;
const MAX_FIXED_TEXT = 20_000;
const MAX_STACK_BODY = 20_000;
const MAX_STACK_LINES = 200;
const MAX_LINE = 600;
const MAX_FRAMES = 20;
const MAX_SEGMENTS = 40;
const MAX_HEADER_NAME = 100;
const MAX_CAUSE_DEPTH = 3;
const MAX_AGGREGATE_ERRORS = 3;
const MAX_NODES = 10;
const MAX_CACHED_PATHS = 1000;
const WITHHELD = "[message withheld]";
const INVALID_JSON = "Invalid JSON (body or upstream response)";

// \r\n, \n, \r and the Unicode line and paragraph separators (U+2028, U+2029), by code point so no escape is needed in source.
const LINE_BREAK = new RegExp(`\\r\\n|[\\n\\r${String.fromCharCode(0x2028, 0x2029)}]`);

// ---------------------------------------------------------------------------------------------
// type
// ---------------------------------------------------------------------------------------------

const LISTED_TYPES = new Set([
  // built in
  "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "URIError", "EvalError", "AggregateError",
  // pg and drizzle
  "DatabaseError", "DrizzleQueryError",
  // body-parser and http-errors
  "UnsupportedMediaTypeError", "PayloadTooLargeError", "BadRequestError",
  // the Anthropic SDK
  "AnthropicError", "APIError", "APIConnectionError", "APIConnectionTimeoutError", "APIUserAbortError", "AuthenticationError",
  "PermissionDeniedError", "NotFoundError", "ConflictError", "UnprocessableEntityError", "RateLimitError", "InternalServerError",
  // fetch and timers
  "AbortError", "TimeoutError",
  // ours
  "FightError", "JevRequestError",
]);

function typeOf(source: object): string {
  try {
    if (!(source instanceof Error)) return "Error";
    const name = (Object.getPrototypeOf(source) as { constructor?: { name?: unknown } } | null)?.constructor?.name;
    if (typeof name !== "string") return "Error";
    if (LISTED_TYPES.has(name)) return name;
    const base = name.replace(/\d{1,3}$/, "");
    return LISTED_TYPES.has(base) ? base : "Error";
  } catch {
    return "Error";
  }
}

// ---------------------------------------------------------------------------------------------
// code, syscall, address
// ---------------------------------------------------------------------------------------------

const E_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EADDRINUSE", "EPIPE", "EHOSTUNREACH", "ENETUNREACH",
  "ECONNABORTED", "EACCES", "ENOENT", "EMFILE",
]);
const CODES = new Set([
  ...E_CODES,
  "ERR_HTTP_HEADERS_SENT", "ERR_STREAM_PREMATURE_CLOSE", "ERR_INVALID_ARG_TYPE", "ERR_SOCKET_CONNECTION_TIMEOUT",
  // undici's, which fetch and the Anthropic SDK use
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_HEADERS_OVERFLOW", "UND_ERR_BODY_TIMEOUT", "UND_ERR_RESPONSE_STATUS_CODE",
  "UND_ERR_INVALID_ARG", "UND_ERR_INVALID_RETURN_VALUE", "UND_ERR_ABORTED", "UND_ERR_DESTROYED", "UND_ERR_CLOSED", "UND_ERR_SOCKET",
  "UND_ERR_NOT_SUPPORTED", "UND_ERR_REQ_CONTENT_LENGTH_MISMATCH", "UND_ERR_RES_CONTENT_LENGTH_MISMATCH", "UND_ERR_INFO",
  "UND_ERR_RES_EXCEEDED_MAX_SIZE",
]);
// The classes of SQLSTATE a pg DatabaseError can carry: connection, data, integrity, transaction, auth,
// rollback, syntax and access, resources, state, timeout, I/O, internal, and PL/pgSQL.
const SQLSTATE = /^(?:08|22|23|25|28|40|42|53|54|55|57|58|XX|P0)[0-9A-Z]{3}$/;
// The codes server/ and src/ throw with `new FightError(code, ...)`; a test reads the source to keep this current.
const FIGHT_CODES = new Set([
  "INVALID_ENGINE_OUTPUT", "INVALID_NARRATION", "INVALID_SCORING_INPUT", "NARRATION_NOT_APPLICABLE", "LLM_NOT_CONFIGURED", "LLM_CONFIGURATION",
  "LLM_PROVIDER_FAILURE", "NARRATION_CAP_CONFIGURATION", "NARRATION_DAILY_CAP_REACHED", "NARRATION_CLIENT_CAP_REACHED",
]);
const SYSCALLS = new Set([
  "connect", "getaddrinfo", "read", "write", "open", "close", "listen", "bind", "accept", "spawn", "stat", "lstat", "unlink", "mkdir",
  "rename", "access", "shutdown", "writev", "readv", "fsync",
]);

const OCTET = "(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)";
const IPV4 = new RegExp(`^${OCTET}(?:\\.${OCTET}){3}$`);
const IPV4_PORT = new RegExp(`^${OCTET}(?:\\.${OCTET}){3}:\\d{1,5}$`);

function allowedCode(code: unknown, type: string): boolean {
  if (typeof code === "number") return Number.isInteger(code);
  if (typeof code !== "string") return false;
  if (CODES.has(code)) return true;
  if (type === "DatabaseError") return SQLSTATE.test(code);
  return type === "FightError" && FIGHT_CODES.has(code);
}

function allowedAddress(address: unknown): address is string {
  return typeof address === "string" && address.length <= 15 && (address === "localhost" || IPV4.test(address));
}

// ---------------------------------------------------------------------------------------------
// Message templates
// ---------------------------------------------------------------------------------------------

// Messages our own code throws with a constant text (server/ and src/); a test reads the source to
// keep this current.
const APP_MESSAGES = new Set([
  "Engine returned an invalid outcome, evidence metadata, or factors.",
  "Narration does not match the engine outcome.",
  "Response does not match the selected animals and engine outcome.",
  "This outcome does not have a narrated finish.",
  "Environmental outcome evidence is missing.",
  "Scored size evidence is missing.",
  "Engine returned an invalid result.",
  "This outcome requires an explanation, not narration.",
  "Set ANTHROPIC_API_KEY to enable narration.",
  "The configured Anthropic API base URL is invalid.",
  "No sourced evidence is available for narration.",
  "Narrated outcome does not match the engine.",
  "Narration text failed deterministic checks.",
  "Narration failed validation after one corrective retry.",
  "Narration provider request failed or timed out.",
  "Narration provider returned invalid JSON, an invalid beat schema, or unsupported evidence.",
  "NARRATION_DAILY_CAP must be a non-negative safe integer.",
  "NARRATION_PER_CLIENT_DAILY_CAP must be a non-negative safe integer.",
  "Daily narration provider-call cap reached. All attempts, including retries, count. Try again after midnight UTC.",
  "Per-client daily narration limit reached. Try again after midnight UTC.",
  "Jev request unavailable.",
  "PORT environment variable is required but was not provided.",
  "TRUST_PROXY_HOPS must be an integer from 0 to 10.",
]);

// The `error.type` values of the Anthropic API's error body.
const ANTHROPIC_ERROR_TYPES = new Set([
  "authentication_error", "permission_error", "not_found_error", "request_too_large", "rate_limit_error", "api_error",
  "overloaded_error", "invalid_request_error", "billing_error", "timeout_error",
]);

type Template = {
  pattern: RegExp;
  // The text to write, or undefined if a captured part is not from its fixed set.
  emit: (match: RegExpExecArray) => string | undefined;
  // It writes a fixed text, so it is also tried on long text.
  fixed?: true;
};

// A template whose whole text is a fixed string: the input is written as it is.
const exact = (pattern: RegExp): Template => ({ pattern, emit: (match) => match[0] });
// A template that writes a fixed text and never any of what it matched.
const text = (pattern: RegExp, written: string): Template => ({ pattern, emit: () => written, fixed: true });

const TEMPLATES: Template[] = [
  // net and undici: `<syscall> <code>`, then ` <ipv4>:<port>` only if that is exactly what follows
  {
    pattern: /^(connect|read|write|getaddrinfo|listen|bind) (E[A-Z_]{2,20})(?: (.{1,260}))?$/,
    emit: (match) => {
      if (!E_CODES.has(match[2]!)) return undefined;
      return `${match[1]} ${match[2]}${match[3] !== undefined && IPV4_PORT.test(match[3]) ? ` ${match[3]}` : ""}`;
    },
  },
  {
    pattern: /^listen EADDRINUSE: address already in use(?: (.{1,100}))?$/,
    emit: (match) => `listen EADDRINUSE: address already in use${match[1] !== undefined && IPV4_PORT.test(match[1]) ? ` ${match[1]}` : ""}`,
  },
  exact(/^socket hang up$/),
  exact(/^fetch failed$/),
  exact(/^Connection error\.$/),
  exact(/^Request timed out\.$/),
  exact(/^Request was aborted\.$/),
  exact(/^(?:The|This) operation was aborted(?: due to timeout)?\.?$/),
  // pg: no identifier is written
  text(/^relation "[^"\r\n]{1,200}" does not exist$/, "relation does not exist"),
  text(/^column "[^"\r\n]{1,200}"(?: of relation "[^"\r\n]{1,200}")? does not exist$/, "column does not exist"),
  text(/^duplicate key value violates unique constraint "[^"\r\n]{1,200}"$/, "duplicate key violates unique constraint"),
  text(/^password authentication failed for user "[^"\r\n]{1,200}"$/, "password authentication failed"),
  exact(/^canceling statement due to statement timeout$/),
  exact(/^Connection terminated(?: unexpectedly| due to connection timeout)?$/),
  exact(/^Query read timeout$/),
  exact(/^timeout exceeded when trying to connect$/),
  exact(/^terminating connection due to administrator command$/),
  exact(/^sorry, too many clients already$/),
  // drizzle: the message is the query and its parameters, so only the fact is written (the cause has the pg error)
  text(/^Failed query: /, "Failed query"),
  // js: no name is written
  {
    pattern: /^Cannot (read|set) properties of (undefined|null) \((?:reading|setting) '.{1,200}'\)$/,
    emit: (match) => `Cannot ${match[1]} properties of ${match[2]}`,
    fixed: true,
  },
  text(/^.{1,200} is not a function$/, "value is not a function"),
  text(/^[A-Za-z_$][\w$]{0,80} is not defined$/, "reference is not defined"),
  exact(/^Unexpected end of JSON input$/),
  text(/^Unexpected token .{1,200} is not valid JSON$/, INVALID_JSON),
  text(/^(?:Expected|Unexpected) .{0,200} (?:in|after) JSON at position \d+/, INVALID_JSON),
  // the Anthropic SDK: `<status> <json body>`; only the status and the error type, from a fixed set, are written
  {
    pattern: /^(\d{3}) \{"type":"error","error":\{"type":"([a-z_]{1,40})"/,
    emit: (match) => (ANTHROPIC_ERROR_TYPES.has(match[2]!) ? `${match[1]} ${match[2]}` : undefined),
    fixed: true,
  },
  exact(/^\d{3} status code \(no body\)$/),
  exact(/^Narration provider returned HTTP \d{3}\.$/),
  // body-parser
  exact(/^request entity too large$/),
  text(/^unsupported content encoding ".*"$/, "unsupported content encoding"),
];

function gateMessage(input: string): string {
  if (input === "") return "";
  if (input.length > MAX_FIXED_TEXT) return WITHHELD;
  const long = input.length > MAX_TEMPLATE_TEXT;
  if (!long && APP_MESSAGES.has(input)) return input;
  for (const template of TEMPLATES) {
    if (long && !template.fixed) continue;
    const match = template.pattern.exec(input);
    if (!match) continue;
    const emitted = template.emit(match);
    if (emitted !== undefined) return emitted;
  }
  return WITHHELD;
}

// ---------------------------------------------------------------------------------------------
// Property reads
// ---------------------------------------------------------------------------------------------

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
  if (typeof message === "number" || typeof message === "boolean") return String(message);
  return "";
}

function isObjectLike(value: unknown): value is object {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

// ---------------------------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------------------------

// A V8 frame: an optional function name (`async `, `new `, `[as name]`) and "(", then a path, then
// :line:column. The function name is only matched, never written. The path has no ":" or
// parentheses, so the match is linear.
const FRAME = /^ +at (?:(?:async |new )?[\w$.<>[\]]{1,80}(?: \[as [A-Za-z_$][\w$]{0,40}\])? \()?((?:file:\/\/)?\/[^:()\r\n]{1,400}|node:[\w/.-]{1,100}):(\d{1,7}):(\d{1,7})\)?$/;
const SEGMENT = /^[\w.@+-]+$/;
const DOTS = /^\.+$/;
const BUILTINS = new Set(builtinModules);

function segmentsOk(path: string): boolean {
  const segments = path.split("/");
  return segments.length <= MAX_SEGMENTS && segments.every((segment) => SEGMENT.test(segment) && !DOTS.test(segment));
}

// The real path of a file that exists, or null; cached (a bounded number of paths) so a hostile stack
// cannot make the same lookups over and over.
const realFiles = new Map<string, string | null>();
function realFile(path: string): string | null {
  const cached = realFiles.get(path);
  if (cached !== undefined) return cached;
  let found: string | null = null;
  try {
    const real = realpathSync(path);
    if (statSync(real).isFile()) found = real;
  } catch {
    // Not there, or not readable: not a frame.
  }
  if (realFiles.size >= MAX_CACHED_PATHS) realFiles.clear();
  realFiles.set(path, found);
  return found;
}

// The path to write for a frame, or undefined: `node:<builtin>`, or a file that exists under the app
// root (after resolving symlinks), relative to it.
function framePath(path: string, prefix: string): string | undefined {
  if (path.startsWith("node:")) return BUILTINS.has(path.slice(5)) ? path : undefined;
  const bare = path.startsWith("file://") ? path.slice(7) : path;
  if (!bare.startsWith(prefix) || !segmentsOk(bare.slice(prefix.length))) return undefined;
  const real = realFile(bare);
  if (real === null || !real.startsWith(prefix)) return undefined;
  const relative = real.slice(prefix.length);
  return segmentsOk(relative) ? relative : undefined;
}

// Where the header of the stack ends, or -1 if it is not `<name>: <rawMessage>` (or just `<name>` for
// an empty message). The header is the first lines of the stack: V8 puts the message in it whole,
// line breaks included, so the lines of the message are not frames.
function headerEnd(stack: string, rawMessage: string): number {
  let end: number;
  if (rawMessage === "") {
    const first = stack.slice(0, MAX_HEADER_NAME + 1).search(LINE_BREAK);
    end = first === -1 ? Math.min(stack.length, MAX_HEADER_NAME + 1) : first;
    if (end > MAX_HEADER_NAME || stack.slice(0, end).includes(":")) return -1;
  } else {
    const separator = stack.slice(0, MAX_HEADER_NAME + 2).indexOf(": ");
    const starts = separator === -1 ? [0] : [separator + 2, 0];
    const at = starts.find((start) => stack.startsWith(rawMessage, start));
    if (at === undefined) return -1;
    if (at !== 0 && LINE_BREAK.test(stack.slice(0, at))) return -1;
    end = at + rawMessage.length;
  }
  // The header must end here: at the end of the stack or at a line break.
  return end === stack.length || LINE_BREAK.test(stack.charAt(end)) ? end : -1;
}

function frames(stack: string, rawMessage: string, prefix: string): string[] {
  const end = headerEnd(stack, rawMessage);
  if (end === -1) return [];
  const lines = stack.slice(end, end + MAX_STACK_BODY).split(LINE_BREAK);
  const kept: string[] = [];
  for (let i = 0; i < lines.length && i < MAX_STACK_LINES && kept.length < MAX_FRAMES; i++) {
    const line = lines[i]!;
    if (line.length > MAX_LINE) continue;
    const match = FRAME.exec(line);
    if (!match) continue;
    const relative = framePath(match[1]!, prefix);
    if (relative !== undefined) kept.push(`    at ${relative}:${match[2]}:${match[3]}`);
  }
  return kept;
}

// ---------------------------------------------------------------------------------------------
// The serializer
// ---------------------------------------------------------------------------------------------

type Walk = { seen: Set<object>; nodes: number; prefix: string };

// The first MAX_AGGREGATE_ERRORS entries, each read under its own guard.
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
  if (!isObjectLike(value)) return { type: "Error", message: gateMessage(coerceMessage(value)) };
  walk.seen.add(value);
  const type = typeOf(value);
  const rawMessage = coerceMessage(read(value, "message"));
  const message = gateMessage(rawMessage);
  const result: Record<string, unknown> = { type, message };

  const code = read(value, "code");
  if (allowedCode(code, type)) result["code"] = code;
  for (const key of ["status", "statusCode", "errno"]) {
    const number = read(value, key);
    if (Number.isInteger(number)) result[key] = number;
  }
  const syscall = read(value, "syscall");
  if (typeof syscall === "string" && SYSCALLS.has(syscall)) result["syscall"] = syscall;
  const address = read(value, "address");
  if (allowedAddress(address)) result["address"] = address;
  const port = read(value, "port");
  if (Number.isInteger(port)) result["port"] = port;

  const stack = read(value, "stack");
  if (typeof stack === "string") {
    const body = frames(stack, rawMessage, walk.prefix);
    const header = message === "" ? type : `${type}: ${message}`;
    result["stack"] = body.length > 0 ? `${header}\n${body.join("\n")}` : header;
  }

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

// The app root: the directory with pnpm-workspace.yaml, found by walking up from `start`, so frames
// under the repo's node_modules are kept whatever the working directory is; else `start` itself. Real
// paths, since frames are compared with real paths.
export function findAppRoot(start: string): string {
  let base = start;
  try {
    base = realpathSync(start);
  } catch {
    // Use it as it is.
  }
  let directory = base;
  for (let i = 0; i < 64; i++) {
    try {
      if (existsSync(join(directory, "pnpm-workspace.yaml"))) return directory;
    } catch {
      // Not readable: keep walking.
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return base;
}

// A serializer whose frames are the ones under `root`. `errSerializer` below uses the app root.
export function createErrSerializer(root: string): (value: unknown) => unknown {
  const prefix = root.endsWith("/") ? root : `${root}/`;
  return (value) => {
    if (value === undefined || value === null) return value;
    return allow(value, 0, { seen: new Set(), nodes: 0, prefix });
  };
}

export const errSerializer = createErrSerializer(findAppRoot(process.cwd()));

// The templated message of an error, for the top-level `msg`. pino reads err.message itself when it
// has no message string, which bypasses the serializer, so lib/logger.ts gives it this instead. It
// reads `message` for any object or function, whatever `"message" in value` says, and a getter that
// throws gives "". Anything that is not an object or function gives "".
export function safeLogMessage(value: unknown): string {
  if (!isObjectLike(value)) return "";
  return gateMessage(coerceMessage(read(value, "message")));
}

// The arguments the logger hands to pino for logger.<level>(...args). pino derives the top-level msg
// from an error when there is no message string:
//   logger.error(err)            msg = err.message
//   logger.error({ err })        msg = err.message, unless the object has its own msg
// and it reads `err` and `msg` from the object as it goes. So when there is no message argument:
//   - an Error is handed over as { err: error } with the templated message as msg (or "error" if that
//     is empty), so pino never classifies or reads the original object itself;
//   - an object or function is copied once with its own getters read once, and pino gets the copy, so
//     a getter that answers differently cannot give pino another `err` or `msg`; if the copy has an
//     `err` that is an object or function and no `msg`, it gets the templated message of that err.
// Everything else (a message argument, a string, no error) is passed on as it is. An object that only
// looks like an error (a name, a message, a stack) is not an error here and gets no msg. A getter or
// trap that throws never breaks the call: the line is then `{}` with the message "error".
export function prepareLogArgs(args: readonly unknown[]): unknown[] {
  try {
    const [first, second] = args;
    if (second !== undefined || !isObjectLike(first)) return [...args];
    if (first instanceof Error) return [{ err: first }, safeLogMessage(first) || "error", ...args.slice(2)];
    const snapshot: Record<string, unknown> = { ...first };
    if (snapshot["msg"] !== undefined) return [snapshot, ...args.slice(1)];
    const err = snapshot["err"];
    if (isObjectLike(err)) return [snapshot, safeLogMessage(err) || "error", ...args.slice(2)];
    return [snapshot, ...args.slice(1)];
  } catch {
    return [{}, "error", ...args.slice(2)];
  }
}
