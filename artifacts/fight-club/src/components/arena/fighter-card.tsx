import type { ReactNode } from "react";
import type { Animal } from "@workspace/api-client-react";
import { AnimalFigure } from "./animal-figure";
import { TIER_LABEL } from "./tale-of-the-tape";
import { ENVIRONMENTS, TERRAINS, formatBite, formatMass, sourceLinks, sourceNote } from "@/lib/arena";
import type { FighterContent } from "@/content/fighters";

export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function tierText(animal: Animal, field: string): string {
  const tier = animal.field_sources[field]?.tier;
  return typeof tier === "number" && TIER_LABEL[tier] ? TIER_LABEL[tier] : "No reliable source";
}

function Stat({ label, testId, stacked, children }: { label: string; testId: string; stacked?: boolean; children: ReactNode }) {
  return (
    <div data-testid={testId} style={{ display: "grid", gridTemplateColumns: stacked ? "minmax(0, 1fr)" : "108px minmax(0, 1fr)", columnGap: 12, rowGap: 6, alignItems: "baseline", minWidth: 0 }}>
      <span className="muted" style={{ fontSize: 12, letterSpacing: ".12em", textTransform: "uppercase" }}>{label}</span>
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>{children}</span>
    </div>
  );
}

function StatValue({ value, note }: { value: string; note?: string }) {
  return (
    <>
      <span style={{ fontSize: 18, fontWeight: 600, overflowWrap: "anywhere" }}>{value}</span>
      {note && <span className="muted" style={{ fontSize: 13 }}>{note}</span>}
    </>
  );
}

/** One fighter: drawing, name, optional nickname, three sourced headline stats and an optional sourced myth. */
export function FighterCard({ animal, content }: { animal: Animal; content?: FighterContent }) {
  const id = slug(animal.name);
  const homeFloors = ENVIRONMENTS.filter((e) => animal.environments[e] === "full").map((e) => ({ key: e, label: TERRAINS[e].short }));
  const myth = content?.myth;
  const links = myth ? sourceLinks(myth.citation) : [];
  const note = myth ? (links.length ? sourceNote(myth.citation) : myth.citation) : null;
  return (
    <article className="panel" data-testid={`card-fighter-${id}`}
      style={{ display: "flex", flexDirection: "column", gap: 14, padding: 18, minWidth: 0 }}>
      <div aria-hidden="true" style={{ maxWidth: 240, width: "100%", margin: "0 auto" }}>
        <AnimalFigure animal={animal} />
      </div>
      <div style={{ minWidth: 0 }}>
        <h2 className="display" style={{ margin: 0, fontSize: 22, fontWeight: 700, overflowWrap: "anywhere" }}>{animal.name}</h2>
        {content?.nickname && (
          <div className="muted" style={{ fontStyle: "italic" }} data-testid={`text-nickname-${id}`}>{content.nickname}</div>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <Stat testId={`stat-weight-${id}`} label="Weight"><StatValue value={formatMass(animal.mass_kg)} note={tierText(animal, "mass_kg")} /></Stat>
        <Stat testId={`stat-bite-${id}`} label="Bite"><StatValue value={formatBite(animal.bite_force_n)} note={tierText(animal, "bite_force_n")} /></Stat>
        <Stat testId={`stat-floors-${id}`} label="Home floors" stacked>
          {homeFloors.length === 0 ? <StatValue value="None" /> : (
            <span style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {homeFloors.map((f) => <span key={f.key} className="chip" style={{ whiteSpace: "nowrap" }} data-testid={`chip-floor-${id}-${f.key}`}>{f.label}</span>)}
            </span>
          )}
        </Stat>
      </div>
      {myth && (
        <div data-testid={`card-myth-${id}`} style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, lineHeight: 1.5, flex: 1 }}>
          <div><strong>The myth:</strong> {myth.claim}</div>
          <div><strong>What the data says:</strong> {myth.finding}</div>
          <div className="muted" style={{ fontSize: 13, marginTop: "auto", paddingTop: 10, overflowWrap: "anywhere" }} data-testid={`text-source-${id}`}>
            Source: {note}{note && links.length ? " · " : ""}
            {links.map((l, i) => (
              <span key={l.href}>{i > 0 && ", "}<a href={l.href} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, margin: "-14px 0", padding: "0 2px", boxSizing: "border-box" }}>{l.label}<span className="sr-only-x"> (opens in a new tab)</span></a></span>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
