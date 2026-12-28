// The `err` serializer and the message scrubber for the logger.
//
// pino's default serializer prints every own property of an error. A database or provider error
// can carry a connection string, query parameters or a whole request config with headers, so this
// one is an allowlist. Per error it keeps type (constructor name), message, code, status,
// statusCode, errno, syscall, address, port and stack. It follows `cause` up to three levels deep
// (cycle safe) and keeps the first three entries of an AggregateError's `errors`, each allowlisted
// the same way, and never more than MAX_NODES errors in all. Everything else is ignored: config,
// headers, request, response, detail, params, query and so on.
//
// It expects the real Error, not pino-std-serializers' flattened copy of it (which folds the whole
// cause chain into message and stack): app.ts sets pino-http up so it is not wrapped. An error-shaped
// plain object, or any other thrown value, is allowlisted the same way.
//
// Every string that is kept (type, message, stack, code, syscall, address) is cut to four times its
// final cap, scrubbed with scrubSecrets, then cut to the cap. The scrub comes before the final cut
// so the cut cannot leave half a secret behind; the first cut only bounds the cost, and a URL that
// runs to the end of the cut input is redacted whole because its credentials may have been cut off.
//
// scrubSecrets is a heuristic for the shapes secrets usually take in error text:
//   - database URLs (postgres, postgresql, redis, rediss), whole: scheme through the host, path and
//     query string. With an @ on the same line the redaction runs through the last @ (up to 512
//     characters ahead) and the rest of that word, so a password with a space or any other
//     character still goes. A line with a database URL and a later @ loses text up to that @;
//   - any other URL with an @ in its whitespace-delimited run: everything between the scheme and
//     the last @ becomes [redacted], keeping the scheme and host. A URL like
//     https://host/@scope/pkg is redacted too, which is the safe side;
//   - Bearer tokens, authorization and x-api-key header values, sk- style keys, and
//     api_key / token / password / passwd / secret given as name=value or "name":"value".
// Secrets that look like none of these (a bare token or password in prose, a secret in a free-form
// sentence) are out of scope, and so is anything a caller formats into a message string of its own.
// Treat it as defense in depth, not a guarantee.
//
// The scrub is linear in the length of its input: URLs are found with indexOf and a bounded
// scan, not with a backtracking pattern, and the remaining patterns have no nested quantifiers.

const MAX_MESSAGE = 2_000;
const MAX_STACK = 4_000;
const MAX_TYPE = 200;
const MAX_FIELD = 200; // code, syscall, address
const PRE_CAP_FACTOR = 4;
const MAX_CAUSE_DEPTH = 3;
const MAX_AGGREGATE_ERRORS = 3;
const MAX_NODES = 10;
const REDACTED = "[redacted]";

const DATABASE_SCHEMES = new Set(["postgres", "postgresql", "redis", "rediss"]);
const DATABASE_LOOKAHEAD = 512;
const MAX_SCHEME_LENGTH = 32;

function isSpace(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13) || code === 0xa0 || code === 0x2028 || code === 0x2029 || code === 0xfeff;
}

function isLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isSchemeChar(code: number): boolean {
  return isLetter(code) || (code >= 48 && code <= 57) || code === 43 || code === 45 || code === 46;
}

function wordEnd(text: string, from: number): number {
  let i = from;
  while (i < text.length && !isSpace(text.charCodeAt(i))) i++;
  return i;
}

function lastAtBetween(text: string, from: number, to: number): number {
  for (let i = to - 1; i >= from; i--) if (text.charCodeAt(i) === 64) return i;
  return -1;
}

// `truncated` says the text was cut off at its end, so a URL running to the end may have lost the
// @ that would have marked its credentials.
function scrubUrls(text: string, truncated: boolean): string {
  let out = "";
  let copied = 0; // text before this index has been copied to `out`
  let pos = 0; // where to look for the next "://"
  let runEnd = -1; // end of the whitespace-delimited run last examined
  let runLastAt = -1; // its last "@"
  for (;;) {
    const colon = text.indexOf("://", pos);
    if (colon === -1) break;
    let start = colon;
    while (start > pos && colon - start < MAX_SCHEME_LENGTH && isSchemeChar(text.charCodeAt(start - 1))) start--;
    while (start < colon && !isLetter(text.charCodeAt(start))) start++;
    if (start === colon) {
      pos = colon + 3;
      continue;
    }
    const auth = colon + 3;

    if (DATABASE_SCHEMES.has(text.slice(start, colon).toLowerCase())) {
      // Whole: scheme, userinfo (spaces and all, up to the last @ on the line), host, path, query.
      const ahead = text.slice(auth, auth + DATABASE_LOOKAHEAD);
      const lineBreak = ahead.search(/[\r\n]/);
      const line = lineBreak === -1 ? ahead : ahead.slice(0, lineBreak);
      const at = line.lastIndexOf("@");
      const end = wordEnd(text, at === -1 ? auth : auth + at);
      out += text.slice(copied, start) + REDACTED;
      copied = pos = end;
      continue;
    }

    if (runEnd < auth) {
      runEnd = wordEnd(text, auth);
      runLastAt = lastAtBetween(text, auth, runEnd);
    }
    if (runLastAt >= auth) {
      out += text.slice(copied, auth) + REDACTED;
      copied = runLastAt; // the "@" and what follows stay
      pos = runLastAt + 1;
    } else if (truncated && runEnd === text.length) {
      out += text.slice(copied, auth) + REDACTED;
      copied = pos = runEnd;
    } else {
      pos = auth;
    }
  }
  return out + text.slice(copied);
}

const BEARER = /\bBearer[ \t]+[^\s"',;]+/gi;
const HEADER_VALUE = /\b(authorization|proxy-authorization|x-api-key)([ \t]*:[ \t]*)(?:(?:bearer|basic|token)[ \t]+)?[^\s"',;]+/gi;
const API_KEY = /sk-[A-Za-z0-9_-]{8,}/g;
const NAMED_VALUE = /(api[_-]?key|token|password|passwd|secret)((?:["']?[ \t]*=[ \t]*["']?)|(?:["'][ \t]*:[ \t]*["']?))[^\s&,;"']+/gi;

function scrub(text: string, truncated: boolean): string {
  return scrubUrls(text, truncated)
    .replace(BEARER, `Bearer ${REDACTED}`)
    .replace(HEADER_VALUE, `$1$2${REDACTED}`)
    .replace(API_KEY, REDACTED)
    .replace(NAMED_VALUE, `$1$2${REDACTED}`);
}

export function scrubSecrets(text: string): string {
  return scrub(text, false);
}

// Cut to four times the cap, scrub, cut to the cap.
function clean(text: string, max: number): string {
  const limit = max * PRE_CAP_FACTOR;
  const truncated = text.length > limit;
  const scrubbed = scrub(truncated ? text.slice(0, limit) : text, truncated);
  return scrubbed.length > max ? scrubbed.slice(0, max) : scrubbed;
}

// A property read that cannot throw: a getter on a hostile error must not break logging.
function read(source: object, key: string): unknown {
  try {
    return (source as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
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

function allow(value: unknown, depth: number, walk: Walk): Record<string, unknown> {
  walk.nodes++;
  if (typeof value !== "object" || value === null) {
    return { type: typeof value, message: clean(String(value), MAX_MESSAGE) };
  }
  walk.seen.add(value);
  const result: Record<string, unknown> = { type: clean(describeType(value), MAX_TYPE) };
  const message = read(value, "message");
  result["message"] = clean(typeof message === "string" ? message : "", MAX_MESSAGE);

  const code = read(value, "code");
  if (typeof code === "string") result["code"] = clean(code, MAX_FIELD);
  else if (typeof code === "number") result["code"] = code;
  for (const key of ["status", "statusCode", "errno"]) {
    const number = read(value, key);
    if (typeof number === "number") result[key] = number;
  }
  for (const key of ["syscall", "address"]) {
    const text = read(value, key);
    if (typeof text === "string") result[key] = clean(text, MAX_FIELD);
  }
  const port = read(value, "port");
  if (typeof port === "number") result["port"] = port;

  const stack = read(value, "stack");
  if (typeof stack === "string") result["stack"] = clean(stack, MAX_STACK);

  if (depth < MAX_CAUSE_DEPTH) {
    const cause = read(value, "cause");
    if (cause !== undefined && cause !== null && !(typeof cause === "object" && walk.seen.has(cause)) && walk.nodes < MAX_NODES) {
      result["cause"] = allow(cause, depth + 1, walk);
    }
    const errors = read(value, "errors");
    if (Array.isArray(errors)) {
      const kept: Array<Record<string, unknown>> = [];
      for (const entry of errors.slice(0, MAX_AGGREGATE_ERRORS)) {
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
// bypasses the err serializer. undefined means "leave it to pino". A getter that throws gives "",
// because pino would read the getter again and throw.
export function safeLogMessage(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  let message: unknown;
  try {
    message = (value as { message?: unknown }).message;
  } catch {
    return "";
  }
  return typeof message === "string" ? clean(message, MAX_MESSAGE) : undefined;
}
