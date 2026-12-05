import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import "./zod-messages";
import { animals } from "./animals";
import { createAnthropicProvider } from "./anthropic-provider";
import { scoreMatchup } from "./engine";
import { failedChecks, type FailureCheck } from "./narration-diagnostics";
import { narrationTool, resolveEvidence } from "./narration-tool";
import { narrateMatchup } from "./narrator";
import { JevReportSchema } from "./jev-telemetry";
import { fixtureResult, startFightServer } from "./test-helpers";

// Expected strings are zod 3.25's English messages (zod/v3 locales/en.ts), captured from
// zod 3 on the same inputs. They reach clients, diagnostics and the corrective retry prompt.
const lion = animals.find(a => a.name === "Lion")!;
const tiger = animals.find(a => a.name === "Tiger")!;
const hippo = animals.find(a => a.name === "Hippopotamus")!;
const actions = "'approach' | 'charge' | 'bite' | 'dodge' | 'grapple' | 'retreat'";
const messages = (schema: z.ZodType, input: unknown) => {
  const parsed = schema.safeParse(input);
  assert.equal(parsed.success, false);
  return parsed.error!.issues.map(({ message }) => message);
};

test("zod 3 wording: INVALID_REQUEST error text is unchanged", async t => {
  const server = await startFightServer(t, () => fixtureResult({ kind: "even" }), async () => []);
  const response = await server.post({ animalB: "", environment: "air", x: 1 });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: "animalA: Required; animalB: String must contain at least 1 character(s); " +
      "environment: Invalid enum value. Expected 'land' | 'shallow_water' | 'deep_water', received 'air'; " +
      "request: Unrecognized key(s) in object: 'x'",
    code: "INVALID_REQUEST",
  });
  const notObject = await server.post([]);
  assert.deepEqual(await notObject.json(), { error: "request: Expected object, received array", code: "INVALID_REQUEST" });
});

test("zod 3 wording: narration diagnostics for rejected tool input are unchanged", () => {
  const evidence = [{ id: "E1", text: "Test-only evidence.", kind: "scored" as const }];
  const beat = (overrides: Record<string, unknown> = {}) => ({
    text: "The Lion approaches.", action: "approach", animal: lion.name, fact_ids: ["E1"], ...overrides,
  });
  const checks = (input: unknown): FailureCheck[] => {
    try { resolveEvidence(input, evidence, lion, tiger); } catch (error) { return failedChecks(error, input, ["Test-only evidence."]); }
    return assert.fail("Expected the tool input to be rejected");
  };
  assert.deepEqual(checks({ climax: " ", beats: [beat({ action: "finish" }), beat({ animal: null }), beat({ fact_ids: [] }), beat({ text: "" })] }), [{
    check: "Zod_schema", issues: [
      { path: ["climax"], message: "String must contain at least 1 character(s)" },
      { path: ["beats", 0, "action"], message: `Invalid enum value. Expected ${actions}, received 'finish'` },
      { path: ["beats", 1, "animal"], message: "Expected 'Lion' | 'Tiger', received null" },
      { path: ["beats", 2, "fact_ids"], message: "Array must contain at least 1 element(s)" },
      { path: ["beats", 3, "text"], message: "String must contain at least 1 character(s)" },
    ],
  }]);
  assert.deepEqual(checks({ beats: [beat(), beat(), beat()], finish: { text: "x" } }), [{
    check: "Zod_schema", issues: [
      { path: ["climax"], message: "Required" },
      { path: ["beats"], message: "Array must contain at least 4 element(s)" },
      { path: [], message: "Unrecognized key(s) in object: 'finish'" },
    ],
  }]);
  assert.deepEqual(checks({ climax: "c", beats: [beat({ fact_ids: ["E1", "E1"] }), beat({ animal: "Bear" }), beat({ action: undefined }), beat({ facts_used: ["x"] })] }), [{
    check: "Zod_schema", issues: [
      { path: ["beats", 0, "fact_ids"], message: "Citations must use distinct IDs." },
      { path: ["beats", 1, "animal"], message: "Invalid enum value. Expected 'Lion' | 'Tiger', received 'Bear'" },
      { path: ["beats", 2, "action"], message: "Required" },
      { path: ["beats", 3], message: "Unrecognized key(s) in object: 'facts_used'" },
    ],
  }]);
  // A hand-built ZodError (not an Error subclass in zod 4) still maps to unknown_fact_id.
  assert.deepEqual(checks({ climax: "c", beats: [beat({ fact_ids: ["E9"] }), beat(), beat(), beat()] }), [
    { check: "unknown_fact_id", path: ["beats", 0, "fact_ids", 0], fact_id: "E9" },
  ]);
});

test("zod 3 wording: the corrective retry prompt carries zod 3 messages", async () => {
  const favored = scoreMatchup(hippo, lion, { environment: "land", mode: "forced_fight", encounter: "face_off" });
  const wire = (action: string) => ({
    climax: "The Hippopotamus rams the Lion down until the Lion can't continue.",
    beats: Array.from({ length: 4 }, (_, index) => ({
      text: "The Lion approaches.", action: index === 0 ? action : "approach", animal: lion.name, fact_ids: ["E1"],
    })),
  });
  const prompts: string[] = [];
  await narrateMatchup(favored, hippo, lion, {
    apiKey: "test-only", environment: "land", mode: "forced_fight", reserveProviderCall: () => {},
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      prompts.push(body.messages.at(-1).content);
      const content = JSON.stringify(wire(prompts.length === 1 ? "finish" : "approach"));
      return Response.json({ choices: [{ message: { content } }] });
    },
  });
  assert.equal(prompts.length, 2);
  assert.ok(prompts[1]!.includes(
    `"path":["beats",0,"action"],"message":"Invalid enum value. Expected ${actions}, received 'finish'"`), prompts[1]);
});

test("zod 3 wording: provider envelope diagnostics are unchanged", async () => {
  let checks: FailureCheck[] = [];
  const provider = createAnthropicProvider({
    apiKey: "test-only-dummy", baseURL: "https://anthropic.test.invalid", model: "claude-haiku-5-5",
    tool: narrationTool(lion, tiger, [], fixtureResult({ kind: "favored", animal: lion.name })),
    logUsage: () => {}, onInvalidResponse: (reported) => { checks = reported; },
    fetch: async () => Response.json({ content: [{ type: 1 }, { type: "text", text: 2 }] }),
  });
  await assert.rejects(provider([{ role: "user", content: "Test-only." }]));
  assert.deepEqual(checks, [{ check: "Zod_schema", issues: [
    { path: ["content", 0, "type"], message: "Expected string, received number" },
    { path: ["content", 1, "text"], message: "Expected string, received number" },
  ] }]);
});

test("zod 3 wording: other issue kinds our schemas raise", () => {
  assert.deepEqual(messages(z.number().finite(), Infinity), ["Number must be finite"]);
  assert.deepEqual(messages(z.number(), Number.NaN), ["Expected number, received nan"]);
  assert.deepEqual(messages(z.number().int(), 1.5), ["Expected integer, received float"]);
  assert.deepEqual(messages(z.number().min(0).max(1), -1), ["Number must be greater than or equal to 0"]);
  assert.deepEqual(messages(z.number().min(0).max(1), 2), ["Number must be less than or equal to 1"]);
  assert.deepEqual(messages(z.string().max(3), "abcd"), ["String must contain at most 3 character(s)"]);
  assert.deepEqual(messages(z.array(z.number()).length(12), [1]), ["Array must contain exactly 12 element(s)"]);
  assert.deepEqual(messages(z.array(z.number()).max(1), [1, 2]), ["Array must contain at most 1 element(s)"]);
  assert.deepEqual(messages(z.string().datetime(), "x"), ["Invalid datetime"]);
  assert.deepEqual(messages(z.literal("tool_use"), "text"), ['Invalid literal value, expected "tool_use"']);
  assert.deepEqual(messages(z.enum(["a", "b"]), undefined), ["Required"]);
  assert.deepEqual(messages(z.record(z.string(), z.string()), "x"), ["Expected object, received string"]);
  assert.deepEqual(messages(z.array(z.string()), new Date(0)), ["Expected array, received date"]);
  assert.deepEqual(messages(z.union([z.literal(1), z.literal(null)]).nullable(), 4), ["Invalid input"]);
  assert.deepEqual(messages(JevReportSchema, { status: "nope" }), ["Invalid discriminator value. Expected 'scored' | 'failed' | 'not_scored'"]);
  assert.deepEqual(messages(z.object({}).strict(), { a: 1, b: 2 }), ["Unrecognized key(s) in object: 'a', 'b'"]);
  // Messages a schema sets itself are never replaced.
  assert.deepEqual(messages(z.string().min(1, "Own message."), ""), ["Own message."]);
});

const toolBeat = (overrides: Record<string, unknown> = {}) => ({
  text: "The Lion approaches.", action: "approach", animal: lion.name, fact_ids: ["E1"], ...overrides,
});
const toolChecks = (input: unknown): FailureCheck[] => {
  const evidence = [{ id: "E1", text: "Test-only evidence.", kind: "scored" as const }];
  try { resolveEvidence(input, evidence, lion, tiger); } catch (error) { return failedChecks(error, input, ["Test-only evidence."]); }
  return assert.fail("Expected the tool input to be rejected");
};

test("zod 3 wording: a wrong-type value gets no extra length issue (diagnostics)", () => {
  const four = [toolBeat(), toolBeat(), toolBeat(), toolBeat()];
  assert.deepEqual(toolChecks({ climax: "c", beats: JSON.stringify(four) }), [{
    check: "Zod_schema", issues: [{ path: ["beats"], message: "Expected array, received string" }],
  }]);
  assert.deepEqual(toolChecks({ climax: "c", beats: [toolBeat({ fact_ids: "E1, E2" }), toolBeat(), toolBeat(), toolBeat()] }), [{
    check: "Zod_schema", issues: [{ path: ["beats", 0, "fact_ids"], message: "Expected array, received string" }],
  }]);
  assert.deepEqual(toolChecks({ climax: [], beats: [toolBeat({ text: [] }), toolBeat(), toolBeat(), toolBeat()] }), [{
    check: "Zod_schema", issues: [
      { path: ["climax"], message: "Expected string, received array" },
      { path: ["beats", 0, "text"], message: "Expected string, received array" },
    ],
  }]);
});

test("zod 3 wording: stringified beats reach the retry prompt as one type issue", async () => {
  const favored = scoreMatchup(hippo, lion, { environment: "land", mode: "forced_fight", encounter: "face_off" });
  const beats = Array.from({ length: 4 }, () => toolBeat());
  const climax = "The Hippopotamus rams the Lion down until the Lion can't continue.";
  const prompts: string[] = [];
  await narrateMatchup(favored, hippo, lion, {
    apiKey: "test-only", environment: "land", mode: "forced_fight", reserveProviderCall: () => {},
    fetch: async (_url, init) => {
      prompts.push(JSON.parse(String(init?.body)).messages.at(-1).content);
      const content = JSON.stringify({ climax, beats: prompts.length === 1 ? JSON.stringify(beats) : beats });
      return Response.json({ choices: [{ message: { content } }] });
    },
  });
  assert.equal(prompts.length, 2);
  assert.ok(prompts[1]!.includes(
    `[{"check":"Zod_schema","issues":[{"path":["beats"],"message":"Expected array, received string"}],`), prompts[1]);
  assert.ok(!prompts[1]!.includes("character(s)"), prompts[1]);
});

test("zod 3 wording: a wrong-type field gets no extra length issue (400 and provider envelope)", async t => {
  const server = await startFightServer(t, () => fixtureResult({ kind: "even" }), async () => []);
  const response = await server.post({ animalA: [], animalB: "Tiger" });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "animalA: Expected string, received array", code: "INVALID_REQUEST" });
  let checks: FailureCheck[] = [];
  const provider = createAnthropicProvider({
    apiKey: "test-only-dummy", baseURL: "https://anthropic.test.invalid", model: "claude-haiku-5-5",
    tool: narrationTool(lion, tiger, [], fixtureResult({ kind: "favored", animal: lion.name })),
    logUsage: () => {}, onInvalidResponse: (reported) => { checks = reported; },
    fetch: async () => Response.json({ content: "[]" }),
  });
  await assert.rejects(provider([{ role: "user", content: "Test-only." }]));
  assert.deepEqual(checks, [{ check: "Zod_schema", issues: [{ path: ["content"], message: "Expected array, received string" }] }]);
});

// Accepted difference (see zod-messages.ts): GHSA-mrhx-c7xc-m3w5's fix aborts on an array over
// its .max(), hiding item issues, refines and ancestors' length checks. These pin zod 4's
// output; zod 3 also listed the entries named in each comment. Acceptance is unchanged.
test("zod 4 oversized arrays: only the size issue is reported (pinned accepted difference)", () => {
  // zod 3 also: beats "at least 4 element(s)" and fact_ids "Citations must use distinct IDs."
  assert.deepEqual(toolChecks({ climax: "c", beats: [toolBeat({ fact_ids: ["E1", "E1", "E2", "E3"] }), toolBeat(), toolBeat()] }), [{
    check: "Zod_schema", issues: [{ path: ["beats", 0, "fact_ids"], message: "Array must contain at most 3 element(s)" }],
  }]);
  // zod 3 also: beats.7.action "Invalid enum value. Expected ..., received 'finish'"
  const eight = [...Array.from({ length: 7 }, () => toolBeat()), toolBeat({ action: "finish" })];
  assert.deepEqual(toolChecks({ climax: "c", beats: eight }), [{
    check: "Zod_schema", issues: [{ path: ["beats"], message: "Array must contain at most 7 element(s)" }],
  }]);
});

test("routes: a hand-built ZodError from narration is INVALID_NARRATION, not NARRATION_FAILED", async t => {
  const handBuilt = new z.ZodError([{ code: "custom", path: ["beats"], message: "Test-only issue." }]);
  assert.equal(handBuilt instanceof Error, false); // zod 4: only errors thrown by .parse extend Error
  const server = await startFightServer(t, () => fixtureResult({ kind: "favored", animal: lion.name }),
    async () => { throw handBuilt; });
  const response = await server.post({ animalA: lion.name, animalB: tiger.name });
  assert.equal(response.status, 200);
  const body = await response.json() as { narration_status: string; narration_reason: string };
  assert.equal(body.narration_status, "unavailable");
  assert.equal(body.narration_reason, "INVALID_NARRATION");
});
