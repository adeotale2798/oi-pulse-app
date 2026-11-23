import { activateDashboardPage, pageAllowed, sanitizePageList } from "./dashboardPages";

describe("Admin-only dashboard pages", () => {
  it("allows Sell Candidates on the Admin desk but never for members or guests", () => {
    expect(pageAllowed("sell-candidates", {
      isAdmin: true,
      adminPages: ["sell-candidates"],
    })).toBe(true);
    expect(pageAllowed("sell-candidates", {
      isAdmin: false,
      visiblePages: ["sell-candidates"],
    })).toBe(false);
    expect(pageAllowed("sell-candidates", {
      isAdmin: false,
      visiblePages: ["sell-candidates"],
      pagesReady: false,
    })).toBe(false);
  });

  it("strips candidate-page IDs from public lists and preserves Admin lists", () => {
    expect(sanitizePageList(["sell-candidates", "oi-change"])).toEqual(["oi-change"]);
    expect(sanitizePageList(["sell-candidates"])).toEqual(["oi-change"]);
    expect(sanitizePageList(["sell-candidates", "oi-change"], undefined, true))
      .toEqual(["sell-candidates", "oi-change"]);
  });
});

describe("dashboard shortcut navigation", () => {
  it("restores a hidden page before activating it", async () => {
    const calls = [];
    const opened = await activateDashboardPage("holidays", {
      enabled: true,
      hiddenPages: ["holidays"],
      revealPage: async (pageId) => {
        calls.push(`restore:${pageId}`);
        return true;
      },
      setActivePage: (pageId) => calls.push(`activate:${pageId}`),
    });

    expect(opened).toBe(true);
    expect(calls).toEqual(["restore:holidays", "activate:holidays"]);
  });

  it("does not activate a disabled page or one that could not be restored", async () => {
    const revealPage = jest.fn(async () => false);
    const setActivePage = jest.fn();

    await expect(activateDashboardPage("holidays", {
      enabled: false,
      hiddenPages: [],
      revealPage,
      setActivePage,
    })).resolves.toBe(false);
    expect(revealPage).not.toHaveBeenCalled();

    await expect(activateDashboardPage("holidays", {
      enabled: true,
      hiddenPages: ["holidays"],
      revealPage,
      setActivePage,
    })).resolves.toBe(false);
    expect(setActivePage).not.toHaveBeenCalled();
  });
});
