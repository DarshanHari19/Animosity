import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import express from "express";
import { mountFrontend } from "./static-site";
import { CONTENT_SECURITY_POLICY, securityHeaders } from "./security-headers";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function serve(t: { after: (fn: () => void) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "animosity-posters-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "share"));
  fs.writeFileSync(path.join(dir, "index.html"), "<html>shell</html>");
  for (const name of ["a-vs-b-land.png", "a-vs-b-land-wild.png", "daily-0.png"]) fs.writeFileSync(path.join(dir, "share", name), PNG_MAGIC);
  fs.writeFileSync(path.join(dir, "share", "a-vs-b-land.html"), "<html><style>a{}</style><script>1</script></html>");
  const app = express();
  app.use(securityHeaders);
  assert.equal(mountFrontend(app, dir), true);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

// Posters are unhashed files cached for an hour (the same rule as og-image.png). Share pages themselves are
// no-cache, and a verdict-wording change gets a new poster URL (see the versioned-URL test below).
test("share posters: PNG content type, the same short cache as og-image.png, standard security headers", async t => {
  const url = await serve(t);
  for (const name of ["a-vs-b-land.png", "a-vs-b-land-wild.png", "daily-0.png"]) {
    const response = await fetch(`${url}/share/${name}`);
    assert.equal(response.status, 200, name);
    assert.equal(response.headers.get("content-type"), "image/png", name);
    assert.equal(response.headers.get("cache-control"), "public, max-age=3600", name);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff", name);
    assert.equal(response.headers.get("content-security-policy"), CONTENT_SECURITY_POLICY, name);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG_MAGIC, name);
  }
});

// Share pages point at /share/<poster>.png?v=<wording revision>, so a wording change is a new image URL for
// crawlers and caches; the server serves the very same file, with the same headers, whatever the query says.
test("share posters: the versioned image URL in the og tags is served exactly like the plain one", async t => {
  const url = await serve(t);
  for (const query of ["?v=2", "?v=3", "?v="]) {
    const plain = await fetch(`${url}/share/a-vs-b-land.png`);
    const versioned = await fetch(`${url}/share/a-vs-b-land.png${query}`);
    assert.equal(versioned.status, 200, query);
    for (const header of ["content-type", "cache-control", "x-content-type-options", "content-security-policy"]) {
      assert.equal(versioned.headers.get(header), plain.headers.get(header), `${query} ${header}`);
    }
    assert.deepEqual(Buffer.from(await versioned.arrayBuffer()), PNG_MAGIC, query);
  }
  const missing = await fetch(`${url}/share/nope-vs-nope-land.png?v=2`);
  assert.equal(missing.status, 404);
});

test("share posters: a missing poster is a 404, never the app shell", async t => {
  const url = await serve(t);
  const missing = await fetch(`${url}/share/nope-vs-nope-land.png`);
  assert.equal(missing.status, 404);
  assert.ok(!(await missing.text()).includes("shell"));
});

test("share pages keep their hash CSP, which allows no new sources (the page loads no image)", async t => {
  const url = await serve(t);
  const page = await fetch(`${url}/share/a-vs-b-land.html`);
  assert.equal(page.headers.get("cache-control"), "no-cache");
  const csp = page.headers.get("content-security-policy") ?? "";
  assert.match(csp, /script-src 'self' 'sha256-[^']+'/);
  assert.match(csp, /style-src 'self' https:\/\/fonts\.googleapis\.com 'sha256-[^']+'/);
  assert.match(csp, /img-src 'self' data:(;|$)/);
  assert.ok(!csp.includes("unsafe-inline"));
  // Everything except the two inline hashes is the standard policy.
  assert.equal(csp.replace(/ 'sha256-[^']+'/g, ""), CONTENT_SECURITY_POLICY);
});
