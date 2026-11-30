import React, { act } from "react";
import { createRoot } from "react-dom/client";
import OrderExecutionControls from "@/components/OrderExecutionControls";
import { api } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  API: "https://example.test/api",
  api: { get: jest.fn(), post: jest.fn(), put: jest.fn() },
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

describe("OrderExecutionControls", () => {
  let container;
  let root;
  let originalConfirm;
  let originalWebSocket;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    originalConfirm = window.confirm;
    originalWebSocket = global.WebSocket;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockReset();
    api.post.mockReset();
    api.put.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.confirm = originalConfirm;
    global.WebSocket = originalWebSocket;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("shows a control only when the authenticated API says the feature is available", async () => {
    api.get.mockResolvedValue({
      data: {
        kill_switch: {
          available: true,
          settings: { enabled: false },
          status: "DISABLED",
          broker: { connected: false, status: "DISCONNECTED" },
        },
        auto_rm: {
          available: false,
          settings: { enabled: false },
          status: "DISABLED",
        },
      },
    });

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="order-execution-open-kill_switch"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="order-execution-open-auto_rm"]')).toBeNull();
    expect(container.querySelector('[data-testid="order-execution-broker-account"]')).toBeNull();
    expect(container.querySelector('[data-testid="order-execution-next-action"]')).toBeNull();
    await act(async () => {
      container.querySelector('[data-testid="order-execution-info-kill_switch"]').click();
    });
    expect(document.body.textContent).toContain("Connect Kite to start reconciling this broker account");
    expect(api.get).toHaveBeenCalledWith("/order-execution/status");
  });

  it("shows only current IST-day records in Recent activity", async () => {
    const killSettings = {
      enabled: false,
      mode: "monitor",
      atm_exclusion_percentage: 0.5,
      indices: { NIFTY: true, BANKNIFTY: true, SENSEX: true },
      additional_indices: [],
      order_types: ["MARKET"],
      cancel_pending_buy_orders: true,
      square_off_partially_filled_buys: true,
      allowlisted_symbols: [],
      allowlisted_tags: [],
      session_restriction: { enabled: false, start: "09:15", end: "15:30" },
    };
    const todayEvent = {
      event_type: "kill_switch_check",
      status: "PASS",
      trading_symbol: "TODAY-ORDER",
      created_at: new Date().toISOString(),
    };
    const oldEvent = {
      event_type: "kill_switch_check",
      status: "FAILED",
      trading_symbol: "YESTERDAY-ORDER",
      created_at: "2020-01-01T04:00:00.000Z",
    };
    api.get.mockImplementation(async (path) => {
      if (path === "/order-execution/status") return { data: {
        kill_switch: {
          available: true,
          settings: killSettings,
          status: "DISABLED",
          broker: { connected: false, status: "DISCONNECTED" },
        },
        auto_rm: { available: false, settings: { enabled: false }, status: "DISABLED" },
      } };
      if (path === "/order-execution/kill-switch/history") {
        return { data: { events: [todayEvent, oldEvent] } };
      }
      return { data: {} };
    });

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await Promise.resolve();
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-kill_switch"]').click();
      await Promise.resolve();
      await Promise.resolve();
    });
    const recentActivity = document.querySelector("#order-execution-activity");
    await act(async () => {
      recentActivity.querySelector("summary").click();
    });

    expect(recentActivity.textContent).toContain("TODAY-ORDER");
    expect(recentActivity.textContent).not.toContain("YESTERDAY-ORDER");
    expect(recentActivity.textContent).toContain("Recent activity · today");
  });

  it("shows an Admin retry when status fails instead of silently hiding all controls", async () => {
    api.get.mockRejectedValueOnce({
      response: { status: 503, data: { detail: "Order Execution settings are unavailable" } },
    });

    await act(async () => {
      root.render(<OrderExecutionControls stacked adminView />);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="order-execution-status-unavailable"]')).not.toBeNull();
    expect(container.textContent).toContain("Order Execution settings are unavailable");
    expect(container.querySelector('[data-testid="order-execution-open-kill_switch"]')).toBeNull();

    api.get.mockResolvedValue({ data: {
      kill_switch: {
        available: true,
        settings: { enabled: false },
        status: "DISABLED",
        broker: { connected: false, status: "DISCONNECTED" },
      },
      auto_rm: { available: false, settings: { enabled: false }, status: "DISABLED" },
    } });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-status-unavailable"] button').click();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="order-execution-open-kill_switch"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="order-execution-status-unavailable"]')).toBeNull();
  });

  it("explains which Admin availability setting hides unavailable features", async () => {
    api.get.mockResolvedValue({ data: {
      kill_switch: { available: false, settings: { enabled: false }, status: "DISABLED" },
      auto_rm: { available: false, settings: { enabled: false }, status: "DISABLED" },
    } });

    await act(async () => {
      root.render(<OrderExecutionControls stacked adminView />);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="order-execution-admin-availability"]')).not.toBeNull();
    expect(container.textContent).toContain("Admin availability is off");
    expect(container.textContent).toContain("save the policy");
  });

  it("keeps activation on the main screen and saves it without opening settings", async () => {
    const killSwitchSettings = {
      enabled: false,
      mode: "monitor",
      atm_exclusion_percentage: 0.5,
      indices: { NIFTY: true, BANKNIFTY: true, SENSEX: true },
      additional_indices: [],
      order_types: ["MARKET", "LIMIT", "SL", "SL-M"],
      cancel_pending_buy_orders: true,
      square_off_partially_filled_buys: true,
      allowlisted_symbols: [],
      allowlisted_tags: [],
      session_restriction: { enabled: false, start: "09:15", end: "15:30" },
    };
    api.get.mockImplementation(async (path) => {
      if (path === "/order-execution/status") return { data: {
        kill_switch: {
          available: true,
          settings: killSwitchSettings,
          status: "DISABLED",
          broker: { connected: false, status: "DISCONNECTED" },
        },
        auto_rm: { available: false, settings: { enabled: false }, status: "DISABLED" },
      } };
      if (path === "/order-execution/kill-switch") {
        return { data: { settings: killSwitchSettings } };
      }
      if (path === "/order-execution/kill-switch/history") {
        return { data: { events: [] } };
      }
      return { data: {} };
    });
    api.put.mockResolvedValue({ data: {
      available: true,
      settings: { ...killSwitchSettings, enabled: true },
      status: "STARTING",
      broker: { connected: false, status: "DISCONNECTED" },
    } });
    const originalConfirm = window.confirm;
    window.confirm = jest.fn(() => true);

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="order-execution-toggle-kill_switch"]')).not.toBeNull();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => {
      container.querySelector('[data-testid="order-execution-toggle-kill_switch"]').click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(api.put).toHaveBeenCalledWith("/order-execution/kill-switch", {
      settings: { ...killSwitchSettings, enabled: true },
      confirm_enable: true,
      confirm_live: false,
      confirm_adopt_existing: false,
    });
    expect(api.get.mock.calls.filter(([path]) => path === "/order-execution/status")).toHaveLength(1);
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-kill_switch"]').click();
      await Promise.resolve();
    });
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector('[aria-label="Enable Kill Switch"]')).toBeNull();
    expect(container.querySelector('[data-testid="order-execution-toggle-kill_switch"]')).not.toBeNull();
    const preview = Array.from(dialog.querySelectorAll("summary"))
      .find((item) => item.textContent.includes("Preview with sample orders"));
    await act(async () => preview.click());
    expect(dialog.textContent).toContain("NIFTY-SAMPLE-24000-CE");
    expect(dialog.textContent).toContain("325 filled, 65 pending");
    expect(dialog.textContent).toContain("reconcile again");
    expect(dialog.textContent).toContain("would qualify");
    expect(dialog.textContent).toContain("NIFTY-SAMPLE-24200-PE");
    expect(dialog.textContent).toContain("would not qualify");
  });

  it("shows status-provided settings while history is still loading", async () => {
    const settings = {
      enabled: false,
      mode: "monitor",
      atm_exclusion_percentage: 0.5,
      indices: { NIFTY: true },
      additional_indices: [],
      order_types: ["MARKET", "LIMIT"],
      cancel_pending_buy_orders: true,
      square_off_partially_filled_buys: true,
      allowlisted_symbols: [],
      allowlisted_tags: [],
      session_restriction: { enabled: false, start: "09:15", end: "15:30" },
    };
    let resolveHistory;
    api.get.mockImplementation((path) => {
      if (path === "/order-execution/status") return Promise.resolve({ data: {
        kill_switch: {
          available: true,
          settings,
          status: "DISABLED",
          broker: { connected: false, status: "DISCONNECTED" },
        },
        auto_rm: { available: false, settings: { enabled: false }, status: "DISABLED" },
      } });
      if (path === "/order-execution/kill-switch/history") {
        return new Promise((resolve) => { resolveHistory = resolve; });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await Promise.resolve();
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-kill_switch"]').click();
      await Promise.resolve();
    });

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain("ATM exclusion (%)");
    const sectionNavigation = dialog.querySelector('[aria-label="Kill Switch settings sections"]');
    expect(sectionNavigation.querySelector('a[href="#order-execution-mode"]')).not.toBeNull();
    expect(sectionNavigation.querySelector('a[href="#order-execution-core"]')).not.toBeNull();
    expect(sectionNavigation.querySelector('a[href="#order-execution-optional"]')).not.toBeNull();
    expect(dialog.querySelector("#order-execution-core").textContent).toContain("Core settings");
    const technicalStatus = Array.from(dialog.querySelectorAll("details"))
      .find((details) => details.querySelector("summary")?.textContent === "Technical status");
    expect(technicalStatus).not.toBeUndefined();
    expect(technicalStatus.open).toBe(false);
    expect(dialog.textContent).not.toContain("Loading account settings");
    expect(api.get).not.toHaveBeenCalledWith("/order-execution/kill-switch");

    await act(async () => {
      resolveHistory({ data: { events: [] } });
      await Promise.resolve();
    });
  });

  it("explains monitor versus live mode and shows Kite setup details to available users", async () => {
    const settings = {
      enabled: false,
      mode: "monitor",
      atm_exclusion_percentage: 0.5,
      indices: { NIFTY: true, BANKNIFTY: true, SENSEX: true },
      additional_indices: [],
      order_types: ["MARKET", "LIMIT"],
      cancel_pending_buy_orders: true,
      square_off_partially_filled_buys: true,
      allowlisted_symbols: [],
      allowlisted_tags: [],
      session_restriction: { enabled: false, start: "09:15", end: "15:30" },
    };
    api.get.mockImplementation((path) => {
      if (path === "/order-execution/status") return Promise.resolve({ data: {
        kill_switch: {
          available: true,
          live_execution_available: true,
          settings,
          status: "DISABLED",
          broker: { connected: false, status: "DISCONNECTED" },
        },
        auto_rm: { available: false, settings: { enabled: false }, status: "DISABLED" },
      } });
      if (path === "/order-execution/kill-switch") return Promise.resolve({ data: { settings } });
      if (path === "/order-execution/kill-switch/history") return Promise.resolve({ data: { events: [] } });
      if (path === "/order-execution/broker-health") return Promise.resolve({ data: {
        backend_egress_ip: "203.0.113.8",
        egress_ip_source: "live",
        broker: { status: "DISCONNECTED" },
      } });
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-kill_switch"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const info = document.body.querySelector('[data-testid="order-execution-mode-info-kill_switch"]');
    expect(info).not.toBeNull();
    await act(async () => info.click());
    expect(document.body.textContent).toContain("Monitor only watches qualifying activity on this broker account");

    const setup = Array.from(document.body.querySelectorAll("summary"))
      .find((item) => item.textContent.includes("Kite Connect setup for Live mode"));
    expect(setup).not.toBeNull();
    await act(async () => setup.click());
    expect(document.body.textContent).toContain("203.0.113.8");
    expect(document.body.textContent).toContain("https://example.test/api/order-execution/kite-postback");
    expect(document.body.textContent).not.toContain("Do not enter a localhost URL");
  });

  it("explains that Auto RM monitor mode never places protective orders", async () => {
    const autoSettings = {
      enabled: true,
      mode: "monitor",
      multiplier: 2,
      additional_premium: 0,
      segments: ["NFO-OPT"],
      eligible_exchanges: ["NFO"],
      option_types: ["CE", "PE"],
      adopt_existing_positions: false,
      order_type: "SL",
      limit_offset_ticks: 1,
      rejection_behavior: "degraded",
      connectivity_behavior: "degraded",
    };
    api.get.mockImplementation((path) => {
      if (path === "/order-execution/status") return Promise.resolve({ data: {
        kill_switch: { available: false, settings: { enabled: false }, status: "DISABLED" },
        auto_rm: {
          available: true,
          live_execution_available: false,
          settings: autoSettings,
          status: "MONITORING",
          broker: { connected: true, status: "CONNECTED" },
          reconciliation: { reconciliation_stale: true },
        },
      } });
      if (path === "/order-execution/auto-rm") return Promise.resolve({ data: { settings: autoSettings } });
      if (path === "/order-execution/auto-rm/history") return Promise.resolve({ data: { events: [] } });
      return Promise.resolve({ data: { positions: [] } });
    });

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-auto_rm"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const info = document.body.querySelector('[data-testid="order-execution-mode-info-auto_rm"]');
    expect(info).not.toBeNull();
    expect(document.body.textContent).toContain("Broker reconciliation is stale or has not completed yet");
    await act(async () => info.click());
    expect(document.body.textContent).toContain("Monitor only checks this account's eligible short options");
    expect(document.body.textContent).toContain("A stop trigger does not guarantee a fill.");
    const preview = Array.from(document.body.querySelectorAll("summary"))
      .find((item) => item.textContent.includes("Preview with sample positions"));
    await act(async () => preview.click());
    expect(document.body.textContent).toContain("combined short position is 390");
    expect(document.body.textContent).toContain("₹39.30");
    expect(document.body.textContent).toContain("₹39.35");
    expect(document.body.textContent).toContain("Paused by you");
    expect(document.body.textContent).toContain("does not automatically exit positions at day end");
  });

  it("does not render a raw ValueError from stale broker runtime state", async () => {
    const settings = {
      enabled: true,
      mode: "monitor",
    };
    api.get.mockImplementation((path) => {
      if (path === "/order-execution/status") return Promise.resolve({ data: {
        kill_switch: {
          available: true,
          live_execution_available: false,
          settings,
          status: "DEGRADED",
          broker: { connected: false, status: "DISCONNECTED", error: "ValueError" },
          summary: { error: "ValueError" },
          reconciliation: { reconciliation_stale: true },
        },
        auto_rm: { available: false, settings: { enabled: false }, status: "DISABLED" },
      } });
      if (path === "/order-execution/kill-switch") return Promise.resolve({
        data: { settings: { ...settings, atm_exclusion_percentage: 0.5, indices: { NIFTY: true, BANKNIFTY: true, SENSEX: true }, additional_indices: [], order_types: ["MARKET"], cancel_pending_buy_orders: true, square_off_partially_filled_buys: true, allowlisted_symbols: [], allowlisted_tags: [], session_restriction: { enabled: false, start: "09:15", end: "15:30" } } },
      });
      if (path === "/order-execution/kill-switch/history") return Promise.resolve({ data: { events: [] } });
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await Promise.resolve();
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-kill_switch"]').click();
      await Promise.resolve();
    });

    expect(document.body.textContent).not.toContain("ValueError");
    expect(document.body.textContent).toContain("reconnect Kite");
  });

  it("shows WebSocket connectivity separately from degraded broker reconciliation", async () => {
    const settings = {
      enabled: true,
      mode: "monitor",
      atm_exclusion_percentage: 0.5,
      indices: { NIFTY: true, BANKNIFTY: true, SENSEX: true },
      additional_indices: [],
      order_types: ["MARKET"],
      cancel_pending_buy_orders: true,
      square_off_partially_filled_buys: true,
      allowlisted_symbols: [],
      allowlisted_tags: [],
      session_restriction: { enabled: false, start: "09:15", end: "15:30" },
    };
    api.get.mockImplementation((path) => {
      if (path === "/order-execution/status") return Promise.resolve({ data: {
        kill_switch: {
          available: true,
          live_execution_available: false,
          settings,
          status: "DEGRADED",
          broker: { connected: true, status: "DEGRADED", error: "ConnectionError" },
          summary: { last_reconciled_at: "2026-11-24T10:00:00Z", error: "ConnectionError" },
          reconciliation: { reconciliation_stale: true },
        },
        auto_rm: { available: false, settings: { enabled: false }, status: "DISABLED" },
      } });
      if (path === "/order-execution/kill-switch") return Promise.resolve({ data: { settings } });
      if (path === "/order-execution/kill-switch/history") return Promise.resolve({ data: { events: [] } });
      if (path === "/order-execution/broker-health") return Promise.resolve({ data: {} });
      return Promise.resolve({ data: {} });
    });
    api.post.mockResolvedValue({ data: { token: "fake-stream-token" } });
    global.WebSocket = class {
      close() {}
    };

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-kill_switch"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(document.body.querySelector('[data-testid="order-execution-websocket-status"]').textContent)
      .toContain("CONNECTED");
    expect(document.body.querySelector('[data-testid="order-execution-reconciliation-status"]').textContent)
      .toContain("DEGRADED");
    expect(document.body.textContent).toContain("Last successful reconciliation");
    expect(document.body.textContent).toContain("Broker connection failed; reconnect Kite and retry.");

    await act(async () => {
      container.querySelector('[data-testid="order-execution-info-kill_switch"]').click();
    });
    expect(document.body.textContent).toContain(
      "Kite WebSocket is connected, but broker reconciliation is degraded or stale",
    );
  });

  it("keeps Auto RM settings visible during streamed status refreshes", async () => {
    const settings = {
      enabled: true,
      mode: "monitor",
      multiplier: 2,
      additional_premium: 0,
      segments: ["BFO-OPT"],
      eligible_exchanges: ["BFO"],
      option_types: ["CE", "PE"],
      adopt_existing_positions: true,
      order_type: "SL",
      limit_offset_ticks: 1,
      rejection_behavior: "degraded",
      connectivity_behavior: "degraded",
    };
    let socket;
    let positionCalls = 0;
    let resolveRefresh;
    api.get.mockImplementation((path) => {
      if (path === "/order-execution/status") return Promise.resolve({ data: {
        kill_switch: { available: false, settings: { enabled: false }, status: "DISABLED" },
        auto_rm: {
          available: true,
          settings,
          status: "MONITORING",
          broker: { connected: true, status: "CONNECTED" },
        },
      } });
      if (path === "/order-execution/auto-rm") return Promise.resolve({ data: { settings } });
      if (path === "/order-execution/auto-rm/history") return Promise.resolve({ data: { events: [] } });
      if (path === "/order-execution/auto-rm/positions") {
        positionCalls += 1;
        if (positionCalls === 1) return Promise.resolve({ data: { positions: [], pending_sell_orders: [] } });
        return new Promise((resolve) => {
          resolveRefresh = resolve;
        });
      }
      return Promise.resolve({ data: {} });
    });
    api.post.mockResolvedValue({ data: { token: "fake-stream-token" } });
    global.WebSocket = class {
      constructor() {
        socket = this;
      }
      close() {}
    };

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-auto_rm"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(typeof socket.onmessage).toBe("function");
    await act(async () => {
      socket.onmessage({ data: JSON.stringify({ type: "status", feature: "auto_rm" }) });
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(positionCalls).toBe(2);
    expect(document.body.textContent).toContain("Stop-loss multiplier");
    expect(document.body.textContent).not.toContain("Loading account settings");
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog.querySelector('[aria-label="Auto RM settings sections"]')).not.toBeNull();
    expect(dialog.querySelector("#order-execution-core").textContent).toContain("Protection trigger");
    const technicalStatus = Array.from(dialog.querySelectorAll("details"))
      .find((details) => details.querySelector("summary")?.textContent === "Technical status");
    expect(technicalStatus).not.toBeUndefined();
    expect(technicalStatus.open).toBe(false);
    expect(dialog.querySelector("#order-execution-optional summary").textContent)
      .toContain("Optional rules");

    await act(async () => {
      resolveRefresh({ data: { positions: [], pending_sell_orders: [] } });
      await Promise.resolve();
    });
  });

  it("shows a retry instead of remaining on loading when account settings fail to load", async () => {
    const settings = {
      enabled: false,
      mode: "monitor",
      multiplier: 2,
      additional_premium: 0,
      segments: ["NFO-OPT"],
      eligible_exchanges: ["NFO"],
      option_types: ["CE", "PE"],
      adopt_existing_positions: false,
      order_type: "SL",
      limit_offset_ticks: 1,
      rejection_behavior: "degraded",
      connectivity_behavior: "degraded",
    };
    let settingsCalls = 0;
    api.get.mockImplementation((path) => {
      if (path === "/order-execution/status") return Promise.resolve({ data: {
        kill_switch: { available: false, settings: { enabled: false }, status: "DISABLED" },
        auto_rm: { available: true, status: "DISABLED" },
      } });
      if (path === "/order-execution/auto-rm") {
        settingsCalls += 1;
        if (settingsCalls === 1) {
          return Promise.reject({ response: { data: { detail: "Temporary settings read failure" } } });
        }
        return Promise.resolve({ data: { settings } });
      }
      if (path === "/order-execution/auto-rm/history") return Promise.resolve({ data: { events: [] } });
      if (path === "/order-execution/auto-rm/positions") return Promise.resolve({
        data: { positions: [], pending_sell_orders: [] },
      });
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await Promise.resolve();
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-auto_rm"]').click();
      await Promise.resolve();
    });

    expect(document.body.textContent).toContain("Temporary settings read failure");
    const retry = Array.from(document.body.querySelectorAll("button"))
      .find((button) => button.textContent.includes("Retry loading settings"));
    expect(retry).toBeDefined();
    await act(async () => {
      retry.click();
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("Stop-loss multiplier");
  });

  it("shows reconciled pending orders and requires confirmation to resume paused protection", async () => {
    const autoSettings = {
      enabled: true,
      mode: "monitor",
      multiplier: 2,
      additional_premium: 0,
      segments: ["NFO-OPT"],
      eligible_exchanges: ["NFO"],
      option_types: ["CE", "PE"],
      adopt_existing_positions: false,
      order_type: "SL",
      limit_offset_ticks: 1,
      rejection_behavior: "degraded",
      connectivity_behavior: "degraded",
    };
    api.get.mockImplementation((path) => {
      if (path === "/order-execution/status") return Promise.resolve({ data: {
        kill_switch: { available: false, settings: { enabled: false }, status: "DISABLED" },
        auto_rm: {
          available: true,
          live_execution_available: false,
          live_readiness: { blockers: ["The server Live gate is disabled"] },
          settings: autoSettings,
          status: "DEGRADED",
          broker: { connected: true, status: "CONNECTED" },
        },
      } });
      if (path === "/order-execution/auto-rm") return Promise.resolve({ data: { settings: autoSettings } });
      if (path === "/order-execution/auto-rm/history") return Promise.resolve({ data: { events: [] } });
      if (path === "/order-execution/auto-rm/positions") return Promise.resolve({ data: {
        positions: [{
          tradingsymbol: "NIFTY-SAMPLE-24000-PE",
          product: "NRML",
          quantity: 390,
          strike: 24000,
          option_type: "PE",
          expiry: "2026-12-31",
          average_sell_price: 19.67,
          trigger_price: 39.3,
          limit_price: 39.35,
          pending_stop_quantity: 390,
          protective_order_id: "SL-1",
          status: "PAUSED_BY_USER",
          error: "Protective stop cancelled manually",
        }],
        pending_sell_orders: [{
          order_id: "SELL-1",
          tradingsymbol: "NIFTY-SAMPLE-24000-PE",
          product: "NRML",
          strike: 24000,
          option_type: "PE",
          expiry: "2026-12-31",
          quantity: 650,
          filled_quantity: 390,
          pending_quantity: 260,
          status: "OPEN",
        }],
      } });
      return Promise.resolve({ data: {} });
    });
    window.confirm = jest.fn(() => true);
    global.WebSocket = class {
      close() {}
    };
    api.post.mockImplementation((path) => path === "/order-execution/stream-token"
      ? Promise.resolve({ data: { token: "fake-stream-token" } })
      : Promise.resolve({ data: { results: [{
        tradingsymbol: "NIFTY-SAMPLE-24000-PE",
        product: "NRML",
        outcome: "REQUESTED",
        status: "REARM_REQUESTED",
      }] } }));

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-auto_rm"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(document.body.textContent).toContain("pending 260");
    expect(document.body.textContent).toContain("stop ₹39.30 / limit ₹39.35");
    expect(document.body.querySelector('[data-testid="auto-rm-open-resume-manager"]')).not.toBeNull();
    await act(async () => {
      container.querySelector('[data-testid="order-execution-info-auto_rm"]').click();
    });
    expect(document.body.textContent).toContain("Whitelist this backend IP");

    await act(async () => {
      document.body.querySelector('[data-testid="auto-rm-open-resume-manager"]').click();
    });
    expect(document.body.textContent).toContain("Resume paused protection");
    expect(document.body.textContent).toContain("never closes positions");
    await act(async () => {
      document.body.querySelector('[aria-label="Select NIFTY-SAMPLE-24000-PE NRML"]').click();
      document.body.querySelector('[data-testid="auto-rm-resume-selected"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("protective BUY stop orders"));
    expect(api.post).toHaveBeenCalledWith("/order-execution/auto-rm/resume-batch", {
      positions: [{
        tradingsymbol: "NIFTY-SAMPLE-24000-PE",
        product: "NRML",
      }],
      confirm_resume: true,
    });
  });

  it("keeps the protection dialog viewport-bounded and scrollable on a phone", async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    const settings = {
      enabled: false,
      mode: "monitor",
      atm_exclusion_percentage: 0.5,
      indices: { NIFTY: true, BANKNIFTY: true, SENSEX: true },
      additional_indices: [],
      order_types: ["MARKET"],
      cancel_pending_buy_orders: true,
      square_off_partially_filled_buys: true,
      allowlisted_symbols: [],
      allowlisted_tags: [],
      session_restriction: { enabled: false, start: "09:15", end: "15:30" },
    };
    api.get.mockImplementation((path) => {
      if (path === "/order-execution/status") return Promise.resolve({ data: {
        kill_switch: {
          available: true,
          settings,
          status: "DISABLED",
          broker: { connected: false, status: "DISCONNECTED" },
        },
        auto_rm: { available: false, settings: { enabled: false }, status: "DISABLED" },
      } });
      if (path === "/order-execution/kill-switch") return Promise.resolve({ data: { settings } });
      if (path === "/order-execution/kill-switch/history") return Promise.resolve({ data: { events: [] } });
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<OrderExecutionControls />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      container.querySelector('[data-testid="order-execution-open-kill_switch"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog.className).toContain("w-[calc(100vw-1rem)]");
    expect(dialog.className).toContain("max-h-[min(90dvh,calc(100dvh-1rem))]");
    expect(dialog.className).toContain("overflow-y-auto");
    expect(dialog.className).toContain("overscroll-contain");
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
  });
});
