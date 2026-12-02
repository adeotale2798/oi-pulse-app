const TIMEFRAMES = [
  { key: 1, label: "Last 1m", ariaLabel: "Last 1 minute" },
  { key: 3, label: "Last 3m", ariaLabel: "Last 3 minutes" },
  { key: 5, label: "Last 5m", ariaLabel: "Last 5 minutes" },
  { key: 10, label: "Last 10m", ariaLabel: "Last 10 minutes" },
  { key: 15, label: "Last 15m", ariaLabel: "Last 15 minutes" },
  { key: 30, label: "Last 30m", ariaLabel: "Last 30 minutes" },
  { key: 60, label: "Last 1 Hr" },
  { key: 120, label: "Last 2 Hrs", phoneHidden: true },
  { key: 180, label: "Last 3 Hrs" },
  { key: "full", label: "Full Day" },
];

export default function TimeframePills({ value, onChange }) {
  return (
    <div
      role="group"
      aria-label="Select OI timeframe"
      className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:justify-start md:flex-nowrap md:justify-between md:gap-1.5 md:overflow-x-auto"
      data-testid="timeframe-pills"
    >
      {TIMEFRAMES.map((t) => {
        const active = value === t.key;
        return (
          <button
            type="button"
            key={t.key}
            data-testid={`tf-${t.key}`}
            aria-pressed={active}
            aria-label={t.ariaLabel || t.label}
            onClick={() => onChange(t.key)}
            className={`tf-pill ${t.phoneHidden ? "hidden sm:flex" : "flex"} min-h-9 min-w-0 w-full scroll-mt-16 items-center justify-center whitespace-nowrap rounded-md border px-0.5 py-2 font-mono-data text-[9px] tracking-tight transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 focus-visible:ring-offset-1 sm:w-auto sm:px-2.5 sm:py-1.5 sm:text-[11px] sm:tracking-normal ${
              active
                ? "border-transparent bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
