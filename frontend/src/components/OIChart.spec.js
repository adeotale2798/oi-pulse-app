import React, { act } from "react";
import { createRoot } from "react-dom/client";
import OIChart from "./OIChart";

jest.mock("recharts", () => {
  const React = require("react");
  const passthrough = ({ children }) => React.createElement(React.Fragment, null, children);
  const ReferenceLine = ({ x, label }) => React.createElement(
    "span",
    {
      "data-testid": "reference-line",
      "data-x": x,
      "data-font-size": label?.fontSize,
      "data-label-position": label?.position,
      "data-label-offset": label?.offset,
    },
    label?.value || "",
  );
  const BarChart = ({ children, margin }) => React.createElement(
    "div",
    { "data-top-pad": margin?.top },
    React.Children.toArray(children).filter((child) => child.type === ReferenceLine),
  );
  return {
    BarChart,
    Bar: () => null,
    CartesianGrid: () => null,
    Legend: () => null,
    ReferenceLine,
    ResponsiveContainer: passthrough,
    Tooltip: () => null,
    XAxis: () => null,
    YAxis: () => null,
  };
});

jest.mock("@/lib/positionsBook", () => ({
  readPositionsBook: () => ({ kite_connected: false }),
  subscribePositionsBook: () => () => {},
}));

describe("OIChart ATM distance guides", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    global.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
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
});
