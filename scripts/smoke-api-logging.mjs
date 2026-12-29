#!/usr/bin/env node
// Smoke test for the built API bundle (artifacts/api-server/dist/index.mjs), the file that actually
// ships. The unit tests run the TypeScript source through tsx, so a broken bundle (a missing pino
// worker, a bad esbuild externalization, a pino or pino-http mismatch that only shows once bundled)
// would pass them. This starts the bundle and checks that it logs.
//
// Run `pnpm build:deploy` (or `pnpm --filter @workspace/api-server run build`) first, then:
//
//   node scripts/smoke-api-logging.mjs
//
// Per mode (production = JSON lines; development = the pino-pretty worker transport) it:
//   1. starts the bundle on a free port,
//   2. waits for the "Server listening" line,
//   3. sends one request that carries marker secrets in its headers and query string,
//   4. checks that a "request completed" line for that request was logged and that no marker
//      appears anywhere in the server's output,
//   5. stops the server.
//
// It uses synthetic config only. The server gets a fresh environment built here (PATH, NODE_ENV,
// PORT, a dummy database URL pointing at a closed port) and nothing from the caller's environment,
// so no real key or database can be reached. It reads no env file.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.join(root, "artifacts/api-server");
const bundle = path.join(apiDir, "dist/index.mjs");

const MARKERS = ["smoke-marker-auth", "smoke-marker-cookie", "smoke-marker-query", "203.0.113.77"];
const REQUEST_PATH = "/api/smoke-not-found";
const STARTUP_TIMEOUT_MS = 20_000;
const LOG_TIMEOUT_MS = 10_000;
const STOP_TIMEOUT_MS = 5_000;

function fail(message) {
  throw new Error(message);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function waitFor(predicate, timeoutMs, what) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`timed out after ${timeoutMs} ms waiting for ${what}`));
      }
    }, 50);
  });
}

async function smoke(mode) {
  const port = await freePort();
  let output = "";
  let exited = false;
  const child = spawn(process.execPath, ["--enable-source-maps", bundle], {
    cwd: apiDir,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: mode,
      PORT: String(port),
      // Parses as a URL and satisfies the db module; the closed port means nothing can connect.
      DATABASE_URL: "postgres://smoke:smoke@127.0.0.1:1/smoke",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  child.once("exit", () => { exited = true; });

  try {
    await waitFor(() => output.includes("Server listening") || exited, STARTUP_TIMEOUT_MS, "the \"Server listening\" line");
    if (!output.includes("Server listening")) fail(`the server exited before it listened. Output:\n${output}`);

    const response = await fetch(`http://127.0.0.1:${port}${REQUEST_PATH}?token=smoke-marker-query`, {
      headers: {
        authorization: "Bearer smoke-marker-auth",
        cookie: "sid=smoke-marker-cookie",
        "x-forwarded-for": "203.0.113.77",
      },
    });
    await response.text();
    if (response.status !== 404) fail(`expected 404 from ${REQUEST_PATH}, got ${response.status}`);

    // The log line is written after the response finishes (and, in development, by a worker thread).
    await waitFor(() => output.includes("request completed"), LOG_TIMEOUT_MS, "the \"request completed\" line");

    if (mode === "production") {
      const lines = output.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line));
      const completed = lines.filter((line) => line.msg === "request completed");
      if (completed.length !== 1) fail(`expected one "request completed" line, got ${completed.length}`);
      const [line] = completed;
      if (line.level !== 40) fail(`expected level 40 (warn, a 404), got ${line.level}`);
      if (line.req?.method !== "GET" || line.req?.url !== REQUEST_PATH) fail(`unexpected req: ${JSON.stringify(line.req)}`);
      if (line.res?.statusCode !== 404) fail(`unexpected res: ${JSON.stringify(line.res)}`);
      if (!lines.some((entry) => entry.msg === "Server listening" && entry.port === port)) fail("no JSON \"Server listening\" line for this port");
    } else {
      // Pretty output is text. Check the same facts the readable way.
      if (!output.includes(REQUEST_PATH) || !output.includes("404")) fail("the pretty \"request completed\" line does not show the path and status");
    }

    for (const marker of MARKERS) {
      if (output.includes(marker)) fail(`the marker "${marker}" appears in the server output`);
    }
    if (output.includes("?token=")) fail("the query string appears in the server output");
  } finally {
    if (!exited) {
      child.kill("SIGTERM");
      await waitFor(() => exited, STOP_TIMEOUT_MS, "the server to stop").catch(() => child.kill("SIGKILL"));
    }
  }
}

if (!existsSync(bundle)) {
  console.error(`smoke-api-logging: ${path.relative(root, bundle)} not found. Build first: pnpm build:deploy`);
  process.exit(1);
}

let failed = false;
for (const mode of ["production", "development"]) {
  try {
    await smoke(mode);
    console.log(`ok   ${mode}: the bundle starts, logs the request, and leaks no marker`);
  } catch (error) {
    failed = true;
    console.error(`FAIL ${mode}: ${error instanceof Error ? error.message : error}`);
  }
}
process.exit(failed ? 1 : 0);
