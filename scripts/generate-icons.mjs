// Regenerates the install icons from the favicon mark: `node scripts/generate-icons.mjs`.
// The PNGs in artifacts/fight-club/public/icons/ are committed; run this only when the mark changes.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const frontend = new URL("../artifacts/fight-club/", import.meta.url);
const require = createRequire(new URL("package.json", frontend));
const resvg = await import(require.resolve("@resvg/resvg-wasm"));
const { initWasm, Resvg } = resvg.initWasm ? resvg : resvg.default;
await initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));

const BG = "#16110D";
// The favicon's arch (64-unit box, drawn within x 10..54, y 12..56) and base slab.
const MARK = `<path d="M14 54V30a18 18 0 0 1 36 0v24h-9V30a9 9 0 0 0-18 0v24z" fill="#C99A4E"/><rect x="10" y="52" width="44" height="4" rx="1" fill="#E0B66C"/>`;

// rx 12 is the favicon's rounded tile; rx 0 is a full-bleed square.
const tile = (rx, scale = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${rx}" fill="${BG}"/>` +
  `<g transform="translate(32 33) scale(${scale}) translate(-32 -34)">${MARK}</g></svg>`;

const ICONS = [
  ["icon-192.png", 192, tile(12)],
  ["icon-512.png", 512, tile(12)],
  // Android masks to a circle of 80% of the width; the mark (about 44 x 44 units) is scaled so
  // its corners stay inside that circle.
  ["icon-maskable-512.png", 512, tile(0, 0.72)],
  // iOS rounds the corners itself and paints transparency black, so no rounded tile.
  ["apple-touch-icon.png", 180, tile(0, 0.9)],
];

const outDir = new URL("public/icons/", frontend);
mkdirSync(outDir, { recursive: true });
for (const [name, size, svg] of ICONS) {
  const png = new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
  writeFileSync(new URL(name, outDir), png);
  console.log(`${fileURLToPath(new URL(name, outDir))}  ${size}x${size}  ${png.length} bytes`);
}
