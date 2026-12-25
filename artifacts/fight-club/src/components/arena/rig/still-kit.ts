/**
 * What a page needs to draw a still rig, behind one lazy import (`still-load.ts` asks for it): the drawing and the registry that
 * holds the animals. The animals themselves are fetched one at a time, by `loadRigs`, so a page pays only for the ones it shows.
 * Nothing here pulls in the clock, the timeline or the stage.
 */
export { RigFigure } from "./rig-figure";
export { loadRigs } from "./rigs/registry";
