function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function orderIdOf(value) {
  return String(value || "").trim();
}

function timestampValue(value) {
  if (!value) return 0;
  const text = String(value);
  const withTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)
    ? text
    : `${text.replace(" ", "T")}+05:30`;
  const parsed = new Date(withTimezone).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

export function buildExecutionAuditRows(payload) {
  const snapshot = payload?.broker_snapshot || {};
  const orders = Array.isArray(snapshot.orders) ? snapshot.orders : [];
  const trades = Array.isArray(snapshot.trades) ? snapshot.trades : [];
  const events = Array.isArray(payload?.events) ? payload.events : [];
  const protections = Array.isArray(payload?.protections) ? payload.protections : [];
  const orderById = new Map(orders.map((order) => [orderIdOf(order.order_id), order]));
  const tradesByOrderId = new Map();
  for (const trade of trades) {
    const orderId = orderIdOf(trade.order_id);
    if (!orderId) continue;
    const summary = tradesByOrderId.get(orderId) || { quantity: 0, count: 0 };
    summary.quantity += numeric(trade.quantity) || 0;
    summary.count += 1;
    tradesByOrderId.set(orderId, summary);
  }

  const rows = [];
  const orderRowsById = new Map();
  const addRow = (input, mergeExisting = false) => {
    const orderId = orderIdOf(input.orderId);
    const existing = orderId ? orderRowsById.get(orderId) : null;
    if (existing && mergeExisting) {
      existing.applicationStatus = input.applicationStatus || existing.applicationStatus;
      existing.detail = existing.detail || input.detail;
      existing.requestedQuantity = existing.requestedQuantity ?? input.requestedQuantity;
      return;
    }

    const order = orderId ? orderById.get(orderId) : null;
    const tradeSummary = orderId ? tradesByOrderId.get(orderId) : null;
    const orderQuantity = numeric(order?.quantity);
    const filledQuantity = order
      ? Math.max(numeric(order.filled_quantity) || 0, tradeSummary?.quantity || 0)
      : null;
    const orderStatus = String(order?.status || "").toUpperCase();
    let brokerStatus;
    if (input.statusOverride) {
      brokerStatus = String(input.statusOverride).toUpperCase();
    } else if (order) {
      if (orderStatus === "REJECTED") brokerStatus = "REJECTED";
      else if (orderStatus === "CANCELLED") {
        brokerStatus = filledQuantity > 0 ? "CANCELLED - PARTIAL FILL" : "CANCELLED";
      } else if (orderQuantity > 0 && filledQuantity >= orderQuantity) {
        brokerStatus = "FILLED";
      } else if (filledQuantity > 0) brokerStatus = "PARTIALLY FILLED";
      else brokerStatus = orderStatus || "ORDER FOUND";
    } else if (snapshot.orders_available !== true) {
      brokerStatus = "ORDERBOOK UNAVAILABLE";
    } else if (orderId) {
      // Absence from a live orderbook is not proof that an ambiguous request was rejected.
      brokerStatus = "NOT FOUND - UNCONFIRMED";
    } else if (String(input.applicationStatus || "").toUpperCase() === "REJECTED") {
      brokerStatus = "REJECTED - NO ORDER ID";
    } else if (["ACTION_UNKNOWN", "EXIT_SUBMITTED", "DEGRADED"].includes(
      String(input.applicationStatus || "").toUpperCase(),
    )) {
      brokerStatus = "SUBMISSION UNCONFIRMED";
    } else {
      brokerStatus = "NO BROKER ORDER ID";
    }

    const row = {
      id: `${rows.length}:${input.feature}:${input.action}:${orderId}`,
      recordedAt: input.recordedAt || order?.order_timestamp || null,
      feature: input.feature,
      action: input.action,
      symbol: input.symbol || order?.tradingsymbol || "",
      side: order?.transaction_type || input.side || "",
      orderId,
      tag: input.tag || order?.tag || "",
      brokerOrderFound: !!order,
      brokerStatus,
      rawBrokerStatus: orderStatus,
      applicationStatus: input.applicationStatus || "",
      cancellationStatus: input.cancellationStatus || "",
      requestedQuantity: input.requestedQuantity ?? orderQuantity,
      filledQuantity,
      pendingQuantity: order
        ? numeric(order.pending_quantity) ?? Math.max((orderQuantity || 0) - (filledQuantity || 0), 0)
        : null,
      tradeCount: snapshot.trades_available === true ? tradeSummary?.count || 0 : null,
      tradeQuantity: snapshot.trades_available === true ? tradeSummary?.quantity || 0 : null,
      detail: input.detail || order?.status_message || "",
      checks: Array.isArray(input.checks) ? input.checks : [],
      attemptCount: numeric(input.attemptCount),
      recordCountLabel: input.recordCountLabel || "Evaluations recorded",
    };
    rows.push(row);
    if (orderId && !orderRowsById.has(orderId)) orderRowsById.set(orderId, row);
  };

  for (const event of events) {
    const feature = event.feature === "kill_switch" ? "Kill Switch" : "Auto RM";
    const status = String(event.status || event.event_type || "").toUpperCase();
    const detail = event.error || event.status_message || "";
    if ([
      "kill_switch_check",
      "runtime_processing_error",
      "auto_rm_attempt",
    ].includes(String(event.event_type || ""))) {
      addRow({
        feature,
        action: event.event_type === "kill_switch_check"
          ? "Eligibility checks"
          : event.event_type === "runtime_processing_error"
            ? `Runtime error · ${event.stage || "processing"}`
            : "Position reconciliation",
        orderId: event.broker_order_id,
        recordedAt: event.last_attempt_at || event.created_at,
        symbol: event.trading_symbol || event.tradingsymbol,
        applicationStatus: event.status,
        statusOverride: event.status,
        requestedQuantity: numeric(event.quantity),
        detail,
        checks: event.checks,
        attemptCount: event.attempt_count,
        recordCountLabel: event.event_type === "auto_rm_attempt"
          ? "Reconciliations recorded"
          : event.event_type === "runtime_processing_error"
            ? "Errors recorded"
            : "Checks recorded",
      });
      continue;
    }
    if (event.feature === "kill_switch") {
      const triggerOrderId = orderIdOf(event.broker_order_id);
      if (triggerOrderId) {
        addRow({
          feature,
          action: "Trigger order / cancellation",
          orderId: triggerOrderId,
          recordedAt: event.created_at,
          symbol: event.tradingsymbol || event.symbol,
          applicationStatus: event.status,
          cancellationStatus: event.cancellation_status,
          requestedQuantity: numeric(event.requested_quantity),
          detail,
          checks: event.checks,
        });
      }
      const squareOffOrderId = orderIdOf(event.square_off_order_id);
      if (squareOffOrderId) {
        addRow({
          feature,
          action: "Square-off order",
          orderId: squareOffOrderId,
          recordedAt: event.broker_request_submitted_at || event.created_at,
          symbol: event.tradingsymbol || event.symbol,
          side: "SELL",
          applicationStatus: event.status,
          requestedQuantity: numeric(event.square_off_requested_quantity),
          detail,
          checks: event.checks,
        });
      } else if (["ACTION_UNKNOWN", "EXIT_SUBMITTED", "DEGRADED"].includes(status)) {
        addRow({
          feature,
          action: "Square-off submission",
          recordedAt: event.broker_request_submitted_at || event.created_at,
          symbol: event.tradingsymbol || event.symbol,
          applicationStatus: event.status,
          requestedQuantity: numeric(event.square_off_requested_quantity),
          detail,
        });
      } else if (!triggerOrderId) {
        addRow({
          feature,
          action: event.event_type || "Execution event",
          recordedAt: event.created_at,
          applicationStatus: event.status,
          detail,
          checks: event.checks,
        });
      }
      continue;
    }

    const protectiveOrderId = orderIdOf(event.broker_order_id);
    addRow({
      feature,
      action: protectiveOrderId ? "Protective stop order" : event.event_type || "Protection attempt",
      orderId: protectiveOrderId,
      recordedAt: event.created_at,
      symbol: event.trading_symbol || event.tradingsymbol,
      applicationStatus: event.status,
      detail,
      checks: event.checks,
    });
  }

  for (const protection of protections) {
    const orderId = orderIdOf(protection.broker_order_id);
    addRow({
      feature: "Auto RM",
      action: "Protective stop order",
      orderId,
      tag: protection.order_tag,
      recordedAt: protection.updated_at,
      symbol: protection.tradingsymbol,
      applicationStatus: protection.status,
      requestedQuantity: numeric(protection.quantity),
      detail: protection.error || "",
    }, !!orderId);
  }

  for (const order of orders) {
    const orderId = orderIdOf(order.order_id);
    if (!orderId || orderRowsById.has(orderId)) continue;
    const tag = String(order.tag || "").toUpperCase();
    if (tag.startsWith("SLZKS")) {
      addRow({
        feature: "Kill Switch",
        action: "Square-off order",
        orderId,
        recordedAt: order.order_timestamp,
        side: order.transaction_type,
      });
    } else if (tag.startsWith("SLZRM")) {
      addRow({
        feature: "Auto RM",
        action: "Protective stop order",
        orderId,
        tag: order.tag,
        recordedAt: order.order_timestamp,
      });
    }
  }

  return rows.sort((a, b) => timestampValue(b.recordedAt) - timestampValue(a.recordedAt));
}
