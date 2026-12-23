// Run by logging.test.ts in a child process with NODE_ENV=production, so the real logger writes
// its JSON lines to stdout. Not a test itself (the test script only picks up *.test.ts).
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import app from "./app";
import { logger } from "./lib/logger";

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
const response = await fetch(`http://127.0.0.1:${port}/api/nope?token=sekrit-query`, {
  headers: { authorization: "Bearer sekrit-auth", cookie: "sid=sekrit-cookie", "x-forwarded-for": "203.0.113.9" },
});
await response.text();
await new Promise((resolve) => setTimeout(resolve, 100));
server.closeAllConnections();
server.close();
