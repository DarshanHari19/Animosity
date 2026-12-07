import { useEffect, useMemo, useState } from "react";
import type { Animal } from "@workspace/api-client-react";
import { boutForIndex, dailyIndex, localDateString } from "@/lib/daily";
import { dailyStats, readDaily } from "@/lib/daily-storage";
import { MODE_COPY, TERRAINS } from "@/lib/arena";

/**
 * Picker card for today's daily bout: the matchup, floor and rules, the quiet streak, and the way in.
 * It reads the date and storage when the picker mounts and again whenever the tab becomes visible,
 * so a tab left open past midnight shows the new day's bout.
 */
export function DailyCard({ list, onOpen }: { list: Animal[]; onOpen: () => void }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") setTick((t) => t + 1); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  const { bout, stats, played } = useMemo(() => {
    const now = new Date();
    const n = dailyIndex(now);
    const data = readDaily();
    // Played means a call on today's date about today's bout (a moved epoch leaves older records unlocking nothing).
    return { bout: boutForIndex(n), stats: dailyStats(data, now), played: data.calls[localDateString(now)]?.n === n };
  }, [tick]);
  const names = new Set(list.map((x) => x.name));
  if (!names.has(bout.a) || !names.has(bout.b)) return null;
  return (
    <section aria-labelledby="daily-title" className="panel daily-card" data-testid="card-daily">
      <div className="daily-card-text">
        <div id="daily-title" className="eyebrow" style={{ color: "var(--bronze)" }}>Today's bout</div>
        <div className="display daily-card-names" data-testid="text-daily-bout">{bout.a} vs {bout.b}</div>
        <div className="muted" style={{ fontSize: 14 }}>{TERRAINS[bout.environment].name} · {MODE_COPY[bout.mode].rules}</div>
        {stats.streak > 0 && (
          <div className="dim" style={{ fontSize: 14 }} data-testid="text-daily-streak">
            Streak: {stats.streak} {stats.streak === 1 ? "day" : "days"} · {stats.right} right {stats.right === 1 ? "call" : "calls"}
          </div>
        )}
      </div>
      <button type="button" className="btn btn-primary daily-card-btn" onClick={onOpen} data-testid="button-daily">
        {played ? "See today's bout" : "Make your call"}
      </button>
    </section>
  );
}
