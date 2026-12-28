import assert from "node:assert/strict";
import { test } from "node:test";
import pino from "pino";
import { errSerializer, scrubSecrets } from "./lib/err-serializer";

// Every value here is obviously fake.
const FAKE_PG = "postgres://u:p@host/db";

class UpstreamError extends Error {
  config = { headers: { authorization: "Bearer test-not-a-secret" } };
  connectionString = FAKE_PG;
  response = { data: "response-body-marker" };
  query = "select-marker";
  parameters = ["param-marker"];
  detail = "detail-marker";
  where = "where-marker";
  code: unknown = "ECONNREFUSED";
}

function out(value: unknown): Record<string, unknown> {
  return errSerializer(value) as Record<string, unknown>;
}

test("errSerializer: keeps only type, message, code and stack of an Error", () => {
  const error = new UpstreamError("upstream failed");
  const result = out(error);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "stack"]);
  assert.equal(result["type"], "UpstreamError");
  assert.equal(result["message"], "upstream failed");
  assert.equal(result["code"], "ECONNREFUSED");
  assert.equal(typeof result["stack"], "string");
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|u:p@host|response-body-marker|select-marker|param-marker|detail-marker|where-marker/);
});

test("errSerializer: code is kept only as a string or number", () => {
  const withCode = (code: unknown) => { const e = new UpstreamError("x"); e.code = code; return out(e); };
  assert.equal(withCode(42)["code"], 42);
  assert.ok(!("code" in withCode({ nested: "object" })));
  assert.ok(!("code" in withCode(undefined)));
  assert.ok(!("code" in withCode(null)));
});

test("errSerializer: redacts a postgresql URL in the message and the stack", () => {
  const error = new Error("connect failed: postgresql://user:pw@host:5432/db refused");
  const result = out(error);
  assert.equal(result["message"], "connect failed: [redacted] refused");
  assert.doesNotMatch(String(result["stack"]), /user:pw|host:5432/);
  assert.match(String(result["stack"]), /connect failed: \[redacted\] refused/);
});

test("scrubSecrets: redacts postgres, postgresql, redis and rediss URLs", () => {
  for (const url of [
    "postgres://u:p@host/db",
    "postgresql://user:pw@host:5432/db?sslmode=require",
    "redis://:pw@cache:6379/0",
    "rediss://default:pw@cache.example.test:6380",
    "POSTGRES://u:p@host/db",
    "postgres://host-only/db",
  ]) {
    assert.equal(scrubSecrets(`before ${url} after`), "before [redacted] after", url);
  }
});

test("scrubSecrets: redacts credentials in any other URL and keeps the scheme and host", () => {
  assert.equal(scrubSecrets("GET https://user:pw@api.example.test/v1 failed"), "GET https://[redacted]@api.example.test/v1 failed");
  assert.equal(scrubSecrets("fetch https://token-only@api.example.test/v1"), "fetch https://[redacted]@api.example.test/v1");
  assert.equal(scrubSecrets("amqp://guest:guest@mq:5672"), "amqp://[redacted]@mq:5672");
});

test("scrubSecrets: leaves URLs without credentials, and ordinary text, alone", () => {
  for (const text of [
    "https://api.example.test:8443/v1/path@2",
    "http://localhost:8080/api/fight",
    "mail me at someone@example.test",
    "plain message",
    "",
  ]) {
    assert.equal(scrubSecrets(text), text);
  }
});

test("errSerializer: caps message at 2000 and stack at 4000 characters", () => {
  const error = new Error("m".repeat(10_000));
  error.stack = "s".repeat(50_000);
  const result = out(error);
  assert.equal((result["message"] as string).length, 2000);
  assert.equal((result["stack"] as string).length, 4000);
});

test("errSerializer: the cap cannot cut a secret open, because the scrub runs first", () => {
  const error = new Error("x".repeat(1990) + " postgres://user:pw@host/db");
  const message = out(error)["message"] as string;
  assert.ok(message.length <= 2000);
  assert.doesNotMatch(message, /user|pw@/);
});

test("errSerializer: follows cause one level deep with the same allowlist and stops", () => {
  const deepest = new Error("deepest-marker");
  const middle = new UpstreamError("middle failed postgres://u:p@host/db");
  middle.cause = deepest;
  const top = new UpstreamError("top failed");
  top.cause = middle;
  const result = out(top);
  const cause = result["cause"] as Record<string, unknown>;
  assert.deepEqual(Object.keys(cause), ["type", "message", "code", "stack"]);
  assert.equal(cause["type"], "UpstreamError");
  assert.equal(cause["message"], "middle failed [redacted]");
  assert.ok(!("cause" in cause), "the cause of the cause is dropped");
  assert.doesNotMatch(JSON.stringify(result), /deepest-marker|test-not-a-secret|u:p@host/);
});

test("errSerializer: a cause that is not an Error is reduced to a scrubbed string message", () => {
  const error = new Error("top", { cause: "stringy postgres://u:p@host/db cause" });
  const cause = out(error)["cause"] as Record<string, unknown>;
  assert.equal(cause["message"], "stringy [redacted] cause");
  assert.deepEqual(Object.keys(cause).sort(), ["message", "type"]);
});

test("errSerializer: an error without cause has no cause key", () => {
  assert.ok(!("cause" in out(new Error("plain"))));
});

test("errSerializer: a thrown non-Error value is logged as a scrubbed message", () => {
  const result = out("failed postgres://u:p@host/db");
  assert.equal(result["message"], "failed [redacted]");
  assert.equal(result["type"], "string");
  assert.equal(errSerializer(undefined), undefined);
  assert.equal(errSerializer(null), null);
});

test("errSerializer: a getter that throws does not break logging", () => {
  const error = new Error("fine");
  Object.defineProperty(error, "code", { get() { throw new Error("boom"); }, enumerable: true });
  assert.equal(out(error)["message"], "fine");
});

test("errSerializer: an error-shaped plain object is allowlisted the same way", () => {
  const shaped = { type: "ProviderError", message: "failed postgresql://user:pw@host:5432/db", code: 429, headers: { authorization: "Bearer test-not-a-secret" }, cause: { message: "inner", config: "config-marker" } };
  const result = out(shaped);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "cause"]);
  assert.equal(result["type"], "ProviderError");
  assert.equal(result["message"], "failed [redacted]");
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|user:pw|config-marker/);
});

test("pino: a logger with this serializer writes only the allowlist for err", () => {
  const lines: string[] = [];
  const log = pino({ serializers: { err: errSerializer } }, { write: (line: string) => { lines.push(line); } });
  log.error({ err: new UpstreamError("boom") }, "failed");
  const line = JSON.parse(lines[0]!) as { err: Record<string, unknown> };
  assert.deepEqual(Object.keys(line.err), ["type", "message", "code", "stack"]);
  assert.doesNotMatch(lines[0]!, /test-not-a-secret|u:p@host/);
});
