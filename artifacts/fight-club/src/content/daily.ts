import type { Env, Mode } from "@/lib/arena";

/**
 * The daily bout schedule: one entry per local calendar date, counted from DAILY_EPOCH.
 * When the list runs out it repeats from the start (see `boutForIndex`).
 *
 * DAILY_EPOCH is the launch date, chosen by the owner. Changing it only moves
 * which entry is today's; stored call records carry their own dates, so streaks are unaffected.
 *
 * Curation (enforced by daily.test.tsx through the real engine): every entry resolves to "favored"
 * or "even" with a scored advantage, never a gated outcome; no mirror matches; no pairing repeats
 * within 14 days; every animal, floor and ruleset appears. Blurbs are optional framing only
 * (docs/VOICE.md): no reasons, no numbers, no hint of the result.
 */
export const DAILY_EPOCH = "2026-12-07";

export type DailyBout = { a: string; b: string; environment: Env; mode: Mode; blurb?: string };

export const DAILY_BOUTS: readonly DailyBout[] = [
  { a: "Hippopotamus", b: "Lion", environment: "land", mode: "forced_fight" },
  { a: "Polar bear", b: "Rhinoceros", environment: "land", mode: "realistic" },
  { a: "African bush elephant", b: "Grizzly bear", environment: "land", mode: "forced_fight" },
  { a: "Tiger", b: "Gorilla", environment: "land", mode: "realistic", blurb: "Big cat versus great ape." },
  { a: "Saltwater crocodile", b: "Komodo dragon", environment: "land", mode: "forced_fight", blurb: "Two reptiles, one dry arena." },
  { a: "Great white shark", b: "Orca", environment: "deep_water", mode: "realistic" },
  { a: "Rhinoceros", b: "Saltwater crocodile", environment: "land", mode: "forced_fight" },
  { a: "Lion", b: "Grizzly bear", environment: "shallow_water", mode: "realistic" },
  { a: "Gorilla", b: "Saltwater crocodile", environment: "land", mode: "forced_fight" },
  { a: "Tiger", b: "Great white shark", environment: "deep_water", mode: "realistic" },
  { a: "African bush elephant", b: "Hippopotamus", environment: "land", mode: "forced_fight" },
  { a: "Komodo dragon", b: "Polar bear", environment: "deep_water", mode: "realistic" },
  { a: "African bush elephant", b: "Gorilla", environment: "land", mode: "forced_fight" },
  { a: "Rhinoceros", b: "Hippopotamus", environment: "shallow_water", mode: "realistic" },
  { a: "Orca", b: "Polar bear", environment: "deep_water", mode: "forced_fight" },
  { a: "Komodo dragon", b: "Tiger", environment: "land", mode: "realistic" },
  { a: "Orca", b: "Grizzly bear", environment: "deep_water", mode: "forced_fight" },
  { a: "Lion", b: "Hippopotamus", environment: "land", mode: "realistic" },
  { a: "Great white shark", b: "Saltwater crocodile", environment: "deep_water", mode: "forced_fight" },
  { a: "Grizzly bear", b: "Polar bear", environment: "shallow_water", mode: "realistic" },
  { a: "Rhinoceros", b: "Lion", environment: "land", mode: "forced_fight" },
  { a: "Tiger", b: "African bush elephant", environment: "shallow_water", mode: "realistic" },
  { a: "Gorilla", b: "Komodo dragon", environment: "land", mode: "forced_fight" },
  { a: "Hippopotamus", b: "Great white shark", environment: "deep_water", mode: "realistic" },
  { a: "Tiger", b: "Gorilla", environment: "shallow_water", mode: "forced_fight" },
  { a: "Saltwater crocodile", b: "Orca", environment: "deep_water", mode: "realistic" },
  { a: "Rhinoceros", b: "Komodo dragon", environment: "shallow_water", mode: "forced_fight" },
  { a: "Polar bear", b: "African bush elephant", environment: "land", mode: "realistic" },
  { a: "Grizzly bear", b: "Lion", environment: "land", mode: "forced_fight" },
  { a: "Great white shark", b: "Orca", environment: "deep_water", mode: "forced_fight" },
  { a: "Tiger", b: "Lion", environment: "shallow_water", mode: "realistic" },
  { a: "Grizzly bear", b: "Hippopotamus", environment: "land", mode: "forced_fight" },
  { a: "Saltwater crocodile", b: "Komodo dragon", environment: "shallow_water", mode: "realistic" },
  { a: "Grizzly bear", b: "Gorilla", environment: "land", mode: "forced_fight" },
  { a: "African bush elephant", b: "Rhinoceros", environment: "shallow_water", mode: "realistic" },
  { a: "Polar bear", b: "Orca", environment: "deep_water", mode: "realistic" },
  { a: "African bush elephant", b: "Lion", environment: "land", mode: "forced_fight" },
  { a: "Polar bear", b: "Great white shark", environment: "deep_water", mode: "realistic" },
  { a: "Hippopotamus", b: "Rhinoceros", environment: "shallow_water", mode: "forced_fight" },
  { a: "Komodo dragon", b: "Gorilla", environment: "land", mode: "realistic" },
  { a: "Saltwater crocodile", b: "Tiger", environment: "deep_water", mode: "forced_fight" },
  { a: "Lion", b: "Saltwater crocodile", environment: "shallow_water", mode: "realistic" },
  { a: "Orca", b: "African bush elephant", environment: "deep_water", mode: "forced_fight" },
  { a: "Tiger", b: "Grizzly bear", environment: "land", mode: "realistic" },
  { a: "Great white shark", b: "Komodo dragon", environment: "deep_water", mode: "forced_fight" },
  { a: "Polar bear", b: "Rhinoceros", environment: "shallow_water", mode: "realistic" },
  { a: "Hippopotamus", b: "Gorilla", environment: "land", mode: "forced_fight" },
  { a: "Tiger", b: "Orca", environment: "deep_water", mode: "realistic" },
  { a: "Gorilla", b: "Lion", environment: "shallow_water", mode: "forced_fight" },
  { a: "Great white shark", b: "African bush elephant", environment: "deep_water", mode: "realistic" },
  { a: "Hippopotamus", b: "Komodo dragon", environment: "land", mode: "forced_fight" },
  { a: "Grizzly bear", b: "Rhinoceros", environment: "shallow_water", mode: "realistic" },
  { a: "Polar bear", b: "Saltwater crocodile", environment: "land", mode: "forced_fight" },
  { a: "Saltwater crocodile", b: "Great white shark", environment: "deep_water", mode: "realistic" },
  { a: "African bush elephant", b: "Gorilla", environment: "shallow_water", mode: "forced_fight" },
  { a: "Hippopotamus", b: "Orca", environment: "deep_water", mode: "realistic" },
  { a: "Tiger", b: "Komodo dragon", environment: "land", mode: "forced_fight" },
  { a: "Lion", b: "Rhinoceros", environment: "shallow_water", mode: "realistic" },
  { a: "Grizzly bear", b: "Tiger", environment: "land", mode: "forced_fight" },
  { a: "Polar bear", b: "Great white shark", environment: "deep_water", mode: "forced_fight" },
  { a: "Hippopotamus", b: "Saltwater crocodile", environment: "shallow_water", mode: "realistic" },
  { a: "African bush elephant", b: "Orca", environment: "deep_water", mode: "realistic" },
  { a: "Grizzly bear", b: "Komodo dragon", environment: "land", mode: "forced_fight" },
  { a: "Lion", b: "Gorilla", environment: "shallow_water", mode: "realistic" },
  // Roster batch 1, appended after the first 64 entries: days 0-63 (2026-12-07 to 2027-02-08) keep their
  // bouts, and the rotation changes from day 64 (2027-02-09), which used to wrap back to the first bout.
  { a: "Spotted hyena", b: "Lion", environment: "land", mode: "realistic" },
  { a: "Pantanal jaguar", b: "Tiger", environment: "land", mode: "forced_fight" },
  { a: "American plains bison", b: "Polar bear", environment: "deep_water", mode: "forced_fight" },
  { a: "Gray wolf", b: "Grizzly bear", environment: "land", mode: "forced_fight" },
  { a: "Pantanal jaguar", b: "Lion", environment: "shallow_water", mode: "realistic" },
  { a: "Spotted hyena", b: "Komodo dragon", environment: "shallow_water", mode: "realistic" },
  { a: "American plains bison", b: "Lion", environment: "land", mode: "forced_fight" },
  { a: "Gray wolf", b: "Polar bear", environment: "deep_water", mode: "realistic" },
];
