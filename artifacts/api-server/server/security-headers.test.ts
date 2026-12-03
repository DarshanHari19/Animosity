import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import express from "express";
import { mountFrontend } from "../src/static-site";
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS, securityHeaders, cspForInlineHtml } from "../src/security-headers";
import { animals } from "./animals";

// The real app module builds a lazy Postgres pool at import; a dummy URL is enough because
// none of these requests touches the database (nothing connects until the first query).
process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
const { default: app } = await import("../src/app");

type After = { after: (fn: () => void) => void };

async function listen(t: After, target: express.Express) {
  const server = target.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function assertSecurityHeaders(response: Response, label: string, csp = CONTENT_SECURITY_POLICY) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    const expected = name === "Content-Security-Policy" ? csp : value;
    assert.equal(response.headers.get(name), expected, `${label}: ${name}`);
  }
  assert.equal(response.headers.get("access-control-allow-origin"), null, `${label}: no CORS header`);
  assert.equal(response.headers.get("x-powered-by"), null, `${label}: no X-Powered-By`);
}

test("security header values are the agreed policy", () => {
  assert.deepEqual(SECURITY_HEADERS, {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-Frame-Options": "DENY",
  });
});

test("headers cover API routes, API 404s, form posts and preflight on the real app, without CORS or X-Powered-By", async t => {
  const url = await listen(t, app);
  assertSecurityHeaders(await fetch(`${url}/api/health`), "/api/health");
  const missing = await fetch(`${url}/api/nope`);
  assert.equal(missing.status, 404);
  assertSecurityHeaders(missing, "/api/nope");
  const preflight = await fetch(`${url}/api/fight`, {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
  });
  assertSecurityHeaders(preflight, "preflight");
  assert.equal(preflight.headers.get("access-control-allow-methods"), null);
  const cross = await fetch(`${url}/api/animals`, { headers: { Origin: "https://evil.example" } });
  assertSecurityHeaders(cross, "cross-origin GET");
  const bad = await fetch(`${url}/api/fight`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
  assert.equal(bad.status, 400);
  assertSecurityHeaders(bad, "error handler");
});

test("headers cover static files, the SPA fallback, 404s and hashed share-page CSP", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "animosity-headers-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.mkdirSync(path.join(dir, "share"));
  fs.writeFileSync(path.join(dir, "index.html"), "<html>shell</html>");
  fs.writeFileSync(path.join(dir, "assets", "app-abc123.js"), "console.log(1)");
  const sharePage = "<html><style>a{color:red}</style><body><script>location.replace('/')</script></body></html>";
  fs.writeFileSync(path.join(dir, "share", "a-vs-b-land.html"), sharePage);
  const site = express();
  site.use(securityHeaders);
  mountFrontend(site, dir);
  const url = await listen(t, site);
  assertSecurityHeaders(await fetch(`${url}/`), "index");
  assertSecurityHeaders(await fetch(`${url}/assets/app-abc123.js`), "asset");
  assertSecurityHeaders(await fetch(`${url}/how-it-works`), "SPA fallback");
  const missing = await fetch(`${url}/missing.png`);
  assert.equal(missing.status, 404);
  assertSecurityHeaders(missing, "static 404", "default-src 'none'"); // Express's own 404 page sets a stricter CSP
  const share = await fetch(`${url}/share/a-vs-b-land.html`);
  const csp = share.headers.get("content-security-policy") ?? "";
  assert.match(csp, /script-src 'self' 'sha256-[A-Za-z0-9+/=]+'; /);
  assert.match(csp, /style-src 'self' https:\/\/fonts\.googleapis\.com 'sha256-[A-Za-z0-9+/=]+'; /);
  assert.ok(!csp.includes("unsafe-inline"));
  assertSecurityHeaders(share, "share page", cspForInlineHtml(sharePage));
});

test("fight accepts only JSON bodies", async t => {
  const base = `${await listen(t, app)}/api/fight`;
  const names = `animalA=${animals[0]!.name}&animalB=${animals[1]!.name}`;
  for (const [type, body] of [
    ["application/x-www-form-urlencoded", names],
    ["text/plain", JSON.stringify({ animalA: animals[0]!.name, animalB: animals[1]!.name })],
  ] as const) {
    const response = await fetch(base, { method: "POST", headers: { "Content-Type": type }, body });
    assert.equal(response.status, 415, type);
    assert.deepEqual(await response.json(), { error: "Content-Type must be application/json.", code: "UNSUPPORTED_MEDIA_TYPE" });
  }
  const json = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(json.status, 400); // JSON still reaches validation
  assert.equal(((await json.json()) as { code: string }).code, "INVALID_REQUEST");
});
