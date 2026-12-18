import { frameAt, type Frame, type Timeline } from "./timeline";

const frames = new WeakMap<Timeline, Map<number, Frame>>();

/**
 * `frameAt`, but a timeline's frame at one time is solved once however many reads ask for it: a test that reads both sides at
 * the same instant, or the same instant as the start of one window and the end of the next, pays for it once. A frame is only
 * ever read, so sharing it changes nothing a test can see.
 */
export function frameOnce(tl: Timeline, time: number): Frame {
  let known = frames.get(tl);
  if (!known) frames.set(tl, (known = new Map()));
  let frame = known.get(time);
  if (!frame) known.set(time, (frame = frameAt(tl, time)));
  return frame;
}
