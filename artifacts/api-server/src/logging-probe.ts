// Run by logging.test.ts in a child process with NODE_ENV=production, so the real logger writes
// its JSON lines to stdout. Not a test itself (the test script only picks up *.test.ts).
//
//   PROBE_REQUEST=not-found     GET  /api/nope?token=...  -> 404, one "request completed" line
//   PROBE_REQUEST=server-error  POST /api/fight with an unsupported Content-Encoding. body-parser
//                               rejects it and the app's error handler answers 500 (it only
//                               special-cases bad JSON and too-large bodies), so pino-http logs
//                               one "request errored" line. A real failure through the real app,
//                               no test-only route.
//   PROBE_REQUEST=bad-json      POST /api/fight with a malformed JSON body -> 400 from the app's
//                               error handler, one "request completed" line.
//   PROBE_REQUEST=ok            GET /ok on a small app that uses the app's real request logger.
//   PROBE_REQUEST=thrown-error  GET /boom on the same small app: the route throws an error that
//                               carries sensitive-looking extra properties and a cause chain, and
//                               the app's real error handler answers.
//   PROBE_REQUEST=logger-error  No server: calls the real logger directly with errors, in the ways
//                               that give pino a top-level msg of its own (logger.error(err),
//                               logger.error({ err }), an error whose message getter throws, and
//                               objects whose own err and msg getters answer differently each time).
//   PROBE_REQUEST=server-errors Like server-error, once for each Content-Encoding in PROBE_ENCODINGS
//                               (a JSON array), one after the other on the same server.
//   PROBE_REQUEST=logger-secrets No server: for each string in PROBE_SECRETS (a JSON array), the real
//                               logger logs new Error(s), { err: new Error(s) }, a function err
//                               whose message is s and a Proxy whose prototype shifts, so the test can look for s anywhere in the output.
//
// PROBE_ENCODING sets the Content-Encoding header that server-error sends (default
// "bogus-encoding"), so a test can put credential-shaped text in it.
//
// The last two build a small express app from the exports of ./app (the real request logger and the
// real error handler) because the real routes cannot be made to throw an error with chosen
// properties. All values here are obviously fake.
//
// Whatever the kind, the status and body the client received go to stderr as one JSON line, so the
// test can check the client-facing response without mixing it into the log lines on stdout.
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import app, { errorHandler, requestLogger } from "./app";
import { logger } from "./lib/logger";

const kind = process.env["PROBE_REQUEST"];
const kinds = ["not-found", "server-error", "server-errors", "bad-json", "ok", "thrown-error", "logger-error", "logger-secrets"];
if (!kind || !kinds.includes(kind)) throw new Error(`PROBE_REQUEST must be one of ${kinds.join(", ")}, got ${kind}`);

// Named like pg's class, so that its name is one the serializer keeps.
class DatabaseError extends Error {
  code = "ECONNREFUSED";
  config = { headers: { authorization: "Bearer test-not-a-secret" } };
  connectionString = "postgres://u:p@host/db";
}

if (kind === "logger-error") {
  const failure = () => new DatabaseError("connect failed postgresql://user:pw@host:5432/db with sk-fake12345678");
  logger.error(failure());
  logger.error({ err: failure() });
  logger.error({ err: failure() }, "explicit message");
  const hostile = new Error("hostile");
  Object.defineProperty(hostile, "message", { get() { throw new Error("getter boom"); } });
  logger.error(hostile);
  logger.error({ err: hostile });
  // A message that is an object carrying config and headers.
  logger.error(Object.assign(new Error("x"), { message: { config: { headers: { authorization: "Bearer test-not-a-secret" } } } }));
  // A getter that returns something else the second time it is read.
  let reads = 0;
  const shifty = new Error("x");
  Object.defineProperty(shifty, "message", { get() { reads++; return reads === 1 ? "read ECONNRESET" : "second read postgresql://user:pw@host:5432/db"; } });
  logger.error(shifty);
  // An err that is a function with a credential message, and a Proxy whose has trap denies that
  // there is a message while get returns one: pino still derives msg from err.message for both.
  logger.error({ err: Object.assign(function failing() {}, { message: "failed with password=fakepw" }) });
  logger.error({ err: new Proxy({}, { has: () => false, get: (_target, key) => (key === "message" ? "failed with password=fakepw" : undefined) }) });
  // An object with a `message` is taken for an error and wrapped as { err }; a call with no error gets no msg made up.
  logger.error({ message: "plain failure", requestId: "r-1" });
  logger.info({ name: "worker", requestId: "r-2" });
  logger.error({ err: new Error("with own msg"), msg: "own msg" });
  // Getters on the object itself, which answer differently the second time they are read.
  let errReads = 0;
  logger.error({ requestId: "r-3", get err() { errReads++; return errReads === 1 ? new Error("read ECONNRESET") : new Error("later postgresql://user:pw@host:5432/db fakepw"); } });
  let msgReads = 0;
  logger.error({ requestId: "r-4", err: new Error("read ECONNRESET"), get msg() { msgReads++; return msgReads === 1 ? undefined : "later fakepw"; } });
  // An error with the shape of a request (method, url, headers, socket) and a message argument: pino
  // must not take it for a request, and its own enumerable properties must not reach the line.
  logger.error(Object.assign(new Error("failed"), { method: "GET", url: "/fake?token=fakepw", headers: { authorization: "Bearer fakepw" }, socket: { remoteAddress: "fakepw" } }), "fixed message");
  // A Proxy that says Object.prototype the first time it is asked and Error.prototype after, with
  // enumerable config on the target.
  let asked = 0;
  const reversed = new Proxy(Object.assign(new Error("read ECONNRESET"), { config: { headers: { authorization: "Bearer fakepw" } }, connectionString: "postgres://u:fakepw@host/db" }), {
    getPrototypeOf: () => (++asked === 1 ? Object.prototype : Error.prototype),
  });
  logger.error(reversed);
  process.stderr.write(`${JSON.stringify({ status: 0, body: "" })}\n`);
  process.exit(0);
}

if (kind === "logger-secrets") {
  const secrets = JSON.parse(process.env["PROBE_SECRETS"] ?? "[]") as string[];
  for (const secret of secrets) {
    logger.error(new Error(secret));
    logger.error({ err: new Error(secret) });
    logger.error({ err: Object.assign(function failing() {}, { message: secret }) });
    // An error with enumerable properties that holds the secret, behind a Proxy that is not an Error the first time it is asked.
    let reversedAsked = 0;
    logger.error(new Proxy(Object.assign(new Error(secret), { config: { headers: { authorization: secret } }, connectionString: secret }), { getPrototypeOf: () => (++reversedAsked === 1 ? Object.prototype : Error.prototype) }));
    // A Proxy that is an Error the first time it is asked and an Object the next.
    let asked = 0;
    logger.error(new Proxy(new Error(secret), { getPrototypeOf: () => (++asked === 1 ? Error.prototype : Object.prototype) }));
  }
  process.stderr.write(`${JSON.stringify({ status: 0, body: "" })}\n`);
  process.exit(0);
}

function smallApp() {
  const small = express();
  small.use(requestLogger);
  small.get("/ok", (_req, res) => { res.json({ ok: true }); });
  small.get("/boom", () => {
    // Four causes down: the first three are logged, the fourth is not.
    // The messages are known templates, so each level can be told apart.
    const tooDeep = new Error("Connection error.");
    const deepest = new Error("fetch failed", { cause: tooDeep });
    const deeper = new Error("socket hang up", { cause: deepest });
    const cause = new DatabaseError("cause failed for postgresql://user:pw@host:5432/db");
    cause.cause = deeper;
    const error = new DatabaseError("read ECONNRESET", { cause });
    throw error;
  });
  small.use(errorHandler);
  return small;
}

const server = (kind === "ok" || kind === "thrown-error" ? smallApp() : app).listen(0, "127.0.0.1");
await once(server, "listening");
const { port } = server.address() as AddressInfo;

// The configured redact paths, hit directly with the secrets they exist to hide.
logger.info(
  {
    req: { headers: { authorization: "Bearer sekrit-auth", cookie: "sid=sekrit-cookie", "x-other": "kept" } },
    res: { headers: { "set-cookie": ["sid=sekrit-set-cookie"], "x-other": "kept" } },
  },
  "redaction probe",
);

// One real request through pino-http, carrying secrets in headers and the query string.
const secrets = { authorization: "Bearer sekrit-auth", cookie: "sid=sekrit-cookie", "x-forwarded-for": "203.0.113.9" };
const base = `http://127.0.0.1:${port}`;
const post = (body: string, headers: Record<string, string>) =>
  fetch(`${base}/api/fight?token=sekrit-query`, { method: "POST", body, headers: { ...secrets, "content-type": "application/json", ...headers } });
// The encoding value is client input and shows up in body-parser's error message.
const encodings: string[] = kind === "server-errors" ? JSON.parse(process.env["PROBE_ENCODINGS"] ?? "[]") : [process.env["PROBE_ENCODING"] ?? "bogus-encoding"];
const failing = async () => {
  let last: Response | undefined;
  for (const encoding of encodings) last = await post("{}", { "content-encoding": encoding });
  return last!;
};
const response = kind === "not-found" ? await fetch(`${base}/api/nope?token=sekrit-query`, { headers: secrets })
  : kind === "ok" ? await fetch(`${base}/ok?token=sekrit-query`, { headers: secrets })
  : kind === "thrown-error" ? await fetch(`${base}/boom?token=sekrit-query`, { headers: secrets })
  : kind === "bad-json" ? await post("{", {})
  : await failing();
const body = await response.text();
process.stderr.write(`${JSON.stringify({ status: response.status, body })}\n`);
await new Promise((resolve) => setTimeout(resolve, 100));
server.closeAllConnections();
server.close();
