/** @jsxRuntime automatic */
/** @jsxImportSource react */
/**
 * The SVG for one rig. Each layer is drawn twice: once as a thick ink silhouette, then filled, so a
 * layer has one clean outline and no seams where its joints overlap.
 */
import { memo, type ReactNode } from "react";
import { jointMatrices, neutralPose, shapePoints, type Matrices } from "./pose";
import type { Eyes, Layer, MarkKind, Pose, Rig, Shape, Vec } from "./types";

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

/** Scratch and scuff shapes drawn around their anchor. They stay hidden until the stage shows them. */
const MARKS: Record<MarkKind, { fill: string; shapes: Vec[][] }> = {
  scratch: { fill: "#2A140C", shapes: [-7, 0, 7].map((x): Vec[] => [[x - 3, -8], [x, -7], [x + 4, 8], [x + 1, 7]]) },
  scuff: { fill: "#E6D3A8", shapes: [[[-10, 0], [-6, -4], [1, -3], [2, 2], [-6, 4]], [[0, 1], [5, -5], [10, -2], [9, 3], [3, 4]]] },
};

function Marks({ rig, matrices }: { rig: Rig; matrices: Matrices }) {
  return (Object.keys(MARKS) as MarkKind[]).flatMap((kind) => rig.marks[kind].map((name, slot) => {
    const { joint, at } = rig.anchors[name]!;
    return (
      <g key={`${kind}${slot}`} data-mark={kind} data-slot={slot} data-joint={joint} transform={matrixAttr(matrices[joint]!)} display="none">
        {MARKS[kind].shapes.map((shape, i) => (
          <polygon key={i} points={pointsAttr(shape.map(([x, y]) => [at[0] + x, at[1] + y]))} fill={MARKS[kind].fill} />
        ))}
      </g>
    );
  }));
}

type Group = { joint: string | null; key: string; els: ReactNode[] };

/**
 * One pass of one layer, in groups that each take a single transform. The silhouette is all one ink, so
 * its shapes gather by joint in any order; fills only merge with their neighbours, to keep their stacking.
 */
function groupsFor(rig: Rig, layer: Layer, outline: boolean, matrices: Matrices, eyes: Eyes): Group[] {
  const groups: Group[] = [];
  rig.parts.forEach((part, pi) => {
    if (part.layer !== layer) return;
    part.shapes.forEach((shape, si) => {
      if (outline && shape.detail) return;
      const key = `${pi}.${si}`;
      const el = <ShapeEl key={key} rig={rig} joint={part.joint} shape={shape} matrices={matrices} eyes={eyes} outline={outline} id={key} />;
      // Stretched skin carries its own coordinates, outside any joint.
      if (shape.bind) { groups.push({ joint: null, key, els: [el] }); return; }
      const home = outline ? groups.find((g) => g.joint === part.joint) : groups[groups.length - 1];
      if (home && home.joint === part.joint) home.els.push(el);
      else groups.push({ joint: part.joint, key, els: [el] });
    });
  });
  return groups;
}

export const RigArt = memo(function RigArt({ rig, pose, marks = false }: { rig: Rig; pose?: Pose; marks?: boolean }) {
  const p = pose ?? neutralPose();
  const m = jointMatrices(rig, p);
  return (
    <g data-rig={rig.species}>
      {LAYERS.map((layer) => (
        <g key={layer} data-layer={layer}>
          {[true, false].map((outline) => (
            <g key={String(outline)} data-pass={outline ? "outline" : "fill"}>
              {groupsFor(rig, layer, outline, m, p.eyes).map(({ joint, key, els }) => joint === null
                ? <g key={key}>{els}</g>
                : <g key={key} data-joint={joint} transform={matrixAttr(m[joint]!)}>{els}</g>)}
            </g>
          ))}
        </g>
      ))}
      {marks && <Marks rig={rig} matrices={m} />}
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

/** Sets an attribute only when it differs: an unmoved part costs the browser nothing. */
export function write(el: Element, name: string, value: string) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

/** Shows or hides a drawn element, again without touching what is already right. */
export function show(el: Element, visible: boolean) {
  if (!visible) write(el, "display", "none");
  else if (el.hasAttribute("display")) el.removeAttribute("display");
}

/** Writes a pose straight to the DOM: the per-frame path, with no React render. */
export function paintRig(node: Element, rig: Rig, m: Matrices, eyes: Eyes) {
  let found = targets.get(node);
  // A node reused for another animal holds the old animal's elements and joint names.
  if (!found || found.rig !== rig) targets.set(node, (found = collect(node, rig)));
  const attrs: Record<string, string> = {};
  for (const [el, joint] of found.joints) write(el, "transform", (attrs[joint] ??= matrixAttr(m[joint]!)));
  for (const [el, state] of found.eyes) show(el, state === eyes);
  for (const [el, { joint, shape }] of found.skins) write(el, "points", pointsAttr(shapePoints(shape, joint, m)));
}
