import type { Beat } from "@workspace/api-client-react";
import { describe, expect, it } from "vitest";
import { ENVIRONMENTS, MODES, type Env, type Mode } from "@/lib/arena";
import { hitMarksAt } from "@/lib/hit-marks";
// The real engine and the real roster: these tests only observe them.
import { scoreMatchup } from "../../../../../api-server/server/engine";
import traits from "../../../../../api-server/server/traits.json";
import { buildBout, marksAt, type BoutInput } from "./bout";
import { BEAT_MS, totalMs } from "./clock";
import { SPECIES } from "./rigs";
import { layoutScene } from "./scene";
import { buildTimeline, frameAt } from "./timeline";
import type { Species } from "./types";

type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];
const animal = (name: Species) => roster.find((a) => a.name === name)!;

/** The shape the narrator returns: beats only for a favored or even verdict, finish by the winner or nobody. */
function fight(red: Species, blue: Species, environment: Env, mode: Mode): BoutInput {
  const { outcome } = scoreMatchup(animal(red), animal(blue), { environment, mode, encounter: "face_off" });
  const winner = outcome.kind === "favored" ? outcome.animal : null;
  const beat = (action: Beat["action"], who: string | null): Beat => ({ action, animal: who, text: `${action}.`, facts_used: [] });
  const beats = outcome.kind === "favored" || outcome.kind === "even"
    ? [beat("approach", red), beat("charge", blue), beat("dodge", red), beat("bite", winner ?? blue), beat("finish", winner)]
    : [];
  return { beats, outcome, mode, environment, red, blue };
}

const ALL = SPECIES.flatMap((red) => SPECIES.flatMap((blue) => ENVIRONMENTS.flatMap((env) => MODES.map((mode) => fight(red, blue, env, mode)))));
const describeFight = (f: BoutInput) => `${f.red} v ${f.blue}, ${f.environment}, ${f.mode}, ${f.outcome.kind}`;
const frameAtEnd = (input: BoutInput) => {
  const bout = buildBout(input);
  const scene = layoutScene({ width: 920, height: 440 },
    { species: input.red as Species, mass: animal(input.red as Species).mass_kg },
    { species: input.blue as Species, mass: animal(input.blue as Species).mass_kg });
  const tl = buildTimeline(scene, bout.segments, 1);
  return { bout, tl, end: frameAt(tl, tl.total) };
};

/** Bouts by species pair: one case each, since solving a pair's takes a while. Built from the list itself, so
 *  splitting it can't drop any. */
function byPair(fights: BoutInput[]): [string, BoutInput[]][] {
  const pairs = new Map<string, BoutInput[]>();
  for (const f of fights) pairs.set(`${f.red} v ${f.blue}`, [...(pairs.get(`${f.red} v ${f.blue}`) ?? []), f]);
  return [...pairs];
}
const NARRATED = ALL.filter((f) => f.beats.length);
const UNMIRRORED = NARRATED.filter((f) => f.red !== f.blue);

describe("beat adapter", () => {
  it("sees favored, even and unscored outcomes in the rigged roster", () => {
    expect(new Set(ALL.map((f) => f.outcome.kind)).size).toBeGreaterThan(1);
    expect(ALL.some((f) => f.outcome.kind === "favored" && f.mode === "forced_fight")).toBe(true);
    expect(ALL.some((f) => f.outcome.kind === "favored" && f.mode === "realistic")).toBe(true);
    expect(ALL.some((f) => f.outcome.kind === "even")).toBe(true);
  });

  it("knocks down only on a favored forced-fight finish, and only the loser", () => {
    for (const input of ALL) {
      if (!input.beats.length) continue;
      const where = describeFight(input);
      const last = buildBout(input).segments.at(-1)!;
      const mirror = input.red === input.blue;
      const eligible = !mirror && input.outcome.kind === "favored" && input.mode === "forced_fight";
      expect(last.action === "finish", where).toBe(eligible);
      if (eligible) expect(last.actor, where).toBe(input.outcome.kind === "favored" && input.outcome.animal === input.red ? "red" : "blue");
      else if (!mirror && input.outcome.kind === "favored") expect(last.action, where).toBe("drive_off");
      else expect(last, where).toMatchObject({ action: "breakoff", actor: null });
    }
  });

  it.each(byPair(UNMIRRORED))("ends on screen the way the verdict says: %s", (_, fights) => {
    for (const input of fights) {
      const where = describeFight(input);
      const { bout, end } = frameAtEnd(input);
      const last = bout.segments.at(-1)!;
      const down = (["red", "blue"] as const).filter((s) => end.fighters[s].pose.eyes === "dazed");
      expect(down, where).toEqual(last.action === "finish" ? [last.actor === "red" ? "blue" : "red"] : []);
    }
  });

  it.each(byPair(NARRATED))("never lands a blow on a finish that is not a knockdown: %s", (_, fights) => {
    for (const input of fights) {
      const { tl, bout } = frameAtEnd(input);
      if (bout.segments.at(-1)!.action === "finish") continue;
      const start = tl.segments.at(-1)!.start;
      for (let t = start; t <= start + BEAT_MS; t += 100) expect(frameAt(tl, t).fx.burst, describeFight(input)).toBeNull();
    }
  });

  it("names no actor in a mirror match and marks nobody", () => {
    const input = fight("Lion", "Lion", "land", "forced_fight");
    const bout = buildBout(input);
    expect(bout.segments.map((s) => s.actor)).toEqual(input.beats.map(() => null));
    expect(marksAt(bout, 99)).toEqual({ red: [], blue: [] });
  });

  it("copes with a beat that names nobody", () => {
    const input = fight("Lion", "Saltwater crocodile", "land", "forced_fight");
    const bout = buildBout({ ...input, beats: [{ action: "grapple", animal: null, text: "x", facts_used: [] }] });
    expect(bout.segments).toMatchObject([{ action: "grapple", actor: null }]);
  });

  it("is an idle, zero-length bout when narration is empty", () => {
    const bout = buildBout({ ...fight("Lion", "Saltwater crocodile", "land", "forced_fight"), beats: [] });
    expect(bout.segments).toEqual([]);
    expect(totalMs(bout.segments.length)).toBe(0);
  });

  it("marks exactly who the live bout marks", () => {
    const input = fight("Lion", "Saltwater crocodile", "land", "forced_fight");
    const bout = buildBout(input);
    for (let through = -1; through < input.beats.length; through++) {
      expect(marksAt(bout, through)).toEqual(hitMarksAt(input.beats, through, { red: input.red, blue: input.blue }));
    }
  });

  it("seeds effects from the bout and the beat, so a replay looks the same", () => {
    const input = fight("Lion", "Saltwater crocodile", "land", "forced_fight");
    const seeds = buildBout(input).segments.map((s) => s.seed);
    expect(buildBout({ ...input }).segments.map((s) => s.seed)).toEqual(seeds);
    expect(new Set(seeds).size).toBe(seeds.length);
    expect(buildBout({ ...input, mode: "realistic" }).segments[0]!.seed).not.toBe(seeds[0]);
    expect(buildBout({ ...input, environment: "shallow_water" }).segments[0]!.seed).not.toBe(seeds[0]);
  });
});
