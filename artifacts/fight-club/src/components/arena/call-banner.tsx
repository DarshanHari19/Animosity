import type { RingCall } from "@/lib/announcer";

/**
 * The ring announcer's call, in its own reserved row above the stage so it can never cover a figure,
 * a hit mark or the meter. Decorative: aria-hidden, no live region (the narration beat stays the one
 * polite live region, and a call carries nothing the narration, meter or verdict doesn't already say).
 * Under reduced motion the text just swaps, with no animation class.
 */
export function CallBanner({ call, reducedMotion }: { call: RingCall | null; reducedMotion: boolean }) {
  return (
    <div className="call-row" data-testid="call-row">
      {call && (
        <div key={call.text} aria-hidden="true" className={`call-banner${reducedMotion ? "" : " pop"}`}
          data-testid="call-banner" data-event={call.event}>{call.text}</div>
      )}
    </div>
  );
}
