import { useEffect } from "react";
import { Link } from "wouter";
import { useGetAnimals, getGetAnimalsQueryKey } from "@workspace/api-client-react";
import { ArcadeBand } from "@/components/arena/arcade-band";
import { FighterCard } from "@/components/arena/fighter-card";
import { FIGHTER_CONTENT } from "@/content/fighters";
import { TraitSources } from "@/components/trait-sources";
import { setMeta } from "@/lib/page-meta";

export const FIGHTERS_TITLE = "The fighters · Animosity";
export const FIGHTERS_DESCRIPTION =
  "All 12 fighters in Animosity, their key stats, and where every number comes from.";

function usePageMeta() {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = FIGHTERS_TITLE;
    const undo = [
      setMeta("name", "description", FIGHTERS_DESCRIPTION),
      setMeta("property", "og:title", FIGHTERS_TITLE),
      setMeta("property", "og:description", FIGHTERS_DESCRIPTION),
      setMeta("property", "og:type", "article"),
    ];
    return () => {
      document.title = prevTitle;
      undo.reverse().forEach((f) => f());
    };
  }, []);
}

export default function Fighters() {
  usePageMeta();
  const animals = useGetAnimals({ query: { queryKey: getGetAnimalsQueryKey() } });
  const list = animals.data ?? [];
  const loading = animals.isPending;
  const failed = animals.isError;
  return (
    <div className="page">
      <ArcadeBand />
      <div className="wrap wrap-narrow">
        <header className="enter" style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 16 }}>
          <Link href="/" className="display" style={{ fontWeight: 700, fontSize: "clamp(28px, 6vw, 38px)", letterSpacing: ".12em", lineHeight: 1, color: "var(--text)", textDecoration: "none" }} data-testid="link-brand-home">ANIMOSITY</Link>
          <nav aria-label="Main" style={{ fontSize: 15, fontWeight: 500 }}>
            <Link href="/" data-testid="link-back-picker">Back to the arena</Link>
          </nav>
        </header>

        <section className="hiw-section enter enter-1">
          <div className="eyebrow">The roster</div>
          <h1 className="display" style={{ margin: 0, fontSize: "clamp(32px, 7vw, 48px)", fontWeight: 700, lineHeight: 1.1 }} data-testid="text-fighters-title">The fighters</h1>
        </section>

        {loading && <div data-testid="status-fighters-loading" aria-busy="true">
          <span className="sr-only-x">Loading fighters...</span>
          <div className="skeleton" style={{ height: 190 }} />
        </div>}
        {failed && <div role="alert" className="panel" data-testid="status-fighters-error"
          style={{ padding: 18, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, borderColor: "var(--cannot)" }}>
          <span>Could not load the fighters.</span>
          <button type="button" className="btn btn-ghost" style={{ minHeight: 44 }} onClick={() => { void animals.refetch(); }} data-testid="button-retry-fighters">Retry</button>
        </div>}
        {!loading && !failed && <>
          <div data-testid="list-fighter-cards" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))", gap: 16 }}>
            {list.map((animal) => <FighterCard key={animal.name} animal={animal} content={FIGHTER_CONTENT[animal.name]} />)}
          </div>
          <TraitSources list={list} />
        </>}
      </div>
    </div>
  );
}
