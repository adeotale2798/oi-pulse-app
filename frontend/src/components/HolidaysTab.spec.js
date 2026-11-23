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
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-20"]').getAttribute("aria-label"))
      .toContain("NSE holiday");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-20"]').className)
      .toContain("bg-indigo-50");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-20"]').className)
      .not.toContain("bg-emerald");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-08"]').className)
      .toContain("bg-rose-100");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-08"]').textContent)
      .toContain("CRIT");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-21"]').className)
      .toContain("bg-amber-50");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-21"]').textContent)
      .toContain("MED");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-22"]').className)
      .toContain("bg-slate-50");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-22"]').textContent)
      .toContain("LOW");
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-15"]').className)
      .toContain("bg-sky-50");

    await act(async () => {
      container.querySelector('[data-testid="events-calendar-day-2026-10-20"]').click();
    });
    expect(container.querySelector('[data-testid="calendar-day-details"]').textContent).toContain("Dussehra");

    await act(async () => {
      container.querySelector('[data-testid="events-calendar-day-2026-10-08"]').click();
    });
    expect(container.querySelector('[data-testid="events-calendar-day-2026-10-08"]').getAttribute("aria-label"))
      .toContain("economic event");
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
    const overlapDate = container.querySelector('[data-testid="events-calendar-day-2026-11-12"]');
    expect(overlapDate.getAttribute("data-holiday")).toBe("true");
    expect(overlapDate.getAttribute("data-economic-event")).toBe("true");
    expect(overlapDate.textContent).toContain("Special market closure");
    expect(overlapDate.textContent).toContain("India CPI Inflation");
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
    expect(container.querySelector('[data-testid="events-calendar-day-2026-11-06"]').textContent)
      .toContain("HIGH");

    await act(async () => {
      container.querySelector('[data-testid="events-calendar-day-2026-11-06"]').click();
    });
    expect(container.querySelector('[data-testid="calendar-day-details"]').textContent)
      .toContain("US Non-Farm Payrolls");
  });

  it("includes past holidays in the bottom directory and filters by category", async () => {
    await act(async () => {
      root.render(<HolidaysTab />);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="events-directory-item"][data-date="2025-10-02"]'))
      .not.toBeNull();
    expect(container.querySelector('[data-testid="events-directory-item"][data-kind="holiday"]')
      .textContent).toContain("NSE holiday");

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
});
