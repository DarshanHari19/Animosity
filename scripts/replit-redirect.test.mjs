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

const PROXIED = "X-Forwarded-Proto: https\r\n";

// Raw request so the test controls the exact request target. `extra` is raw
// header text; by default the request looks like it came through Replit's proxy.
function raw(method, target, extra = PROXIED) {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, "127.0.0.1", () =>
      s.write(`${method} ${target} HTTP/1.1\r\nHost: x\r\n${extra}Connection: close\r\nContent-Length: 0\r\n\r\n`));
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

const HOSTILE = [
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
  "/.//evil.example",
  "/..//evil.example",
  "/a/..//evil.example",
  "/./\\evil.example",
  "/x%0d%0aSet-Cookie:a=b",
  "/x?next=https://evil.example",
  "/x#@evil.example",
];

test("proxied: preserves path and query with a 301", async () => {
  const q = "/?a=Lion&b=Grizzly+bear&environment=land&mode=forced_fight";
  const r = await raw("GET", q);
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, `${TARGET_ORIGIN}${q}`);
  const s = await raw("GET", "/share/lion-vs-tiger-land.html");
  assert.equal(s.status, 301);
  assert.equal(s.headers.location, `${TARGET_ORIGIN}/share/lion-vs-tiger-land.html`);
});

test("proxied: cache header and a body with a link", async () => {
  const r = await raw("GET", "/x");
  assert.equal(r.headers["cache-control"], "public, max-age=86400");
  assert.match(r.body, /<a href="https:\/\/animosity\.app\/x">/);
});

test("proxied: HEAD has headers and no body; other methods redirect too", async () => {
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

test("proxied: open-redirect and injection attempts stay on animosity.app", async () => {
  for (const t of HOSTILE) {
    const r = await raw("GET", t);
    // Node itself rejects some malformed targets with 400, which is also safe.
    if (r.status === 400) {
      assert.equal(r.headers.location, undefined, t);
      continue;
    }
    assert.equal(r.status, 301, t);
    stays(r.headers.location);
    assert.ok(!new URL(r.headers.location).pathname.startsWith("//"), r.headers.location);
    assert.equal(r.headers["set-cookie"], undefined, t);
  }
});

test("dot segments cannot rebuild a leading //", () => {
  assert.equal(buildLocation("/.//evil.example"), `${TARGET_ORIGIN}/evil.example`);
  assert.equal(buildLocation("/..//evil.example"), `${TARGET_ORIGIN}/evil.example`);
  assert.equal(buildLocation("/a/..//evil.example"), `${TARGET_ORIGIN}/evil.example`);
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

test("proxied: body escapes HTML from the URL", async () => {
  const r = await raw("GET", "/x?a='\"<>&");
  assert.ok(!r.body.includes("<script"));
  assert.equal((r.body.match(/</g) ?? []).length, 8, r.body);
});

test("long URLs redirect to the home page, not a 414", async () => {
  assert.equal(buildLocation("/" + "a".repeat(5000)), `${TARGET_ORIGIN}/`);
  const r = await raw("GET", "/" + "a".repeat(5000));
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, `${TARGET_ORIGIN}/`);
  // Beyond Node's header limit, Node answers 431 (or drops the socket) itself.
  const huge = await raw("GET", "/" + "a".repeat(200000)).catch(() => ({ status: 0 }));
  assert.ok([0, 414, 431].includes(huge.status), String(huge.status));
  assert.equal(huge.headers?.location, undefined);
});

test("no X-Forwarded-Proto (health check): 200 page, no Location", async () => {
  const q = "/?a=Lion&b=Grizzly+bear&environment=land&mode=forced_fight";
  const r = await raw("GET", q, "");
  assert.equal(r.status, 200);
  assert.equal(r.headers.location, undefined);
  assert.equal(r.headers["cache-control"], "no-store");
  const url = `${TARGET_ORIGIN}${q}`.replace(/&/g, "&#38;");
  assert.ok(r.body.includes(`<meta http-equiv="refresh" content="0;url=${url}">`), r.body);
  assert.ok(r.body.includes(`<a href="${url}">`), r.body);
  assert.ok(r.body.includes(`location.replace(${JSON.stringify(`${TARGET_ORIGIN}${q}`)})`), r.body);
  const h = await raw("HEAD", "/x", "");
  assert.equal(h.status, 200);
  assert.equal(h.body, "");
});

test("no X-Forwarded-Proto: hostile targets cannot leave animosity.app or break out", async () => {
  const targets = [...HOSTILE, "/x?a=\"><script>alert(1)</script>", "/x?a='</script><script>1", "/x?a=\u2028\u2029"];
  for (const t of targets) {
    const r = await raw("GET", t, "");
    if (r.status === 400) continue;
    assert.equal(r.status, 200, t);
    assert.equal(r.headers.location, undefined);
    // Every URL in the page: refresh, anchor, and script literal.
    const refresh = /content="0;url=([^"]*)"/.exec(r.body);
    const href = /<a href="([^"]*)"/.exec(r.body);
    const lit = /location\.replace\((".*")\)<\/script>/.exec(r.body);
    assert.ok(refresh && href && lit, `${t}: ${r.body}`);
    const unescape = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
    stays(unescape(refresh[1]));
    stays(unescape(href[1]));
    stays(JSON.parse(lit[1]));
    // Exactly one script element, closed once; no raw quote/angle injected.
    assert.equal((r.body.match(/<script/g) ?? []).length, 1, `${t}: ${r.body}`);
    assert.equal((r.body.match(/<\/script/g) ?? []).length, 1, `${t}: ${r.body}`);
    assert.ok(!/[\u2028\u2029]/.test(r.body), t);
  }
});

test("no X-Forwarded-Proto: long URLs go to the home page", async () => {
  const r = await raw("GET", "/" + "a".repeat(5000), "");
  assert.equal(r.status, 200);
  assert.ok(r.body.includes(`location.replace("${TARGET_ORIGIN}/")`));
});
