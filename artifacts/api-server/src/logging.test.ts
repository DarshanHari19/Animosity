import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

type Line = Record<string, unknown> & { msg?: string; req?: Record<string, unknown>; res?: Record<string, unknown>; err?: Record<string, unknown> };
type Probe = { lines: Line[]; raw: string };

// Starts the real app and logger in production mode (JSON on stdout), sends one request of the
// given kind (see logging-probe.ts) and returns the parsed log lines. One child process per kind.
const probes = new Map<string, Promise<Probe>>();
function probe(kind: "not-found" | "server-error"): Promise<Probe> {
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
    }).then(({ stdout }) => ({ lines: stdout.trim().split("\n").map((line) => JSON.parse(line) as Line), raw: stdout }));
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
  assert.equal(line.level, 30);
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
  assert.equal(line.level, 30, "pino-http's default level; app.ts sets no customLogLevel");
  assert.deepEqual(Object.keys(line).sort(), ["err", "hostname", "level", "msg", "pid", "req", "res", "responseTime", "time"]);
  assert.deepEqual(Object.keys(line.req!).sort(), ["id", "method", "url"]);
  assert.equal(line.req!["method"], "POST");
  assert.equal(line.req!["url"], "/api/fight", "the query string is dropped on the error path too");
  assert.deepEqual(line.res, { statusCode: 500 });
  // The error is the one pino-http makes for a 5xx the app answered itself; it carries no request data.
  assert.deepEqual(Object.keys(line.err!).sort(), ["message", "stack", "type"]);
  assert.equal(line.err!["type"], "Error");
  assert.equal(line.err!["message"], "failed with status code 500");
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
