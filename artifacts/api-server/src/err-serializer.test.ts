import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import net, { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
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
  for (const kept of ["23505", "42P01", "28P01", "57014", "08006", "22001", "25P02", "40001", "53300", "54000", "55P03", "58030", "XX000", "P0001"]) assert.equal(code(kept, "DatabaseError"), kept);
  assert.equal(code("INVALID_NARRATION", "FightError"), "INVALID_NARRATION");
  for (const dropped of [
    NaN, Infinity, 1.5, "econnrefused", "EFAKE", "EFAKEPW", "ECONNREFUSEDX", "ERR_FAKE", "ERR_X", "ERR_HTTP_HEADERS_SENT2", "UND_ERR_FAKE", "UND_ERR", "FAKE",
    "23505", "42P01", "FAKEPW", "INVALID_NARRATION", "POSTGRES://U:FAKEPW@H", "ERR_FAKE=PW", { nested: "object" }, null, undefined, true,
  ]) {
    assert.ok(!("code" in out(Object.assign(named("Error"), { code: dropped }))), String(dropped));
  }
  for (const dropped of ["fakepw", "FAKEPW", "FAKEE", "7FAKE", "99999", "42P0", "42P011", "02000", "0A000", "3D000", "23505x"]) {
    assert.ok(!("code" in out(Object.assign(named("DatabaseError"), { code: dropped }))), String(dropped));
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

test("syscall: only a name from a fixed list", () => {
  const syscall = (value: unknown) => out(Object.assign(new Error("x"), { syscall: value }))["syscall"];
  for (const kept of ["connect", "getaddrinfo", "read", "write", "open", "close", "listen", "bind", "accept", "spawn", "stat", "lstat", "unlink", "mkdir", "rename", "access", "shutdown", "writev", "readv", "fsync"]) assert.equal(syscall(kept), kept);
  for (const dropped of ["Connect", "token", "fakepw", "connect\nfakepw", "unknown_call", "", 5, "postgres://user:fakepw@h", "pwd", "fake_call"]) {
    assert.ok(!("syscall" in out(Object.assign(new Error("x"), { syscall: dropped }))), String(dropped));
  }
});

test("address: an IPv4 dotted quad or localhost; IPv6 is omitted", () => {
  const address = (value: unknown) => out(Object.assign(new Error("x"), { address: value }))["address"];
  for (const kept of ["127.0.0.1", "10.0.0.255", "0.0.0.0", "255.255.255.255", "localhost"]) assert.equal(address(kept), kept);
  for (const dropped of ["::1", "2001:db8::1", "fe80::1%fakepw", "fe80::1%eth0", "host.example.test", "https://:fakepw@host", "127.0.0.1\nfakepw", "127.0.0.1 fakepw", "999.1.1.1", "256.1.1.1", "1.2.3", "1.2.3.4.5", "[::1]", 7, "LOCALHOST", "127.0.0.1%fakepw"]) {
    assert.ok(!("address" in out(Object.assign(new Error("x"), { address: dropped }))), String(dropped));
  }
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

test("message: text that is only close to a template is withheld", () => {
  for (const text of [
    "connect EFAKE 127.0.0.1:5432", "connect ECONNREFUSEDX 127.0.0.1", "connect econnrefused 127.0.0.1:5432", "connect ECONNREFUSED  127.0.0.1:5432x\nfakepw",
    "connect ECONNREFUSED 127.0.0.1:5432\nfakepw", "read ECONNRESET\n", "reads ECONNRESET", "ping ECONNRESET", "read EFAKE",
    'relation "x" does not exist fakepw', 'relation x does not exist', 'column "x" of relation does not exist',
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

// The text between the parenthesis at `open` and its match, skipping over quoted strings.
function callArguments(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const c = source[i]!;
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < source.length && source[i] !== c; i++) if (source[i] === "\\") i++;
    } else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return source.slice(open + 1, i);
  }
  return source.slice(open + 1);
}

// Every constant string literal in `text`, in order (a template literal with `${` is not constant).
function constantLiterals(text: string): string[] {
  const literals: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c !== '"' && c !== "'" && c !== "`") continue;
    let end = i + 1;
    while (end < text.length && text[end] !== c) end += text[end] === "\\" ? 2 : 1;
    const body = text.slice(i + 1, end);
    if (!(c === "`" && body.includes("${"))) literals.push(c === '"' ? (JSON.parse(`"${body}"`) as string) : body.replace(/\\(.)/g, "$1"));
    i = end;
  }
  return literals;
}

test("guard: every constant message our own code throws, and every FightError code, is known", () => {
  const files = [join(HERE, "server"), join(HERE, "src")].flatMap(sourceFiles);
  const missing: string[] = [];
  const codes = new Set<string>();
  let checked = 0;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const call of source.matchAll(/(?:new\s+([A-Za-z]*Error)|\bsuper)\s*\(/g)) {
      const name = call[1] ?? "super";
      if (name === "JevRequestError") continue; // its message is the super() call in the class
      const literals = constantLiterals(callArguments(source, call.index! + call[0].length - 1));
      if (name === "FightError") codes.add(literals.shift() ?? "");
      for (const text of literals) {
        checked++;
        if (message(text) !== text) missing.push(`add ${JSON.stringify(text)} to APP_MESSAGES in src/lib/err-serializer.ts (thrown in ${file.replace(HERE, "artifacts/api-server")})`);
      }
    }
  }
  codes.delete("");
  assert.ok(checked >= 20, `checked ${checked} constant messages`);
  assert.ok(files.some((file) => file.endsWith("jev-provider.ts")), "server/jev-provider.ts is scanned");
  assert.deepEqual(missing, []);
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

test("prepareLogArgs: a getter, a trap or a prototype that throws never breaks the call", () => {
  const hostile = new Proxy({}, { ownKeys() { throw new Error("ownKeys boom"); } });
  assert.deepEqual(prepareLogArgs([hostile]), [{}, "error"]);
  const protoThrows = new Proxy(new Error("read ECONNRESET"), { getPrototypeOf() { throw new Error("getPrototypeOf boom"); } });
  assert.deepEqual(prepareLogArgs([protoThrows]), [{}, "error"]);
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
    encoding: 'unsupported content encoding "a" ', anthropic: '401 {"type":"error","error":{"type":"api_error"', json: "Unexpected token a is not valid JSON ",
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
