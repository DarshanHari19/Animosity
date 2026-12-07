# Arena Show Phase 6: Share Posters Implementation Plan

> **For agentic workers:** Work task by task, test-first (CLAUDE.md rule 7): failing test, see it fail, minimum code, see it pass, refactor. Don't invoke superpowers skills.

**Goal:** Every share link previews as a 1200 x 630 fight poster. Bout pages show both drawings, names in corner colours, floor, rules, the engine's verdict headline and its explanation sentence. Daily pages show a spoiler-free poster. The Share button uses the native share sheet when there is one.

**Spec:** design section 7 and anti-goals; `docs/ARENA_SHOW_PLAN.md` Phase 6; `docs/VOICE.md`.

## Architecture

- **No change under `artifacts/api-server/server`.** The new backend test lives in `artifacts/api-server/src/` (the test script gains a `src/*.test.ts` glob); `src/static-site.ts` is expected to need no change. No engine, `traits.json`, tier, verdict-text or narration change. The build only *calls* `scoreMatchup`, the same way the Phase 4/5 tests do.
- **Rendering at build time** inside the `sharePages` Vite plugin: `satori` (layout to SVG) then `@resvg/resvg-wasm` (SVG to PNG). Both are pure JS/wasm, no native binaries. Fonts: `@fontsource/cinzel` (700) and `@fontsource/inter` (400, 600) `.woff` files from `node_modules`, no network. Added as `devDependencies` of `@workspace/fight-club` (all its deps are dev deps; the deploy build installs them).
- **Drawings:** the real `AnimalFigure` is rendered with `react-dom/server` `renderToStaticMarkup`, given an `xmlns`, and embedded as an `<img>` data URI. Sizes use the same `cubeRootScale` / `fitFigureScales` / `figureSize` as the VS screen, so the pair is drawn to scale.
- **Poster copy is a pure module** (`src/lib/poster-copy.ts`) from the engine result. The layout tree (`src/lib/poster-tree.ts`) is pure data (plain objects, no JSX), so tests can read every string in it without rendering.
- **Engine sentence:** the headline is `outcomeTitle(outcome)`. The sentence mirrors what the verdict page shows without narration: for gated results the same one-liners the API returns as `explanation` (`routes.ts`); for a floor decision in Arena, the API's environmental sentence; for a favored fighting-ability result, the page's own `"<X> is favored on the scored factors. <Size reason>"`; for even, the page's even sentence. No narration text is ever read.
- **Pages** (all built from `traits.json` x floors x rules):
  - `share/<a>-vs-<b>-<env>.html` stays and means Arena (every old link keeps working; the visitor's `?mode=realistic` still switches the destination).
  - `share/<a>-vs-<b>-<env>-wild.html` is new, with its own verdict and poster, destination `mode=realistic`.
  - `share/daily-<n>.html` for each `DAILY_BOUTS` index, redirecting to `/daily/<n>`. No verdict anywhere in the page or poster.
  - Posters sit beside their page with the same name and `.png`.
  - `og:image` and `twitter:image` point at the page's own poster (absolute with `PUBLIC_BASE_URL`, as today); `og:image:alt` and `twitter:image:alt` describe the matchup.
- **Daily link for index >= list length:** the schedule repeats, so a share link for day `n` points at page `n % length` (same bout).
- **Share button:** `navigator.share({ title, url })` when it exists; user cancel (`AbortError`) is silent; any other failure falls back to the clipboard path with today's status messages. Daily shares carry the spoiler-free title.
- **Server:** `static-site.ts` already serves `share/*.png` as `image/png` with `Cache-Control: public, max-age=3600` (same rule as `og-image.png`) and a 404 (not the SPA shell) for a missing file. Share-page CSP is derived from each page's inline script and style, and pages load no images, so it gains nothing. A backend test locks all of this; change the code only if that test finds a gap.
- **Dev server:** `/share/*.png` is rendered lazily on request.

## Global constraints

- Baseline before this phase: frontend 351 tests, backend 308 (307 pass, 1 skipped). `pnpm build:deploy`: about 2.5 s, `fight-club/dist` 2.3 MB, `api-server/dist` 12 MB. Stop and report if posters add more than 90 s or the output passes 150 MB.
- Poster text: no narration, no `%`, no number that is not in the engine sentence. Wordmark, floor, rules and names carry no digits.
- Existing tests change only where this phase deliberately replaces behaviour: the daily share URL and the realistic share URL. Each is listed in the report.

## Interfaces

```ts
// lib/site-metadata.ts
sharePageName(a, b, env, mode?)            // mode "realistic" appends "-wild"
sharePosterName(a, b, env, mode?)          // same stem, ".png"
dailySharePageName(n) / dailyPosterName(n) // "daily-<n>.html" / ".png"
shareFightUrl(sel, origin, base)           // realistic -> -wild page

// lib/daily.ts
dailyShareUrl(n, origin, base)             // -> <base>share/daily-<n % len>.html

// lib/poster-copy.ts
type PosterCopy = { kind: "bout" | "daily"; red: Animal; blue: Animal; environment; mode;
  eyebrow: string; context: string; headline: string; sentence: string | null; alt: string; description: string };
engineSentence(result, red, blue, sel): string | null
boutPosterCopy(red, blue, sel, result): PosterCopy
dailyPosterCopy(red, blue, sel): PosterCopy      // never takes a result

// lib/poster-tree.ts
posterTree(copy, figures: { red: Figure; blue: Figure }): SatoriNode   // pure
// poster.ts (node only): createPosterRenderer(): { png(copy): Promise<Uint8Array> }
// share-pages.ts: renderSharePage(selection, base, origin?, poster?), renderDailyPage(n, bout, base, origin, poster)
```

## Tasks (tests before code)

### Task 1: URL helpers and Share button
**Files:** `lib/site-metadata.ts`, `lib/daily.ts`, `components/arena/verdict-stage.tsx` and their tests.
- Failing tests: `sharePageName` keeps the old name for Arena and adds `-wild`; poster names; `shareFightUrl` realistic -> `-wild` page, arena unchanged, query kept; `dailyShareUrl` -> `share/daily-<n>.html` and wraps past the list; verdict Share calls `navigator.share` with title and URL when present (bout and daily, daily title has no verdict); silent on `AbortError`; falls back to the clipboard (with its status text) when `share` rejects otherwise or is missing.
- Implement; commit.

### Task 2: Poster copy
**Files:** `lib/poster-copy.ts`, `lib/poster-copy.test.tsx` (real engine and `traits.json`, like `daily.test`).
- Failing tests: for every roster pair x floor x rules (432 x 2), headline equals `outcomeTitle`, sentence matches the engine/page rules above; Arena and wild differ where the engine differs (gorilla vs Komodo on land); every digit run in the sentence comes from the engine's own text; no `%`; daily copy has no outcome title, no sentence, and its strings never contain the favored animal's "favored" phrase or any factor reason.
- Implement; commit.

### Task 3: Poster tree
**Files:** `lib/poster-tree.ts`, test.
- Failing tests: root is 1200 x 630; collects all strings: names, wordmark, eyebrow, context, headline, sentence only, no `%`, and digits only inside the sentence; red and blue name colours are the app's `--red` and `--blue`; figures keep the VS size ratio; daily tree has "Make your call" and no sentence.
- Implement; commit.

### Task 4: Renderer
**Files:** `poster.ts`, test (one real render per floor).
- Failing tests: returns a PNG (magic bytes) of 1200 x 630; two different matchups give different bytes; fonts load from `node_modules`.
- Implement with satori and resvg-wasm; commit.

### Task 5: Share pages
**Files:** `share-pages.ts`, test.
- Failing tests: each page's `og:image`/`twitter:image` is its own poster URL (relative and absolute); alt text names the matchup and verdict; Arena and wild pages differ in headline where the engine differs; old URL set unchanged (every old name still emitted); `-wild` pages emitted; 12 x 12 x 3 x 2 pages; daily pages emitted for every `DAILY_BOUTS` entry and contain no verdict text (title, description, alt, body, script); redirect target is `/daily/<n>`; emitted PNG count equals page count; CSP hash still derivable (`cspForInlineHtml`) and the html loads no images.
- Implement; wire posters into `generateBundle` and the dev middleware; commit.

### Task 6: Static site test
**Files:** `artifacts/api-server/src/share-posters.test.ts` (new; the `src/*.test.ts` glob is added to the package test script, because `server/` is off limits for this phase).
- Test: `share/x.png` -> 200, `image/png`, `Cache-Control: public, max-age=3600`, global CSP and `nosniff` present; missing poster -> 404 not HTML; share page still gets its own hash CSP. Change `src/static-site.ts` only if it fails.

### Task 7: Build, look, report
- `pnpm build:deploy`, time and size, open hippo/lion, gorilla/Komodo (wild), shark/lion deep water and one daily PNG; fix layout; no build output committed; `pnpm test`, `pnpm typecheck`.

## Review Focus (likely user-facing failure modes)

1. **Old shared link previews the wrong ruleset.** A link shared before this phase with `mode=realistic` lands on the Arena page, so its preview shows the Arena verdict while the bout opens in the wild. Unavoidable for old links; new realistic links use `-wild`. Check the new link, the old link and the redirect.
2. **A spoiler leaks from the daily link.** The page title, description, alt text, poster or the old fight URL must not reveal the outcome. Check the verdict Share on a daily and the daily page source.
3. **Poster says something the engine did not.** Wrong sentence for a gated or floor-decided result, a number not in the sentence, or a reason the engine did not score. Check wild no-engagement, no-contest and Arena floor cases.
4. **Preview image missing or stale.** Wrong absolute URL without `PUBLIC_BASE_URL`, base path mistakes, a poster 404 returning the SPA shell, one-hour cache after a redeploy, crawlers needing absolute URLs. Needs a real chat-app check on staging (owner).
5. **Layout breaks for some animals.** Long names (Komodo Dragon, Polar Bear), mirror matches, very unequal sizes (elephant vs Komodo), a tiny animal that vanishes, text overflowing two lines.
6. **Share button regressions.** Native sheet on desktop Safari, user cancelling is treated as an error, the copy status message disappearing, a daily share carrying a spoiler title.
