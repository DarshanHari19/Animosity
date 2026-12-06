import type { Animal } from "@workspace/api-client-react";
import { sourceLinks, sourceNote } from "@/lib/arena";

const SOURCE_FIELDS: [string, string][] = [
  ["mass_kg", "weight"], ["bite_force_n", "bite force"], ["environments", "environment levels"],
  ["fighting_style", "fighting style"], ["temperament", "temperament"],
];

/** Real per-animal trait references from the loaded profiles. */
export function TraitSources({ list }: { list: Animal[] }) {
  return (
    <section id="trait-sources" aria-labelledby="traitSourcesTitle" style={{ display: "flex", flexDirection: "column", gap: 12, scrollMarginTop: 24 }}>
      <h2 id="traitSourcesTitle" className="display" style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "var(--bronze)" }}>Sources</h2>
      {list.length === 0 ? <p className="muted" style={{ margin: 0, fontSize: 14 }}>Sources appear once the animals load.</p> :
      <ul className="muted" style={{ margin: 0, padding: "0 0 0 18px", display: "flex", flexDirection: "column", gap: 8, fontSize: 14, lineHeight: 1.5 }} data-testid="list-trait-sources">
        {list.flatMap((animal) => SOURCE_FIELDS.flatMap(([key, label]) => {
          const src = animal.field_sources[key];
          if (!src || !src.citation.trim() || /\bTODO\b/i.test(src.citation)) return [];
          const links = sourceLinks(src.citation);
          const note = links.length ? sourceNote(src.citation) : src.citation;
          return [<li key={`${animal.name}.${key}`}>
            {animal.name} {label}{src.tier !== null ? ` (tier ${src.tier})` : ""}
            {links.map((l) => <span key={l.href}> · <a href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a></span>)}
            {note && <span> {links.length ? `(${note})` : `· ${note}`}</span>}
          </li>];
        }))}
      </ul>}
    </section>
  );
}
