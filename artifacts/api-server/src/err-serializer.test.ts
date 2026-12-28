import assert from "node:assert/strict";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import net, { type AddressInfo } from "node:net";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import pino from "pino";
import { LEAKY } from "./leak-shapes";
// A namespace import, so that a missing export is a failing test and not a failed link.
import * as serializer from "./lib/err-serializer";

const { errSerializer, safeLogMessage, createErrSerializer, prepareLogArgs } = serializer;

// Every value here is obviously fake. A secret in these tests always contains "fake", so a leak is
// "fake" (in any case) anywhere in the serialized line.
const WITHHELD = "[message withheld]";
const INVALID_JSON = "Invalid JSON (body or upstream response)";
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);
const FAKE = /fake/i;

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
// type: the prototype's constructor name, only for an Error and only from a fixed list
// ---------------------------------------------------------------------------------------------

function named(name: string): Error {
  class Named extends Error {}
  Object.defineProperty(Named, "name", { value: name });
  return new Named("read ECONNRESET");
}

test("type: an Error whose constructor name is on the list keeps it", () => {
  for (const name of [
    "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "URIError", "EvalError", "AggregateError",
    "DatabaseError", "DrizzleQueryError", "UnsupportedMediaTypeError", "PayloadTooLargeError", "BadRequestError",
    "AnthropicError", "APIError", "APIConnectionError", "APIConnectionTimeoutError", "APIUserAbortError", "AuthenticationError",
    "PermissionDeniedError", "NotFoundError", "ConflictError", "UnprocessableEntityError", "RateLimitError", "InternalServerError",
    "AbortError", "TimeoutError", "FightError", "JevRequestError",
  ]) assert.equal(out(named(name))["type"], name, name);
});

test("type: a name the bundler suffixed with a number is read as the listed name", () => {
  assert.equal(out(named("NotFoundError2"))["type"], "NotFoundError");
  assert.equal(out(named("Error3"))["type"], "Error");
  assert.equal(out(named("Foo2"))["type"], "Error");
});

test("type: any other name, however plain, is Error", () => {
  for (const name of ["UpstreamError", "ProviderError", "fakefakefakefakefakefake", "ghp_fakefakefakefake", "postgres://user:fakepw@host/db", "has space", "", "A".repeat(65)]) {
    assert.equal(out(named(name))["type"], "Error", name);
  }
  assert.equal(out(new UpstreamError("x"))["type"], "Error");
});

test("type: a plain object, a function or a Proxy cannot claim a name", () => {
  const spoofed = { message: "read ECONNRESET", constructor: { name: "DatabaseError" } };
  assert.equal(out(spoofed)["type"], "Error");
  assert.equal(out(Object.create({ constructor: { name: "DatabaseError" } }))["type"], "Error");
  assert.equal(out(Object.assign(function DatabaseError() {}, { message: "x" }))["type"], "Error");
  assert.equal(out(new Proxy({}, { get: (_t, key) => (key === "constructor" ? { name: "DatabaseError" } : undefined) }))["type"], "Error");
  // An own `constructor` on a real Error does not count either; the prototype does.
  const own = Object.assign(new Error("x"), { constructor: { name: "DatabaseError" } });
  assert.equal(out(own)["type"], "Error");
  assert.equal(out("a string")["type"], "Error");
});

// ---------------------------------------------------------------------------------------------
// The other fields
// ---------------------------------------------------------------------------------------------

test("fields: an allowlisted Error has exactly these keys, in this order, and nothing from the rest", () => {
  const error = Object.assign(named("DatabaseError"), {
    code: "ECONNREFUSED", status: 502, statusCode: 502, errno: -111, syscall: "connect", address: "127.0.0.1", port: 5432, requestID: "req_01AbCdEfGhIjKl",
    config: { url: "config-marker" }, headers: { a: "headers-marker" }, request: "request-marker", response: "response-marker",
    detail: "detail-marker", params: "params-marker", query: "query-marker", parameters: "parameters-marker", where: "where-marker",
  });
  const result = out(error);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "status", "statusCode", "errno", "syscall", "address", "port", "requestId", "stack"]);
  assert.doesNotMatch(JSON.stringify(result), /marker/);
});

test("code: only the E, ERR_ and UND_ERR_ families, a number, an SQLSTATE on a DatabaseError, or our own FightError codes", () => {
  const code = (value: unknown, name = "Error") => out(Object.assign(named(name), { code: value }))["code"];
  for (const kept of ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "EPIPE", "ERR_HTTP_HEADERS_SENT", "ERR_X", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET", 42, 0, -3]) assert.equal(code(kept), kept, String(kept));
  assert.equal(code("23505", "DatabaseError"), "23505");
  assert.equal(code("42P01", "DatabaseError"), "42P01");
  assert.equal(code("28P01", "DatabaseError"), "28P01");
  assert.equal(code("INVALID_NARRATION", "FightError"), "INVALID_NARRATION");
  for (const dropped of [NaN, Infinity, "econnrefused", "EX", "E" + "A".repeat(16), "ERR_", "ERR_" + "A".repeat(61), "UND_ERR_" + "A".repeat(41), "23505", "42P01", "FAKEPW", "FAKE1", "INVALID_NARRATION", "POSTGRES://U:FAKEPW@H", "ERR_FAKE=PW", { nested: "object" }, null, undefined, true]) {
    assert.ok(!("code" in out(Object.assign(named("Error"), { code: dropped }))), String(dropped));
  }
  assert.ok(!("code" in out(Object.assign(named("DatabaseError"), { code: "fakepw" }))));
  assert.ok(!("code" in out(Object.assign(named("DatabaseError"), { code: "FAKEPW" }))), "six characters is not an SQLSTATE");
  assert.ok(!("code" in out(Object.assign(named("FightError"), { code: "FAKEPW_CODE" }))), "only the codes our code throws");
});

test("status, statusCode, errno and port are kept only as finite integers", () => {
  const result = out(Object.assign(new Error("x"), { status: 502, statusCode: 503, errno: -111, port: 5432 }));
  assert.deepEqual([result["status"], result["statusCode"], result["errno"], result["port"]], [502, 503, -111, 5432]);
  for (const bad of [1.5, NaN, Infinity, "502", null, {}, true]) {
    const dropped = out(Object.assign(new Error("x"), { status: bad, statusCode: bad, errno: bad, port: bad }));
    for (const key of ["status", "statusCode", "errno", "port"]) assert.ok(!(key in dropped), `${key}: ${String(bad)}`);
  }
});

test("syscall: only a name from a fixed list", () => {
  const syscall = (value: unknown) => out(Object.assign(new Error("x"), { syscall: value }))["syscall"];
  for (const kept of ["connect", "getaddrinfo", "read", "write", "open", "close", "listen", "bind", "accept", "spawn", "stat", "lstat", "unlink", "mkdir", "rename", "access", "shutdown", "writev", "readv", "fsync"]) assert.equal(syscall(kept), kept);
  for (const dropped of ["Connect", "token", "fakepw", "connect\nfakepw", "unknown_call", "", 5, "postgres://user:fakepw@h", "pwd", "fake_call"]) {
    assert.ok(!("syscall" in out(Object.assign(new Error("x"), { syscall: dropped }))), String(dropped));
  }
});

test("address: a plain IP literal or localhost", () => {
  const address = (value: unknown) => out(Object.assign(new Error("x"), { address: value }))["address"];
  for (const kept of ["127.0.0.1", "10.0.0.255", "::1", "2001:db8::1", "localhost"]) assert.equal(address(kept), kept);
  for (const dropped of ["fe80::1%eth0", "host.example.test", "https://:fakepw@host", "127.0.0.1\nfakepw", "127.0.0.1 fakepw", "999.1.1.1", "[::1]", 7, "LOCALHOST"]) {
    assert.ok(!("address" in out(Object.assign(new Error("x"), { address: dropped }))), String(dropped));
  }
});

test("requestId: from requestID or request_id, only if it looks like a request id", () => {
  assert.equal(out(Object.assign(new Error("x"), { requestID: "req_01AbCdEfGhIjKl" }))["requestId"], "req_01AbCdEfGhIjKl");
  assert.equal(out(Object.assign(new Error("x"), { request_id: "req_01AbCdEfGhIjKl" }))["requestId"], "req_01AbCdEfGhIjKl");
  for (const dropped of ["req_short", "req_" + "a".repeat(65), "REQ_01AbCdEfGhIjKl", "req_01AbCd-fakepw", "fakepw", 5, null]) {
    assert.ok(!("requestId" in out(Object.assign(new Error("x"), { requestID: dropped }))), String(dropped));
  }
});

test("a getter that throws does not break logging", () => {
  const error = new Error("read ECONNRESET");
  for (const key of ["code", "status", "syscall", "address", "port", "cause", "stack", "requestID", "constructor"]) {
    Object.defineProperty(error, key, { get() { throw new Error("boom"); }, enumerable: true, configurable: true });
  }
  const result = out(error);
  assert.equal(result["message"], "read ECONNRESET");
  assert.ok(!("code" in result) && !("stack" in result));
});

// ---------------------------------------------------------------------------------------------
// message: only known templates
// ---------------------------------------------------------------------------------------------

const RAW_TEMPLATES = [
  // net
  "connect ECONNREFUSED 127.0.0.1:5432", "connect ECONNREFUSED ::1:5432", "connect ECONNREFUSED localhost", "connect ETIMEDOUT db.example.test",
  "getaddrinfo ENOTFOUND api.anthropic.com", "getaddrinfo EAI_AGAIN db.example.test", "read ECONNRESET", "write EPIPE", "bind EACCES 0.0.0.0:80",
  "listen EADDRINUSE: address already in use :::8080", "listen EADDRINUSE: address already in use 127.0.0.1:8080",
  "socket hang up", "fetch failed", "Connection error.", "Request timed out.", "Request was aborted.",
  "The operation was aborted.", "This operation was aborted", "The operation was aborted due to timeout",
  // pg
  'relation "narration_cache" does not exist', 'column "nope" does not exist', 'column "nope" of relation "narration_cache" does not exist',
  'duplicate key value violates unique constraint "narration_cache_pkey"', "canceling statement due to statement timeout",
  'password authentication failed for user "animosity_app"', "Connection terminated", "Connection terminated unexpectedly",
  "Connection terminated due to connection timeout", "Query read timeout", "timeout exceeded when trying to connect",
  "terminating connection due to administrator command", "sorry, too many clients already",
  // js
  "Cannot read properties of undefined (reading 'foo')", "Cannot read properties of null (reading '$x')", "foo is not a function",
  "a.b.c.d.e is not a function", "thing is not defined", "Unexpected end of JSON input",
  // body-parser
  "request entity too large",
  // anthropic
  "401 status code (no body)", "Narration provider returned HTTP 502.",
  // our own
  "Jev request unavailable.", "Narration provider request failed or timed out.", "TRUST_PROXY_HOPS must be an integer from 0 to 10.",
  "",
];

test("message: a known template is written as it is", () => {
  for (const text of RAW_TEMPLATES) assert.equal(message(text), text, text);
});

test("message: some templates write a fixed text, never the part that matched", () => {
  for (const text of [
    "Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON",
    'Unexpected token \'f\', "fakepw" is not valid JSON',
    "Expected property name or '}' in JSON at position 1 (line 1 column 2)",
    "Unexpected non-whitespace character after JSON at position 2",
    "Unexpected token } in JSON at position 4 fakepw",
  ]) assert.equal(message(text), INVALID_JSON, text);
  assert.equal(message('401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key fakepw"},"request_id":"req_01AbCdEfGhIjKl"}'), "401 authentication_error");
  assert.equal(message('429 {"type":"error","error":{"type":"rate_limit_error","message":"fakepw"}}'), "429 rate_limit_error");
  assert.equal(message('400 {"type":"error","error":{"type":"invalid_request_error","message":"' + "fakepw ".repeat(100) + '"}}'), "400 invalid_request_error", "a long body is not looked at past its type");
  assert.equal(message('unsupported content encoding "fakepw"'), "unsupported content encoding");
  assert.equal(message(`unsupported content encoding "${"fake".repeat(500)}"`), "unsupported content encoding");
});

test("message: text that is only close to a template is withheld", () => {
  for (const text of [
    "connect ECONNREFUSED 127.0.0.1:123456", "connect ECONNREFUSED 127.0.0.1:5432 fakepw", "connect ECONNREFUSED Host.Example.Test", "connect ECONNREFUSED ::1:fake",
    "connect ECONNREFUSED fake=pw", "connect ECONNREFUSED [::1]:5432", "connect econnrefused 127.0.0.1:5432", "connect ECONNREFUSED  127.0.0.1:5432",
    "connect ECONNREFUSED 127.0.0.1:5432\nfakepw", "read ECONNRESET\n", "reads ECONNRESET", "ping ECONNRESET",
    'relation "Narration_Cache" does not exist', 'relation "fake-pw" does not exist', 'relation "fakepw; drop" does not exist', 'relation "x" does not exist fakepw',
    'relation "' + "a".repeat(64) + '" does not exist', 'column "x" of relation "Y" does not exist',
    'password authentication failed for user "fake:pw"', 'password authentication failed for user "FakeUser"',
    "Cannot read properties of undefined (reading 'fake pw')", "Cannot read properties of undefined (reading 'a-b')", "Cannot read properties of object (reading 'x')",
    "a-b is not a function", "a.b.c.d.e.f is not a function", "fake pw is not defined", "x is not a function fakepw",
    "Unexpected end of JSON input fakepw", "request entity too large fakepw", "socket hang up\n",
    "fetch failed fakepw", "Connection terminated by fakepw", "Query read timeout fakepw", "401 status code (no body) fakepw", "Narration provider returned HTTP 5020.",
    'duplicate key value violates unique constraint "fake=pw"', "listen EADDRINUSE: address already in use fakepw:8080",
    "401 fakepw", '401 {"type":"error","error":{"type":"Authentication-Error"}', '4011 {"type":"error","error":{"type":"x"}}',
    "pwd: fakepw", "passphrase: fakepw", "auth: fakepw", "fakefakefake1234567", "just a plain sentence", "upstream failed", "boom", "404", "true",
  ]) assert.equal(message(text), WITHHELD, JSON.stringify(text));
  assert.equal(message(404), WITHHELD);
  assert.equal(message(true), WITHHELD);
});

test("message: a drizzle query failure writes the fact and never the query or its parameters", () => {
  assert.equal(message("Failed query: select * from narration_cache where key = $1\nparams: fakepw"), "Failed query");
  assert.equal(message("Failed query: select 1"), "Failed query");
});

test("message: any other character or shape is withheld, whatever it looks like", () => {
  const withheld = [
    `two${LINE_SEPARATOR}lines`, `two${PARAGRAPH_SEPARATOR}lines`, "two\r\nlines", "B\u0435arer x", "pass\u200Bword", "\uFF50assword", "caf\u00e9",
    "https://user:fakepw@host/db", '{"password":"fakepw"}', "Bearer fakekey123456", "sk-fakekey1234567",
  ];
  for (const text of withheld) assert.equal(message(text), WITHHELD, JSON.stringify(text));
});

test("message: more than 300 characters is withheld, except where a template writes fixed text", () => {
  assert.equal(message("read ECONNRESET".padEnd(300, " ")), WITHHELD);
  assert.equal(message("x".repeat(301)), WITHHELD);
  assert.equal(message("x ".repeat(5000) + "postgres://user:fakepw@host/db"), WITHHELD);
  assert.equal(message("x".repeat(25_000)), WITHHELD);
  // Fixed-text templates are tried on long text up to 20,000 characters, and not beyond.
  assert.equal(message(`unsupported content encoding "${"a".repeat(5000)}"`), "unsupported content encoding");
  assert.equal(message(`unsupported content encoding "${"a".repeat(30_000)}"`), WITHHELD);
});

test("message: it is coerced to a string once: a string stays, a number or boolean goes through String(), anything else is empty", () => {
  assert.equal(message("read ECONNRESET"), "read ECONNRESET");
  for (const other of [{ config: { headers: { authorization: "Bearer test-not-a-secret" } } }, ["a"], null, undefined, Symbol("s"), 10n, () => "fn"]) assert.equal(message(other), "");
  assert.doesNotMatch(JSON.stringify(out(Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } }))), /test-not-a-secret/);
});

test("message: the serializer reads the getter once for its own use, and an undefined-then-secret getter gives an empty message", () => {
  let reads = 0;
  const error = new Error("x");
  // V8 builds error.stack lazily and reads the getter again while it does; a plain stack keeps this
  // count to the serializer's own read. The getter is read once per consumer (the serializer, the
  // msg code, V8's stack), not once per log call.
  error.stack = "Error: read ECONNRESET\n    at f (file:///app.ts:1:1)";
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "read ECONNRESET" : "second read postgres://user:fakepw@host/db"; } });
  const result = out(error);
  assert.equal(reads, 1);
  assert.equal(result["message"], "read ECONNRESET");
  let later = 0;
  const shifting = new Error("x");
  shifting.stack = "Error\n    at f (file:///app.ts:1:1)";
  Object.defineProperty(shifting, "message", { get() { later++; return later === 1 ? undefined : "later postgres://user:fakepw@host/db"; } });
  const second = out(shifting);
  assert.equal(second["message"], "");
  assert.doesNotMatch(JSON.stringify(second), FAKE);
});

test("message: every message our own code throws with a constant text is a template", () => {
  // A guard against drift: it reads the server source, so a new constant message must be listed.
  const root = import.meta.dirname + "/..";
  const files = ["server", "src"].flatMap((dir) => readdirSync(`${root}/${dir}`).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "logging-probe.ts" && f !== "leak-shapes.ts").map((f) => `${root}/${dir}/${f}`));
  const found: string[] = [];
  const codes = new Set<string>();
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/new FightError\(\s*"([A-Z_]+)",\s*(?:status\s*\?\s*`[^`]*`\s*:\s*)?"([^"$`\\]+)"/g)) { codes.add(match[1]!); found.push(match[2]!); }
    for (const match of source.matchAll(/new FightError\(\s*"([A-Z_]+)"/g)) codes.add(match[1]!);
    for (const match of source.matchAll(/throw new Error\(\s*"([^"$`\\]+)"\s*,?\s*\)/g)) found.push(match[1]!);
  }
  assert.ok(found.length >= 20, `found ${found.length} constant messages`);
  for (const text of found) assert.equal(message(text), text, text);
  for (const code of codes) assert.equal(out(Object.assign(named("FightError"), { code }))["code"], code, code);
});

// ---------------------------------------------------------------------------------------------
// The messages of real errors
// ---------------------------------------------------------------------------------------------

test("real errors: pg's DatabaseError keeps its message template and its SQLSTATE", () => {
  const { DatabaseError } = createRequire(import.meta.dirname + "/../../../lib/db/package.json")("pg") as { DatabaseError: new (message: string, length: number, name: string) => Error & { code?: string } };
  for (const [text, code] of [
    ['relation "narration_cache" does not exist', "42P01"],
    ['password authentication failed for user "animosity_app"', "28P01"],
    ['duplicate key value violates unique constraint "narration_cache_pkey"', "23505"],
    ["canceling statement due to statement timeout", "57014"],
  ] as const) {
    const error = new DatabaseError(text, 100, "error");
    error.code = code;
    const result = out(error);
    assert.equal(result["type"], "DatabaseError");
    assert.equal(result["message"], text);
    assert.equal(result["code"], code);
    assert.match(result["stack"] as string, /^DatabaseError: /);
  }
});

// A port nothing listens on: one that was just free.
async function closedPort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

test("real errors: a refused socket and a failed fetch say what happened", async () => {
  const port = await closedPort();
  const refused = await new Promise<Error>((resolve) => net.connect(port, "127.0.0.1").once("error", resolve));
  const result = out(refused);
  assert.equal(result["message"], `connect ECONNREFUSED 127.0.0.1:${port}`);
  assert.equal(result["code"], "ECONNREFUSED");
  assert.equal(result["syscall"], "connect");
  assert.equal(result["address"], "127.0.0.1");
  assert.equal(result["port"], port);
  assert.equal(typeof result["errno"], "number");
  const failed = await fetch(`http://127.0.0.1:${port}/`).catch((error: unknown) => error);
  const fetchResult = out(failed);
  assert.equal(fetchResult["type"], "TypeError");
  assert.equal(fetchResult["message"], "fetch failed");
  const cause = fetchResult["cause"] as Record<string, unknown>;
  assert.equal(cause["message"], `connect ECONNREFUSED 127.0.0.1:${port}`);
  assert.equal(cause["code"], "ECONNREFUSED");
});

test("real errors: the Anthropic SDK against a local server gives the status, the error type and the request id", async () => {
  const bodies: Record<string, [number, string]> = {
    "/401": [401, '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key fakepw"}}'],
    "/429": [429, '{"type":"error","error":{"type":"rate_limit_error","message":"slow down fakepw"}}'],
    "/400": [400, '{"type":"error","error":{"type":"invalid_request_error","message":"messages.0.content: fakepw"}}'],
  };
  const server = createServer((request, response) => {
    const [status, body] = bodies[`/${request.url!.split("/")[1]}`] ?? [404, "{}"];
    response.writeHead(status, { "content-type": "application/json", "request-id": "req_01AbCdEfGhIjKl" });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    for (const [path, status, type, name] of [["/401", 401, "authentication_error", "AuthenticationError"], ["/429", 429, "rate_limit_error", "RateLimitError"], ["/400", 400, "invalid_request_error", "BadRequestError"]] as const) {
      const client = new Anthropic({ apiKey: "test-not-a-key", baseURL: `http://127.0.0.1:${port}${path}`, maxRetries: 0 });
      const error = await client.messages.create({ model: "test-model", max_tokens: 1, messages: [{ role: "user", content: "hi" }] }).catch((e: unknown) => e);
      const result = out(error);
      assert.equal(result["type"], name);
      assert.equal(result["message"], `${status} ${type}`);
      assert.equal(result["status"], status);
      assert.equal(result["requestId"], "req_01AbCdEfGhIjKl");
      assert.doesNotMatch(JSON.stringify(result), FAKE);
    }
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------------------------
// The stack: only frames under the app root, rebuilt from what matched
// ---------------------------------------------------------------------------------------------

const rooted = createErrSerializer("/app");
const stackOf = (error: Error) => (rooted(error) as Record<string, unknown>)["stack"] as string;

const KEPT_FRAMES = [
  ["    at refreshToken (file:///app/src/auth.ts:10:5)", "    at refreshToken (src/auth.ts:10:5)"],
  ["    at Anthropic.makeRequest (file:///app/node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js:1:1)", "    at Anthropic.makeRequest (node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js:1:1)"],
  ["    at file:///app/node_modules/.pnpm/pg@8.11.0/node_modules/pg/lib/client.js:20:9", "    at node_modules/.pnpm/pg@8.11.0/node_modules/pg/lib/client.js:20:9"],
  ["    at /app/dist/index.mjs:1203:44", "    at dist/index.mjs:1203:44"],
  ["    at new Foo (/app/src/foo.ts:3:4)", "    at new Foo (src/foo.ts:3:4)"],
  ["    at async Foo.bar (/app/src/x.ts:1:2)", "    at async Foo.bar (src/x.ts:1:2)"],
  ["    at Object.<anonymous> (/app/src/x.js:7:1)", "    at Object.<anonymous> (src/x.js:7:1)"],
  ["    at Foo.bar [as baz] (/app/src/x.js:7:1)", "    at Foo.bar [as baz] (src/x.js:7:1)"],
  ["    at processTicksAndRejections (node:internal/process/task_queues:95:5)", "    at processTicksAndRejections (node:internal/process/task_queues:95:5)"],
  ["    at EventEmitter.emit (node:events:519:28)", "    at EventEmitter.emit (node:events:519:28)"],
] as const;

const DROPPED_FRAMES = [
  "    at new Promise (<anonymous>)", "    at Array.map (native)", "    at async Promise.all (index 0)",
  // outside the app root, or not under it as a path
  "    at f (/etc/passwd:1:1)", "    at f (/other/src/x.ts:1:1)", "    at f (/app-evil/src/x.ts:1:1)", "    at f (/app:1:1)", "    at f (/application/src/x.ts:1:1)",
  "    at f (/app/../etc/x.js:1:1)", "    at f (/app/./src/x.js:1:1)", "    at f (file:///etc/x.js:1:1)", "    at f (file:///other/app/src/x.ts:1:1)",
  // path segments outside [\w.@+-]
  "    at f (/app/src/a b.ts:1:1)", "    at f (/app/src/a%20b.ts:1:1)", "    at f (/app/src/fake=pw.ts:1:1)", "    at f (/app/src/fake,pw.ts:1:1)", "    at f (/app/src/fake'pw.ts:1:1)",
  "    at f (/app/src/fake;x:1:1)", "    at f (/app/src//x.ts:1:1)", "    at f (/app/src/x.ts?token=fakepw:1:1)", "    at f (/app/src/x.ts#fakepw:1:1)",
  // other schemes and shapes
  "    at f (https://user:fakepw@host.example.test/app.js:1:1)", "    at f (https://user:fake)pw@host.example.test/app.js:1:1)", "    at f (postgres://host.example.test/db:2:2)",
  "    at f (C:\\fakepw\\x.js:1:1)", "    at f (node:fakepw:1:1)", "    at f (node:fakepw/x:1:1)", "    at f (node:internal/fake pw:1:1)", "    at f (node:internal/fake=pw:1:1)", "    at f (node:internal/x:1)",
  "    at f (/app/x.js:1)", "    at f (/app/x.js:1:1) extra fakepw", "    at f (/app/x.js:1:1)) fakepw", "    at password=fakepw", "not a frame at all fakepw", "",
  // function names outside [\w$.<>\[\]]{1,80}
  "    at Bearer fakekey123456 (/app/src/x.ts:1:1)", "    at has space (/app/src/x.ts:1:1)", "    at has-dash (/app/src/x.ts:1:1)", "    at fn=pw (/app/src/x.ts:1:1)",
  "    at fn (extra) (/app/src/x.ts:1:1)", `    at ${"f".repeat(81)} (/app/src/x.ts:1:1)`, "    at Foo.bar [as ba z] (/app/src/x.ts:1:1)", "    at Foo.bar [as ba-z] (/app/src/x.ts:1:1)",
  "    at async  f (/app/src/x.ts:1:1)", "    at new new f (/app/src/x.ts:1:1)", "    at \u0435 (/app/src/x.ts:1:1)",
];

test("stack: frames under the app root and node: frames are rebuilt, every other line is dropped", () => {
  const error = new Error("read ECONNRESET");
  error.stack = ["Error: read ECONNRESET", ...KEPT_FRAMES.map(([input]) => input), ...DROPPED_FRAMES].join("\n");
  assert.equal(stackOf(error), ["Error: read ECONNRESET", ...KEPT_FRAMES.map(([, output]) => output)].join("\n"));
});

test("stack: a real V8 stack keeps its frames, relative to the app root", () => {
  const error = new Error("read ECONNRESET");
  const stack = (out(error)["stack"] as string).split("\n");
  assert.equal(stack[0], "Error: read ECONNRESET");
  assert.ok(stack.some((line) => line.includes("(src/err-serializer.test.ts:")), `the test file's own frame is kept: ${stack.join(" | ")}`);
  assert.ok(stack.some((line) => /\(node:internal\//.test(line)), "a node: frame is kept");
  assert.ok(stack.length <= 21);
  assert.ok(!stack.join("\n").includes(realpathSync(process.cwd())), "the app root itself is never written");
});

test("stack: the app root is the real path of the working directory, not a prefix of a sibling", () => {
  const sibling = createErrSerializer(realpathSync(process.cwd()) + "-sibling");
  const stack = (sibling(new Error("read ECONNRESET")) as Record<string, unknown>)["stack"] as string;
  assert.ok(!stack.includes("err-serializer.test"), stack);
});

test("stack: the header is the type and the gated message, never V8's text", () => {
  const error = new UpstreamError("failed password=fakepw");
  const stack = out(error)["stack"] as string;
  assert.equal(stack.split("\n")[0], `Error: ${WITHHELD}`);
  assert.doesNotMatch(stack, FAKE);
  const empty = new Error("");
  empty.stack = "Error\n    at f (file:///app/a.ts:1:1)";
  assert.equal(stackOf(empty), "Error\n    at f (a.ts:1:1)");
});

test("stack: at most 20 frames, and a line longer than 600 characters is skipped", () => {
  const error = new Error("read ECONNRESET");
  error.stack = ["Error: read ECONNRESET", ...Array.from({ length: 50 }, (_, i) => `    at f${i} (file:///app/a.ts:${i + 1}:1)`)].join("\n");
  const frames = stackOf(error).split("\n").slice(1);
  assert.equal(frames.length, 20);
  assert.equal(frames[19], "    at f19 (a.ts:20:1)");
  const long = new Error("read ECONNRESET");
  long.stack = ["Error: read ECONNRESET", `    at f (/app/${"a".repeat(700)}:1:1)`, "    at g (file:///app/a.ts:2:2)"].join("\n");
  assert.equal(stackOf(long), "Error: read ECONNRESET\n    at g (a.ts:2:2)");
});

test("stack: the lines of a multi-line message are skipped as a whole, even when one looks like a frame", () => {
  const smuggled = "failed\n    at f (/app/src/fakepw.ts:1:1)";
  const results = [
    rooted(new Error(smuggled)),
    rooted(new Error("top", { cause: new Error(smuggled) })),
    rooted(new AggregateError([new Error(smuggled)], "all failed")),
  ];
  for (const result of results) assert.doesNotMatch(JSON.stringify(result), FAKE);
  const first = results[0] as Record<string, unknown>;
  assert.equal(first["message"], WITHHELD);
  // The frame-shaped line is part of the message, so it is skipped; the frames after it are the real ones.
  assert.match(first["stack"] as string, /^Error: \[message withheld\]\n {4}at /);
  assert.ok(!(first["stack"] as string).includes("/app/src"), "nothing from the message's own lines");
});

test("stack: a header that does not match the message gives no frames, also for a stale multi-line header", () => {
  const error = new Error("first\n    at f (/app/src/fakepw.ts:1:1)");
  error.stack = `Error: ${error.message}\n    at g (file:///app/a.ts:1:1)`;
  error.message = "read ECONNRESET";
  const result = rooted(error) as Record<string, unknown>;
  assert.equal(result["stack"], "Error: read ECONNRESET");
  assert.doesNotMatch(JSON.stringify(result), FAKE);
  const lazy = new Error("first\n    at f (/app/src/fakepw.ts:1:1)");
  void lazy.stack;
  lazy.message = "read ECONNRESET";
  assert.doesNotMatch(JSON.stringify(rooted(lazy)), FAKE);
  const object = Object.assign(new Error("x"), { message: { toString: () => "fake" } });
  assert.doesNotMatch(JSON.stringify(out(object)), FAKE);
});

test("stack: a stack built lazily from a shifting message getter has no frames and no leak", () => {
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "read ECONNRESET" : "later read\n    at fake (/app/src/a.ts:1:1)\npassword=fakepw"; } });
  const result = rooted(error) as Record<string, unknown>;
  assert.doesNotMatch(JSON.stringify(result), FAKE);
  assert.equal(result["message"], "read ECONNRESET");
});

test("stack: a stack that is not a string gives no stack key", () => {
  const result = out(Object.assign(new Error("x"), { stack: { toString: () => "fakepw" } }));
  assert.ok(!("stack" in result));
  assert.doesNotMatch(JSON.stringify(result), FAKE);
});

// ---------------------------------------------------------------------------------------------
// Every secret shape reported so far, in every place the serializer writes text
// ---------------------------------------------------------------------------------------------

const FN_SHAPED = /^[\w$.<>[\]]{1,80}$/;
const PATH_SHAPED = /^[\w.@+-]+$/;

test("leak table: no secret shape reaches the serialized line through any field the serializer writes", () => {
  for (const secret of LEAKY) {
    const inMessage = Object.assign(named(secret), { message: `message ${secret}`, cause: Object.assign(named(secret), { message: `cause ${secret}` }) });
    const inFields = Object.assign(new Error("read ECONNRESET"), { syscall: secret, address: secret, requestID: secret, status: secret, port: secret, errno: secret });
    Object.defineProperty(inFields, "code", { value: secret, enumerable: true });
    const asDatabaseError = Object.assign(named("DatabaseError"), { code: secret });
    const staleStack = new Error(secret);
    void staleStack.stack;
    staleStack.message = "read ECONNRESET";
    // The header matches the message, so the lines after it are parsed as frames: the secret is in the
    // place of a whole frame, a path and a function name, where the strict frame shape must refuse it.
    // A function name or a path segment made only of the characters those allow, inside the app root,
    // is code, not data (see the PR's Limits), so a secret of that shape is not put there.
    const stackText = new Error(secret);
    stackText.stack = [
      `Error: ${secret}`, `    at ${secret}`, `    at f (${secret}:1:1)`, `    at f (/${secret}:1:1)`, `    at f (file:///${secret}:1:1)`, `    at f (node:${secret}:1:1)`,
      ...(PATH_SHAPED.test(secret) ? [] : [`    at f (/app/${secret}:1:1)`, `    at f (node:internal/${secret}:1:1)`]),
      ...(FN_SHAPED.test(secret) ? [] : [`    at ${secret} (/app/src/a.ts:1:1)`, `    at async ${secret} (/app/src/a.ts:1:1)`]),
      "    at g (file:///app/a.ts:2:2)",
    ].join("\n");
    const aggregate = new AggregateError([new Error(secret), Object.assign(new Error("x"), { cause: new Error(secret) })], secret);
    const shifting = (() => {
      let reads = 0;
      const error = new Error("x");
      Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "read ECONNRESET" : secret; } });
      return error;
    })();
    const undefinedThenSecret = (() => {
      let reads = 0;
      const error = new Error("x");
      Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? undefined : secret; } });
      return error;
    })();
    const spoofed = { message: secret, stack: secret, type: secret, name: secret, constructor: { name: secret }, code: secret, cause: { message: secret } };
    for (const value of [named(secret), inMessage, inFields, asDatabaseError, staleStack, stackText, aggregate, shifting, undefinedThenSecret, secret, spoofed]) {
      assert.doesNotMatch(JSON.stringify(rooted(value)), FAKE, JSON.stringify(secret));
      assert.doesNotMatch(JSON.stringify(errSerializer(value)), FAKE, JSON.stringify(secret));
    }
    for (const value of [inMessage, staleStack, aggregate, shifting, undefinedThenSecret, Object.assign(function failing() {}, { message: secret })]) {
      assert.doesNotMatch(safeLogMessage(value), FAKE, JSON.stringify(secret));
    }
  }
});

// ---------------------------------------------------------------------------------------------
// cause, aggregates and the rest of the shape
// ---------------------------------------------------------------------------------------------

test("cause: three levels deep with the same allowlist, and it stops", () => {
  const level4 = new Error("level4-marker");
  const level3 = new UpstreamError("level3 failed postgres://u:p@host/db", { cause: level4 });
  const level2 = new UpstreamError("read ECONNRESET", { cause: level3 });
  const level1 = new UpstreamError("socket hang up", { cause: level2 });
  const top = new UpstreamError("fetch failed", { cause: level1 });
  const result = out(top);
  const c1 = result["cause"] as Record<string, unknown>;
  const c2 = c1["cause"] as Record<string, unknown>;
  const c3 = c2["cause"] as Record<string, unknown>;
  assert.deepEqual([c1["message"], c2["message"], c3["message"]], ["socket hang up", "read ECONNRESET", WITHHELD]);
  for (const level of [c1, c2, c3]) assert.deepEqual(Object.keys(level).filter((k) => k !== "cause"), ["type", "message", "code", "stack"]);
  assert.ok(!("cause" in c3), "the fourth cause is dropped");
  assert.doesNotMatch(JSON.stringify(result), /level4-marker|test-not-a-secret|u:p@host/);
});

test("cause: a cycle terminates", () => {
  const a = new Error("a");
  const b = new Error("b", { cause: a });
  a.cause = b;
  const first = out(a)["cause"] as Record<string, unknown>;
  assert.ok(!("cause" in first), "the cycle back to a is cut");
  const self = new Error("self");
  self.cause = self;
  assert.ok(!("cause" in out(self)));
});

test("AggregateError: its first three errors, allowlisted the same way, read only on a real AggregateError", () => {
  const inner = (n: number) => new UpstreamError(`inner ${n} postgres://u:p@host/db`);
  const result = out(new AggregateError([inner(1), inner(2), inner(3), inner(4)], "all failed"));
  const errors = result["errors"] as Array<Record<string, unknown>>;
  assert.equal(errors.length, 3);
  assert.deepEqual(errors.map((e) => e["message"]), [WITHHELD, WITHHELD, WITHHELD]);
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|u:p@host|inner 4/);
  assert.ok(!("errors" in out(Object.assign(new Error("ordinary"), { errors: [new Error("errors-marker")] }))));
  assert.ok(!("errors" in out({ message: "m", errors: [{ message: "errors-marker" }] })));
});

test("AggregateError: an entry that throws when read is skipped, the others are kept", () => {
  const entries: unknown[] = [new Error("socket hang up"), new Error("x"), new Error("fetch failed")];
  Object.defineProperty(entries, 1, { get() { throw new Error("index getter boom"); } });
  const aggregate = new AggregateError([], "all failed");
  Object.defineProperty(aggregate, "errors", { value: entries });
  assert.deepEqual((out(aggregate)["errors"] as Array<Record<string, unknown>>).map((e) => e["message"]), ["socket hang up", "fetch failed"]);
  const hostile = new AggregateError([], "hostile");
  Object.defineProperty(hostile, "errors", { get() { throw new Error("errors getter boom"); } });
  assert.ok(!("errors" in out(hostile)));
});

test("a wide, deep tree is bounded to ten errors", () => {
  const leaf = () => new AggregateError([new Error("l1"), new Error("l2"), new Error("l3")], "leaf");
  const mid = () => new AggregateError([leaf(), leaf(), leaf()], "mid", { cause: leaf() });
  const top = new AggregateError([mid(), mid(), mid()], "top", { cause: mid() });
  const count = (value: unknown): number => {
    const node = value as { cause?: unknown; errors?: unknown[] };
    return 1 + (node.cause ? count(node.cause) : 0) + (node.errors ?? []).reduce<number>((sum, e) => sum + count(e), 0);
  };
  assert.ok(count(out(top)) <= 10);
});

test("a cause that is not an object, a thrown primitive, and null or undefined", () => {
  assert.deepEqual(out(new Error("top", { cause: "stringy postgres://u:p@host/db cause" }))["cause"], { type: "Error", message: WITHHELD });
  assert.deepEqual(out("socket hang up"), { type: "Error", message: "socket hang up" });
  assert.deepEqual(out("failed postgres://u:p@host/db"), { type: "Error", message: WITHHELD });
  assert.ok(!("cause" in out(new Error("plain"))));
  assert.equal(errSerializer(undefined), undefined);
  assert.equal(errSerializer(null), null);
});

test("an error-shaped plain object and a function are allowlisted the same way", () => {
  const shaped = { type: "ProviderError", message: "fetch failed", code: 429, headers: { authorization: "Bearer test-not-a-secret" }, cause: { message: "inner", config: "config-marker" } };
  const result = out(shaped);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "cause"]);
  assert.equal(result["type"], "Error");
  assert.doesNotMatch(JSON.stringify(result), /test-not-a-secret|config-marker|ProviderError/);
  const fn = out(Object.assign(function failing() {}, { message: "failed password=fakepw", config: "config-marker" }));
  assert.equal(fn["message"], WITHHELD);
  assert.doesNotMatch(JSON.stringify(fn), /fake|config-marker/i);
});

// ---------------------------------------------------------------------------------------------
// The message read for the top-level msg
// ---------------------------------------------------------------------------------------------

test("safeLogMessage: the gated message, or an empty string when there is nothing to show", () => {
  assert.equal(safeLogMessage(new Error("read ECONNRESET")), "read ECONNRESET");
  assert.equal(safeLogMessage(new Error("connect failed postgres://u:p@host/db")), WITHHELD);
  assert.equal(safeLogMessage(new Error("")), "");
  for (const none of [{}, undefined, "a string", null, 42, Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } })]) assert.equal(safeLogMessage(none), "");
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "read ECONNRESET" : "second read password=fakepw"; } });
  assert.equal(safeLogMessage(error), "read ECONNRESET");
  assert.equal(reads, 1);
  const throwing = new Error("x");
  Object.defineProperty(throwing, "message", { get() { throw new Error("getter boom"); } });
  assert.equal(safeLogMessage(throwing), "");
  assert.equal(safeLogMessage(Object.assign(function failing() {}, { message: "failed password=fakepw" })), WITHHELD);
  const proxy = new Proxy({}, { has: () => false, get: (_target, key) => (key === "message" ? "failed password=fakepw" : undefined) });
  assert.equal("message" in proxy, false);
  assert.equal(safeLogMessage(proxy), WITHHELD);
});

// ---------------------------------------------------------------------------------------------
// prepareLogArgs: what the logger hands to pino, so that pino never reads err.message or msg itself
// ---------------------------------------------------------------------------------------------

test("prepareLogArgs: an Error, or an object with an err, gets the gated message as msg when there is no message string", () => {
  const error = new Error("connect ECONNREFUSED 127.0.0.1:5432");
  const [first, second, ...rest] = prepareLogArgs([error]);
  assert.equal(first, error);
  assert.equal(second, "connect ECONNREFUSED 127.0.0.1:5432");
  assert.equal(rest.length, 0);
  const [snapshot, msg] = prepareLogArgs([{ err: error, requestId: "r1" }]);
  assert.deepEqual(snapshot, { err: error, requestId: "r1" });
  assert.equal(msg, "connect ECONNREFUSED 127.0.0.1:5432");
  assert.equal(prepareLogArgs([new Error("failed postgres://user:fakepw@host/db")])[1], WITHHELD);
  assert.equal(prepareLogArgs([{ err: new Error("failed password=fakepw") }])[1], WITHHELD);
});

test("prepareLogArgs: an empty, unreadable or non-string message gives \"error\"", () => {
  const throwing = new Error("x");
  Object.defineProperty(throwing, "message", { get() { throw new Error("getter boom"); } });
  assert.equal(prepareLogArgs([new Error("")])[1], "error");
  assert.equal(prepareLogArgs([throwing])[1], "error");
  assert.equal(prepareLogArgs([{ err: throwing }])[1], "error");
  assert.equal(prepareLogArgs([Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } })])[1], "error");
});

test("prepareLogArgs: a function err, a Proxy err and a function first argument are covered, whatever `in` says", () => {
  assert.equal(prepareLogArgs([{ err: Object.assign(function failing() {}, { message: "failed password=fakepw" }) }])[1], WITHHELD);
  const proxy = new Proxy({}, { has: () => false, get: (_target, key) => (key === "message" ? "failed password=fakepw" : undefined) });
  assert.equal(prepareLogArgs([{ err: proxy }])[1], WITHHELD);
  assert.equal(prepareLogArgs([Object.assign(function logged() {}, { err: new Error("read ECONNRESET") })])[1], "read ECONNRESET");
});

test("prepareLogArgs: the object is read once, so a getter that shifts cannot give pino a second answer", () => {
  let errReads = 0;
  const shiftingErr = { get err() { errReads++; return errReads === 1 ? new Error("read ECONNRESET") : new Error("later postgres://user:fakepw@host/db"); } };
  const [snapshot, msg] = prepareLogArgs([shiftingErr]) as [{ err: Error }, string];
  assert.equal(errReads, 1);
  assert.equal(msg, "read ECONNRESET");
  assert.equal(snapshot.err.message, "read ECONNRESET", "the snapshot holds a value, not a getter");
  assert.equal(snapshot.err.message, "read ECONNRESET");
  assert.equal(errReads, 1);
  let msgReads = 0;
  const shiftingMsg = { err: new Error("read ECONNRESET"), get msg() { msgReads++; return msgReads === 1 ? undefined : "later fakepw"; } };
  const [second, supplied] = prepareLogArgs([shiftingMsg]) as [Record<string, unknown>, string];
  assert.equal(msgReads, 1);
  assert.equal(supplied, "read ECONNRESET");
  assert.equal(second["msg"], undefined);
  assert.doesNotMatch(JSON.stringify([second, supplied]), FAKE);
});

test("prepareLogArgs: every call that has its own message, or no error, is left alone", () => {
  const error = new Error("x");
  for (const args of [[error, "explicit"], [{ err: error }, "explicit"], ["just a string"], [undefined], [null], [], [{ err: "not an object", requestId: "r1" }], [{ err: undefined }]]) {
    assert.deepEqual(prepareLogArgs(args), args);
  }
  // An own msg is kept, and no second argument is added.
  const withMsg = prepareLogArgs([{ err: error, msg: "own" }]);
  assert.equal(withMsg.length, 1);
  assert.deepEqual(withMsg[0], { err: error, msg: "own" });
  // Objects that merely look like errors, or have no error at all, get no msg made up for them.
  for (const object of [{ name: "worker" }, { message: "plain failure" }, { stack: "x" }, { requestId: "r1", port: 8080 }]) {
    const prepared = prepareLogArgs([object]);
    assert.equal(prepared.length, 1);
    assert.deepEqual(prepared[0], object);
  }
});

test("prepareLogArgs: an object whose keys cannot be read does not break the call", () => {
  const hostile = new Proxy({}, { ownKeys() { throw new Error("ownKeys boom"); } });
  const prepared = prepareLogArgs([hostile]);
  assert.ok(prepared.length >= 1);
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

test("the template matcher and the frame parser scale linearly (16 KB takes about 8 times 2 KB, not 64 times)", () => {
  const fill = (unit: string, size: number) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
  const messageUnits: Record<string, string> = {
    words: "a ", dots: "a.", schemes: "http://", spaces: " ", quotes: '"', parens: "(((", lines: "a\n",
    encoding: 'unsupported content encoding "a" ', anthropic: '401 {"type":"error","error":{"type":"a_b"', json: "Unexpected token a is not valid JSON ",
    jsonPosition: "Expected a in JSON at position 1 ", hosts: "connect ECONNREFUSED a.b.c ", idents: 'relation "a_b" does not exist ', functions: "a.a.a.a.a is not a function ",
  };
  const stackUnits: Record<string, string> = {
    frames: "    at f (file:///app/a.js:1:1)\n", nearFrames: "    at f (file:///app/a.js:1)\n", longFns: `    at ${"a.".repeat(35)} (/app/a.js:1:1)\n`,
    longPaths: `    at f (/app/${"a/".repeat(140)}:1:1)\n`, nearPaths: `    at f (/app/${"a".repeat(250)}\n`, parens: "    at (((((((((((((((((((((\n",
    atSpaces: "    at     at     at     at \n", digits: "    at f (/app/a.js:1111111:11111111)\n", blank: "\n", crlf: "a\r\n",
    nodeFrames: "    at f (node:internal/a/b/c:1:1)\n", dotted: "    at f (/app/../../../a:1:1)\n", mixed: "    at f (https://u:p@[::1]/?password=x&token=y Bearer sk-aaaaaaaaaa\n",
  };
  const asMessage = (unit: string) => (size: number) => rooted(Object.assign(new Error(), { message: fill(unit, size) }));
  const asStack = (unit: string) => {
    const errors = new Map<number, Error>();
    return (size: number) => {
      let error = errors.get(size);
      if (!error) {
        error = new Error("read ECONNRESET");
        error.stack = `Error: read ECONNRESET\n${fill(unit, size)}`;
        errors.set(size, error);
      }
      return rooted(error);
    };
  };
  const runs: Array<[string, (size: number) => unknown]> = [
    ...Object.entries(messageUnits).map(([name, unit]) => [`message ${name}`, asMessage(unit)] as [string, (size: number) => unknown]),
    ...Object.entries(stackUnits).map(([name, unit]) => [`stack ${name}`, asStack(unit)] as [string, (size: number) => unknown]),
  ];
  for (const [, run] of runs) run(4096); // let the JIT settle first
  for (const [name, run] of runs) {
    const small = perRun(run, 2 * 1024, 100);
    const large = perRun(run, 16 * 1024, 100);
    // Linear is about 8, a quadratic rule about 64. 20 leaves room for timer noise on a busy machine.
    assert.ok(large / small < 20, `${name}: 2 KB ${small.toFixed(4)} ms, 16 KB ${large.toFixed(4)} ms, ratio ${(large / small).toFixed(1)}`);
    // And a loose ceiling, so a uniformly slow rule cannot pass on the ratio alone.
    assert.ok(large < 100, `${name}: 16 KB took ${large.toFixed(2)} ms`);
  }
});

test("a very large message is not read past a fixed length", () => {
  const started = performance.now();
  assert.equal(out(Object.assign(new Error(), { message: "a ".repeat(5_000_000) }))["message"], WITHHELD);
  assert.ok(performance.now() - started < 1000);
});

// ---------------------------------------------------------------------------------------------
// With pino
// ---------------------------------------------------------------------------------------------

test("pino: a logger with this serializer writes only the allowlist for err", () => {
  const lines: string[] = [];
  const log = pino({ serializers: { err: errSerializer } }, { write: (line: string) => { lines.push(line); } });
  log.error({ err: new UpstreamError("socket hang up") }, "failed");
  const line = JSON.parse(lines[0]!) as { err: Record<string, unknown> };
  assert.deepEqual(Object.keys(line.err), ["type", "message", "code", "stack"]);
  assert.doesNotMatch(lines[0]!, /test-not-a-secret|u:p@host/);
});
