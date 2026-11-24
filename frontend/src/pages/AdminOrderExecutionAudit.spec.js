import React, { act } from "react";
import { createRoot } from "react-dom/client";
import AdminOrderExecutionAudit from "@/pages/AdminOrderExecutionAudit";
import { api } from "@/lib/api";

jest.mock("react-router-dom", () => {
  const navigate = jest.fn();
  return { useNavigate: () => navigate };
});

jest.mock("@/lib/api", () => ({ api: { get: jest.fn() } }));

describe("AdminOrderExecutionAudit", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("loads the Admin-only daily audit and renders broker-confirmed fill status", async () => {
    api.get.mockResolvedValue({
      data: {
        date: "2026-11-24",
        read_only: true,
        generated_at: "2026-11-24T05:30:00Z",
        events: [{
          feature: "kill_switch",
          status: "EXIT_SUBMITTED",
          broker_order_id: "trigger-1",
          cancellation_status: "CANCELLED",
          square_off_order_id: "exit-1",
          square_off_requested_quantity: 10,
          created_at: "2026-11-24T05:00:00Z",
        }],
        broker_snapshot: {
          orders_available: true,
          trades_available: true,
          generated_at: "2026-11-24T05:30:00Z",
          orders: [{
            order_id: "trigger-1",
            status: "CANCELLED",
            quantity: 10,
            filled_quantity: 0,
            pending_quantity: 0,
          }, {
            order_id: "exit-1",
            tag: "SLZKS123",
            status: "OPEN",
            tradingsymbol: "NIFTY24DEC24500CE",
            transaction_type: "SELL",
            quantity: 10,
            filled_quantity: 4,
            pending_quantity: 6,
          }],
          trades: [{ order_id: "exit-1", quantity: 4, price: 100 }],
        },
      },
    });

    await act(async () => {
      root.render(<AdminOrderExecutionAudit />);
      await Promise.resolve();
    });

    expect(api.get).toHaveBeenCalledWith("/admin/order-execution/audit/today", { timeout: 20000 });
    expect(container.textContent).toContain("Daily execution audit");
    expect(container.textContent).toContain("PARTIALLY FILLED");
    expect(container.textContent).toContain("no audit-specific database writes");
    expect(container.querySelector('[data-testid="execution-audit-table"]').className).toContain("xl:block");
    const cards = container.querySelector('[data-testid="execution-audit-cards"]');
    expect(cards.className).toContain("xl:hidden");
    expect(cards.textContent).toContain("NIFTY24DEC24500CE");
    expect(cards.textContent).toContain("Tag: SLZKS123");
    expect(cards.textContent).toContain("Kite statusOPEN");
    expect(cards.textContent).toContain("Trade fills1 / 4 qty");
    expect(cards.textContent).toContain("Cancel: CANCELLED");
  });
});
