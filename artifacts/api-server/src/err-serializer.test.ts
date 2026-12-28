import assert from "node:assert/strict";
import { test } from "node:test";
import pino from "pino";
import { errSerializer, redactLines, safeLogMessage } from "./lib/err-serializer";

// Every value here is obviously fake.
const FAKE_PG = "postgres://u:p@host/db";
const MARK = "[redacted: possible secret]";
const NO_LIMIT = 10_000_000;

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

// ---------------------------------------------------------------------------------------------
// Line-level redaction
// ---------------------------------------------------------------------------------------------

test("redactLines: a line with a marker is replaced whole, other lines are kept", () => {
  assert.equal(redactLines("first line\nconnect to postgres://u:p@host/db failed\nlast line", NO_LIMIT), `first line\n${MARK}\nlast line`);
});

test("redactLines: ordinary text is kept as it is", () => {
  for (const text of [
    "connect ECONNREFUSED 127.0.0.1:5432",
    "Unexpected end of JSON input",
    "https://api.example.test:8443/v1/path",
    "mail me at someone@example.test",
    "relation \"fights\" does not exist",
    "plain message",
    "",
  ]) {
    assert.equal(redactLines(text, NO_LIMIT), text);
  }
});

test("redactLines: each secret marker redacts its line, in any case", () => {
  const lines = [
    "https://user:fakepw@host.example.test/x",
    "https://:fakepw@host.example.test",
    "see https://host.example.test/a?next=https://user:fakepw@other.example.test",
    "postgres://host.example.test/db",
    "postgresql+asyncpg://host.example.test/db",
    "mongodb+srv://host.example.test/db",
    "MONGODB://host.example.test",
    "redis://host.example.test", "rediss://host.example.test", "mysql://host.example.test", "amqp://host.example.test", "amqps://host.example.test",
    "the Password was wrong", "passwd=x", "pwd=x", "client secret", "invalid token", "Authorization failed", "got a bearer value",
    "api-key", "api_key", "apikey", "x-api-key", "Cookie: a=b", "Set-Cookie: a=b", "sk-ab", "PRIVATE_KEY", "private_key",
  ];
  for (const line of lines) assert.equal(redactLines(`before ${line} after`, NO_LIMIT), MARK, line);
});

test("redactLines: the shapes the span-level rules missed are all redacted", () => {
  const shapes = [
    '{"password":"fake pw"}',
    '{"password":"fake,pw"}',
    '{"password":"fake&pw"}',
    "{'password': 'fake pw'}",
    '{"x-api-key":"fake key value"}',
    '{"X-API-KEY": "fake key value"}',
    '{"a":"https://host.example.test/x","b":"postgres://user:fakepw@host.example.test/db"}',
    '{"a":"https://host.example.test/x","b":"https://user:fakepw@host.example.test/db"}',
    "https://user:fake\tpw@host.example.test/x",
    "postgres://user:fake\tpw@host.example.test/db",
    "sk-ab",
    "sk-fakekey",
  ];
  for (const shape of shapes) {
    const result = redactLines(`prefix ${shape} suffix`, NO_LIMIT);
    assert.equal(result, MARK, JSON.stringify(shape));
  }
});

test("redactLines: credentials split by a line break are redacted with the lines they run over", () => {
  for (const text of [
    "postgres://user:fake\npw@host.example.test/db",
    "postgres://user:fake\r\npw@host.example.test/db",
    "postgres://user:fake\rpw@host.example.test/db",
    "https://user:fake\npw@host.example.test/x",
    "https://user:fake\r\npw@host.example.test/x",
    "https://user:fake\npw\nmore@host.example.test/x",
    "postgres://user:fake pw@host.example.test/db",
  ]) {
    const result = redactLines(`ok before\n${text}\nok after`, NO_LIMIT);
    assert.doesNotMatch(result, /user|fake|pw|more|host/, JSON.stringify(text));
    assert.match(result, /^ok before\n/);
    assert.match(result, /\nok after$/);
  }
});

test("redactLines: a URL line without an @ is kept, and so is the line after it", () => {
  assert.equal(redactLines("see https://api.example.test/docs\nnext line", NO_LIMIT), "see https://api.example.test/docs\nnext line");
});

test("redactLines: stack frames stay readable, whatever their paths and function names", () => {
  const stack = [
    "Error: boom",
    "    at refreshToken (file:///app/src/auth.ts:10:5)",
    "    at Anthropic.makeRequest (file:///app/node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js:1:1)",
    "    at file:///app/node_modules/.pnpm/pg@8.11.0/node_modules/pg/lib/client.js:20:9",
    "    at async Promise.all (index 0)",
    "    at processTicksAndRejections (node:internal/process/task_queues:95:5)",
  ].join("\n");
  assert.equal(redactLines(stack, NO_LIMIT, { frames: true }), stack);
});

test("redactLines: a stack frame is redacted when it holds URL credentials or a database scheme", () => {
  const stack = [
    "Error: boom",
    "    at fetchIt (https://user:fakepw@host.example.test/app.js:1:1)",
    "    at connect (postgres://host.example.test/db:2:2)",
    "    at ok (file:///app/src/ok.ts:3:3)",
  ].join("\n");
  assert.equal(redactLines(stack, NO_LIMIT, { frames: true }), ["Error: boom", `${MARK}`, `${MARK}`, "    at ok (file:///app/src/ok.ts:3:3)"].join("\n"));
});

test("redactLines: without frames mode, a line that looks like a frame is still checked for keywords", () => {
  assert.equal(redactLines("    at password=fakepw:1:2", NO_LIMIT), MARK);
  assert.equal(redactLines("Error: x\n    at password=fakepw:1:2", NO_LIMIT, { frames: false }), `Error: x\n${MARK}`);
});

test("errSerializer: a stack's frames survive, and its message line is checked", () => {
  const error = new Error("failed for token");
  error.stack = [
    "Error: failed for token",
    "    at refreshToken (file:///app/src/auth.ts:10:5)",
    "    at Anthropic.makeRequest (file:///app/node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js:1:1)",
  ].join("\n");
  const result = out(error);
  assert.equal(result["message"], MARK);
  assert.equal(result["stack"], [MARK, "    at refreshToken (file:///app/src/auth.ts:10:5)", "    at Anthropic.makeRequest (file:///app/node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js:1:1)"].join("\n"));
});

test("errSerializer: redacts a postgresql URL in the message and the stack", () => {
  const error = new Error("connect failed: postgresql://user:pw@host:5432/db refused");
  const result = out(error);
  assert.equal(result["message"], MARK);
  assert.doesNotMatch(String(result["stack"]), /user:pw|host:5432/);
  assert.equal((result["stack"] as string).split("\n")[0], MARK);
});

// Credential shapes that earlier rules let through, in every field that is kept.
const LEAKY = [
  "https://:fakepw@host.example.test/x",
  "amqp://:fakepw@host.example.test",
  "https://user:fake'pw@host.example.test/x",
  "postgres://user:fake)pw@host.example.test/db",
  "postgres://user:fake pw@host.example.test/db",
  "postgres://user:fakepw@[::1]:5432/db?sslmode=require&password=fakepw-query",
  "postgresql://user:fakepw@[2001:db8::1]:5432/db?options=-c%20search_path%3Dfakepw",
  "redis://:fakepw@[::1]:6379/0",
  '{"password":"fake pw"}',
  '{"x-api-key":"fake key"}',
  '{"a":"https://host.example.test/x","b":"postgres://user:fakepw@host.example.test/db"}',
  "postgres://user:fake\tpw@host.example.test/db",
  "https://user:fake\tpw@host.example.test/x",
  "sk-fakekey123",
];
const LEAK_MARKER = /fake|pw@|::1|2001:db8/;

test("errSerializer: no credential shape leaks through message, stack, code, type, syscall, address or cause", () => {
  for (const secret of LEAKY) {
    class Named extends Error {}
    Object.defineProperty(Named, "name", { value: secret });
    const error = Object.assign(new Named(`message ${secret}`, { cause: new Named(`cause ${secret}`) }), { syscall: secret, address: secret });
    error.stack = `Error: message ${secret}\n    at somewhere (file:///app.ts:1:1)`;
    Object.defineProperty(error, "code", { value: secret, enumerable: true });
    const raw = JSON.stringify(out(error));
    assert.doesNotMatch(raw, LEAK_MARKER, JSON.stringify(secret));
  }
});

test("errSerializer: a redacted type, code, syscall or address is the marker", () => {
  const error = Object.assign(new Error("x"), { code: "postgres://user:fakepw@host/db", syscall: "token", address: "sk-ab" });
  const result = out(error);
  assert.equal(result["code"], MARK);
  assert.equal(result["syscall"], MARK);
  assert.equal(result["address"], MARK);
  assert.equal(out({ type: "postgres://user:fakepw@host/db", message: "m" })["type"], MARK);
});

// ---------------------------------------------------------------------------------------------
// Cut to the cap first, then redact
// ---------------------------------------------------------------------------------------------

test("errSerializer: caps message at 2000 and stack at 4000 characters", () => {
  const error = new Error("m".repeat(10_000));
  error.stack = "s".repeat(50_000);
  const result = out(error);
  assert.equal((result["message"] as string).length, 2000);
  assert.equal((result["stack"] as string).length, 4000);
});

test("errSerializer: a marker past the cap is cut away with the rest of the text", () => {
  const result = out(new Error("m".repeat(2500) + " password=fakepw"));
  assert.equal((result["message"] as string).length, 2000);
  assert.doesNotMatch(JSON.stringify(result), /fakepw/);
});

test("errSerializer: a marker inside the cap redacts its whole line, which can be shorter than the cap", () => {
  const result = out(new Error("m".repeat(1000) + " password=fakepw " + "m".repeat(5000)));
  assert.equal(result["message"], MARK);
});

test("errSerializer: a line cut mid-secret leaves no secret and no prefix of one", () => {
  // The secret is placed so that the 2000-character cut falls after 0, 1, 2 ... all of its
  // characters. Cutting only shortens a line, so a marker that is still there redacts the line, and
  // a cut line that holds ://, sk-, = or : is redacted as a boundary line even if its marker is gone.
  const secrets = [
    "https://user:fakepw@host.example.test/db",
    "postgres://user:fakepw@host.example.test/db",
    "password=fakepw",
    "sk-fakekey123456",
    "Authorization: Bearer fakekey123456",
    '{"x-api-key":"fakekey 123456"}',
    '{"password":"fake,pw"}',
  ];
  for (const secret of secrets) {
    for (let kept = 0; kept <= secret.length; kept++) {
      const text = "x".repeat(2000 - kept) + secret + "y".repeat(20);
      const message = out(new Error(text))["message"] as string;
      assert.doesNotMatch(message, /fake|user|pw/i, `${secret} cut after ${kept} characters`);
      assert.ok(message.length <= 2000);
    }
  }
});

test("errSerializer: a cut can leave a short sk- stub or a colon, and the boundary line is still redacted", () => {
  assert.equal(out(new Error("x".repeat(1997) + "sk-fakekey123456"))["message"], MARK);
  assert.equal(out(new Error("x".repeat(1991) + "https://user:fakepw@host"))["message"], MARK);
  assert.equal(out(new Error("x".repeat(1999) + "=fakepw"))["message"], MARK);
});

test("errSerializer: a cut that removes the marker itself leaves nothing from the secret", () => {
  const message = out(new Error("x".repeat(1996) + "pass" + "word=fakepw"))["message"] as string;
  assert.equal(message, "x".repeat(1996) + "pass");
});

// ---------------------------------------------------------------------------------------------
// Scaling
// ---------------------------------------------------------------------------------------------

function perRun(input: string, iterations: number): number {
  const samples: number[] = [];
  for (let sample = 0; sample < 5; sample++) {
    const started = performance.now();
    for (let i = 0; i < iterations; i++) redactLines(input, NO_LIMIT, { frames: true });
    samples.push((performance.now() - started) / iterations);
  }
  return samples.sort((a, b) => a - b)[2]!;
}

test("redactLines: the cost scales linearly (16 KB takes about 8 times 2 KB, not 64 times)", () => {
  const fill = (unit: string, size: number) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
  const units: Record<string, string> = {
    dots: "a.",
    schemes: "http://",
    databases: "postgres://",
    databasesWithAt: "postgres://u:p w@",
    schemeColons: "://",
    plusSchemes: "postgres+",
    ats: "@",
    lines: "a\n",
    urlLines: "http://a\n",
    urlLinesWithAt: "http://a\nb@\n",
    crlf: "a\r\n",
    frames: "    at f (file:///a.js:1:1)\n",
    framesWithAuthority: "    at f (https://a:b/c.js:1:1)\n",
    bearer: "Bearer ",
    keywords: "password=",
    quotedKeywords: 'password="',
    headers: "authorization:",
    keys: "sk-",
    tabs: "token\t",
    urlsPerRun: "http://a ",
    mixed: "https://u:p@[::1]/?password=x&token=y Bearer sk-aaaaaaaaaa\n",
  };
  redactLines(fill("http://u:p@h password=x\n", 4096), NO_LIMIT); // let the JIT settle first
  for (const [name, unit] of Object.entries(units)) {
    const small = perRun(fill(unit, 2 * 1024), 100);
    const large = perRun(fill(unit, 16 * 1024), 100);
    // Linear is about 8, a quadratic rule about 64. 20 leaves room for timer noise on a busy machine.
    assert.ok(large / small < 20, `${name}: 2 KB ${small.toFixed(4)} ms, 16 KB ${large.toFixed(4)} ms, ratio ${(large / small).toFixed(1)}`);
    // And a loose ceiling, so a uniformly slow rule cannot pass on the ratio alone.
    assert.ok(large < 100, `${name}: 16 KB took ${large.toFixed(2)} ms`);
  }
});

// ---------------------------------------------------------------------------------------------
// The rest of the allowlist
// ---------------------------------------------------------------------------------------------

test("errSerializer: type is capped at 200 characters", () => {
  assert.equal((out({ type: "T".repeat(5000), message: "m" })["type"] as string).length, 200);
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
  assert.equal(c3["message"], MARK);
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

test("errSerializer: those extra fields keep their types, and strings are capped", () => {
  const error = Object.assign(new Error("x"), { errno: "not-a-number", port: "5432", status: "502", syscall: "s".repeat(1000) });
  const result = out(error);
  assert.ok(!("errno" in result) && !("port" in result) && !("status" in result));
  assert.equal((result["syscall"] as string).length, 200);
});

test("errSerializer: an AggregateError keeps its first three errors, allowlisted the same way", () => {
  const inner = (n: number) => new UpstreamError(`inner ${n} postgres://u:p@host/db`);
  const aggregate = new AggregateError([inner(1), inner(2), inner(3), inner(4)], "all failed");
  const result = out(aggregate);
  const errors = result["errors"] as Array<Record<string, unknown>>;
  assert.equal(errors.length, 3);
  assert.deepEqual(errors.map((e) => e["message"]), [MARK, MARK, MARK]);
  assert.deepEqual(Object.keys(errors[0]!), ["type", "message", "code", "stack"]);
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|u:p@host|inner 4/);
});

test("errSerializer: an errors array is read only on a real AggregateError", () => {
  const ordinary = Object.assign(new Error("ordinary"), { errors: [new Error("errors-marker")] });
  assert.ok(!("errors" in out(ordinary)));
  assert.doesNotMatch(JSON.stringify(out(ordinary)), /errors-marker/);
  const shaped = { type: "Shaped", message: "m", errors: [{ message: "errors-marker" }] };
  assert.ok(!("errors" in out(shaped)));
});

test("errSerializer: an AggregateError entry that throws when read is skipped, the others are kept", () => {
  const entries: unknown[] = [new Error("first"), new Error("second"), new Error("third")];
  Object.defineProperty(entries, 1, { get() { throw new Error("index getter boom"); } });
  const aggregate = new AggregateError([], "all failed");
  Object.defineProperty(aggregate, "errors", { value: entries });
  const errors = out(aggregate)["errors"] as Array<Record<string, unknown>>;
  assert.deepEqual(errors.map((e) => e["message"]), ["first", "third"]);
  const hostile = new AggregateError([], "hostile");
  Object.defineProperty(hostile, "errors", { get() { throw new Error("errors getter boom"); } });
  assert.ok(!("errors" in out(hostile)));
});

test("errSerializer: a wide, deep tree is bounded", () => {
  const leaf = () => new AggregateError([new Error("l1"), new Error("l2"), new Error("l3")], "leaf");
  const mid = () => new AggregateError([leaf(), leaf(), leaf()], "mid", { cause: leaf() });
  const top = new AggregateError([mid(), mid(), mid()], "top", { cause: mid() });
  const text = JSON.stringify(out(top));
  assert.ok(text.length < 60_000, `${text.length} characters`);
});

test("errSerializer: a cause that is not an Error is reduced to a redacted string message", () => {
  const error = new Error("top", { cause: "stringy postgres://u:p@host/db cause" });
  const cause = out(error)["cause"] as Record<string, unknown>;
  assert.equal(cause["message"], MARK);
  assert.deepEqual(Object.keys(cause).sort(), ["message", "type"]);
});

test("errSerializer: an error without cause has no cause key", () => {
  assert.ok(!("cause" in out(new Error("plain"))));
});

test("errSerializer: a thrown non-Error value is logged as a redacted message", () => {
  const result = out("failed postgres://u:p@host/db");
  assert.equal(result["message"], MARK);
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
  assert.equal(result["message"], MARK);
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|user:pw|config-marker/);
});

// ---------------------------------------------------------------------------------------------
// A message that is not a string
// ---------------------------------------------------------------------------------------------

test("errSerializer: a string message stays, a number or boolean goes through String(), anything else is replaced", () => {
  const withMessage = (message: unknown) => out(Object.assign(new Error("x"), { message }))["message"];
  assert.equal(withMessage("text"), "text");
  assert.equal(withMessage(404), "404");
  assert.equal(withMessage(false), "false");
  assert.equal(withMessage({ config: { headers: { authorization: "Bearer test-not-a-secret" } } }), "[non-string message]");
  assert.equal(withMessage(["a", "b"]), "[non-string message]");
  assert.equal(withMessage(null), "[non-string message]");
  assert.equal(withMessage(Symbol("s")), "[non-string message]");
  assert.equal(withMessage(() => "fn"), "[non-string message]");
  const result = out(Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } }));
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret/);
});

test("errSerializer: the message getter is read once, and the value reused", () => {
  let reads = 0;
  const error = new Error("x");
  // V8 builds error.stack lazily and reads the message getter while it does, which is not ours to
  // control; a plain stack keeps this count to the serializer's own reads.
  error.stack = "Error: x\n    at f (file:///app.ts:1:1)";
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "second read password=fakepw"; } });
  const result = out(error);
  assert.equal(reads, 1);
  assert.equal(result["message"], "first read");
  assert.doesNotMatch(JSON.stringify(result), /fakepw/);
});

test("errSerializer: a stack that V8 builds from a shifting message getter is still redacted", () => {
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "later read password=fakepw"; } });
  assert.doesNotMatch(JSON.stringify(out(error)), /fakepw/);
});

test("safeLogMessage: a string, number or boolean message is returned as a redacted string", () => {
  assert.equal(safeLogMessage(new Error("plain")), "plain");
  assert.equal(safeLogMessage(new Error("connect failed postgres://u:p@host/db")), MARK);
  assert.equal(safeLogMessage(Object.assign(new Error("x"), { message: 7 })), "7");
  assert.equal(safeLogMessage(new Error("")), "");
});

test("safeLogMessage: an object message is replaced, so config and headers cannot reach msg", () => {
  const error = Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } });
  assert.equal(safeLogMessage(error), "[non-string message]");
});

test("safeLogMessage: it reads the getter once and never returns undefined when there is a message property", () => {
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "second read password=fakepw"; } });
  assert.equal(safeLogMessage(error), "first read");
  assert.equal(reads, 1);

  const undefinedMessage = Object.assign(new Error("x"), { message: undefined });
  assert.equal(safeLogMessage(undefinedMessage), "");

  const throwing = new Error("x");
  Object.defineProperty(throwing, "message", { get() { throw new Error("getter boom"); } });
  assert.equal(safeLogMessage(throwing), "");
});

test("safeLogMessage: no message property, or not an object, leaves the message to pino", () => {
  assert.equal(safeLogMessage({}), undefined);
  assert.equal(safeLogMessage(undefined), undefined);
  assert.equal(safeLogMessage("a string"), undefined);
  assert.equal(safeLogMessage(null), undefined);
});

test("pino: a logger with this serializer writes only the allowlist for err", () => {
  const lines: string[] = [];
  const log = pino({ serializers: { err: errSerializer } }, { write: (line: string) => { lines.push(line); } });
  log.error({ err: new UpstreamError("boom") }, "failed");
  const line = JSON.parse(lines[0]!) as { err: Record<string, unknown> };
  assert.deepEqual(Object.keys(line.err), ["type", "message", "code", "stack"]);
  assert.doesNotMatch(lines[0]!, /test-not-a-secret|u:p@host/);
});
