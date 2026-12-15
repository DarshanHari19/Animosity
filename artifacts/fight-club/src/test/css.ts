/**
 * Reads the values out of inline CSS, so tests assert on numbers instead of on how one jsdom
 * version happens to write them (29: `translate(110px, 0px)`, `minmax(0, 1fr)`; 31: `translate(110px)`,
 * `minmax(0px, 1fr)`). Anything unexpected throws rather than being skipped over.
 */

const NUMBER = String.raw`-?(?:\d+(?:\.\d+)?|\.\d+)`;
/** A px length; zero may be written without its unit. */
const PX = String.raw`(?:${NUMBER}px|0)`;

const TRANSFORM = new RegExp(String.raw`^translate\((${PX})(?:, (${PX}))?\) rotate\((${NUMBER})deg\)$`);

/** `translate(x, y) rotate(r)`: x and y in px, r in degrees. An omitted y is zero, as in CSS. */
export function parseTransform(css: string): { x: number; y: number; rotate: number } {
  const match = TRANSFORM.exec(css);
  if (!match) throw new Error(`unrecognised transform: "${css}"`);
  return { x: parseFloat(match[1]!), y: parseFloat(match[2] ?? "0"), rotate: parseFloat(match[3]!) };
}

export type GridTrack = { px: number } | { minPx: number; fr: number };

const TRACK = new RegExp(String.raw`(?:(${NUMBER})px|minmax\((${PX}), (${NUMBER})fr\))(?: |$)`, "y");

/** A track list made of fixed `Npx` and `minmax(Npx, Nfr)` tracks. */
export function parseGridTracks(css: string): GridTrack[] {
  const tracks: GridTrack[] = [];
  TRACK.lastIndex = 0;
  do {
    const match = TRACK.exec(css);
    if (!match) throw new Error(`unrecognised grid tracks: "${css}"`);
    const [, px, min, fr] = match;
    tracks.push(px !== undefined ? { px: parseFloat(px) } : { minPx: parseFloat(min!), fr: parseFloat(fr!) });
  } while (TRACK.lastIndex < css.length);
  return tracks;
}

/**
 * The most a number can move when written with six significant digits, as browsers and jsdom 31
 * do for CSS values: half a unit in the sixth digit.
 */
export function sixFigureError(value: number): number {
  return value === 0 ? 0 : 0.5 * 10 ** (Math.floor(Math.log10(Math.abs(value))) - 5);
}

/** Whether `actual` is `expected`, either in full or rounded to six significant digits. */
export function isSixFigureRounding(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) <= sixFigureError(expected);
}
