// The `err` serializer. It is an allowlist of output: it never emits text that could hold a secret,
// rather than trying to spot secrets in text it emits. A message is written only if it is one of a
// list of known templates; every other field only if it has an exact shape from a fixed list.
//
// pino's default serializer prints every own property of an error. A database or provider error can
// carry a connection string, query parameters or a whole request config with headers. Here, per
// error, only these are written:
//
//   type       the name of the error's prototype's constructor, only if `err instanceof Error` and the
//              name is on LISTED_TYPES (a trailing bundler suffix such as the 2 in NotFoundError2 is
//              ignored); else "Error". A plain object, a function or a Proxy cannot claim a name.
//   message    a known template, see below, else "[message withheld]"
//   code       a number; E..., ERR_... or UND_ERR_... (Node's and undici's); a five character SQLSTATE
//              on a DatabaseError; a code our own FightError throws
//   status, statusCode, errno, port   a finite integer
//   syscall    a name from a fixed list
//   address    an IP literal or "localhost"
//   requestId  the SDK's requestID / request_id, only if it is req_ and 8-64 letters and digits
//   stack      the type and the message, then the frames, see below
//   cause      the same, up to three levels deep, cycle safe
//   errors     on a real AggregateError only: its first three entries, the same way
//
// At most MAX_NODES errors are written in all, so a wide tree cannot make one huge line. Everything
// else on the error is ignored: config, headers, request, response, detail, params, query and so on.
//
// Messages. The message is read once and coerced to a string (a string stays, a number or boolean
// goes through String(), anything else is ""). An empty message stays empty. Otherwise the whole
// string is matched against TEMPLATES, in order, and each one either writes the text itself, when
// every part it captured has a strict shape (a lower-case identifier, an IP, a port, a host), or
// writes a fixed text that never contains any of the input (a JSON parse error, an Anthropic error
// body, body-parser's unsupported encoding). Text of more than 300 characters is withheld, except
// that the fixed-text templates are also tried on text up to 20,000 characters. Text that matches no
// template is withheld: there is no list of bad words or characters to get around.
//
// Stacks are never V8's text. The output is `type: message` and then the frames parsed from
// error.stack. A frame is kept only if it matches FRAME and its path is under the app root (the real
// path of the working directory, taken once at startup) or is a node: builtin; it is rewritten from
// what matched, with the path relative to the root. No other scheme, path or free text can appear.
// At most 20 frames are kept. The header of the stack must be `<name>: <the message we read>`, else
// (the message was changed after the stack was built, or the getter answers differently each time) no
// frames are taken, and the lines of a multi-line message are never read as frames.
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
//   - Function names and file paths inside the app root are our own code, not data, so they are
//     written as they are (within the frame shape).
//   - A host in a connect error, an identifier in a pg error and a property name in "Cannot read
//     properties" are written as they are, within their shapes.
//   - Text a caller writes itself is not touched: logger.error("failed " + err.message), format
//     arguments and extra keys on a log object bypass the serializer. Always pass the error as `err`.
//
// The matching is anchored and every quantifier is bounded, over text of at most 20,000 characters
// (300 for the templates that write what they matched); the stack parser reads at most 20,000
// characters, 200 lines and 600 characters a line. The cost is linear in the length.
import { realpathSync } from "node:fs";
import { builtinModules } from "node:module";
import { isIP } from "node:net";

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
// code, syscall, address, request id
// ---------------------------------------------------------------------------------------------

const CODE_FAMILIES = [/^E[A-Z]{2,15}(?:_[A-Z]{2,15})?$/, /^ERR_[A-Z0-9_]{1,60}$/, /^UND_ERR_[A-Z_]{1,40}$/];
const SQLSTATE = /^[0-9A-Z]{5}$/;
// The codes server/ and src/ throw with `new FightError(code, ...)`; a test reads the source to keep this current.
const FIGHT_CODES = new Set([
  "INVALID_ENGINE_OUTPUT", "INVALID_NARRATION", "INVALID_SCORING_INPUT", "NARRATION_NOT_APPLICABLE", "LLM_NOT_CONFIGURED", "LLM_CONFIGURATION",
  "LLM_PROVIDER_FAILURE", "NARRATION_CAP_CONFIGURATION", "NARRATION_DAILY_CAP_REACHED", "NARRATION_CLIENT_CAP_REACHED",
]);
const SYSCALLS = new Set([
  "connect", "getaddrinfo", "read", "write", "open", "close", "listen", "bind", "accept", "spawn", "stat", "lstat", "unlink", "mkdir",
  "rename", "access", "shutdown", "writev", "readv", "fsync",
]);
const REQUEST_ID = /^req_[A-Za-z0-9]{8,64}$/;

function allowedCode(code: unknown, type: string): boolean {
  if (typeof code === "number") return Number.isFinite(code);
  if (typeof code !== "string") return false;
  if (CODE_FAMILIES.some((family) => family.test(code))) return true;
  if (type === "DatabaseError" && SQLSTATE.test(code)) return true;
  return type === "FightError" && FIGHT_CODES.has(code);
}

function allowedAddress(address: unknown): address is string {
  return typeof address === "string" && address.length <= 45 && (address === "localhost" || (!address.includes("%") && isIP(address) !== 0));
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

type Template = {
  pattern: RegExp;
  // The text to write, or undefined if a captured part does not have its strict shape.
  emit: (match: RegExpExecArray) => string | undefined;
  // It writes a fixed text, so it is also tried on long text.
  fixed?: true;
};

const raw = (pattern: RegExp): Template => ({ pattern, emit: (match) => match[0] });
const fixed = (pattern: RegExp, text: string | ((match: RegExpExecArray) => string)): Template => ({
  pattern,
  emit: (match) => (typeof text === "string" ? text : text(match)),
  fixed: true,
});

// A connect, read, getaddrinfo ... error ends in nothing, a lower-case host, or ip:port.
function isNetworkTail(tail: string): boolean {
  if (/^[a-z0-9.-]{1,253}$/.test(tail)) return true;
  const colon = tail.lastIndexOf(":");
  return colon > 0 && /^\d{1,5}$/.test(tail.slice(colon + 1)) && isIP(tail.slice(0, colon)) !== 0;
}

const IDENT = "[a-z_][a-z0-9_]{0,62}";
const JSIDENT = "[A-Za-z_$][\\w$]{0,40}";

const TEMPLATES: Template[] = [
  // net and undici
  {
    pattern: /^(?:connect|read|write|getaddrinfo|listen|bind) E[A-Z]{2,15}(?:_[A-Z]{2,15})?(?: (.{1,260}))?$/,
    emit: (match) => (match[1] === undefined || isNetworkTail(match[1]) ? match[0] : undefined),
  },
  {
    pattern: /^listen EADDRINUSE: address already in use (.{1,60}):(\d{1,5})$/,
    emit: (match) => (isIP(match[1]!) !== 0 ? match[0] : undefined),
  },
  raw(/^socket hang up$/),
  raw(/^fetch failed$/),
  raw(/^Connection error\.$/),
  raw(/^Request timed out\.$/),
  raw(/^Request was aborted\.$/),
  raw(/^(?:The|This) operation was aborted(?: due to timeout)?\.?$/),
  // pg
  raw(new RegExp(`^relation "${IDENT}" does not exist$`)),
  raw(new RegExp(`^column "${IDENT}"(?: of relation "${IDENT}")? does not exist$`)),
  raw(new RegExp(`^duplicate key value violates unique constraint "${IDENT}"$`)),
  raw(/^canceling statement due to statement timeout$/),
  raw(new RegExp(`^password authentication failed for user "${IDENT}"$`)),
  raw(/^Connection terminated(?: unexpectedly| due to connection timeout)?$/),
  raw(/^Query read timeout$/),
  raw(/^timeout exceeded when trying to connect$/),
  raw(/^terminating connection due to administrator command$/),
  raw(/^sorry, too many clients already$/),
  // drizzle: the message is the query and its parameters, so only the fact is written (the cause has the pg error)
  fixed(/^Failed query: /, "Failed query"),
  // js
  raw(new RegExp(`^Cannot read properties of (?:undefined|null) \\(reading '${JSIDENT}'\\)$`)),
  raw(new RegExp(`^${JSIDENT}(?:\\.${JSIDENT}){0,4} is not a function$`)),
  raw(new RegExp(`^${JSIDENT} is not defined$`)),
  raw(/^Unexpected end of JSON input$/),
  fixed(/^Unexpected token .{1,200} is not valid JSON$/, INVALID_JSON),
  fixed(/^(?:Expected|Unexpected) .{0,200} (?:in|after) JSON at position \d+/, INVALID_JSON),
  // the Anthropic SDK: `<status> <json body>`; only the status and the error type are written
  fixed(/^(\d{3}) \{"type":"error","error":\{"type":"([a-z_]{1,40})"/, (match) => `${match[1]} ${match[2]}`),
  raw(/^\d{3} status code \(no body\)$/),
  raw(/^Narration provider returned HTTP \d{3}\.$/),
  // body-parser
  raw(/^request entity too large$/),
  fixed(/^unsupported content encoding ".*"$/, "unsupported content encoding"),
];

function gateMessage(text: string): string {
  if (text === "") return "";
  if (text.length > MAX_FIXED_TEXT) return WITHHELD;
  const long = text.length > MAX_TEMPLATE_TEXT;
  if (!long && APP_MESSAGES.has(text)) return text;
  for (const template of TEMPLATES) {
    if (long && !template.fixed) continue;
    const match = template.pattern.exec(text);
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

// A V8 frame: an optional `async ` or `new `, function name and `[as name]`, and "(", then a path,
// then :line:column. The path has no ":" or parentheses, so the match is linear.
const FRAME = /^ +at (?:(?:(async|new) )?([\w$.<>[\]]{1,80})(?: \[as ([A-Za-z_$][\w$]{0,40})\])? \()?((?:file:\/\/)?\/[^:()\r\n]{1,400}|node:[\w/.-]{1,100}):(\d{1,7}):(\d{1,7})\)?$/;
const SEGMENT = /^[\w.@+-]+$/;
const DOTS = /^\.+$/;
const BUILTINS = new Set(builtinModules);

function segmentsOk(path: string): boolean {
  const segments = path.split("/");
  return segments.length <= MAX_SEGMENTS && segments.every((segment) => SEGMENT.test(segment) && !DOTS.test(segment));
}

// The path to write for a frame, or undefined: a node: builtin as it is, a path under the app root
// relative to it.
function framePath(path: string, prefix: string): string | undefined {
  if (path.startsWith("node:")) {
    const name = path.slice(5);
    return (name.startsWith("internal/") || BUILTINS.has(name)) && segmentsOk(name) ? path : undefined;
  }
  const bare = path.startsWith("file://") ? path.slice(7) : path;
  if (!bare.startsWith(prefix)) return undefined;
  const relative = bare.slice(prefix.length);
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
    const [, keyword, fn, alias, path, row, column] = match;
    const relative = framePath(path!, prefix);
    if (relative === undefined) continue;
    const place = `${relative}:${row}:${column}`;
    kept.push(fn ? `    at ${keyword ? `${keyword} ` : ""}${fn}${alias ? ` [as ${alias}]` : ""} (${place})` : `    at ${place}`);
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
  for (const key of ["requestID", "request_id"]) {
    const requestId = read(value, key);
    if (typeof requestId === "string" && REQUEST_ID.test(requestId)) {
      result["requestId"] = requestId;
      break;
    }
  }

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

function rootPrefix(root: string): string {
  return root.endsWith("/") ? root : `${root}/`;
}

// A serializer whose frames are the ones under `root`. `errSerializer` below uses the working directory.
export function createErrSerializer(root: string): (value: unknown) => unknown {
  const prefix = rootPrefix(root);
  return (value) => {
    if (value === undefined || value === null) return value;
    return allow(value, 0, { seen: new Set(), nodes: 0, prefix });
  };
}

function appRoot(): string {
  try {
    return realpathSync(process.cwd());
  } catch {
    return process.cwd();
  }
}

export const errSerializer = createErrSerializer(appRoot());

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
//   - an Error gets the templated message as msg (or "error" if that is empty), so pino never reads it;
//   - an object or function is copied once with its own getters read once, and pino gets the copy, so
//     a getter that answers differently cannot give pino another `err` or `msg`; if the copy has an
//     `err` that is an object or function and no `msg`, it gets the templated message of that err.
// Everything else (a message argument, a string, no error) is passed on as it is. An object that only
// looks like an error (a name, a message, a stack) is not an error here and gets no msg.
export function prepareLogArgs(args: readonly unknown[]): unknown[] {
  const [first, second] = args;
  if (second !== undefined || !isObjectLike(first)) return [...args];
  if (first instanceof Error) return [first, safeLogMessage(first) || "error", ...args.slice(2)];
  let snapshot: Record<string, unknown>;
  try {
    snapshot = { ...first };
  } catch {
    return [{}, "error", ...args.slice(2)];
  }
  if (snapshot["msg"] !== undefined) return [snapshot, ...args.slice(1)];
  const err = snapshot["err"];
  if (isObjectLike(err)) return [snapshot, safeLogMessage(err) || "error", ...args.slice(2)];
  return [snapshot, ...args.slice(1)];
}
