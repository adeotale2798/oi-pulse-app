import React, { act } from "react";
import { createRoot } from "react-dom/client";
import HolidayBadge from "@/components/HolidayBadge";

jest.mock("@/lib/holidays", () => ({
  nextHolidayInfo: () => ({
    name: "Christmas",
    date: "2026-12-25",
    status: "upcoming",
    daysAway: 24,
    longWeekend: true,
  }),
  upcomingHolidays: () => [],
  formatDatePretty: () => "Fri, 25 Dec 2026",
  subscribeHolidays: () => () => {},
}));

jest.mock("@/hooks/usePortaledMenu", () => ({
  __esModule: true,
  default: () => ({
    pos: { top: 10, left: 10, width: 288, maxHeight: 500 },
    place: jest.fn(),
  }),
}));

describe("HolidayBadge", () => {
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

  it("keeps the long-weekend note inline and the full theta hint in the tooltip", async () => {
    await act(async () => {
      root.render(<HolidayBadge open={false} onOpenChange={jest.fn()} />);
    });

    const badge = container.querySelector('[data-testid="holiday-badge"]');
    const nameRow = container.querySelector('[data-testid="holiday-badge-name"]');

    expect(badge.children).toHaveLength(3);
    expect(nameRow.querySelector('[data-testid="holiday-long-weekend"]').textContent).toBe("Long weekend");
    expect(badge.title).toContain("Long weekend · extra theta");
  });
});
