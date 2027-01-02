import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { textIssues } from "./zod-messages"; // also sets zod 3 issue wording; see the module
import { FightError } from "./errors";
import { issuePath, type FailureCheck } from "./narration-diagnostics";

export type NarrationMessage = { role: "system" | "user"; content: string };

const MessageSchema = z.object({
  content: z.array(z.object({
    type: z.string(), text: z.string().optional(),
    name: z.string().optional(), input: z.unknown().optional(),
  })),
});
const invalidResponse = () => new FightError(
  "INVALID_NARRATION",
  "Narration provider returned invalid JSON, an invalid beat schema, or unsupported evidence.",
  502,
);

const clamp = (value: string) => value.slice(0, 100);

// The values `stop_reason` can have (the SDK's StopReason). Anything else is written as "other".
const STOP_REASONS = new Set([
  "end_turn", "max_tokens", "stop_sequence", "tool_use", "pause_turn", "refusal", "model_context_window_exceeded", "schema_enforcement_failed",
]);
const count = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

/**
 * Token accounting only: never prompt or output text, headers or keys. It is written before the response is
 * validated, so nothing free-form is taken from the response: the model is the configured one, the stop reason
 * is from a fixed set, and the counts are integers.
 */
function usageEntry(message: unknown, requestedModel: string): Record<string, unknown> {
  const record = (value: unknown): Record<string, unknown> =>
    typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  const body = record(message);
  const usage = record(body.usage);
  const entry: Record<string, unknown> = {
    event: "narration_provider_usage",
    model: clamp(requestedModel),
    input_tokens: count(usage.input_tokens),
    output_tokens: count(usage.output_tokens),
    stop_reason: typeof body.stop_reason === "string" ? (STOP_REASONS.has(body.stop_reason) ? body.stop_reason : "other") : null,
  };
  for (const field of ["cache_creation_input_tokens", "cache_read_input_tokens"]) {
    const value = count(usage[field]);
    if (value !== null) entry[field] = value;
  }
  return entry;
}

// The headers a request carries. The SDK merges ANTHROPIC_CUSTOM_HEADERS (and whatever else it is given) into every
// request, so the whole set is rebuilt from values of ours just before the request leaves, and nothing else passes:
// no cookie, proxy credential, trace header or second credential, and no custom value for any of these five.
// The SDK's X-Stainless-* headers (client language, OS, runtime, retry count, timeout) are telemetry, and the API
// needs only the key, the version and the content type, so they are not sent.
/** The API version the SDK (1.25) sends by default; a test compares it with the SDK's own, so an SDK bump that changes it is seen.
 *  Requests with this version have not yet been made against the real API; a single smoke call is still outstanding. */
export const ANTHROPIC_API_VERSION = "2026-10-21";
const USER_AGENT = "animosity-narrator";

/** Only a single call to the forced tool is accepted; free text is not a fallback. */
export function createAnthropicProvider(config: {
  apiKey: string; baseURL: string; model: string; fetch?: typeof fetch;
  tool: Anthropic.Tool;
  onInvalidResponse?: (checks: FailureCheck[], rawModelText: string | null) => void;
  /** Receives one usage record per successful provider call; defaults to a JSON console.info line. */
  logUsage?: (entry: Record<string, unknown>) => void;
}) {
  const logUsage = config.logUsage ?? ((entry) => console.info(JSON.stringify(entry)));
  // Every request goes through here, last (SDK 1.x sends `apiKey` as `Authorization: Bearer <key>` and 0.x sent
  // `X-Api-Key`; the key is in `x-api-key` only). Whatever headers the SDK built are ignored.
  const send = config.fetch;
  const fixedHeadersFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers({
      accept: "application/json", "content-type": "application/json", "user-agent": USER_AGENT,
      "anthropic-version": ANTHROPIC_API_VERSION, "x-api-key": config.apiKey,
    });
    return (send ?? fetch)(url, { ...init, headers });
  }) as typeof fetch;
  const client = new Anthropic({
    // `apiKey` stays set so the SDK never falls back to its credential chain (profiles, config files,
    // ANTHROPIC_AUTH_TOKEN and the other variables it reads).
    apiKey: config.apiKey, baseURL: config.baseURL,
    timeout: 30_000,
    // Only the narrator's single corrective retry is allowed.
    maxRetries: 0,
    fetchOptions: { redirect: "error" },
    // The SDK's own logger writes response bodies (at debug) and request ids (at info) to the console,
    // where the log allowlist (lib/err-serializer.ts) does not see them; ANTHROPIC_LOG would turn it on.
    logLevel: "off",
    // No spans and no trace headers, whatever ANTHROPIC_OPEN_TELEMETRY* or a registered tracer say.
    openTelemetry: false,
    // Otherwise read from ANTHROPIC_WEBHOOK_SIGNING_KEY. Narration receives no webhooks.
    webhookKey: null,
    fetch: fixedHeadersFetch,
  });
  return async (messages: readonly NarrationMessage[]): Promise<Response> => {
    let message: unknown;
    try {
      message = await client.messages.create({
        model: config.model,
        max_tokens: 8192,
        thinking: { type: "disabled" },
        tools: [config.tool],
        tool_choice: { type: "tool", name: config.tool.name, disable_parallel_tool_use: true },
        system: messages.filter(({ role }) => role === "system").map(({ content }) => content).join("\n"),
        messages: messages.filter(({ role }) => role === "user")
          .map(({ content }) => ({ role: "user" as const, content })),
      });
    } catch (error) {
      if (error instanceof SyntaxError) {
        config.onInvalidResponse?.([{ check: "JSON_parse" }], null);
        throw invalidResponse();
      }
      const status = error instanceof Anthropic.APIError ? error.status : undefined;
      throw new FightError("LLM_PROVIDER_FAILURE", status
        ? `Narration provider returned HTTP ${status}.`
        : "Narration provider request failed or timed out.", 502);
    }
    // Logging is observational: it can never affect narration.
    try { logUsage(usageEntry(message, config.model)); } catch { /* no effect */ }
    const parsed = MessageSchema.safeParse(message);
    if (!parsed.success) {
      // Nothing of a malformed envelope is passed on: the provider can echo a credential in any field of it, and
      // these values reach the log, the diagnostic journal, the diagnostic callback and the corrective retry prompt.
      // Only the fixed checks are reported, with no raw text. (The zod issues hold only paths into our own schema
      // and zod's fixed wording.)
      config.onInvalidResponse?.([{
        check: "Zod_schema",
        issues: textIssues(parsed.error.issues).map(({ path, message }) => ({ path: issuePath(path), message })),
      }], null);
      throw invalidResponse();
    }
    const calls = parsed.data.content.filter((block) => block.type === "tool_use");
    const callSchema = z.object({
      type: z.literal("tool_use"), name: z.literal(config.tool.name),
      input: z.record(z.string(), z.unknown()),
    });
    const call = callSchema.safeParse(calls[0]);
    if (calls.length !== 1 || !call.success) {
      config.onInvalidResponse?.([{
        check: "Zod_schema",
        issues: [{ path: ["content"],
          message: "Expected exactly one call to the forced narration tool with an object input." }],
      }], null);
      throw invalidResponse();
    }
    // The boundary. When the response has no usable tool call (above), or its envelope is malformed, no part of it
    // is passed on. When it has exactly one call to the forced tool with an object input, that input is the model's
    // own output and is passed on whole: the narrator validates it, and its validation messages (an unknown key
    // `Unrecognized key(s) in object: '…'`, a bad enum value `received '…'`, a `fact_ids` or `fact_used` string) and
    // the offending text reach the log, the diagnostic journal, the diagnostic callback and the corrective retry,
    // because the retry shows the model its own mistake. Everything else in the response (model, stop_reason, ids,
    // thinking and text blocks) still stays out of all four.
    return Response.json({ choices: [{ message: { content: JSON.stringify(call.data.input) } }] });
  };
}
