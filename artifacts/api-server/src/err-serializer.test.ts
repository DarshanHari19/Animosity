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

test("errSerializer: keeps only the allowlisted keys of an Error", () => {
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

test("scrubSecrets: leaves URLs without an @, and ordinary text, alone", () => {
  for (const text of [
    "https://api.example.test:8443/v1/path",
    "http://localhost:8080/api/fight",
    "mail me at someone@example.test",
    "plain message",
    "",
  ]) {
    assert.equal(scrubSecrets(text), text);
  }
});

test("scrubSecrets: an @ anywhere in a URL's run counts as credentials (over-redaction is the safe side)", () => {
  assert.equal(scrubSecrets("https://registry.example.test/@scope/pkg failed"), "https://[redacted]@scope/pkg failed");
});

// Credential shapes that the first character-class rule let through. The passwords carry "fakepw"
// (or a variant) so a leak is easy to see.
const LEAKY_URLS = [
  "https://:fakepw@host.example.test/x",
  "amqp://:fakepw@host.example.test",
  "https://user:fake'pw@host.example.test/x",
  "postgres://user:fake)pw@host.example.test/db",
  "postgres://user:fake pw@host.example.test/db",
  "postgres://user:fakepw@[::1]:5432/db?sslmode=require&password=fakepw-query",
  "postgresql://user:fakepw@[2001:db8::1]:5432/db?options=-c%20search_path%3Dfakepw",
  "redis://:fakepw@[::1]:6379/0",
];
const LEAK_MARKER = /fakepw|fake'pw|fake\)pw|fake pw|pw@|::1|2001:db8/;

test("scrubSecrets: no credential shape leaks, whatever the password contains", () => {
  for (const url of LEAKY_URLS) {
    const result = scrubSecrets(`connect to ${url} failed`);
    assert.doesNotMatch(result, LEAK_MARKER, `${url} -> ${result}`);
    assert.match(result, /^connect to .*\[redacted\]/, url);
  }
});

test("scrubSecrets: database URLs are redacted whole, including the host, path and query string", () => {
  assert.equal(scrubSecrets("a postgres://user:fake pw@[::1]:5432/db?sslmode=require&password=fakepw-query b"), "a [redacted] b");
  assert.equal(scrubSecrets("a postgres://user:fakepw@host/db b"), "a [redacted] b");
});

test("errSerializer: no credential shape leaks through message, stack, code or cause", () => {
  for (const url of LEAKY_URLS) {
    const error = new Error(`message ${url}`, { cause: new Error(`cause ${url}`) });
    error.stack = `Error: message ${url}\n    at somewhere (file:///fake.ts:1:1)`;
    Object.defineProperty(error, "code", { value: url, enumerable: true });
    const raw = JSON.stringify(out(error));
    assert.doesNotMatch(raw, LEAK_MARKER, url);
  }
});

test("scrubSecrets: redacts Bearer tokens, authorization and x-api-key headers, and sk- keys", () => {
  const cases: Array<[string, string]> = [
    ["sent Bearer fake-token-123456 to the api", "sent Bearer [redacted] to the api"],
    ["authorization: Basic ZmFrZTpmYWtl rejected", "authorization: [redacted] rejected"],
    ["Authorization: Bearer fake-token-123456", "Authorization: [redacted]"],
    ["x-api-key: fake-key-123456 rejected", "x-api-key: [redacted] rejected"],
    ["key sk-fake12345678 and sk-ant-api03-fake_key-123456 end", "key [redacted] and [redacted] end"],
    ["GET /v1?api_key=fake-value&x=1", "GET /v1?api_key=[redacted]&x=1"],
    ["GET /v1?apikey=fake-value", "GET /v1?apikey=[redacted]"],
    ["token=fake-value password=fake-value passwd=fake-value secret=fake-value", "token=[redacted] password=[redacted] passwd=[redacted] secret=[redacted]"],
    ["client_secret=fake-value&access_token=fake-value", "client_secret=[redacted]&access_token=[redacted]"],
    ['{"password":"fake-value","other":1}', '{"password":"[redacted]","other":1}'],
    ['password="fake-value"', 'password="[redacted]"'],
  ];
  for (const [input, expected] of cases) assert.equal(scrubSecrets(input), expected, input);
});

test("scrubSecrets: leaves ordinary text that only resembles those shapes alone", () => {
  for (const text of ["the token expired", "an sk- prefix", "sk-short", "Bearer", "password reset sent", "authorization failed"]) {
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
  // The credentials span raw offsets 1992-2003, so a cut at 2000 made before the scrub would land
  // inside them and leave "user:p" behind. The text after the URL keeps the result above the cap.
  const error = new Error("x".repeat(1980) + " https://user:pw@host/db " + "y".repeat(3000));
  const message = out(error)["message"] as string;
  assert.equal(message.length, 2000);
  assert.match(message, /https:\/\/\[redacted\]@$/, "the 2000 cut falls just after the redacted credentials");
  assert.doesNotMatch(message, /user|pw@/);
});

test("errSerializer: a secret straddling the pre-cap cut is not left half redacted", () => {
  // Input is cut to four times the cap (8000 characters) before the scrub. The long keys shrink to
  // "[redacted]" so that the end of the cut text stays inside the final cap and can be seen. The
  // cut falls inside the password, after "https://user:fa" / "postgres://user:fa".
  const shrinking = ("sk-" + "a".repeat(200) + " ").repeat(39); // 7956 characters
  for (const url of ["https://user:fakepw@host/db", "postgres://user:fakepw@host/db"]) {
    const filler = "x".repeat(8000 - 15 - shrinking.length);
    const message = out(new Error(shrinking + filler + url))["message"] as string;
    assert.ok(message.length > 400 && message.length < 2000, `${message.length}`);
    assert.doesNotMatch(message, /user|fa/);
    assert.match(message, /\[redacted\]$/);
  }
});

test("errSerializer: input is cut to four times the cap before the scrub, which bounds the cost", () => {
  const error = new Error("a".repeat(100_000));
  error.stack = "b".repeat(100_000);
  const result = out(error);
  assert.equal((result["message"] as string).length, 2000);
  assert.equal((result["stack"] as string).length, 4000);
});

test("scrubSecrets: 16 KB of adversarial input is scrubbed fast", () => {
  const size = 16 * 1024;
  const fill = (unit: string) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
  const inputs: Record<string, string> = {
    dots: fill("a."),
    dashes: fill("a-"),
    schemes: fill("http://"),
    databases: fill("postgres://"),
    databasesWithSpaces: fill("postgres://u:p w "),
    schemeColons: fill("://"),
    longScheme: "a".repeat(size - 3) + "://",
    ats: "@".repeat(size),
    bearer: fill("Bearer "),
    bearerSpaces: "Bearer" + " ".repeat(size),
    keywords: fill("password="),
    quotedKeywords: fill('password="'),
    headers: fill("authorization:"),
    keys: fill("sk-"),
    tabs: fill("token\t"),
    urlsPerRun: fill("http://a "),
    mixed: fill("https://u:p@[::1]/?password=x&token=y Bearer sk-aaaaaaaaaa "),
  };
  scrubSecrets("warm up http://u:p@h password=x Bearer abc sk-abcdefghij"); // let the JIT settle first
  for (const [name, input] of Object.entries(inputs)) {
    const started = performance.now();
    scrubSecrets(input);
    const elapsed = performance.now() - started;
    // Linear work takes a few milliseconds at most; a quadratic rule on 16 KB takes seconds.
    // The bound is loose on purpose so a loaded machine does not make it flaky.
    assert.ok(elapsed < 150, `${name}: ${elapsed.toFixed(1)} ms`);
  }
});

test("errSerializer: type is scrubbed and capped, for the error and for its cause", () => {
  class Named extends Error {}
  Object.defineProperty(Named, "name", { value: "postgres://user:fakepw@host/db" });
  const error = new Named("top", { cause: new Named("inner") });
  const result = out(error);
  assert.equal(result["type"], "[redacted]");
  assert.equal((result["cause"] as Record<string, unknown>)["type"], "[redacted]");
  const shaped = out({ type: "T".repeat(5000), message: "m" });
  assert.equal((shaped["type"] as string).length, 200);
});

test("errSerializer: follows cause three levels deep with the same allowlist, and stops", () => {
  const level4 = new Error("level4-marker");
  const level3 = new UpstreamError("level3 failed postgres://u:p@host/db", { cause: level4 });
  const level2 = new UpstreamError("level2 failed", { cause: level3 });
  const level1 = new UpstreamError("level1 failed", { cause: level2 });
  const top = new UpstreamError("top failed", { cause: level1 });
  const result = out(top);
  const c1 = result["cause"] as Record<string, unknown>;
  const c2 = c1["cause"] as Record<string, unknown>;
  const c3 = c2["cause"] as Record<string, unknown>;
  assert.equal(c1["message"], "level1 failed");
  assert.equal(c2["message"], "level2 failed");
  assert.equal(c3["message"], "level3 failed [redacted]");
  for (const level of [c1, c2, c3]) assert.deepEqual(Object.keys(level).filter((k) => k !== "cause"), ["type", "message", "code", "stack"]);
  assert.ok(!("cause" in c3), "the fourth cause is dropped");
  assert.doesNotMatch(JSON.stringify(result), /level4-marker|test-not-a-secret|u:p@host/);
});

test("errSerializer: a cause cycle terminates", () => {
  const a = new Error("a");
  const b = new Error("b", { cause: a });
  a.cause = b;
  const first = out(a)["cause"] as Record<string, unknown>;
  assert.equal(first["message"], "b");
  assert.ok(!("cause" in first), "the cycle back to a is cut");
  const self = new Error("self");
  self.cause = self;
  assert.ok(!("cause" in out(self)));
});

test("errSerializer: also keeps status, statusCode, errno, syscall, address and port", () => {
  const error = Object.assign(new Error("connect ECONNREFUSED"), {
    code: "ECONNREFUSED", errno: -61, syscall: "connect", address: "127.0.0.1", port: 5432, status: 502, statusCode: 502,
    config: { url: "config-marker" }, headers: { a: "headers-marker" }, request: "request-marker", response: "response-marker",
    detail: "detail-marker", params: "params-marker", query: "query-marker",
  });
  const result = out(error);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "status", "statusCode", "errno", "syscall", "address", "port", "stack"]);
  assert.equal(result["errno"], -61);
  assert.equal(result["syscall"], "connect");
  assert.equal(result["address"], "127.0.0.1");
  assert.equal(result["port"], 5432);
  assert.equal(result["status"], 502);
  assert.doesNotMatch(JSON.stringify(result), /marker/);
});

test("errSerializer: those extra fields keep their types, and strings are scrubbed and capped", () => {
  const error = Object.assign(new Error("x"), { errno: "not-a-number", port: "5432", status: "502", syscall: "s".repeat(1000), address: "postgres://user:fakepw@host/db" });
  const result = out(error);
  assert.ok(!("errno" in result) && !("port" in result) && !("status" in result));
  assert.equal((result["syscall"] as string).length, 200);
  assert.equal(result["address"], "[redacted]");
});

test("errSerializer: an AggregateError keeps its first three errors, allowlisted the same way", () => {
  const inner = (n: number) => new UpstreamError(`inner ${n} postgres://u:p@host/db`);
  const aggregate = new AggregateError([inner(1), inner(2), inner(3), inner(4)], "all failed");
  const result = out(aggregate);
  const errors = result["errors"] as Array<Record<string, unknown>>;
  assert.equal(errors.length, 3);
  assert.deepEqual(errors.map((e) => e["message"]), ["inner 1 [redacted]", "inner 2 [redacted]", "inner 3 [redacted]"]);
  assert.deepEqual(Object.keys(errors[0]!), ["type", "message", "code", "stack"]);
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|u:p@host|inner 4/);
  assert.ok(!("errors" in out(new Error("plain"))));
});

test("errSerializer: a wide, deep tree is bounded", () => {
  const leaf = () => new AggregateError([new Error("l1"), new Error("l2"), new Error("l3")], "leaf");
  const mid = () => new AggregateError([leaf(), leaf(), leaf()], "mid", { cause: leaf() });
  const top = new AggregateError([mid(), mid(), mid()], "top", { cause: mid() });
  const text = JSON.stringify(out(top));
  assert.ok(text.length < 60_000, `${text.length} characters`);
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
