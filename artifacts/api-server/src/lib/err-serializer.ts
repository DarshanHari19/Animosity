// The `err` serializer for the logger and for pino-http.
//
// pino's default serializer prints every own property of an error. A database or provider error
// can carry a connection string, query parameters or a whole request config with headers, so this
// one is an allowlist: type (constructor name), message, code (a string or number) and stack, plus
// the same four for `cause`, one level deep. Everything else is ignored. Message and stack are
// scrubbed of URL credentials and database URLs, then capped in length.
//
// It expects the real Error, not pino-std-serializers' flattened copy of it (which folds the whole
// cause chain into message and stack): app.ts sets pino-http up so it is not wrapped. An error-shaped
// plain object, or any other thrown value, is allowlisted the same way.

const MAX_MESSAGE = 2_000;
const MAX_STACK = 4_000;
const MAX_CODE = 200;
const REDACTED = "[redacted]";

// postgres://, postgresql://, redis:// and rediss:// URLs, whole: they are connection strings.
const DATABASE_URL = /\b(?:postgres(?:ql)?|rediss?):\/\/[^\s"'`<>)\]}]+/gi;
// Credentials in any other URL: scheme://user:pass@ or scheme://token@. The scheme and host stay.
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:"'`<>]+(?::[^\s/@"'`<>]*)?@/gi;

export function scrubSecrets(text: string): string {
  return text.replace(DATABASE_URL, REDACTED).replace(URL_CREDENTIALS, `$1${REDACTED}@`);
}

// Scrub first, then cap, so the cut can never leave half of a secret behind.
function clean(text: string, max: number): string {
  const scrubbed = scrubSecrets(text);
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

function allow(value: unknown, followCause: boolean): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    return { type: typeof value, message: clean(String(value), MAX_MESSAGE) };
  }
  const result: Record<string, unknown> = { type: describeType(value) };
  const message = read(value, "message");
  result["message"] = clean(typeof message === "string" ? message : "", MAX_MESSAGE);
  const code = read(value, "code");
  if (typeof code === "string") result["code"] = clean(code, MAX_CODE);
  else if (typeof code === "number") result["code"] = code;
  const stack = read(value, "stack");
  if (typeof stack === "string") result["stack"] = clean(stack, MAX_STACK);
  if (followCause) {
    const cause = read(value, "cause");
    if (cause !== undefined && cause !== null) result["cause"] = allow(cause, false);
  }
  return result;
}

export function errSerializer(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  return allow(value, true);
}
