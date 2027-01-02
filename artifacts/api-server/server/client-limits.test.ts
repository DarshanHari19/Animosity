import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import express from "express";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import {
  clientKey, createClientNarrationBudget, createFightRateLimiter, parseNarrationClientCap,
} from "./limits";
import { createFightRouter } from "./routes";
import { narrateMatchup } from "./narrator";
import { createNarrationDailyCap } from "./limits";
import { createAnthropicProvider, type NarrationMessage } from "./anthropic-provider";
import { narrationTool } from "./narration-tool";
import { FightError } from "./errors";
import { EVAL_BYPASS_HEADER, type NarrationCache } from "./narration-cache";
import { animals } from "./animals";
import { fixtureBeats, fixtureResult } from "./test-helpers";

const a = animals[0]!;
const b = animals[1]!;
const input = { animalA: a.name, animalB: b.name };
const favored = fixtureResult({ kind: "favored", animal: a.name });
const hasCode = (code: string) => (error: unknown) =>
  error instanceof FightError && error.code === code;

test("clientKey keeps IPv4, unwraps IPv4-mapped IPv6, and groups IPv6 by /64", () => {
  assert.equal(clientKey("203.0.113.7"), "203.0.113.7");
  for (const mapped of ["::ffff:203.0.113.7", "::FFFF:cb00:7107", "0:0:0:0:0:ffff:203.0.113.7"]) {
    assert.equal(clientKey(mapped), "203.0.113.7");
  }
  const key = clientKey("2001:db8:1:2:3:4:5:6");
  assert.equal(key, "2001:db8:1:2::/64");
  for (const same of [
    "2001:db8:1:2::1", "2001:0DB8:0001:0002:ffff:ffff:ffff:ffff", "2001:db8:1:2::", "2001:db8:1:2::1%eth0",
    "2001:db8:1:2:0:0:0:1", "2001:db8:1:2:3:4:1.2.3.4",
  ]) assert.equal(clientKey(same), key, same);
  assert.notEqual(clientKey("2001:db8:1:3::1"), key);
  assert.equal(clientKey("::1"), "0:0:0:0::/64");
  assert.equal(clientKey("::"), "0:0:0:0::/64");
  assert.equal(clientKey("2001:db8::5"), "2001:db8:0:0::/64");
  assert.equal(clientKey("::2"), clientKey("::3"));
  // A non-mapped address with a zero prefix is not misread as IPv4.
  assert.equal(clientKey("::1:2:3:4"), "0:0:0:0::/64");
});

test("clientKey returns unparseable input unchanged", () => {
  for (const raw of ["unknown", "", "not-an-ip", "1.2.3", "2001:db8:::1", "1.2.3.4.5", "[::1]"]) {
    assert.equal(clientKey(raw), raw);
  }
});

async function server(t: TestContext, options: Parameters<typeof createFightRouter>[4], now: () => number = Date.now) {
  const app = express();
  app.set("trust proxy", 1);
  app.use("/api", createFightRouter(() => favored, async () => fixtureBeats(a, a.name),
    animals, createFightRateLimiter(now), options));
  const listener = app.listen(0, "127.0.0.1");
  await once(listener, "listening");
  t.after(async () => {
    listener.closeAllConnections();
    await new Promise<void>((resolve) => listener.close(() => resolve()));
  });
  const base = `http://127.0.0.1:${(listener.address() as AddressInfo).port}/api`;
  return {
    post: (ip = "198.51.100.1", headers: Record<string, string> = {}, body: unknown = input) =>
      fetch(`${base}/fight`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, ...headers },
        body: JSON.stringify(body),
      }),
  };
}
type Body = { narration_status: string; narration_reason: string | null; narration_source: string; beats: unknown[] };

test("per-minute limiter groups IPv6 /64 and IPv4-mapped addresses with their plain forms", async (t) => {
  const api = await server(t, { clientBudget: () => () => {} });
  for (let n = 0; n < 10; n++) assert.equal((await api.post(`2001:db8:9:9::${n + 1}`)).status, 200);
  assert.equal((await api.post("2001:db8:9:9:ffff::1")).status, 429);
  assert.equal((await api.post("2001:db8:9:a::1")).status, 200);
  for (let n = 0; n < 5; n++) assert.equal((await api.post("203.0.113.9")).status, 200);
  for (let n = 0; n < 5; n++) assert.equal((await api.post("::ffff:203.0.113.9")).status, 200);
  assert.equal((await api.post("203.0.113.9")).status, 429);
});

test("client budget: limit per client, shared across /64, other clients unaffected, zero blocks everything", () => {
  const reserve = createClientNarrationBudget(2);
  reserve("a"); reserve("a");
  assert.throws(() => reserve("a"), hasCode("NARRATION_CLIENT_CAP_REACHED"));
  reserve("b");
  const none = createClientNarrationBudget(0);
  assert.throws(() => none("a"), (error: unknown) =>
    hasCode("NARRATION_CLIENT_CAP_REACHED")(error) && (error as FightError).status === 429);
});

test("client budget resets at midnight UTC", () => {
  let now = Date.UTC(2026, 9, 21, 23, 59, 59);
  const reserve = createClientNarrationBudget(1, () => now);
  reserve("a");
  assert.throws(() => reserve("a"), hasCode("NARRATION_CLIENT_CAP_REACHED"));
  now += 1000;
  reserve("a");
  assert.throws(() => reserve("a"), hasCode("NARRATION_CLIENT_CAP_REACHED"));
});

test("client budget bounds memory by refusing new keys, keeping known keys, and clearing at rollover", () => {
  let now = Date.UTC(2026, 9, 21, 12);
  const reserve = createClientNarrationBudget(2, () => now, 2);
  reserve("a"); reserve("b");
  assert.throws(() => reserve("c"), hasCode("NARRATION_CLIENT_CAP_REACHED"));
  reserve("a");
  assert.throws(() => reserve("a"), hasCode("NARRATION_CLIENT_CAP_REACHED"));
  now = Date.UTC(2026, 9, 22);
  reserve("c");
});

test("client budget configuration is parsed like the daily cap", () => {
  assert.equal(parseNarrationClientCap(undefined), 20);
  assert.equal(parseNarrationClientCap("0"), 0);
  assert.equal(parseNarrationClientCap("5"), 5);
  for (const value of ["", "-1", "1.5", "NaN", "abc", "9007199254740992"]) {
    assert.throws(() => parseNarrationClientCap(value), hasCode("NARRATION_CAP_CONFIGURATION"));
  }
  const previous = process.env.NARRATION_PER_CLIENT_DAILY_CAP;
  process.env.NARRATION_PER_CLIENT_DAILY_CAP = "oops";
  try { assert.throws(() => createClientNarrationBudget()("a"), hasCode("NARRATION_CAP_CONFIGURATION")); }
  finally {
    if (previous === undefined) delete process.env.NARRATION_PER_CLIENT_DAILY_CAP;
    else process.env.NARRATION_PER_CLIENT_DAILY_CAP = previous;
  }
});

test("route: client cap returns the verdict with narration unavailable and never calls the narrator", async (t) => {
  let narrations = 0;
  const app = express();
  app.set("trust proxy", 1);
  app.use("/api", createFightRouter(() => favored, async () => { narrations++; return fixtureBeats(a, a.name); },
    animals, createFightRateLimiter(), { clientBudget: createClientNarrationBudget(2) }));
  const listener = app.listen(0, "127.0.0.1");
  await once(listener, "listening");
  t.after(async () => { listener.closeAllConnections(); await new Promise<void>((r) => listener.close(() => r())); });
  const url = `http://127.0.0.1:${(listener.address() as AddressInfo).port}/api/fight`;
  const post = async (ip: string) => {
    const response = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
      body: JSON.stringify(input),
    });
    assert.equal(response.status, 200);
    return await response.json() as Body & { result: unknown };
  };
  assert.equal((await post("2001:db8:5:5::1")).narration_status, "available");
  assert.equal((await post("2001:db8:5:5::2")).narration_status, "available");
  const blocked = await post("2001:db8:5:5::3");
  assert.equal(blocked.narration_status, "unavailable");
  assert.equal(blocked.narration_reason, "NARRATION_CLIENT_CAP_REACHED");
  assert.deepEqual(blocked.beats, []);
  assert.deepEqual(blocked.result, favored);
  assert.equal(narrations, 2);
  assert.equal((await post("198.51.100.77")).narration_status, "available");
});

test("route: cache hits are never blocked or counted", async (t) => {
  const beats = fixtureBeats(a, a.name);
  const cache: NarrationCache = { get: async () => beats, put: async () => { assert.fail("no put on hit"); } };
  const api = await server(t, { cache, clientBudget: createClientNarrationBudget(0) });
  for (let n = 0; n < 3; n++) {
    const body = await (await api.post()).json() as Body;
    assert.equal(body.narration_status, "available");
    assert.equal(body.narration_source, "cache");
  }
});

test("route: granted eval bypass is exempt, wrong token is not", async (t) => {
  const token = "x".repeat(40);
  const api = await server(t, { evalToken: token, clientBudget: createClientNarrationBudget(0) });
  const good = await (await api.post("198.51.100.1", { [EVAL_BYPASS_HEADER]: token })).json() as Body;
  assert.equal(good.narration_status, "available");
  const bad = await (await api.post("198.51.100.1", { [EVAL_BYPASS_HEADER]: "wrong" })).json() as Body;
  assert.equal(bad.narration_reason, "NARRATION_CLIENT_CAP_REACHED");
});

test("route: concurrent misses cannot overspend a client's budget", async (t) => {
  const api = await server(t, { clientBudget: createClientNarrationBudget(3) });
  const bodies = await Promise.all(Array.from({ length: 8 }, async () =>
    await (await api.post()).json() as Body));
  assert.equal(bodies.filter(({ narration_status }) => narration_status === "available").length, 3);
  assert.equal(bodies.filter(({ narration_reason }) => narration_reason === "NARRATION_CLIENT_CAP_REACHED").length, 5);
});

test("route: an invalid per-client configuration surfaces as NARRATION_CAP_CONFIGURATION with the verdict intact", async (t) => {
  const previous = process.env.NARRATION_PER_CLIENT_DAILY_CAP;
  process.env.NARRATION_PER_CLIENT_DAILY_CAP = "bad";
  t.after(() => {
    if (previous === undefined) delete process.env.NARRATION_PER_CLIENT_DAILY_CAP;
    else process.env.NARRATION_PER_CLIENT_DAILY_CAP = previous;
  });
  const api = await server(t, {});
  const body = await (await api.post()).json() as Body;
  assert.equal(body.narration_reason, "NARRATION_CAP_CONFIGURATION");
});

test("provider usage log carries token counts and stop reason, and nothing else", async () => {
  const tool = narrationTool(a, b, [{ id: "E1", text: "Test-only evidence.", kind: "scored" }], favored);
  const messages: NarrationMessage[] = [
    { role: "system", content: "SECRET-SYSTEM-TEXT" }, { role: "user", content: "SECRET-USER-TEXT" },
  ];
  const logs: Array<Record<string, unknown>> = [];
  const provider = createAnthropicProvider({
    apiKey: "sk-test-only-dummy", baseURL: "https://anthropic.test.invalid", model: "claude-haiku-5-5", tool,
    logUsage: (entry) => logs.push(entry),
    fetch: async () => Response.json({
      model: "claude-haiku-5-5", stop_reason: "tool_use",
      usage: { input_tokens: 123, output_tokens: 45, cache_read_input_tokens: 6, cache_creation_input_tokens: 7 },
      content: [{ type: "tool_use", name: tool.name, input: { beats: [], climax: "OUTPUT-TEXT" } }],
    }),
  });
  await provider(messages);
  assert.deepEqual(logs, [{
    event: "narration_provider_usage", model: "claude-haiku-5-5", input_tokens: 123, output_tokens: 45,
    stop_reason: "tool_use", cache_creation_input_tokens: 7, cache_read_input_tokens: 6,
  }]);
  const serialized = JSON.stringify(logs);
  for (const secret of ["SECRET", "OUTPUT-TEXT", "sk-test"]) assert.equal(serialized.includes(secret), false);
});

test("provider usage log is skipped on provider failure and tolerates a missing usage object", async () => {
  const tool = narrationTool(a, b, [{ id: "E1", text: "Test-only evidence.", kind: "scored" }], favored);
  const logs: Array<Record<string, unknown>> = [];
  const make = (reply: () => Response) => createAnthropicProvider({
    apiKey: "sk-test-only-dummy", baseURL: "https://anthropic.test.invalid", model: "claude-haiku-5-5", tool,
    logUsage: (entry) => logs.push(entry), fetch: async () => reply(),
  });
  await assert.rejects(make(() => new Response("x", { status: 500 }))([{ role: "user", content: "x" }]));
  assert.equal(logs.length, 0);
  await make(() => Response.json({ content: [{ type: "tool_use", name: tool.name, input: {} }] }))(
    [{ role: "user", content: "x" }]);
  assert.deepEqual(logs, [{
    event: "narration_provider_usage", model: "claude-haiku-5-5", input_tokens: null, output_tokens: null, stop_reason: null,
  }]);
});

// Real narrator behind the router, with an injected transport and global cap.
async function narratingServer(t: TestContext, reserveProviderCall: () => void, reply: () => Response,
  clientBudget: (key: string) => () => void) {
  let calls = 0;
  const app = express();
  app.set("trust proxy", 1);
  app.use("/api", createFightRouter(() => favored, (output, first, second, opts) => narrateMatchup(output, first, second, {
    ...opts, apiKey: "test-only-dummy", reserveProviderCall,
    fetch: (async () => { calls++; return reply(); }) as typeof fetch,
  }), animals, createFightRateLimiter(() => 0), { clientBudget }));
  const listener = app.listen(0, "127.0.0.1");
  await once(listener, "listening");
  t.after(async () => { listener.closeAllConnections(); await new Promise<void>((r) => listener.close(() => r())); });
  const url = `http://127.0.0.1:${(listener.address() as AddressInfo).port}/api/fight`;
  return {
    get calls() { return calls; },
    reason: async (ip: string) => (await (await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
      body: JSON.stringify(input),
    })).json() as Body).narration_reason,
  };
}

test("budget release refunds the slot, drops zero-count keys, is idempotent, and ignores a rolled-over day", () => {
  let now = Date.UTC(2026, 9, 21, 12);
  const reserve = createClientNarrationBudget(2, () => now, 1);
  const release = reserve("a");
  release(); release();
  // The refunded key no longer occupies the single map slot, and its count is back to zero.
  reserve("b")();
  reserve("a"); reserve("a");
  assert.throws(() => reserve("a"), hasCode("NARRATION_CLIENT_CAP_REACHED"));
  const stale = createClientNarrationBudget(1, () => now);
  const releaseStale = stale("c");
  now = Date.UTC(2026, 9, 22);
  releaseStale();
  stale("c");
  assert.throws(() => stale("c"), hasCode("NARRATION_CLIENT_CAP_REACHED"));
});

test("route: global cap refusal before any provider call refunds the client slot and never grows the map", async (t) => {
  const api = await narratingServer(t, createNarrationDailyCap(0), () => assert.fail("no provider call"),
    createClientNarrationBudget(1, Date.now, 1));
  for (const ip of ["198.51.100.1", "198.51.100.1", "198.51.100.2", "198.51.100.3"]) {
    assert.equal(await api.reason(ip), "NARRATION_DAILY_CAP_REACHED");
  }
  assert.equal(api.calls, 0);
});

test("route: configuration failure before any provider call also refunds", async (t) => {
  const failing = () => { throw new FightError("NARRATION_CAP_CONFIGURATION", "bad", 503); };
  const api = await narratingServer(t, failing, () => assert.fail("no provider call"), createClientNarrationBudget(1));
  for (let n = 0; n < 3; n++) assert.equal(await api.reason("198.51.100.1"), "NARRATION_CAP_CONFIGURATION");
});

test("route: a validation failure after real provider attempts still spends the client slot", async (t) => {
  const api = await narratingServer(t, createNarrationDailyCap(10),
    () => Response.json({ choices: [{ message: { content: "not JSON" } }] }), createClientNarrationBudget(1));
  assert.equal(await api.reason("198.51.100.1"), "INVALID_NARRATION");
  assert.equal(api.calls, 2);
  assert.equal(await api.reason("198.51.100.1"), "NARRATION_CLIENT_CAP_REACHED");
  assert.equal(api.calls, 2);
});

test("provider usage log drops non-numeric tokens, logs the configured model and a fixed stop reason, and survives a throwing logger", async () => {
  const tool = narrationTool(a, b, [{ id: "E1", text: "Test-only evidence.", kind: "scored" }], favored);
  const reply = () => Response.json({
    model: "m".repeat(500), stop_reason: "s".repeat(500), usage: { input_tokens: "12", output_tokens: { x: 1 } },
    content: [{ type: "tool_use", name: tool.name, input: { beats: [] } }],
  });
  const logs: Array<Record<string, unknown>> = [];
  const make = (logUsage: (entry: Record<string, unknown>) => void) => createAnthropicProvider({
    apiKey: "sk-test-only-dummy", baseURL: "https://anthropic.test.invalid", model: "claude-haiku-5-5", tool,
    logUsage, fetch: async () => reply(),
  });
  await make((entry) => logs.push(entry))([{ role: "user", content: "x" }]);
  assert.deepEqual(logs[0], {
    event: "narration_provider_usage", model: "claude-haiku-5-5", input_tokens: null, output_tokens: null,
    stop_reason: "other",
  });
  const response = await make(() => { throw new Error("log sink down"); })([{ role: "user", content: "x" }]);
  assert.equal(response.ok, true);
});
