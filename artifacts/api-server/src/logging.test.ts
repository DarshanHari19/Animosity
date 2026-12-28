import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

type Line = Record<string, unknown> & { msg?: string; req?: Record<string, unknown>; res?: Record<string, unknown>; err?: Record<string, unknown> };
type Probe = { lines: Line[]; raw: string; response: { status: number; body: string } };

// Starts the real app and logger in production mode (JSON on stdout), sends one request of the
// given kind (see logging-probe.ts) and returns the parsed log lines and what the client received.
// One child process per kind.
const probes = new Map<string, Promise<Probe>>();
function probe(kind: "not-found" | "server-error" | "bad-json" | "ok" | "thrown-error"): Promise<Probe> {
  let result = probes.get(kind);
  if (!result) {
    result = run(process.execPath, ["--import", "tsx", "src/logging-probe.ts"], {
      cwd: import.meta.dirname + "/..",
      env: {
        ...process.env,
        NODE_ENV: "production",
        LOG_LEVEL: "info",
        PROBE_REQUEST: kind,
        // The db module only needs the variable to exist; the probe requests never open a connection.
        DATABASE_URL: "postgres://probe:probe@127.0.0.1:1/probe",
      },
      timeout: 60_000,
    }).then(({ stdout, stderr }) => ({
      lines: stdout.trim().split("\n").map((line) => JSON.parse(line) as Line),
      raw: stdout,
      response: JSON.parse(stderr.trim().split("\n").at(-1)!) as Probe["response"],
    }));
    probes.set(kind, result);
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
  // Only the allowlisted keys are logged, not body-parser's own status, expose or encoding properties.
  assert.deepEqual(Object.keys(line.err!).sort(), ["message", "stack", "type"]);
  assert.equal(line.err!["message"], 'unsupported content encoding "bogus-encoding"');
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
  assert.equal(err["type"], "UpstreamError");
  assert.equal(err["message"], "upstream failed");
  assert.equal(err["code"], "ECONNREFUSED");
  assert.equal(typeof err["stack"], "string");
  assert.match(err["stack"] as string, /upstream failed/);
});

test("log level: the error's extra properties and credentials never reach the log", async () => {
  const { lines, raw } = await probe("thrown-error");
  const err = lines.find((l) => l.msg === "request errored")!.err!;
  // Properties outside the allowlist: config.headers and connectionString.
  assert.doesNotMatch(raw, /test-not-a-secret/);
  assert.doesNotMatch(raw, /u:p@host/);
  assert.ok(!("config" in err) && !("connectionString" in err));
  // A URL inside a message is redacted, in the message and in the stack that repeats it.
  const cause = err["cause"] as Record<string, unknown>;
  assert.equal(cause["message"], "cause failed for [redacted]");
  assert.doesNotMatch(raw, /user:pw|host:5432/);
  assert.doesNotMatch(raw, NO_SECRETS);
});

test("log level: the cause is serialized one level deep and stops", async () => {
  const { lines, raw } = await probe("thrown-error");
  const cause = lines.find((l) => l.msg === "request errored")!.err!["cause"] as Record<string, unknown>;
  assert.deepEqual(Object.keys(cause).sort(), ["code", "message", "stack", "type"]);
  assert.equal(cause["type"], "UpstreamError");
  assert.ok(!("cause" in cause));
  assert.doesNotMatch(raw, /deeper-cause-marker/);
});

test("errorHandler: the client still gets the exact 500 JSON body", async () => {
  const { response } = await probe("thrown-error");
  assert.equal(response.status, 500);
  assert.equal(response.body, '{"error":"Unexpected server error.","code":"INTERNAL_ERROR"}');
});
