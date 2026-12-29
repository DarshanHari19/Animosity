import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { LEAKY } from "./leak-shapes";

const run = promisify(execFile);

type Line = Record<string, unknown> & { msg?: string; req?: Record<string, unknown>; res?: Record<string, unknown>; err?: Record<string, unknown> };
type Probe = { lines: Line[]; raw: string; response: { status: number; body: string } };

// Starts the real app and logger in production mode (JSON on stdout), sends one request of the
// given kind (see logging-probe.ts) and returns the parsed log lines and what the client received.
// One child process per kind.
const probes = new Map<string, Promise<Probe>>();
type Kind = "not-found" | "server-error" | "server-errors" | "bad-json" | "ok" | "thrown-error" | "logger-error" | "logger-secrets";
function probe(kind: Kind, extra: Record<string, string> = {}): Promise<Probe> {
  const key = `${kind}:${JSON.stringify(extra)}`;
  let result = probes.get(key);
  if (!result) {
    result = run(process.execPath, ["--import", "tsx", "src/logging-probe.ts"], {
      cwd: import.meta.dirname + "/..",
      env: {
        ...process.env,
        NODE_ENV: "production",
        LOG_LEVEL: "info",
        PROBE_REQUEST: kind,
        ...extra,
        // The db module only needs the variable to exist; the probe requests never open a connection.
        DATABASE_URL: "postgres://probe:probe@127.0.0.1:1/probe",
      },
      timeout: 60_000,
    }).then(({ stdout, stderr }) => ({
      lines: stdout.trim().split("\n").map((line) => JSON.parse(line) as Line),
      raw: stdout,
      response: JSON.parse(stderr.trim().split("\n").at(-1)!) as Probe["response"],
    }));
    probes.set(key, result);
  }
  return result;
}

// Every marker the probe sends: header values, the query token, the forwarded client IP.
const NO_SECRETS = /sekrit|203\.0\.113\.9|remoteAddress|remotePort|user-agent/i;

test("logger: redacts the authorization header, cookie header and set-cookie response header", async () => {
  const { lines, raw } = await probe("not-found");
  const line = lines.find((l) => l.msg === "redaction probe");
  assert.ok(line, "redaction probe line is logged");
  const reqHeaders = line.req?.headers as Record<string, unknown>;
  const resHeaders = line.res?.headers as Record<string, unknown>;
  assert.equal(reqHeaders["authorization"], "[Redacted]");
  assert.equal(reqHeaders["cookie"], "[Redacted]");
  assert.equal(resHeaders["set-cookie"], "[Redacted]");
  assert.equal(reqHeaders["x-other"], "kept", "headers that are not configured stay readable");
  assert.equal(resHeaders["x-other"], "kept");
  assert.doesNotMatch(raw, /sekrit-auth|sekrit-cookie|sekrit-set-cookie/);
});

test("pino-http: exactly one completed-request line, with an exact set of keys", async () => {
  const { lines, raw } = await probe("not-found");
  const completed = lines.filter((l) => l.msg === "request completed");
  assert.equal(completed.length, 1, "one line per request, so the middleware is registered once");
  const line = completed[0]!;
  assert.equal(line.level, 40, "a 404 is a client error, logged at warn");
  // The exact top-level keys: a customProps that adds `ip`, `headers` or `host` must fail here.
  assert.deepEqual(Object.keys(line).sort(), ["hostname", "level", "msg", "pid", "req", "res", "responseTime", "time"]);
  assert.deepEqual(Object.keys(line.req!).sort(), ["id", "method", "url"]);
  assert.equal(line.req!["method"], "GET");
  assert.equal(line.req!["url"], "/api/nope", "the query string is dropped");
  assert.deepEqual(line.res, { statusCode: 404 });
  assert.equal(typeof line.responseTime, "number");
  assert.doesNotMatch(raw, NO_SECRETS, "nothing from the headers, query string or client IP reaches the log");
});

test("pino-http: a 500 logs one request-errored line with the same allowlisted request and response", async () => {
  const { lines, raw } = await probe("server-error");
  const errored = lines.filter((l) => l.msg === "request errored");
  assert.equal(errored.length, 1, "one errored line for the failed request");
  assert.equal(lines.filter((l) => l.msg === "request completed").length, 0, "a failed request is not also logged as completed");
  const line = errored[0]!;
  assert.equal(line.level, 50, "a 5xx is logged at error");
  assert.deepEqual(Object.keys(line).sort(), ["err", "hostname", "level", "msg", "pid", "req", "res", "responseTime", "time"]);
  assert.deepEqual(Object.keys(line.req!).sort(), ["id", "method", "url"]);
  assert.equal(line.req!["method"], "POST");
  assert.equal(line.req!["url"], "/api/fight", "the query string is dropped on the error path too");
  assert.deepEqual(line.res, { statusCode: 500 });
  // The handler attaches the real cause (here body-parser's), so the line says what went wrong.
  // Only the allowlisted keys are logged (status and statusCode are on it), not body-parser's own
  // expose or encoding properties. Its message quotes the client's header, so the template writes
  // only the fixed text "unsupported content encoding", never the header's.
  assert.deepEqual(Object.keys(line.err!).sort(), ["message", "stack", "status", "statusCode", "type"]);
  assert.equal(line.err!["type"], "UnsupportedMediaTypeError");
  assert.equal(line.err!["message"], "unsupported content encoding");
  assert.equal(line.err!["status"], 415);
  assert.equal((line.err!["stack"] as string).split("\n")[0], "UnsupportedMediaTypeError: unsupported content encoding");
  assert.match(line.err!["stack"] as string, /\n {4}at /, "its frames are kept");
  assert.equal(line.msg, "request errored");
  assert.doesNotMatch(raw, NO_SECRETS, "nothing from the headers, query string or client IP reaches the log");
});

test("logger: JSON lines carry numeric level and time, pid, hostname and msg", async () => {
  for (const kind of ["not-found", "server-error"] as const) {
    const { lines } = await probe(kind);
    for (const line of lines) {
      assert.equal(typeof line.level, "number");
      assert.equal(typeof line.time, "number");
      assert.equal(typeof line.pid, "number");
      assert.equal(typeof line.hostname, "string");
      assert.equal(typeof line.msg, "string");
    }
  }
});

test("log level: a 2xx request completes at info", async () => {
  const { lines } = await probe("ok");
  const completed = lines.filter((l) => l.msg === "request completed");
  assert.equal(completed.length, 1);
  assert.equal(completed[0]!.level, 30);
  assert.deepEqual(completed[0]!.res, { statusCode: 200 });
});

test("log level: a malformed JSON body is a 400 logged at warn, without an attached error", async () => {
  const { lines, response } = await probe("bad-json");
  assert.equal(response.status, 400);
  assert.deepEqual(JSON.parse(response.body), { error: "Request body must be valid JSON.", code: "INVALID_JSON" });
  const completed = lines.filter((l) => l.msg === "request completed");
  assert.equal(completed.length, 1, "a client error is a normal completed request, not an errored one");
  assert.equal(completed[0]!.level, 40);
  assert.ok(!("err" in completed[0]!), "client errors do not carry an error object");
  assert.equal(lines.filter((l) => l.msg === "request errored").length, 0);
});

test("log level: a thrown route error is logged at error with an allowlisted err", async () => {
  const { lines, raw } = await probe("thrown-error");
  const errored = lines.filter((l) => l.msg === "request errored");
  assert.equal(errored.length, 1);
  assert.equal(lines.filter((l) => l.msg === "request completed").length, 0);
  const line = errored[0]!;
  assert.equal(line.level, 50);
  assert.deepEqual(line.res, { statusCode: 500 });
  assert.deepEqual(Object.keys(line.req!).sort(), ["id", "method", "url"]);
  assert.equal(line.req!["url"], "/boom");

  const err = line.err!;
  assert.deepEqual(Object.keys(err).sort(), ["cause", "code", "message", "stack", "type"]);
  assert.equal(err["type"], "DatabaseError");
  assert.equal(err["message"], "read ECONNRESET");
  assert.equal(err["code"], "ECONNREFUSED");
  assert.equal(typeof err["stack"], "string");
  assert.match(err["stack"] as string, /^DatabaseError: read ECONNRESET\n {4}at /);
  assert.match(err["stack"] as string, /\n {4}at artifacts\/api-server\/src\/logging-probe\.ts:\d+:\d+(\n|$)/, "a frame is path:line:column relative to the workspace root, with no function name");
  assert.doesNotMatch(err["stack"] as string, /\(|internal\//, "no function names and no node:internal frames");
});

test("log level: the error's extra properties and credentials never reach the log", async () => {
  const { lines, raw } = await probe("thrown-error");
  const err = lines.find((l) => l.msg === "request errored")!.err!;
  // Properties outside the allowlist: config.headers and connectionString.
  assert.doesNotMatch(raw, /test-not-a-secret/);
  assert.doesNotMatch(raw, /u:p@host/);
  assert.ok(!("config" in err) && !("connectionString" in err));
  // A message holding a database URL is withheld, in the message and in the stack header built from it.
  const cause = err["cause"] as Record<string, unknown>;
  assert.equal(cause["message"], "[message withheld]");
  assert.equal((cause["stack"] as string).split("\n")[0], "DatabaseError: [message withheld]", "the stack header is built from the type and the gated message");
  assert.match(cause["stack"] as string, /\n {4}at /, "its stack frames are kept");
  assert.doesNotMatch(raw, /user:pw|host:5432/);
  assert.doesNotMatch(raw, NO_SECRETS);
});

test("log level: the cause chain is serialized three levels deep and stops", async () => {
  const { lines, raw } = await probe("thrown-error");
  const c1 = lines.find((l) => l.msg === "request errored")!.err!["cause"] as Record<string, unknown>;
  assert.deepEqual(Object.keys(c1).sort(), ["cause", "code", "message", "stack", "type"]);
  assert.equal(c1["type"], "DatabaseError");
  const c2 = c1["cause"] as Record<string, unknown>;
  const c3 = c2["cause"] as Record<string, unknown>;
  assert.equal(c2["message"], "socket hang up");
  assert.equal(c3["message"], "fetch failed");
  assert.deepEqual(Object.keys(c2).sort(), ["cause", "message", "stack", "type"]);
  assert.ok(!("cause" in c3), "the fourth cause is dropped");
  assert.doesNotMatch(raw, /Connection error/);
});

test("server-error: every leak shape in a client header stays out of the log through the real /api/fight error handler", async () => {
  // body-parser puts the Content-Encoding value into its error message, so this is client input
  // that reaches the log line, its stack and the top-level msg. Only the shapes a header can carry.
  const encodings = LEAKY.filter((shape) => /^[\x20-\x7e]{1,3000}$/.test(shape) && shape.trim() === shape);
  assert.ok(encodings.length > 40, "most shapes can be sent in a header");
  // POST /api/fight is limited to 10 requests a minute per client, so each process sends at most 9.
  let errored = 0;
  for (let from = 0; from < encodings.length; from += 9) {
    const chunk = encodings.slice(from, from + 9);
    const { lines, raw, response } = await probe("server-errors", { PROBE_ENCODINGS: JSON.stringify(chunk) });
    assert.equal(response.status, 500);
    const failed = lines.filter((l) => l.msg === "request errored");
    assert.equal(failed.length, chunk.length, "one errored line per request");
    for (const line of failed) {
      assert.equal(line.level, 50);
      assert.equal(line.err!["type"], "UnsupportedMediaTypeError");
      assert.equal(line.err!["message"], "unsupported content encoding");
    }
    assert.doesNotMatch(raw, /fake/i, chunk.join(" | "));
    errored += failed.length;
  }
  assert.equal(errored, encodings.length);
});

test("logger: every leak shape stays out of the real logger's msg and err, for an Error, an err, a function err and Proxies whose prototype shifts", async () => {
  const { lines, raw } = await probe("logger-secrets", { PROBE_SECRETS: JSON.stringify(LEAKY) });
  assert.equal(lines.length, LEAKY.length * 5, "one line per logger.error call");
  for (const line of lines) {
    assert.equal(line.level, 50);
    assert.equal(typeof line.msg, "string", "pino always has a msg we gave it");
    assert.ok(typeof line.err!["message"] === "string");
  }
  assert.doesNotMatch(raw, /fake/i);
});

test("logger: the top-level msg and the err of the real logger are templated", async () => {
  const { lines, raw } = await probe("logger-error");
  const errors = lines.filter((l) => l.level === 50);
  assert.equal(errors.length, 15, "one line per logger.error call");
  const [bareError, wrapped, explicit, hostileBare, hostileWrapped, objectMessage, shifty, fromFunction, fromProxy, errorLike, ownMsg, shiftingErr, shiftingMsg, requestShaped, reversedProxy] = errors as [Line, Line, Line, Line, Line, Line, Line, Line, Line, Line, Line, Line, Line, Line, Line];
  // pino takes msg from err.message when there is no message string; we give it the templated message
  // so pino never reads err.message itself.
  assert.equal(bareError.msg, "[message withheld]");
  assert.equal(wrapped.msg, "[message withheld]");
  assert.equal(explicit.msg, "explicit message");
  for (const line of [bareError, wrapped, explicit]) {
    assert.deepEqual(Object.keys(line.err!), ["type", "message", "code", "stack"]);
    assert.equal(line.err!["type"], "DatabaseError");
    assert.equal(line.err!["message"], "[message withheld]");
  }
  // A message getter that throws must not break the call or the line: nothing to show, so msg is "error".
  for (const line of [hostileBare, hostileWrapped]) {
    assert.equal(line.err!["message"], "");
    assert.equal(line.msg, "error");
  }
  // An object message is replaced in msg and in err, so its config and headers never get out.
  assert.equal(objectMessage.msg, "error");
  assert.equal(objectMessage.err!["message"], "");
  // A getter that answers differently the second time: msg has the first answer, err the second, templated.
  assert.equal(shifty.msg, "read ECONNRESET");
  assert.equal(shifty.err!["message"], "[message withheld]");
  // pino reads err.message for msg even when err is a function, or a Proxy whose has trap says no.
  for (const line of [fromFunction, fromProxy]) {
    assert.equal(line.msg, "[message withheld]");
    assert.equal(line.err!["message"], "[message withheld]");
  }
  // An object with a `message` is taken for an error: it is wrapped as { err }, so its own keys (requestId) are not logged.
  assert.equal(errorLike.msg, "[message withheld]");
  assert.equal(errorLike.err!["message"], "[message withheld]");
  assert.ok(!("requestId" in errorLike));
  // An error with the shape of a request, and a message argument: logged as an error, not as a request.
  assert.equal(requestShaped.msg, "fixed message");
  assert.equal(requestShaped.err!["message"], "[message withheld]");
  for (const key of ["req", "headers", "url", "method", "socket"]) assert.ok(!(key in requestShaped), key);
  // A Proxy that is an Object first and an Error later is decided once, as an error.
  assert.equal(reversedProxy.msg, "read ECONNRESET");
  assert.deepEqual(Object.keys(reversedProxy.err!).slice(0, 2), ["type", "message"]);
  for (const key of ["config", "connectionString"]) assert.ok(!(key in reversedProxy), key);
  // An error with a msg of its own keeps it.
  assert.equal(ownMsg.msg, "own msg");
  assert.equal(ownMsg.err!["message"], "[message withheld]");
  // Getters on the logged object itself are read once: pino gets the first answer, never a later one.
  assert.equal(shiftingErr["requestId"], "r-3");
  assert.equal(shiftingErr.msg, "read ECONNRESET");
  assert.equal(shiftingErr.err!["message"], "read ECONNRESET");
  assert.equal(shiftingMsg["requestId"], "r-4");
  assert.equal(shiftingMsg.msg, "read ECONNRESET");
  // A call with no error is left alone: no msg is made up for it.
  const unrelated = lines.find((l) => l.level === 30 && l["requestId"] === "r-2")!;
  assert.ok(unrelated && !("msg" in unrelated));
  assert.equal(unrelated["name"], "worker");
  assert.doesNotMatch(raw, /user:pw|host:5432|sk-fake12345678|test-not-a-secret|u:p@host|fakepw|later/);
});

test("errorHandler: the client still gets the exact 500 JSON body", async () => {
  const { response } = await probe("thrown-error");
  assert.equal(response.status, 500);
  assert.equal(response.body, '{"error":"Unexpected server error.","code":"INTERNAL_ERROR"}');
});
