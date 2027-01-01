/** @jsxRuntime automatic */
/** @jsxImportSource react */
// The pragma lets the share-poster build (which loads files outside the app bundler) compile the JSX.

/** Same box rules as the rig (240 x 140, as wide as its parent), so a figure never moves what is around it. */
const BOX = { display: "block", width: "100%", height: "auto", overflow: "visible" } as const;

/**
 * A figure's place and name with nothing drawn: a faint ground shadow, and nothing that could be mistaken for the animal. It holds the
 * 240 x 140 box while a rig loads, and stays for good where the rig can't be had (the load failed or stalled, the drawing threw, or the
 * animal has no rig yet). The accessible name is the animal's, as the rig's is. `color` is for a standalone image (the poster), where
 * `currentColor` has no page to inherit from.
 */
export function Placeholder({ name, color = "currentColor" }: { name: string; color?: string }) {
  return (
    <svg role="img" aria-label={name} viewBox="0 0 240 140" style={BOX}>
      <ellipse cx="120" cy="136" rx="84" ry="4" fill={color} opacity="0.1" />
    </svg>
  );
}
