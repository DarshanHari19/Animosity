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

/** Token accounting only: never prompt or output text, headers or keys. */
function usageEntry(message: unknown, requestedModel: string): Record<string, unknown> {
  const record = (value: unknown): Record<string, unknown> =>
    typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  const body = record(message);
  const usage = record(body.usage);
  const entry: Record<string, unknown> = {
    event: "narration_provider_usage",
    model: clamp(typeof body.model === "string" ? body.model : requestedModel),
    input_tokens: typeof usage.input_tokens === "number" ? usage.input_tokens : null,
    output_tokens: typeof usage.output_tokens === "number" ? usage.output_tokens : null,
    stop_reason: typeof body.stop_reason === "string" ? clamp(body.stop_reason) : null,
  };
  for (const field of ["cache_creation_input_tokens", "cache_read_input_tokens"]) {
    if (typeof usage[field] === "number") entry[field] = usage[field];
  }
  return entry;
}

/** Only a single call to the forced tool is accepted; free text is not a fallback. */
export function createAnthropicProvider(config: {
  apiKey: string; baseURL: string; model: string; fetch?: typeof fetch;
  tool: Anthropic.Tool;
  onInvalidResponse?: (checks: FailureCheck[], rawModelText: string | null) => void;
  /** Receives one usage record per successful provider call; defaults to a JSON console.info line. */
  logUsage?: (entry: Record<string, unknown>) => void;
}) {
  const logUsage = config.logUsage ?? ((entry) => console.info(JSON.stringify(entry)));
  const client = new Anthropic({
    apiKey: config.apiKey, baseURL: config.baseURL,
    // `apiKey` stays set so the SDK never falls back to its credential chain (profiles, config files,
    // ANTHROPIC_AUTH_TOKEN and the other variables it reads). The header it is sent in is set per request, below.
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
    ...(config.fetch ? { fetch: config.fetch } : {}),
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
      }, {
        // SDK 1.x sends `apiKey` as `Authorization: Bearer <key>`; 0.x sent `X-Api-Key`. The key goes
        // in the header it was always sent in, and only there. These are per-request options, which
        // the SDK applies last: a header from ANTHROPIC_CUSTOM_HEADERS (merged into the client's
        // defaults, in any casing and any number of duplicates) cannot replace the key or add a second credential.
        headers: { "x-api-key": config.apiKey, authorization: null },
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
      // A malformed provider envelope may still contain usable raw text for
      // diagnostics. Do not log headers, credentials, or SDK error objects.
      const blocks: unknown[] = typeof message === "object" && message !== null &&
        "content" in message && Array.isArray(message.content) ? message.content : [];
      const text = blocks.flatMap((block) =>
        typeof block === "object" && block !== null && "text" in block &&
        typeof block.text === "string" ? [block.text] : []).join("");
      config.onInvalidResponse?.([{
        check: "Zod_schema",
        issues: textIssues(parsed.error.issues).map(({ path, message }) => ({ path: issuePath(path), message })),
      }], text || null);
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
      }], JSON.stringify(message));
      throw invalidResponse();
    }
    return Response.json({ choices: [{ message: { content: JSON.stringify(call.data.input) } }] });
  };
}
