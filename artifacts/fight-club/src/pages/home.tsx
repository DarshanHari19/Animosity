import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { useCreateFight, useGetAnimals, getGetAnimalsQueryKey } from "@workspace/api-client-react";
import type { Animal, FightResponse } from "@workspace/api-client-react";
import { PickerStage } from "@/components/arena/picker-stage";
import { VsStage } from "@/components/arena/vs-stage";
import { BoutStage } from "@/components/arena/bout-stage";
import { claimBout } from "@/components/arena/rig/lazy-stage";
import type { Species } from "@/components/arena/rig/types";
import { VerdictStage } from "@/components/arena/verdict-stage";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { usePageMetadata } from "@/hooks/use-page-metadata";
import { fightTitle, SITE_TITLE } from "@/lib/site-metadata";
import { readSelectionFromUrl, scoreCall, selectionSearch, skipsBout, TERRAINS, type Call, type Selection, type Stage } from "@/lib/arena";
import { boutForIndex, dailyIndex, dailyPath, localDateString, parseDailyPath } from "@/lib/daily";
import { dailyStats, readDaily, recordDailyCall } from "@/lib/daily-storage";

function errorMessage(err: unknown): string {
  const e = err as { data?: { error?: string; code?: string }; message?: string } | null;
  const msg = e?.data?.error ?? e?.message ?? "Unknown error";
  return e?.data?.code ? `${msg} (${e.data.code})` : msg;
}

// Development only: `?fixture=bout` answers the fight from a canned one (lib/dev-fixture.ts), for the screenshots, which block every
// write. A production build sees DEV as false and drops this, the module and the check below.
const devFixture = import.meta.env.DEV ? () => import("@/lib/dev-fixture") : null;

/** A stage-independent snapshot: later picker edits never relabel a submitted bout. */
type FightState = {
  id: number; sel: Selection; status: "pending" | "done" | "error";
  response: FightResponse | null; error: string | null;
  /** The player's VS-screen call, held for the verdict. A new bout starts without one. */
  call: Call | null;
  /**
   * Set for a daily bout: its day number, the local date it was entered on if it was that day's own
   * daily (null for an older one, which never records), and whether the call is locked in on this device.
   */
  daily: { n: number; date: string | null; locked: boolean } | null;
};
type HistoryState = { animosityStage: Stage; prev?: Stage };

const DEFAULT_SEL: Selection = { a: "", b: "", environment: "land", mode: "forced_fight" };
const BASE = import.meta.env.BASE_URL;
/** A day number from a URL: a future or missing one is today's. */
function resolveDay(n: number | null): number {
  const today = dailyIndex(new Date());
  return n !== null && n <= today ? n : today;
}
/** A normal bout's URL. Leaving a daily goes back to the app's home path, so a reload never replays the daily. */
const urlFor = (sel: Partial<Selection>) => {
  const path = parseDailyPath(window.location.pathname, BASE) ? BASE : window.location.pathname;
  return `${path}${selectionSearch(sel)}`;
};
/** The URL a held bout lives at: a daily keeps its own number and no query. */
const fightUrl = (f: Pick<FightState, "sel" | "daily">) => (f.daily ? dailyPath(f.daily.n, BASE) : urlFor(f.sel));

function validSelection(list: Animal[], search: string): { sel: Selection; complete: boolean } {
  const p = readSelectionFromUrl(search);
  const names = new Set(list.map((x) => x.name));
  const sel: Selection = {
    a: p.a && names.has(p.a) ? p.a : "",
    b: p.b && names.has(p.b) ? p.b : "",
    environment: p.environment ?? DEFAULT_SEL.environment,
    mode: p.mode ?? DEFAULT_SEL.mode,
  };
  return { sel, complete: sel.a !== "" && sel.b !== "" && !!p.environment && !!p.mode };
}

export default function Home() {
  const animals = useGetAnimals({ query: { queryKey: getGetAnimalsQueryKey() } });
  const createFight = useCreateFight();
  const reducedMotion = useReducedMotion();
  // Whether this visit opened a daily is read once from the URL; the same component serves "/" and "/daily/<n>".
  const [dailyRoute] = useState(() => parseDailyPath(window.location.pathname, BASE));
  const [sel, setSelState] = useState<Selection>(() => (dailyRoute ? DEFAULT_SEL : { ...DEFAULT_SEL, ...readSelectionFromUrl(window.location.search) }));
  const [dailySummary, setDailySummary] = useState<{ streak: number; right: number } | null>(null);
  const [stage, setStage] = useState<Stage>("picker");
  const [fight, setFight] = useState<FightState | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(false);
  const fightRef = useRef(fight);
  fightRef.current = fight;
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const mutateRef = useRef(createFight.mutateAsync);
  mutateRef.current = createFight.mutateAsync;
  // Read once: the picker rewrites the query string as it goes.
  const fixtureRef = useRef(devFixture !== null && new URLSearchParams(window.location.search).get("fixture") === "bout");
  // Tells a run that drives the page (the screenshots) that the fixture is answering, apart from anything the bout says. Development only.
  useEffect(() => {
    // The explicit guard is what lets a production build drop this whole effect.
    if (!import.meta.env.DEV || !fixtureRef.current) return;
    document.documentElement.dataset.devFixture = "bout";
    return () => { delete document.documentElement.dataset.devFixture; };
  }, []);
  const list = animals.data ?? [];
  const titleSelection = fight?.sel ?? sel;
  usePageMetadata(list.some(animal => animal.name === titleSelection.a) && list.some(animal => animal.name === titleSelection.b)
    ? fightTitle(titleSelection) : SITE_TITLE);

  const go = useCallback((next: Stage, url: string, replace = false) => {
    const state: HistoryState = { animosityStage: next, prev: replace ? (window.history.state as HistoryState | null)?.prev : stageRef.current };
    if (replace) window.history.replaceState(state, "", url);
    else window.history.pushState(state, "", url);
    stageRef.current = next;
    setStage(next);
  }, []);

  /** A new bout starts without a call; Try again passes the same bout's call and daily back in. */
  const start = useCallback((snapshot: Selection, call: Call | null = null, daily: FightState["daily"] = null) => {
    const id = ++requestId.current;
    setFight({ id, sel: snapshot, status: "pending", response: null, error: null, call, daily });
    const data = {
      animalA: snapshot.a, animalB: snapshot.b, environment: snapshot.environment,
      mode: snapshot.mode, encounter: "face_off",
    } as const;
    (fixtureRef.current && devFixture ? devFixture().then((m) => m.fixtureFight(data)) : mutateRef.current({ data })).then(
      (response) => {
        if (id !== requestId.current || !mounted.current) return;
        setFight((f) => (f && f.id === id ? { ...f, status: "done", response } : f));
      },
      (err: unknown) => {
        if (id !== requestId.current || !mounted.current) return;
        setFight((f) => (f && f.id === id ? { ...f, status: "error", error: errorMessage(err) } : f));
      },
    );
  }, []);

  const resetToPicker = useCallback(() => {
    requestId.current += 1; // Any in-flight response is now stale.
    setFight(null);
  }, []);

  /**
   * Opens a daily on the VS screen (never the bout or verdict) and prefetches its fight like any bout.
   * Today's already-recorded call comes back locked. Returns false if the roster lacks the day's animals.
   */
  const enterDaily = useCallback((roster: Animal[], route: { n: number | null }, replace = true): boolean => {
    const now = new Date();
    const today = dailyIndex(now);
    const n = resolveDay(route.n);
    const bout = boutForIndex(n);
    const names = new Set(roster.map((x) => x.name));
    if (!names.has(bout.a) || !names.has(bout.b)) return false;
    const snapshot: Selection = { a: bout.a, b: bout.b, environment: bout.environment, mode: bout.mode };
    const date = n === today ? localDateString(now) : null;
    // Locked only by a call on this date about this same bout (a moved epoch leaves old records unlocking nothing).
    const record = date !== null && readDaily().calls[date]?.n === n ? readDaily().calls[date] : undefined;
    setSelState(snapshot);
    start(snapshot, record?.call ?? null, { n, date, locked: !!record });
    go("vs", dailyPath(n, BASE), replace);
    return true;
  }, [start, go]);

  // Late responses after unmount are ignored. This is a flag, not a bump of requestId, so that StrictMode's mount, cleanup, mount
  // (which keeps refs, state and the autoChecked guard below, and so never starts the opening bout twice) doesn't turn the one
  // request already sent for a shared link or a daily into a stale one.
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Validate URL selections once animals load; a complete shared link starts the bout.
  const autoChecked = useRef(false);
  useEffect(() => {
    if (autoChecked.current || !animals.isSuccess || !animals.data) return;
    autoChecked.current = true;
    if (dailyRoute && enterDaily(animals.data, dailyRoute)) return;
    const { sel: valid, complete } = validSelection(animals.data, window.location.search);
    setSelState(valid);
    window.history.replaceState({ animosityStage: "picker" } satisfies HistoryState, "", urlFor(valid));
    if (complete && stageRef.current === "picker") {
      start(valid);
      go("bout", urlFor(valid));
    }
  }, [animals.isSuccess, animals.data, start, go, dailyRoute, enterDaily]);

  // Browser Back/Forward moves between stages.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const next = (e.state as HistoryState | null)?.animosityStage ?? "picker";
      // A history entry whose URL names a different bout than the one held (after Swap the floor) has no bout to show.
      const held = fightRef.current;
      // Landing on a daily URL that isn't the daily held re-enters that daily on its VS screen.
      const route = parseDailyPath(window.location.pathname, BASE);
      if (route && animals.data && resolveDay(route.n) !== held?.daily?.n && enterDaily(animals.data, route)) return;
      const p = readSelectionFromUrl(window.location.search);
      const stale = !!held && (held.daily ? !route
        : p.a !== held.sel.a || p.b !== held.sel.b || p.environment !== held.sel.environment || p.mode !== held.sel.mode);
      if (next === "picker" || !held || stale) {
        resetToPicker();
        const data = animals.data;
        if (data) setSelState(validSelection(data, window.location.search).sel);
        if (next !== "picker") window.history.replaceState({ animosityStage: "picker" } satisfies HistoryState, "", window.location.href);
        stageRef.current = "picker";
        setStage("picker");
        return;
      }
      stageRef.current = next;
      setStage(next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [animals.data, resetToPicker, enterDaily]);

  // Gated outcomes have no bout to watch.
  useEffect(() => {
    if (stage === "bout" && fight?.status === "done" && fight.response && skipsBout(fight.response)) {
      go("verdict", fightUrl(fight), true);
    }
  }, [stage, fight, go]);

  // A daily verdict records today's call (the first call of the day is locked) and reads the streak back.
  useEffect(() => {
    if (stage !== "verdict" || !fight?.daily || !fight.response) return;
    const now = new Date();
    // Recorded under the date the daily was entered, even if the verdict lands after midnight.
    if (fight.call !== null && fight.daily.date !== null) {
      const score = scoreCall(fight.call, fight.response.result.outcome, fight.sel);
      if (score === "right" || score === "wrong") {
        const kept = recordDailyCall(fight.daily.date, { n: fight.daily.n, call: fight.call, result: score }).calls[fight.daily.date];
        // Another tab may have locked a different call first; the verdict shows the one on record.
        // Either way the call is now locked, so Back to the VS screen shows it that way.
        if (kept && (kept.call !== fight.call || !fight.daily.locked)) {
          setFight((f) => (f && f.id === fight.id && f.daily ? { ...f, call: kept.call, daily: { ...f.daily, locked: true } } : f));
        }
      }
    }
    const { streak, right } = dailyStats(readDaily(), now);
    setDailySummary({ streak, right });
  }, [stage, fight]);

  useEffect(() => { document.documentElement.scrollTop = 0; }, [stage]);

  const setSel = (patch: Partial<Selection>) => {
    const next = { ...sel, ...patch };
    setSelState(next);
    window.history.replaceState({ animosityStage: "picker" } satisfies HistoryState, "", urlFor(next));
  };

  const onStart = () => {
    const snapshot = { ...sel };
    start(snapshot);
    go("vs", urlFor(snapshot));
  };
  const toPicker = () => {
    const f = fightRef.current;
    if (f) setSelState(f.sel);
    resetToPicker();
    go("picker", urlFor(f?.sel ?? sel));
  };
  const onChangeFighters = () => {
    if ((window.history.state as HistoryState | null)?.prev === "picker") window.history.back();
    else toPicker();
  };

  const byName = (n: string) => list.find((x) => x.name === n);
  const red = fight ? byName(fight.sel.a) : undefined;
  const blue = fight ? byName(fight.sel.b) : undefined;

  // While the VS screen shows, hold a claim on what the bout will need (the stage, the clock, the two animals, and the measuring a
  // first layout on this floor asks for), so the arena's first paint isn't the stage's cold start. The arena joins the same load; it is
  // let go of when the selection changes or the screen is left. A failed fetch is no reason to hold anything back: the bout falls back
  // on its own, and the next claim after a failure is a new attempt.
  const vsRed = stage === "vs" ? red?.name : undefined;
  const vsBlue = stage === "vs" ? blue?.name : undefined;
  const vsFloor = stage === "vs" && fight ? TERRAINS[fight.sel.environment].floor : undefined;
  useEffect(() => {
    if (!vsRed || !vsBlue || !vsFloor) return;
    const claim = claimBout([vsRed, vsBlue] as Species[], vsFloor);
    claim.ready.catch(() => {});
    return claim.release;
  }, [vsRed, vsBlue, vsFloor]);

  if (stage !== "picker" && fight && red && blue) {
    const wrap = (node: ReactElement) => <main className={reducedMotion ? "reduced-motion" : undefined}>{node}</main>;
    if (stage === "vs") {
      return wrap(<VsStage sel={fight.sel} red={red} blue={blue} call={fight.call}
        daily={fight.daily ? { today: fight.daily.date !== null, blurb: boutForIndex(fight.daily.n).blurb, locked: fight.daily.locked } : null}
        onCall={(call) => setFight((f) => (f ? { ...f, call } : f))} onChange={onChangeFighters} onRing={() => {
        const f = fightRef.current;
        if (f?.status === "done" && f.response && skipsBout(f.response)) go("verdict", fightUrl(f));
        else go("bout", fightUrl(fight));
      }} />);
    }
    if (stage === "verdict" && fight.response) {
      return wrap(<VerdictStage key={fight.id} sel={fight.sel} red={red} blue={blue} response={fight.response} call={fight.call}
        daily={fight.daily} streak={fight.daily ? dailySummary : null}
        onSwap={(next) => { start(next); go("vs", urlFor(next)); }} onNew={toPicker} />);
    }
    return wrap(<BoutStage key={fight.id} sel={fight.sel} red={red} blue={blue} response={fight.response}
      error={fight.error} onRetry={() => start(fight.sel, fight.call, fight.daily)} reducedMotion={reducedMotion}
      onVerdict={() => go("verdict", fightUrl(fight))} onChange={onChangeFighters} />);
  }

  return (
    <main className={reducedMotion ? "reduced-motion" : undefined}>
      <PickerStage list={list} loading={animals.isLoading}
        error={animals.isError ? errorMessage(animals.error) : null} onRetry={() => animals.refetch()}
        sel={sel} setSel={setSel} onStart={onStart} onDaily={() => enterDaily(list, { n: null }, false)} />
    </main>
  );
}
