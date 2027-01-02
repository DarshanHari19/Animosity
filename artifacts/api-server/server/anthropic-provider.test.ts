import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { ANTHROPIC_API_VERSION, createAnthropicProvider, type NarrationMessage } from "./anthropic-provider";
import { FightError } from "./errors";
import { narrationTool } from "./narration-tool";
import { animals } from "./animals";
import { fixtureResult } from "./test-helpers";

const tool = narrationTool(animals[0]!, animals[1]!, [{ id: "E1", text: "Test-only evidence.", kind: "scored" }],
  fixtureResult({ kind: "favored", animal: animals[0]!.name }));

const messages: NarrationMessage[] = [
  { role: "system", content: "Test-only system instructions." },
  { role: "user", content: "Test-only supplied evidence." },
  { role: "user", content: "Test-only corrective instruction." },
];
function mock(responses: Array<Response | Error>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  return {
    calls,
    provider: createAnthropicProvider({
      apiKey: "test-only-dummy", baseURL: "https://anthropic.test.invalid/proxy",
      model: "claude-haiku-5-5",
      tool,
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        const response = responses.shift();
        if (response instanceof Error) throw response;
        if (!response) throw new Error("Unexpected provider request");
        return response;
      },
    }),
  };
}
const errorCode = (code: string) => (error: unknown) =>
  error instanceof FightError && error.code === code && error.status === 502;

test("Anthropic adapter forces one Haiku narration tool and normalizes only its input", async () => {
  const subject = mock([Response.json({ content: [
    { type: "thinking", thinking: "Not narration." },
    { type: "text", text: "Not a fallback narration." },
    { type: "tool_use", name: tool.name, input: { beats: [] } },
  ] })]);
  const response = await subject.provider(messages);
  assert.deepEqual(await response.json(), { choices: [{ message: { content: '{"beats":[]}' } }] });
  assert.equal(subject.calls.length, 1);
  assert.equal(subject.calls[0]!.url, "https://anthropic.test.invalid/proxy/v1/messages");
  const init = subject.calls[0]!.init!;
  const body = JSON.parse(String(init.body));
  assert.equal(body.model, "claude-haiku-5-5");
  assert.equal(body.max_tokens, 8192);
  assert.deepEqual(body.thinking, { type: "disabled" });
  assert.equal(body.system, messages[0]!.content);
  assert.deepEqual(body.messages, messages.slice(1));
  assert.equal(init.redirect, "error");
  assert.equal(body.response_format, undefined);
  assert.deepEqual(body.tools, [tool]);
  assert.deepEqual(body.tool_choice, {
    type: "tool", name: tool.name, disable_parallel_tool_use: true,
  });
  assert.deepEqual(body.tools[0].input_schema.properties.beats.items.properties.fact_ids.items.enum, ["E1"]);
  assert.equal(body.tools[0].input_schema.properties.beats.items.additionalProperties, false);
  assert.equal(body.tools[0].input_schema.properties.beats.items.properties.animal.type, "string");
  assert.equal(body.tools[0].input_schema.properties.beats.items.properties.action.enum.includes("finish"), false);
  assert.deepEqual(body.tools[0].input_schema.required, ["beats", "climax"]);
  assert.equal(body.tools[0].input_schema.properties.climax.type, "string");
  assert.equal(body.tools[0].input_schema.additionalProperties, false);
  assert.equal(body.tools[0].input_schema.properties.finish, undefined);
});

test("invalid Anthropic envelopes and JSON keep INVALID_NARRATION", async () => {
  for (const response of [
    Response.json({}), Response.json({ content: [] }),
    Response.json({ content: [{ type: "text", text: 0 }] }),
    Response.json({ content: [{ type: "text", text: '{"beats":[]}' }] }),
    Response.json({ content: [{ type: "tool_use", name: "wrong_tool", input: {} }] }),
    Response.json({ content: [
      { type: "tool_use", name: tool.name, input: {} },
      { type: "tool_use", name: tool.name, input: {} },
    ] }),
    new Response("not JSON", { headers: { "Content-Type": "application/json" } }),
  ]) {
    const subject = mock([response]);
    await assert.rejects(subject.provider(messages), errorCode("INVALID_NARRATION"));
    assert.equal(subject.calls.length, 1);
  }
});

test("Anthropic rate limits retain sanitized provider errors without SDK retries", async () => {
  const subject = mock([new Response("private provider details", { status: 429 })]);
  await assert.rejects(subject.provider(messages), (error: unknown) =>
    errorCode("LLM_PROVIDER_FAILURE")(error) && error instanceof Error &&
    error.message === "Narration provider returned HTTP 429.");
  assert.equal(subject.calls.length, 1);
});

test("Anthropic network failures retain sanitized errors without SDK retries", async () => {
  const subject = mock([new Error("sensitive network details")]);
  await assert.rejects(subject.provider(messages), (error: unknown) =>
    errorCode("LLM_PROVIDER_FAILURE")(error) && error instanceof Error &&
    error.message === "Narration provider request failed or timed out.");
  assert.equal(subject.calls.length, 1);
});

// ---------------------------------------------------------------------------------------------
// The SDK reads many ANTHROPIC_* variables and has its own logging and tracing. The provider must
// not let any of them put a credential or provider text where the log allowlist does not see it.
// All synthetic values; no network.
// ---------------------------------------------------------------------------------------------

async function withProcessEnv<T>(values: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  try { return await run(); }
  finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

const okBody = () => Response.json({ content: [{ type: "tool_use", name: tool.name, input: { beats: [] } }] });

test("the SDK's own logging is off: ANTHROPIC_LOG=debug writes nothing to the console, even for a failed response", async () => {
  const written: string[] = [];
  const names = ["debug", "info", "warn", "error", "log"] as const;
  const originals = names.map((name) => console[name]);
  for (const name of names) console[name] = (...args: unknown[]) => { written.push(`${name}: ${args.map(String).join(" ")}`); };
  try {
    await withProcessEnv({ ANTHROPIC_LOG: "debug" }, async () => {
      const failing = mock([new Response(JSON.stringify({
        type: "error", error: { type: "invalid_request_error", message: "echoed credential fakepw-secret-1234" },
        request_id: "req_fakepw",
      }), { status: 400, headers: { "content-type": "application/json", "request-id": "req_fakepw" } })]);
      await assert.rejects(failing.provider(messages), errorCode("LLM_PROVIDER_FAILURE"));
      const failingNetwork = mock([new Error("fakepw-secret-5678")]);
      await assert.rejects(failingNetwork.provider(messages), errorCode("LLM_PROVIDER_FAILURE"));
      const succeeding = mock([okBody()]);
      await succeeding.provider(messages);
    });
  } finally {
    names.forEach((name, index) => { console[name] = originals[index]!; });
  }
  assert.deepEqual(written.filter((line) => /fakepw|req_|x-api-key|authorization/i.test(line)), []);
  assert.deepEqual(written.filter((line) => /anthropic|\[log_/i.test(line)), [], "nothing from the SDK's logger");
});

test("the key is the only credential header, whatever ANTHROPIC_CUSTOM_HEADERS and ANTHROPIC_AUTH_TOKEN say", async () => {
  const custom = [
    "authorization: Bearer fakepw-custom-a", "Authorization: Bearer fakepw-custom-b",
    "x-api-key: fakepw-custom-c", "X-Api-Key: fakepw-custom-d", "X-API-KEY: fakepw-custom-e", "AUTHORIZATION: Bearer fakepw-custom-f",
  ].join("\n");
  await withProcessEnv({ ANTHROPIC_CUSTOM_HEADERS: custom, ANTHROPIC_AUTH_TOKEN: "fakepw-token" }, async () => {
    const subject = mock([okBody()]);
    await subject.provider(messages);
    const headers = new Headers(subject.calls[0]!.init!.headers);
    assert.equal(headers.get("x-api-key"), "test-only-dummy");
    assert.equal(headers.get("authorization"), null);
    const seen = [...headers.entries()].filter(([name]) => /^(x-api-key|authorization|proxy-authorization|cookie)$/i.test(name));
    assert.deepEqual(seen, [["x-api-key", "test-only-dummy"]]);
    assert.doesNotMatch(JSON.stringify([...headers.entries()]), /fakepw/);
  });
});

test("the request pins the API version and the no-redirect option, and sends no trace headers", async () => {
  const subject = mock([okBody()]);
  await subject.provider(messages);
  const init = subject.calls[0]!.init!;
  const headers = new Headers(init.headers);
  assert.equal(headers.get("anthropic-version"), "2026-10-21");
  assert.equal(headers.get("x-api-key"), "test-only-dummy");
  assert.equal(init.redirect, "error");
  assert.equal(headers.get("traceparent"), null);
});

test("OpenTelemetry is off: no span is started, even with a tracer registered globally", async () => {
  const registry = Symbol.for("opentelemetry.js.api.1");
  const holder = globalThis as unknown as Record<symbol, unknown>;
  const saved = holder[registry];
  let started = 0;
  const span = { setAttribute() { return span; }, setAttributes() { return span; }, setStatus() { return span; }, recordException() {}, addEvent() { return span; },
    end() {}, isRecording: () => false, updateName() { return span; }, spanContext: () => ({ traceId: "0".repeat(32), spanId: "0".repeat(16), traceFlags: 1 }) };
  holder[registry] = {
    version: "1.10.0",
    trace: { getTracer: () => ({ startSpan: () => { started++; return span; }, startActiveSpan: () => { started++; } }) },
  };
  try {
    await withProcessEnv({ ANTHROPIC_OPEN_TELEMETRY: "true", ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE: "content" }, async () => {
      const subject = mock([okBody()]);
      await subject.provider(messages);
      await assert.rejects(mock([new Response("{}", { status: 500 })]).provider(messages), errorCode("LLM_PROVIDER_FAILURE"));
    });
  } finally {
    if (saved === undefined) delete holder[registry]; else holder[registry] = saved;
  }
  assert.equal(started, 0);
});

// ---------------------------------------------------------------------------------------------
// The outgoing header set is an allowlist. The SDK merges ANTHROPIC_CUSTOM_HEADERS into every request;
// whatever it holds (a cookie, a proxy credential, trace headers, a different API version) must not leave.
// ---------------------------------------------------------------------------------------------

const SENT_HEADERS = ["accept", "anthropic-version", "content-type", "user-agent", "x-api-key"];

test("ANTHROPIC_CUSTOM_HEADERS: only five headers reach the transport, each with a value of ours", async () => {
  const custom = [
    "Cookie: session=fakepw-cookie", "Proxy-Authorization: Basic fakepw-proxy", "X-Auth-Token: fakepw-token", "traceparent: 00-fakepw-00-01",
    "baggage: fakepw=1", "anthropic-version: 2099-01-01", "Anthropic-Beta: fakepw-beta", "X-Custom-Other: fakepw-other", "Authorization: Bearer fakepw-auth",
    "x-api-key: fakepw-key", "X-Forwarded-For: 203.0.113.9", "Host: fakepw.example", "X-Stainless-Fakepw: fakepw-stainless",
    "User-Agent: fakepw-agent", "Accept: fakepw/accept", "Content-Type: text/fakepw", "X-Stainless-Lang: fakepw-lang", "X-Stainless-Timeout: 99999",
    "X-Stainless-Retry-Count: 77", "X-Stainless-Runtime: fakepw-runtime", "X-Stainless-Package-Version: 0.0.fakepw",
  ].join("\n");
  await withProcessEnv({ ANTHROPIC_CUSTOM_HEADERS: custom, ANTHROPIC_AUTH_TOKEN: "fakepw-auth-token" }, async () => {
    const subject = mock([okBody()]);
    await subject.provider(messages);
    const headers = new Headers(subject.calls[0]!.init!.headers);
    assert.deepEqual([...headers.keys()].sort(), SENT_HEADERS);
    assert.equal(headers.get("accept"), "application/json");
    assert.equal(headers.get("content-type"), "application/json");
    assert.equal(headers.get("user-agent"), "animosity-narrator");
    assert.equal(headers.get("anthropic-version"), "2026-10-21");
    assert.equal(headers.get("x-api-key"), "test-only-dummy");
    assert.doesNotMatch(JSON.stringify([...headers.entries()]), /fakepw|2099|203\.0\.113|99999|77/);
    // The call itself is unchanged.
    assert.equal(subject.calls[0]!.url, "https://anthropic.test.invalid/proxy/v1/messages");
    assert.equal(subject.calls[0]!.init!.redirect, "error");
  });
});

test("the pinned API version is the SDK's own default, so an SDK bump that changes it fails here", async () => {
  let version: string | null = null;
  const client = new Anthropic({ apiKey: "test-only-dummy", baseURL: "https://anthropic.test.invalid", maxRetries: 0, logLevel: "off", openTelemetry: false,
    fetch: async (_url, init) => { version = new Headers(init?.headers).get("anthropic-version"); return okBody(); } });
  await client.messages.create({ model: "m", max_tokens: 1, messages: [{ role: "user", content: "x" }] });
  assert.equal(version, ANTHROPIC_API_VERSION);
  assert.equal(ANTHROPIC_API_VERSION, "2026-10-21");
});

// ---------------------------------------------------------------------------------------------
// The usage log is written before the response is validated, so it takes nothing free-form from it.
// ---------------------------------------------------------------------------------------------

async function usageFrom(response: unknown): Promise<{ lines: string[]; entry: Record<string, unknown> }> {
  const lines: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try {
    const provider = createAnthropicProvider({
      apiKey: "test-only-dummy", baseURL: "https://anthropic.test.invalid", model: "claude-haiku-5-5", tool,
      fetch: async () => Response.json(response),
    });
    await provider(messages);
  } finally { console.info = original; }
  const usageLines = lines.filter((line) => line.includes("narration_provider_usage"));
  assert.equal(usageLines.length, 1);
  return { lines, entry: JSON.parse(usageLines[0]!) as Record<string, unknown> };
}
const call = { type: "tool_use", name: tool.name, input: { beats: [] } };

test("usage log: the model is the configured one, and a credential in the response's model or stop_reason is not logged", async () => {
  const { lines, entry } = await usageFrom({ model: "fakepw-sk-ant-model", stop_reason: "fakepw-sk-ant-stop", usage: { input_tokens: 5, output_tokens: 6 }, content: [call] });
  assert.equal(entry["model"], "claude-haiku-5-5");
  assert.equal(entry["stop_reason"], "other");
  assert.doesNotMatch(lines.join("\n"), /fakepw|sk-ant/);
  for (const stop of ["end_turn", "max_tokens", "stop_sequence", "tool_use", "pause_turn", "refusal", "model_context_window_exceeded", "schema_enforcement_failed"]) {
    assert.equal((await usageFrom({ stop_reason: stop, content: [call] })).entry["stop_reason"], stop, stop);
  }
  assert.equal((await usageFrom({ content: [call] })).entry["stop_reason"], null);
  assert.equal((await usageFrom({ stop_reason: 5, content: [call] })).entry["stop_reason"], null);
});

test("usage log: token counts are non-negative integers, else null or left out", async () => {
  const good = (await usageFrom({ usage: { input_tokens: 10, output_tokens: 0, cache_creation_input_tokens: 3, cache_read_input_tokens: 4 }, content: [call] })).entry;
  assert.deepEqual([good["input_tokens"], good["output_tokens"], good["cache_creation_input_tokens"], good["cache_read_input_tokens"]], [10, 0, 3, 4]);
  for (const bad of [1.5, -1, 1e300, "12", null, {}, Number.MAX_SAFE_INTEGER + 2]) {
    const { entry } = await usageFrom({ usage: { input_tokens: bad, output_tokens: bad, cache_creation_input_tokens: bad, cache_read_input_tokens: bad }, content: [call] });
    assert.equal(entry["input_tokens"], null, String(bad));
    assert.equal(entry["output_tokens"], null, String(bad));
    assert.equal("cache_creation_input_tokens" in entry, false, String(bad));
    assert.equal("cache_read_input_tokens" in entry, false, String(bad));
  }
});

test("ANTHROPIC_CUSTOM_HEADERS that the SDK cannot accept fail the attempt as a provider failure before any request, and leak nothing (a known limit: the attempt's reservation is spent)", async () => {
  // The SDK builds the merged headers itself and throws on these (an empty Authorization leaves it with no credential; a bad name is not a header).
  for (const custom of ["Authorization:", "Authorization: ", "Bad Name: fakepw"]) {
    await withProcessEnv({ ANTHROPIC_CUSTOM_HEADERS: custom }, async () => {
      const subject = mock([okBody()]);
      await assert.rejects(subject.provider(messages), (error: unknown) =>
        errorCode("LLM_PROVIDER_FAILURE")(error) && error instanceof Error && error.message === "Narration provider request failed or timed out.");
      assert.equal(subject.calls.length, 0, JSON.stringify(custom));
    });
  }
  // Other odd values are dropped by the allowlist and the request goes out with the five headers.
  for (const custom of ["X-Thing: fakepw\u0000line", "x-api-key:", "Accept:", "not a header line at all"]) {
    await withProcessEnv({ ANTHROPIC_CUSTOM_HEADERS: custom }, async () => {
      const subject = mock([okBody()]);
      await subject.provider(messages);
      assert.deepEqual([...new Headers(subject.calls[0]!.init!.headers).keys()].sort(), SENT_HEADERS, JSON.stringify(custom));
      assert.equal(new Headers(subject.calls[0]!.init!.headers).get("x-api-key"), "test-only-dummy");
    });
  }
});

test("the request is aborted after 30 seconds, and the SDK does not retry it", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const signals: AbortSignal[] = [];
  const provider = createAnthropicProvider({
    apiKey: "test-only-dummy", baseURL: "https://anthropic.test.invalid", model: "claude-haiku-5-5", tool,
    fetch: (_url, init) => new Promise<Response>((_resolve, reject) => {
      signals.push(init!.signal!);
      init!.signal!.addEventListener("abort", () => reject(new Error("aborted")));
    }),
  });
  const outcome = provider(messages).then(() => "resolved", (error: unknown) => error);
  for (let i = 0; i < 50 && signals.length === 0; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(signals.length, 1);
  t.mock.timers.tick(29_999);
  assert.equal(signals[0]!.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(signals[0]!.aborted, true);
  const error = await outcome;
  assert.ok(errorCode("LLM_PROVIDER_FAILURE")(error));
  assert.equal(signals.length, 1, "no retry");
});
