/**
 * Device-only mute switch for the ring announcer. Default is on (not muted). The stored value is
 * `{ version: 1, muted: boolean }`; anything else (bad JSON, another version, no storage) reads as on.
 */
export const ANNOUNCER_STORAGE_KEY = "animosity.announcer.v1";

function storage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function readAnnouncerMuted(): boolean {
  try {
    const raw = storage()?.getItem(ANNOUNCER_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { version?: unknown; muted?: unknown } | null;
    return parsed?.version === 1 && parsed.muted === true;
  } catch { return false; }
}

export function writeAnnouncerMuted(muted: boolean): void {
  try { storage()?.setItem(ANNOUNCER_STORAGE_KEY, JSON.stringify({ version: 1, muted })); } catch { /* private mode: the choice just isn't remembered */ }
}
