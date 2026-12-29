import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Animal, FightResponse } from "@workspace/api-client-react";
import { ArcadeBand } from "./arcade-band";
import { TaleOfTheTape } from "./tale-of-the-tape";
import { MathDrawer } from "./math-drawer";
import { explain } from "@/lib/explanations";
import { dailyShareTitle, fightTitle, shareFightUrl } from "@/lib/site-metadata";
import { dailyShareUrl } from "@/lib/daily";
import { favoredPhrase } from "../../../../api-server/server/verdict-grade";
import {
  buildSources, callLabel, ENVIRONMENTS, MODE_COPY, MODES, scoreCall, splitFinish, type Call, ENCOUNTER_LABEL, EVIDENCE_LABEL, findFactor, NARRATION_REASON, outcomeTitle, TERRAINS, type Selection,
} from "@/lib/arena";

function verdictSentence(response: FightResponse, red: Animal, blue: Animal, sel: Selection): string | null {
  if (response.explanation) return response.explanation;
  const { outcome, deciding_factor } = response.result;
  if (outcome.kind === "even") return "Scored factors (body mass, comparable bite force, environment) don't separate these two.";
  if (outcome.kind !== "favored") return null;
  if (deciding_factor === "environmental_advantage") {
    const other = outcome.animal === red.name ? blue.name : red.name;
    return `${outcome.animal} is favored: ${other} can't fight ${TERRAINS[sel.environment].short.toLowerCase()}.`;
  }
  const size = findFactor(response.result, "Size");
  return `${outcome.animal} is ${favoredPhrase(response.result)} on the scored factors.${size ? ` ${size.reason}` : ""}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function VerdictStage({ sel, red, blue, response, call, daily = null, streak = null, onSwap, onNew }: {
  sel: Selection; red: Animal; blue: Animal; response: FightResponse; call: Call | null;
  /** A daily bout shares its own spoiler-free link and shows the quiet device-only streak. */
  daily?: { n: number } | null; streak?: { streak: number; right: number } | null;
  onSwap: (next: Selection) => void; onNew: () => void;
}) {
  const [mathOpen, setMathOpen] = useState(false);
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  const result = response.result;
  const finish = [...response.beats].reverse().find((b) => b.action === "finish")?.text ?? null;
  const split = finish ? splitFinish(finish, result.outcome, favoredPhrase(result)) : { climax: null, verdict: null };
  const climax = split.climax;
  const sentence = split.verdict ?? verdictSentence(response, red, blue, sel);
  const sources = buildSources(response, red, blue);
  const score = scoreCall(call, result.outcome, sel);
  const plain = explain(result, sel, red, blue);
  const otherMode = MODES.find((m) => m !== sel.mode)!;

  async function share() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    const origin = window.location.origin, base = import.meta.env.BASE_URL;
    const url = daily ? dailyShareUrl(daily.n, origin, base) : shareFightUrl(sel, origin, base);
    // A daily's title never names a result.
    const title = daily ? dailyShareTitle(sel.a, sel.b, sel.environment) : fightTitle(sel);
    // The native sheet is for phones and tablets; desktop browsers that have one still copy the link.
    const touch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    if (touch && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        setCopied("idle");
        return;
      } catch (error) {
        // Closing the sheet is a choice, not a failure; anything else falls back to copying.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(url);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    timer.current = window.setTimeout(() => setCopied("idle"), 2600);
  }

  const chips: ReactNode[] = [
    EVIDENCE_LABEL[result.evidence_quality], ENCOUNTER_LABEL[result.encounter_label], "Assumes adult males",
  ].map((c) => <span key={c} className="chip" data-testid="chip-verdict">{c}</span>);

  return (
    <div className="page" data-testid="stage-verdict">
      <ArcadeBand height={90} />
      <div className="wrap wrap-narrow" style={{ gap: 28, paddingTop: 28 }}>
        <section className="enter" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" }}>
          <div className="eyebrow" style={{ letterSpacing: ".22em" }} data-testid="text-kicker">THE JUDGES' CARD</div>
          <h1 className="display slam" style={{ margin: 0, fontSize: "clamp(34px, 6vw, 52px)", fontWeight: 700, letterSpacing: ".04em", lineHeight: 1.1 }} data-testid="text-outcome">
            {outcomeTitle(result)}
          </h1>
          {sentence && <p style={{ margin: 0, maxWidth: 680, fontSize: 18, lineHeight: 1.45, color: "var(--text-2)" }} data-testid="text-explanation">{sentence}</p>}
          {plain.map((e) => (
            <p key={e.key} className="muted" style={{ margin: 0, maxWidth: 680, fontSize: 15, lineHeight: 1.45 }} data-testid={`text-plain-${e.key}`}>{e.text}</p>
          ))}
          {score && (
            <p style={{ margin: 0, fontSize: 18, fontWeight: 600 }} data-testid="text-your-call">
              {score === "unscored"
                ? "No fight happened, so your call isn't scored."
                : <>Your call: {callLabel(call!, sel)} <span role="img" aria-label={score} className={score === "right" ? "tone-full" : "tone-cannot"}>{score === "right" ? "✓" : "✗"}</span></>}
            </p>
          )}
          {daily && streak && (streak.streak > 0 || streak.right > 0) && (
            <p className="dim" style={{ margin: 0, fontSize: 14 }} data-testid="text-daily-streak">
              Streak: {plural(streak.streak, "day", "days")} · {plural(streak.right, "right call", "right calls")}
            </p>
          )}
          {climax && <p style={{ margin: 0, maxWidth: 680, fontSize: 18, lineHeight: 1.5, fontStyle: "italic", color: "var(--text-2)" }} data-testid="text-climax">{climax}</p>}
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 10, paddingTop: 6 }}>
            <button type="button" className="btn btn-primary" onClick={share} data-testid="button-share">Share this bout</button>
            <div role="group" aria-labelledby="swap-label" style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 10 }}>
              <span id="swap-label" className="dim" style={{ fontSize: 14, flexBasis: "100%", textAlign: "center" }} data-testid="label-swap">Try another floor:</span>
              {ENVIRONMENTS.filter((env) => env !== sel.environment).map((env) => (
                <button key={env} type="button" className="btn btn-ghost" onClick={() => onSwap({ ...sel, environment: env })} data-testid={`button-swap-${env}`}>
                  {TERRAINS[env].short}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-ghost" onClick={() => onSwap({ ...sel, mode: otherMode })} data-testid="button-swap-mode">
              Switch to {MODE_COPY[otherMode].label}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onNew} data-testid="button-new">New matchup</button>
          </div>
          <span role="status" aria-live="polite" className={copied === "ok" ? "pop" : undefined}
            style={{ fontSize: 15, minHeight: 20, color: copied === "fail" ? "var(--cannot)" : "var(--full)" }} data-testid="status-share">
            {copied === "ok" ? "Link copied." : copied === "fail" ? "Could not copy. Copy the address bar instead." : ""}
          </span>
          {response.narration_status === "unavailable" && (
            <p style={{ margin: 0, fontSize: 14, color: "var(--hampered)" }} data-testid="text-narration-unavailable">
              Narration unavailable{response.narration_reason ? `: ${NARRATION_REASON[response.narration_reason] ?? "narration failed"}` : ""}. The verdict is unaffected.
            </p>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>{chips}</div>
        </section>

        <details className="receipts" data-testid="section-receipts">
          <summary className="receipts-summary display">The receipts</summary>
          <div style={{ display: "flex", flexDirection: "column", gap: 32, paddingTop: 20 }}>
            <TaleOfTheTape sel={sel} red={red} blue={blue} result={result} onShowMath={() => setMathOpen(true)} />

            <MathDrawer red={red} blue={blue} result={result} open={mathOpen} setOpen={setMathOpen} />

            <section aria-labelledby="sources" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <h2 id="sources" className="display" style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "var(--bronze)" }}>Sources</h2>
              <ul className="muted" style={{ margin: 0, padding: "0 0 0 18px", display: "flex", flexDirection: "column", gap: 8, fontSize: 14, lineHeight: 1.5 }} data-testid="list-sources">
                {sources.map((s) => (
                  <li key={s.key}>
                    {s.text}
                    {s.links.map((l) => <span key={l.href}> · <a href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a></span>)}
                    {s.note && <span> {s.links.length ? `(${s.note})` : `· ${s.note}`}</span>}
                  </li>
                ))}
                <li>Scores and gates · Animosity engine; see How it works on the picker</li>
              </ul>
            </section>
          </div>
        </details>
      </div>
    </div>
  );
}
