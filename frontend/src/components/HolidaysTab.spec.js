import React, { act } from "react";
import { createRoot } from "react-dom/client";
import HolidaysTab from "@/components/HolidaysTab";

jest.mock("@/lib/econCalendar", () => {
  const actual = jest.requireActual("@/lib/econCalendar");
  return {
    ...actual,
    ECON_EVENTS: [
      ...actual.ECON_EVENTS,
      { date: "2026-10-21", name: "Medium impact release", type: "pmi", impact: "medium" },
      { date: "2026-10-22", name: "Low impact release", type: "pmi", impact: "low" },
    ],
  };
});

jest.mock("@/lib/holidays", () => ({
  allHolidays: () => [
    { date: "2025-10-02", name: "Gandhi Jayanti" },
    { date: "2026-10-20", name: "Dussehra" },
    { date: "2026-10-15", name: "Muhurat Trading", session: "muhurat" },
    { date: "2026-11-08", name: "Diwali Laxmi Puja", session: "muhurat" },
    { date: "2026-11-12", name: "Special market closure" },
  ],
  todayIST: () => "2026-10-09",
  formatDatePretty: (date) => date,
  subscribeHolidays: () => () => {},
}));

describe("Events monthly calendar", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("shows holidays and economic events on their calendar dates", async () => {
    await act(async () => {
      root.render(<HolidaysTab />);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="events-calendar-month"]').textContent).toBe("October 2026");
    expect(container.querySelector('[data-testid="events-month-economic-count"]').textContent).toBe("7");
    expect(container.querySelector('[data-testid="events-month-holiday-count"]').textContent).toBe("2");
    expect(container.querySelector('[data-testid="events-month-today"]').textContent).toBe("Today");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-20"]').getAttribute("aria-label"))
      .toContain("NSE holiday");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-20"]').className)
      .toContain("bg-amber-50");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-20"]').className)
      .not.toContain("bg-emerald");
    expect(container.querySelector('[data-testid="calendar-indicator-2026-10-20-holiday"]').textContent)
      .toBe("Holiday");
    expect(container.querySelector('[data-testid="calendar-indicator-2026-10-20-event"]'))
      .toBeNull();
    expect(container.querySelector('[data-testid="calendar-indicator-2026-10-08-event"]').textContent)
      .toBe("Event");
    expect(container.querySelector('[data-testid="calendar-indicator-2026-10-08-holiday"]'))
      .toBeNull();
    expect(container.querySelector('[data-testid="calendar-indicator-2026-10-15-holiday"]').textContent)
      .toBe("Holiday");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-09"]').className)
      .toContain("bg-sky-100");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-09"]').getAttribute("aria-current"))
      .toBe("date");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-08"]').className)
      .toContain("bg-rose-100");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-08"]').getAttribute("aria-label"))
      .toContain("Critical impact");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-21"]').className)
      .toContain("bg-amber-50");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-21"]').getAttribute("aria-label"))
      .toContain("Medium impact");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-22"]').className)
      .toContain("bg-slate-50");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-22"]').getAttribute("aria-label"))
      .toContain("Low impact");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-15"]').className)
      .toContain("bg-sky-50");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-15"]').querySelector(".bg-amber-200"))
      .toBeNull();

    await act(async () => {
      container.querySelector('[data-testid="events-calendar-day-2026-10-20"]').click();
    });
    const selectedDetails = container.querySelector('[data-testid="calendar-day-details"]');
    expect(selectedDetails.textContent).toContain("Dussehra");
    expect(selectedDetails.querySelector('[data-testid="calendar-selected-event"]').className)
      .toContain("flex-col");
    expect(selectedDetails.querySelector("ul").className).not.toContain("sm:grid-cols-2");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-20"]').textContent)
      .toContain("Dussehra");

    await act(async () => {
      container.querySelector('[data-testid="events-calendar-day-2026-10-08"]').click();
    });
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-08"]').getAttribute("aria-label"))
      .toContain("Critical impact");
    expect(container.querySelector('[data-testid="calendar-day-details"]').textContent).toContain("RBI MPC Decision");
  });

  it("uses red market-closed styling and shows every event on a date", async () => {
    await act(async () => {
      root.render(<HolidaysTab />);
      await Promise.resolve();
    });

    const sunday = container.querySelector('[data-testid="events-calendar-day-2026-10-11"]');
    expect(sunday.getAttribute("data-weekend")).toBe("true");
    expect(sunday.className).toContain("bg-rose-50");
    expect(sunday.className).not.toContain("bg-emerald");
    expect(sunday.getAttribute("aria-label")).toContain("NSE market closed");

    await act(async () => {
      container.querySelector('[data-testid="events-month-next"]').click();
    });
    const diwaliDate = container.querySelector('[data-testid="events-calendar-day-2026-11-08"]');
    expect(diwaliDate.getAttribute("data-holiday")).toBe("true");
    expect(container.querySelector('[data-testid="calendar-indicator-2026-11-08-holiday"]').textContent)
      .toBe("Holiday");
    expect(container.querySelector('[data-testid="calendar-indicator-2026-11-08-special"]').textContent)
      .toBe("Special");
    const diwaliIndicators = container.querySelector('[data-testid="calendar-indicator-2026-11-08-special"]').parentElement;
    expect(diwaliIndicators.className).toContain("flex-col");
    expect(diwaliIndicators.className).not.toContain("sm:flex-row");

    const overlapDate = container.querySelector('[data-testid="events-calendar-day-2026-11-12"]');
    expect(overlapDate.getAttribute("data-holiday")).toBe("true");
    expect(overlapDate.getAttribute("data-economic-event")).toBe("true");
    expect(container.querySelector('[data-testid="calendar-indicator-2026-11-12-holiday"]').textContent)
      .toBe("Holiday");
    expect(container.querySelector('[data-testid="calendar-indicator-2026-11-12-event"]').textContent)
      .toBe("Event");
    expect(overlapDate.getAttribute("aria-label")).toContain("Special market closure");
    expect(overlapDate.getAttribute("aria-label")).toContain("India CPI Inflation");
  });

  it("navigates months and keeps the selected-day details in the new month", async () => {
    await act(async () => {
      root.render(<HolidaysTab />);
      await Promise.resolve();
    });

    await act(async () => {
      container.querySelector('[data-testid="events-month-next"]').click();
    });
    expect(container.querySelector('[data-testid="events-calendar-month"]').textContent).toBe("November 2026");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-11-06"]').className)
      .toContain("bg-orange-50");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-11-06"]').getAttribute("aria-label"))
      .toContain("High impact");

    await act(async () => {
      container.querySelector('[data-testid="events-calendar-day-2026-11-06"]').click();
    });
    expect(container.querySelector('[data-testid="calendar-day-details"]').textContent)
      .toContain("US Non-Farm Payrolls");

    await act(async () => {
      container.querySelector('[data-testid="events-month-today"]').click();
    });
    expect(container.querySelector('[data-testid="events-calendar-month"]').textContent).toBe("October 2026");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-09"]').getAttribute("aria-pressed"))
      .toBe("true");
  });

  it("shows a visible side directory with upcoming-first events and category filters", async () => {
    await act(async () => {
      root.render(<HolidaysTab />);
      await Promise.resolve();
    });

    const layout = container.querySelector('[data-testid="events-calendar-layout"]');
    expect(layout.className).toContain("md:grid-cols-[minmax(0,1.6fr)_minmax(18rem,1fr)]");
    expect(container.querySelector('[data-testid="holidays-tab"]').className).toContain("h-full");
    expect(container.querySelector('[data-testid="holidays-tab"]').className).toContain("overflow-hidden");
    const rightColumn = layout.querySelector('[data-testid="events-directory-column"]');
    const selectedDate = rightColumn.querySelector('[data-testid="calendar-day-details"]');
    const directory = container.querySelector('[data-testid="events-directory"]');
    expect(directory.tagName).toBe("SECTION");
    expect(directory.querySelector('[data-testid="events-directory-counts"]').textContent)
      .toMatch(/^\d+ upcoming · \d+ past$/);
    expect(selectedDate.compareDocumentPosition(directory) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(directory.querySelector('[data-testid="events-directory-list"]')).not.toBeNull();
    const scrollRegion = directory.querySelector('[data-testid="events-directory-scroll"]');
    expect(scrollRegion.className).toContain("min-h-0");
    expect(scrollRegion.className).toContain("overflow-y-auto");
    expect(scrollRegion.className).toContain("max-h-[45dvh]");
    expect(scrollRegion.className).not.toContain("h-full");
    expect(scrollRegion.className).toContain("[scrollbar-gutter:stable]");
    expect(scrollRegion.getAttribute("data-region")).toBe("upcoming");

    const calendarPanel = container.querySelector('[data-testid="events-calendar-panel"]');
    expect(calendarPanel.className).toContain("h-full");
    expect(calendarPanel.className).toContain("overflow-y-auto");
    expect(layout.querySelector('[data-testid="events-directory-column"]').className)
      .toContain("h-full");
    expect(layout.querySelector('[data-testid="events-directory-column"]').className)
      .toContain("grid-rows-[auto_minmax(0,1fr)]");
    expect(directory.className).toContain("h-full");
    expect(directory.className).toContain("overflow-hidden");

    const pastDisclosure = directory.querySelector('[data-testid="events-directory-past-toggle"]');
    expect(pastDisclosure.getAttribute("aria-expanded")).toBe("false");
    expect(scrollRegion.contains(pastDisclosure)).toBe(false);
    expect(scrollRegion.querySelector('[data-testid="events-directory-past-list"]')).toBeNull();
    expect(directory.querySelector('[data-testid="events-directory-past-scroll"]')).toBeNull();
    expect(pastDisclosure.textContent)
      .toContain("Past events and holidays");
    expect(directory.querySelector('[data-testid="events-directory-list"]').className)
      .not.toMatch(/overflow|max-h/);
    expect(directory.querySelector('[aria-label="Upcoming events and holidays"]').className)
      .not.toMatch(/overflow|max-h/);
    await act(async () => {
      pastDisclosure.click();
    });
    expect(pastDisclosure.getAttribute("aria-expanded")).toBe("true");
    const pastScrollRegion = directory.querySelector('[data-testid="events-directory-past-scroll"]');
    const pastList = pastScrollRegion.querySelector('[data-testid="events-directory-past-list"]');
    expect(scrollRegion.className).toContain("max-h-[22dvh] md:max-h-[30dvh]");
    expect(pastScrollRegion.className).toContain("overflow-y-auto");
    expect(pastScrollRegion.className).toContain("max-h-[22dvh]");
    expect(pastScrollRegion.contains(pastList)).toBe(true);
    expect(scrollRegion.contains(pastList)).toBe(false);
    expect(pastList.querySelectorAll('[data-testid="events-directory-item"]').length)
      .toBeGreaterThan(0);

    const directoryDates = Array.from(
      directory.querySelectorAll('[data-testid="events-directory-item"]'),
      (item) => item.getAttribute("data-date"),
    );
    expect(directoryDates[0] >= "2026-10-09").toBe(true);
    expect(directoryDates[directoryDates.length - 1] < "2026-10-09").toBe(true);

    expect(container.querySelector('[data-testid="events-directory-item"][data-date="2025-10-02"]'))
      .not.toBeNull();
    const holidayLabels = Array.from(
      container.querySelectorAll('[data-testid="events-directory-item"][data-kind="holiday"]'),
      (item) => item.textContent,
    );
    expect(holidayLabels.some((label) => label.includes("NSE holiday"))).toBe(true);
    expect(directory.querySelector('[data-testid="events-directory-item"][data-kind="holiday"][data-date="2026-10-20"]').className)
      .toContain("bg-amber-50/40");

    const filter = container.querySelector('[data-testid="events-directory-filter"]');
    await act(async () => {
      filter.value = "economic";
      filter.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.querySelector('[data-testid="events-directory-item"][data-kind="holiday"]'))
      .toBeNull();
    expect(container.querySelector('[data-testid="events-directory-item"][data-date="2025-10-02"]'))
      .toBeNull();
    expect(container.querySelector('[data-testid="events-directory-item"][data-kind="economic"]'))
      .not.toBeNull();
  });

  it("uses the events and holidays list as the phone view and keeps the calendar for tablets", async () => {
    await act(async () => {
      root.render(<HolidaysTab />);
      await Promise.resolve();
    });

    const calendar = container.querySelector('[data-testid="events-calendar-panel"]');
    const selectedDay = container.querySelector('[data-testid="calendar-day-details"]');
    const directory = container.querySelector('[data-testid="events-directory"]');

    expect(calendar.className).toContain("hidden");
    expect(calendar.className).toContain("md:block");
    expect(selectedDay.className).toContain("hidden");
    expect(selectedDay.className).toContain("md:block");
    expect(directory.className.split(/\s+/)).not.toContain("hidden");
    expect(container.querySelector('[data-testid="events-directory-summary"]').textContent)
      .toBe("Economic events & NSE holidays");
    expect(container.querySelector('[data-testid="events-directory-filter"]').getAttribute("aria-label"))
      .toBe("Filter events and holidays");
    const upcomingScroll = container.querySelector('[data-testid="events-directory-scroll"]');
    expect(upcomingScroll.className).toContain("overflow-y-auto");
    expect(upcomingScroll.className).toContain("max-h-[45dvh]");
    expect(upcomingScroll.style.touchAction).toBe("pan-y");
    await act(async () => {
      container.querySelector('[data-testid="events-directory-past-toggle"]').click();
    });
    const pastScroll = container.querySelector('[data-testid="events-directory-past-scroll"]');
    expect(upcomingScroll.className).toContain("max-h-[22dvh] md:max-h-[30dvh]");
    expect(pastScroll.className).toContain("overflow-y-auto");
    expect(pastScroll.className).toContain("max-h-[22dvh]");
    expect(pastScroll.style.touchAction).toBe("pan-y");
  });
});
