import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import MarketEventsBadge from "@/components/MarketEventsBadge";

jest.mock("@/lib/econCalendar", () => ({
  eventsWithinDays: () => [{
    date: "2026-11-30",
    name: "India GDP Q2 FY27",
    type: "gdp",
    daysAway: 7,
  }],
  upcomingEvents: () => [
    {
      date: "2026-11-30",
      name: "India GDP Q2 FY27",
      type: "gdp",
      daysAway: 7,
    },
    {
      date: "2026-12-04",
      name: "RBI MPC Decision",
      type: "rbi",
      daysAway: 11,
    },
  ],
  eventBadgeTone: () => "event-tone",
}));

jest.mock("@/hooks/usePortaledMenu", () => ({
  __esModule: true,
  default: () => ({
    pos: { top: 10, left: 10, width: 288, maxHeight: 500 },
    place: jest.fn(),
  }),
}));

function StatefulBadge({ onClick }) {
  const [open, setOpen] = useState(false);
  return (
    <MarketEventsBadge
      open={open}
      onOpenChange={setOpen}
      onClick={onClick}
    />
  );
}

describe("MarketEventsBadge full calendar action", () => {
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

  it("calls the dashboard navigation handler from See full calendar", async () => {
    const onClick = jest.fn();
    await act(async () => {
      root.render(<StatefulBadge onClick={onClick} />);
    });

    await act(async () => {
      container.querySelector('[data-testid="events-badge"]').click();
    });
    await act(async () => {
      document.body.querySelector('[data-testid="events-dropdown-more"]').click();
    });

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
