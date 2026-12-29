import { describe, expect, it } from "vitest";
import traits from "../../../api-server/server/traits.json";
import { scoreMatchup } from "../../../api-server/server/engine";
import { cspForInlineHtml } from "../../../api-server/src/security-headers";
import { VERDICT_WORDING_REVISION } from "../../../api-server/server/verdict-grade";
import { DAILY_BOUTS } from "@/content/daily";
import { buildShareEntries, POSTER_ART_REVISION, POSTER_REVISION, type ShareEntry } from "../../share-pages";
import { outcomeTitle } from "./arena";
import { ARENA_NAMES } from "./site-metadata";

type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const floors = Object.keys(ARENA_NAMES) as (keyof typeof ARENA_NAMES)[];

const entries = buildShareEntries(roster as never, "/");
const byFile = new Map(entries.map((e) => [e.file, e]));
const meta = (html: string, property: string) => new RegExp(`<meta (?:property|name)="${property}" content="([^"]*)"`).exec(html)?.[1];

describe("share page set", () => {
  it("keeps every existing page URL, adds a -wild page for each, and one page per daily bout", () => {
    expect(entries.filter((e) => e.kind === "bout")).toHaveLength(roster.length ** 2 * 3 * 2);
    expect(entries.filter((e) => e.kind === "daily")).toHaveLength(DAILY_BOUTS.length);
    for (const a of roster) for (const b of roster) for (const env of floors) {
      const stem = `${slug(a.name)}-vs-${slug(b.name)}-${env}`;
      expect(byFile.has(`${stem}.html`), `${stem}.html (old URL)`).toBe(true);
      expect(byFile.has(`${stem}-wild.html`), `${stem}-wild.html`).toBe(true);
    }
  });

  it("gives every page its own poster, named like the page, except mirror matches", () => {
    expect.hasAssertions();
    const posters = new Set<string>();
    for (const e of entries) {
      if (e.poster === null) continue;
      expect(e.poster.file).toBe(e.file.replace(/\.html$/, ".png"));
      posters.add(e.poster.file);
    }
    const mirrors = entries.filter((e) => e.poster === null);
    expect(mirrors).toHaveLength(roster.length * 3 * 2);
    expect(posters.size).toBe(entries.length - mirrors.length);
  });

  it("keeps the generic preview image, still absolute with an origin, on mirror-match pages", () => {
    const mirror = byFile.get("lion-vs-lion-land.html")!;
    expect(mirror.poster).toBeNull();
    expect(meta(mirror.html, "og:image")).toBe("/og-image.png");
    expect(meta(mirror.html, "og:image:alt")).toBe("ANIMOSITY — Every number shows its source");
    const abs = buildShareEntries(roster as never, "/arena/", "https://animosity.app").find((x) => x.file === "lion-vs-lion-land-wild.html")!;
    expect(abs.poster).toBeNull();
    expect(meta(abs.html, "og:image")).toBe("https://animosity.app/arena/og-image.png");
    expect(meta(abs.html, "twitter:image")).toBe("https://animosity.app/arena/og-image.png");
    expect(abs.html).toContain("a=Lion&amp;b=Lion&amp;environment=land&amp;mode=realistic");
  });
});

describe("og tags point at the page's own poster", () => {
  it("uses a base-relative poster URL without a public origin", () => {
    expect.hasAssertions();
    for (const e of entries.filter((x) => x.poster !== null)) {
      const image = `/share/${e.poster!.file}?v=3`;
      expect(meta(e.html, "og:image"), e.file).toBe(image);
      expect(meta(e.html, "twitter:image"), e.file).toBe(image);
      expect(meta(e.html, "og:image:width")).toBe("1200");
      expect(meta(e.html, "og:image:height")).toBe("630");
      expect(e.html).not.toContain("og-image.png");
    }
  });

  it("uses an absolute poster, page and canonical URL with a public origin, and keeps the base path", () => {
    const withOrigin = buildShareEntries(roster as never, "/arena/", "https://animosity.app");
    const e = withOrigin.find((x) => x.file === "hippopotamus-vs-lion-land-wild.html")!;
    expect(meta(e.html, "og:image")).toBe(`https://animosity.app/arena/share/hippopotamus-vs-lion-land-wild.png?v=3`);
    expect(meta(e.html, "twitter:image")).toBe(`https://animosity.app/arena/share/hippopotamus-vs-lion-land-wild.png?v=3`);
    expect(meta(e.html, "og:url")).toBe("https://animosity.app/arena/share/hippopotamus-vs-lion-land-wild.html");
    const d = withOrigin.find((x) => x.file === "daily-0.html")!;
    expect(meta(d.html, "og:image")).toBe(`https://animosity.app/arena/share/daily-0.png?v=3`);
  });

  it("versions every poster image URL (bout and daily), so a refreshed preview never meets a cached older poster", () => {
    expect(Number.isInteger(VERDICT_WORDING_REVISION) && VERDICT_WORDING_REVISION >= 2).toBe(true);
    // Posters now draw the rigs, not the old art: the version went from 2 to 3 so every cache refetches. It follows the wording too, so a new wording still raises it.
    expect(POSTER_ART_REVISION).toBe(1);
    expect(POSTER_REVISION).toBe(VERDICT_WORDING_REVISION + POSTER_ART_REVISION);
    expect(POSTER_REVISION).toBe(3);
    const withOrigin = buildShareEntries(roster as never, "/arena/", "https://animosity.app");
    const bout = withOrigin.find((x) => x.file === "hippopotamus-vs-lion-land.html")!;
    for (const tag of ["og:image", "twitter:image"]) {
      expect(meta(bout.html, tag), tag).toBe(`https://animosity.app/arena/share/hippopotamus-vs-lion-land.png?v=3`);
    }
    // The page URL, canonical and og:url stay stable: share links already posted keep working.
    expect(meta(bout.html, "og:url")).toBe("https://animosity.app/arena/share/hippopotamus-vs-lion-land.html");
    expect(bout.html).not.toMatch(/(?:og:url|canonical)[^>]*\?v=/);
    // The generated PNG file keeps its name (the server serves the same file with or without the query).
    expect(bout.poster!.file).toBe("hippopotamus-vs-lion-land.png");
    // A daily poster has no verdict but shares the poster layout, so it is versioned too; its page URL is stable.
    const daily = withOrigin.find((x) => x.file === "daily-0.html")!;
    for (const tag of ["og:image", "twitter:image"]) {
      expect(meta(daily.html, tag), tag).toBe(`https://animosity.app/arena/share/daily-0.png?v=3`);
    }
    expect(meta(daily.html, "og:url")).toBe("https://animosity.app/arena/share/daily-0.html");
    // The generic og-image is not a generated poster and is never versioned.
    const mirror = withOrigin.find((x) => x.file === "lion-vs-lion-land-wild.html")!;
    expect(meta(mirror.html, "og:image")).toBe("https://animosity.app/arena/og-image.png");
  });

  it("describes the matchup and result in the image alt text", () => {
    const e = byFile.get("hippopotamus-vs-lion-land.html")!;
    expect(meta(e.html, "og:image:alt")).toBe(e.poster!.copy.alt);
    expect(meta(e.html, "og:image:alt")).toContain("Hippopotamus vs Lion");
    expect(meta(e.html, "og:image:alt")).toContain("favored");
    expect(meta(e.html, "twitter:image:alt")).toBe(e.poster!.copy.alt);
  });
});

describe("graded verdicts in the share previews", () => {
  const cases: [string, string, string][] = [
    ["orca-vs-african-bush-elephant-deep_water.html", "Orca narrowly favored", "Orca is narrowly favored on the scored factors."],
    ["lion-vs-komodo-dragon-land.html", "Lion favored", "Lion is favored on the scored factors."],
    ["komodo-dragon-vs-lion-land.html", "Lion favored", "Lion is favored on the scored factors."],
    ["hippopotamus-vs-gorilla-land.html", "Hippopotamus clearly favored", "Hippopotamus is clearly favored on the scored factors."],
    ["gorilla-vs-hippopotamus-land.html", "Hippopotamus clearly favored", "Hippopotamus is clearly favored on the scored factors."],
    ["african-bush-elephant-vs-komodo-dragon-land.html", "African bush elephant clearly favored", "African bush elephant is clearly favored on the scored factors."],
  ];
  it("puts the grade in the poster headline, the Open Graph and Twitter descriptions and the alt text", () => {
    for (const [file, headline, sentence] of cases) {
      const e = byFile.get(file)!;
      expect(e.poster!.copy.headline, file).toBe(headline);
      expect(e.poster!.copy.detail, file).toContain(sentence);
      for (const tag of ["og:description", "twitter:description"]) {
        expect(meta(e.html, tag), `${file} ${tag}`).toMatch(new RegExp(`^${headline}\\. ${sentence.replace(/\./g, "\\.")}`));
      }
      for (const tag of ["og:image:alt", "twitter:image:alt"]) expect(meta(e.html, tag), `${file} ${tag}`).toContain(`${headline}.`);
    }
  });

  it("keeps a terrain-gated favorite plain, in the poster and in both descriptions", () => {
    const e = byFile.get("great-white-shark-vs-lion-land.html")!;
    expect(e.poster!.copy.headline).toBe("Lion favored");
    // The tag is HTML: the apostrophe is escaped.
    expect(meta(e.html, "og:description")).toMatch(/^Lion favored\. Lion is favored because the other animal can(?:'|&#39;)t function on land/);
    expect(e.html).not.toMatch(/narrowly|clearly/);
  });

  it("every page's headline is the real engine's graded title", () => {
    expect.hasAssertions();
    for (const e of entries) {
      if (e.kind !== "bout" || e.poster === null) continue;
      const { red, blue, floor } = e.poster;
      const mode = e.file.endsWith("-wild.html") ? "realistic" : "forced_fight";
      const result = scoreMatchup(roster.find((x) => x.name === red.name)!, roster.find((x) => x.name === blue.name)!, { environment: floor, mode, encounter: "face_off" });
      expect(e.poster.copy.headline, e.file).toBe(outcomeTitle(result));
    }
  });
});

describe("Arena and wild pages", () => {
  it("carry their own verdict where the engine differs", () => {
    const arena = byFile.get("great-white-shark-vs-lion-deep_water.html")!;
    const wild = byFile.get("great-white-shark-vs-lion-deep_water-wild.html")!;
    const result = (mode: "forced_fight" | "realistic") =>
      scoreMatchup(roster.find((x) => x.name === "Great white shark")!, roster.find((x) => x.name === "Lion")!, { environment: "deep_water", mode, encounter: "face_off" });
    expect(arena.poster!.copy.headline).toBe(outcomeTitle(result("forced_fight")));
    expect(wild.poster!.copy.headline).toBe(outcomeTitle(result("realistic")));
    expect(arena.poster!.copy.headline).not.toBe(wild.poster!.copy.headline);
    expect(meta(arena.html, "og:image:alt")).not.toBe(meta(wild.html, "og:image:alt"));
    expect(meta(arena.html, "og:description")).not.toBe(meta(wild.html, "og:description"));
  });

  it("still open the bout under the same rules as before: Arena by default, wild baked into -wild", () => {
    const arena = byFile.get("hippopotamus-vs-lion-land.html")!;
    expect(arena.html).toContain("a=Hippopotamus&amp;b=Lion&amp;environment=land&amp;mode=forced_fight");
    expect(arena.html).toContain('get("mode")==="realistic"');
    expect(arena.html).toContain("location.replace(u.href)");
    expect(arena.html).toContain("<title>Hippopotamus vs Lion · Open Savannah · Animosity</title>");
    const wild = byFile.get("hippopotamus-vs-lion-land-wild.html")!;
    expect(wild.html).toContain("a=Hippopotamus&amp;b=Lion&amp;environment=land&amp;mode=realistic");
  });
});

describe("daily share pages", () => {
  const daily = entries.filter((e): e is ShareEntry & { kind: "daily" } => e.kind === "daily");

  it("redirect to the daily route and are named daily-<n>", () => {
    expect.hasAssertions();
    daily.forEach((e, i) => {
      expect(e.file).toBe(`daily-${i}.html`);
      expect(e.html).toContain(`"/daily/${i}"`);
      expect(e.html).toContain("Make your call");
    });
  });

  /** Runs the page's inline script against a fake location, as a browser would. */
  function redirectOf(html: string, search: string): string {
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
    let target = "";
    new Function("location", "URL", "URLSearchParams", script)({ search, origin: "https://animosity.app", replace: (href: string) => { target = href; } }, URL, URLSearchParams);
    return target;
  }

  it("redirect to the day named in ?n when it is a day this page stands for, else to the page's own bout", () => {
    const len = DAILY_BOUTS.length;
    const page = daily[3]!;
    expect(redirectOf(page.html, "")).toBe("https://animosity.app/daily/3");
    expect(redirectOf(page.html, "?n=3")).toBe("https://animosity.app/daily/3");
    expect(redirectOf(page.html, `?n=${len + 3}`)).toBe(`https://animosity.app/daily/${len + 3}`);
    expect(redirectOf(page.html, `?n=${len * 5 + 3}`)).toBe(`https://animosity.app/daily/${len * 5 + 3}`);
    for (const bad of ["?n=4", "?n=-3", "?n=3.5", "?n=abc", "?n=", `?n=${len + 4}`, "?n=99999999999999999999", "?n=3&n=4"]) {
      expect(redirectOf(page.html, bad), bad).toBe("https://animosity.app/daily/3");
    }
  });

  it("contain no verdict anywhere: page, tags, alt text or poster words", () => {
    expect.hasAssertions();
    daily.forEach((e, i) => {
      const bout = DAILY_BOUTS[i]!;
      const find = (name: string) => roster.find((x) => x.name === name)!;
      const result = scoreMatchup(find(bout.a), find(bout.b), { environment: bout.environment, mode: bout.mode, encounter: "face_off" });
      const verdictWords = [
        outcomeTitle(result), `${bout.a} favored`, `${bout.b} favored`, "Too close to call", "is favored", "outweighs",
        "narrowly favored", "clearly favored", `${bout.a} narrowly favored`, `${bout.b} clearly favored`,
        ...result.factors.map((f) => f.reason),
      ];
      const everything = [e.html, ...Object.values(e.poster!.copy)].join("\n");
      for (const word of verdictWords) expect(everything, `${e.file}: ${word}`).not.toContain(word);
      expect(everything.replace(/<script>[\s\S]*?<\/script>/, "")).not.toMatch(/\d\s*to\s*\d|%/); // the redirect script is mechanics, not text
      expect(meta(e.html, "og:image:alt")).toContain(`${bout.a} vs ${bout.b}`);
    });
  });
});

describe("share page security", () => {
  it("loads no image or script file and carries only the inline script and style the CSP hashes", () => {
    expect.hasAssertions();
    for (const e of entries.slice(0, 40).concat(entries.slice(-40))) {
      expect(e.html).not.toContain("<img");
      expect(e.html).not.toMatch(/<script[^>]*src=/);
      const csp = cspForInlineHtml(e.html);
      expect(csp).toContain("img-src 'self' data:");
      expect(csp).not.toContain("unsafe-inline");
      expect(csp.match(/'sha256-/g)).toHaveLength(2);
    }
  });
});
