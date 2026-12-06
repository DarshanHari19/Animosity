import { useMemo } from "react";
import type { Animal } from "@workspace/api-client-react";
import { boutForIndex, dailyIndex } from "@/lib/daily";
import { dailyStats, readDaily } from "@/lib/daily-storage";
import { MODE_COPY, TERRAINS } from "@/lib/arena";

/** Picker card for today's daily bout: the matchup, floor and rules, the quiet streak, and the way in. */
export function DailyCard({ list, onOpen }: { list: Animal[]; onOpen: () => void }) {
  const { bout, stats } = useMemo(() => {
    const now = new Date();
    return { bout: boutForIndex(dailyIndex(now)), stats: dailyStats(readDaily(), now) };
  }, []);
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
        {stats.playedToday ? "See today's bout" : "Make your call"}
      </button>
    </section>
  );
}
