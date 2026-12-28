// The `err` serializer. It is an allowlist of output: it never emits text that could hold a secret,
// rather than trying to spot secrets in text it emits.
//
// pino's default serializer prints every own property of an error. A database or provider error can
// carry a connection string, query parameters or a whole request config with headers. Here, per
// error, only these are written, each one only if it has the exact shape listed:
//
//   type        the constructor name, if it is a plain identifier (/^[A-Za-z_$][\w$]{0,63}$/), else "Error"
//   message     the message gate below
//   code        a finite number, or a string of 1-64 of A-Z 0-9 _ . -  (ECONNREFUSED, 23505)
//   status, statusCode, errno, port   a finite integer
//   syscall     1-32 lower-case letters and underscores
//   address     an IPv4 or IPv6 literal (no zone), or "localhost"
//   stack       the type and the gated message, then frames, see below
//   cause       the same, up to three levels deep, cycle safe
//   errors      on a real AggregateError only: its first three entries, the same way
//
// No more than MAX_NODES errors are written in all, so a wide tree cannot make one huge line.
// Everything else on the error is ignored: config, headers, request, response, detail, params, query.
//
// The message gate. The message is read once and coerced: a string stays, a number or boolean goes
// through String(), anything else is "". Then it is cut to 500 characters, and only then tested. It
// is written as it is only if every one of these holds, else it becomes "[message withheld]":
//   - it is one line;
//   - every character is a letter, a digit, a space, or one of  . , : ; ( ) [ ] _ - / ! # + *  (so no
//     quote, @, =, braces, ?, &, %, angle brackets, backtick, tab, non-ASCII or zero-width character);
//   - it has no "://";
//   - it has no run of 20 or more of A-Z a-z 0-9 + / _ - (a long token);
//   - it has none of: bearer, "basic ", authorization, token, secret, password, passwd, cookie,
//     api-key, api_key, apikey, private, sk-, ghp_, eyj (any case).
// A message that was cut and passed gets " …" appended. The gate is deliberately coarse: a message
// that mentions a keyword, holds a URL, a quote or JSON is withheld whole, and type, code, status and
// the frames stay to say what failed.
//
// The stack is never V8's text. It is rebuilt: `type: gated message`, then the frames parsed from
// error.stack. A frame is kept only if it matches FRAME, a local absolute path, a file:/// URL or a
// node: path, with a line and a column, and it is rewritten from the captured parts only
// (`    at fn (path:line:column)`), so no other scheme and no free text can appear. At most 20 frames
// are kept. The lines of the message are skipped, so a frame-shaped line inside a message is never
// taken for a frame: the header must be `<name>: <the message we read>`, else (the message was
// changed after the stack was built, or the getter answers differently each time) no frames are kept.
//
// "Once" is once per consumer, not once per log call: the serializer, the `msg` code in
// lib/logger.ts (implicitMessage) and V8 (which reads the getter again when it builds error.stack)
// each read it. A getter that answers differently each time can give each of them another value,
// and each of them gates what it gets.
//
// It expects the real Error, not pino-std-serializers' flattened copy of it (which folds the whole
// cause chain into message and stack): app.ts sets pino-http up so it is not wrapped.
//
// What this is not: a guarantee about text it does not touch. A caller who writes
// logger.error("failed " + err.message), or puts a secret in a format argument or another key,
// bypasses it; always pass the error as `err`. A secret in a message that none of the rules above
// catches (plain words, no keyword, no long token) would still be written, but a message is only
// written if it looks like a short plain sentence.
//
// Every step is a single pass or a bounded look at text that has been cut first (500 characters
// for a message, 20,000 for the stack body, 200 lines, 600 characters a line), so the cost is
// linear in the length.
import { isIP } from "node:net";

const MAX_MESSAGE = 500;
const MAX_STACK_BODY = 20_000;
const MAX_STACK_LINES = 200;
const MAX_LINE = 600;
const MAX_FRAMES = 20;
const MAX_HEADER_NAME = 100;
const MAX_CAUSE_DEPTH = 3;
const MAX_AGGREGATE_ERRORS = 3;
const MAX_NODES = 10;
const WITHHELD = "[message withheld]";

// \r\n, \n, \r and the Unicode line and paragraph separators (U+2028, U+2029), by code point so no escape is needed in source.
const LINE_BREAK = new RegExp(`\\r\\n|[\\n\\r${String.fromCharCode(0x2028, 0x2029)}]`);

const ALLOWED_CHARACTERS = /^[A-Za-z0-9 .,:;()[\]_\-/!#+*]*$/;
const LONG_RUN = /[A-Za-z0-9+/_-]{20}/;
const BLOCKED_WORDS = /bearer|basic |authorization|token|secret|password|passwd|cookie|api-key|api_key|apikey|private|sk-|ghp_|eyj/i;

const TYPE = /^[A-Za-z_$][\w$]{0,63}$/;
const CODE = /^[A-Z0-9_.-]{1,64}$/;
const SYSCALL = /^[a-z_]{1,32}$/;

// A V8 frame, strictly: an optional function name and "(", then a local absolute path, a file:///
// URL or a node: path, then :line:column. Every other scheme, space or odd character fails it.
const FRAME = /^\s+at (?:(?:async )?([A-Za-z_$<][\w$.<>[\] ]{0,120}) \()?((?:file:\/\/)?\/[\w.@+\-/]{1,300}|node:[\w/.-]{1,100}):(\d{1,7}):(\d{1,7})\)?$/;

function gateMessage(text: string): string {
  const cut = text.length > MAX_MESSAGE;
  const head = cut ? text.slice(0, MAX_MESSAGE) : text;
  if (!ALLOWED_CHARACTERS.test(head) || head.includes("://") || LONG_RUN.test(head) || BLOCKED_WORDS.test(head)) return WITHHELD;
  return cut ? `${head} …` : head;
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
  if (typeof message === "number" || typeof message === "boolean") return String(message);
  return "";
}

function isObjectLike(value: unknown): value is object {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

function describeType(source: object): string {
  const name = read(read(source, "constructor") as object, "name");
  return typeof name === "string" && TYPE.test(name) ? name : "Error";
}

// The frames of a stack, rebuilt. `rawMessage` is the message as the serializer read it.
function frames(stack: string, rawMessage: string): string[] {
  const end = headerEnd(stack, rawMessage);
  if (end === -1) return [];
  const body = stack.slice(end, end + MAX_STACK_BODY);
  const kept: string[] = [];
  const lines = body.split(LINE_BREAK);
  for (let i = 0; i < lines.length && i < MAX_STACK_LINES && kept.length < MAX_FRAMES; i++) {
    const line = lines[i]!;
    if (line.length > MAX_LINE) continue;
    const match = FRAME.exec(line);
    if (!match) continue;
    const [, fn, path, row, column] = match;
    kept.push(fn ? `    at ${fn} (${path}:${row}:${column})` : `    at ${path}:${row}:${column}`);
  }
  return kept;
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
    const sep = stack.slice(0, MAX_HEADER_NAME + 2).indexOf(": ");
    const starts = sep === -1 ? [0] : [sep + 2, 0];
    const at = starts.find((start) => stack.startsWith(rawMessage, start));
    if (at === undefined) return -1;
    if (at !== 0 && LINE_BREAK.test(stack.slice(0, at))) return -1;
    end = at + rawMessage.length;
  }
  // The header must end here: at the end of the stack or at a line break.
  return end === stack.length || LINE_BREAK.test(stack.charAt(end)) ? end : -1;
}

function rebuildStack(stack: string, type: string, rawMessage: string, message: string): string {
  const header = message === "" ? type : `${type}: ${message}`;
  const body = frames(stack, rawMessage);
  return body.length > 0 ? `${header}\n${body.join("\n")}` : header;
}

type Walk = { seen: Set<object>; nodes: number };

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
  if (!isObjectLike(value)) return { type: typeof value, message: gateMessage(coerceMessage(value)) };
  walk.seen.add(value);
  const type = describeType(value);
  const rawMessage = coerceMessage(read(value, "message"));
  const message = gateMessage(rawMessage);
  const result: Record<string, unknown> = { type, message };

  const code = read(value, "code");
  if (typeof code === "number" && Number.isFinite(code)) result["code"] = code;
  else if (typeof code === "string" && CODE.test(code)) result["code"] = code;
  for (const key of ["status", "statusCode", "errno"]) {
    const number = read(value, key);
    if (Number.isInteger(number)) result[key] = number;
  }
  const syscall = read(value, "syscall");
  if (typeof syscall === "string" && SYSCALL.test(syscall)) result["syscall"] = syscall;
  const address = read(value, "address");
  if (typeof address === "string" && address.length <= 45 && (address === "localhost" || (!address.includes("%") && isIP(address) !== 0))) result["address"] = address;
  const port = read(value, "port");
  if (Number.isInteger(port)) result["port"] = port;

  const stack = read(value, "stack");
  if (typeof stack === "string") result["stack"] = rebuildStack(stack, type, rawMessage, message);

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

// The gated message of an error, for the top-level `msg`. pino reads err.message itself when it has
// no message string, which bypasses the serializer, so lib/logger.ts always gives it this instead.
// It reads `message` for any object or function, whatever `"message" in value` says, and a getter
// that throws gives "". Anything that is not an object or function gives "".
export function safeLogMessage(value: unknown): string {
  if (!isObjectLike(value)) return "";
  return gateMessage(coerceMessage(read(value, "message")));
}

// What the logger should use as `msg` for a call logger.<level>(...args), or undefined to leave the
// call as it is. pino derives msg from an error when there is no message string:
//   logger.error(err)            msg = err.message
//   logger.error({ err })        msg = err.message, unless the object has its own msg
// and an error-like object that is not an Error (a message, stack or name) is treated the same way
// here. In each case pino would read err.message itself, so this gives it the gated message, or
// "error" when that is empty, and pino never reads it.
export function implicitMessage(args: readonly unknown[]): string | undefined {
  const [first, second] = args;
  if (second !== undefined || !isObjectLike(first)) return undefined;
  let source: unknown;
  if (first instanceof Error) {
    source = first;
  } else {
    if (read(first, "msg") !== undefined) return undefined;
    const err = read(first, "err");
    if (isObjectLike(err)) source = err;
    else if (read(first, "message") !== undefined || read(first, "stack") !== undefined || read(first, "name") !== undefined) source = first;
    else return undefined;
  }
  return safeLogMessage(source) || "error";
}
