import React, { act } from "react";
import { createRoot } from "react-dom/client";
import OvernightGapBrief from "./OvernightGapBrief";
import { api, fetchOIChange } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  api: {
    get: jest.fn(() => Promise.resolve({ data: {} })),
    post: jest.fn(() => Promise.resolve({ data: { guide: "Do\nKeep risk measured." } })),
  },
  fetchOIChange: jest.fn(() => Promise.resolve({})),
  fetchJournalPeriod: jest.fn(() => Promise.resolve({})),
  subscribeExtras: jest.fn(() => () => {}),
}));

describe("OvernightGapBrief", () => {
  let container;
  let root;
  let originalMatchMedia;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-28T06:00:00.000Z"));
    localStorage.clear();
    localStorage.setItem("oiCarryDeskAi", "1");
    originalMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn(() => ({ matches: false, addListener: jest.fn(), removeListener: jest.fn() }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    global.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.matchMedia = originalMatchMedia;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("keeps panel text opaque while preserving the configured surface translucency", async () => {
    await act(async () => {
      root.render(<OvernightGapBrief isAdmin />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const panel = container.querySelector('[data-testid="overnight-gap-brief"]');
    expect(api.post).toHaveBeenCalledWith("/desk-guide", expect.any(Object));
    expect(panel).not.toBeNull();
    expect(panel.classList.contains("oi-carry-popup")).toBe(true);
    expect(panel.style.opacity).toBe("");
    expect(panel.style.getPropertyValue("--oi-popup-surface-opacity")).toBe("0.92");
  });

  it("uses the last stored session OI snapshots after polling has closed", async () => {
    api.get.mockResolvedValue({ data: { is_oi_polling: false } });
    fetchOIChange.mockResolvedValue({
      current: {
        timestamp: "2026-11-27T15:30:00+05:30",
        strikes: [{ strike: 100, ce_oi: 1100, pe_oi: 2000 }],
      },
      also_windows: {
        session: {
          minutes: 375,
          previous: {
            timestamp: "2026-11-27T09:15:00+05:30",
            strikes: [{ strike: 100, ce_oi: 1000, pe_oi: 1000 }],
          },
        },
      },
      data_status: { label: "Last session" },
    });

    await act(async () => {
      root.render(<OvernightGapBrief isAdmin />);
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(3000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(api.get).not.toHaveBeenCalledWith("/market/status");
    expect(fetchOIChange).toHaveBeenCalledTimes(3);
    expect(fetchOIChange).toHaveBeenCalledWith("NIFTY", 15, { also: "session" });
    const niftyRow = container.querySelector('[data-testid="overnight-bias-NIFTY"]');
    expect(niftyRow.textContent).toContain("PE OI lead");
    expect(niftyRow.textContent).toContain("Last session");
    expect(container.querySelector('[data-testid="overnight-gap-verdict"]')?.textContent)
      .not.toContain("Check live OI data");
    expect(container.querySelector('[data-testid="overnight-gap-advice"]')?.textContent)
      .not.toContain("Session OI evidence is missing or incomplete");
  });

  it("uses only enabled indices when checking session OI evidence", async () => {
    fetchOIChange.mockImplementation((idx) => (
      idx === "NIFTY"
        ? Promise.resolve({
          current: {
            timestamp: "2026-11-27T15:30:00+05:30",
            strikes: [{ strike: 100, ce_oi: 1100, pe_oi: 2000 }],
          },
          also_windows: {
            session: {
              minutes: 375,
              previous: {
                timestamp: "2026-11-27T09:15:00+05:30",
                strikes: [{ strike: 100, ce_oi: 1000, pe_oi: 1000 }],
              },
            },
          },
          data_status: { label: "Last session" },
        })
        : Promise.reject(new Error("Index is disabled"))
    ));

    await act(async () => {
      root.render(<OvernightGapBrief isAdmin indices={["NIFTY"]} activeIndex="NIFTY" />);
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(3000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchOIChange).toHaveBeenCalledTimes(1);
    expect(fetchOIChange).toHaveBeenCalledWith("NIFTY", 15, { also: "session" });
    expect(container.querySelector('[data-testid="overnight-gap-verdict"]')?.textContent)
      .not.toContain("Check live OI data");
  });
});
