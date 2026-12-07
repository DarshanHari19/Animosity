import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import express from "express";
import { mountFrontend } from "./static-site";
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS, securityHeaders } from "./security-headers";

// The real manifest and icons from the frontend's public/ folder (Vite copies them to dist/public unchanged).
const publicDir = path.resolve(import.meta.dirname, "../../fight-club/public");
const ICONS = ["icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"];

async function serve(t: { after: (fn: () => void) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "animosity-install-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "icons"));
  fs.writeFileSync(path.join(dir, "index.html"), "<html>shell</html>");
  for (const file of ["manifest.webmanifest", ...ICONS]) fs.copyFileSync(path.join(publicDir, file), path.join(dir, file));
  const app = express();
  app.use(securityHeaders);
  assert.equal(mountFrontend(app, dir), true);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("manifest: application/manifest+json, short cache, standard security headers", async t => {
  const url = await serve(t);
  const response = await fetch(`${url}/manifest.webmanifest`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^application\/manifest\+json\b/);
  assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(response.headers.get(name), value, name);
  const manifest = (await response.json()) as { display: string; name: string };
  assert.equal(manifest.name, "Animosity");
  assert.equal(manifest.display, "standalone");
});

test("manifest: the CSP lets the page load it and its icons from the same origin", () => {
  const directives = new Map(CONTENT_SECURITY_POLICY.split("; ").map(d => [d.split(" ")[0]!, d]));
  // No manifest-src means default-src applies, so default-src must allow 'self'; a manifest-src must too.
  const manifestSrc = directives.get("manifest-src") ?? directives.get("default-src")!;
  assert.match(manifestSrc, /'self'/);
  assert.doesNotMatch(manifestSrc, /'none'/);
  assert.match(directives.get("img-src")!, /'self'/);
});

test("icons: image/png, the same short cache as other public files, standard security headers", async t => {
  const url = await serve(t);
  for (const icon of ICONS) {
    const response = await fetch(`${url}/${icon}`);
    assert.equal(response.status, 200, icon);
    assert.equal(response.headers.get("content-type"), "image/png", icon);
    assert.equal(response.headers.get("cache-control"), "public, max-age=3600", icon);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff", icon);
    assert.equal(response.headers.get("content-security-policy"), CONTENT_SECURITY_POLICY, icon);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", icon);
  }
});

test("icons: a missing icon is a 404, never the app shell", async t => {
  const url = await serve(t);
  const missing = await fetch(`${url}/icons/icon-1024.png`);
  assert.equal(missing.status, 404);
  assert.ok(!(await missing.text()).includes("shell"));
});
