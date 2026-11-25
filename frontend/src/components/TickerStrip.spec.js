import React, { act } from "react";
import { createRoot } from "react-dom/client";
import TickerStrip from "@/components/TickerStrip";

jest.mock("@/components/InfoTip", () => function InfoTipMock({ children }) {
  return children;
});

describe("TickerStrip", () => {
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

  it("omits disabled indices from the desk ticker strip", async () => {
    const tickers = [
      { index: "NIFTY", ltp: 25000, prev_close: 24900 },
      { index: "BANKNIFTY", ltp: 52000, prev_close: 51900 },
    ];

    await act(async () => {
      root.render(
        <TickerStrip
          tickers={tickers}
          enabledIndices={["NIFTY"]}
          activeIndex="NIFTY"
          layout="header"
        />,
      );
    });

    expect(container.querySelector('[data-testid="ticker-NIFTY"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="ticker-BANKNIFTY"]')).toBeNull();
    expect(container.textContent).not.toContain("BNF");
  });
});
