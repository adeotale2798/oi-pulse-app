import React, { act } from "react";
import { createRoot } from "react-dom/client";
import OIChart, { getPositionMarkTooltipPosition } from "./OIChart";

jest.mock("recharts", () => {
  const React = require("react");
  const ResponsiveContainer = ({ children, initialDimension }) => React.createElement(
    "div",
    {
      "data-testid": "responsive-chart-container",
      "data-initial-width": initialDimension?.width,
      "data-initial-height": initialDimension?.height,
    },
    children,
  );
  const chartRows = React.createContext([]);
  const ReferenceLine = ({ x, label }) => React.createElement(
    "g",
    {
      "data-testid": "reference-line",
      "data-x": x,
      "data-font-size": label?.fontSize,
      "data-label-position": label?.position,
      "data-label-offset": label?.offset,
    },
    React.createElement("text", null, label?.value || ""),
  );
  const flattenChildren = (children) => React.Children.toArray(children).flatMap((child) => (
    child.type === React.Fragment ? flattenChildren(child.props.children) : [child]
  ));
  const Bar = ({ dataKey, shape }) => {
    const data = React.useContext(chartRows);
    if (typeof shape !== "function") return null;
    return React.createElement(
      React.Fragment,
      null,
      data.map((payload, index) => React.createElement(
        React.Fragment,
        { key: `${dataKey}-${index}` },
        shape({ x: 10, y: 40, width: 10, height: 20, payload, index }),
      )),
    );
  };
  const BarChart = ({ children, data, margin }) => React.createElement(
    chartRows.Provider,
    { value: data || [] },
    React.createElement(
      "svg",
      { "data-top-pad": margin?.top },
      flattenChildren(children).filter((child) => child.type === ReferenceLine || child.type === Bar),
    ),
  );
  return {
    BarChart,
    Bar,
    CartesianGrid: () => null,
    Legend: () => null,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip: () => null,
    XAxis: () => null,
    YAxis: () => null,
  };
});

jest.mock("@/lib/positionsBook", () => ({
  readPositionsBook: () => globalThis.__oiChartPositionsBook || { kite_connected: false },
  subscribePositionsBook: (listener) => {
    globalThis.__oiChartPositionsBookListeners?.add(listener);
    return () => globalThis.__oiChartPositionsBookListeners?.delete(listener);
  },
}));

describe("getPositionMarkTooltipPosition", () => {
  const dimensions = {
    tooltipWidth: 160,
    tooltipHeight: 56,
    containerWidth: 300,
    containerHeight: 280,
  };

  it("keeps the P&L tooltip inside horizontal chart edges", () => {
    expect(getPositionMarkTooltipPosition({
      ...dimensions,
      anchorX: 298,
      anchorY: 150,
    })).toEqual({ left: 132, top: 88, placement: "above" });

    expect(getPositionMarkTooltipPosition({
      ...dimensions,
      anchorX: 2,
      anchorY: 150,
    })).toEqual({ left: 8, top: 88, placement: "above" });
  });

  it("places the P&L tooltip below a top-edge marker and above a bottom-edge marker", () => {
    expect(getPositionMarkTooltipPosition({
      ...dimensions,
      anchorX: 150,
      anchorY: 8,
      markerHeight: 16,
    })).toEqual({ left: 70, top: 30, placement: "below" });

    expect(getPositionMarkTooltipPosition({
      ...dimensions,
      anchorX: 150,
      anchorY: 270,
      markerHeight: 16,
    })).toEqual({ left: 70, top: 208, placement: "above" });
  });
});

describe("OIChart", () => {
  let container;
  let root;
  let originalResizeObserver;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    global.IS_REACT_ACT_ENVIRONMENT = true;
    originalResizeObserver = global.ResizeObserver;
    global.ResizeObserver = class {
      constructor(callback) {
        this.callback = callback;
      }

      observe(target) {
        const height = target.className.includes("h-[280px]") ? 280 : 440;
        this.callback([{ contentRect: { width: 640, height } }]);
      }

      disconnect() {}
    };
    globalThis.__oiChartPositionsBook = { kite_connected: false };
    globalThis.__oiChartPositionsBookListeners = new Set();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete globalThis.__oiChartPositionsBook;
    delete globalThis.__oiChartPositionsBookListeners;
    if (originalResizeObserver === undefined) delete global.ResizeObserver;
    else global.ResizeObserver = originalResizeObserver;
  });

  it("waits for a measured chart box before mounting Recharts", async () => {
    let reportSize;
    global.ResizeObserver = class {
      constructor(callback) {
        reportSize = callback;
      }

      observe() {}

      disconnect() {}
    };
    const current = {
      index: "NIFTY",
      expiry: "2026-11-26",
      atm: 10000,
      price: 10000,
      strikes: [{ strike: 10000, pe_oi: 1000, ce_oi: 1200 }],
    };

    await act(async () => {
      root.render(<OIChart current={null} previous={null} mode="kite" atm={10000} compact />);
    });
    expect(container.querySelector('[data-testid="oi-chart-unavailable"]')).not.toBeNull();

    await act(async () => {
      root.render(<OIChart current={current} previous={null} mode="kite" atm={10000} compact />);
    });
    expect(container.querySelector('[data-testid="responsive-chart-container"]')).toBeNull();

    await act(async () => {
      reportSize([{ contentRect: { width: 320, height: 280 } }]);
    });
    const chart = container.querySelector('[data-testid="responsive-chart-container"]');
    expect(chart.dataset.initialWidth).toBe("320");
    expect(chart.dataset.initialHeight).toBe("280");
  });

  it("shows signed guides above the chart and uses compact phone labels", async () => {
    const current = {
      index: "NIFTY",
      expiry: "2026-11-26",
      atm: 10000,
      price: 10000,
      strikes: Array.from({ length: 61 }, (_, index) => ({
        strike: 9700 + index * 10,
        pe_oi: 1000,
        ce_oi: 1200,
      })),
    };

    await act(async () => {
      root.render(
        <OIChart
          current={current}
          previous={null}
          mode="kite"
          atm={10000}
          showOI={false}
          compact
          atmDistanceGuidesEnabled
          atmDistanceGuideIntervalPct={0.5}
        />,
      );
    });

    const guideLines = Array.from(container.querySelectorAll('[data-testid="reference-line"]'))
      .filter((line) => /^[+-]\d/.test(line.textContent));
    expect(guideLines.map((line) => line.textContent)).toEqual([
      "-0.5%", "+0.5%", "-1%", "+1%", "-1.5%", "+1.5%", "-2%", "+2%",
      "-2.5%", "+2.5%", "-3%", "+3%",
    ]);
    expect(guideLines.every((line) => line.dataset.fontSize === "8")).toBe(true);
    expect(guideLines.every((line) => line.dataset.labelPosition === "top")).toBe(true);
    expect(guideLines.every((line) => line.dataset.labelOffset === "10")).toBe(true);
    expect(container.querySelector('[data-testid="atm-distance-guide-caption"]')).toBeNull();
    expect(container.querySelector("[data-top-pad]").dataset.topPad).toBe("36");

    await act(async () => {
      root.render(
        <OIChart
          current={current}
          previous={null}
          mode="kite"
          atm={10000}
          showOI={false}
          atmDistanceGuidesEnabled
          atmDistanceGuideIntervalPct={0.5}
        />,
      );
    });
    const desktopGuideLines = Array.from(container.querySelectorAll('[data-testid="reference-line"]'))
      .filter((line) => /^[+-]\d/.test(line.textContent));
    expect(desktopGuideLines.every((line) => line.dataset.labelOffset === "12")).toBe(true);

    await act(async () => {
      root.render(
        <OIChart
          current={current}
          previous={null}
          mode="kite"
          atm={10000}
          showOI={false}
          compact
          atmDistanceGuidesEnabled={false}
          atmDistanceGuideIntervalPct={0.5}
        />,
      );
    });
    expect(container.querySelector("[data-top-pad]").dataset.topPad).toBe("28");
    expect(Array.from(container.querySelectorAll('[data-testid="reference-line"]'))
      .filter((line) => /^[+-]\d/.test(line.textContent))).toHaveLength(0);
  });

  it("uses the configured ATM interval when drawing guides", async () => {
    const current = {
      index: "NIFTY",
      expiry: "2026-11-26",
      atm: 10000,
      price: 10000,
      strikes: Array.from({ length: 61 }, (_, index) => ({
        strike: 9700 + index * 10,
        pe_oi: 1000,
        ce_oi: 1200,
      })),
    };

    await act(async () => {
      root.render(
        <OIChart
          current={current}
          previous={null}
          mode="kite"
          atm={10000}
          atmDistanceGuidesEnabled
          atmDistanceGuideIntervalPct={1}
        />,
      );
    });

    const guideLabels = Array.from(container.querySelectorAll('[data-testid="reference-line"]'))
      .map((line) => line.textContent)
      .filter((label) => /^[+-]\d/.test(label));
    expect(guideLabels).toEqual(["-1%", "+1%", "-2%", "+2%", "-3%", "+3%"]);
  });

  it("keeps tapped P&L visible until dismissed while keeping hover and keyboard access", async () => {
    const position = (unrealised) => ({
      index: "NIFTY",
      strike: 23650,
      side: "CE",
      quantity: -65,
      exited: false,
      expiry_iso: "2026-09-22",
      lot_size: 65,
      unrealised,
    });
    const current = {
      index: "NIFTY",
      expiry: "2026-09-22",
      price: 23650,
      strikes: [{ strike: 23650, pe_oi: 1000, ce_oi: 1200 }],
    };
    globalThis.__oiChartPositionsBook = {
      kite_connected: true,
      positions: [position(1432)],
    };

    await act(async () => {
      root.render(<OIChart current={current} previous={null} mode="kite" atm={23650} compact />);
    });

    let marker = container.querySelector('[data-testid="oi-pos-mark-CE-23650"]');
    expect(marker).not.toBeNull();
    expect(marker.getAttribute("role")).toBe("button");
    expect(marker.getAttribute("aria-label")).toContain("P&L");

    await act(async () => {
      marker.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="oi-pos-mark-hover"]').textContent).toContain("P&L +₹1,432");

    globalThis.__oiChartPositionsBook = {
      kite_connected: true,
      positions: [position(-276)],
    };
    await act(async () => {
      for (const listener of globalThis.__oiChartPositionsBookListeners) {
        listener(globalThis.__oiChartPositionsBook);
      }
    });
    expect(container.querySelector('[data-testid="oi-pos-mark-hover"]').textContent).toContain("P&L -₹276");

    await act(async () => {
      marker.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
    });
    expect(container.querySelector('[data-testid="oi-pos-mark-hover"]')).toBeNull();

    marker = container.querySelector('[data-testid="oi-pos-mark-CE-23650"]');
    await act(async () => {
      const touchStart = new Event("pointerdown", { bubbles: true });
      Object.assign(touchStart, { pointerType: "touch", clientX: 24, clientY: 24 });
      marker.dispatchEvent(touchStart);
      marker.dispatchEvent(new Event("pointerup", { bubbles: true }));
      marker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="oi-pos-mark-hover"]').textContent).toContain("P&L -₹276");

    await act(async () => {
      marker.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
    });
    expect(container.querySelector('[data-testid="oi-pos-mark-hover"]')).not.toBeNull();

    await act(async () => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="oi-pos-mark-hover"]')).toBeNull();

    await act(async () => marker.focus());
    expect(container.querySelector('[data-testid="oi-pos-mark-hover"]')).not.toBeNull();
    await act(async () => marker.blur());
    expect(container.querySelector('[data-testid="oi-pos-mark-hover"]')).toBeNull();

    marker = container.querySelector('[data-testid="oi-pos-mark-CE-23650"]');
    await act(async () => {
      marker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const closeButton = container.querySelector('[data-testid="oi-pos-mark-dismiss"]');
    expect(closeButton).not.toBeNull();
    await act(async () => {
      closeButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="oi-pos-mark-hover"]')).toBeNull();
  });
});
