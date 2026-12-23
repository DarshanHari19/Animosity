// Run by logging.test.ts in a child process with NODE_ENV=production, so the real logger writes
// its JSON lines to stdout. Not a test itself (the test script only picks up *.test.ts).
//
//   PROBE_REQUEST=not-found     GET  /api/nope?token=...  -> 404, one "request completed" line
//   PROBE_REQUEST=server-error  POST /api/fight with an unsupported Content-Encoding. body-parser
//                               rejects it and the app's error handler answers 500 (it only
//                               special-cases bad JSON and too-large bodies), so pino-http logs
//                               one "request errored" line. A real failure through the real app,
//                               no test-only route.
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import app from "./app";
import { logger } from "./lib/logger";

const kind = process.env["PROBE_REQUEST"];
if (kind !== "not-found" && kind !== "server-error") throw new Error(`PROBE_REQUEST must be not-found or server-error, got ${kind}`);

const server = app.listen(0, "127.0.0.1");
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
const response = kind === "not-found"
  ? await fetch(`http://127.0.0.1:${port}/api/nope?token=sekrit-query`, { headers: secrets })
  : await fetch(`http://127.0.0.1:${port}/api/fight?token=sekrit-query`, {
    method: "POST",
    body: "{}",
    headers: { ...secrets, "content-type": "application/json", "content-encoding": "sekrit-encoding" },
  });
await response.text();
await new Promise((resolve) => setTimeout(resolve, 100));
server.closeAllConnections();
server.close();
