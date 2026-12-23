import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

type Line = Record<string, unknown> & { msg?: string; req?: Record<string, unknown>; res?: Record<string, unknown> };

// Starts the real app and logger in production mode (JSON on stdout) and returns the parsed log lines.
async function probe(): Promise<{ lines: Line[]; raw: string }> {
  const { stdout } = await run(process.execPath, ["--import", "tsx", "src/logging-probe.ts"], {
    cwd: import.meta.dirname + "/..",
    env: {
      ...process.env,
      NODE_ENV: "production",
      LOG_LEVEL: "info",
      // The db module only needs the variable to exist; the 404 probe never opens a connection.
      DATABASE_URL: "postgres://probe:probe@127.0.0.1:1/probe",
    },
    timeout: 60_000,
  });
  return { lines: stdout.trim().split("\n").map((line) => JSON.parse(line) as Line), raw: stdout };
}

test("logger: redacts the authorization header, cookie header and set-cookie response header", async () => {
  const { lines, raw } = await probe();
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

test("pino-http: one completed-request line with id, method, path and status only", async () => {
  const { lines, raw } = await probe();
  const line = lines.find((l) => l.msg === "request completed");
  assert.ok(line, "request completed line is logged");
  assert.equal(line.level, 30);
  assert.deepEqual(Object.keys(line.req!).sort(), ["id", "method", "url"]);
  assert.equal(line.req!["method"], "GET");
  assert.equal(line.req!["url"], "/api/nope", "the query string is dropped");
  assert.deepEqual(line.res, { statusCode: 404 });
  assert.equal(typeof line.responseTime, "number");
  // Nothing from the request headers, query string or client IP reaches the log.
  assert.doesNotMatch(raw, /sekrit|203\.0\.113\.9|remoteAddress|remotePort|user-agent/i);
});

test("logger: JSON lines carry numeric level and time, pid, hostname and msg", async () => {
  const { lines } = await probe();
  for (const line of lines) {
    assert.equal(typeof line.level, "number");
    assert.equal(typeof line.time, "number");
    assert.equal(typeof line.pid, "number");
    assert.equal(typeof line.hostname, "string");
    assert.equal(typeof line.msg, "string");
  }
});
