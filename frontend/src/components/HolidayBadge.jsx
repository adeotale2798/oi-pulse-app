import { useMemo, useState, useRef, useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { CalendarClock, AlertTriangle, ChevronDown } from "lucide-react";
import { nextHolidayInfo, upcomingHolidays, formatDatePretty, subscribeHolidays } from "@/lib/holidays";
import usePortaledMenu from "@/hooks/usePortaledMenu";

const MENU_WIDTH = 288;

/**
 * Next NSE holiday tile. Click opens an in-place dropdown — never switches dashboard tabs.
 */
export default function HolidayBadge({ onOpenCalendar, open, onOpenChange }) {
  const [calTick, setCalTick] = useState(0);
  useEffect(() => subscribeHolidays(() => setCalTick((n) => n + 1)), []);
  const info = nextHolidayInfo();
  const upcoming = upcomingHolidays();
  const anchorRef = useRef(null);
  const panelRef = useRef(null);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  const { pos, place } = usePortaledMenu({
    open,
    onClose: close,
    anchorRef,
    panelRef,
    width: MENU_WIDTH,
    align: "right",
  });

  const extras = upcoming.filter((h) => !info || h.date !== info.date).slice(0, 8);
  const tileBase =
    "oi-info-tile w-full min-h-[76px] rounded-md border px-2 py-1.5 text-left transition-colors flex flex-col gap-1 cursor-pointer overflow-hidden";

  const toggle = (e) => {
    e?.stopPropagation?.();
    if (!open) place();
    onOpenChange(!open);
  };

  const urgent = info && (info.status === "today" || info.status === "tomorrow");
  const cls = !info
    ? "border-slate-200 bg-white text-slate-600"
    : urgent
      ? "border-rose-500 bg-rose-50 text-rose-800 shadow-[0_0_0_2px_rgba(244,63,94,0.15)]"
      : info.status === "this-week"
        ? "border-amber-300 bg-amber-50 text-amber-800"
        : "border-slate-200 bg-white text-slate-600";

  const relative = !info
    ? null
    : info.status === "today"
      ? "TODAY"
      : info.status === "tomorrow"
        ? "TOMORROW"
        : `in ${info.daysAway} days`;
  const title = info
    ? `${info.name} — ${formatDatePretty(info.date)}${info.longWeekend ? " · Long weekend · extra theta" : ""}`
    : "Upcoming NSE holidays";

  return (
    <div className={`relative w-full h-full overflow-visible ${open ? "z-40" : "z-10"}`} data-testid="holiday-badge-wrap">
      <div
        ref={anchorRef}
        role="button"
        tabIndex={0}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle(e);
          }
        }}
        data-testid="holiday-badge"
        className={`${tileBase} ${cls}`}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <div className="flex items-center gap-1 text-[9px] uppercase tracking-wide opacity-80">
          {urgent ? <AlertTriangle className="w-3 h-3" /> : <CalendarClock className="w-3 h-3" />}
          <span className="truncate">{info ? `Next Holiday · ${relative}` : "Next Holiday"}</span>
          <span className="ml-auto inline-flex items-center gap-0.5 opacity-70">
            {extras.length > 0 ? `+${extras.length}` : null}
            <ChevronDown className={`w-2.5 h-2.5 transition-transform ${open ? "rotate-180" : ""}`} />
          </span>
        </div>
        {info ? (
          <>
            <div className="text-[12px] font-semibold font-mono-data leading-tight truncate" data-testid="holiday-badge-date">
              {formatDatePretty(info.date)}
            </div>
            <div className="flex min-w-0 items-center gap-1 text-[11px] leading-tight" data-testid="holiday-badge-name">
              <span className="min-w-0 truncate">{info.name}</span>
              {info.longWeekend ? (
                <span
                  className="shrink-0 whitespace-nowrap rounded bg-amber-100 px-1 text-[8px] font-semibold uppercase text-amber-800"
                  data-testid="holiday-long-weekend"
                >
                  Long weekend
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <div className="text-[10px] font-semibold leading-snug truncate">No upcoming holiday</div>
            <div className="text-[9px] leading-tight opacity-60">Tap for the holiday list</div>
          </>
        )}
      </div>

      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          data-testid="holiday-dropdown"
          role="menu"
          className="fixed rounded-md border border-slate-200 bg-white shadow-xl z-[240] overflow-y-auto overscroll-contain"
          style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-2 border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-500 flex items-center justify-between">
            <span>Upcoming NSE holidays</span>
            <button type="button" className="text-slate-400 hover:text-slate-800" onClick={close}>✕</button>
          </div>
          <div className="divide-y divide-slate-100">
            {(info ? [info, ...extras] : extras).map((h) => (
              <div key={h.date + h.name} data-testid="holiday-dropdown-item" className="px-3 py-2 flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium text-slate-900 truncate">{h.name}</div>
                  <div className="text-[10px] text-slate-500">{formatDatePretty(h.date)}</div>
                </div>
                <div className="text-[10px] text-slate-600 font-mono-data whitespace-nowrap">
                  {h.daysAway != null ? `in ${h.daysAway}d` : h.date}
                </div>
              </div>
            ))}
            {!info && extras.length === 0 && (
              <div className="px-3 py-3 text-[11px] text-slate-500">No weekday holidays on the NSE calendar.</div>
            )}
          </div>
          {typeof onOpenCalendar === "function" && (
            <div className="px-3 py-2 border-t border-slate-100 text-right">
              <button
                type="button"
                className="text-[10px] text-sky-600 hover:underline"
                onClick={() => { close(); onOpenCalendar(); }}
                data-testid="holiday-dropdown-more"
              >
                See full calendar →
              </button>
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
