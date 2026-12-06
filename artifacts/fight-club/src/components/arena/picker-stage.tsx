import { useEffect, useRef, useState, type MouseEvent, type ReactElement } from "react";
import type { Animal } from "@workspace/api-client-react";
import { Link } from "wouter";
import { ArcadeBand } from "./arcade-band";
import { CornerSlot } from "./corner-slot";
import { FighterGrid } from "./fighter-grid";
import { DailyCard } from "./daily-card";
import {
  applyTilePick, ENVIRONMENTS, MODE_COPY, MODES, SUGGESTED_MATCHUP, TERRAINS, type Corner, type Env, type Mode, type Selection,
} from "@/lib/arena";

const FLOOR_LABEL: Record<Env, string> = { land: "Land", shallow_water: "Shallows", deep_water: "Deep water" };

const TERRAIN_ICON: Record<Env, ReactElement> = {
  land: <><circle cx="20" cy="13" r="6" /><path d="M4 32 H36" /><path d="M10 32 l2 -6 M14 32 l-1 -5 M26 32 l2 -6 M30 32 l-1 -5" /></>,
  shallow_water: <><path d="M11 29 V11 M15 29 V15 M27 29 V13" /><path d="M4 30 q4 -3 8 0 t8 0 t8 0 t8 0" /></>,
  deep_water: <><path d="M4 13 q4 -4 8 0 t8 0 t8 0 t8 0" /><path d="M4 21 q4 -4 8 0 t8 0 t8 0 t8 0" /><path d="M4 29 q4 -4 8 0 t8 0 t8 0 t8 0" /></>,
};

function scrollTo(id: string) {
  return (e: MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
}

/** A plain click opens the daily in the app; modified clicks keep the link's normal browser behaviour. */
function openDaily(onDaily: () => void) {
  return (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onDaily();
  };
}

export function PickerStage({ list, loading, error, onRetry, sel, setSel, onStart, onDaily }: {
  list: Animal[]; loading: boolean; error: string | null; onRetry: () => void;
  sel: Selection; setSel: (patch: Partial<Selection>) => void; onStart: () => void; onDaily: () => void;
}) {
  const byName = (n: string) => list.find((x) => x.name === n);
  const ready = sel.a !== "" && sel.b !== "";
  const summary = ready
    ? `${sel.a} vs ${sel.b} · ${TERRAINS[sel.environment].name} · ${MODE_COPY[sel.mode].rules}`
    : `Pick both corners · ${TERRAINS[sel.environment].name} · ${MODE_COPY[sel.mode].rules}`;
  const disabled = list.length === 0;
  const [active, setActive] = useState<Corner>(() => (sel.a !== "" && sel.b === "" ? "b" : "a"));
  const [announcement, setAnnouncement] = useState("");
  // The last selection the grid itself produced; anything else (URL validation, Back) re-aims the active corner.
  const fromGrid = useRef({ a: sel.a, b: sel.b });
  useEffect(() => {
    if (fromGrid.current.a === sel.a && fromGrid.current.b === sel.b) return;
    fromGrid.current = { a: sel.a, b: sel.b };
    setActive(sel.a === "" ? "a" : sel.b === "" ? "b" : "a");
  }, [sel.a, sel.b]);
  const pick = (name: string) => {
    const { patch, nextActive } = applyTilePick(sel, active, name);
    fromGrid.current = { a: sel.a, b: sel.b, ...patch };
    setSel(patch);
    setActive(nextActive);
    setAnnouncement(`${name} is in the ${active === "a" ? "Red" : "Blue"} corner`);
  };
  const clear = (side: Corner) => {
    fromGrid.current = { a: sel.a, b: sel.b, [side]: "" };
    setSel({ [side]: "" });
    setActive(side);
    setAnnouncement(`${side === "a" ? "Red" : "Blue"} corner cleared`);
  };
  const suggest = sel.a === "" && sel.b === "" && [SUGGESTED_MATCHUP.a, SUGGESTED_MATCHUP.b].every((n) => !!byName(n));
  const useSuggestion = () => {
    fromGrid.current = { a: SUGGESTED_MATCHUP.a, b: SUGGESTED_MATCHUP.b };
    setSel({ a: SUGGESTED_MATCHUP.a, b: SUGGESTED_MATCHUP.b, environment: SUGGESTED_MATCHUP.environment });
    setActive("b");
    setAnnouncement(`${SUGGESTED_MATCHUP.a} is in the Red corner, ${SUGGESTED_MATCHUP.b} is in the Blue corner`);
  };

  return (
    <div className="page">
      <ArcadeBand />
      <div className="wrap">
        <header className="enter" style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="display" style={{ fontWeight: 700, fontSize: "clamp(34px, 6vw, 44px)", letterSpacing: ".12em", lineHeight: 1 }} data-testid="text-brand">ANIMOSITY</div>
            <div className="muted" style={{ fontSize: 16 }}>Who's favored, and why. Every number shows its source.</div>
          </div>
          <nav aria-label="Main" className="main-nav" style={{ display: "flex", flexWrap: "wrap", gap: "6px 22px", fontSize: 15, fontWeight: 500 }}>
            <a href={`${import.meta.env.BASE_URL}daily`} onClick={openDaily(onDaily)} data-testid="link-daily">Today's bout</a>
            <a href="#how" onClick={scrollTo("how")} data-testid="link-how">How it works</a>
            <Link href="/fighters" data-testid="link-sources">Fighters &amp; sources</Link>
            <Link href="/how-it-works" data-testid="link-how-it-works-page">Full method</Link>
          </nav>
        </header>

        {!loading && !error && <DailyCard list={list} onOpen={onDaily} />}

        <section aria-labelledby="fighters" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <h1 id="fighters" className="display" style={{ margin: 0, fontSize: "clamp(22px, 6vw, 28px)", fontWeight: 700 }}>Choose your fighters</h1>
          <p className="sr-only-x" aria-live="polite" data-testid="status-pick">{announcement}</p>
          {loading && <div data-testid="status-animals-loading" aria-busy="true" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <span className="sr-only-x">Loading animals...</span>
            <div className="skeleton" style={{ height: 96 }} />
            <div className="skeleton" style={{ height: 220 }} />
          </div>}
          {error && <div role="alert" className="panel" data-testid="status-animals-error"
            style={{ padding: 18, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, borderColor: "var(--cannot)" }}>
            <span>Could not load animals: {error}</span>
            <button type="button" className="btn btn-ghost" style={{ minHeight: 44 }} onClick={onRetry} data-testid="button-retry-animals">Retry</button>
          </div>}
          {!loading && !error && list.length === 0 && <div className="panel muted" style={{ padding: 18 }} data-testid="status-animals-empty">No animals available.</div>}
          {!loading && <>
            <div className="slots">
              <CornerSlot side="a" animal={byName(sel.a)} active={active === "a"} disabled={disabled}
                environment={sel.environment} onActivate={() => setActive("a")} onClear={() => clear("a")} />
              <div aria-hidden="true" className="display slots-vs">VS</div>
              <CornerSlot side="b" animal={byName(sel.b)} active={active === "b"} disabled={disabled}
                environment={sel.environment} onActivate={() => setActive("b")} onClear={() => clear("b")} />
            </div>
            {suggest && (
              <button type="button" className="btn btn-ghost suggest" onClick={useSuggestion} data-testid="button-suggested">
                Try {SUGGESTED_MATCHUP.a} vs {SUGGESTED_MATCHUP.b} {TERRAINS[SUGGESTED_MATCHUP.environment].short.toLowerCase()}
              </button>
            )}
            {!disabled && <FighterGrid list={list} a={sel.a} b={sel.b} onPick={pick} />}
          </>}
        </section>

        <section aria-label="Floor and rules" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="chip-row" role="group" aria-label="Arena floor">
            <span className="chip-label" aria-hidden="true">Floor</span>
            {ENVIRONMENTS.map((env) => (
              <button key={env} type="button" className="chip-btn" aria-pressed={sel.environment === env}
                onClick={() => setSel({ environment: env })} data-testid={`button-terrain-${env}`}>
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">{TERRAIN_ICON[env]}</svg>
                {FLOOR_LABEL[env]}
              </button>
            ))}
          </div>
          <div className="chip-row" role="group" aria-label="Rules of the bout">
            <span className="chip-label" aria-hidden="true">Rules</span>
            {MODES.map((m: Mode) => (
              <button key={m} type="button" className="chip-btn" aria-pressed={sel.mode === m}
                onClick={() => setSel({ mode: m })} data-testid={`mode-${m === "realistic" ? "realistic" : "forced-fight"}`}>
                {MODE_COPY[m].label}
              </button>
            ))}
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 14 }} data-testid="text-mode-caption">{MODE_COPY[sel.mode].caption}</p>
        </section>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, borderTop: "1px solid var(--stone-band)", paddingTop: 20 }}>
          <button type="button" className="btn btn-primary" style={{ minHeight: 58, padding: "0 40px", fontSize: 20 }}
            disabled={!ready} onClick={onStart} data-testid="button-start">To the ring</button>
          <span className="muted" style={{ fontSize: 15 }} data-testid="text-summary">{summary}</span>
        </div>

        <section id="how" aria-labelledby="howTitle" style={{ display: "flex", flexDirection: "column", gap: 16, scrollMarginTop: 24 }}>
          <h2 id="howTitle" className="display" style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "var(--bronze)" }}>How it works</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
            {[
              ["1. Code decides", "The engine scores body mass, the arena floor, and bite force when the numbers are comparable."],
              ["2. Honest verdicts", "It names who's favored, or says it's too close to call. No made-up percentages."],
              ["3. The bout, with receipts", "AI narrates the fight, and every line cites the facts it's based on."],
            ].map(([t, d]) => (
              <div key={t} style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ fontWeight: 600, fontSize: 15 }}>{t}</div>
                <div className="muted" style={{ fontSize: 14, lineHeight: 1.5 }}>{d}</div>
              </div>
            ))}
          </div>
          <div className="dim" style={{ fontSize: 13 }}>Assumes adult males. All matchups are hypothetical. Trait values carry field-level citations; each verdict lists the ones it used.</div>
          <div style={{ fontSize: 15 }}><Link href="/how-it-works" data-testid="link-how-it-works-details">Read the full method, sources and reliability record</Link></div>
        </section>

      </div>
    </div>
  );
}
