/**
 * The colosseum at night, drawn to the stage's own pixel size: two planes of arches, a bronze-capped
 * arena wall, a lit sand oval and two angular pennants.
 */
import { memo, useId } from "react";
import { rng } from "./effects";

const BRONZE = "#C99A4E";
const BRONZE_DARK = "#7C5A2B";

/** A round-headed opening: straight sides, then a faceted arch. */
function archPath(x: number, base: number, w: number, h: number): string {
  const r = w / 2;
  const spring = base - h + r;
  const pts = [[x, base], [x, spring]];
  for (let i = 1; i < 6; i++) {
    const a = Math.PI + (i * Math.PI) / 6;
    pts.push([x + r + Math.cos(a) * r, spring + Math.sin(a) * r]);
  }
  pts.push([x + w, spring], [x + w, base]);
  return `M${pts.map(([px, py]) => `${px!.toFixed(1)} ${py!.toFixed(1)}`).join(" L")} Z`;
}

function ArchTier({ width, top, bottom, bay, offset, open, pier, face, trim, glow }: {
  width: number; top: number; bottom: number; bay: number; offset: number; open: string; pier: string; face: string; trim: string; glow?: number[];
}) {
  const h = bottom - top;
  const count = Math.ceil(width / bay) + 2;
  return (
    <g>
      <rect x={-20} y={top} width={width + 40} height={h} fill={pier} />
      {Array.from({ length: count }, (_, i) => {
        const x = offset + (i - 1) * bay;
        const w = bay * 0.66;
        const left = x + (bay - w) / 2;
        const lit = glow?.includes(i % 5);
        return (
          <g key={i}>
            <path d={archPath(left - bay * 0.07, bottom, w + bay * 0.14, h * 0.9)} fill={face} />
            <path d={archPath(left, bottom, w, h * 0.82)} fill={open} />
            {lit && <path d={archPath(left + w * 0.18, bottom, w * 0.64, h * 0.52)} fill="#5A2E14" opacity="0.55" />}
            <path d={`M${left + w / 2 - bay * 0.06} ${bottom - h * 0.92} h${bay * 0.12} l${-bay * 0.025} ${h * 0.13} h${-bay * 0.07} Z`} fill={trim} />
          </g>
        );
      })}
      <rect x={-20} y={top} width={width + 40} height={Math.max(3, h * 0.055)} fill={trim} />
      <rect x={-20} y={top + Math.max(3, h * 0.055)} width={width + 40} height={2} fill="#0D0908" />
    </g>
  );
}

function Pennant({ x, top, w, h, main, dark, light, mirror }: {
  x: number; top: number; w: number; h: number; main: string; dark: string; light: string; mirror?: boolean;
}) {
  const s = mirror ? -1 : 1;
  const X = (f: number) => x + s * f * w;
  const body = `${X(0)},${top} ${X(1)},${top} ${X(1.02)},${top + h} ${X(0.5)},${top + h * 0.76} ${X(-0.02)},${top + h * 0.92}`;
  return (
    <g>
      <polygon points={body} fill={main} stroke="#140B07" strokeWidth="2.5" strokeLinejoin="round" />
      <polygon points={`${X(0.54)},${top} ${X(1)},${top} ${X(1.02)},${top + h} ${X(0.5)},${top + h * 0.76}`} fill={dark} />
      <polygon points={`${X(0.08)},${top} ${X(0.24)},${top} ${X(0.18)},${top + h * 0.82} ${X(0.05)},${top + h * 0.86}`} fill={light} opacity="0.8" />
      {/* A diamond boss, the same on both sides. */}
      <polygon points={`${X(0.5)},${top + h * 0.2} ${X(0.78)},${top + h * 0.34} ${X(0.5)},${top + h * 0.48} ${X(0.22)},${top + h * 0.34}`} fill={BRONZE} stroke="#140B07" strokeWidth="1.5" />
      <rect x={Math.min(X(-0.14), X(1.14))} y={top - 6} width={w * 1.28} height={6} fill={BRONZE} stroke="#140B07" strokeWidth="1.5" />
    </g>
  );
}

/** Floor tones from the edge inward: lit sand, or the same rings seen as open water. */
export const SAND = ["#6E4A2C", "#8A5F37", "#A57844", "#BC8F55", "#CCA267"] as const;
export const DEEP = ["#0A2033", "#0D2A42", "#103350", "#133D5E", "#17476C"] as const;

export const ArenaBackdrop = memo(function ArenaBackdrop({ width, height, groundY, flooded = false }: {
  width: number; height: number; groundY: number; flooded?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const H = height, W = width;
  const bay = Math.max(46, Math.min(W / 6.5, 104));
  const wallTop = H * 0.52, wallBottom = H * 0.64;
  const r = rng(11);
  const crowd = Array.from({ length: Math.ceil(W / 9) }, (_, i) => ({ x: i * 9 + r() * 4, h: 4 + r() * 4, tone: ["#3A2A22", "#4A2F24", "#2F2A28", "#57402A"][Math.floor(r() * 4)]! }));
  const specks = Array.from({ length: 46 }, () => ({ x: r() * W, y: wallBottom + 6 + r() * (H - wallBottom - 8), s: 1.5 + r() * 3.5, dark: r() > 0.45 }));
  const floor = flooded ? DEEP : SAND;
  const oval = (rx: number, ry: number, fill: string) => <ellipse cx={W / 2} cy={groundY + H * 0.015} rx={rx} ry={ry} fill={fill} />;

  return (
    <g data-testid="arena-backdrop">
      <rect x={-20} y={-20} width={W + 40} height={H + 40} fill="#110C0B" />
      {/* Far tier. */}
      <ArchTier width={W} top={H * 0.02} bottom={H * 0.25} bay={bay * 0.62} offset={0} open="#080505" pier="#1C1412" face="#271B17" trim="#4E3A22" />
      {/* The crowd on the ledge between the two tiers. */}
      <g>
        <rect x={-20} y={H * 0.25} width={W + 40} height={H * 0.07} fill="#16100E" />
        {crowd.map((c, i) => (
          <polygon key={i} points={`${c.x - 4},${H * 0.31} ${c.x - 2},${H * 0.31 - c.h} ${c.x + 2},${H * 0.31 - c.h} ${c.x + 4},${H * 0.31}`} fill={c.tone} />
        ))}
      </g>
      {/* Near tier, offset half a bay so the two planes read as depth. */}
      <ArchTier width={W} top={H * 0.305} bottom={wallTop} bay={bay} offset={bay / 2} open="#0C0807" pier="#2E201A" face="#47301F" trim={BRONZE_DARK} glow={[1, 3]} />

      {/* Arena wall. */}
      <rect x={-20} y={wallTop} width={W + 40} height={wallBottom - wallTop} fill="#4A2219" />
      {Array.from({ length: Math.ceil(W / (bay * 0.8)) + 1 }, (_, i) => {
        const x = i * bay * 0.8 - bay * 0.2;
        const t = wallTop + (wallBottom - wallTop) * 0.22, b = wallBottom - (wallBottom - wallTop) * 0.16;
        return (
          <g key={i}>
            <polygon points={`${x + 8},${t} ${x + bay * 0.66},${t} ${x + bay * 0.6},${b} ${x + 14},${b}`} fill="#3A1A14" />
            <polygon points={`${x + 8},${t} ${x + bay * 0.66},${t} ${x + bay * 0.63},${t + 3} ${x + 11},${t + 3}`} fill="#6A3424" />
          </g>
        );
      })}
      <rect x={-20} y={wallTop - 3} width={W + 40} height={6} fill={BRONZE} />
      <rect x={-20} y={wallTop + 3} width={W + 40} height={2} fill={BRONZE_DARK} />

      {/* Sand, lit from above in flat rings. */}
      <rect x={-20} y={wallBottom} width={W + 40} height={H - wallBottom + 20} fill={floor[0]} />
      <rect x={-20} y={wallBottom} width={W + 40} height={4} fill="#2A1810" />
      <clipPath id={`sand-${id}`}><rect x={-20} y={wallBottom + 4} width={W + 40} height={H} /></clipPath>
      <g clipPath={`url(#sand-${id})`}>
        {oval(W * 0.66, H * 0.235, floor[1])}
        {oval(W * 0.55, H * 0.185, floor[2])}
        {oval(W * 0.42, H * 0.135, floor[3])}
        {oval(W * 0.26, H * 0.078, floor[4])}
        {!flooded && specks.map((s, i) => (
          <polygon key={i} points={`${s.x},${s.y} ${s.x + s.s * 2.4},${s.y + s.s * 0.2} ${s.x + s.s},${s.y + s.s * 0.8}`}
            fill={s.dark ? "#4E321E" : "#E2BE85"} opacity={s.dark ? 0.4 : 0.5} />
        ))}
      </g>

      {/* Two shafts of light falling on the sand. */}
      <polygon points={`${W * 0.2},-10 ${W * 0.34},-10 ${W * 0.62},${groundY + 8} ${W * 0.16},${groundY + 8}`} fill="#FFD58A" opacity="0.055" />
      <polygon points={`${W * 0.66},-10 ${W * 0.8},-10 ${W * 0.84},${groundY + 8} ${W * 0.38},${groundY + 8}`} fill="#FFD58A" opacity="0.055" />

      <Pennant x={W * 0.045} top={H * 0.075} w={Math.min(38, W * 0.085)} h={H * 0.3} main="#C23B22" dark="#8E2416" light="#EC6A3F" />
      <Pennant x={W * 0.955} top={H * 0.075} w={Math.min(38, W * 0.085)} h={H * 0.3} main="#2D6E9E" dark="#1E4C72" light="#59A3D1" mirror />
    </g>
  );
});
