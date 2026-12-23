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

test("screenshots: the dev fixture is detected on its own (a page marker), not by its narration, and the ocean bout does not depend on the land one", () => {
  assert.match(source, /dataset\.devFixture === "bout"/);
  // Once it is detected, narration is one more thing that must be there, not what decides whether the fixture is on.
  assert.doesNotMatch(source, /startsWith\("Fixture"\)[\s\S]{0,200}fixtureOn/);
  assert.doesNotMatch(source, /if \(await fixtureBout\(\{ pair: PAIR/);
  assert.match(source, /await fixtureBout\(\{ pair: \["Orca", "Great white shark"\]/);
});
