import TimeframePills from "@/components/TimeframePills";

export default function OiChangeSummary({
  summary,
  historyReady,
  historyError = false,
  timeframeLabel,
  timeframe,
  onTimeframeChange,
  windowStartLabel,
  windowEndLabel,
  index,
  expiry,
  pcr,
  lastPullChange,
  availableHistoryMin,
  previousTimestamp,
  currentTimestamp,
  formatDelta,
  formatClock = () => "",
  formatDayLabel = () => "—",
  previousPrice,
  currentPrice,
}) {
  const approximate = Boolean(summary) && !historyReady;
  const price = (value) => (
    Number.isFinite(Number(value)) && Number(value) > 0
      ? Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : "—"
  );
  const metrics = [
    {
      key: "ce",
      label: "Call OI change",
      value: summary ? `${approximate ? "≈ " : ""}${formatDelta(summary.ce)}` : "—",
      percent: summary ? `${approximate ? "≈ " : ""}${summary.cePct.toFixed(2)}% of starting OI` : (historyError ? "History temporarily unavailable" : "Waiting for a prior snapshot"),
    },
    {
      key: "pe",
      label: "Put OI change",
      value: summary ? `${approximate ? "≈ " : ""}${formatDelta(summary.pe)}` : "—",
      percent: summary ? `${approximate ? "≈ " : ""}${summary.pePct.toFixed(2)}% of starting OI` : (historyError ? "History temporarily unavailable" : "Waiting for a prior snapshot"),
    },
  ];

  return (
    <section
      aria-label="Open interest change and timeframe"
      data-testid="oi-change-summary-panel"
      className="mt-3 space-y-3"
    >
      <div className="border-t border-slate-100 pt-3 space-y-3" data-testid="oi-change-timeframe-controls">
        <div className="flex items-center justify-between text-xs font-mono-data text-slate-600">
          <span data-testid="window-start-label">{windowStartLabel}</span>
          <span className="flex-1 mx-3 h-1.5 rounded-full bg-slate-100 relative">
            <span className="absolute inset-y-0 left-0 rounded-full bg-sky-500" style={{ width: "100%" }} />
            <span className="absolute -top-1 left-0 w-3.5 h-3.5 rounded-full bg-sky-500 border-2 border-white shadow" />
            <span className="absolute -top-1 right-0 w-3.5 h-3.5 rounded-full bg-sky-500 border-2 border-white shadow" />
          </span>
          <span data-testid="window-end-label">{windowEndLabel}</span>
        </div>
        <TimeframePills value={timeframe} onChange={onTimeframeChange} />
      </div>

      <div
        aria-label="Open interest change summary"
        data-testid="change-summary"
        className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-700 md:grid-cols-[auto_1fr_1fr] md:gap-6"
      >
      <div className="min-w-0 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <div
            data-testid="change-summary-title"
            className="inline-flex items-center rounded-md bg-gradient-to-br from-emerald-600 to-teal-600 px-3 py-1.5 text-sm font-medium text-white"
          >
            Change on {formatDayLabel(currentTimestamp)}
          </div>
          {typeof pcr === "number" && pcr > 0 && (
            <div
              data-testid="pcr-pill"
              title={`Put/Call OI Ratio for ${index}${expiry ? ` · expiry ${expiry}` : ""} · > 1 = more put OI, < 1 = more call OI`}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono-data text-xs ${
                pcr > 1
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              <span className="text-[9px] uppercase tracking-widest opacity-70">{index} PCR</span>
              <span className="text-sm font-semibold">{pcr.toFixed(2)}</span>
              <span className="text-[10px]">{pcr > 1 ? "▲" : "▼"}</span>
            </div>
          )}
        </div>

        {lastPullChange && (
          <div data-testid="last-pull-change" className="font-mono-data text-xs leading-tight text-slate-500 dark:text-slate-400">
            OI last pulled at <span className="text-slate-900 dark:text-slate-100">{formatClock(lastPullChange.at, true)}</span>
            <br />
            in last {lastPullChange.timeframeLabel}: {" "}
            <span className={lastPullChange.pe >= 0 ? "text-emerald-600" : "text-rose-600"}>PE {formatDelta(lastPullChange.pe)}</span>
            {" · "}
            <span className={lastPullChange.ce >= 0 ? "text-rose-600" : "text-emerald-600"}>CE {formatDelta(lastPullChange.ce)}</span>
          </div>
        )}
      </div>

      <div className="space-y-2 font-mono-data">
        {metrics.map((metric) => (
          <div key={metric.key} data-testid={`summary-${metric.key}`} className="flex items-baseline gap-2 min-w-0">
            <span className="w-32 shrink-0 text-sm text-slate-500 dark:text-slate-400">{metric.label}:</span>
            <span
              className={`text-2xl font-bold leading-none ${
                metric.key === "ce"
                  ? (summary?.ce >= 0 ? "text-rose-600" : "text-emerald-600")
                  : (summary?.pe >= 0 ? "text-emerald-600" : "text-rose-600")
              } ${approximate ? "opacity-60" : ""}`}
              data-testid={`summary-${metric.key}-change`}
              title={approximate ? `Approximate · only ${Number(availableHistoryMin || 0).toFixed(1)} min of history` : undefined}
            >
              {metric.value}
            </span>
            <span className="truncate text-[10px] text-slate-500 dark:text-slate-400">{metric.percent}</span>
          </div>
        ))}
        {!summary && (
          <p className="text-[10px] text-slate-500 dark:text-slate-400" role={historyError ? "alert" : undefined}>
            {historyError
              ? "Current OI is available, but historical snapshots could not be read; change values will return when history storage recovers."
              : "Waiting for a prior snapshot"}
          </p>
        )}
      </div>

      <div className="space-y-2 font-mono-data">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400 sm:w-44 sm:flex-none sm:text-sm">{index} at {formatClock(previousTimestamp, true) || "—"}:</span>
          <span className="shrink-0 text-base font-semibold text-slate-900 dark:text-slate-100 sm:text-lg" data-testid="summary-price-prev">{price(previousPrice)}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400 sm:w-44 sm:flex-none sm:text-sm">{index} at {formatClock(currentTimestamp, true) || "—"}:</span>
          <span className="shrink-0 text-base font-semibold text-slate-900 dark:text-slate-100 sm:text-lg" data-testid="summary-price-now">{price(currentPrice)}</span>
        </div>
        <div className="text-[10px] text-slate-500 dark:text-slate-400">{timeframeLabel} · visible strike range{approximate ? " · history is still warming" : ""}</div>
      </div>
      </div>
    </section>
  );
}
