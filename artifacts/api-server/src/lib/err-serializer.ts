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
//   code       a safe integer; or a code from a fixed list (Node's E..., a few ERR_..., undici's UND_ERR_...);
//              or, on a DatabaseError, a SQLSTATE from a list of common ones; or a code our own FightError throws
//   sqlstateClass   on a DatabaseError whose SQLSTATE is not on that list: only its two-character class
//   status, statusCode, errno, port   an integer in its range (status 100-599, errno -4096-0, port 1-65535)
//   syscall    a name from a fixed list
//   address    an IPv4 dotted quad (no leading zeros), or "localhost" (IPv6 is left out)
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
// A genuine Anthropic SDK error (`instanceof APIError`) is the exception: its message holds the provider's own
// text, so it is not matched at all for a type. The status (an integer of 100-599) and the `type` field (from a
// fixed set) are read from the error and written as `<status> <type>`; any other type is withheld. Its class name
// is the nearest listed class up its chain (the SDK has a class for each error code, all extending the class of their
// status). Text that matches no template is "[message withheld]": there is no list of bad words or characters
// to get around. Text of more than 300 characters is withheld, except that the fixed-text templates
// are also tried on text up to 20,000 characters.
//
// Stacks are never V8's text. The output is `type: message` and then the frames parsed from
// error.stack. A frame is kept only if it matches FRAME, and its path, once resolved with realpath,
// is a code file (.js .mjs .cjs .ts .tsx .mts .cts) that exists under the app root (so a symlink that
// points out of it is dropped, and so is package.json or anything else that is not code), or it is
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
// The whole serializer is guarded: if anything in it throws (a Proxy trap, say), the result is
// { type: "Error", message: "[serializer failed]" }.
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
import { AnthropicError, APIError } from "@anthropic-ai/sdk";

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
  "CredentialsError", "PaymentRequiredError", "RequestTimeoutError", "PreconditionFailedError", "ContentTooLargeError",
  "RequestHeaderFieldsTooLargeError", "ClientClosedRequestError", "NotImplementedError", "ServiceUnavailableError", "GatewayTimeoutError",
  "OverloadedError",
  // fetch and timers
  "AbortError", "TimeoutError",
  // ours
  "FightError", "JevRequestError",
]);

// A name on the list, ignoring a trailing bundler suffix (the 2 in NotFoundError2), else undefined.
function listedName(name: unknown): string | undefined {
  if (typeof name !== "string") return undefined;
  if (LISTED_TYPES.has(name)) return name;
  const base = name.replace(/\d{1,3}$/, "");
  return LISTED_TYPES.has(base) ? base : undefined;
}

// `value instanceof` one of the SDK's classes, false if a getPrototypeOf trap throws.
function isSdkError(value: object): boolean {
  try {
    return value instanceof AnthropicError;
  } catch {
    return false;
  }
}
function isSdkApiError(value: object): boolean {
  try {
    return value instanceof APIError;
  } catch {
    return false;
  }
}

function typeOf(source: object): string {
  try {
    if (!(source instanceof Error)) return "Error";
    let prototype = Object.getPrototypeOf(source) as { constructor?: { name?: unknown } } | null;
    const own = listedName(prototype?.constructor?.name);
    if (own !== undefined) return own;
    // The SDK has a class for each error code it knows (`BetaRegionNotSupportedError`, 60 or so, more in every
    // release), all of them extending the class of their status: written as the nearest class up the chain that is listed.
    if (isSdkError(source)) {
      for (let depth = 0; depth < 8 && prototype !== null && prototype !== undefined; depth++) {
        prototype = Object.getPrototypeOf(prototype) as typeof prototype;
        const inherited = listedName(prototype?.constructor?.name);
        if (inherited !== undefined) return inherited;
      }
    }
    return "Error";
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
// The common SQLSTATEs a pg DatabaseError carries, written in full. Any other code of a known class
// (connection, data, integrity, transaction, auth, rollback, syntax and access, resources, state,
// timeout, I/O, internal, PL/pgSQL) is reduced to its two-character class, so the three characters
// after it, which are free, are never copied.
const SQLSTATES = new Set([
  "08000", "08001", "08003", "08004", "08006", "08P01", "22001", "22003", "22007", "22012", "22P02", "23502", "23503", "23505", "23514", "25P02",
  "28000", "28P01", "3D000", "40001", "40P01", "42501", "42601", "42703", "42704", "42P01", "42P07", "53000", "53100", "53200", "53300", "54000",
  "55P03", "57014", "57P01", "57P02", "57P03", "58000", "XX000",
]);
const SQLSTATE_CLASS = /^(08|22|23|25|28|40|42|53|54|55|57|58|XX|P0)[0-9A-Z]{3}$/;
// The codes server/ and src/ throw with `new FightError(code, ...)`; a test reads the source to keep this current.
const FIGHT_CODES = new Set([
  "INVALID_ENGINE_OUTPUT", "INVALID_NARRATION", "INVALID_SCORING_INPUT", "NARRATION_NOT_APPLICABLE", "LLM_NOT_CONFIGURED", "LLM_CONFIGURATION",
  "LLM_PROVIDER_FAILURE", "NARRATION_CAP_CONFIGURATION", "NARRATION_DAILY_CAP_REACHED", "NARRATION_CLIENT_CAP_REACHED",
]);
const SYSCALLS = new Set([
  "connect", "getaddrinfo", "read", "write", "open", "close", "listen", "bind", "accept", "spawn", "stat", "lstat", "unlink", "mkdir",
  "rename", "access", "shutdown", "writev", "readv", "fsync",
]);

// 0-255 with no leading zero.
const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]\\d|\\d)";
const IPV4 = new RegExp(`^${OCTET}(?:\\.${OCTET}){3}$`);
const IPV4_PORT = new RegExp(`^${OCTET}(?:\\.${OCTET}){3}:([1-9]\\d{0,4})$`);

// `<ipv4>:<port>` with a port of 1-65535 and no leading zero, else false.
function isIpv4Port(text: string): boolean {
  const match = IPV4_PORT.exec(text);
  return match !== null && Number(match[1]) >= 1 && Number(match[1]) <= 65535;
}

const inRange = (value: unknown, low: number, high: number): value is number => Number.isInteger(value) && (value as number) >= low && (value as number) <= high;

function allowedCode(code: unknown, type: string): boolean {
  if (typeof code === "number") return Number.isSafeInteger(code);
  if (typeof code !== "string") return false;
  if (CODES.has(code)) return true;
  if (type === "DatabaseError") return SQLSTATES.has(code);
  return type === "FightError" && FIGHT_CODES.has(code);
}

// The class of a SQLSTATE that is not written in full, on a DatabaseError.
function sqlstateClass(code: unknown, type: string): string | undefined {
  if (type !== "DatabaseError" || typeof code !== "string") return undefined;
  return SQLSTATE_CLASS.exec(code)?.[1];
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
  // the eval tooling in server/ (pnpm eval) and the diagnostic journal it reads
  "Invalid base URL.",
  "A remote eval target must use https so EVAL_TOKEN is never sent in cleartext.",
  "--runs must be 1, 2 or 3.",
  "A remote target requires EVAL_TOKEN (the same value the server has). Set it in .env.",
  "Build ID mismatch. STOPPED before the next fight; restart the API and rerun.",
  "The server build ID changed during the run (a redeploy). STOPPED before the next fight; rerun.",
  "Invalid Retry-After header.",
  "Missing/invalid Jev eval telemetry; check that EVAL_TOKEN matches the server (or restart the current development API). Jev counts were not guessed from logs.",
  "Missing/invalid attempt telemetry; restart the current API. Pass rate was not guessed from logs.",
  "Diagnostic journal was truncated during evaluation.",
  "Diagnostic journal changed during evaluation.",
  "Missing or ambiguous server diagnostics. Run eval beside the current API in the same workspace; do not run overlapping identical matchups.",
  "Missing or inconsistent eval_diagnostics from the server; update and redeploy the server, then rerun.",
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
  // It writes a type that it read out of the text. Not used for an SDK error, whose own `type` field is read instead.
  typed?: true;
  // It writes "no body". Not used for an SDK error that has a body (fields `error` or `apiMessage`): the text is then the provider's.
  bodyless?: true;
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
      return `${match[1]} ${match[2]}${match[3] !== undefined && isIpv4Port(match[3]) ? ` ${match[3]}` : ""}`;
    },
  },
  {
    pattern: /^listen EADDRINUSE: address already in use(?: (.{1,100}))?$/,
    emit: (match) => `listen EADDRINUSE: address already in use${match[1] !== undefined && isIpv4Port(match[1]) ? ` ${match[1]}` : ""}`,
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
  text(/^database "[^"\r\n]{1,200}" does not exist$/, "database does not exist"),
  text(/^role "[^"\r\n]{1,200}" does not exist$/, "role does not exist"),
  text(/^syntax error(?: at or near .{1,200}| at end of input)$/, "syntax error"),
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
    typed: true,
  },
  // the Anthropic SDK 1.x: `<status> <text>` and then ` (error_code: <code>, request_id: <id>, path: <path>, type: <type>)`,
  // each part there only if present, then `\n\n<details as JSON>` only if the error has details beyond its code. The
  // text is the provider's own and is never written, nor are the code, the id, the path or the details; only the
  // status and the error type, from a fixed set. The brackets are taken at the first place they fit up to the end,
  // so a text of the provider's that looks like them can only choose one type of the same fixed set.
  {
    pattern: new RegExp(
      "^(\\d{3}) [\\s\\S]{0,20000}? \\((?:error_code: [A-Za-z0-9_.:-]{1,100}, )?(?:request_id: [A-Za-z0-9_-]{1,100}, )?" +
        "(?:path: /[^\\s()]{0,300}, )?type: ([a-z_]{1,40})\\)(?:\\n\\n[\\s\\S]{0,20000})?$",
    ),
    emit: (match) => (ANTHROPIC_ERROR_TYPES.has(match[2]!) ? `${match[1]} ${match[2]}` : undefined),
    fixed: true,
    typed: true,
  },
  { ...exact(/^\d{3} status code \(no body\)$/), bodyless: true },
  // the same, for a response with no body: only the status is written
  {
    pattern: /^(\d{3}) status code \(no body\) \((?:request_id: [A-Za-z0-9_-]{1,100}(?:, path: \/[^\s()]{0,300})?|path: \/[^\s()]{0,300})\)$/,
    emit: (match) => `${match[1]} status code (no body)`,
    fixed: true,
    bodyless: true,
  },
  exact(/^Narration provider returned HTTP \d{3}\.$/),
  // body-parser
  exact(/^request entity too large$/),
  text(/^unsupported content encoding ".*"$/, "unsupported content encoding"),
];

// `sdk` is given for a genuine SDK error: see `messageFor`.
function gateMessage(input: string, sdk?: { hasBody: boolean }): string {
  if (input === "") return "";
  if (input.length > MAX_FIXED_TEXT) return WITHHELD;
  const long = input.length > MAX_TEMPLATE_TEXT;
  if (!long && APP_MESSAGES.has(input)) return input;
  for (const template of TEMPLATES) {
    if (long && !template.fixed) continue;
    if (sdk && (template.typed || (template.bodyless && sdk.hasBody))) continue;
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

// The message to write for an error whose message text is `raw`. A genuine SDK error is not parsed: its message
// holds the provider's own text, which can end like the SDK's own brackets or start like its old JSON body, so
// the status and the type are read from its fields, the status as an integer and the type from the fixed set, and
// anything else is withheld. Any other error is matched against the templates.
function messageFor(value: object, raw: string): string {
  if (isSdkApiError(value)) {
    const status = read(value, "status");
    const type = read(value, "type");
    if (inRange(status, 100, 599) && typeof type === "string" && ANTHROPIC_ERROR_TYPES.has(type)) return `${status} ${type}`;
    // "No body" is for a response that had none: the error holds no parsed body and no message from one.
    // (A JSON body whose own message says so, whatever its type, has one of them.)
    const hasBody = read(value, "error") != null || read(value, "apiMessage") != null;
    return gateMessage(raw, { hasBody });
  }
  return gateMessage(raw);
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
const CODE_FILE = /\.(?:js|mjs|cjs|ts|tsx|mts|cts)$/;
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
function framePath(path: string, prefix: string | null): string | undefined {
  if (path.startsWith("node:")) return BUILTINS.has(path.slice(5)) ? path : undefined;
  if (prefix === null) return undefined;
  const bare = path.startsWith("file://") ? path.slice(7) : path;
  if (!bare.startsWith(prefix) || !segmentsOk(bare.slice(prefix.length))) return undefined;
  const real = realFile(bare);
  if (real === null || !real.startsWith(prefix) || !CODE_FILE.test(real)) return undefined;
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

function frames(stack: string, rawMessage: string, prefix: string | null): string[] {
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

type Walk = { seen: Set<object>; nodes: number; prefix: string | null };

// The first MAX_AGGREGATE_ERRORS entries, each read under its own guard.
function aggregateEntries(error: object): unknown[] {
  const entries: unknown[] = [];
  try {
    const list = read(error, "errors");
    if (!Array.isArray(list)) return entries;
    const length = Math.min(list.length, MAX_AGGREGATE_ERRORS);
    for (let i = 0; i < length; i++) {
      try {
        entries.push(list[i]);
      } catch {
        // An index getter that throws: skip that entry, keep the others.
      }
    }
  } catch {
    // A length that throws: keep what was read.
  }
  return entries;
}

// `value instanceof AggregateError`, false if a getPrototypeOf trap throws.
function isAggregateError(value: object): boolean {
  try {
    return value instanceof AggregateError;
  } catch {
    return false;
  }
}

function allow(value: unknown, depth: number, walk: Walk): Record<string, unknown> {
  walk.nodes++;
  if (!isObjectLike(value)) return { type: "Error", message: gateMessage(coerceMessage(value)) };
  walk.seen.add(value);
  const type = typeOf(value);
  const rawMessage = coerceMessage(read(value, "message"));
  const message = messageFor(value, rawMessage);
  const result: Record<string, unknown> = { type, message };

  const code = read(value, "code");
  if (allowedCode(code, type)) result["code"] = code;
  else {
    const sqlClass = sqlstateClass(code, type);
    if (sqlClass !== undefined) result["sqlstateClass"] = sqlClass;
  }
  for (const [key, low, high] of [["status", 100, 599], ["statusCode", 100, 599], ["errno", -4096, 0]] as const) {
    const number = read(value, key);
    if (inRange(number, low, high)) result[key] = number;
  }
  const syscall = read(value, "syscall");
  if (typeof syscall === "string" && SYSCALLS.has(syscall)) result["syscall"] = syscall;
  const address = read(value, "address");
  if (allowedAddress(address)) result["address"] = address;
  const port = read(value, "port");
  if (inRange(port, 1, 65535)) result["port"] = port;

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
    if (isAggregateError(value)) {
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
// A filesystem root (or an empty path) is never an app root: then no path frames are kept at all.
export function createErrSerializer(root: string): (value: unknown) => unknown {
  const trimmed = root.replace(/\/+$/, "");
  const prefix = trimmed === "" ? null : `${trimmed}/`;
  return (value) => {
    if (value === undefined || value === null) return value;
    try {
      return allow(value, 0, { seen: new Set(), nodes: 0, prefix });
    } catch {
      return { type: "Error", message: "[serializer failed]" };
    }
  };
}

export const errSerializer = createErrSerializer(findAppRoot(process.cwd()));

// The templated message of an error, for the top-level `msg`. pino reads err.message itself when it
// has no message string, which bypasses the serializer, so lib/logger.ts gives it this instead. It
// reads `message` for any object or function, whatever `"message" in value` says, and a getter that
// throws gives "". Anything that is not an object or function gives "".
export function safeLogMessage(value: unknown): string {
  if (!isObjectLike(value)) return "";
  return messageFor(value, coerceMessage(read(value, "message")));
}

// Whether the first argument of a log call is an error. Decided once, broadly, from signals that are
// each read under their own guard (a trap that throws counts as "no"): instanceof Error, the
// Object.prototype.toString tag, Error.isError where it exists, and an own `stack` or `message`. A
// Proxy that hides all four is indistinguishable from a plain object the caller chose to log.
function isErrorLike(value: object): boolean {
  const isError = (Error as { isError?: (value: unknown) => boolean }).isError;
  const signals: Array<() => boolean> = [
    () => value instanceof Error,
    () => Object.prototype.toString.call(value) === "[object Error]",
    () => typeof isError === "function" && isError(value) === true,
    () => {
      const keys = Reflect.ownKeys(value);
      return keys.includes("stack") || keys.includes("message");
    },
  ];
  return signals.some((signal) => {
    try {
      return signal();
    } catch {
      return false;
    }
  });
}

// The arguments the logger hands to pino for logger.<level>(...args). pino derives the top-level msg
// from an error when there is no message string:
//   logger.error(err)            msg = err.message
//   logger.error({ err })        msg = err.message, unless the object has its own msg
// and it reads `err` and `msg` from the object as it goes, and it takes an object with the shape of a
// request for a request. So:
//   - an error as the first argument (see isErrorLike) is always handed over as { err: error }, with
//     the message argument if there is one, else the templated message as msg (or "error" if that is
//     empty), so pino never classifies or reads the original object;
//   - any other object or function is copied once with its own getters read once, and pino gets the
//     copy; if there is no message argument and no own msg, and the copy has an `err` that is an object
//     or function, it gets the templated message of that err.
// Everything else (a string, no object) is passed on as it is. A getter or trap that throws never
// breaks the call: the line is then `{}` with the message argument, or "error".
export function prepareLogArgs(args: readonly unknown[]): unknown[] {
  try {
    const [first, second] = args;
    if (!isObjectLike(first)) return [...args];
    const hasMessage = second !== undefined;
    if (isErrorLike(first)) return [{ err: first }, hasMessage ? second : safeLogMessage(first) || "error", ...args.slice(2)];
    const snapshot: Record<string, unknown> = { ...first };
    if (hasMessage || snapshot["msg"] !== undefined) return [snapshot, ...args.slice(1)];
    const err = snapshot["err"];
    if (isObjectLike(err)) return [snapshot, safeLogMessage(err) || "error", ...args.slice(2)];
    return [snapshot, ...args.slice(1)];
  } catch {
    return [{}, args[1] !== undefined ? args[1] : "error", ...args.slice(2)];
  }
}
