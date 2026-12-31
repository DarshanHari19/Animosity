import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import type { Animal } from "@workspace/api-client-react";
import { scoreMatchup } from "../api-server/server/engine";
import { VERDICT_WORDING_REVISION } from "../api-server/server/verdict-grade";
import { DAILY_BOUTS } from "./src/content/daily";
import type { Env, Mode } from "./src/lib/arena";
import { boutPosterCopy, dailyPosterCopy, type PosterAnimal, type PosterCopy } from "./src/lib/poster-copy";
import { absoluteUrl } from "./src/lib/public-base-url";
import {
  ARENA_NAMES, dailyPosterName, dailySharePageName, dailyShareTitle, fightTitle, sharePageName, sharePosterName, SITE_DESCRIPTION, type ShareSelection,
} from "./src/lib/site-metadata";

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]!));

type Meta = { title: string; description: string; image: string; alt: string; pageUrl?: string };

/** Shared head: title, description, Open Graph and Twitter tags, icon and the page's one inline style. */
function pageHead(base: string, m: Meta): string {
  const title = escapeHtml(m.title), description = escapeHtml(m.description), alt = escapeHtml(m.alt), image = escapeHtml(m.image);
  // og:url and canonical are only valid when absolute, so they appear only with PUBLIC_BASE_URL.
  const urlTags = m.pageUrl ? `<meta property="og:url" content="${escapeHtml(m.pageUrl)}"><link rel="canonical" href="${escapeHtml(m.pageUrl)}">\n` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${description}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
<meta property="og:type" content="website"><meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${alt}">
${urlTags}<link rel="icon" type="image/svg+xml" href="${base}favicon.svg">
<style>body{background:#16110d;color:#f1e6d3;font:20px Georgia,serif;padding:8vw}a{color:#c99a4e}</style>
</head>`;
}

/**
 * Revision of the poster's artwork: 0 while posters drew the old animal art, 1 now that they draw the rigs the page draws. Raise it
 * whenever what a poster draws changes without its words changing.
 */
export const POSTER_ART_REVISION = 1;
/**
 * The version in the poster image URL of the share tags (`?v=`). A poster's file name never changes, and posters are cached (an hour here,
 * longer by social sites), so the tags carry a version that moves when the poster does: with the verdict wording (which keys the narration
 * cache too) and with the artwork. Page URLs, canonicals and og:url stay as they were.
 */
export const POSTER_REVISION = VERDICT_WORDING_REVISION + POSTER_ART_REVISION;

/**
 * Static share landing pages let social crawlers read a bout title and poster without running
 * React. With `copy` the page previews its own poster (share/<page>.png); without it, the generic
 * og-image.png. The page means Arena unless `selection.mode` is "realistic" (the -wild pages).
 */
export function renderSharePage(selection: ShareSelection, base: string, origin?: string, copy?: PosterCopy): string {
  // A bout poster's text changes with the verdict wording and its picture with the artwork, but its file name does not, and posters are
  // cached (an hour here, longer by social sites), so the tags carry the poster revision. Page URLs stay stable.
  const poster = copy
    ? `${base}share/${sharePosterName(selection.a, selection.b, selection.environment, selection.mode)}?v=${POSTER_REVISION}`
    : `${base}og-image.png`;
  const pageName = sharePageName(selection.a, selection.b, selection.environment, selection.mode);
  const title = fightTitle(selection);
  const destination = `${base}?${new URLSearchParams({
    a: selection.a, b: selection.b, environment: selection.environment, mode: selection.mode,
  })}`;
  // Only the mode is taken from the visitor's query; animals/terrain come from the static page.
  const script = `const u=new URL(${JSON.stringify(destination)},location.origin);if(new URLSearchParams(location.search).get("mode")==="realistic")u.searchParams.set("mode","realistic");location.replace(u.href);`;
  return `${pageHead(base, {
    title,
    description: copy?.description ?? SITE_DESCRIPTION,
    image: absoluteUrl(origin, poster),
    alt: copy?.alt ?? "ANIMOSITY — Every number shows its source",
    pageUrl: origin ? absoluteUrl(origin, `${base}share/${pageName}`) : undefined,
  })}<body><h1>${escapeHtml(title)}</h1><p><a href="${escapeHtml(destination)}">Open this bout</a></p><script>${script}</script></body></html>`;
}

/** The daily's share page: spoiler-free (no result in any tag, the poster or the page); it redirects to /daily/<n>. */
export function renderDailyPage(n: number, bout: { a: string; b: string; environment: Env }, base: string, origin: string | undefined, copy: PosterCopy): string {
  const title = dailyShareTitle(bout.a, bout.b, bout.environment);
  const prefix = `${base.replace(/\/$/, "")}/daily/`;
  // Static per page. The schedule repeats, so ?n=<day> is honoured only when it names a day this page
  // stands for (day % list length is this page's index); anything else goes to this page's own bout.
  const script = `const q=new URLSearchParams(location.search).get("n"),d=/^\\d+$/.test(q||"")?Number(q):-1;location.replace(new URL(${JSON.stringify(prefix)}+(Number.isSafeInteger(d)&&d%${DAILY_BOUTS.length}===${n}?d:${n}),location.origin).href);`;
  const destination = `${prefix}${n}`;
  return `${pageHead(base, {
    title,
    description: copy.description,
    image: absoluteUrl(origin, `${base}share/${dailyPosterName(n)}?v=${POSTER_REVISION}`),
    alt: copy.alt,
    pageUrl: origin ? absoluteUrl(origin, `${base}share/${dailySharePageName(n)}`) : undefined,
  })}<body><h1>${escapeHtml(title)}</h1><p><a href="${escapeHtml(destination)}">Make your call</a></p><script>${script}</script></body></html>`;
}

export type ShareEntry = {
  kind: "bout" | "daily";
  /** Page file name under share/, e.g. "hippopotamus-vs-lion-land-wild.html". */
  file: string;
  html: string;
  /** Null for mirror matches (same animal in both corners): their pages keep the generic og-image.png. */
  poster: { file: string; copy: PosterCopy; red: PosterAnimal; blue: PosterAnimal; floor: Env } | null;
};

type PosterEntry = ShareEntry & { poster: NonNullable<ShareEntry["poster"]> };

/**
 * Every share page with the words of its poster. Bout verdicts come from the real engine at build
 * time; daily poster copy is built without any result. Pure: no files are read or written.
 */
export function buildShareEntries(catalog: Animal[], base: string, origin?: string): ShareEntry[] {
  const byName = new Map(catalog.map((x) => [x.name, x]));
  const floors = Object.keys(ARENA_NAMES) as Env[];
  const modes: Mode[] = ["forced_fight", "realistic"];
  const entries: ShareEntry[] = [];
  for (const a of catalog) for (const b of catalog) for (const floor of floors) for (const mode of modes) {
    const selection: ShareSelection = { a: a.name, b: b.name, environment: floor, mode };
    const result = scoreMatchup(a as never, b as never, { environment: floor, mode, encounter: "face_off" });
    const mirror = a.name === b.name;
    const copy = mirror ? undefined : boutPosterCopy(a, b, selection, result as never);
    entries.push({
      kind: "bout", file: sharePageName(a.name, b.name, floor, mode), html: renderSharePage(selection, base, origin, copy),
      poster: copy ? { file: sharePosterName(a.name, b.name, floor, mode), copy, red: a, blue: b, floor } : null,
    });
  }
  DAILY_BOUTS.forEach((bout, n) => {
    const a = byName.get(bout.a)!, b = byName.get(bout.b)!;
    const copy = dailyPosterCopy(a, b, { a: bout.a, b: bout.b, environment: bout.environment, mode: bout.mode });
    entries.push({
      kind: "daily", file: dailySharePageName(n), html: renderDailyPage(n, bout, base, origin, copy),
      poster: { file: dailyPosterName(n), copy, red: a, blue: b, floor: bout.environment },
    });
  });
  return entries;
}

/**
 * index.html is served for every SPA route, so it must not claim a page-specific og:url or
 * canonical (they would point every route at home). Only the image URLs become absolute here;
 * share/*.html carry their own og:url and canonical. Vite has already expanded %BASE_URL%.
 */
export function rewriteIndexHtml(html: string, base: string, origin?: string): string {
  if (!origin) return html;
  return html.replaceAll(`content="${base}og-image.png"`, `content="${absoluteUrl(origin, `${base}og-image.png`)}"`);
}

/** `origin` is the validated PUBLIC_BASE_URL origin; when undefined, URLs stay relative. */
export function sharePages(origin?: string): Plugin {
  const catalog = JSON.parse(readFileSync(new URL("../api-server/server/traits.json", import.meta.url), "utf8")) as Animal[];
  let base = "/";
  let pages: Map<string, ShareEntry> | undefined;
  let posters: Map<string, PosterEntry> | undefined;
  const load = () => {
    if (!pages || !posters) {
      const list = buildShareEntries(catalog, base, origin);
      pages = new Map(list.map((e) => [e.file, e]));
      posters = new Map(list.flatMap((e) => (e.poster ? [[e.poster.file, e as PosterEntry] as const] : [])));
    }
    return { pages, posters };
  };
  // Loaded on first use: the renderer pulls in satori and the wasm, which plain dev page loads do not need.
  let renderer: Promise<import("./poster").PosterRenderer> | undefined;
  const png = async (e: PosterEntry) => {
    renderer ??= import("./poster").then((m) => m.createPosterRenderer());
    const { red, blue, floor, copy } = e.poster;
    return (await renderer).png(copy, { red, blue, environment: floor });
  };
  return {
    name: "animosity-share-pages",
    configResolved(config) { base = config.base; },
    transformIndexHtml(html) { return rewriteIndexHtml(html, base, origin); },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = new URL(req.url ?? "/", "http://local.invalid").pathname;
        const prefix = `${base}share/`;
        if (!pathname.startsWith(prefix)) return next();
        const name = pathname.slice(prefix.length);
        const all = load();
        const page = all.pages.get(name);
        if (page) {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(page.html);
          return;
        }
        const image = all.posters.get(name);
        if (!image) return next();
        png(image).then((bytes) => { res.setHeader("Content-Type", "image/png"); res.end(bytes); }, next);
      });
    },
    async generateBundle() {
      for (const entry of load().pages.values()) {
        this.emitFile({ type: "asset", fileName: `share/${entry.file}`, source: entry.html });
        if (entry.poster) this.emitFile({ type: "asset", fileName: `share/${entry.poster.file}`, source: await png(entry as PosterEntry) });
      }
    },
  };
}
