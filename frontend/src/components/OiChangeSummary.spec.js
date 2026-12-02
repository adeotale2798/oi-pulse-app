import React, { act } from "react";
import { createRoot } from "react-dom/client";
import OiChangeSummary from "./OiChangeSummary";

jest.mock("@/components/ui/button", () => {
  const ReactModule = require("react");
  return { Button: ({ children, ...props }) => ReactModule.createElement("button", props, children) };
});

describe("OiChangeSummary", () => {
  let container;
  let root;
  const formatDelta = (value) => `${value > 0 ? "+" : ""}${value}`;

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

  it("shows call/put OI changes, baseline percentages, and spot context", () => {
    act(() => root.render(
      <OiChangeSummary
        summary={{ ce: 12500, pe: -7500, cePct: 2.5, pePct: -1.25 }}
        historyReady
        timeframeLabel="15 mins"
        timeframe={15}
        onTimeframeChange={jest.fn()}
        windowStartLabel="3:25 PM"
        windowEndLabel="3:40 PM"
        index="SENSEX"
        expiry="2026-12-01"
        pcr={1.05}
        lastPullChange={{ ce: 845200, pe: 925100, at: "2026-11-30T09:32:55Z", timeframeLabel: "15 mins" }}
        previousTimestamp="2026-11-30T03:47:55Z"
        currentTimestamp="2026-11-30T04:02:55Z"
        formatDelta={formatDelta}
        formatClock={(value) => value || "—"}
        formatDayLabel={() => "Mon 30 Nov"}
        previousPrice={25800}
        currentPrice={25825.5}
      />,
    ));

    expect(container.querySelector('[data-testid="change-summary"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="summary-ce"]').textContent).toContain("+12500");
    expect(container.querySelector('[data-testid="summary-ce"]').textContent).toContain("2.50% of starting OI");
    expect(container.querySelector('[data-testid="summary-pe"]').textContent).toContain("-7500");
    expect(container.querySelector('[data-testid="summary-pe"]').textContent).toContain("-1.25% of starting OI");
    expect(container.querySelector('[data-testid="change-summary-title"]').textContent).toContain("Mon 30 Nov");
    expect(container.querySelector('[data-testid="pcr-pill"]').textContent).toContain("1.05");
    expect(container.querySelector('[data-testid="last-pull-change"]').textContent).toContain("PE +925100");
    expect(container.querySelector('[data-testid="summary-price-prev"]').textContent).toContain("25,800.00");
    expect(container.querySelector('[data-testid="summary-price-now"]').textContent).toContain("25,825.50");
    expect(container.querySelector('[data-testid="summary-price-prev"]').previousElementSibling.className)
      .toContain("sm:w-44");
    expect(container.querySelector('[data-testid="summary-price-now"]').className).toContain("shrink-0");
    expect(container.querySelector('[data-testid="oi-change-timeframe-controls"]').textContent).toContain("Last 15 mins");
    const timeframeControls = container.querySelector('[data-testid="oi-change-timeframe-controls"]');
    const summaryContent = container.querySelector('[data-testid="change-summary"]');
    expect(timeframeControls.compareDocumentPosition(summaryContent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("marks partial history approximate and gives a clear empty-baseline state", () => {
    act(() => root.render(
      <OiChangeSummary
        summary={{ ce: 1000, pe: 2000, cePct: 1, pePct: 2 }}
        historyReady={false}
        timeframeLabel="15 mins"
        timeframe={15}
        onTimeframeChange={jest.fn()}
        windowStartLabel="3:25 PM"
        windowEndLabel="3:40 PM"
        formatDelta={formatDelta}
      />,
    ));

    expect(container.querySelector('[data-testid="summary-ce"]').textContent).toContain("≈ +1000");
    expect(container.querySelector('[data-testid="change-summary"]').textContent).toContain("history is still warming");

    act(() => root.render(
      <OiChangeSummary
        summary={null}
        historyReady={false}
        timeframeLabel="15 mins"
        timeframe={15}
        onTimeframeChange={jest.fn()}
        windowStartLabel="3:25 PM"
        windowEndLabel="3:40 PM"
        formatDelta={formatDelta}
      />,
    ));

    expect(container.querySelector('[data-testid="summary-ce"]').textContent).toContain("—");
    expect(container.querySelector('[data-testid="change-summary"]').textContent).toContain("Waiting for a prior snapshot");
  });

  it("explains when history storage failed instead of presenting it as warm-up", () => {
    act(() => root.render(
      <OiChangeSummary
        summary={null}
        historyReady={false}
        historyError
        timeframeLabel="15 mins"
        timeframe={15}
        onTimeframeChange={jest.fn()}
        formatDelta={formatDelta}
      />,
    ));

    expect(container.querySelector('[data-testid="summary-ce"]').textContent).toContain("History temporarily unavailable");
    expect(container.querySelector('[data-testid="change-summary"]').textContent)
      .toContain("historical snapshots could not be read");
    expect(container.querySelector('[data-testid="change-summary"]').textContent)
      .not.toContain("Waiting for a prior snapshot");
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
});
