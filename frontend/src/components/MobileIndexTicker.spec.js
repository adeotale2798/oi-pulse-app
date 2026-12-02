import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MobileIndexTicker from "./MobileIndexTicker";
import { subscribeExtras, unsubscribeExtras } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  api: { get: jest.fn() },
  subscribeExtras: jest.fn(),
  unsubscribeExtras: jest.fn(),
}));

jest.mock("@/components/GiftSessionsModal", () => () => null);

describe("MobileIndexTicker", () => {
  let container;
  let root;
  let extrasListener;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    extrasListener = null;
    subscribeExtras.mockImplementation((listener) => {
      extrasListener = listener;
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    unsubscribeExtras.mockClear();
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("shares the existing GIFT NIFTY extras quote with the sticky index tiles", async () => {
    const onGiftNiftyQuote = jest.fn();
    const quote = { last: 25881.5, change: 144.2, change_pct: 0.56 };

    await act(async () => {
      root.render(
        <MobileIndexTicker
          activeIndex="NIFTY"
          onSelectIndex={jest.fn()}
          onGiftNiftyQuote={onGiftNiftyQuote}
          tickers={[]}
          indices={["NIFTY"]}
        />,
      );
    });
    expect(onGiftNiftyQuote).toHaveBeenLastCalledWith(null);

    await act(async () => {
      extrasListener({ gift_nifty: quote, windows: { gift: { open_now: true } } });
    });

    expect(onGiftNiftyQuote).toHaveBeenLastCalledWith({ ...quote, open_now: true });

    await act(async () => {
      extrasListener({ gift_nifty: quote, windows: { gift: { open_now: false } } });
    });

    expect(onGiftNiftyQuote).toHaveBeenLastCalledWith({ ...quote, open_now: false });
  });
});
