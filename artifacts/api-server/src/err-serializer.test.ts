import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import net, { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import * as sdkExports from "@anthropic-ai/sdk";
import pino from "pino";
import { LEAKY } from "./leak-shapes";
// A namespace import, so that a missing export is a failing test and not a failed link.
import * as serializer from "./lib/err-serializer";

const { errSerializer, safeLogMessage, createErrSerializer, prepareLogArgs, findAppRoot } = serializer;

// The rule under test: a log line may contain only fixed strings from our code, integers, IPv4
// digits, and values from fixed sets. Nothing else is copied from an error.
//
// Every value here is obviously fake. A secret in these tests always contains "fake", so a leak is
// "fake" (in any case) anywhere in the serialized line.
const WITHHELD = "[message withheld]";
const INVALID_JSON = "Invalid JSON (body or upstream response)";
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);
const FAKE = /fake/i;

// Fixtures for the frame tests, inside the repo and removed at the end: a root with real files, a
// symlink in it that points at a file outside it, and a symlinked directory that does the same.
const HERE = join(import.meta.dirname, "..");
const ROOT = realpathSync(mkdtempSync(join(HERE, ".err-serializer-root-")));
const OUTSIDE = realpathSync(mkdtempSync(join(HERE, ".err-serializer-outside-")));
for (const file of [
  "src/auth.ts", "src/foo.ts", "src/x.ts", "src/x.js", "src/a.ts", "src/b.ts", "dist/index.mjs",
  "src/y.tsx", "src/z.mjs", "src/z.cjs", "src/m.mts", "src/c.cts", "src/package.json", "src/notes.txt", "src/local.env", "src/Makefile", "src/noext",
  "node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js",
  "node_modules/.pnpm/pg@8.11.0/node_modules/pg/lib/client.js",
]) {
  mkdirSync(dirname(join(ROOT, file)), { recursive: true });
  writeFileSync(join(ROOT, file), "");
}
writeFileSync(join(OUTSIDE, "outside.js"), "");
symlinkSync(join(OUTSIDE, "outside.js"), join(ROOT, "src/escape.js"));
symlinkSync(OUTSIDE, join(ROOT, "linkdir"));
after(() => {
  rmSync(ROOT, { recursive: true, force: true });
  rmSync(OUTSIDE, { recursive: true, force: true });
});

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
// The other fields: fixed sets only
// ---------------------------------------------------------------------------------------------

test("fields: an allowlisted Error has exactly these keys, in this order, and nothing from the rest", () => {
  const error = Object.assign(named("DatabaseError"), {
    code: "ECONNREFUSED", status: 502, statusCode: 502, errno: -111, syscall: "connect", address: "127.0.0.1", port: 5432,
    requestID: "req_01AbCdEfGhIjKl", request_id: "req_01AbCdEfGhIjKl",
    config: { url: "config-marker" }, headers: { a: "headers-marker" }, request: "request-marker", response: "response-marker",
    detail: "detail-marker", params: "params-marker", query: "query-marker", parameters: "parameters-marker", where: "where-marker",
  });
  const result = out(error);
  assert.deepEqual(Object.keys(result), ["type", "message", "code", "status", "statusCode", "errno", "syscall", "address", "port", "stack"]);
  assert.doesNotMatch(JSON.stringify(result), /marker|req_/, "the request id is not written");
});

test("code: only a fixed list, an integer, an SQLSTATE class on a DatabaseError, or our own FightError codes", () => {
  const code = (value: unknown, name = "Error") => out(Object.assign(named(name), { code: value }))["code"];
  for (const kept of [
    "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EADDRINUSE", "EPIPE", "EHOSTUNREACH", "ENETUNREACH", "ECONNABORTED", "EACCES", "ENOENT", "EMFILE",
    "ERR_HTTP_HEADERS_SENT", "ERR_STREAM_PREMATURE_CLOSE", "ERR_INVALID_ARG_TYPE", "ERR_SOCKET_CONNECTION_TIMEOUT",
    "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_ABORTED", "UND_ERR_CLOSED",
    42, 0, -3,
  ]) assert.equal(code(kept), kept, String(kept));
  for (const kept of [
    "08000", "08001", "08003", "08004", "08006", "08P01", "22001", "22003", "22007", "22012", "22P02", "23502", "23503", "23505", "23514", "25P02",
    "28000", "28P01", "3D000", "40001", "40P01", "42501", "42601", "42703", "42704", "42P01", "42P07", "53000", "53100", "53200", "53300", "54000",
    "55P03", "57014", "57P01", "57P02", "57P03", "58000", "XX000",
  ]) assert.equal(code(kept, "DatabaseError"), kept, kept);
  assert.equal(code("INVALID_NARRATION", "FightError"), "INVALID_NARRATION");
  for (const dropped of [
    NaN, Infinity, 1.5, "econnrefused", "EFAKE", "EFAKEPW", "ECONNREFUSEDX", "ERR_FAKE", "ERR_X", "ERR_HTTP_HEADERS_SENT2", "UND_ERR_FAKE", "UND_ERR", "FAKE",
    "23505", "42P01", "FAKEPW", "INVALID_NARRATION", "POSTGRES://U:FAKEPW@H", "ERR_FAKE=PW", { nested: "object" }, null, undefined, true,
  ]) {
    assert.ok(!("code" in out(Object.assign(named("Error"), { code: dropped }))), String(dropped));
  }
  // Another code of a known class: the class only, never the three characters after it.
  for (const [value, sqlstateClass] of [["42PWD", "42"], ["28OTP", "28"], ["23FAK", "23"], ["58030", "58"], ["P0001", "P0"], ["XXFAK", "XX"], ["08FAK", "08"], ["22FAK", "22"], ["25FAK", "25"], ["40FAK", "40"], ["53FAK", "53"], ["54FAK", "54"], ["55FAK", "55"], ["57FAK", "57"]] as const) {
    const result = out(Object.assign(named("DatabaseError"), { code: value }));
    assert.ok(!("code" in result), value);
    assert.equal(result["sqlstateClass"], sqlstateClass, value);
    assert.doesNotMatch(JSON.stringify(result), /PWD|OTP|FAK|030|0001/i, value);
  }
  for (const dropped of ["fakepw", "FAKEPW", "FAKEE", "7FAKE", "99999", "42P0", "42P011", "02000", "0A000", "23505x", "3d000", "42pwd"]) {
    const result = out(Object.assign(named("DatabaseError"), { code: dropped }));
    assert.ok(!("code" in result) && !("sqlstateClass" in result), String(dropped));
  }
  // Not a DatabaseError: no SQLSTATE and no class either.
  for (const value of ["42P01", "42PWD", "28OTP"]) {
    const result = out(Object.assign(named("Error"), { code: value }));
    assert.ok(!("code" in result) && !("sqlstateClass" in result), value);
  }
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

test("integer ranges: port 1-65535, status and statusCode 100-599, errno -4096 to 0, a code a safe integer", () => {
  const keep = out(Object.assign(new Error("x"), { port: 65535, status: 100, statusCode: 599, errno: -4096 }));
  assert.deepEqual([keep["port"], keep["status"], keep["statusCode"], keep["errno"]], [65535, 100, 599, -4096]);
  assert.equal(out(Object.assign(new Error("x"), { port: 1 }))["port"], 1);
  assert.equal(out(Object.assign(new Error("x"), { errno: 0 }))["errno"], 0);
  for (const [key, bad] of [["port", "00080"], ["port", "080"], ["port", "80"], ["port", 0], ["port", 65536], ["port", -1], ["port", 1e9], ["status", 99], ["status", 600], ["status", 0], ["statusCode", 99], ["statusCode", 1000], ["statusCode", -502],
    ["errno", 1], ["errno", -4097], ["errno", 1e9]] as const) {
    assert.ok(!(key in out(Object.assign(new Error("x"), { [key]: bad }))), `${key}: ${bad}`);
  }
  assert.equal(out(Object.assign(new Error("x"), { code: Number.MAX_SAFE_INTEGER }))["code"], Number.MAX_SAFE_INTEGER);
  assert.equal(out(Object.assign(new Error("x"), { code: -Number.MAX_SAFE_INTEGER }))["code"], -Number.MAX_SAFE_INTEGER);
  for (const bad of [2 ** 53, -(2 ** 53), 1e300]) assert.ok(!("code" in out(Object.assign(new Error("x"), { code: bad }))), String(bad));
});

test("syscall: only a name from a fixed list", () => {
  const syscall = (value: unknown) => out(Object.assign(new Error("x"), { syscall: value }))["syscall"];
  for (const kept of ["connect", "getaddrinfo", "read", "write", "open", "close", "listen", "bind", "accept", "spawn", "stat", "lstat", "unlink", "mkdir", "rename", "access", "shutdown", "writev", "readv", "fsync"]) assert.equal(syscall(kept), kept);
  for (const dropped of ["Connect", "token", "fakepw", "connect\nfakepw", "unknown_call", "", 5, "postgres://user:fakepw@h", "pwd", "fake_call"]) {
    assert.ok(!("syscall" in out(Object.assign(new Error("x"), { syscall: dropped }))), String(dropped));
  }
});

test("address: an IPv4 dotted quad or localhost; IPv6 is omitted", () => {
  const address = (value: unknown) => out(Object.assign(new Error("x"), { address: value }))["address"];
  for (const kept of ["127.0.0.1", "10.0.0.255", "0.0.0.0", "255.255.255.255", "localhost", "100.100.100.100", "1.0.10.200"]) assert.equal(address(kept), kept);
  for (const dropped of ["::1", "2001:db8::1", "fe80::1%fakepw", "fe80::1%eth0", "host.example.test", "https://:fakepw@host", "127.0.0.1\nfakepw", "127.0.0.1 fakepw", "999.1.1.1", "256.1.1.1", "1.2.3", "1.2.3.4.5", "[::1]", 7, "LOCALHOST", "127.0.0.1%fakepw", "010.0.0.1", "127.0.0.01", "00.1.1.1", "1.2.3.004", "192.168.001.1"]) {
    assert.ok(!("address" in out(Object.assign(new Error("x"), { address: dropped }))), String(dropped));
  }
});

test("a trap that throws never breaks the serializer: instanceof, an aggregate's errors and its length", () => {
  const protoThrows = new Proxy(new AggregateError([new Error("socket hang up")], "all failed"), { getPrototypeOf() { throw new Error("getPrototypeOf boom"); } });
  const result = out(protoThrows);
  assert.equal(result["type"], "Error");
  assert.equal(result["message"], WITHHELD);
  const aggregate = new AggregateError([], "x");
  const lengthThrows = new Proxy([new Error("socket hang up"), new Error("fetch failed")], { get(target, key) { if (key === "length") throw new Error("length boom"); return Reflect.get(target, key); } });
  Object.defineProperty(aggregate, "errors", { value: lengthThrows });
  assert.ok(!("errors" in out(aggregate)));
  const keysThrow = new Proxy(new Error("x"), { ownKeys() { throw new Error("ownKeys boom"); }, getOwnPropertyDescriptor() { throw new Error("descriptor boom"); } });
  assert.doesNotThrow(() => out(keysThrow));
  const proxyList = new AggregateError([], "x");
  Object.defineProperty(proxyList, "errors", { get() { throw new Error("errors getter boom"); } });
  assert.ok(!("errors" in out(proxyList)));
});

test("requestId is not written, from requestID, request_id or anywhere else", () => {
  for (const key of ["requestID", "request_id", "requestId"]) {
    const result = out(Object.assign(new Error("x"), { [key]: "req_01AbCdEfGhIjKl" }));
    assert.ok(!("requestId" in result));
    assert.doesNotMatch(JSON.stringify(result), /req_/);
  }
});

test("a getter that throws does not break logging", () => {
  const error = new Error("read ECONNRESET");
  for (const key of ["code", "status", "syscall", "address", "port", "cause", "stack", "constructor"]) {
    Object.defineProperty(error, key, { get() { throw new Error("boom"); }, enumerable: true, configurable: true });
  }
  const result = out(error);
  assert.equal(result["message"], "read ECONNRESET");
  assert.ok(!("code" in result) && !("stack" in result));
});

// ---------------------------------------------------------------------------------------------
// message: fixed strings, from known templates
// ---------------------------------------------------------------------------------------------

// [input, what is written]. A template writes the input only when the input is itself a fixed string
// (or an IPv4 address and a port); a captured name, host or identifier is never written.
const TEMPLATES: Array<[string, string]> = [
  // net
  ["connect ECONNREFUSED 127.0.0.1:5432", "connect ECONNREFUSED 127.0.0.1:5432"],
  ["connect ECONNREFUSED ::1:5432", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED localhost", "connect ECONNREFUSED"],
  ["connect ETIMEDOUT db.example.test", "connect ETIMEDOUT"],
  ["connect ECONNREFUSED fakepw.example.test", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED fe80::1%fakepw:5432", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED 999.1.1.1:5432", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED 127.0.0.1:123456", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED 127.0.0.1:0", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED 127.0.0.1:00080", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED 127.0.0.1:080", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED 127.0.0.1:00", "connect ECONNREFUSED"],
  ["listen EADDRINUSE: address already in use 127.0.0.1:00080", "listen EADDRINUSE: address already in use"],
  ["connect ECONNREFUSED 127.0.0.1:65536", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED 127.0.0.1:65535", "connect ECONNREFUSED 127.0.0.1:65535"],
  ["connect ECONNREFUSED 127.0.0.1:1", "connect ECONNREFUSED 127.0.0.1:1"],
  ["connect ECONNREFUSED 010.0.0.1:80", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED 127.0.0.01:80", "connect ECONNREFUSED"],
  ["listen EADDRINUSE: address already in use 127.0.0.1:0", "listen EADDRINUSE: address already in use"],
  ["listen EADDRINUSE: address already in use 127.0.0.1:70000", "listen EADDRINUSE: address already in use"],
  ["listen EADDRINUSE: address already in use 01.0.0.1:80", "listen EADDRINUSE: address already in use"],
  ['database "animosity" does not exist', "database does not exist"],
  ['database "fakepw" does not exist', "database does not exist"],
  ['role "fakeuser" does not exist', "role does not exist"],
  ['syntax error at or near "fakepw"', "syntax error"],
  ["syntax error at end of input", "syntax error"],
  ["connect ECONNREFUSED 127.0.0.1:5432 fakepw", "connect ECONNREFUSED"],
  ["connect ECONNREFUSED fake=pw", "connect ECONNREFUSED"],
  ["getaddrinfo ENOTFOUND api.anthropic.com", "getaddrinfo ENOTFOUND"],
  ["getaddrinfo EAI_AGAIN db.example.test", "getaddrinfo EAI_AGAIN"],
  ["read ECONNRESET", "read ECONNRESET"],
  ["write EPIPE", "write EPIPE"],
  ["bind EACCES 0.0.0.0:80", "bind EACCES 0.0.0.0:80"],
  ["listen EADDRINUSE: address already in use :::8080", "listen EADDRINUSE: address already in use"],
  ["listen EADDRINUSE: address already in use 127.0.0.1:8080", "listen EADDRINUSE: address already in use 127.0.0.1:8080"],
  ["listen EADDRINUSE: address already in use fakepw:8080", "listen EADDRINUSE: address already in use"],
  ["socket hang up", "socket hang up"], ["fetch failed", "fetch failed"], ["Connection error.", "Connection error."], ["Request timed out.", "Request timed out."],
  ["Request was aborted.", "Request was aborted."], ["The operation was aborted.", "The operation was aborted."], ["This operation was aborted", "This operation was aborted"],
  ["The operation was aborted due to timeout", "The operation was aborted due to timeout"],
  // pg: no identifier is written
  ['relation "narration_cache" does not exist', "relation does not exist"],
  ['relation "fakepw" does not exist', "relation does not exist"],
  ['column "nope" does not exist', "column does not exist"],
  ['column "nope" of relation "narration_cache" does not exist', "column does not exist"],
  ['duplicate key value violates unique constraint "narration_cache_pkey"', "duplicate key violates unique constraint"],
  ['password authentication failed for user "animosity_app"', "password authentication failed"],
  ['password authentication failed for user "fakeuser"', "password authentication failed"],
  ["canceling statement due to statement timeout", "canceling statement due to statement timeout"],
  ["Connection terminated", "Connection terminated"], ["Connection terminated unexpectedly", "Connection terminated unexpectedly"],
  ["Connection terminated due to connection timeout", "Connection terminated due to connection timeout"],
  ["Query read timeout", "Query read timeout"], ["timeout exceeded when trying to connect", "timeout exceeded when trying to connect"],
  ["terminating connection due to administrator command", "terminating connection due to administrator command"],
  ["sorry, too many clients already", "sorry, too many clients already"],
  // js: no name is written
  ["Cannot read properties of undefined (reading 'foo')", "Cannot read properties of undefined"],
  ["Cannot read properties of null (reading 'fakepw')", "Cannot read properties of null"],
  ["Cannot read properties of undefined (reading 'fake pw=1')", "Cannot read properties of undefined"],
  ["foo is not a function", "value is not a function"], ["a.b.c.d.e is not a function", "value is not a function"], ["fakepw.run is not a function", "value is not a function"],
  ["thing is not defined", "reference is not defined"], ["fakepw is not defined", "reference is not defined"],
  ["Unexpected end of JSON input", "Unexpected end of JSON input"],
  // body-parser, and what our own code throws
  ["request entity too large", "request entity too large"],
  ["401 status code (no body)", "401 status code (no body)"], ["Narration provider returned HTTP 502.", "Narration provider returned HTTP 502."],
  ["Jev request unavailable.", "Jev request unavailable."], ["Narration provider request failed or timed out.", "Narration provider request failed or timed out."],
  ["TRUST_PROXY_HOPS must be an integer from 0 to 10.", "TRUST_PROXY_HOPS must be an integer from 0 to 10."],
  ["", ""],
];

test("message: a known template writes a fixed string, never what it captured", () => {
  for (const [input, expected] of TEMPLATES) assert.equal(message(input), expected, input);
});

test("message: some templates write a fixed text, never the part that matched", () => {
  for (const text of [
    "Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON",
    'Unexpected token \'f\', "fakepw" is not valid JSON',
    "Expected property name or '}' in JSON at position 1 (line 1 column 2)",
    "Unexpected non-whitespace character after JSON at position 2",
    "Unexpected token } in JSON at position 4 fakepw",
  ]) assert.equal(message(text), INVALID_JSON, text);
  assert.equal(message("Failed query: select * from narration_cache where key = $1\nparams: fakepw"), "Failed query");
  assert.equal(message('unsupported content encoding "fakepw"'), "unsupported content encoding");
  assert.equal(message(`unsupported content encoding "${"fake".repeat(500)}"`), "unsupported content encoding");
});

test("message: an Anthropic error body writes the status and the error type, from a fixed set of types", () => {
  const body = (type: string, rest = '"message":"fakepw"}}') => `401 {"type":"error","error":{"type":"${type}",${rest}`;
  for (const type of ["authentication_error", "permission_error", "not_found_error", "request_too_large", "rate_limit_error", "api_error", "overloaded_error", "invalid_request_error", "billing_error", "timeout_error"]) {
    assert.equal(message(body(type)), `401 ${type}`, type);
  }
  assert.equal(message(`429 ${body("rate_limit_error").slice(4)}`), "429 rate_limit_error");
  assert.equal(message('400 {"type":"error","error":{"type":"invalid_request_error","message":"' + "fakepw ".repeat(100) + '"}}'), "400 invalid_request_error", "a long body is not looked at past its type");
  for (const type of ["fake_error", "fakepw", "authentication_error_fake", "Authentication-Error", "", "a".repeat(41)]) assert.equal(message(body(type)), WITHHELD, type);
  assert.equal(message(`401 {"type":"error","error":{"type":"authentication_error","message":"${"a".repeat(25_000)}"}}`), WITHHELD, "above 20,000 characters");
  assert.equal(message('401 {"type":"error","error":{"type":"authentication_error'), WITHHELD, "malformed");
  assert.equal(message('4011 {"type":"error","error":{"type":"api_error"}}'), WITHHELD);
});

test("message: an SDK 1.x error message (`<status> <text> (request_id, path, type)`) writes the status and the error type only", () => {
  const brackets = (type: string, id = "req_01AbCdEf") => ` (request_id: ${id}, path: /v1/messages, type: ${type})`;
  for (const type of ["authentication_error", "permission_error", "not_found_error", "request_too_large", "rate_limit_error", "api_error", "overloaded_error", "invalid_request_error", "billing_error", "timeout_error"]) {
    assert.equal(message(`401 invalid x-api-key fakepw${brackets(type)}`), `401 ${type}`, type);
  }
  assert.equal(message(`429 slow down fakepw${brackets("rate_limit_error", "req_01-x_Y")}`), "429 rate_limit_error");
  assert.equal(message("400 fakepw (path: /v1/messages, type: invalid_request_error)"), "400 invalid_request_error", "no request id");
  assert.equal(message("400 fakepw (error_code: fakepw_code, request_id: req_1, path: /v1/messages, type: invalid_request_error)"), "400 invalid_request_error", "an error code is not written");
  assert.equal(message(`400 fakepw${brackets("invalid_request_error")}\n\n{\n  "error_code": "fakepw",\n  "field": "fakepw"\n}`), "400 invalid_request_error", "the details after the brackets are not written");
  assert.equal(message(`400 line one fakepw\nline two fakepw${brackets("invalid_request_error")}`), "400 invalid_request_error", "a text of several lines");
  assert.equal(message(`400 ${"fakepw ".repeat(500)}${brackets("invalid_request_error")}`), "400 invalid_request_error", "a long text is not looked at");
  assert.equal(message(`400 {"type":"error","error":{"type":"invalid_request_error","message":"fakepw"}}${brackets("invalid_request_error")}`), "400 invalid_request_error", "a body that stands in for the text");
  assert.equal(message(`401 status code (no body) (request_id: req_1, path: /v1/messages)`), "401 status code (no body)");
  assert.equal(message(`401 status code (no body) (path: /v1/messages)`), "401 status code (no body)");
  for (const type of ["fake_error", "fakepw", "authentication_error_fake", "Authentication-Error", "", "a".repeat(41)]) assert.equal(message(`400 fakepw${brackets(type)}`), WITHHELD, type);
  for (const text of [
    "401 fakepw", "401 fakepw (type: authentication_error)x", "401 fakepw (request_id: req 1, path: /v1/messages, type: api_error)",
    "401 fakepw (request_id: req_1, path: /v1/messages, type: api_error) fakepw", "4011 fakepw (path: /v1/messages, type: api_error)",
    "401 status code (no body) fakepw (path: /v1/messages)", "401 status code (no body) (request_id: req 1, path: /v1/messages)",
    "(no status code or body) (path: /v1/messages, type: api_error)", "fakepw (path: /v1/messages, type: api_error)",
    `401 ${"a".repeat(25_000)}${brackets("api_error")}`,
  ]) assert.equal(message(text), WITHHELD, text.slice(0, 80));
});

// A genuine SDK error is read from its structured fields (`status`, `type`), never parsed out of its
// message, which holds the provider's own text: that text can be shaped like any template.
const sdkError = (status: number, type: string | null, text: string) =>
  Anthropic.APIError.generate(status, { type: "error", error: { ...(type === null ? {} : { type }), message: text }, request_id: "req_fakepw" }, undefined,
    new Headers({ "request-id": "req_fakepw" }), { request: { method: "post", url: "http://127.0.0.1:1/v1/messages" } });
const causeMessage = (error: unknown) => (out(new Error("outer", { cause: error }))["cause"] as Record<string, unknown>)["message"];

test("an SDK error: the status and the type come from its fields, and a type that is not in the fixed set is withheld", () => {
  for (const [status, type, expected] of [[401, "authentication_error", "401 authentication_error"], [429, "rate_limit_error", "429 rate_limit_error"],
    [529, "overloaded_error", "529 overloaded_error"], [402, "billing_error", "402 billing_error"], [400, "fake_error", WITHHELD], [400, "Api_Error", WITHHELD], [500, "a".repeat(41), WITHHELD]] as const) {
    const error = sdkError(status, type, "provider text fakepw");
    assert.equal(out(error)["message"], expected, type);
    assert.equal(safeLogMessage(error), expected, type);
    assert.equal(causeMessage(error), expected, type);
    assert.equal(out(error)["status"], status);
    assert.doesNotMatch(JSON.stringify(out(error)), /fake|req_/i);
  }
  assert.equal(out(sdkError(400, null, "provider text fakepw"))["message"], WITHHELD, "no type in the body");
});

test("an SDK error: provider text shaped like a template cannot choose the type that is written", () => {
  // Text that ends like the SDK's brackets, followed by more text, ahead of the real brackets.
  const forgedBrackets = "x (request_id: req_1, path: /v1/messages, type: api_error)\n\nextra";
  for (const error of [sdkError(400, "fake_error", forgedBrackets), sdkError(400, "fake_error", "x (type: api_error)\n\nextra"), sdkError(400, null, forgedBrackets)]) {
    assert.equal(out(error)["message"], WITHHELD);
    assert.equal(safeLogMessage(error), WITHHELD);
    assert.equal(causeMessage(error), WITHHELD, "as a cause");
    assert.doesNotMatch(JSON.stringify(out(error)), /api_error|fake/);
  }
  // Text that is the legacy JSON body of another type.
  const forgedJson = '{"type":"error","error":{"type":"authentication_error","message":"fakepw"}}';
  for (const error of [sdkError(400, "fake_error", forgedJson), sdkError(400, null, forgedJson)]) {
    assert.equal(out(error)["message"], WITHHELD);
    assert.equal(safeLogMessage(error), WITHHELD);
    assert.equal(causeMessage(error), WITHHELD, "as a cause");
    assert.doesNotMatch(JSON.stringify(out(error)), /authentication_error/);
  }
  // A real type wins over the text: the type written is the error's own.
  assert.equal(out(sdkError(400, "invalid_request_error", forgedJson))["message"], "400 invalid_request_error");
  assert.equal(out(sdkError(429, "rate_limit_error", forgedBrackets))["message"], "429 rate_limit_error");
  assert.equal(safeLogMessage(sdkError(429, "rate_limit_error", forgedBrackets)), "429 rate_limit_error");
});

test("an SDK error: a plain object or error with the same fields is not read by its fields, and a hostile prototype does not break the serializer", () => {
  const lookalike = Object.assign(new Error("400 fakepw"), { status: 400, type: "api_error" });
  assert.equal(out(lookalike)["message"], WITHHELD);
  assert.equal(out({ message: "400 fakepw", status: 400, type: "api_error" })["message"], WITHHELD);
  const proxied = new Proxy(sdkError(400, "api_error", "x"), { getPrototypeOf() { throw new Error("trap"); } });
  assert.doesNotThrow(() => out(proxied));
  assert.doesNotMatch(JSON.stringify(out(proxied)), FAKE);
});

test("an SDK error: `status code (no body)` is written only for a response with no body, decided from the error's fields and not from its text", () => {
  const request = { request: { method: "post", url: "http://127.0.0.1:1/v1/messages" } };
  const headers = () => new Headers({ "request-id": "req_fakepw" });
  // The provider's own text says so, in a JSON body with no type, a non-string type, or a type that is not listed.
  for (const type of [undefined, 5, {}, ["api_error"], null, "fake_error"]) {
    const error = Anthropic.APIError.generate(400, { type: "error", error: { type, message: "status code (no body)" } }, undefined, headers(), request);
    assert.equal(out(error)["message"], WITHHELD, JSON.stringify(type));
    assert.equal(safeLogMessage(error), WITHHELD, JSON.stringify(type));
    assert.equal(causeMessage(error), WITHHELD, JSON.stringify(type));
  }
  assert.equal(out(Anthropic.APIError.generate(400, { message: "status code (no body)" }, undefined, headers(), request))["message"], WITHHELD, "a body with a top-level message");
  assert.equal(out(Anthropic.APIError.generate(400, {}, undefined, headers(), request))["message"], WITHHELD, "an empty JSON object");
  assert.equal(out(Anthropic.APIError.generate(400, undefined, "a text body fakepw", headers(), request))["message"], WITHHELD, "a text body");
  // A response with no body at all.
  for (const status of [400, 401, 502]) {
    const error = Anthropic.APIError.generate(status, undefined, "", headers(), request);
    assert.equal(out(error)["message"], `${status} status code (no body)`, String(status));
    assert.equal(safeLogMessage(error), `${status} status code (no body)`, String(status));
    assert.equal(causeMessage(error), `${status} status code (no body)`, String(status));
    assert.doesNotMatch(JSON.stringify(out(error)), /fake|req_/i);
  }
  assert.equal(out(Anthropic.APIError.generate(401, undefined, undefined, headers()))["message"], "401 status code (no body)", "no request");
});

test("the listed types include every error class the SDK exports", () => {
  const classes = Object.entries({ ...sdkExports, ...Anthropic }).filter(([name, value]) => /Error$/.test(name) && typeof value === "function" && value.prototype instanceof Error);
  assert.ok(classes.length >= 25, `the SDK exports ${classes.length} error classes`);
  const core = ["AnthropicError", "CredentialsError", "APIError", "APIConnectionError", "APIConnectionTimeoutError", "APIUserAbortError", "NotFoundError", "ConflictError",
    "RateLimitError", "BadRequestError", "OverloadedError", "AuthenticationError", "RequestTimeoutError", "InternalServerError", "NotImplementedError", "GatewayTimeoutError",
    "PaymentRequiredError", "ContentTooLargeError", "PermissionDeniedError", "PreconditionFailedError", "ServiceUnavailableError", "UnprocessableEntityError",
    "ClientClosedRequestError", "RequestHeaderFieldsTooLargeError"];
  for (const [name, value] of classes) {
    const instance = Object.create((value as { prototype: object }).prototype) as Error;
    const type = out(instance)["type"] as string;
    if (core.includes(name)) assert.equal(type, name, name);
    else {
      // One of the SDK's many classes for a single error code (`BetaRegionNotSupportedError`...): the class it extends that is listed.
      assert.notEqual(type, "Error", name);
      assert.ok(core.includes(type), `${name} is written as ${type}`);
      assert.ok(instance instanceof (sdkExports as unknown as Record<string, new () => Error>)[type]!, `${name} is a ${type}`);
    }
  }
  for (const name of ["PaymentRequiredError", "ContentTooLargeError", "RequestTimeoutError", "ServiceUnavailableError", "OverloadedError", "CredentialsError"]) {
    assert.ok(classes.some(([exported]) => exported === name), `${name} is exported by the SDK`);
  }
});

test("message: text that is only close to a template is withheld", () => {
  for (const text of [
    "connect EFAKE 127.0.0.1:5432", "connect ECONNREFUSEDX 127.0.0.1", "connect econnrefused 127.0.0.1:5432", "connect ECONNREFUSED  127.0.0.1:5432x\nfakepw",
    "connect ECONNREFUSED 127.0.0.1:5432\nfakepw", "read ECONNRESET\n", "reads ECONNRESET", "ping ECONNRESET", "read EFAKE",
    'relation "x" does not exist fakepw', 'relation x does not exist', 'database x does not exist', 'database "x" does not exist fakepw', 'role "x" does not exist fakepw', "syntax error", "syntax error fakepw", "syntax error at or near", 'column "x" of relation does not exist',
    "Cannot read properties of object (reading 'x')", "x is not a function fakepw", "fake pw is not defined",
    "Unexpected end of JSON input fakepw", "request entity too large fakepw", "socket hang up\n",
    "fetch failed fakepw", "Connection terminated by fakepw", "Query read timeout fakepw", "401 status code (no body) fakepw", "Narration provider returned HTTP 5020.",
    "401 fakepw", "pwd: fakepw", "passphrase: fakepw", "auth: fakepw", "fakefakefake1234567", "just a plain sentence", "upstream failed", "boom", "404", "true",
  ]) assert.equal(message(text), WITHHELD, JSON.stringify(text));
  assert.equal(message(404), WITHHELD);
  assert.equal(message(true), WITHHELD);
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

// ---------------------------------------------------------------------------------------------
// A guard: every constant message our own code throws is a template
// ---------------------------------------------------------------------------------------------

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".") ? [] : sourceFiles(path);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") && entry.name !== "logging-probe.ts" && entry.name !== "leak-shapes.ts" ? [path] : [];
  });
}

// TypeScript 7 (the native port) exports no compiler API from "typescript" (there is no
// createSourceFile), so this reads the source with a small tokenizer: comments are skipped, and string,
// template and punctuation tokens are kept, which is all the call shapes below need.
type Token = { kind: "word" | "string" | "template" | "regex" | "punct"; text: string; value?: string };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const unescape = (body: string) => body.replace(/\\(.)/gs, "$1");
  const parseDouble = (body: string): string => {
    try {
      return JSON.parse(`"${body}"`) as string;
    } catch {
      return unescape(body); // a raw control character the lexer swallowed: still a string for our purposes
    }
  };
  // The index after the string that starts at `start` (the quote).
  const skipString = (start: number): number => {
    const quote = source[start];
    let j = start + 1;
    while (j < source.length && source[j] !== quote) j += source[j] === "\\" ? 2 : 1;
    return j + 1;
  };
  // The index after the template literal whose body starts at `start`, and whether it has no `${`.
  const skipTemplate = (start: number): { end: number; constant: boolean } => {
    let j = start;
    let constant = true;
    while (j < source.length && source[j] !== "`") {
      if (source[j] === "\\") {
        j += 2;
      } else if (source[j] === "$" && source[j + 1] === "{") {
        constant = false;
        j += 2;
        for (let depth = 1; j < source.length && depth > 0; j++) {
          const c = source[j]!;
          if (c === "{") depth++;
          else if (c === "}") depth--;
          else if (c === '"' || c === "'") j = skipString(j) - 1;
          else if (c === "`") j = skipTemplate(j + 1).end - 1;
        }
      } else {
        j++;
      }
    }
    return { end: j + 1, constant };
  };
  // The index after the regex literal that starts at `start`, or -1 if the line ends first (then it was a division).
  const skipRegex = (start: number): number => {
    let j = start + 1;
    let inClass = false;
    while (j < source.length && source[j] !== "\n") {
      const ch = source[j]!;
      if (ch === "\\") {
        j += 2;
      } else if (inClass) {
        if (ch === "]") inClass = false;
        j++;
      } else if (ch === "[") {
        inClass = true;
        j++;
      } else if (ch === "/") {
        j++;
        while (j < source.length && /[a-z]/.test(source[j]!)) j++;
        return j;
      } else {
        j++;
      }
    }
    return -1;
  };
  // A "/" starts a regex after an operator or an opening token, a keyword like return, or nothing; after a
  // word, a number, ")" or "]" it is a division.
  const startsRegex = (previous: Token | undefined): boolean =>
    previous === undefined ||
    (previous.kind === "punct" && "(,=:[!&|?{};+-*%<>~^".includes(previous.text)) ||
    (previous.kind === "word" && ["return", "throw", "typeof", "case", "else", "void", "delete"].includes(previous.text));
  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (c === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
    } else if (c === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      i = close === -1 ? source.length : close + 2;
    } else if (c === "/" && startsRegex(tokens.at(-1)) && skipRegex(i) !== -1) {
      const end = skipRegex(i);
      tokens.push({ kind: "regex", text: source.slice(i, end) });
      i = end;
    } else if (c === '"' || c === "'") {
      const end = skipString(i);
      const body = source.slice(i + 1, end - 1);
      tokens.push({ kind: "string", text: source.slice(i, end), value: c === '"' ? parseDouble(body) : unescape(body) });
      i = end;
    } else if (c === "`") {
      const { end, constant } = skipTemplate(i + 1);
      tokens.push(constant ? { kind: "string", text: source.slice(i, end), value: unescape(source.slice(i + 1, end - 1)) } : { kind: "template", text: source.slice(i, end) });
      i = end;
    } else if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < source.length && /[\w$]/.test(source[j]!)) j++;
      tokens.push({ kind: "word", text: source.slice(i, j) });
      i = j;
    } else {
      tokens.push({ kind: "punct", text: c });
      i++;
    }
  }
  return tokens;
}

type Found = { callee: string; kind: "message" | "code"; text: string };

// The index of the first token of argument `n` (from 0) of the call whose "(" is at `open`, skipping
// brackets, or undefined if the call has fewer arguments.
function argumentIndex(tokens: Token[], open: number, n: number): number | undefined {
  let depth = 0;
  let argument = 0;
  for (let j = open + 1; j < tokens.length; j++) {
    const token = tokens[j]!;
    if (argument === n && depth === 0) return token.kind === "punct" && token.text === ")" ? undefined : j;
    if (token.kind !== "punct") continue;
    if ("([{".includes(token.text)) depth++;
    else if (")]}".includes(token.text)) {
      if (depth === 0) return undefined;
      depth--;
    } else if (token.text === "," && depth === 0) argument++;
  }
  return undefined;
}

// A string literal (or a template with no substitution) that is the whole argument at `index`.
function wholeLiteral(tokens: Token[], index: number): string | undefined {
  const token = tokens[index];
  const next = tokens[index + 1];
  return token?.kind === "string" && next?.kind === "punct" && (next.text === "," || next.text === ")") ? token.value : undefined;
}

// The literal messages (and FightError codes) our code gives errors: the first argument of every
// `new X(...)`, `X(...)` or `throw X(...)` whose callee name ends in Error, and of `super(...)` inside a
// class that extends one. FightError(code, message, status) is the one constructor whose message is the second argument.
function scanErrors(source: string): Found[] {
  const tokens = tokenize(source);
  const found: Found[] = [];
  const classes: Array<{ name: string; depth: number }> = [];
  let depth = 0;
  let pending: string | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const next = tokens[i + 1];
    if (token.kind === "punct" && token.text === "{") {
      depth++;
      if (pending !== undefined) classes.push({ name: pending, depth });
      pending = undefined;
    } else if (token.kind === "punct" && token.text === "}") {
      if (classes.at(-1)?.depth === depth) classes.pop();
      depth--;
    } else if (token.kind === "word" && token.text === "class") {
      for (let j = i + 1; j < Math.min(tokens.length, i + 12) && tokens[j]!.text !== "{"; j++) {
        if (tokens[j]!.text === "extends" && /Error$/.test(tokens[j + 1]?.text ?? "")) pending = tokens[i + 1]!.text;
      }
    } else if (token.kind === "word" && token.text === "super" && next?.text === "(" && classes.length > 0) {
      const text = wholeLiteral(tokens, i + 2);
      if (text !== undefined) found.push({ callee: `super in ${classes.at(-1)!.name}`, kind: "message", text });
    } else if (token.kind === "word" && /Error$/.test(token.text) && next?.text === "(" && tokens[i - 1]?.text !== "function" && tokens[i - 1]?.text !== "class") {
      if (token.text === "FightError") {
        // constructor(code, message, status): the first two arguments, whatever they look like
        const codeAt = argumentIndex(tokens, i + 1, 0);
        const code = codeAt === undefined ? undefined : wholeLiteral(tokens, codeAt);
        if (code !== undefined) found.push({ callee: token.text, kind: "code", text: code });
        const messageAt = argumentIndex(tokens, i + 1, 1);
        const after = messageAt === undefined ? undefined : wholeLiteral(tokens, messageAt);
        if (after !== undefined) found.push({ callee: token.text, kind: "message", text: after });
      } else {
        const text = wholeLiteral(tokens, i + 2);
        if (text !== undefined) found.push({ callee: token.text, kind: "message", text });
      }
    }
  }
  return found;
}

test("guard: the scanner finds every call shape (a self-test, so the guard cannot go blind)", () => {
  const found = scanErrors([
    'throw Error("bare");',
    'throw new TypeError(\'single\');',
    "throw new RangeError(`backtick`);",
    'new Error(`with ${substitution}`); new Error("a" + b); new Error(variable); new Error();',
    '// new Error("in a comment")',
    '/* throw Error("in a block comment") */',
    'const text = "new Error(\\"in a string\\")";',
    "class Mine extends Error { constructor() { super(\"from super\"); } other() { return foo(\"not an error\"); } }",
    'class Plain { constructor() { super("not an error class"); } }',
    'class After extends Error { constructor(m: string) { super(m); } }',
    'new FightError("CODE_A", "fight message", 400); new FightError("CODE_B", `second ${x}`, 500);',
    'function failError("not a call") {} wrapError("by function");',
    "const nested = { a: `x ${ `y ${z}` } w`, b: new Error(\"after a nested template\") };",
    // a regex literal holding a quote must not open a string
    'const rx = /"/; throw Error("after a regex");',
    "const classy = /[/']/g; throw Error('after a class');",
    'if (/\'/.test(s)) throw Error("after a regex in a call");',
    'return /"/.test(s) || new Error("after return regex");',
    // a division is not a regex
    'const ratio = a / 2 / 3; throw Error("after a division");',
    'const ratio2 = (a) / 2; const t = items[0] / 4; throw Error("after a division of ) and ]");',
    // FightError's message is its second argument, whatever the first looks like
    'new FightError(Codes.BAD, "plain", 400); new FightError(pick(1, [2, 3]), "after a call", 500); new FightError(`T_${x}`, "after a template", 400);',
    'new FightError(Codes.BAD, `with ${x}`, 400); new FightError(Codes.ONLY);',
  ].join("\n"));
  assert.deepEqual(found.map((f) => `${f.kind} ${f.callee}: ${f.text}`), [
    "message Error: bare",
    "message TypeError: single",
    "message RangeError: backtick",
    "message super in Mine: from super",
    "code FightError: CODE_A",
    "message FightError: fight message",
    "code FightError: CODE_B",
    "message wrapError: by function",
    "message Error: after a nested template",
    "message Error: after a regex",
    "message Error: after a class",
    "message Error: after a regex in a call",
    "message Error: after return regex",
    "message Error: after a division",
    "message Error: after a division of ) and ]",
    "message FightError: plain",
    "message FightError: after a call",
    "message FightError: after a template",
  ]);
});

test("guard: every constant message our own code throws, and every FightError code, is known", () => {
  const files = [join(HERE, "server"), join(HERE, "src")].flatMap(sourceFiles);
  const found = files.flatMap((file) => scanErrors(readFileSync(file, "utf8")).map((item) => ({ ...item, file: file.replace(HERE, "artifacts/api-server") })));
  // A class whose constructor passes its own constant to super() (JevRequestError) is checked there, not at `new`.
  const ownMessage = new Set(found.filter((item) => item.callee.startsWith("super in ")).map((item) => item.callee.slice("super in ".length)));
  const messages = found.filter((item) => item.kind === "message" && !ownMessage.has(item.callee));
  const missing = messages.filter((item) => message(item.text) !== item.text).map((item) => `add ${JSON.stringify(item.text)} to APP_MESSAGES in src/lib/err-serializer.ts (${item.callee} in ${item.file})`);
  assert.deepEqual(missing, []);
  assert.ok(messages.length >= 25, `checked ${messages.length} constant messages`);
  assert.ok(ownMessage.has("JevRequestError"), "the super() in JevRequestError (server/jev-provider.ts) is found");
  for (const file of ["server/narration-diagnostic-store.ts", "server/eval-base-url.ts", "server/jev-provider.ts", "server/routes.ts"]) {
    assert.ok(messages.some((item) => item.file.endsWith(file)) || found.some((item) => item.file.endsWith(file)), `${file} contributes a literal`);
  }
  assert.ok(messages.some((item) => item.callee === "Error" && item.file.endsWith("server/narration-diagnostic-store.ts")), "throw Error(...) without new is found");
  const codes = new Set(found.filter((item) => item.kind === "code").map((item) => item.text));
  for (const code of codes) {
    assert.equal(out(Object.assign(named("FightError"), { code }))["code"], code, `add ${JSON.stringify(code)} to FIGHT_CODES in src/lib/err-serializer.ts`);
  }
  assert.ok(codes.size >= 8);
});

// ---------------------------------------------------------------------------------------------
// The messages of real errors
// ---------------------------------------------------------------------------------------------

test("real errors: pg's DatabaseError keeps a fixed message and its SQLSTATE", () => {
  const { DatabaseError } = createRequire(import.meta.dirname + "/../../../lib/db/package.json")("pg") as { DatabaseError: new (message: string, length: number, name: string) => Error & { code?: string } };
  for (const [text, code, written] of [
    ['relation "narration_cache" does not exist', "42P01", "relation does not exist"],
    ['password authentication failed for user "animosity_app"', "28P01", "password authentication failed"],
    ['duplicate key value violates unique constraint "narration_cache_pkey"', "23505", "duplicate key violates unique constraint"],
    ["canceling statement due to statement timeout", "57014", "canceling statement due to statement timeout"],
  ] as const) {
    const error = new DatabaseError(text, 100, "error");
    error.code = code;
    const result = out(error);
    assert.equal(result["type"], "DatabaseError");
    assert.equal(result["message"], written);
    assert.equal(result["code"], code);
    assert.match(result["stack"] as string, /^DatabaseError: /);
    assert.doesNotMatch(JSON.stringify(result), /narration_cache|animosity_app/, "no identifier");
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

test("real errors: a real DNS failure writes no host", async () => {
  const failed = await fetch("http://fakepw-host.invalid./").catch((error: unknown) => error);
  const result = out(failed);
  assert.equal(result["message"], "fetch failed");
  assert.doesNotMatch(JSON.stringify(result), FAKE);
});

test("real errors: a real V8 TypeError for a dynamic property name writes no name", () => {
  const key = "fakepw_property";
  const holder = undefined as unknown as Record<string, Record<string, number>>;
  const error = (() => { try { return holder[key]!["x"]; } catch (e) { return e; } })();
  assert.match((error as Error).message, /fakepw_property/, "V8 does put the name in the message");
  const result = out(error);
  assert.equal(result["type"], "TypeError");
  assert.equal(result["message"], "Cannot read properties of undefined");
  assert.doesNotMatch(JSON.stringify(result), FAKE);
});

test("real errors: the Anthropic SDK against a local server gives the status and the error type, and no request id", async () => {
  const bodies: Record<string, [number, string]> = {
    "/401": [401, '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key fakepw"}}'],
    "/429": [429, '{"type":"error","error":{"type":"rate_limit_error","message":"slow down fakepw"}}'],
    "/400": [400, '{"type":"error","error":{"type":"invalid_request_error","message":"messages.0.content: fakepw"}}'],
    "/fake": [400, '{"type":"error","error":{"type":"fake_error","message":"fakepw"}}'],
  };
  const server = createServer((request, response) => {
    const [status, body] = bodies[`/${request.url!.split("/")[1]}`] ?? [404, "{}"];
    response.writeHead(status, { "content-type": "application/json", "request-id": "req_01AbCdEfGhIjKl" });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    for (const [path, status, written, name] of [["/401", 401, "401 authentication_error", "AuthenticationError"], ["/429", 429, "429 rate_limit_error", "RateLimitError"], ["/400", 400, "400 invalid_request_error", "BadRequestError"], ["/fake", 400, WITHHELD, "BadRequestError"]] as const) {
      const client = new Anthropic({ apiKey: "test-not-a-key", baseURL: `http://127.0.0.1:${port}${path}`, maxRetries: 0 });
      const error = await client.messages.create({ model: "test-model", max_tokens: 1, messages: [{ role: "user", content: "hi" }] }).catch((e: unknown) => e);
      const result = out(error);
      assert.equal(result["type"], name);
      assert.equal(result["message"], written);
      assert.equal(result["status"], status);
      assert.ok(!("requestId" in result));
      assert.doesNotMatch(JSON.stringify(result), /fake|req_/i);
    }
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------------------------
// The stack: `path:line:column` of files that exist under the app root, and node: builtins
// ---------------------------------------------------------------------------------------------

const rooted = createErrSerializer(ROOT);
const stackOf = (error: Error) => (rooted(error) as Record<string, unknown>)["stack"] as string;
const at = (rel: string, place = "1:1") => `${ROOT}/${rel}:${place}`;

const KEPT_FRAMES = [
  [`    at refreshToken (file://${at("src/auth.ts", "10:5")})`, "    at src/auth.ts:10:5"],
  [`    at Anthropic.makeRequest (file://${at("node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js")})`, "    at node_modules/.pnpm/@anthropic-ai+sdk@0.1.0/node_modules/@anthropic-ai/sdk/index.js:1:1"],
  [`    at file://${at("node_modules/.pnpm/pg@8.11.0/node_modules/pg/lib/client.js", "20:9")}`, "    at node_modules/.pnpm/pg@8.11.0/node_modules/pg/lib/client.js:20:9"],
  [`    at ${at("dist/index.mjs", "1203:44")}`, "    at dist/index.mjs:1203:44"],
  [`    at new Foo (${at("src/foo.ts", "3:4")})`, "    at src/foo.ts:3:4"],
  [`    at async Foo.bar (${at("src/x.ts", "1:2")})`, "    at src/x.ts:1:2"],
  [`    at Object.<anonymous> (${at("src/x.js", "7:1")})`, "    at src/x.js:7:1"],
  [`    at Foo.bar [as baz] (${at("src/x.js", "7:1")})`, "    at src/x.js:7:1"],
  [`    at f (${at("src/y.tsx", "2:3")})`, "    at src/y.tsx:2:3"],
  [`    at f (${at("src/z.mjs", "2:3")})`, "    at src/z.mjs:2:3"],
  [`    at f (${at("src/z.cjs", "2:3")})`, "    at src/z.cjs:2:3"],
  [`    at f (${at("src/m.mts", "2:3")})`, "    at src/m.mts:2:3"],
  [`    at f (${at("src/c.cts", "2:3")})`, "    at src/c.cts:2:3"],
  ["    at EventEmitter.emit (node:events:519:28)", "    at node:events:519:28"],
  ["    at Test.runInAsyncScope (node:async_hooks:227:14)", "    at node:async_hooks:227:14"],
  ["    at fs.readFileSync (node:fs:1:2)", "    at node:fs:1:2"],
  ["    at node:fs/promises:1:2", "    at node:fs/promises:1:2"],
] as const;

const DROPPED_FRAMES = [
  "    at new Promise (<anonymous>)", "    at Array.map (native)", "    at async Promise.all (index 0)",
  // not under the root, or not a file that exists
  `    at f (${at("src/nope.ts")})`, `    at f (${at("src/fakepw.ts")})`, `    at f (${at("src")}:1)`, `    at f (${ROOT}:1:1)`, `    at f (${ROOT}/:1:1)`,
  `    at f (${ROOT}-sibling/src/auth.ts:1:1)`, `    at f (${ROOT}/src/../src/auth.ts:1:1)`, `    at f (${ROOT}/src/./auth.ts:1:1)`, `    at f (${ROOT}/src//auth.ts:1:1)`,
  `    at f (${ROOT}/src/auth.ts/:1:1)`, "    at f (/etc/hosts:1:1)", "    at f (/etc/passwd:1:1)", "    at f (file:///etc/hosts:1:1)", `    at f (file://${OUTSIDE}/outside.js:1:1)`, `    at f (${OUTSIDE}/outside.js:1:1)`,
  // files that exist under the root but are not code
  `    at f (${at("src/package.json")})`, `    at f (${at("src/notes.txt")})`, `    at f (${at("src/local.env")})`, `    at f (${at("src/Makefile")})`, `    at f (${at("src/noext")})`,
  `    at ${at("src/package.json")}`, `    at f (file://${at("src/local.env")})`,
  // symlinks that point outside the root
  `    at f (${at("src/escape.js")})`, `    at f (${at("linkdir/outside.js")})`, `    at f (file://${at("src/escape.js")})`,
  // node: internals and names that are not builtins
  "    at f (node:internal/process/task_queues:95:5)", "    at f (node:internal/fakepw:1:1)", "    at f (node:fakepw:1:1)", "    at f (node:fakepw/x:1:1)",
  "    at f (node:fs/fakepw:1:1)", "    at f (node:internal/x:1)", "    at f (node:events)", "    at f (node:events:1)",
  // other schemes and shapes
  "    at f (https://user:fakepw@host.example.test/app.js:1:1)", "    at f (https://user:fake)pw@host.example.test/app.js:1:1)", "    at f (postgres://host.example.test/db:2:2)",
  "    at f (C:\\fakepw\\x.js:1:1)", `    at f (${at("src/auth.ts")}?token=fakepw:1:1)`, `    at f (${at("src/auth.ts")}#fakepw:1:1)`,
  `    at f (${ROOT}/src/auth.ts:1)`, `    at f (${at("src/auth.ts")}) extra fakepw`, `    at f (${at("src/auth.ts")})) fakepw`, "    at password=fakepw", "not a frame at all fakepw", "",
  // function names outside [\w$.<>\[\]]{1,80}
  `    at Bearer fakekey123456 (${at("src/auth.ts")})`, `    at has space (${at("src/auth.ts")})`, `    at has-dash (${at("src/auth.ts")})`, `    at fn=pw (${at("src/auth.ts")})`,
  `    at fn (extra) (${at("src/auth.ts")})`, `    at ${"f".repeat(81)} (${at("src/auth.ts")})`, `    at Foo.bar [as ba z] (${at("src/auth.ts")})`, `    at Foo.bar [as ba-z] (${at("src/auth.ts")})`,
  `    at async  f (${at("src/auth.ts")})`, `    at new new f (${at("src/auth.ts")})`, `    at \u0435 (${at("src/auth.ts")})`,
];

test("stack: only path:line:column of an existing file under the root, or a node: builtin, is written; function names never are", () => {
  const error = new Error("read ECONNRESET");
  error.stack = ["Error: read ECONNRESET", ...KEPT_FRAMES.map(([input]) => input), ...DROPPED_FRAMES].join("\n");
  assert.equal(stackOf(error), ["Error: read ECONNRESET", ...KEPT_FRAMES.map(([, output]) => output)].join("\n"));
  assert.doesNotMatch(stackOf(error), /refreshToken|makeRequest|Foo|Object|EventEmitter|readFileSync/);
});

test("stack: a symlink that points outside the root is dropped, however the frame names it", () => {
  const error = new Error("read ECONNRESET");
  error.stack = ["Error: read ECONNRESET", `    at f (${at("src/escape.js")})`, `    at ${at("linkdir/outside.js")}`, `    at g (${at("src/auth.ts", "2:2")})`].join("\n");
  assert.equal(stackOf(error), "Error: read ECONNRESET\n    at src/auth.ts:2:2");
});

test("stack: a real V8 stack keeps its frames, relative to the workspace root, and node: builtins by name only", () => {
  const error = new Error("read ECONNRESET");
  const stack = (out(error)["stack"] as string).split("\n");
  assert.equal(stack[0], "Error: read ECONNRESET");
  assert.ok(stack.some((line) => line.startsWith("    at artifacts/api-server/src/err-serializer.test.ts:")), `the test file's own frame is kept: ${stack.join(" | ")}`);
  assert.ok(stack.some((line) => /^ {4}at node:[a-z_/]+:\d+:\d+$/.test(line)), "a node: builtin frame is kept");
  assert.ok(!stack.some((line) => line.includes("internal/")), "node:internal frames are dropped");
  assert.ok(!stack.some((line) => /\(/.test(line)), "no function name or parenthesis");
  assert.ok(stack.length <= 21);
  assert.ok(!stack.join("\n").includes(realpathSync(HERE)), "the app root itself is never written");
});

test("stack: the app root is the directory with pnpm-workspace.yaml above the working directory, or the working directory", () => {
  const workspace = realpathSync(join(HERE, "../.."));
  assert.equal(findAppRoot(process.cwd()), workspace);
  assert.equal(findAppRoot(join(HERE, "src")), workspace);
  assert.equal(findAppRoot(workspace), workspace);
  const elsewhere = realpathSync(tmpdir());
  assert.equal(findAppRoot(elsewhere), elsewhere, "no workspace file above it: the starting directory");
});

test("stack: a filesystem root is never the app root: no path frames are kept, node: builtins still are", () => {
  const stack = `Error: read ECONNRESET\n    at f (${import.meta.filename}:1:1)\n    at g (/etc/hosts:1:1)\n    at h (node:events:1:1)`;
  for (const root of ["/", "", "//"]) {
    const result = createErrSerializer(root)(Object.assign(new Error("read ECONNRESET"), { stack })) as Record<string, unknown>;
    assert.equal(result["stack"], "Error: read ECONNRESET\n    at node:events:1:1", JSON.stringify(root));
  }
  assert.equal(findAppRoot("/"), "/", "and walking up from the filesystem root ends there");
});

test("stack: the root is the real path, and a sibling that shares its prefix is not under it", () => {
  const sibling = createErrSerializer(ROOT + "-sibling");
  const stack = (sibling(Object.assign(new Error("read ECONNRESET"), { stack: `Error: read ECONNRESET\n    at ${at("src/auth.ts")}` })) as Record<string, unknown>)["stack"];
  assert.equal(stack, "Error: read ECONNRESET");
});

test("stack: the header is the type and the fixed message, never V8's text", () => {
  const error = new UpstreamError("failed password=fakepw");
  const stack = out(error)["stack"] as string;
  assert.equal(stack.split("\n")[0], `Error: ${WITHHELD}`);
  assert.doesNotMatch(stack, FAKE);
  const empty = new Error("");
  empty.stack = `Error\n    at f (file://${at("src/a.ts")})`;
  assert.equal(stackOf(empty), "Error\n    at src/a.ts:1:1");
});

test("stack: at most 20 frames, and a line longer than 600 characters is skipped", () => {
  const error = new Error("read ECONNRESET");
  error.stack = ["Error: read ECONNRESET", ...Array.from({ length: 50 }, (_, i) => `    at f${i} (file://${at("src/a.ts", `${i + 1}:1`)})`)].join("\n");
  const frames = stackOf(error).split("\n").slice(1);
  assert.equal(frames.length, 20);
  assert.equal(frames[19], "    at src/a.ts:20:1");
  const long = new Error("read ECONNRESET");
  long.stack = ["Error: read ECONNRESET", `    at f (${ROOT}/${"a".repeat(700)}:1:1)`, `    at g (file://${at("src/a.ts", "2:2")})`].join("\n");
  assert.equal(stackOf(long), "Error: read ECONNRESET\n    at src/a.ts:2:2");
});

test("stack: the lines of a multi-line message are skipped as a whole, even when one looks like a frame", () => {
  const smuggled = `failed\n    at f (${at("src/a.ts")})`;
  const results = [
    rooted(new Error(smuggled)),
    rooted(new Error("top", { cause: new Error(smuggled) })),
    rooted(new AggregateError([new Error(smuggled)], "all failed")),
  ];
  for (const result of results) assert.doesNotMatch(JSON.stringify(result), FAKE);
  const first = results[0] as Record<string, unknown>;
  assert.equal(first["message"], WITHHELD);
  assert.ok(!(first["stack"] as string).includes("src/a.ts"), "the line that is part of the message is not a frame");
});

test("stack: a stale multi-line header gives nothing but fixed frames, never the leftover message lines", () => {
  // The message was cut back after the stack was built, so the old message's extra lines are left in
  // the header. They look like frames; as frames they can only be an existing file or a builtin.
  const stale = new Error(`read ECONNRESET\n    at f (node:internal/fakepw:1:1)\n    at f (${at("src/fakepw.ts")})\n    at f (${at("src/escape.js")})\n    at f (node:fakepw:1:1)`);
  void stale.stack;
  stale.message = "read ECONNRESET";
  const result = rooted(stale) as Record<string, unknown>;
  assert.doesNotMatch(JSON.stringify(result), FAKE);
  assert.doesNotMatch(JSON.stringify(result), /internal|escape/);
  const error = new Error("first\n    at f (/app/src/fakepw.ts:1:1)");
  error.stack = `Error: ${error.message}\n    at g (file://${at("src/a.ts")})`;
  error.message = "read ECONNRESET";
  assert.equal((rooted(error) as Record<string, unknown>)["stack"], "Error: read ECONNRESET");
  const object = Object.assign(new Error("x"), { message: { toString: () => "fake" } });
  assert.doesNotMatch(JSON.stringify(out(object)), FAKE);
});

test("stack: a stack built lazily from a shifting message getter has no leak", () => {
  let reads = 0;
  const error = new Error("x");
  Object.defineProperty(error, "message", { get() { reads++; return reads === 1 ? "read ECONNRESET" : `later read\n    at fake (${at("src/a.ts")})\npassword=fakepw`; } });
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
// Every secret shape reported so far, in every place the serializer writes text. No exceptions.
// ---------------------------------------------------------------------------------------------

test("leak table: no secret shape reaches the serialized line through any field the serializer writes", () => {
  for (const secret of LEAKY) {
    const inMessage = Object.assign(named(secret), { message: `message ${secret}`, cause: Object.assign(named(secret), { message: `cause ${secret}` }) });
    const inFields = Object.assign(new Error("read ECONNRESET"), { syscall: secret, address: secret, requestID: secret, request_id: secret, status: secret, port: secret, errno: secret });
    Object.defineProperty(inFields, "code", { value: secret, enumerable: true });
    const asDatabaseError = Object.assign(named("DatabaseError"), { code: secret });
    const staleStack = new Error(secret);
    void staleStack.stack;
    staleStack.message = "read ECONNRESET";
    // The header matches the message, so the lines after it are parsed as frames: the secret is in the
    // place of a whole frame, a function name, a path and a node: name, next to a real file.
    const stackText = new Error(secret);
    stackText.stack = [
      `Error: ${secret}`, `    at ${secret}`, `    at f (${secret}:1:1)`, `    at f (/${secret}:1:1)`, `    at f (file:///${secret}:1:1)`, `    at f (node:${secret}:1:1)`,
      `    at f (node:internal/${secret}:1:1)`, `    at f (${ROOT}/${secret}:1:1)`, `    at f (${ROOT}/src/${secret}:1:1)`,
      `    at ${secret} (${at("src/a.ts")})`, `    at async ${secret} (${at("src/a.ts")})`, `    at Foo.bar [as ${secret}] (${at("src/a.ts")})`,
      `    at g (${at("src/b.ts", "2:2")})`,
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
    // A Proxy that is an Error the first time it is asked, and an Object the next.
    const shiftingPrototype = (() => {
      let asked = 0;
      return new Proxy(new Error(secret), { getPrototypeOf: () => (++asked === 1 ? Error.prototype : Object.prototype) });
    })();
    const spoofed = { message: secret, stack: secret, type: secret, name: secret, constructor: { name: secret }, code: secret, cause: { message: secret } };
    for (const value of [named(secret), inMessage, inFields, asDatabaseError, staleStack, stackText, aggregate, shifting, undefinedThenSecret, shiftingPrototype, secret, spoofed]) {
      assert.doesNotMatch(JSON.stringify(rooted(value)), FAKE, JSON.stringify(secret));
      assert.doesNotMatch(JSON.stringify(errSerializer(value)), FAKE, JSON.stringify(secret));
    }
    for (const value of [inMessage, staleStack, aggregate, shifting, undefinedThenSecret, shiftingPrototype, Object.assign(function failing() {}, { message: secret })]) {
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

test("safeLogMessage: the fixed message, or an empty string when there is nothing to show", () => {
  assert.equal(safeLogMessage(new Error("read ECONNRESET")), "read ECONNRESET");
  assert.equal(safeLogMessage(new Error('relation "fakepw" does not exist')), "relation does not exist");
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

test("prepareLogArgs: an Error is logged as { err } with the fixed message as msg, so pino never sees the original", () => {
  const error = new Error("connect ECONNREFUSED 127.0.0.1:5432");
  const [first, second, ...rest] = prepareLogArgs([error]);
  assert.deepEqual(Object.keys(first as object), ["err"]);
  assert.equal((first as { err: unknown }).err, error);
  assert.equal(second, "connect ECONNREFUSED 127.0.0.1:5432");
  assert.equal(rest.length, 0);
  assert.equal(prepareLogArgs([new Error("failed postgres://user:fakepw@host/db")])[1], WITHHELD);
  const [snapshot, msg] = prepareLogArgs([{ err: error, requestId: "r1" }]);
  assert.deepEqual(snapshot, { err: error, requestId: "r1" });
  assert.equal(msg, "connect ECONNREFUSED 127.0.0.1:5432");
  assert.equal(prepareLogArgs([{ err: new Error("failed password=fakepw") }])[1], WITHHELD);
});

test("prepareLogArgs: a Proxy that is an Error for us and an Object for pino is never handed to pino as the logged object", () => {
  let asked = 0;
  const proxy = new Proxy(new Error("read ECONNRESET"), { getPrototypeOf: () => (++asked === 1 ? Error.prototype : Object.prototype) });
  const [first, second] = prepareLogArgs([proxy]);
  assert.notEqual(first, proxy);
  assert.deepEqual(Object.keys(first as object), ["err"]);
  assert.equal(second, "read ECONNRESET");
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
  assert.equal(errReads, 1);
  let msgReads = 0;
  const shiftingMsg = { err: new Error("read ECONNRESET"), get msg() { msgReads++; return msgReads === 1 ? undefined : "later fakepw"; } };
  const [second, supplied] = prepareLogArgs([shiftingMsg]) as [Record<string, unknown>, string];
  assert.equal(msgReads, 1);
  assert.equal(supplied, "read ECONNRESET");
  assert.equal(second["msg"], undefined);
  assert.doesNotMatch(JSON.stringify([second, supplied]), FAKE);
});

test("prepareLogArgs: an Error with its own message is still handed over as { err }, whatever else it has", () => {
  const error = new Error("x");
  assert.deepEqual(prepareLogArgs([error, "explicit"]), [{ err: error }, "explicit"]);
  assert.deepEqual(prepareLogArgs([error, "fmt %s", "arg"]), [{ err: error }, "fmt %s", "arg"]);
  // An error that has the shape of a request (method, headers, socket, url) would be a request to pino.
  const requestShaped = Object.assign(new Error("failed"), { method: "GET", url: "/fake?token=fakepw", headers: { authorization: "Bearer fakepw" }, socket: { remoteAddress: "fakepw" }, config: { headers: { authorization: "Bearer fakepw" } } });
  const [first, second, ...rest] = prepareLogArgs([requestShaped, "fixed"]);
  assert.notEqual(first, requestShaped);
  assert.deepEqual(Object.keys(first as object), ["err"]);
  assert.equal((first as { err: unknown }).err, requestShaped);
  assert.equal(second, "fixed");
  assert.equal(rest.length, 0);
});

test("prepareLogArgs: an error is recognised by any of four signals, each read under its own guard", () => {
  const wrapped = (value: unknown) => {
    const prepared = prepareLogArgs([value, "explicit"]);
    assert.deepEqual(Object.keys(prepared[0] as object), ["err"]);
    assert.equal((prepared[0] as { err: unknown }).err, value);
  };
  wrapped(new Error("x")); // instanceof Error
  wrapped(Object.create(Error.prototype)); // instanceof only
  wrapped({ [Symbol.toStringTag]: "Error", config: { headers: "fakepw" } }); // Object.prototype.toString
  wrapped(vm.runInNewContext("new Error('from another realm')")); // another realm: not instanceof, but a real error
  wrapped(Object.defineProperty({ config: "fakepw" }, "stack", { value: "x", enumerable: false })); // an own stack
  wrapped(Object.defineProperty({ config: "fakepw" }, "message", { value: "x", enumerable: false })); // an own message
  wrapped({ message: "enumerable message", config: { headers: "fakepw" } });
  wrapped({ stack: "enumerable stack", headers: "fakepw" });
  // A signal that throws counts as "no": the others still decide.
  const throwingProto = new Proxy(new Error("x"), { getPrototypeOf() { throw new Error("getPrototypeOf boom"); } });
  wrapped(throwingProto);
  // Objects with none of the four signals are logged as the caller wrote them.
  for (const plain of [{ name: "worker" }, { requestId: "r1", port: 8080 }]) assert.ok(!("err" in (prepareLogArgs([plain, "explicit"])[0] as object)));
});

test("prepareLogArgs: a Proxy whose prototype is Object first and Error later is decided once, as an error", () => {
  let asked = 0;
  const target = Object.assign(new Error("read ECONNRESET"), { config: { headers: { authorization: "Bearer fakepw" } }, connectionString: "postgres://u:fakepw@host/db" });
  const reversed = new Proxy(target, { getPrototypeOf: () => (++asked === 1 ? Object.prototype : Error.prototype) });
  for (const args of [[reversed], [reversed, "explicit"]]) {
    asked = 0;
    const prepared = prepareLogArgs(args);
    assert.notEqual(prepared[0], reversed);
    assert.deepEqual(Object.keys(prepared[0] as object), ["err"], "wrapped, never copied with its enumerable config");
    // pino serializes `err` next; only the allowlist is written.
    assert.doesNotMatch(JSON.stringify([errSerializer((prepared[0] as { err: unknown }).err), prepared[1]]), FAKE);
  }
  // The serializer sees the Proxy as whatever it reports; either way only the allowlist is written.
  asked = 0;
  assert.doesNotMatch(JSON.stringify(errSerializer(reversed)), FAKE);
});

test("prepareLogArgs: a Proxy that hides every error signal is a plain object the caller chose to log (the documented limit)", () => {
  const target = Object.assign(new Error("x"), { config: "visible" });
  const hidden = new Proxy(target, {
    getPrototypeOf: () => Object.prototype,
    ownKeys: () => ["config"],
    getOwnPropertyDescriptor: (_t, key) => (key === "config" ? { value: "visible", enumerable: true, configurable: true, writable: true } : undefined),
    get: (_t, key) => (key === "config" ? "visible" : undefined),
  });
  const [first] = prepareLogArgs([hidden]);
  assert.deepEqual(first, { config: "visible" });
});

test("prepareLogArgs: every call that has no error is left alone", () => {
  const error = new Error("x");
  for (const args of [[{ err: error }, "explicit"], ["just a string"], [undefined], [null], [], [{ err: "not an object", requestId: "r1" }], [{ err: undefined }]]) {
    assert.deepEqual(prepareLogArgs(args), args);
  }
  // An own msg is kept, and no second argument is added.
  const withMsg = prepareLogArgs([{ err: error, msg: "own" }]);
  assert.equal(withMsg.length, 1);
  assert.deepEqual(withMsg[0], { err: error, msg: "own" });
  // Objects with no error and none of the four signals get no msg made up for them.
  for (const object of [{ name: "worker" }, { requestId: "r1", port: 8080 }]) {
    const prepared = prepareLogArgs([object]);
    assert.equal(prepared.length, 1);
    assert.deepEqual(prepared[0], object);
  }
});

test("prepareLogArgs: a getter, a trap or a prototype that throws never breaks the call", () => {
  const hostile = new Proxy({}, { ownKeys() { throw new Error("ownKeys boom"); } });
  assert.deepEqual(prepareLogArgs([hostile]), [{}, "error"]);
  const protoThrows = new Proxy(new Error("read ECONNRESET"), { getPrototypeOf() { throw new Error("getPrototypeOf boom"); } });
  const wrapped = prepareLogArgs([protoThrows]);
  assert.deepEqual(Object.keys(wrapped[0] as object), ["err"], "the other signals still see an error");
  assert.equal(wrapped[1], "read ECONNRESET");
  const erring = { get err(): never { throw new Error("err getter boom"); } };
  assert.deepEqual(prepareLogArgs([erring]), [{}, "error"]);
  const inspected = { err: new Proxy(new Error("x"), { get() { throw new Error("get trap boom"); } }) };
  const prepared = prepareLogArgs([inspected]);
  assert.equal(prepared[1], "error");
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
    encoding: 'unsupported content encoding "a" ', anthropic: '401 {"type":"error","error":{"type":"api_error"', anthropicBrackets: "401 a (request_id: a, path: /a, ",
    anthropicNoType: "401 a (type: api_error) ", anthropicDetails: "401 a (type: api_error)\n\n", json: "Unexpected token a is not valid JSON ",
    jsonPosition: "Expected a in JSON at position 1 ", hosts: "connect ECONNREFUSED a.b.c ", idents: 'relation "a_b" does not exist ', functions: "a.a.a.a.a is not a function ",
    reading: "Cannot read properties of undefined (reading 'a') ", failed: "Failed query: a ",
  };
  const stackUnits: Record<string, string> = {
    frames: `    at f (file://${at("src/a.ts")})\n`, nearFrames: `    at f (file://${at("src/a.ts")[0] === "/" ? `${ROOT}/src/a.ts:1` : ""})\n`, longFns: `    at ${"a.".repeat(35)} (${at("src/a.ts")})\n`,
    longPaths: `    at f (${ROOT}/${"a/".repeat(140)}:1:1)\n`, nearPaths: `    at f (${ROOT}/${"a".repeat(250)}\n`, parens: "    at (((((((((((((((((((((\n",
    atSpaces: "    at     at     at     at \n", digits: `    at f (${ROOT}/src/a.ts:1111111:11111111)\n`, blank: "\n", crlf: "a\r\n",
    nodeFrames: "    at f (node:events:1:1)\n", dotted: `    at f (${ROOT}/../../../a:1:1)\n`, mixed: "    at f (https://u:p@[::1]/?password=x&token=y Bearer sk-aaaaaaaaaa\n",
    missing: `    at f (${ROOT}/src/missing-file-name.ts:1:1)\n`,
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
