import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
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
const DIRECTORY_SCROLL_CLASS = "oi-events-directory-scroll min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain pr-1 [scrollbar-gutter:stable] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-track]:rounded-full [&::-webkit-scrollbar-track]:bg-slate-100";
const DIRECTORY_SCROLL_STYLE = {
  WebkitOverflowScrolling: "touch",
  touchAction: "pan-y",
  scrollbarWidth: "thin",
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
  const [pastEntriesOpen, setPastEntriesOpen] = useState(false);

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
      allEntries: entries.sort((a, b) => {
        const aUpcoming = a.date >= today;
        const bUpcoming = b.date >= today;
        if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
        const dateOrder = aUpcoming ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
        return dateOrder || a.name.localeCompare(b.name);
      }),
    };
  }, [holidays, today]);

  const monthLabel = visibleMonth.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const calendarDays = monthCalendarDays(visibleMonth);
  const monthPrefix = `${visibleMonth.getUTCFullYear()}-${String(visibleMonth.getUTCMonth() + 1).padStart(2, "0")}-`;
  const monthEntries = allEntries.filter((entry) => entry.date.startsWith(monthPrefix));
  const monthHolidayCount = monthEntries.filter((entry) => entry.kind === "holiday").length;
  const monthEconomicCount = monthEntries.filter((entry) => entry.kind === "economic").length;
  const selectedEvents = eventsByDate.get(selectedDate) || [];
  const selectedIsWeekend = isWeekendDate(selectedDate);
  const criticalityLevels = ["critical", "high", "medium", "low"];
  const visibleDirectoryEntries = allEntries.filter((entry) =>
    directoryFilter === "all" || entry.kind === directoryFilter
  );
  const upcomingDirectoryEntries = visibleDirectoryEntries.filter((entry) => entry.date >= today);
  const pastDirectoryEntries = visibleDirectoryEntries.filter((entry) => entry.date < today);
  const upcomingScrollHeightClass = pastEntriesOpen
    ? "max-h-[22dvh] md:max-h-[30dvh]"
    : "max-h-[45dvh]";
  const renderDirectoryEntries = (entries) => entries.map((entry) => {
    const isPast = entry.date < today;
    const isNseHoliday = entry.kind === "holiday" && entry.session !== "muhurat";
    const badgeTone = entry.kind === "holiday"
      ? entry.session === "muhurat"
        ? "border-sky-200 bg-sky-50 text-sky-800"
        : "border-amber-300 bg-amber-50 text-amber-900"
      : criticalityTone(entry.impact);
    return (
      <li
        key={`${entry.kind}-${entry.date}-${entry.name}`}
        data-testid="events-directory-item"
        data-kind={entry.kind}
        data-date={entry.date}
        className={`flex min-w-0 items-start gap-2.5 px-2.5 py-2.5 sm:px-3 ${
          isNseHoliday ? "bg-amber-50/40" : ""
        }`}
      >
        <span className={`mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${badgeTone}`}>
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
  });

  const changeMonth = (amount) => {
    const next = new Date(Date.UTC(
      visibleMonth.getUTCFullYear(),
      visibleMonth.getUTCMonth() + amount,
      1,
    ));
    setVisibleMonth(next);
    setSelectedDate(toIsoDate(next.getUTCFullYear(), next.getUTCMonth(), 1));
  };
  const goToToday = () => {
    const [year, month] = today.split("-").map(Number);
    setVisibleMonth(new Date(Date.UTC(year, month - 1, 1)));
    setSelectedDate(today);
  };

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden flex-col gap-3" data-testid="holidays-tab">
      <PageBrandTitle title="Events" className="mb-1 shrink-0" testId="events-page-title" />
      <div
        className="flex min-h-0 flex-1 w-full overflow-hidden flex-col gap-3 md:grid md:grid-cols-[minmax(0,1.6fr)_minmax(18rem,1fr)] md:grid-rows-[minmax(0,1fr)]"
        data-testid="events-calendar-layout"
      >
        <div
          className="hidden h-full min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain pr-1 [scrollbar-gutter:stable] md:block"
          data-testid="events-calendar-panel"
        >
      <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4" aria-label="Monthly market events calendar">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-100 bg-sky-50/70 p-3 sm:p-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm">
              <CalendarDays className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-sky-700">Market calendar</p>
              <h2 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg" data-testid="events-calendar-month">{monthLabel}</h2>
              <p className="hidden text-[11px] text-slate-600 sm:block">NSE holidays and market-moving events</p>
            </div>
          </div>
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
            <div className="flex items-center gap-1.5" aria-label="Events this month">
              <span className="rounded-lg border border-sky-200 bg-white px-2 py-1 text-[10px] text-slate-600">
                <strong className="text-sky-800" data-testid="events-month-economic-count">{monthEconomicCount}</strong> events
              </span>
              <span className="rounded-lg border border-amber-200 bg-white px-2 py-1 text-[10px] text-slate-600">
                <strong className="text-amber-800" data-testid="events-month-holiday-count">{monthHolidayCount}</strong> holidays
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={goToToday}
                aria-label="Go to today"
                data-testid="events-month-today"
                className="rounded-md px-2 py-1 text-[10px] font-semibold text-sky-800 transition hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                Today
              </button>
              <span className="h-4 border-l border-slate-200" aria-hidden="true" />
              <button
                type="button"
                onClick={() => changeMonth(-1)}
                aria-label="Previous month"
                data-testid="events-month-previous"
                className="rounded-md p-1 text-slate-600 transition hover:bg-sky-50 hover:text-sky-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => changeMonth(1)}
                aria-label="Next month"
                data-testid="events-month-next"
                className="rounded-md p-1 text-slate-600 transition hover:bg-sky-50 hover:text-sky-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <div className="mb-1 grid grid-cols-7 gap-1.5 text-center text-[9px] font-bold uppercase tracking-wider sm:gap-2 sm:text-[10px]" aria-hidden="true">
          {WEEKDAYS.map((day, index) => (
            <div key={day} className={`py-1.5 ${index === 0 || index === 6 ? "text-rose-600" : "text-slate-500"}`}>
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2" data-testid="events-calendar-grid">
          {calendarDays.map((date, index) => {
            if (!date) return <div key={`empty-${index}`} aria-hidden="true" className="h-[clamp(3rem,7vh,4rem)] overflow-hidden rounded-xl border border-transparent sm:h-[clamp(3.25rem,7.5vh,4.35rem)] md:h-[clamp(3rem,7vh,4rem)] xl:h-[clamp(3.25rem,7.5vh,4.35rem)]" />;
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
            const cellTone = isToday
              ? "border-sky-500 bg-sky-100 text-sky-950 hover:bg-sky-200"
              : hasNseHoliday
                ? "border-amber-300 bg-amber-50 hover:bg-amber-100"
                : hasSpecialSession
                  ? "border-sky-200 bg-sky-50 hover:bg-sky-100"
                  : isWeekend
                    ? "border-rose-200 bg-rose-50 hover:bg-rose-100"
                    : hasEconomic
                      ? criticalityTone(highestEconomicImpact.impact)
                      : "border-slate-200 bg-white text-slate-700 hover:border-sky-200 hover:bg-sky-50";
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
                className={`group h-[clamp(3rem,7vh,4rem)] overflow-hidden rounded-xl border p-1.5 text-left transition-all duration-150 ease-out hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-1 active:translate-y-0 sm:h-[clamp(3.25rem,7.5vh,4.35rem)] sm:p-2 md:h-[clamp(3rem,7vh,4rem)] xl:h-[clamp(3.25rem,7.5vh,4.35rem)] ${
                  isSelected ? "ring-2 ring-inset ring-sky-600" : ""
                } ${cellTone}`}
              >
                <span className="flex min-w-0 items-start justify-between gap-1">
                  <span className={`flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none ${
                    isToday ? "bg-sky-600 text-white" : isSelected ? "bg-sky-100 text-sky-900" : isWeekend ? "text-rose-800" : hasNseHoliday ? "text-amber-950" : hasSpecialSession ? "text-sky-900" : "text-current"
                  }`}>
                    {dayNumber}
                  </span>
                  <span className="flex min-w-0 flex-col items-end gap-0.5" aria-hidden="true">
                    {hasHoliday && (
                      <span
                        data-testid={`calendar-indicator-${date}-holiday`}
                        className="whitespace-nowrap rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[7px] font-bold leading-none text-amber-950 sm:text-[8px]"
                      >
                        Holiday
                      </span>
                    )}
                    {hasEconomic && (
                      <span
                        data-testid={`calendar-indicator-${date}-event`}
                        className="whitespace-nowrap rounded-md border border-sky-300 bg-sky-100 px-1.5 py-0.5 text-[7px] font-bold leading-none text-sky-900 sm:text-[8px]"
                      >
                        Event
                      </span>
                    )}
                    {hasSpecialSession && (
                      <span
                        data-testid={`calendar-indicator-${date}-special`}
                        className="whitespace-nowrap rounded-md border border-sky-300 bg-white px-1.5 py-0.5 text-[7px] font-bold leading-none text-sky-900 sm:text-[8px]"
                      >
                        Special
                      </span>
                    )}
                  </span>
                </span>
                {dateEvents.length > 0 && (
                  <span className={`mt-1 block truncate text-[8px] font-medium leading-3 sm:text-[9px] ${
                    dateEvents[0].kind === "holiday"
                      ? dateEvents[0].session === "muhurat" ? "text-sky-900" : "text-amber-950"
                      : "text-current"
                  }`}>
                    {dateEvents[0].name}{dateEvents.length > 1 ? ` +${dateEvents.length - 1}` : ""}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 text-[9px] text-slate-600 sm:grid-cols-2 sm:gap-3 sm:text-[10px]" aria-label="Calendar legend">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="w-full text-[8px] font-bold uppercase tracking-[0.12em] text-slate-400 sm:w-auto">Market day</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full border border-rose-300 bg-rose-100" />Weekend</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full border border-amber-300 bg-amber-100" />NSE holiday</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full border border-sky-300 bg-sky-100" />Special session</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full border border-sky-500 bg-sky-100" />Today</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
            <span className="mr-1 w-full text-[8px] font-bold uppercase tracking-[0.12em] text-slate-400 sm:w-auto">Event impact</span>
            {criticalityLevels.map((level) => (
              <span key={level} className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[8px] font-bold uppercase ${CRITICALITY_TONES[level].className}`}>
                {CRITICALITY_TONES[level].label}
              </span>
            ))}
          </div>
        </div>
      </section>

        </div>

        <aside className="grid h-full min-h-0 min-w-0 w-full grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden md:min-h-0" data-testid="events-directory-column">
          <section className="hidden shrink-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 md:block" aria-labelledby="selected-events-title" data-testid="calendar-day-details">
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
              <ul className="mt-3 grid gap-2">
                {selectedEvents.map((event, index) => (
                  <li
                    key={`${event.kind}-${event.name}-${index}`}
                    data-testid="calendar-selected-event"
                    className={`flex min-w-0 flex-col gap-1.5 rounded-lg border p-2.5 ${
                      event.kind === "holiday"
                        ? event.session === "muhurat" ? "border-sky-200 bg-sky-50/70" : "border-amber-200 bg-amber-50/70"
                        : criticalityTone(event.impact)
                    }`}
                  >
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${
                      event.kind === "holiday"
                        ? event.session === "muhurat"
                          ? "border-sky-200 bg-white text-sky-800"
                          : "border-amber-200 bg-white text-amber-900"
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

            <section className="grid min-h-0 min-w-0 h-full max-h-full overflow-hidden grid-rows-[auto_auto_minmax(0,1fr)_auto_auto] rounded-xl border border-slate-200 bg-white p-3 sm:p-4" data-testid="events-directory" aria-labelledby="events-directory-title">
        <div className="mb-3 shrink-0">
          <h2 id="events-directory-title" className="text-sm font-semibold text-slate-900" data-testid="events-directory-summary">
              Economic events &amp; NSE holidays
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500" data-testid="events-directory-counts">
              {upcomingDirectoryEntries.length} upcoming · {pastDirectoryEntries.length} past
          </p>
        </div>
        <div className="mb-3 grid shrink-0 gap-2 sm:flex sm:items-center sm:justify-between">
          <label className="flex min-w-0 items-center justify-between gap-2 text-xs font-medium text-slate-700 sm:justify-start">
            <span>Show</span>
            <select
              value={directoryFilter}
              onChange={(event) => setDirectoryFilter(event.target.value)}
              aria-label="Filter events and holidays"
              data-testid="events-directory-filter"
              className="min-w-0 max-w-[calc(100%-3rem)] rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100 sm:max-w-none"
            >
              <option value="all">All events &amp; holidays</option>
              <option value="economic">Economic events</option>
              <option value="holiday">NSE holidays / sessions</option>
            </select>
          </label>
          <span className="text-[10px] text-slate-500">Past records are below</span>
        </div>
        <div
          className={`${DIRECTORY_SCROLL_CLASS} ${upcomingScrollHeightClass}`}
          data-testid="events-directory-scroll"
          data-region="upcoming"
          style={DIRECTORY_SCROLL_STYLE}
        >
          <div data-testid="events-directory-list">
            <ol className="divide-y divide-slate-100 rounded-lg border border-slate-100" aria-label="Upcoming events and holidays">
              {upcomingDirectoryEntries.length
                ? renderDirectoryEntries(upcomingDirectoryEntries)
                : <li className="px-3 py-3 text-xs text-slate-500">No upcoming records match this filter.</li>}
            </ol>
          </div>
        </div>
        {pastDirectoryEntries.length > 0 && (
          <div className="mt-2 shrink-0 border-t border-slate-200 pt-2" data-testid="events-directory-past">
            <button
              type="button"
              className="flex w-full cursor-pointer items-center gap-2 rounded-md py-1 text-left text-xs font-semibold text-slate-700 transition hover:text-sky-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
              aria-expanded={pastEntriesOpen}
              data-testid="events-directory-past-toggle"
              onClick={() => setPastEntriesOpen((open) => !open)}
            >
              <ChevronRight className={`h-4 w-4 transition-transform ${pastEntriesOpen ? "rotate-90" : ""}`} aria-hidden="true" />
              Past events and holidays ({pastDirectoryEntries.length})
            </button>
          </div>
        )}
        {pastEntriesOpen && pastDirectoryEntries.length > 0 && (
          <div
            className={`${DIRECTORY_SCROLL_CLASS} max-h-[22dvh] md:max-h-[30dvh]`}
            data-testid="events-directory-past-scroll"
            style={DIRECTORY_SCROLL_STYLE}
          >
            <ol
              className="divide-y divide-slate-100 rounded-lg border border-slate-100"
              aria-label="Past events and holidays"
              data-testid="events-directory-past-list"
            >
              {renderDirectoryEntries(pastDirectoryEntries)}
            </ol>
          </div>
        )}
      </section>
        </aside>
      </div>
    </div>
  );
}
