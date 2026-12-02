import { useEffect, useState } from "react";

export default function HistoryWarmingBanner({
  availableHistoryMin,
  fetchedAt,
  targetMinutes,
  timeframeLabel,
  hasPrevious,
}) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    // Keep the 1-second countdown out of Dashboard's render tree; that page owns the live chart.
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const elapsedSinceFetchSec = Math.max(0, (now - fetchedAt) / 1000);
  const liveAvailableMin = availableHistoryMin + elapsedSinceFetchSec / 60;
  const remainingSec = Math.max(0, Math.round((targetMinutes - liveAvailableMin) * 60));
  const clock = `${Math.floor(remainingSec / 60)}:${String(remainingSec % 60).padStart(2, "0")}`;

  return (
    <div
      data-testid="history-warming-banner"
      className="rounded-md border border-slate-200 bg-slate-50 text-slate-600 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-700 px-3 py-1.5 text-[11px] flex items-center gap-2 flex-wrap max-w-[min(72rem,100%)] mx-auto w-full"
    >
      <span className="inline-block w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
      {hasPrevious ? (
        <span>
          Showing last {liveAvailableMin.toFixed(1)} min (warming to {timeframeLabel}).
          <span className="ml-1 opacity-80">Full compare in {clock}</span>
        </span>
      ) : (
        <span>
          Collecting snapshots for {timeframeLabel} · {liveAvailableMin.toFixed(1)} min so far · unlocks in {clock}
        </span>
      )}
    </div>
  );
}
