import { buildExecutionAuditRows } from "@/lib/orderExecutionAudit";

describe("buildExecutionAuditRows", () => {
  it("joins Kill Switch and Auto RM records to broker order and trade evidence", () => {
    const rows = buildExecutionAuditRows({
      events: [
        {
          feature: "kill_switch",
          event_type: "order_detected",
          status: "EXIT_SUBMITTED",
          broker_order_id: "trigger-1",
          square_off_order_id: "exit-1",
          square_off_requested_quantity: 10,
          created_at: "2026-11-24T05:00:00Z",
        },
        {
          feature: "auto_rm",
          event_type: "protective_order_state_unknown",
          status: "ACTION_UNKNOWN",
          trading_symbol: "NIFTY-TEST",
          created_at: "2026-11-24T05:01:00Z",
        },
      ],
      protections: [{
        broker_order_id: "stop-1",
        order_tag: "SLZRMTEST",
        tradingsymbol: "NIFTY-TEST",
        status: "PROTECTED",
        quantity: 10,
        updated_at: "2026-11-24T05:02:00Z",
      }],
      broker_snapshot: {
        orders_available: true,
        trades_available: true,
        orders: [
          { order_id: "trigger-1", status: "CANCELLED", quantity: 10, filled_quantity: 0 },
          {
            order_id: "exit-1",
            tag: "SLZKS123",
            status: "OPEN",
            tradingsymbol: "NIFTY-TEST",
            transaction_type: "SELL",
            quantity: 10,
            filled_quantity: 4,
            pending_quantity: 6,
          },
          {
            order_id: "stop-1",
            tag: "SLZRMTEST",
            status: "TRIGGER PENDING",
            tradingsymbol: "NIFTY-TEST",
            transaction_type: "BUY",
            quantity: 10,
            filled_quantity: 0,
            pending_quantity: 10,
          },
        ],
        trades: [
          { order_id: "exit-1", quantity: 4, price: 100 },
          { order_id: "unrelated-1", quantity: 100, price: 1 },
        ],
      },
    });

    const exit = rows.find((row) => row.orderId === "exit-1");
    const stop = rows.find((row) => row.orderId === "stop-1");
    const unresolved = rows.find((row) => row.action === "protective_order_state_unknown");

    expect(exit).toMatchObject({
      brokerStatus: "PARTIALLY FILLED",
      filledQuantity: 4,
      pendingQuantity: 6,
      tradeCount: 1,
      tradeQuantity: 4,
    });
    expect(stop).toMatchObject({
      feature: "Auto RM",
      brokerStatus: "TRIGGER PENDING",
      brokerOrderFound: true,
      applicationStatus: "PROTECTED",
    });
    expect(unresolved).toMatchObject({
      brokerStatus: "SUBMISSION UNCONFIRMED",
      orderId: "",
    });
    expect(rows.some((row) => row.orderId === "unrelated-1")).toBe(false);
  });

  it("does not treat a missing broker order as a rejection or as verified", () => {
    const [row] = buildExecutionAuditRows({
      events: [{
        feature: "kill_switch",
        status: "ACTION_UNKNOWN",
        square_off_order_id: "ambiguous-1",
        created_at: "2026-11-24T05:00:00Z",
      }],
      broker_snapshot: {
        orders_available: true,
        trades_available: true,
        orders: [],
        trades: [],
      },
    });

    expect(row.brokerStatus).toBe("NOT FOUND - UNCONFIRMED");
    expect(row.brokerOrderFound).toBe(false);
  });

  it("keeps broker status unavailable when the broker snapshot could not be loaded", () => {
    const [row] = buildExecutionAuditRows({
      events: [{
        feature: "auto_rm",
        status: "ACTION_UNKNOWN",
        broker_order_id: "stop-unknown",
      }],
      broker_snapshot: { orders_available: false, trades_available: false },
    });

    expect(row.brokerStatus).toBe("ORDERBOOK UNAVAILABLE");
    expect(row.filledQuantity).toBeNull();
    expect(row.tradeCount).toBeNull();
  });

  it("shows failed checks, sanitized errors, and per-subject evaluation counts", () => {
    const [row] = buildExecutionAuditRows({
      events: [{
        feature: "kill_switch",
        event_type: "kill_switch_check",
        stage: "underlying_quote",
        status: "FAILED",
        error: "NetworkException: quote request timed out",
        attempt_count: 3,
        checks: [
          { name: "recognized_index_option", passed: true, detail: "NIFTY" },
          { name: "underlying_quote", passed: false },
        ],
        broker_order_id: "buy-1",
        tradingsymbol: "NIFTY-TEST",
      }],
      broker_snapshot: { orders_available: true, trades_available: true },
    });

    expect(row).toMatchObject({
      feature: "Kill Switch",
      action: "Eligibility checks",
      applicationStatus: "FAILED",
      brokerStatus: "FAILED",
      detail: "NetworkException: quote request timed out",
      attemptCount: 3,
      recordCountLabel: "Checks recorded",
      checks: [
        { name: "recognized_index_option", passed: true, detail: "NIFTY" },
        { name: "underlying_quote", passed: false },
      ],
    });
  });
});
