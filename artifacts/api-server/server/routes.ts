import { Router, json, type IRouter, type RequestHandler } from "express";
import { z } from "zod";
import { GetAnimalsResponse } from "@workspace/api-zod";
import { animals } from "./animals";
import { scoreMatchup } from "./engine";
import { narrateMatchup } from "./narrator";
import { FightInputSchema, resultSchemaFor, fightResponseSchemaFor, beatsSchemaFor, narrationMatchesOutcome, type Animal, type Beat } from "./schemas";
import { FightError } from "./errors";
import { textIssues } from "./zod-messages";
import { clientKey, createClientNarrationBudget, createFightRateLimiter } from "./limits";
import { environmentPhrase, humanWording } from "./wording";
import { BUILD_ID } from "../src/build-id";
import { EVAL_BYPASS_HEADER, narrationCacheKey, type NarrationCache } from "./narration-cache";
import { JevReportSchema, unavailableJevReport, type JevReport } from "./jev-telemetry";
import { evalBypassGranted } from "./eval-gate";
import type { DiagnosticAttempt } from "./narration-diagnostic-store";

type RouterOptions = {
  cache?: NarrationCache; buildId?: string; development?: boolean;
  /** Test injection for EVAL_TOKEN; defaults to the process environment, read per request. */
  evalToken?: string | undefined;
  /** Test injection for the per-client fresh-narration budget; defaults to one per router. */
  clientBudget?: (key: string) => () => void;
};

const narrationErrors = new Set([
  "INVALID_NARRATION", "LLM_PROVIDER_FAILURE", "NARRATION_DAILY_CAP_REACHED",
  "NARRATION_CLIENT_CAP_REACHED",
  "LLM_NOT_CONFIGURED", "LLM_CONFIGURATION", "NARRATION_CAP_CONFIGURATION",
]);

// Injection enables focused boundary tests, never a production fallback.
// JSON only: form-encoded and text/plain bodies are "simple" cross-site requests that skip CORS
// preflight, so they must never reach the narration spend. JSON still reaches validation.
const jsonOnly: RequestHandler = (req, res, next) => {
  if (req.is("json") === false) {
    res.status(415).json({ error: "Content-Type must be application/json.", code: "UNSUPPORTED_MEDIA_TYPE" });
    return;
  }
  next();
};

export function createFightRouter(
  score: typeof scoreMatchup = scoreMatchup,
  narrate: typeof narrateMatchup = narrateMatchup,
  catalog: readonly Animal[] = animals,
  rateLimit = createFightRateLimiter(),
  options: RouterOptions = {},
): IRouter {
  const router = Router();
  const clientBudget = options.clientBudget ?? createClientNarrationBudget();
  router.get("/animals", (_req, res) => {
    // Explicit allowlist boundary: review notes stay on the server even if generated schemas change.
    res.json(GetAnimalsResponse.parse(catalog.map(animal => ({
      ...animal, field_sources: Object.fromEntries(Object.entries(animal.field_sources)
        .map(([field, source]) => [field, { citation: source.citation, tier: source.tier }])),
    }))));
  });
  router.post("/fight", rateLimit, jsonOnly, json({ limit: "16kb" }), async (req, res): Promise<void> => {
    const parsed = FightInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: textIssues(parsed.error.issues).map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`).join("; "),
        code: "INVALID_REQUEST",
      });
      return;
    }
    const { animalA, animalB, environment, mode, encounter } = parsed.data;
    const a = catalog.find((animal) => animal.name === animalA);
    const b = catalog.find((animal) => animal.name === animalB);
    if (!a || !b) {
      res.status(400).json({ error: "Unknown animal selection. Choose names from /api/animals.", code: "UNKNOWN_ANIMAL" });
      return;
    }
    try {
      const output = resultSchemaFor(a, b).safeParse(score(a, b, { environment, mode, encounter }));
      if (!output.success) {
        throw new FightError("INVALID_ENGINE_OUTPUT", "Engine returned an invalid outcome, evidence metadata, or factors.", 502);
      }
      const result = output.data;
      const narrated = result.outcome.kind === "favored" || result.outcome.kind === "even";
      let beats: Beat[] = [];
      let narration_status = narrated ? "available" : "not_required";
      let narration_reason: string | null = null;
      let providerAttempts = 0;
      let releaseClientSlot: (() => void) | undefined;
      let narration_source: "cache" | "model" = "model";
      const buildId = options.buildId ?? BUILD_ID;
      const bypass = evalBypassGranted({
        header: req.get(EVAL_BYPASS_HEADER),
        token: "evalToken" in options ? options.evalToken : process.env.EVAL_TOKEN,
        development: options.development ?? process.env.NODE_ENV === "development",
      });
      const evalDiagnostics: DiagnosticAttempt[] = [];
      let jevReport: JevReport = { status: "not_scored" };
      const cache = bypass ? undefined : options.cache;
      const key = narrationCacheKey(a.name, b.name, environment, mode, buildId);
      if (narrated) {
        try {
          let cached: unknown = null;
          if (cache) {
            try { cached = await cache.get(key); }
            catch { console.warn("Narration cache read failed; generating narration normally."); }
          }
          const validated = beatsSchemaFor(a, b).safeParse(cached);
          if (validated.success && narrationMatchesOutcome(result, validated.data)) {
            beats = validated.data;
            narration_source = "cache";
          } else {
            // Synchronous with the narrate call, so concurrent misses cannot overspend.
            // Eval-bypass requests are exempt here but still count toward the global cap.
            if (!bypass) releaseClientSlot = clientBudget(clientKey(req.ip ?? req.socket.remoteAddress ?? "unknown"));
            beats = beatsSchemaFor(a, b).parse(await narrate(result, a, b, {
              environment, mode, onProviderAttempt: () => { providerAttempts++; },
              ...(bypass ? { onDiagnostic: (record: DiagnosticAttempt) => { evalDiagnostics.push(record); } } : {}),
              ...(bypass ? { onShadowResult: (report: JevReport) => {
                // Never let malformed observational data affect a valid bout.
                const checked = JevReportSchema.safeParse(report);
                jevReport = checked.success ? checked.data : unavailableJevReport();
              } } : {}),
            }));
            narration_source = "model";
          }
          if (!narrationMatchesOutcome(result, beats)) {
            throw new FightError("INVALID_NARRATION", "Narration does not match the engine outcome.", 502);
          }
        } catch (error) {
          // A global-cap refusal before any provider attempt made no model call: refund the client slot.
          if (releaseClientSlot && providerAttempts === 0 && error instanceof FightError &&
            (error.code === "NARRATION_DAILY_CAP_REACHED" || error.code === "NARRATION_CAP_CONFIGURATION")) {
            releaseClientSlot();
          }
          beats = [];
          narration_status = "unavailable";
          narration_source = "model";
          // Never expose provider messages, raw output, or unexpected error details.
          narration_reason = error instanceof FightError && narrationErrors.has(error.code)
            ? error.code : error instanceof z.ZodError || (error instanceof Error && error.name === "ZodError")
              ? "INVALID_NARRATION" : "NARRATION_FAILED";
        }
      }
      let explanation: string | null = null;
      const place = environmentPhrase(environment);
      if (result.outcome.kind === "no_engagement") {
        explanation = result.outcome.animals.length === 2
          ? "In the wild, both animals back off."
          : `In the wild, the ${result.outcome.animals[0]} backs off.`;
      } else if (result.outcome.kind === "indeterminate") {
        explanation = `Neither animal can function ${place}; no numerical factors were scored.`;
      } else if (result.outcome.kind === "no_contest") {
        const unable = [a, b].filter((animal) => animal.environments[environment] === "cannot");
        const names = `${unable.length === 1 ? "a " : ""}${unable.map((animal) => animal.name).join(" and ")}`;
        explanation = `In the wild, ${names} can't function ${place}, so there's no fight.`;
      } else if (result.deciding_factor === "environmental_advantage" && result.outcome.kind === "favored") {
        explanation = `${result.outcome.animal} is favored because the other animal can't function ${place}; Arena counts this environmental disadvantage.`;
      }
      const response = fightResponseSchemaFor(a, b).safeParse({
        result: { ...result, factors: result.factors.map(factor => ({ ...factor, reason: humanWording(factor.reason) })) },
        beats, explanation, narration_status, narration_reason, narration_source,
      });
      if (!response.success) {
        throw new FightError("INVALID_NARRATION", "Response does not match the selected animals and engine outcome.", 502);
      }
      if (cache && narration_status === "available" && narration_source === "model") {
        try { await cache.put(key, buildId, response.data.beats); }
        catch { console.warn("Narration cache write failed; returning the validated model narration."); }
      }
      // Server-owned telemetry for pnpm eval; the UI does not display cache provenance.
      res.setHeader("X-Narration-Attempts", String(providerAttempts));
      // Eval-only extension, present only when the request carried the eval token (or the
      // development-only legacy value). Not part of the public API.
      res.json(bypass ? {
        ...response.data, jev_shadow: jevReport,
        // Omitted when empty: a clean run adds nothing beyond the existing jev_shadow field.
        ...(evalDiagnostics.length ? { eval_diagnostics: evalDiagnostics } : {}),
      } : response.data);
    } catch (error) {
      if (error instanceof FightError) {
        res.status(error.status).json({ error: error.message, code: error.code });
      } else {
        res.status(500).json({ error: "Unexpected matchup processing error.", code: "INTERNAL_ERROR" });
      }
    }
  });
  return router;
}
