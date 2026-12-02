import React, { act } from "react";
import { createRoot } from "react-dom/client";
import HistoryWarmingBanner from "./HistoryWarmingBanner";

describe("HistoryWarmingBanner", () => {
  let container;
  let root;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-02T10:00:00.000Z"));
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("updates the readiness countdown without involving the dashboard poll", () => {
    act(() => root.render(
      <HistoryWarmingBanner
        availableHistoryMin={0.5}
        fetchedAt={Date.now()}
        targetMinutes={1}
        timeframeLabel="Last 1 Min"
        hasPrevious
      />,
    ));

    expect(container.textContent).toContain("Showing last 0.5 min");
    expect(container.textContent).toContain("Full compare in 0:30");

    act(() => jest.advanceTimersByTime(30_000));
    expect(container.textContent).toContain("Showing last 1.0 min");
    expect(container.textContent).toContain("Full compare in 0:00");
  });
});
