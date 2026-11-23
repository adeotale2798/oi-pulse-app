import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { allHolidays, todayIST, formatDatePretty, subscribeHolidays } from "@/lib/holidays";
import { ECON_EVENTS, impactScore } from "@/lib/econCalendar";
import PageBrandTitle from "@/components/PageBrandTitle";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CRITICALITY_TONES = {
  critical: {
    label: "Critical",
    shortLabel: "CRIT",
    className: "border-rose-300 bg-rose-100 text-rose-900 hover:bg-rose-200",
  },
  high: {
    label: "High",
    shortLabel: "HIGH",
    className: "border-orange-300 bg-orange-50 text-orange-900 hover:bg-orange-100",
  },
  medium: {
    label: "Medium",
    shortLabel: "MED",
    className: "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100",
  },
  low: {
    label: "Low",
    shortLabel: "LOW",
    className: "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100",
  },
};

function criticalityFor(impact) {
  const score = impactScore(impact);
  if (score >= 4) return "critical";
  if (score === 3) return "high";
  if (score === 2) return "medium";
  return "low";
}

function criticalityLabel(impact) {
  return CRITICALITY_TONES[criticalityFor(impact)].label;
}

function criticalityTone(impact) {
  return CRITICALITY_TONES[criticalityFor(impact)].className;
}

function toIsoDate(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function monthCalendarDays(monthStart) {
  // Use UTC dates so browser time zones cannot shift the weekday or day number.
  const year = monthStart.getUTCFullYear();
  const month = monthStart.getUTCMonth();
  const firstDay = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cellCount = Math.ceil((firstDay + daysInMonth) / 7) * 7;
  return Array.from({ length: cellCount }, (_, index) => {
    const day = index - firstDay + 1;
    return day > 0 && day <= daysInMonth ? toIsoDate(year, month, day) : null;
  });
}

function isWeekendDate(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

export default function HolidaysTab() {
  const today = todayIST();
  const [holidays, setHolidays] = useState(() => allHolidays());
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const [year, month] = today.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, 1));
  });
  const [selectedDate, setSelectedDate] = useState(today);
  const [directoryFilter, setDirectoryFilter] = useState("all");

  useEffect(() => subscribeHolidays(() => setHolidays(allHolidays())), []);

  const { eventsByDate, allEntries } = useMemo(() => {
    const entries = [
      ...holidays.map((holiday) => ({
        date: holiday.date,
        kind: "holiday",
        name: holiday.name,
        session: holiday.session,
      })),
      ...ECON_EVENTS.map((event) => ({
        date: event.date,
        kind: "economic",
        name: event.name,
        type: event.type,
        impact: event.impact,
      })),
    ];
    const grouped = new Map();
    entries.forEach((entry) => {
      if (!grouped.has(entry.date)) grouped.set(entry.date, []);
      grouped.get(entry.date).push(entry);
    });
    return {
      eventsByDate: grouped,
      allEntries: entries.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name)),
    };
  }, [holidays]);

  const monthLabel = visibleMonth.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const calendarDays = monthCalendarDays(visibleMonth);
  const selectedEvents = eventsByDate.get(selectedDate) || [];
  const selectedIsWeekend = isWeekendDate(selectedDate);
  const criticalityLevels = ["critical", "high", "medium", "low"];
  const visibleDirectoryEntries = allEntries.filter((entry) =>
    directoryFilter === "all" || entry.kind === directoryFilter
  );

  const changeMonth = (amount) => {
    const next = new Date(Date.UTC(
      visibleMonth.getUTCFullYear(),
      visibleMonth.getUTCMonth() + amount,
      1,
    ));
    setVisibleMonth(next);
    setSelectedDate(toIsoDate(next.getUTCFullYear(), next.getUTCMonth(), 1));
  };

  return (
    <div className="space-y-4" data-testid="holidays-tab">
      <PageBrandTitle title="Events" className="mb-1" testId="events-page-title" />
      <section className="rounded-md border border-slate-200 bg-white p-3 sm:p-4" aria-label="Monthly market events calendar">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-sky-700" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900" data-testid="events-calendar-month">{monthLabel}</h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              aria-label="Previous month"
              data-testid="events-month-previous"
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:border-sky-300 hover:bg-sky-50"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              aria-label="Next month"
              data-testid="events-month-next"
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:border-sky-300 hover:bg-sky-50"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase" aria-hidden="true">
          {WEEKDAYS.map((day, index) => (
            <div key={day} className={`py-1 ${index === 0 || index === 6 ? "text-rose-700" : "text-slate-500"}`}>
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5" data-testid="events-calendar-grid">
          {calendarDays.map((date, index) => {
            if (!date) return <div key={`empty-${index}`} aria-hidden="true" className="min-h-20 rounded-lg border border-transparent sm:min-h-24" />;
            const dateEvents = eventsByDate.get(date) || [];
            const holidayEvents = dateEvents.filter((event) => event.kind === "holiday");
            const economicEvents = dateEvents.filter((event) => event.kind === "economic");
            const hasNseHoliday = holidayEvents.some((event) => event.session !== "muhurat");
            const hasSpecialSession = holidayEvents.some((event) => event.session === "muhurat");
            const hasHoliday = holidayEvents.length > 0;
            const hasEconomic = economicEvents.length > 0;
            const isWeekend = isWeekendDate(date);
            const isSelected = selectedDate === date;
            const isToday = date === today;
            const dayNumber = Number(date.slice(-2));
            const highestEconomicImpact = economicEvents.reduce((highest, event) =>
              impactScore(event.impact) > impactScore(highest.impact) ? event : highest,
              economicEvents[0],
            );
            const accessibleParts = [
              isWeekend ? "weekend, NSE market closed" : null,
              hasNseHoliday ? "NSE holiday" : null,
              hasSpecialSession ? "special trading session" : null,
              ...economicEvents.map((event) => `${criticalityLabel(event.impact)} impact: ${event.name}`),
              ...holidayEvents.map((event) => event.name),
            ].filter(Boolean);
            const cellTone = isWeekend
              ? "border-rose-200 bg-rose-50 hover:bg-rose-100"
              : hasNseHoliday
                ? "border-indigo-200 bg-indigo-50 hover:bg-indigo-100"
                : hasSpecialSession
                  ? "border-sky-200 bg-sky-50 hover:bg-sky-100"
                  : hasEconomic
                    ? criticalityTone(highestEconomicImpact.impact)
                    : "border-slate-200 bg-white text-slate-700 hover:border-sky-200 hover:bg-sky-50";
            const criticalityForDate = [...new Set(economicEvents.map((event) => criticalityFor(event.impact)))];
            return (
              <button
                type="button"
                key={date}
                data-testid={`events-calendar-day-${date}`}
                data-weekend={isWeekend ? "true" : "false"}
                data-holiday={hasHoliday ? "true" : "false"}
                data-economic-event={hasEconomic ? "true" : "false"}
                aria-pressed={selectedDate === date}
                aria-current={isToday ? "date" : undefined}
                aria-label={`${formatDatePretty(date)}${accessibleParts.length ? `, ${accessibleParts.join(", ")}` : ", no scheduled events"}`}
                onClick={() => setSelectedDate(date)}
                title={[formatDatePretty(date), ...accessibleParts].join(" · ")}
                className={`min-h-20 rounded-lg border p-1.5 text-left transition-colors sm:min-h-24 sm:p-2 ${
                  isSelected ? "ring-2 ring-inset ring-sky-600" : ""
                } ${isToday ? "outline outline-1 outline-offset-[-1px] outline-sky-400" : ""} ${cellTone}`}
              >
                <span className={`text-xs font-semibold ${
                  isWeekend ? "text-rose-900" : hasNseHoliday ? "text-indigo-900" : hasSpecialSession ? "text-sky-900" : "text-current"
                }`}>
                  {dayNumber}
                </span>
                <span className="mt-1 flex flex-wrap gap-1" aria-hidden="true">
                  {isWeekend && <span title="Saturday / Sunday · market closed" className="rounded bg-rose-200 px-1 text-[8px] font-bold leading-4 text-rose-900">WKND</span>}
                  {hasNseHoliday && <span title="NSE holiday" className="rounded bg-indigo-100 px-1 text-[8px] font-bold leading-4 text-indigo-900">NSE</span>}
                  {hasSpecialSession && <span title="Special trading session" className="rounded bg-sky-100 px-1 text-[8px] font-bold leading-4 text-sky-900">SPECIAL</span>}
                  {criticalityForDate.slice(0, 2).map((level) => (
                    <span key={level} title={`${CRITICALITY_TONES[level].label} impact`} className={`rounded px-1 text-[8px] font-bold leading-4 ${CRITICALITY_TONES[level].className}`}>
                      {CRITICALITY_TONES[level].shortLabel}
                    </span>
                  ))}
                  {criticalityForDate.length > 2 && (
                    <span className="rounded bg-white/80 px-1 text-[8px] font-bold leading-4 text-slate-700">+{criticalityForDate.length - 2}</span>
                  )}
                </span>
                {dateEvents.length > 0 && (
                  <span className="mt-1 block space-y-0.5">
                    {dateEvents.slice(0, 2).map((event) => (
                      <span
                        key={`${event.kind}-${event.name}`}
                        className={`block truncate text-[9px] leading-tight sm:text-[10px] ${
                          event.kind === "holiday"
                            ? event.session === "muhurat" ? "text-sky-900" : "text-indigo-900"
                            : "text-current"
                        }`}
                      >
                        {event.name}
                      </span>
                    ))}
                    {dateEvents.length > 2 && (
                      <span className="block text-[9px] font-semibold text-slate-600">+{dateEvents.length - 2} more</span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-[10px] text-slate-600" aria-label="Calendar legend">
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border border-rose-300 bg-rose-100" />Weekend · market closed</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border border-indigo-300 bg-indigo-100" />NSE holiday</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border border-sky-300 bg-sky-100" />Special session</span>
          {criticalityLevels.map((level) => (
            <span key={level} className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${CRITICALITY_TONES[level].className}`}>
              {CRITICALITY_TONES[level].label} impact
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border border-sky-400 bg-white ring-1 ring-sky-300" />Today</span>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4" aria-labelledby="selected-events-title" data-testid="calendar-day-details">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="selected-events-title" className="text-sm font-semibold text-slate-900">{formatDatePretty(selectedDate)}</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">All scheduled items for the selected date</p>
          </div>
          {selectedIsWeekend && (
            <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-semibold text-rose-800">
              Weekend · NSE market closed
            </span>
          )}
        </div>
        {selectedEvents.length ? (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {selectedEvents.map((event, index) => (
              <li
                key={`${event.kind}-${event.name}-${index}`}
                data-testid="calendar-selected-event"
                className={`flex min-w-0 items-start gap-2 rounded-lg border p-2.5 ${
                  event.kind === "holiday"
                    ? event.session === "muhurat" ? "border-sky-200 bg-sky-50/70" : "border-indigo-200 bg-indigo-50/70"
                    : criticalityTone(event.impact)
                }`}
              >
                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${
                  event.kind === "holiday"
                    ? event.session === "muhurat"
                      ? "border-sky-200 bg-white text-sky-800"
                      : "border-indigo-200 bg-white text-indigo-800"
                    : criticalityTone(event.impact)
                }`}>
                  {event.kind === "holiday"
                    ? (event.session === "muhurat" ? "Special session" : "NSE holiday")
                    : `${criticalityLabel(event.impact)} · ${event.type}`}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium leading-snug text-slate-900">{event.name}</p>
                  {event.kind === "economic" && (
                    <p className="mt-0.5 text-[10px] text-slate-600">{event.impact} impact</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-slate-500">
            {selectedIsWeekend
              ? "No additional scheduled economic event or NSE holiday entry for this weekend."
              : "No scheduled NSE holidays or economic events for this date."}
          </p>
        )}
      </section>

      <details className="group rounded-xl border border-slate-200 bg-white" data-testid="events-directory">
        <summary
          className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3 py-3 transition hover:bg-slate-50 sm:px-4"
          data-testid="events-directory-summary"
        >
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-900">Browse all economic events &amp; NSE holidays</span>
            <span className="mt-0.5 block text-[11px] text-slate-500">
              Past and upcoming dates · {allEntries.length} records
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-sky-700">
            <span className="group-open:hidden">Open list</span>
            <span className="hidden group-open:inline">Close list</span>
            <ChevronDown className="h-4 w-4 group-open:hidden" aria-hidden="true" />
            <ChevronUp className="hidden h-4 w-4 group-open:inline" aria-hidden="true" />
          </span>
        </summary>
        <div className="border-t border-slate-100 p-3 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              Show
              <select
                value={directoryFilter}
                onChange={(event) => setDirectoryFilter(event.target.value)}
                aria-label="Filter calendar directory"
                data-testid="events-directory-filter"
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
              >
                <option value="all">All events &amp; holidays</option>
                <option value="economic">Economic events</option>
                <option value="holiday">NSE holidays / sessions</option>
              </select>
            </label>
            <span className="text-[10px] text-slate-500">Historical records are included</span>
          </div>
          <ol className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-100" data-testid="events-directory-list">
            {visibleDirectoryEntries.map((entry) => {
              const isPast = entry.date < today;
              return (
                <li
                  key={`${entry.kind}-${entry.date}-${entry.name}`}
                  data-testid="events-directory-item"
                  data-kind={entry.kind}
                  data-date={entry.date}
                  className="flex items-start gap-2.5 px-3 py-2.5"
                >
                  <span className={`mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${
                    entry.kind === "holiday"
                      ? entry.session === "muhurat"
                        ? "border-sky-200 bg-sky-50 text-sky-800"
                        : "border-indigo-200 bg-indigo-50 text-indigo-800"
                      : criticalityTone(entry.impact)
                  }`}>
                    {entry.kind === "holiday"
                      ? (entry.session === "muhurat" ? "Special session" : "NSE holiday")
                      : `${criticalityLabel(entry.impact)} · ${entry.type}`}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-medium text-slate-900">{entry.name}</span>
                    <span className="mt-0.5 block text-[10px] text-slate-500">{formatDatePretty(entry.date)}</span>
                  </span>
                  <span className={`shrink-0 text-[9px] font-semibold uppercase tracking-wide ${
                    isPast ? "text-slate-400" : entry.date === today ? "text-sky-700" : "text-slate-500"
                  }`}>
                    {isPast ? "Past" : entry.date === today ? "Today" : "Upcoming"}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </details>
    </div>
  );
}
