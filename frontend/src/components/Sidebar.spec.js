import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { api } from "@/lib/api";
import Sidebar from "./Sidebar";

jest.mock("@/components/BigClock", () => () => <div />);
jest.mock("@/components/StrikeAroundChips", () => () => <div />);
jest.mock("@/lib/api", () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

const flushPromises = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

describe("Sidebar indicative prices", () => {
  let container;
  let root;

  beforeEach(() => {
    jest.useFakeTimers();
    api.get.mockReset();
    api.get.mockImplementation((path) => {
      if (path === "/sidebar/note") {
        return Promise.resolve({ data: { text: "", updated_at: null } });
      }
      if (path === "/auth/state") {
        return Promise.resolve({ data: { is_admin: false, is_guest: false } });
      }
      return Promise.resolve({ data: {} });
    });
    api.post.mockReset().mockResolvedValue({ data: { ok: true } });
    api.delete.mockReset().mockResolvedValue({ data: { ok: true } });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    global.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("shows NIFTY and SENSEX together above the expiry list", async () => {
    await act(async () => {
      root.render(
        <Sidebar
          indices={["NIFTY", "SENSEX"]}
          activeIndex="NIFTY"
          current={{ atm: 25000 }}
          spotPrices={{}}
          expiries={[]}
          indicativeWindowOn
          indicativeQuotes={{
            NIFTY: { indicative_close_price: 25123.45, indicative_change_pct: 0.42 },
            SENSEX: { indicative_close_price: 82123.45, indicative_change_pct: -0.18 },
          }}
        />,
      );
    });

    const prices = container.querySelector('[data-testid="sidebar-iep"]');
    const expiries = container.querySelector(".sidebar-expiries");
    expect(prices).not.toBeNull();
    expect(prices.textContent).toContain("NIFTY");
    expect(prices.textContent).toContain("SENSEX");
    expect(prices.textContent).toContain("25,123.45");
    expect(prices.textContent).toContain("82,123.45");
    expect(prices.compareDocumentPosition(expiries) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("loads saved note text without waiting for auth state", async () => {
    let resolveNote;
    let resolveAuth;
    api.get.mockImplementation((path) => {
      if (path === "/sidebar/note") {
        return new Promise((resolve) => { resolveNote = resolve; });
      }
      if (path === "/auth/state") {
        return new Promise((resolve) => { resolveAuth = resolve; });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<Sidebar indices={[]} activeIndex="NIFTY" expiries={[]} />);
      await flushPromises();
    });

    expect(api.get).toHaveBeenCalledWith("/sidebar/note");
    expect(api.get).toHaveBeenCalledWith("/auth/state");
    expect(container.textContent).toContain("Loading…");

    await act(async () => {
      resolveNote({
        data: {
          text: "Saved desk note",
          updated_at: "2026-12-02T09:30:00.000Z",
        },
      });
      await flushPromises();
    });
    expect(container.textContent).toContain("Saved desk note");
    expect(container.textContent).not.toContain("Loading…");

    await act(async () => {
      resolveAuth({ data: { is_admin: true, is_guest: false } });
      await flushPromises();
    });
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.textContent).toContain("Saved at:");
  });

  it("labels an empty admin note as unsaved", async () => {
    api.get.mockImplementation((path) => {
      if (path === "/sidebar/note") {
        return Promise.resolve({ data: { text: "", updated_at: null } });
      }
      if (path === "/auth/state") {
        return Promise.resolve({ data: { is_admin: true, is_guest: false } });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<Sidebar indices={[]} activeIndex="NIFTY" expiries={[]} />);
      await flushPromises();
    });

    expect(container.querySelector("textarea")).not.toBeNull();
    expect(container.textContent).toContain("Not saved yet");
    expect(container.textContent).not.toContain("Saved at: —");
  });

  it("shows a retryable error instead of an empty note when loading fails", async () => {
    let noteLoads = 0;
    api.get.mockImplementation((path) => {
      if (path === "/sidebar/note") {
        noteLoads += 1;
        return noteLoads === 1
          ? Promise.reject(new Error("temporary network failure"))
          : Promise.resolve({ data: { text: "Recovered note", updated_at: null } });
      }
      if (path === "/auth/state") {
        return Promise.resolve({ data: { is_admin: false, is_guest: false } });
      }
      return Promise.resolve({ data: {} });
    });
    jest.spyOn(console, "error").mockImplementation(() => {});

    await act(async () => {
      root.render(<Sidebar indices={[]} activeIndex="NIFTY" expiries={[]} />);
      await flushPromises();
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Unable to load the note");
    expect(container.textContent).not.toContain("No note available.");

    await act(async () => {
      container.querySelector('[data-testid="note-retry"]').click();
      await flushPromises();
    });
    expect(container.textContent).toContain("Recovered note");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
