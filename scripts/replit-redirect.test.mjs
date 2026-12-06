import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { createServer, buildLocation, TARGET_ORIGIN } from "./replit-redirect.mjs";

let server;
let port;
before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
after(() => new Promise((r) => server.close(r)));

// Raw request so the test controls the exact request target.
function raw(method, target) {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, "127.0.0.1", () =>
      s.write(`${method} ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`));
    let data = "";
    s.on("data", (d) => (data += d));
    s.on("error", reject);
    s.on("close", () => {
      const [head, ...rest] = data.split("\r\n\r\n");
      const lines = head.split("\r\n");
      const headers = {};
      for (const l of lines.slice(1)) {
        const i = l.indexOf(":");
        headers[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim();
      }
      resolve({ status: Number(lines[0].split(" ")[1]), headers, body: rest.join("\r\n\r\n") });
    });
  });
}

const stays = (loc) => {
  assert.ok(loc, "has Location");
  assert.equal(new URL(loc).origin, TARGET_ORIGIN, loc);
  assert.ok(!/[\r\n]/.test(loc));
};

test("preserves path and query", async () => {
  const q = "/?a=Lion&b=Grizzly+bear&environment=land&mode=forced_fight";
  const r = await raw("GET", q);
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, `${TARGET_ORIGIN}${q}`);
  const s = await raw("GET", "/share/lion-vs-tiger-land.html");
  assert.equal(s.status, 301);
  assert.equal(s.headers.location, `${TARGET_ORIGIN}/share/lion-vs-tiger-land.html`);
});

test("sets cache header and a body with a link", async () => {
  const r = await raw("GET", "/x");
  assert.equal(r.headers["cache-control"], "public, max-age=86400");
  assert.match(r.body, /<a href="https:\/\/animosity\.app\/x">/);
});

test("HEAD has headers and no body; POST and others redirect too", async () => {
  const h = await raw("HEAD", "/a?b=1");
  assert.equal(h.status, 301);
  assert.equal(h.headers.location, `${TARGET_ORIGIN}/a?b=1`);
  assert.equal(h.body, "");
  for (const m of ["POST", "PUT", "DELETE", "OPTIONS", "PATCH"]) {
    const r = await raw(m, "/api/fight?x=1");
    assert.equal(r.status, 301, m);
    assert.equal(r.headers.location, `${TARGET_ORIGIN}/api/fight?x=1`);
  }
});

test("open-redirect and injection attempts stay on animosity.app", async () => {
  const targets = [
    "http://evil.example/x?y=1",
    "https://evil.example",
    "http://evil.example:8080/p",
    "//evil.example",
    "///evil.example/x",
    "/\\evil.example",
    "\\\\evil.example",
    "/\\/evil.example",
    "@evil.example",
    "evil.example:443",
    "*",
    "/%2F%2Fevil.example",
    "/%5Cevil.example",
    "/@evil.example",
    "/.%2e/evil",
    "/x%0d%0aSet-Cookie:a=b",
    "/x?next=https://evil.example",
    "/x#@evil.example",
  ];
  for (const t of targets) {
    const r = await raw("GET", t);
    // Node itself rejects some malformed targets with 400, which is also safe.
    if (r.status === 400) {
      assert.equal(r.headers.location, undefined, t);
      continue;
    }
    assert.equal(r.status, 301, t);
    stays(r.headers.location);
    assert.equal(r.headers["set-cookie"], undefined, t);
  }
});

test("buildLocation strips CR/LF and control characters", () => {
  const loc = buildLocation("/a\r\nSet-Cookie: x=1\r\n\r\n<script>");
  assert.ok(!/[\r\n]/.test(loc));
  stays(loc);
  assert.equal(buildLocation("//evil.example"), `${TARGET_ORIGIN}/evil.example`);
  assert.equal(buildLocation("/\\evil.example"), `${TARGET_ORIGIN}/evil.example`);
  assert.equal(buildLocation("http://evil.example/p?q=1"), `${TARGET_ORIGIN}/p?q=1`);
  assert.equal(buildLocation("@evil"), `${TARGET_ORIGIN}/`);
});

test("body escapes HTML from the URL", async () => {
  const r = await raw("GET", "/x?a='\"<>&");
  assert.ok(!r.body.includes("<script"));
  // Only the one anchor and the fixed markup may contain angle brackets.
  assert.equal((r.body.match(/</g) ?? []).length, 8, r.body);
});

test("very long URLs get 414 (or Node's own 431) and never a redirect", async () => {
  const r = await raw("GET", "/" + "a".repeat(5000));
  assert.equal(r.status, 414);
  assert.equal(r.headers.location, undefined);
  const huge = await raw("GET", "/" + "a".repeat(200000)).catch(() => ({ status: 0 }));
  assert.ok([0, 414, 431].includes(huge.status), String(huge.status));
});
