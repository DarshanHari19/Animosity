// `pnpm screenshots`: full-page PNGs of the picker, the VS screen and How it works
// at phone, tablet and desktop widths, for agents (and people) to check layout.
// Target: --base-url (or --base-url=x), then SCREENSHOT_BASE_URL, then http://localhost:$WEB_PORT
// (default 5173). It does NOT start the dev server; run `pnpm dev` first, or point it at staging.
// Uses the installed system Chrome (playwright-core, channel "chrome"); nothing is downloaded.
//
// SAFETY: this script must NEVER request a verdict, because that triggers a paid model call.
// Clicking "Start the bout" already sends POST /api/fight (narration + Jev), before the VS screen
// shows, so every request whose method is not GET or HEAD (any path) is aborted at the
// browser-context level before any navigation (fail closed), and service workers are blocked.
// The VS screen renders without the fight response. A page.on("request") guard counts every
// such write request; any not matched by an abort (reached = writes - blocked) fails the run.
// It clicks "Ring the bell" (button-ring) only to capture the bout stage; that sends no request.
//
// The live bout and the verdict are reached through the dev-only fixture (`/?fixture=bout`, src/lib/dev-fixture.ts): the page answers
// the fight itself from a canned response, so there is still no write and no model call. It only exists on the dev server (a production
// build ignores the parameter), so those shots are skipped, with a note, against a production URL (the page marks the document while the fixture is on); where it is
// on, a bout, a stage, a running clock or a verdict that doesn't come fails the run. It also shoots an ocean bout (bout-deep_water) for two animals that fight there.
import "./load-env.mjs";
import { mkdirSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const VIEWPORTS = [
  [360, 640],
  [390, 844],
  [768, 1024],
  [1280, 800],
];

// Optional flag/env helpers: `--name value` or `--name=value`.
function flagValue(name) {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === `--${name}`) {
      const v = args[i + 1];
      if (v === undefined || v === "" || v.startsWith("--")) die(`--${name} needs a value.`);
      return v;
    }
    if (args[i].startsWith(`--${name}=`)) {
      const v = args[i].slice(name.length + 3);
      if (v === "" || v.startsWith("--")) die(`--${name} needs a value.`);
      return v;
    }
  }
  return undefined;
}

// `--pair "Animal A,Animal B"` (or SCREENSHOT_PAIR) picks the VS-screen matchup; names must match
// the picker options exactly. Default: Hippopotamus vs Lion.
const pairRaw = flagValue("pair") || process.env.SCREENSHOT_PAIR || "Hippopotamus,Lion";
const PAIR = pairRaw.split(",").map((s) => s.trim());
if (PAIR.length !== 2 || PAIR.some((s) => !s)) die(`--pair needs exactly two animal names separated by a comma: "${pairRaw}"`);
// `--out <dir>` (or SCREENSHOT_OUT) overrides the output directory (default: screenshots/).
const outRaw = flagValue("out") || process.env.SCREENSHOT_OUT;
const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const outAbs = outRaw ? resolve(REPO_ROOT, outRaw) : resolve(REPO_ROOT, "screenshots");
const outRel = relative(REPO_ROOT, outAbs);
if (outRel === ".." || outRel.startsWith("../") || isAbsolute(outRel)) {
  die(`--out must stay inside the repo (${REPO_ROOT}); "${outRaw}" resolves to ${outAbs}.`);
}
const OUT_DIR = outAbs.replace(/\/*$/, "/");

function die(msg) {
  console.error(msg);
  process.exit(1);
}

function baseUrl() {
  const args = process.argv.slice(2);
  let flag;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--base-url") {
      flag = args[i + 1];
      if (flag === undefined || flag === "" || flag.startsWith("--")) die("--base-url needs a value.");
      break;
    }
    if (args[i].startsWith("--base-url=")) {
      flag = args[i].slice("--base-url=".length);
      if (flag === "" || flag.startsWith("--")) die("--base-url needs a value.");
      break;
    }
  }
  const raw = flag || process.env.SCREENSHOT_BASE_URL || `http://localhost:${process.env.WEB_PORT || "5173"}`;
  let url;
  try {
    url = new URL(raw);
  } catch {
    die(`Invalid base URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") die(`Base URL must be http(s): ${raw}`);
  url.search = "";
  url.hash = "";
  return url.href.replace(/\/+$/, "");
}

const base = baseUrl();
mkdirSync(OUT_DIR, { recursive: true });

let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
} catch (err) {
  die(`Could not launch system Chrome (install Google Chrome): ${err.message}`);
}

const failures = [];
let blocked = 0;
let writes = 0;

try {
  const probe = await fetch(base, { signal: AbortSignal.timeout(10_000) }).catch((err) => err);
  if (probe instanceof Error || !probe.ok) {
    console.error(
      `Cannot reach ${base} (${probe instanceof Error ? probe.cause?.code || probe.message : probe.status}). ` +
        `Start the frontend (pnpm dev) or pass --base-url / SCREENSHOT_BASE_URL.`,
    );
    process.exitCode = 1;
  } else {
    console.log(`Target: ${base}`);
    console.log(`Pair: ${PAIR[0]} vs ${PAIR[1]}`);
    console.log("screen             viewport    scrollH  viewH  fits");

    const isWrite = (req) => req.method() !== "GET" && req.method() !== "HEAD";

    const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const shoot = async (page, screen, [w, h]) => {
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      // The figures are rigs fetched on first sight, with a placeholder until then: shoot them drawn, not waiting.
      await page.waitForFunction(() => !document.querySelector('[data-still="loading"]'), null, { timeout: 10_000 });
      await page.waitForTimeout(800); // let entrance animations and layout settle
      const scrollH = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.screenshot({ path: `${OUT_DIR}${screen}-${w}x${h}.png`, fullPage: true });
      console.log(
        `${screen.padEnd(18)} ${`${w}x${h}`.padEnd(11)} ${String(scrollH).padStart(7)}  ${String(h).padStart(5)}  ${scrollH <= h ? "yes" : "no"}`,
      );
    };

    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp[0], height: vp[1] },
        serviceWorkers: "block",
      });
      try {
        // Block every non-GET/HEAD request before any navigation (see SAFETY above).
        await context.route("**/*", (route) => {
          if (isWrite(route.request())) {
            blocked++;
            return route.abort();
          }
          return route.continue();
        });
        const page = await context.newPage();
        page.on("request", (req) => {
          if (isWrite(req)) writes++;
        });

        await page.goto(base + "/", { waitUntil: "domcontentloaded" });
        await page.getByTestId("slot-a").waitFor({ timeout: 20_000 });
        await page.waitForFunction(
          () => document.querySelectorAll("[data-testid^=tile-]").length > 0,
          null,
          { timeout: 20_000 },
        );
        const valid = await page.$$eval("[data-testid^=tile-] .tile-name", (els) =>
          els.map((e) => e.textContent.trim()).filter(Boolean),
        );
        const unknown = PAIR.filter((n) => !valid.includes(n));
        if (unknown.length) {
          die(`Unknown animal name(s) in --pair: ${unknown.map((n) => `"${n}"`).join(", ")}. Valid names: ${valid.join(", ")}`);
        }
        await shoot(page, "picker", vp);
        // The top of the picker as a visitor first sees it: the Today's bout card (viewport only).
        await page.getByTestId("card-daily").waitFor({ timeout: 20_000 });
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `${OUT_DIR}picker-top-${vp[0]}x${vp[1]}.png`, fullPage: false });

        // Activate each corner, then tap its fighter (works for a mirror pair too).
        await page.getByTestId("slot-a").click();
        await page.getByTestId(`tile-${slug(PAIR[0])}`).click();
        await page.getByTestId("slot-b").click();
        await page.getByTestId(`tile-${slug(PAIR[1])}`).click();
        await page.getByTestId("button-terrain-land").click();
        await page.getByTestId("mode-forced-fight").click(); // "Arena"
        await shoot(page, "picker-picked", vp);
        await page.getByTestId("button-start").click(); // its POST /api/fight is aborted
        await page.getByTestId("stage-vs").waitFor({ timeout: 20_000 });
        await shoot(page, "vs", vp);
        // Picking a call is client state only; it sends nothing.
        await page.getByTestId("call-a").click();
        await shoot(page, "vs-call", vp);

        // "Ring the bell" only switches the UI to the bout stage (no request); the fight response is
        // blocked, so the stage shows its error panel with both fighters standing on the floor.
        await page.getByTestId("button-ring").click();
        await page.getByTestId("arena-stage").waitFor({ timeout: 20_000 });
        await shoot(page, "bout", vp);

        // The live bout and the verdict, from the dev fixture: it answers in the page, so nothing is sent.
        const fixtureBout = async ({ pair, environment, finish }) => {
          await page.goto(base + "/?fixture=bout", { waitUntil: "domcontentloaded" });
          // Whether the fixture is on is told by the page itself, which marks the document while it answers (development only, so a
          // production build never has the mark): not by what the narration says. Without the mark there is no fixture and no bout to
          // reach, and that is the one case that is skipped. With it, everything below must happen, or the run fails.
          const fixtureOn = await page.waitForFunction(() => document.documentElement.dataset.devFixture === "bout", null, { timeout: 8_000 })
            .then(() => true, () => false);
          if (!fixtureOn) {
            console.log(`fixture bout (${environment}): skipped (the page does not mark the dev fixture: not the dev server)`);
            return false;
          }
          await page.getByTestId("slot-a").waitFor({ timeout: 20_000 });
          await page.waitForFunction(() => document.querySelectorAll("[data-testid^=tile-]").length > 0, null, { timeout: 20_000 });
          await page.getByTestId("slot-a").click();
          await page.getByTestId(`tile-${slug(pair[0])}`).click();
          await page.getByTestId("slot-b").click();
          await page.getByTestId(`tile-${slug(pair[1])}`).click();
          await page.getByTestId(`button-terrain-${environment}`).click();
          await page.getByTestId("mode-forced-fight").click();
          await page.getByTestId("button-start").click();
          await page.getByTestId("stage-vs").waitFor({ timeout: 20_000 });
          await page.getByTestId("button-ring").click();
          // The fixture's response must be what played: its first line of narration says it is canned.
          await page.waitForFunction(
            () => (document.querySelector('[data-testid="text-beat"]')?.textContent ?? "").startsWith("Fixture"), null, { timeout: 20_000 },
          ).catch(() => { throw new Error(`the dev fixture is on, but its bout did not play (${pair.join(" v ")}, ${environment})`); });
          await page.getByTestId("rig-stage").waitFor({ timeout: 20_000 });
          // The clock starts on the stage's first frame; pause there and step to a blow, so the shot is the same every run.
          await page.waitForSelector('[data-testid="arena-stage"][data-clock="running"]', { timeout: 20_000 });
          await page.getByTestId("button-play-pause").click();
          for (let i = 0; i < 2; i++) await page.getByTestId("button-next").click();
          await shoot(page, finish ? "bout-live" : `bout-${environment}`, vp);
          if (!finish) return true;
          // The finish: on to the last beat, played to its settle, then held for the shot.
          for (let i = 0; i < 3; i++) await page.getByTestId("button-next").click();
          await page.getByTestId("button-play-pause").click();
          await page.waitForTimeout(1900);
          await page.getByTestId("button-play-pause").click();
          await shoot(page, "bout-finish", vp);
          await page.getByTestId("button-skip").click();
          await page.getByTestId("stage-verdict").waitFor({ timeout: 20_000 });
          await shoot(page, "verdict", vp);
          return true;
        };
        await fixtureBout({ pair: PAIR, environment: "land", finish: true });
        // The same stage in deep water, with two animals that can fight there: its own run, whatever the land one did.
        await fixtureBout({ pair: ["Orca", "Great white shark"], environment: "deep_water", finish: false });

        // A daily link opens on its VS screen (fight POST blocked as above); the verdict is never shown.
        await page.goto(base + "/daily", { waitUntil: "domcontentloaded" });
        await page.getByTestId("text-vs-daily").waitFor({ timeout: 20_000 });
        await page.evaluate(() => window.scrollTo(0, 0));
        await shoot(page, "daily-vs", vp);

        await page.goto(base + "/how-it-works", { waitUntil: "domcontentloaded" });
        await page.getByTestId("text-how-title").waitFor({ timeout: 20_000 });
        await shoot(page, "how-it-works", vp);

        await page.goto(base + "/fighters", { waitUntil: "domcontentloaded" });
        await page.getByTestId("list-fighter-cards").waitFor({ timeout: 20_000 });
        await shoot(page, "fighters", vp);
      } catch (err) {
        failures.push(`${vp[0]}x${vp[1]}: ${err.message.split("\n")[0]}`);
      } finally {
        await context.close();
      }
    }

    const reached = writes - blocked;
    console.log(`API writes blocked: ${blocked}, reached network: ${reached}`);
    if (reached > 0) {
      failures.push(`${reached} write request(s) reached the network`);
    }
    if (failures.length) {
      console.error("Screenshot run failed:");
      for (const f of failures) console.error(`  - ${f}`);
      process.exitCode = 1;
    } else {
      console.log(`PNGs written to ${OUT_DIR}`);
    }
  }
} catch (err) {
  console.error(`Screenshot run failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
