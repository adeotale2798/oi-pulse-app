import React, { act } from "react";
import { createRoot } from "react-dom/client";
import CasPanel from "./CasPanel";
import { api } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

describe("CasPanel guest access", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.setItem("casDeskArm", "auto");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockResolvedValue({
      data: {
        role: "guest",
        plain: { mode_label: "Idle" },
        settings: { auto_trade_mode: "live", auto_trade_enabled: true, auto_trade_lots: 2 },
        auto_trade: { status: "EXECUTED", order_id: "admin-auto-order-456" },
        state: {
          fills: [{ order_id: "admin-cas-order-123", tradingsymbol: "NIFTY26DEC25000CE" }],
        },
      },
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.removeItem("casDeskArm");
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    jest.clearAllMocks();
  });

  it("does not render Admin Auto Trade activity or broker fills for guests", async () => {
    await act(async () => {
      root.render(<CasPanel isAdmin={false} isKiteMode />);
    });

    expect(container.querySelector('[data-testid="cas-arm-auto"]')).toBeNull();
    expect(container.querySelector('[data-testid="cas-auto-trade"]')).toBeNull();
    expect(container.querySelector('[data-testid="cas-fill-row"]')).toBeNull();
    expect(container.textContent).not.toContain("admin-auto-order-456");
    expect(container.textContent).not.toContain("admin-cas-order-123");
    expect(container.textContent).not.toContain("NIFTY26DEC25000CE");
  });
});
