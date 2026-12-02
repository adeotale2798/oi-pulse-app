import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MobileStickyChrome from "./MobileStickyChrome";

describe("MobileStickyChrome hidden-page control", () => {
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

  const baseProps = {
    activeIndex: "NIFTY",
    indices: ["NIFTY"],
    tabs: [{ v: "oi", l: "Open Interest" }],
    activeTab: "oi",
    onSelectIndex: jest.fn(),
    onChangeTab: jest.fn(),
    onHideTab: jest.fn(),
    onRestoreTab: jest.fn(),
  };

  it("uses a translucent sticky base behind the mobile dashboard controls", async () => {
    await act(async () => {
      root.render(<MobileStickyChrome {...baseProps} />);
    });

    expect(container.querySelector('[data-testid="mobile-sticky-chrome"]').className).toContain("bg-white/75");
  });

  it("does not render the restore control when no pages are hidden", async () => {
    await act(async () => {
      root.render(<MobileStickyChrome {...baseProps} hiddenTabs={[]} />);
    });

    expect(container.querySelector('[data-testid="dashboard-add-page-mobile"]')).toBeNull();
  });

  it("renders and opens the restore menu when a page is hidden", async () => {
    await act(async () => {
      root.render(
        <MobileStickyChrome
          {...baseProps}
          hiddenTabs={[{ v: "buildup", l: "Build-up" }]}
        />,
      );
    });

    const button = container.querySelector('[data-testid="dashboard-add-page-mobile"]');
    expect(button).not.toBeNull();
    expect(button.getAttribute("aria-label")).toBe("Restore hidden dashboard pages");
    expect(button.className).toContain("rounded-full");
    expect(button.querySelectorAll("svg")).toHaveLength(2);
    const actionDock = container.querySelector('[data-testid="mobile-dashboard-tab-actions"]');
    expect(actionDock.className).toContain("rounded-l-full");
    expect(actionDock.className).toContain("rounded-r-none");
    expect(actionDock.className).toContain("bg-white/40");
    expect(actionDock.className).toContain("-right-1.5");
    expect(actionDock.className).toContain("border-r-0");
    expect(actionDock.className).toContain("backdrop-blur-sm");
    expect(actionDock.contains(button)).toBe(true);

    await act(async () => {
      button.click();
    });

    const menu = document.body.querySelector('[data-testid="dashboard-hidden-pages-menu-mobile"]');
    expect(menu).not.toBeNull();
    expect(menu.textContent).toContain("Build-up");
  });

  it("overlays the translucent action dock on the scrollable phone tabs", async () => {
    await act(async () => {
      root.render(
        <MobileStickyChrome
          {...baseProps}
          tabs={[
            { v: "oi", l: "OI Change" },
            { v: "positions", l: "Positions" },
            { v: "open-interest", l: "Open Interest" },
          ]}
          hiddenTabs={[{ v: "buildup", l: "Build-up" }]}
          onToggleInfoTiles={jest.fn()}
        />,
      );
    });

    const tabs = container.querySelector('[data-testid="mobile-sticky-tabs"]');
    const dock = container.querySelector('[data-testid="mobile-dashboard-tab-actions"]');
    expect(tabs.className).toContain("overflow-x-auto");
    expect(tabs.className).toContain("pr-36");
    expect(dock.className).toContain("absolute");
    expect(dock.contains(container.querySelector('[data-testid="dashboard-add-page-mobile"]'))).toBe(true);
    expect(dock.contains(container.querySelector('[data-testid="btn-toggle-info-tiles-mobile"]'))).toBe(true);
  });

  it("pairs GIFT NIFTY with NIFTY until the sticky rail becomes slim", async () => {
    const props = {
      ...baseProps,
      indices: ["NIFTY", "SENSEX"],
      indexQuotes: {
        NIFTY: { price: 25670, changePts: -223.25, changePct: -0.86 },
        SENSEX: { price: 83630.69, changePts: -852.39, changePct: -1.01 },
      },
      giftNiftyQuote: { last: 25881.5, change: 144.2, change_pct: 0.56, open_now: true },
    };

    await act(async () => {
      root.render(<MobileStickyChrome {...props} />);
    });

    expect(container.querySelector('[data-testid="gift-nifty-inline-price"]').textContent).toBe("25,881.5");
    expect(container.querySelector('[data-testid="gift-nifty-inline-change"]').textContent).toContain("+144");
    expect(container.querySelector('[data-testid="gift-nifty-session-indicator"]').className).toContain("bg-emerald-500");
    expect(container.querySelector('[data-testid="gift-nifty-inline-price"]').className).toContain("text-[11px]");
    expect(container.querySelector('[data-testid="gift-nifty-inline-change"]').className).toContain("text-[9px]");
    const giftLabel = container.querySelector('[data-testid="gift-nifty-inline-label"]');
    expect(giftLabel.textContent).toBe("GIFT NIFTY");
    expect(giftLabel.className).toContain("min-w-0");
    expect(giftLabel.className).toContain("truncate");

    await act(async () => {
      root.render(<MobileStickyChrome {...props} giftNiftyQuote={{ ...props.giftNiftyQuote, open_now: false }} />);
    });
    expect(container.querySelector('[data-testid="gift-nifty-session-indicator"]').className).toContain("bg-slate-300");

    await act(async () => {
      root.render(<MobileStickyChrome {...props} chromeSlim />);
    });

    expect(container.querySelector('[data-testid="gift-nifty-inline"]')).toBeNull();
    expect(container.querySelector('[data-testid="mobile-index-quote-NIFTY"]').textContent).toContain("25,670");
    expect(container.querySelector('[data-testid="mobile-index-quote-SENSEX"]').textContent).toContain("83,630.7");
    expect(container.querySelector('[data-testid="mobile-index-change-NIFTY"]').textContent.trim()).toBe("-223");
    expect(container.querySelector('[data-testid="mobile-index-change-NIFTY"]').title).toContain("-0.86%");
    expect(container.querySelector('[data-testid="mobile-index-change-SENSEX"]').textContent.trim()).toBe("-852");
    expect(container.querySelector('[data-testid="mobile-index-change-NIFTY"]').className).toContain("text-rose-700");
  });

  it("gives the NIFTY and GIFT NIFTY pair enough width alongside three enabled indices", async () => {
    await act(async () => {
      root.render(
        <MobileStickyChrome
          {...baseProps}
          indices={["NIFTY", "SENSEX", "BANKNIFTY"]}
          indexQuotes={{
            NIFTY: { price: 25670 },
            SENSEX: { price: 83630.69 },
            BANKNIFTY: { price: 63785.6 },
          }}
          giftNiftyQuote={{ last: 25881.5, change: 144.2, change_pct: 0.56, open_now: true }}
        />,
      );
    });

    const switcher = container.querySelector('[data-testid="mobile-index-switcher"]');
    expect(switcher.className).toContain("grid-cols-4");
    expect(container.querySelector('[data-testid="mobile-index-NIFTY"]').className).toContain("col-span-2");
    expect(container.querySelector('[data-testid="mobile-index-SENSEX"]').className).not.toContain("col-span-2");
    expect(container.querySelector('[data-testid="mobile-index-BANKNIFTY"]').className).not.toContain("col-span-2");
    expect(container.querySelector('[data-testid="gift-nifty-inline-label"]').textContent).toBe("GIFT NIFTY");
  });

  it("removes the paired GIFT quote when NIFTY is not enabled and uses a clear Events action", async () => {
    const onToggleInfoTiles = jest.fn();
    await act(async () => {
      root.render(
        <MobileStickyChrome
          {...baseProps}
          activeIndex="SENSEX"
          indices={["SENSEX"]}
          giftNiftyQuote={{ last: 25881.5, change: 144.2, change_pct: 0.56, open_now: false }}
          onToggleInfoTiles={onToggleInfoTiles}
          infoTilesOpen={false}
        />,
      );
    });

    expect(container.querySelector('[data-testid="mobile-index-NIFTY"]')).toBeNull();
    expect(container.querySelector('[data-testid="gift-nifty-inline"]')).toBeNull();
    const eventsButton = container.querySelector('[data-testid="btn-toggle-info-tiles-mobile"]');
    expect(eventsButton.textContent).toContain("Events");
    expect(eventsButton.className).toContain("rounded-full");
    expect(eventsButton.className).toContain("bg-transparent");
    expect(eventsButton.querySelectorAll("svg")).toHaveLength(1);
    expect(eventsButton.querySelector("svg").getAttribute("class")).not.toContain("rotate-180");
    await act(async () => {
      eventsButton.click();
    });
    expect(onToggleInfoTiles).toHaveBeenCalledWith(true);

    await act(async () => {
      root.render(
        <MobileStickyChrome
          {...baseProps}
          indices={["SENSEX"]}
          onToggleInfoTiles={onToggleInfoTiles}
          infoTilesOpen
        />,
      );
    });
    const expandedEventsButton = container.querySelector('[data-testid="btn-toggle-info-tiles-mobile"]');
    expect(expandedEventsButton.getAttribute("aria-expanded")).toBe("true");
    expect(expandedEventsButton.className).toContain("bg-emerald-100/70");
    expect(expandedEventsButton.querySelectorAll("svg")).toHaveLength(1);
    expect(expandedEventsButton.querySelector("svg").getAttribute("class")).toContain("rotate-180");
  });
});
