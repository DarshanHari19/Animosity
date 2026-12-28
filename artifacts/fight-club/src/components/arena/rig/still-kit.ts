/**
 * What a page needs to draw a still rig, behind one lazy import (`still-load.ts` asks for it): the drawing, with the art and the
 * posing it uses. The animals themselves are fetched one at a time through the registry, so a page pays only for the ones it shows.
 * Nothing here pulls in the clock, the timeline or the stage.
 */
export { RigFigure, rigFigureBottom } from "./rig-figure";
