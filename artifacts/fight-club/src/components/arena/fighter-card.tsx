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

function Stat({ label, value, note, testId }: { label: string; value: string; note?: string; testId: string }) {
  return (
    <div data-testid={testId} style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
      <span className="muted" style={{ fontSize: 12, letterSpacing: ".12em", textTransform: "uppercase" }}>{label}</span>
      <span style={{ fontSize: 20, fontWeight: 600, overflowWrap: "anywhere" }}>{value}</span>
      {note && <span className="muted" style={{ fontSize: 13 }}>{note}</span>}
    </div>
  );
}

/** One fighter: drawing, name, optional nickname, three sourced headline stats and an optional sourced myth. */
export function FighterCard({ animal, content }: { animal: Animal; content?: FighterContent }) {
  const id = slug(animal.name);
  const homeFloors = ENVIRONMENTS.filter((e) => animal.environments[e] === "full").map((e) => TERRAINS[e].short);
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
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 12 }}>
        <Stat testId={`stat-weight-${id}`} label="Weight" value={formatMass(animal.mass_kg)} note={tierText(animal, "mass_kg")} />
        <Stat testId={`stat-bite-${id}`} label="Bite" value={formatBite(animal.bite_force_n)} note={tierText(animal, "bite_force_n")} />
        <Stat testId={`stat-floors-${id}`} label="Home floors" value={homeFloors.length ? homeFloors.join(" · ") : "None"} />
      </div>
      {myth && (
        <div data-testid={`card-myth-${id}`} style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, lineHeight: 1.5 }}>
          <div><strong>The myth:</strong> {myth.claim}</div>
          <div><strong>What the data says:</strong> {myth.finding}</div>
          <div className="muted" style={{ fontSize: 13, overflowWrap: "anywhere" }}>
            {links.map((l) => <span key={l.href}><a href={l.href} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", padding: "12px 6px", minHeight: 44, boxSizing: "border-box" }}>{l.label}<span className="sr-only-x"> (opens in a new tab)</span></a>{" "}</span>)}
            {note && <span>{links.length ? `(${note})` : note}</span>}
          </div>
        </div>
      )}
    </article>
  );
}
