import { useMemo, useState } from "react";
import { X, TrendingUp, TrendingDown, Filter, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import PageBrandTitle from "@/components/PageBrandTitle";

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }) + " IST";
  } catch {
    return iso;
  }
}

export default function AlertsPanel({
  alerts,
  loadError = null,
  onClear,
  activeIndex,
  showAll: showAllProp,
  canClear = true,
  /** When true, grow with content — parent (RightPanel) owns scrolling. */
  embed = false,
  onOpenTelegramPrefs,
}) {
  const [localShowAll, setLocalShowAll] = useState(true);
  // The API already scopes alerts by role and preferences; keep its returned
  // indices visible unless the user explicitly narrows the panel.
  const filterEnabled = !!activeIndex && !localShowAll && !showAllProp;
  const filtered = useMemo(() => {
    if (!filterEnabled) return alerts;
    return alerts.filter((a) => a.index === activeIndex);
  }, [alerts, filterEnabled, activeIndex]);

  const list = (
    <div className={`${embed ? "p-2" : "p-2"} space-y-2`}>
      {filtered.length === 0 ? (
        <div className="text-xs text-slate-400 text-center py-6">
          {filterEnabled ? `No alerts for ${activeIndex} yet.` : "No alerts yet."}
        </div>
      ) : (
        filtered.map((a) => {
          const isShift = a.type === "oi_shift";
          const bullish = !isShift && a.direction?.toLowerCase().includes("bullish");
          return (
            <div
              key={a.alert_id || a.created_at + a.index}
              data-testid="alert-item"
              className={`border rounded-sm p-2 ${
                isShift
                  ? "border-amber-200 bg-amber-50"
                  : bullish ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50"
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  {isShift ? (
                    <Activity className="w-3 h-3 text-amber-700" />
                  ) : bullish ? (
                    <TrendingUp className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <TrendingDown className="w-3 h-3 text-rose-600" />
                  )}
                  <span>{a.index}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {a.sample ? (
                    <span
                      className="rounded-sm border border-violet-200 bg-violet-50 px-1 py-0.5 text-[8px] font-bold uppercase tracking-wider text-violet-700"
                      data-testid="sample-alert-badge"
                    >
                      Sample
                    </span>
                  ) : null}
                  <span className="text-[10px] text-slate-500 font-mono-data">
                    {formatTime(a.created_at)}
                  </span>
                </div>
              </div>
              {isShift ? (
                <>
                  <div className="mt-1 text-[11px] font-semibold text-amber-900">
                    OI Shift · {a.side} {a.direction}
                  </div>
                  <div className="mt-1 text-[10px] text-slate-600 font-mono-data">
                    {Math.abs(Number(a.value) || 0).toLocaleString("en-IN")} contracts · {a.window} min · ATM {a.atm}
                  </div>
                  {a.price != null && (
                    <div className="mt-1 text-[10px] text-slate-500 font-mono-data">
                      Price {Number(a.price).toFixed(2)}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="text-[11px] text-slate-700 mt-1">{a.direction}</div>
                  <div className="text-[10px] text-slate-500 font-mono-data mt-1">
                    Price {a.price?.toFixed?.(2)} · ATM {a.atm} · {a.strikes?.length ?? 0} strikes
                  </div>
                </>
              )}
            </div>
          );
        })
      )}
    </div>
  );

  return (
    <div
      className={`bg-white border border-slate-200 rounded-md ${
        embed ? "" : "h-full min-h-0 flex flex-col max-h-[70vh]"
      }`}
      data-testid="alerts-panel"
    >
      <div className="p-3 border-b border-slate-200 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <PageBrandTitle title="Alerts" testId="alerts-page-title" />
          {filtered.length > 0 && (
            <span className="text-[10px] font-mono-data bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded-sm">
              {filtered.length}
            </span>
          )}
          {activeIndex && (
            <span className="text-[10px] font-mono-data bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded-sm">
              {filterEnabled ? activeIndex : "ALL"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {activeIndex && (
            <Button
              data-testid="btn-toggle-alerts-scope"
              size="sm"
              variant="ghost"
              className="h-6 text-[11px] px-2"
              onClick={() => setLocalShowAll((v) => !v)}
              title={filterEnabled ? "Show all indices" : `Show only ${activeIndex}`}
            >
              <Filter className="w-3 h-3 mr-1" />
              {filterEnabled ? "All" : activeIndex}
            </Button>
          )}
          {typeof onOpenTelegramPrefs === "function" && (
            <Button
              data-testid="btn-alerts-telegram"
              size="sm"
              variant="ghost"
              className="h-6 text-[11px] px-2"
              onClick={onOpenTelegramPrefs}
              title="Telegram when Chrome is closed"
            >
              Telegram
            </Button>
          )}
          {canClear && (
          <Button
            data-testid="btn-clear-alerts"
            size="sm"
            variant="ghost"
            className="h-6 text-xs"
            onClick={onClear}
          >
            <X className="w-3 h-3 mr-1" /> Clear
          </Button>
          )}
        </div>
      </div>
      {typeof onOpenTelegramPrefs === "function" && (
        <p className="px-3 py-2 text-[11px] text-slate-600 border-b border-sky-100 bg-sky-50/80" data-testid="alerts-closed-chrome-note">
          Phone alerts when Chrome is closed: use <b>Telegram</b>. Browser banners only fire while this tab is open. iOS needs the site on the Home Screen for any browser push.
        </p>
      )}
      {loadError ? (
        <p
          className="px-3 py-2 text-[11px] text-rose-700 border-b border-rose-100 bg-rose-50 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200"
          role="status"
          aria-live="polite"
          data-testid="alerts-load-error"
        >
          {loadError}
        </p>
      ) : null}
      {embed ? list : (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {list}
        </div>
      )}
    </div>
  );
}
