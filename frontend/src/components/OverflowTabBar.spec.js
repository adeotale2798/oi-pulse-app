import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import OverflowTabBar from "./OverflowTabBar";

describe("OverflowTabBar hidden-page control", () => {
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
    tabs: [{ v: "oi", l: "Open Interest" }],
    value: "oi",
    onChange: jest.fn(),
    onHideTab: jest.fn(),
    onRestoreTab: jest.fn(),
  };

  it("does not render the restore control when no pages are hidden", async () => {
    await act(async () => {
      root.render(<OverflowTabBar {...baseProps} hiddenTabs={[]} />);
    });

    expect(container.querySelector('[data-testid="dashboard-add-page"]')).toBeNull();
  });

  it("keeps the restore menu available above other page layers", async () => {
    await act(async () => {
      root.render(
        <OverflowTabBar
          {...baseProps}
          hiddenTabs={[{ v: "buildup", l: "Build-up" }]}
        />,
      );
    });

    const button = container.querySelector('[data-testid="dashboard-add-page"]');
    expect(button).not.toBeNull();
    expect(button.parentElement.className).toContain("z-30");

    await act(async () => {
      button.click();
    });

    const menu = document.body.querySelector('[data-testid="dashboard-hidden-pages-menu"]');
    expect(menu).not.toBeNull();
    expect(menu.className).toContain("z-[240]");
    expect(menu.textContent).toContain("Build-up");
  });

  it("links visible tabs to their panels", async () => {
    await act(async () => {
      root.render(
        <Tabs value="oi">
          <OverflowTabBar {...baseProps} />
          <TabsContent
            value="oi"
            id="dashboard-panel-oi"
            aria-labelledby="dashboard-tab-oi"
          >
            Open Interest panel
          </TabsContent>
        </Tabs>,
      );
    });

    const tab = container.querySelector('[role="tab"]');
    const panel = container.querySelector('[role="tabpanel"]');
    expect(tab.id).toBe("dashboard-tab-oi");
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(tab.getAttribute("aria-controls")).toBe("dashboard-panel-oi");
    expect(panel.id).toBe(tab.getAttribute("aria-controls"));
    expect(panel.getAttribute("aria-labelledby")).toBe(tab.id);
  });

  it("keeps the active overflow page represented in the tablist", async () => {
    const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return this.getAttribute("data-testid") === "dashboard-tab-bar" ? 200 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() {
        return this.hasAttribute("data-tab-measure") ? 80 : 0;
      },
    });

    try {
      await act(async () => {
        root.render(
          <Tabs value="two">
            <OverflowTabBar
              {...baseProps}
              tabs={[
                { v: "one", l: "One" },
                { v: "two", l: "Two" },
                { v: "three", l: "Three" },
              ]}
              value="two"
            />
            <TabsContent
              value="two"
              id="dashboard-panel-two"
              aria-labelledby="dashboard-tab-two"
            >
              Selected panel
            </TabsContent>
          </Tabs>,
        );
      });

      const activeTab = container.querySelector('[data-testid="tab-selected-overflow-two"]');
      const tablist = container.querySelector('[role="tablist"]');
      const panel = container.querySelector('[role="tabpanel"]');
      expect(activeTab).not.toBeNull();
      expect(activeTab.getAttribute("aria-selected")).toBe("true");
      expect(activeTab.getAttribute("aria-controls")).toBe("dashboard-panel-two");
      expect(panel.getAttribute("aria-labelledby")).toBe(activeTab.id);
      expect(tablist.contains(container.querySelector('[data-testid="tab-more"]'))).toBe(false);
    } finally {
      if (clientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
      else delete HTMLElement.prototype.clientWidth;
      if (offsetWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", offsetWidth);
      else delete HTMLElement.prototype.offsetWidth;
    }
  });
});
