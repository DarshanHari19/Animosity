import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { logger } from "../src/lib/logger";
import { animals } from "./animals";
import { narrateMatchup } from "./narrator";
import { NARRATION_TOOL_NAME } from "./narration-tool";
import { diagnosticFile, diagnosticOffset } from "./narration-diagnostic-store";
import { fixtureResult } from "./test-helpers";

// A provider can echo a credential back in a 200 response. If the response is not a usable tool call, none of it
// may reach the four places a failed attempt is reported (the Pino warning, the diagnostic journal, the diagnostic
// callback) or be sent back to the provider in the corrective retry. Synthetic values only; no network.

const SECRET = "fakepw-sk-ant-reflected-1234";
const [a, b] = [animals[0]!, animals[1]!];
const result = fixtureResult({ kind: "favored", animal: a.name });
const toolUse = (input: unknown, extra: Record<string, unknown> = {}) => ({ type: "tool_use", id: "toolu_x", name: NARRATION_TOOL_NAME, input, ...extra });

async function attempt(reply: unknown) {
  const requests: string[] = [];
  const warned: unknown[][] = [];
  const records: unknown[] = [];
  const original = { fetch: globalThis.fetch, warn: logger.warn };
  const offset = diagnosticOffset();
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    requests.push(String(init?.body));
    return Response.json(reply);
  }) as typeof fetch;
  logger.warn = ((...args: unknown[]) => { warned.push(args); }) as typeof logger.warn;
  let error: unknown;
  try {
    await narrateMatchup(result, a, b, {
      apiKey: "test-only-dummy", reserveProviderCall: () => {}, onDiagnostic: (record) => records.push(record),
    });
  } catch (caught) { error = caught; }
  finally { globalThis.fetch = original.fetch; logger.warn = original.warn; }
  // The journal as written to the file (readDiagnostics would strip fields its schema does not name).
  const journal = fs.existsSync(diagnosticFile) ? fs.readFileSync(diagnosticFile).subarray(offset).toString("utf8") : "";
  return { requests, warned, records, journal, error };
}

const envelope = (content: unknown) => ({
  id: "msg_fakepw", type: "message", role: "assistant", model: SECRET, stop_reason: SECRET, stop_sequence: SECRET,
  usage: { input_tokens: 1, output_tokens: 1 }, content,
});

test("an invalid provider response is reported from fixed checks only: a reflected credential reaches no log, journal, callback or retry request", async () => {
  const cases: Record<string, unknown> = {
    "no content": envelope([]),
    "no tool call, a text block": envelope([{ type: "text", text: "ok" }]),
    "another tool": envelope([toolUse({}, { name: SECRET })]),
    "two tool calls": envelope([toolUse({ a: SECRET }), toolUse({ b: SECRET })]),
    "a tool input that is not an object": envelope([toolUse(SECRET)]),
    "a malformed envelope with text": envelope([{ type: 5, text: SECRET }]),
    "a malformed envelope, content not an array": { ...envelope([]), content: SECRET },
  };
  for (const [name, reply] of Object.entries(cases)) {
    const run = await attempt(reply);
    assert.equal(run.requests.length, 2, `${name}: one corrective retry`);
    assert.ok(run.error instanceof Error, name);
    const everywhere = JSON.stringify([run.requests, run.warned, run.records, run.journal]);
    assert.doesNotMatch(everywhere, /fakepw|sk-ant/, name);
    assert.equal(run.warned.length, 2, `${name}: a warning per attempt`);
    for (const [fields] of run.warned as Array<[Record<string, unknown>]>) assert.equal(fields["raw_model_text"], null, name);
    for (const record of run.records as Array<{ checks: Array<{ check: string; text?: string }> }>) {
      assert.equal(record.checks.length > 0, true, name);
      for (const check of record.checks) assert.equal(check.text, undefined, name);
    }
  }
});

// The boundary: a correctly named tool call with an object input is the model's own output. Its strings reach the
// log, the journal, the callback and the retry through the validation messages (unknown keys, bad enum values, fact ids),
// because the corrective retry shows the model its own mistake. Nothing else in the response does.
const destinations = (run: Awaited<ReturnType<typeof attempt>>) =>
  ({ requests: run.requests, warned: run.warned, records: run.records, journal: run.journal });

test("a single tool call whose input fails the narration checks is reported with the model's own text, and the retry quotes it; the rest of the response is not", async () => {
  const run = await attempt(envelope([
    { type: "thinking", thinking: SECRET, signature: SECRET },
    toolUse({ beats: "MODELTEXT-own-words", climax: "MODELTEXT-own-climax" }, { id: SECRET }),
  ]));
  assert.equal(run.requests.length, 2);
  assert.match(run.journal, /MODELTEXT/);
  assert.match(JSON.stringify(run.records), /MODELTEXT/);
  assert.match(run.requests[1]!, /MODELTEXT/);
  assert.match(JSON.stringify(run.warned), /MODELTEXT/);
  // A credential in the model, stop_reason, ids and the thinking block is in none of the four, with the input text present.
  assert.doesNotMatch(JSON.stringify(destinations(run)), /fakepw|sk-ant/);
});

test("the boundary: strings of a tool call's own input (an unknown key, a bad enum value) do reach the diagnostics and the retry", async () => {
  const beat = (animal: string) => ({ text: "The Lion circles.", action: "approach", animal, fact_ids: ["E1"] });
  const run = await attempt(envelope([toolUse({
    beats: [beat("MARKER-bad-animal"), beat(a.name), beat(a.name), beat(a.name)], climax: "The Lion drives the bear off.", "MARKER-unknown-key": 1,
  })]));
  assert.equal(run.requests.length, 2);
  for (const marker of [/MARKER-bad-animal/, /MARKER-unknown-key/]) {
    assert.match(run.journal, marker, "the journal");
    assert.match(JSON.stringify(run.records), marker, "the callback");
    assert.match(JSON.stringify(run.warned), marker, "the log");
    assert.match(run.requests[1]!, marker, "the retry");
    assert.doesNotMatch(run.requests[0]!, marker, "the first request is ours");
  }
  // The surrounding envelope stays out.
  assert.doesNotMatch(JSON.stringify(destinations(run)), /fakepw|sk-ant/);
});
