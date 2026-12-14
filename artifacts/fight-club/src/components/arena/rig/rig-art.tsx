/**
 * The SVG for one rig. Each layer is drawn twice: once as a thick ink silhouette, then filled, so a
 * layer has one clean outline and no seams where its joints overlap.
 */
import { memo } from "react";
import { jointMatrices, neutralPose, shapePoints, type Matrices } from "./pose";
import type { Eyes, Layer, Pose, Rig, Shape } from "./types";

const LAYERS: Layer[] = ["far", "back", "main", "near"];
/** Outline widths in screen pixels, so tiny and huge animals get the same crisp line. */
export const OUTLINE = 4.5;
const EDGE = 1.6;

const num = (v: number) => Math.round(v * 1000) / 1000;
export const matrixAttr = (m: readonly number[]) => `matrix(${m.map(num).join(" ")})`;
export const pointsAttr = (p: readonly (readonly number[])[]) => p.map(([x, y]) => `${num(x!)},${num(y!)}`).join(" ");

function ShapeEl({ rig, joint, shape, matrices, eyes, outline, id }: {
  rig: Rig; joint: string; shape: Shape; matrices: Matrices; eyes: Eyes; outline: boolean; id: string;
}) {
  const ink = rig.palette.ink;
  // Skin stretched between two joints is written in stage-of-art coordinates, outside any joint group.
  const points = shape.bind ? shapePoints(shape, joint, matrices) : shape.pts;
  const paint = outline
    ? { fill: ink, stroke: ink, strokeWidth: OUTLINE }
    : shape.edge
      ? { fill: rig.palette[shape.fill], stroke: ink, strokeWidth: EDGE }
      : { fill: rig.palette[shape.fill] };
  return (
    <polygon points={pointsAttr(points)} {...paint} strokeLinejoin="round" vectorEffect="non-scaling-stroke"
      data-eyes={shape.eyes} data-skin={shape.bind ? id : undefined}
      display={shape.eyes && shape.eyes !== eyes ? "none" : undefined} />
  );
}

export const RigArt = memo(function RigArt({ rig, pose }: { rig: Rig; pose?: Pose }) {
  const p = pose ?? neutralPose();
  const m = jointMatrices(rig, p);
  return (
    <g data-rig={rig.species}>
      {LAYERS.map((layer) => (
        <g key={layer} data-layer={layer}>
          {[true, false].map((outline) => (
            <g key={String(outline)}>
              {rig.parts.map((part, pi) => part.layer !== layer ? null : part.shapes.map((shape, si) => {
                if (outline && shape.detail) return null;
                const el = <ShapeEl rig={rig} joint={part.joint} shape={shape} matrices={m} eyes={p.eyes} outline={outline} id={`${pi}.${si}`} />;
                return shape.bind
                  ? <g key={`${pi}.${si}`}>{el}</g>
                  : <g key={`${pi}.${si}`} data-joint={part.joint} transform={matrixAttr(m[part.joint]!)}>{el}</g>;
              }))}
            </g>
          ))}
        </g>
      ))}
    </g>
  );
});

type Targets = {
  rig: Rig;
  joints: [Element, string][];
  eyes: [Element, string][];
  skins: [Element, { joint: string; shape: Shape }][];
};
const targets = new WeakMap<Element, Targets>();

function collect(node: Element, rig: Rig): Targets {
  return {
    rig,
    joints: [...node.querySelectorAll("[data-joint]")].map((el) => [el, el.getAttribute("data-joint")!]),
    eyes: [...node.querySelectorAll("[data-eyes]")].map((el) => [el, el.getAttribute("data-eyes")!]),
    skins: [...node.querySelectorAll("[data-skin]")].map((el) => {
      const [pi, si] = el.getAttribute("data-skin")!.split(".").map(Number);
      const part = rig.parts[pi!]!;
      return [el, { joint: part.joint, shape: part.shapes[si!]! }];
    }),
  };
}

/** Writes a pose straight to the DOM: the per-frame path, with no React render. */
export function paintRig(node: Element, rig: Rig, m: Matrices, eyes: Eyes) {
  let found = targets.get(node);
  // A node reused for another animal holds the old animal's elements and joint names.
  if (!found || found.rig !== rig) targets.set(node, (found = collect(node, rig)));
  for (const [el, joint] of found.joints) el.setAttribute("transform", matrixAttr(m[joint]!));
  for (const [el, state] of found.eyes) {
    if (state === eyes) el.removeAttribute("display");
    else el.setAttribute("display", "none");
  }
  for (const [el, { joint, shape }] of found.skins) el.setAttribute("points", pointsAttr(shapePoints(shape, joint, m)));
}
