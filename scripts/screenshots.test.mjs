import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The app is now installable, but the screenshot run must stay GET-only and must never let a
// service worker (ours, if one is ever added) answer or replay requests behind the route guard.
const source = readFileSync(new URL("./screenshots.mjs", import.meta.url), "utf8");

test("screenshots: every browser context blocks service workers", () => {
  const contexts = source.match(/browser\.newContext\(/g) ?? [];
  assert.ok(contexts.length >= 1);
  const blocking = source.match(/serviceWorkers:\s*"block"/g) ?? [];
  assert.equal(blocking.length, contexts.length);
});

test("screenshots: non-GET/HEAD requests are still aborted at the context level", () => {
  assert.match(source, /req\.method\(\) !== "GET" && req\.method\(\) !== "HEAD"/);
  assert.match(source, /context\.route\("\*\*\/\*"[\s\S]*?route\.abort\(\)/);
});
