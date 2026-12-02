import React, { act } from "react";
import { createRoot } from "react-dom/client";
import OiChangeSummary, { OiChangeValues } from "./OiChangeSummary";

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

  it("shows timeframe, last-pull, PCR, and spot context", () => {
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
    expect(container.querySelector('[data-testid="summary-ce-change"]').textContent).toContain("+12500");
    expect(container.querySelector('[data-testid="summary-ce-change"]').title).toContain("2.50% of starting OI");
    expect(container.querySelector('[data-testid="summary-ce-change"]').className).toContain("text-rose-600");
    expect(container.querySelector('[data-testid="summary-ce-change"]').className).toContain("font-bold");
    expect(container.querySelector('[data-testid="summary-ce"]').firstElementChild.textContent).toBe("Call OI change:");
    expect(container.querySelector('[data-testid="summary-ce"]').firstElementChild.className).toContain("text-slate-700");
    expect(container.querySelector('[data-testid="summary-ce-percent"]').textContent).toBe("2.50%");
    expect(container.querySelector('[data-testid="summary-ce-percent"]').className).toContain("text-[9px]");
    expect(container.querySelector('[data-testid="summary-ce-percent"]').className).toContain("font-medium");
    expect(container.querySelector('[data-testid="summary-pe-change"]').textContent).toContain("-7500");
    expect(container.querySelector('[data-testid="summary-pe-change"]').title).toContain("-1.25% of starting OI");
    expect(container.querySelector('[data-testid="summary-pe-percent"]').textContent).toBe("-1.25%");
    expect(container.querySelector('[data-testid="change-summary-title"]').textContent).toContain("Mon 30 Nov");
    expect(container.querySelector('[data-testid="change-summary-title"] .md\\:hidden').textContent).toContain("OI Change");
    expect(container.querySelector('[data-testid="change-summary-title"] .hidden.md\\:inline').textContent).toContain("Mon 30 Nov");
    expect(container.querySelector('[data-testid="pcr-pill"]').textContent).toContain("1.05");
    expect(container.querySelector('[data-testid="last-pull-change"]').textContent).toContain("PE +925100");
    expect(container.querySelector('[data-testid="summary-price-prev"]').textContent).toContain("25,800.00");
    expect(container.querySelector('[data-testid="summary-price-now"]').textContent).toContain("25,825.50");
    expect(container.querySelector('[data-testid="summary-price-prev"]').previousElementSibling.className)
      .toContain("sm:w-44");
    expect(container.querySelector('[data-testid="summary-price-now"]').className).toContain("shrink-0");
    expect(container.querySelector('[data-testid="oi-change-bottom-values"]').className).toContain("grid-cols-1");
    expect(container.querySelector('[data-testid="oi-change-bottom-values"]').className).not.toContain("sm:grid-cols-2");
    expect(container.querySelector('[data-testid="summary-ce"]').className).toContain("items-baseline");
    expect(container.querySelector('[data-testid="summary-pe"]').className).toContain("items-baseline");
    expect(
      container.querySelector('[data-testid="summary-ce"]').compareDocumentPosition(
        container.querySelector('[data-testid="summary-pe"]'),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const timeframeControls = container.querySelector('[data-testid="oi-change-timeframe-controls"]');
    expect(timeframeControls.textContent).toContain("Last 15m");
    expect(timeframeControls.querySelector('[data-testid="tf-15"]').getAttribute("aria-label")).toBe("Last 15 minutes");
    const summaryContent = container.querySelector('[data-testid="change-summary"]');
    expect(timeframeControls.compareDocumentPosition(summaryContent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    act(() => root.render(
      <OiChangeValues
        summary={{ ce: 12500, pe: -7500, cePct: 2.5, pePct: -1.25 }}
        historyReady
        formatDelta={formatDelta}
      />,
    ));

    expect(container.querySelector('[data-testid="header-ce-change"]').textContent).toContain("+12500");
    expect(container.querySelector('[data-testid="oi-change-header-values"]').className).toContain("flex-col");
    expect(container.querySelector('[data-testid="oi-change-header-values"]').className).not.toContain("sm:flex-row");
    expect(container.querySelector('[data-testid="header-ce-change"] [title]').title).toContain("2.50% of starting OI");
    expect(container.querySelector('[data-testid="header-ce-change"] [title]').className).toContain("text-rose-600");
    expect(container.querySelector('[data-testid="header-pe-change"]').textContent).toContain("-7500");
    expect(container.querySelector('[data-testid="header-pe-change"] [title]').className).toContain("text-rose-600");
    expect(container.querySelector('[data-testid="header-pe-change"] [title]').title).toContain("-1.25% of starting OI");
    expect(
      container.querySelector('[data-testid="header-ce-change"]').compareDocumentPosition(
        container.querySelector('[data-testid="header-pe-change"]'),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("uses side-aware colors for OI changes in both header and summary", () => {
    act(() => root.render(
      <OiChangeValues
        summary={{ ce: -5121000, pe: 5121000, cePct: -1, pePct: 1 }}
        historyReady
        formatDelta={formatDelta}
      />,
    ));

    expect(container.querySelector('[data-testid="header-ce-change"] [title]').className)
      .toContain("text-emerald-600");
    expect(container.querySelector('[data-testid="header-pe-change"] [title]').className)
      .toContain("text-emerald-600");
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

    expect(container.querySelector('[data-testid="change-summary"]').textContent).toContain("history is still warming");
    expect(container.querySelector('[data-testid="summary-ce-change"]').textContent).toContain("≈ +1000");
    expect(container.querySelector('[data-testid="summary-pe-change"]').textContent).toContain("≈ +2000");

    act(() => root.render(
      <OiChangeValues
        summary={{ ce: 1000, pe: 2000, cePct: 1, pePct: 2 }}
        historyReady={false}
        availableHistoryMin={3.5}
        formatDelta={formatDelta}
      />,
    ));

    expect(container.querySelector('[data-testid="header-ce-change"]').textContent).toContain("≈ +1000");
    expect(container.querySelector('[data-testid="header-pe-change"]').textContent).toContain("≈ +2000");
    expect(container.querySelector('[data-testid="header-ce-change"] [title]').title)
      .toContain("Approximate · only 3.5 min of history");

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

    expect(container.querySelector('[data-testid="change-summary"]').textContent).toContain("Waiting for a prior snapshot");
    expect(container.querySelector('[data-testid="summary-ce-change"]').textContent).toContain("—");

    act(() => root.render(
      <OiChangeValues summary={null} historyReady={false} formatDelta={formatDelta} />,
    ));

    expect(container.querySelector('[data-testid="header-ce-change"]').textContent).toContain("—");
    expect(container.querySelector('[data-testid="header-ce-change"] [title]').title).toContain("Waiting for a prior snapshot");
  });

  it("shows loading instead of missing values while the first OI response is pending", () => {
    act(() => root.render(
      <OiChangeSummary
        summary={null}
        historyReady={false}
        loading
        timeframeLabel="15 mins"
        timeframe={15}
        onTimeframeChange={jest.fn()}
        formatDelta={formatDelta}
      />,
    ));

    expect(container.querySelector('[data-testid="change-summary"]').textContent).toContain("Loading OI change data");
    expect(container.querySelector('[data-testid="change-summary"] [role="status"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="summary-ce-change"]').textContent).toBe("Loading");
    expect(container.querySelector('[data-testid="summary-pe-change"]').textContent).toBe("Loading");

    act(() => root.render(
      <OiChangeValues summary={null} historyReady={false} loading formatDelta={formatDelta} />,
    ));
    expect(container.querySelector('[data-testid="header-ce-change"]').textContent).toContain("Loading");
    expect(container.querySelector('[data-testid="oi-change-header-values"]').getAttribute("aria-busy")).toBe("true");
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

    expect(container.querySelector('[data-testid="change-summary"]').textContent)
      .toContain("historical snapshots could not be read");
    expect(container.querySelector('[data-testid="change-summary"]').textContent)
      .not.toContain("Waiting for a prior snapshot");
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="summary-ce-change"]').title)
      .toContain("Historical OI temporarily unavailable");

    act(() => root.render(
      <OiChangeValues
        summary={null}
        historyReady={false}
        historyError
        formatDelta={formatDelta}
      />,
    ));

    expect(container.querySelector('[data-testid="header-ce-change"] [title]').title)
      .toContain("Historical OI temporarily unavailable");
  });
});
