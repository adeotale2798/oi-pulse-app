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

    expect(api.get).toHaveBeenCalledWith(
      "/admin/order-execution/audit/today",
      expect.objectContaining({ params: expect.objectContaining({ date: expect.any(String) }), timeout: 20000 }),
    );
    expect(container.querySelector('[data-testid="execution-audit-date"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="execution-audit-prev-day"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="execution-audit-next-day"]')).toBeTruthy();
    expect(container.textContent).toContain("Daily execution audit");
    expect(container.textContent).toContain("PARTIALLY FILLED");
    expect(container.textContent).toContain("runtime records are read-only here");
    const records = container.querySelector('[data-testid="execution-audit-records"]');
    expect(records.textContent).toContain("NIFTY24DEC24500CE");
    expect(records.textContent).toContain("Tag: SLZKS123");
    expect(records.textContent).toContain("Kite status: OPEN");
    expect(records.textContent).toContain("Trade fills1 / 4 qty");
    expect(records.textContent).toContain("Cancel: CANCELLED");
    expect(records.textContent).toContain("24 Nov, 10:30:00 AM IST");
  });

  it("loads one selected historical date and explains live broker evidence is current-day only", async () => {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    api.get
      .mockResolvedValueOnce({
        data: {
          date: today,
          events: [],
          broker_snapshot: { orders_available: true, trades_available: true, orders: [], trades: [] },
        },
      })
      .mockResolvedValueOnce({
        data: {
          date: "2025-01-02",
          events: [],
          broker_snapshot: {
            orders_available: false,
            trades_available: false,
            orders_error: "Kite broker verification is available only for today's audit date.",
            trades_error: "Kite broker verification is available only for today's audit date.",
            orders: [],
            trades: [],
          },
        },
      });

    await act(async () => {
      root.render(<AdminOrderExecutionAudit />);
      await Promise.resolve();
    });
    const dateInput = container.querySelector('[data-testid="execution-audit-date"]');
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set;
      setValue.call(dateInput, "2025-01-02");
      dateInput.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.get).toHaveBeenLastCalledWith(
      "/admin/order-execution/audit/today",
      expect.objectContaining({ params: { date: "2025-01-02" } }),
    );
    expect(container.querySelector('[data-testid="execution-audit-historical-note"]')?.textContent)
      .toContain("historical broker verification is intentionally not shown");
    expect(container.textContent)
      .toContain("current Kite books are not used to infer old order outcomes");
  });

  it("renders failed runtime checks and attempt details on the audit page", async () => {
    api.get.mockResolvedValue({
      data: {
        date: "2026-11-24",
        read_only: true,
        events: [{
          feature: "kill_switch",
          event_type: "kill_switch_check",
          stage: "underlying_quote",
          status: "FAILED",
          broker_order_id: "buy-1",
          tradingsymbol: "NIFTY-TEST",
          error: "NetworkException: quote request timed out",
          attempt_count: 2,
          checks: [{ name: "underlying_quote", passed: false }],
          created_at: "2026-11-24T05:00:00Z",
        }, {
          feature: "auto_rm",
          event_type: "auto_rm_attempt",
          status: "PASS",
          error: "Position reconciliation completed",
          created_at: "2026-11-24T05:01:00Z",
        }],
        broker_snapshot: {
          orders_available: true,
          trades_available: true,
          orders: [],
          trades: [],
        },
      },
    });

    await act(async () => {
      root.render(<AdminOrderExecutionAudit />);
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Eligibility checks");
    expect(container.textContent).toContain("FAILED");
    expect(container.textContent).toContain("NetworkException: quote request timed out");
    expect(container.textContent).toContain("underlying quote: FAIL");
    expect(container.textContent).toContain("Checks recorded: 2");
    const search = container.querySelector('[aria-label="Search audit records"]');
    expect(search).toBeTruthy();

    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set;
      setValue.call(search, "NetworkException");
      search.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Showing 1 of 2");
    expect(container.textContent).not.toContain("Position reconciliation completed");
  });

  it("explains an Admin session lookup outage and offers retry", async () => {
    api.get
      .mockRejectedValueOnce({
        response: {
          status: 503,
          data: { detail: "Admin authentication is temporarily unavailable" },
        },
      })
      .mockResolvedValueOnce({
        data: {
          date: "2026-11-24",
          read_only: true,
          events: [],
          broker_snapshot: {
            orders_available: false,
            trades_available: false,
            orders: [],
            trades: [],
          },
        },
      });

    await act(async () => {
      root.render(<AdminOrderExecutionAudit />);
      await Promise.resolve();
    });

    expect(container.textContent).toContain("not proof of an invalid password");
    const retry = [...container.querySelectorAll("button")]
      .find((button) => button.textContent.includes("Retry"));
    expect(retry).toBeTruthy();

    await act(async () => {
      retry.click();
      await Promise.resolve();
    });

    expect(api.get).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("No Kill Switch or Auto RM records");
  });

  it("clears the previous day and reloads at IST midnight", async () => {
    jest.useFakeTimers("modern");
    jest.setSystemTime(new Date("2026-11-24T18:29:59.000Z"));
    let resolveNextDay;
    api.get
      .mockResolvedValueOnce({
        data: {
          date: "2026-11-24",
          read_only: true,
          events: [{
            feature: "kill_switch",
            status: "DEGRADED",
            broker_order_id: "buy-1",
            tradingsymbol: "NIFTY24DEC24500CE",
            created_at: "2026-11-24T05:00:00Z",
          }],
          broker_snapshot: { orders_available: true, trades_available: true, orders: [], trades: [] },
        },
      })
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveNextDay = resolve;
      }));

    try {
      await act(async () => {
        root.render(<AdminOrderExecutionAudit />);
        await Promise.resolve();
      });
      expect(container.textContent).toContain("NIFTY24DEC24500CE");

      await act(async () => {
        jest.advanceTimersByTime(2000);
        await Promise.resolve();
      });

      expect(api.get).toHaveBeenCalledTimes(2);
      expect(container.textContent).not.toContain("NIFTY24DEC24500CE");
      expect(container.textContent).toContain("Loading today's audit…");

      await act(async () => {
        resolveNextDay({
          data: {
            date: "2026-11-25",
            read_only: true,
            events: [],
            broker_snapshot: { orders_available: true, trades_available: true, orders: [], trades: [] },
          },
        });
        await Promise.resolve();
      });
      expect(container.textContent).toContain("2026-11-25");
      expect(container.textContent).toContain("No Kill Switch or Auto RM records");
    } finally {
      jest.useRealTimers();
    }
  });

  it("moves one calendar day at a time and disables next when today is selected", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-27T06:00:00.000Z"));
    api.get.mockResolvedValue({
      data: {
        date: "2026-11-27",
        read_only: true,
        events: [],
        broker_snapshot: { orders_available: true, trades_available: true, orders: [], trades: [] },
      },
    });

    try {
      await act(async () => {
        root.render(<AdminOrderExecutionAudit />);
        await Promise.resolve();
      });

      const dateInput = container.querySelector('[data-testid="execution-audit-date"]');
      const nextButton = container.querySelector('[data-testid="execution-audit-next-day"]');
      expect(nextButton.disabled).toBe(true);

      await act(async () => {
        container.querySelector('[data-testid="execution-audit-prev-day"]').click();
        await Promise.resolve();
      });

      expect(dateInput.value).toBe("2026-11-26");
      expect(nextButton.disabled).toBe(false);

      await act(async () => {
        nextButton.click();
        await Promise.resolve();
      });

      expect(dateInput.value).toBe("2026-11-27");
      expect(nextButton.disabled).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
