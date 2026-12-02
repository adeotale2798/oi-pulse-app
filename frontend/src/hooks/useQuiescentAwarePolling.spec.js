import React, { act } from "react";
import { createRoot } from "react-dom/client";
import useQuiescentAwarePolling from "./useQuiescentAwarePolling";

describe("useQuiescentAwarePolling", () => {
  let container;
  let root;

  beforeEach(() => {
    jest.useFakeTimers();
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    jest.spyOn(console, "debug").mockImplementation(() => {});
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    console.debug.mockRestore();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    jest.useRealTimers();
  });

  it("retries a delayed first poll canceled by a market-status update", async () => {
    const callback = jest.fn();
    const dedupeKey = "delayed-status-transition-test";
    function Poller({ status }) {
      useQuiescentAwarePolling(callback, 60_000, [], {
        status,
        delayMs: 100,
        allowDuringQuiescent: true,
        dedupeKey,
      });
      return null;
    }

    await act(async () => {
      root.render(<Poller status={{ market: { is_market_open: true } }} />);
    });
    await act(async () => {
      root.render(<Poller status={{ market: { is_market_open: false } }} />);
    });

    act(() => jest.advanceTimersByTime(99));
    expect(callback).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(callback).toHaveBeenCalledTimes(1);
  });
});
