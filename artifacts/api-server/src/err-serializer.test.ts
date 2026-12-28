import assert from "node:assert/strict";
import { test } from "node:test";
import pino from "pino";
import { errSerializer, implicitMessage, safeLogMessage } from "./lib/err-serializer";
import { LEAKY } from "./leak-shapes";

// Every value here is obviously fake. A secret in these tests always contains "fake", so a leak is
// any "fake" in the serialized line.
const WITHHELD = "[message withheld]";
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

class UpstreamError extends Error {
  config = { headers: { authorization: "Bearer test-not-a-secret" } };
  connectionString = "postgres://u:p@host/db";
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

function message(text: unknown): unknown {
  return out(Object.assign(new Error("x"), { message: text }))["message"];
}

// ---------------------------------------------------------------------------------------------
// The fields
// ---------------------------------------------------------------------------------------------

test("errSerializer: keeps only the allowlisted keys of an Error", () => {
  const result = out(new UpstreamError("upstream failed"));
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "stack"]);
  assert.equal(result["type"], "UpstreamError");
  assert.equal(result["message"], "upstream failed");
  assert.equal(result["code"], "ECONNREFUSED");
  assert.equal(typeof result["stack"], "string");
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|u:p@host|marker/);
});

test("errSerializer: type is the constructor name, kept only if it is a plain identifier", () => {
  const named = (name: string) => {
    class Named extends Error {}
    Object.defineProperty(Named, "name", { value: name });
    return out(new Named("x"))["type"];
  };
  assert.equal(named("ProviderError"), "ProviderError");
  assert.equal(named("$_Odd9"), "$_Odd9");
  assert.equal(named("A".repeat(64)), "A".repeat(64));
  assert.equal(named("A".repeat(65)), "Error");
  assert.equal(named("postgres://user:fakepw@host/db"), "Error");
  assert.equal(named("9starts-with-digit"), "Error");
  assert.equal(named("has space"), "Error");
  assert.equal(named(""), "Error");
  assert.equal(out({ type: "ignored-own-type", message: "m" })["type"], "Object");
  assert.equal(out(Object.assign(function failing() {}, { message: "m" }))["type"], "Function");
  assert.equal(out(new Proxy({}, {}))["type"], "Object");
});

test("errSerializer: code is a number, or a short upper-case identifier", () => {
  const code = (value: unknown) => out(Object.assign(new Error("x"), { code: value }))["code"];
  for (const kept of [42, 0, -3, "ECONNREFUSED", "ERR_HTTP_HEADERS_SENT", "23505", "ERR_X.Y-Z", "A".repeat(64)]) assert.equal(code(kept), kept);
  for (const dropped of [NaN, Infinity, "econnrefused", "Has Space", "A".repeat(65), "", "postgres://user:fakepw@host/db", "CODE=fakepw", { nested: "object" }, null, undefined, true]) {
    assert.ok(!("code" in out(Object.assign(new Error("x"), { code: dropped }))), String(dropped));
  }
});

test("errSerializer: status, statusCode, errno and port are kept only as finite integers", () => {
  const error = Object.assign(new Error("x"), { status: 502, statusCode: 503, errno: -111, port: 5432 });
  const result = out(error);
  assert.equal(result["status"], 502);
  assert.equal(result["statusCode"], 503);
  assert.equal(result["errno"], -111);
  assert.equal(result["port"], 5432);
  for (const bad of [1.5, NaN, Infinity, "502", null, {}, true]) {
    const dropped = out(Object.assign(new Error("x"), { status: bad, statusCode: bad, errno: bad, port: bad }));
    for (const key of ["status", "statusCode", "errno", "port"]) assert.ok(!(key in dropped), `${key}: ${String(bad)}`);
  }
});

test("errSerializer: syscall is a short lower-case word", () => {
  const syscall = (value: unknown) => out(Object.assign(new Error("x"), { syscall: value }))["syscall"];
  assert.equal(syscall("connect"), "connect");
  assert.equal(syscall("getaddrinfo"), "getaddrinfo");
  assert.equal(syscall("read_file"), "read_file");
  for (const dropped of ["Connect", "token=fakepw", "connect\nfakepw", "s".repeat(33), "", 5, "postgres://user:fakepw@h"]) {
    assert.ok(!("syscall" in out(Object.assign(new Error("x"), { syscall: dropped }))), String(dropped));
  }
});

test("errSerializer: address is a plain IP literal or localhost", () => {
  const address = (value: unknown) => out(Object.assign(new Error("x"), { address: value }))["address"];
  for (const kept of ["127.0.0.1", "10.0.0.255", "::1", "2001:db8::1", "localhost"]) assert.equal(address(kept), kept);
  for (const dropped of ["fe80::1%eth0", "host.example.test", "https://:fakepw@host", "127.0.0.1\nfakepw", "127.0.0.1 fakepw", "999.1.1.1", "[::1]", 7]) {
    assert.ok(!("address" in out(Object.assign(new Error("x"), { address: dropped }))), String(dropped));
  }
});

test("errSerializer: the extra fields come in a fixed order and nothing else is added", () => {
  const error = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), {
    code: "ECONNREFUSED", errno: -111, syscall: "connect", address: "127.0.0.1", port: 5432, status: 502, statusCode: 502,
    config: { url: "config-marker" }, headers: { a: "headers-marker" }, request: "request-marker", response: "response-marker",
    detail: "detail-marker", params: "params-marker", query: "query-marker", parameters: "parameters-marker", where: "where-marker",
  });
  const result = out(error);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "status", "statusCode", "errno", "syscall", "address", "port", "stack"]);
  assert.equal(result["message"], "connect ECONNREFUSED 127.0.0.1:5432");
  assert.doesNotMatch(JSON.stringify(result), /marker/);
});

test("errSerializer: a getter that throws does not break logging", () => {
  const error = new Error("fine");
  for (const key of ["code", "status", "syscall", "address", "port", "cause", "stack", "constructor"]) {
    Object.defineProperty(error, key, { get() { throw new Error("boom"); }, enumerable: true, configurable: true });
  }
  const result = out(error);
  assert.equal(result["message"], "fine");
  assert.ok(!("code" in result) && !("stack" in result));
});

// ---------------------------------------------------------------------------------------------
// The message gate
// ---------------------------------------------------------------------------------------------

test("message gate: ordinary diagnostic messages pass unchanged", () => {
  for (const text of [
    "connect ECONNREFUSED 127.0.0.1:5432",
    "read ECONNRESET",
    "relation narration_cache does not exist",
    "canceling statement due to statement timeout",
    "Request body is too large.",
    "Cannot read properties of undefined (reading x)",
    "Unexpected end of JSON input",
    "terminating connection due to administrator command",
    "basically fine",
    "",
  ]) assert.equal(message(text), text);
});

test("message gate: a line break, or any character outside the allowed set, withholds the message", () => {
  const withheld = [
    "two\nlines", "two\r\nlines", "two\rlines", `two${LINE_SEPARATOR}lines`, `two${PARAGRAPH_SEPARATOR}lines`,
    "a@b", "a=b", "a{b", "a}b", 'a"b', "a'b", "a`b", "a<b", "a>b", "a?b", "a&b", "a%b",
    "a~b", "a|b", "a$b", "a^b", "a\\b", "a\tb", "a\u0000b", "caf\u00e9", "emoji \u{1F600}",
    "B\u0435arer x", // a Cyrillic "e"
    "pass\u200Bword", // a zero-width space
    "\uFF50assword", // a full-width "p"
    "sk\u2011key", // a non-breaking hyphen
    "a\u00a0b", // a no-break space
  ];
  for (const text of withheld) assert.equal(message(text), WITHHELD, JSON.stringify(text));
});

test("message gate: a URL scheme separator withholds the message", () => {
  for (const text of ["fetch https://host.example.test/x failed", "http://a", "file:///app/x.js", "x ://"]) assert.equal(message(text), WITHHELD, text);
});

test("message gate: a run of 20 or more token characters withholds the message", () => {
  assert.equal(message("a".repeat(19)), "a".repeat(19));
  assert.equal(message("a".repeat(20)), WITHHELD);
  assert.equal(message("Ab1+/_-Ab1+/_-Ab1+/_-Ab1"), WITHHELD);
  assert.equal(message(`${"a".repeat(19)} ${"b".repeat(19)}`), `${"a".repeat(19)} ${"b".repeat(19)}`);
  assert.equal(message("fakefakefakefakefakefake"), WITHHELD);
});

test("message gate: the listed words withhold the message, in any case", () => {
  for (const word of ["bearer", "basic x", "authorization", "token", "secret", "password", "passwd", "cookie", "api-key", "api_key", "apikey", "private", "sk-", "ghp_", "eyj"]) {
    for (const text of [`x ${word} y`, `x ${word.toUpperCase()} y`, `${word}`]) assert.equal(message(text), WITHHELD, text);
  }
  // "basic" needs the space after it.
  assert.equal(message("basic"), "basic");
  assert.equal(message("Tokenizer exceeded budget"), WITHHELD);
});

test("message gate: the text is cut to 500 characters before it is tested, and a passing cut gets an ellipsis", () => {
  const long = "word ".repeat(150);
  assert.equal(message(long), `${"word ".repeat(100)} …`);
  assert.equal(message("x ".repeat(250)), "x ".repeat(250), "exactly 500 characters is not cut");
  assert.equal(message("x ".repeat(250) + "y"), `${"x ".repeat(250)} …`);
  // What is past the cut is never looked at and never shown.
  assert.equal(message("x ".repeat(260) + "password fakepw"), `${"x ".repeat(250)} …`);
  // A message that fails inside the first 500 characters is withheld, with no ellipsis.
  assert.equal(message("x ".repeat(100) + "password " + "y ".repeat(300)), WITHHELD);
  assert.equal(message("x ".repeat(5000) + "postgres://user:fakepw@host/db"), `${"x ".repeat(250)} …`);
});

test("message gate: a string stays, a number or boolean goes through String(), anything else is empty", () => {
  assert.equal(message("text"), "text");
  assert.equal(message(404), "404");
  assert.equal(message(false), "false");
  assert.equal(message({ config: { headers: { authorization: "Bearer test-not-a-secret" } } }), "");
  assert.equal(message(["a", "b"]), "");
  assert.equal(message(null), "");
  assert.equal(message(undefined), "");
  assert.equal(message(Symbol("s")), "");
  assert.equal(message(10n), "");
  assert.equal(message(() => "fn"), "");
  assert.doesNotMatch(JSON.stringify(out(Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } }))), /test-not-a-secret/);
});

test("message gate: the serializer reads the message getter once for its own use", () => {
  let reads = 0;
  const error = new Error("x");
  // V8 builds error.stack lazily and reads the message getter again while it does, which is not ours
  // to control; a plain stack keeps this count to the serializer's own read. The getter is read once
  // per consumer (the serializer, the msg hook, V8's stack), not once per log call.
  error.stack = "Error: x\n    at f (file:///app.ts:1:1)";
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "second read password=fakepw"; } });
  const result = out(error);
  assert.equal(reads, 1);
  assert.equal(result["message"], "first read");
  assert.doesNotMatch(JSON.stringify(result), /fake/);
});

test("message gate: a getter that answers undefined and then a secret is read once and gives an empty message", () => {
  let reads = 0;
  const error = new Error("x");
  error.stack = "Error\n    at f (file:///app.ts:1:1)";
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? undefined : "later postgres://user:fakepw@host/db"; } });
  const result = out(error);
  assert.equal(result["message"], "");
  assert.doesNotMatch(JSON.stringify(result), /fake/);
});

// ---------------------------------------------------------------------------------------------
// The stack: only frames, rebuilt from what matched
// ---------------------------------------------------------------------------------------------

const KEPT_FRAMES = [
  ["    at refreshToken (file:///app/src/auth.ts:10:5)", "    at refreshToken (file:///app/src/auth.ts:10:5)"],
  ["    at Anthropic.makeRequest (file:///app/node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js:1:1)", "    at Anthropic.makeRequest (file:///app/node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js:1:1)"],
  ["    at file:///app/node_modules/.pnpm/pg@8.11.0/node_modules/pg/lib/client.js:20:9", "    at file:///app/node_modules/.pnpm/pg@8.11.0/node_modules/pg/lib/client.js:20:9"],
  ["    at /app/dist/index.mjs:1203:44", "    at /app/dist/index.mjs:1203:44"],
  ["    at new Foo (/app/src/foo.ts:3:4)", "    at new Foo (/app/src/foo.ts:3:4)"],
  ["    at Object.<anonymous> (/app/src/x.js:7:1)", "    at Object.<anonymous> (/app/src/x.js:7:1)"],
  ["    at Foo.bar [as baz] (/app/src/x.js:7:1)", "    at Foo.bar [as baz] (/app/src/x.js:7:1)"],
  ["    at processTicksAndRejections (node:internal/process/task_queues:95:5)", "    at processTicksAndRejections (node:internal/process/task_queues:95:5)"],
  ["    at async Foo.bar (file:///app/x.ts:1:2)", "    at Foo.bar (file:///app/x.ts:1:2)"],
] as const;

const DROPPED_FRAMES = [
  "    at new Promise (<anonymous>)",
  "    at Array.map (native)",
  "    at async Promise.all (index 0)",
  "    at fetchIt (https://user:fakepw@host.example.test/app.js:1:1)",
  "    at paren (https://user:fake)pw@host.example.test/app.js:1:1)",
  "    at slash (https://user:fake/pw@host.example.test/app.js:1:1)",
  "    at connect (postgres://host.example.test/db:2:2)",
  "    at win (C:\\fakepw\\x.js:1:1)",
  "    at query (/app/x.js?token=fakepw:1:1)",
  "    at has=sign (/app/x.js:1:1)",
  "    at f (/app/x.js:1)",
  "    at f (/app/x.js:1:1) extra fakepw",
  "    at password=fakepw",
  "not a frame at all fakepw",
  "",
];

test("stack: frames are rebuilt from what matched, and every other line is dropped", () => {
  const error = new Error("boom");
  error.stack = ["Error: boom", ...KEPT_FRAMES.map(([input]) => input), ...DROPPED_FRAMES].join("\n");
  assert.equal(out(error)["stack"], ["Error: boom", ...KEPT_FRAMES.map(([, output]) => output)].join("\n"));
});

test("stack: a real V8 stack keeps its frames", () => {
  const error = new Error("boom");
  const input = error.stack!.split("\n").map((line) => line.replace("    at async ", "    at "));
  const stack = (out(error)["stack"] as string).split("\n");
  assert.equal(stack[0], "Error: boom");
  assert.ok(stack.length > 1, "at least one frame survives");
  assert.ok(stack.length <= 21);
  for (const frame of stack.slice(1)) assert.ok(input.includes(frame), `an output frame is a real frame: ${frame}`);
});

test("stack: the header is the type and the gated message, never V8's text", () => {
  const error = new UpstreamError("failed password=fakepw");
  const stack = out(error)["stack"] as string;
  assert.equal(stack.split("\n")[0], `UpstreamError: ${WITHHELD}`);
  assert.doesNotMatch(stack, /fake/);
  assert.match(stack, /\n {4}at /);
  const empty = new Error("");
  empty.stack = "Error\n    at f (file:///a.ts:1:1)";
  assert.equal(out(empty)["stack"], "Error\n    at f (file:///a.ts:1:1)");
});

test("stack: at most 20 frames, and a line longer than 600 characters is skipped", () => {
  const error = new Error("boom");
  error.stack = ["Error: boom", ...Array.from({ length: 50 }, (_, i) => `    at f${i} (file:///app.ts:${i + 1}:1)`)].join("\n");
  const frames = (out(error)["stack"] as string).split("\n").slice(1);
  assert.equal(frames.length, 20);
  assert.equal(frames[19], "    at f19 (file:///app.ts:20:1)");
  const long = new Error("boom");
  long.stack = ["Error: boom", `    at f (/${"a".repeat(700)}:1:1)`, "    at g (file:///app.ts:2:2)"].join("\n");
  assert.equal(out(long)["stack"], "Error: boom\n    at g (file:///app.ts:2:2)");
});

test("stack: a message of several lines is skipped as a whole, even when a line looks like a frame", () => {
  const smuggled = "failed\n    at Bearer fakekey123456 (file:///app.ts:1:1)";
  const results = [
    out(new Error(smuggled)),
    out(new Error("top", { cause: new Error(smuggled) })),
    out(new AggregateError([new Error(smuggled)], "all failed")),
  ];
  for (const result of results) assert.doesNotMatch(JSON.stringify(result), /fake/);
  assert.equal(results[0]!["message"], WITHHELD);
  assert.match(results[0]!["stack"] as string, /^Error: \[message withheld\]\n {4}at /, "real frames after the message are kept");
  assert.equal((results[0]!["stack"] as string).includes("Bearer"), false);
});

test("stack: a header that does not match the message gives no frames", () => {
  // The message was changed after the stack was built, so the header holds text we never read.
  const error = new Error("first\n    at Bearer fakekey123456 (file:///app.ts:1:1)");
  void error.stack;
  error.message = "benign";
  const result = out(error);
  assert.equal(result["message"], "benign");
  assert.equal(result["stack"], "Error: benign");
  assert.doesNotMatch(JSON.stringify(result), /fake/);
  // A message that is not a string is not in the header as we read it.
  const object = Object.assign(new Error("x"), { message: { toString: () => "fake" } });
  assert.doesNotMatch(JSON.stringify(out(object)), /fake/);
});

test("stack: a stack built lazily from a message getter that answers differently has no frames and no leak", () => {
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "later read\n    at fake (file:///app.ts:1:1)\npassword=fakepw"; } });
  const result = out(error);
  assert.doesNotMatch(JSON.stringify(result), /fake/);
  assert.equal(result["message"], "first read");
});

test("stack: a class name is the type even when V8 built the header with Error", () => {
  class Foo extends Error {}
  const stack = out(new Foo("boom"))["stack"] as string;
  assert.equal(stack.split("\n")[0], "Foo: boom");
});

test("stack: a stack that is not a string gives no stack key", () => {
  const error = Object.assign(new Error("x"), { stack: { toString: () => "fakepw" } });
  const result = out(error);
  assert.ok(!("stack" in result));
  assert.doesNotMatch(JSON.stringify(result), /fake/);
});

// ---------------------------------------------------------------------------------------------
// Every secret shape reported so far, in every place the serializer writes text
// ---------------------------------------------------------------------------------------------


// The one place a secret-shaped string may appear by design: a constructor name that is a plain
// identifier, which shows as the type and at the head of the stack. Taken out of the output before
// it is searched, so the rest of that output is still held to the rule.
function withoutIdentifierName(secret: string, serialized: string): string {
  return /^[A-Za-z_$][\w$]{0,63}$/.test(secret) ? serialized.split(secret).join("") : serialized;
}

test("leak table: no secret shape reaches the serialized line through any field the serializer writes", () => {
  for (const secret of LEAKY) {
    // A constructor name is source code, not input: one that is a plain identifier is kept by design
    // (see "type is the constructor name"), so only a name that is not one is a channel here.
    class Named extends Error {}
    Object.defineProperty(Named, "name", { value: secret });
    const inMessage = new Named(`message ${secret}`, { cause: new Named(`cause ${secret}`) });
    const inFields = Object.assign(new Error("x"), { syscall: secret, address: secret });
    Object.defineProperty(inFields, "code", { value: secret, enumerable: true });
    const staleStack = new Error(secret);
    void staleStack.stack;
    staleStack.message = "benign";
    // The header matches the message, so the lines after it are parsed as frames: the secret is in the
    // place of a whole frame and of a path, where the strict frame shape must refuse it.
    const stackText = new Error(secret);
    stackText.stack = `Error: ${secret}\n    at ${secret}\n    at f (${secret}:1:1)\n    at g (file:///app.ts:2:2)`;
    const aggregate = new AggregateError([new Error(secret), Object.assign(new Error("x"), { cause: new Error(secret) })], secret);
    const shifting = (() => {
      let reads = 0;
      const error = new Error("x");
      Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : secret; } });
      return error;
    })();
    const undefinedThenSecret = (() => {
      let reads = 0;
      const error = new Error("x");
      Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? undefined : secret; } });
      return error;
    })();
    const serialized = (value: unknown) => withoutIdentifierName(secret, JSON.stringify(errSerializer(value)));
    for (const value of [inMessage, inFields, staleStack, stackText, aggregate, shifting, undefinedThenSecret, secret, { message: secret, stack: secret, type: secret, cause: { message: secret } }]) {
      assert.doesNotMatch(serialized(value), /fake/, JSON.stringify(secret));
    }
    for (const value of [inMessage, staleStack, aggregate, shifting, undefinedThenSecret, Object.assign(function failing() {}, { message: secret })]) {
      assert.doesNotMatch(safeLogMessage(value), /fake/, JSON.stringify(secret));
    }
  }
});

// ---------------------------------------------------------------------------------------------
// cause, aggregates and the rest of the shape
// ---------------------------------------------------------------------------------------------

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
  assert.equal(c3["message"], WITHHELD);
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

test("errSerializer: an AggregateError keeps its first three errors, allowlisted the same way", () => {
  const inner = (n: number) => new UpstreamError(`inner ${n} postgres://u:p@host/db`);
  const aggregate = new AggregateError([inner(1), inner(2), inner(3), inner(4)], "all failed");
  const result = out(aggregate);
  const errors = result["errors"] as Array<Record<string, unknown>>;
  assert.equal(errors.length, 3);
  assert.deepEqual(errors.map((e) => e["message"]), [WITHHELD, WITHHELD, WITHHELD]);
  assert.deepEqual(Object.keys(errors[0]!), ["type", "message", "code", "stack"]);
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|u:p@host|inner 4/);
});

test("errSerializer: an errors array is read only on a real AggregateError", () => {
  const ordinary = Object.assign(new Error("ordinary"), { errors: [new Error("errors-marker")] });
  assert.ok(!("errors" in out(ordinary)));
  assert.doesNotMatch(JSON.stringify(out(ordinary)), /errors-marker/);
  const shaped = { message: "m", errors: [{ message: "errors-marker" }] };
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

test("errSerializer: a wide, deep tree is bounded to ten errors", () => {
  const leaf = () => new AggregateError([new Error("l1"), new Error("l2"), new Error("l3")], "leaf");
  const mid = () => new AggregateError([leaf(), leaf(), leaf()], "mid", { cause: leaf() });
  const top = new AggregateError([mid(), mid(), mid()], "top", { cause: mid() });
  const count = (value: unknown): number => {
    const node = value as { cause?: unknown; errors?: unknown[] };
    return 1 + (node.cause ? count(node.cause) : 0) + (node.errors ?? []).reduce<number>((sum, e) => sum + count(e), 0);
  };
  assert.ok(count(out(top)) <= 10);
});

test("errSerializer: a cause that is not an object is reduced to a type and a gated message", () => {
  const cause = out(new Error("top", { cause: "stringy postgres://u:p@host/db cause" }))["cause"] as Record<string, unknown>;
  assert.equal(cause["message"], WITHHELD);
  assert.deepEqual(Object.keys(cause).sort(), ["message", "type"]);
  const plain = out(new Error("top", { cause: "stringy cause" }))["cause"] as Record<string, unknown>;
  assert.equal(plain["message"], "stringy cause");
});

test("errSerializer: an error without cause has no cause key, and null or undefined pass through", () => {
  assert.ok(!("cause" in out(new Error("plain"))));
  assert.equal(errSerializer(undefined), undefined);
  assert.equal(errSerializer(null), null);
});

test("errSerializer: a thrown non-Error value is logged as a type and a gated message", () => {
  const result = out("failed postgres://u:p@host/db");
  assert.deepEqual(result, { type: "string", message: WITHHELD });
  assert.deepEqual(out("plain failure"), { type: "string", message: "plain failure" });
});

test("errSerializer: an error-shaped plain object and a function are allowlisted the same way", () => {
  const shaped = { type: "ProviderError", message: "failed postgresql://user:pw@host:5432/db", code: 429, headers: { authorization: "Bearer test-not-a-secret" }, cause: { message: "inner", config: "config-marker" } };
  const result = out(shaped);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "cause"]);
  assert.equal(result["type"], "Object");
  assert.equal(result["message"], WITHHELD);
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|user:pw|config-marker/);
  const fn = out(Object.assign(function failing() {}, { message: "failed password=fakepw", config: "config-marker" }));
  assert.equal(fn["message"], WITHHELD);
  assert.doesNotMatch(JSON.stringify(fn), /fake|config-marker/);
});

// ---------------------------------------------------------------------------------------------
// The message read for the top-level msg
// ---------------------------------------------------------------------------------------------

test("safeLogMessage: it returns the gated message, and an empty string when there is nothing to show", () => {
  assert.equal(safeLogMessage(new Error("plain")), "plain");
  assert.equal(safeLogMessage(new Error("connect failed postgres://u:p@host/db")), WITHHELD);
  assert.equal(safeLogMessage(Object.assign(new Error("x"), { message: 7 })), "7");
  assert.equal(safeLogMessage(new Error("")), "");
  assert.equal(safeLogMessage({}), "");
  assert.equal(safeLogMessage(undefined), "");
  assert.equal(safeLogMessage("a string"), "");
  assert.equal(safeLogMessage(null), "");
  assert.equal(safeLogMessage(42), "");
});

test("safeLogMessage: an object message gives an empty string, so config and headers cannot reach msg", () => {
  const error = Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } });
  assert.equal(safeLogMessage(error), "");
});

test("safeLogMessage: it reads the getter once, and a getter that throws gives an empty string", () => {
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "first read" : "second read password=fakepw"; } });
  assert.equal(safeLogMessage(error), "first read");
  assert.equal(reads, 1);
  const throwing = new Error("x");
  Object.defineProperty(throwing, "message", { get() { throw new Error("getter boom"); } });
  assert.equal(safeLogMessage(throwing), "");
});

test("safeLogMessage: it reads message from a function, and from a Proxy whose has trap says there is none", () => {
  const fn = Object.assign(function failing() {}, { message: "failed password=fakepw" });
  assert.equal(safeLogMessage(fn), WITHHELD);
  const proxy = new Proxy({}, { has: () => false, get: (_target, key) => (key === "message" ? "failed password=fakepw" : undefined) });
  assert.equal("message" in proxy, false);
  assert.equal(safeLogMessage(proxy), WITHHELD);
});

// ---------------------------------------------------------------------------------------------
// The implicit msg: what the logger gives pino so that pino never reads err.message itself
// ---------------------------------------------------------------------------------------------

test("implicitMessage: an Error, or an object with an err, gets the gated message when there is no message string", () => {
  const error = new Error("connect ECONNREFUSED 127.0.0.1:5432");
  assert.equal(implicitMessage([error]), "connect ECONNREFUSED 127.0.0.1:5432");
  assert.equal(implicitMessage([{ err: error }]), "connect ECONNREFUSED 127.0.0.1:5432");
  assert.equal(implicitMessage([{ err: error, requestId: "r1" }]), "connect ECONNREFUSED 127.0.0.1:5432");
  assert.equal(implicitMessage([new Error("failed postgres://user:fakepw@host/db")]), WITHHELD);
  assert.equal(implicitMessage([{ err: new Error("failed password=fakepw") }]), WITHHELD);
});

test("implicitMessage: an empty, unreadable or non-string message gives \"error\"", () => {
  const throwing = new Error("x");
  Object.defineProperty(throwing, "message", { get() { throw new Error("getter boom"); } });
  assert.equal(implicitMessage([new Error("")]), "error");
  assert.equal(implicitMessage([throwing]), "error");
  assert.equal(implicitMessage([{ err: throwing }]), "error");
  assert.equal(implicitMessage([Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } })]), "error");
});

test("implicitMessage: a function err, a Proxy err and an error-like object are covered, whatever `in` says", () => {
  assert.equal(implicitMessage([{ err: Object.assign(function failing() {}, { message: "failed password=fakepw" }) }]), WITHHELD);
  const proxy = new Proxy({}, { has: () => false, get: (_target, key) => (key === "message" ? "failed password=fakepw" : undefined) });
  assert.equal(implicitMessage([{ err: proxy }]), WITHHELD);
  assert.equal(implicitMessage([proxy]), WITHHELD);
  assert.equal(implicitMessage([{ message: "plain failure" }]), "plain failure");
  assert.equal(implicitMessage([{ stack: "Error: x" }]), "error");
  assert.equal(implicitMessage([{ name: "SomeError" }]), "error");
  assert.equal(implicitMessage([Object.assign(function failing() {}, { message: "plain failure" })]), "plain failure");
});

test("implicitMessage: it reads the message once, and a getter that answers undefined and then a secret gives \"error\"", () => {
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? undefined : "later postgres://user:fakepw@host/db"; } });
  assert.equal(implicitMessage([error]), "error");
  assert.equal(reads, 1);
});

test("implicitMessage: every call that has its own message, or no error, is left alone", () => {
  const error = new Error("x");
  assert.equal(implicitMessage([error, "explicit"]), undefined);
  assert.equal(implicitMessage([{ err: error }, "explicit"]), undefined);
  assert.equal(implicitMessage([{ err: error, msg: "own" }]), undefined);
  assert.equal(implicitMessage(["just a string"]), undefined);
  assert.equal(implicitMessage([{ requestId: "r1", port: 8080 }]), undefined);
  assert.equal(implicitMessage([{ err: "not an object", requestId: "r1" }]), undefined);
  assert.equal(implicitMessage([{ err: undefined }]), undefined);
  assert.equal(implicitMessage([undefined]), undefined);
  assert.equal(implicitMessage([null]), undefined);
  assert.equal(implicitMessage([]), undefined);
});

// ---------------------------------------------------------------------------------------------
// Scaling
// ---------------------------------------------------------------------------------------------

function perRun(run: (size: number) => unknown, size: number, iterations: number): number {
  const samples: number[] = [];
  for (let sample = 0; sample < 5; sample++) {
    const started = performance.now();
    for (let i = 0; i < iterations; i++) run(size);
    samples.push((performance.now() - started) / iterations);
  }
  return samples.sort((a, b) => a - b)[2]!;
}

test("the gate and the frame parser scale linearly (16 KB takes about 8 times 2 KB, not 64 times)", () => {
  const fill = (unit: string, size: number) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
  const units: Record<string, string> = {
    words: "a ",
    tokenRuns: "a-",
    slashRuns: "a/b",
    schemes: "http://",
    colons: "::",
    dots: "a.",
    lines: "a\n",
    blankLines: "\n",
    crlf: "a\r\n",
    frames: "    at f (file:///a.js:1:1)\n",
    nearFrames: "    at f (file:///a.js:1)\n",
    longFns: `    at ${"a ".repeat(60)}(file:///a.js:1:1)\n`,
    longPaths: `    at f (/${"a/".repeat(140)}:1:1)\n`,
    nearPaths: `    at f (/${"a".repeat(250)}\n`,
    parens: "    at (((((((((((((((((((((\n",
    atSpaces: "    at     at     at     at \n",
    digits: "    at f (/a.js:1111111:11111111)\n",
    mixed: "    at f (https://u:p@[::1]/?password=x&token=y Bearer sk-aaaaaaaaaa\n",
  };
  const asMessage = (unit: string) => (size: number) => errSerializer(Object.assign(new Error(), { message: fill(unit, size) }));
  const asStack = (unit: string) => {
    const bodies = new Map<number, Error>();
    return (size: number) => {
      let error = bodies.get(size);
      if (!error) {
        error = new Error("x");
        error.stack = `Error: x\n${fill(unit, size)}`;
        bodies.set(size, error);
      }
      return errSerializer(error);
    };
  };
  // Warm the JIT, then time every unit as a message and as a stack body.
  for (const unit of Object.values(units)) { asMessage(unit)(4096); asStack(unit)(4096); }
  for (const [name, unit] of Object.entries(units)) {
    for (const [kind, run] of [["message", asMessage(unit)], ["stack", asStack(unit)]] as const) {
      const small = perRun(run, 2 * 1024, 100);
      const large = perRun(run, 16 * 1024, 100);
      // Linear is about 8, a quadratic rule about 64. 20 leaves room for timer noise on a busy machine.
      assert.ok(large / small < 20, `${kind} ${name}: 2 KB ${small.toFixed(4)} ms, 16 KB ${large.toFixed(4)} ms, ratio ${(large / small).toFixed(1)}`);
      // And a loose ceiling, so a uniformly slow rule cannot pass on the ratio alone.
      assert.ok(large < 100, `${kind} ${name}: 16 KB took ${large.toFixed(2)} ms`);
    }
  }
});

test("a very large message is cut before it is looked at", () => {
  const started = performance.now();
  const result = out(Object.assign(new Error(), { message: "a ".repeat(5_000_000) }));
  assert.equal((result["message"] as string).length, 502);
  assert.ok(performance.now() - started < 1000);
});

// ---------------------------------------------------------------------------------------------
// With pino
// ---------------------------------------------------------------------------------------------

test("pino: a logger with this serializer writes only the allowlist for err", () => {
  const lines: string[] = [];
  const log = pino({ serializers: { err: errSerializer } }, { write: (line: string) => { lines.push(line); } });
  log.error({ err: new UpstreamError("boom") }, "failed");
  const line = JSON.parse(lines[0]!) as { err: Record<string, unknown> };
  assert.deepEqual(Object.keys(line.err), ["type", "message", "code", "stack"]);
  assert.doesNotMatch(lines[0]!, /test-not-a-secret|u:p@host/);
});
