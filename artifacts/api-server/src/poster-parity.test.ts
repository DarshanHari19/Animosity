import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import { createFightRouter } from "../server/routes";

// Share posters restate the engine's sentence. This checks them against the real API router (the one
// production mounts, minus its Postgres narration cache, because src/app.ts needs a database). The test
// preload strips provider keys, so a favored or even bout cannot reach a model (narration comes back
// unavailable); nothing here uses the network.
type Result = { outcome: { kind: string; animal?: string; animals?: string[] }; deciding_factor: string | null; advantage_score: number | null; factors: { name: string; reason: string }[] };
type Animal = { name: string; mass_kg: number; primary_weapon: string; environments: Record<string, string> };
type Sel = { a: string; b: string; environment: "land" | "shallow_water" | "deep_water"; mode: "forced_fight" | "realistic" };
type PosterCopyModule = {
  boutPosterCopy(red: Animal, blue: Animal, sel: Sel, result: Result): { detail: string | null; headline: string };
  engineSentence(result: Result, red: Animal, blue: Animal, sel: Sel): string | null;
};

// A computed specifier: the poster code lives in the frontend package, outside this package's tsconfig.
const posterCopyUrl = new URL("../../fight-club/src/lib/poster-copy.ts", import.meta.url).href;

test("poster sentences equal the real API's explanation, or the verdict page's line from the API's own factors", async t => {
  const { boutPosterCopy, engineSentence } = await import(posterCopyUrl) as PosterCopyModule;
  const app = express();
  app.set("trust proxy", 1);
  app.use("/api", createFightRouter());
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const animals = await (await fetch(`${url}/api/animals`)).json() as Animal[];
  const byName = new Map(animals.map(x => [x.name, x]));
  const pairs: [string, string][] = [
    ["Hippopotamus", "Lion"], ["Great white shark", "Lion"], ["Gorilla", "Komodo dragon"], ["Lion", "Grizzly bear"],
    ["African bush elephant", "Komodo dragon"], ["Orca", "Great white shark"], ["Tiger", "Polar bear"], ["Rhinoceros", "Saltwater crocodile"], ["Gorilla", "Grizzly bear"], ["Gorilla", "Rhinoceros"],
  ];
  const kinds = new Set<string>();
  let ip = 0;
  for (const [a, b] of pairs) for (const environment of ["land", "shallow_water", "deep_water"] as const) {
    for (const mode of ["forced_fight", "realistic"] as const) {
      const sel: Sel = { a, b, environment, mode };
      const response = await fetch(`${url}/api/fight`, {
        method: "POST",
        // A different client address per request keeps the per-client rate limit out of the way.
        headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${++ip % 250}` },
        body: JSON.stringify({ animalA: a, animalB: b, environment, mode }),
      });
      const where = `${a} vs ${b} ${environment} ${mode}`;
      assert.equal(response.status, 200, where);
      const body = await response.json() as { result: Result; explanation: string | null };
      const red = byName.get(a)!, blue = byName.get(b)!;
      const sentence = engineSentence(body.result, red, blue, sel);
      kinds.add(`${body.result.outcome.kind}/${body.result.deciding_factor}`);
      assert.equal(boutPosterCopy(red, blue, sel, body.result).detail, sentence, where);
      if (body.explanation !== null) {
        // Gated and floor-decided results: the API's own sentence, word for word.
        assert.equal(sentence, body.explanation, where);
      } else if (body.result.outcome.kind === "favored") {
        const size = body.result.factors.find(f => f.name === "Size")!;
        // The grade from the API's own unrounded score, spelled out here on purpose rather than through the helper.
        const margin = Math.abs(body.result.advantage_score!);
        const phrase = margin >= 2.4 ? "clearly favored" : margin >= 1.2 ? "favored" : "narrowly favored";
        assert.equal(sentence, `${body.result.outcome.animal} is ${phrase} on the scored factors. ${size.reason}`, where);
      } else {
        assert.equal(body.result.outcome.kind, "even", where);
        assert.equal(sentence, "Scored factors (body mass, comparable bite force, environment) don't separate these two.", where);
      }
    }
  }
  // The pairs cover each way a poster sentence is built, or this test proves too little.
  for (const kind of ["favored/fighting_ability", "favored/environmental_advantage", "no_contest/null", "no_engagement/behavior"]) {
    assert.ok(kinds.has(kind), `no pair produced ${kind}`);
  }
});
