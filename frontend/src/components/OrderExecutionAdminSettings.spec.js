import React, { act } from "react";
import { createRoot } from "react-dom/client";
import OrderExecutionAdminSettings from "@/components/OrderExecutionAdminSettings";
import { api } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  API: "https://api.striklenz.test/api",
  api: { get: jest.fn(), put: jest.fn() },
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const defaultPolicy = {
  public_rollout_enabled: false,
  availability: {
    kill_switch: { admin: true, public: false },
    auto_rm: { admin: true, public: false },
  },
  kill_switch: {
    atm_exclusion_percentage: 0.5,
    maximum_atm_exclusion_percentage: 1,
    indices: { NIFTY: true, BANKNIFTY: true, SENSEX: true },
    additional_indices: [],
    cancel_pending_buy_orders: true,
    square_off_partially_filled_buys: true,
    order_types: ["MARKET", "LIMIT"],
    allowlisted_symbols: [],
    allowlisted_tags: [],
    session_restriction: { enabled: false, start: "09:15", end: "15:30" },
  },
  auto_rm: {
    multiplier: 2,
    minimum_multiplier: 1,
    maximum_multiplier: 10,
    additional_premium: 0,
    maximum_additional_premium: 100,
    eligible_exchanges: ["NFO", "BFO"],
    eligible_segments: ["NFO-OPT", "BFO-OPT"],
    order_type: "SL",
    limit_offset_ticks: 1,
    rejection_behavior: "degraded",
    connectivity_behavior: "degraded",
  },
  live_execution_allowed: false,
  egress_ip_confirmed: false,
  operator_readiness_confirmed: false,
};

describe("OrderExecutionAdminSettings", () => {
  let container;
  let root;
  let originalConfirm;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    originalConfirm = window.confirm;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockReset();
    api.put.mockReset();
    api.get.mockImplementation((path) => path === "/admin/order-execution/settings"
      ? Promise.resolve({
        data: {
          settings: defaultPolicy,
          defaults: defaultPolicy,
          live_readiness: {
            ready: false,
            gates: [{ key: "server_gate", ready: false }],
            blockers: ["The server Live gate is disabled; contact Admin"],
          },
        },
      })
      : Promise.resolve({ data: { broker: { status: "DISCONNECTED" } } }));
    api.put.mockImplementation((_path, settings) => Promise.resolve({ data: { settings } }));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.confirm = originalConfirm;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("keeps the Public rollout off by default and stages one feature at a time", async () => {
    await act(async () => {
      root.render(<OrderExecutionAdminSettings />);
      await Promise.resolve();
    });

    expect(container.querySelector("code").textContent).toBe(
      "https://api.striklenz.test/api/order-execution/kite-postback",
    );

    const publicControl = Array.from(container.querySelectorAll("label"))
      .find((label) => label.textContent.includes("Public Order Execution rollout"))
      .querySelector("input");
    expect(publicControl.checked).toBe(false);
    await act(async () => {
      publicControl.click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("summary"))
        .find((summary) => summary.textContent.includes("Choose which audiences can see each feature"))
        .click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("label"))
        .filter((label) => label.textContent.includes("Enable for Public"))[0]
        .querySelector("input").click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent.includes("Save policy"))
        .click();
      await Promise.resolve();
    });

    expect(api.put).toHaveBeenCalledWith(
      "/admin/order-execution/settings",
      expect.objectContaining({
        availability: expect.objectContaining({
          kill_switch: { admin: true, public: true },
          auto_rm: { admin: true, public: false },
        }),
        public_rollout_enabled: true,
      }),
    );
  });

  it("allows a selective Public rollout after enabling the master switch", async () => {
    await act(async () => {
      root.render(<OrderExecutionAdminSettings />);
      await Promise.resolve();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("label"))
        .find((label) => label.textContent.includes("Public Order Execution rollout"))
        .querySelector("input").click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("summary"))
        .find((summary) => summary.textContent.includes("Choose which audiences can see each feature"))
        .click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("label"))
        .filter((label) => label.textContent.includes("Enable for Public"))[1]
        .querySelector("input").click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent.includes("Save policy"))
        .click();
      await Promise.resolve();
    });

    expect(api.put).toHaveBeenCalledWith(
      "/admin/order-execution/settings",
      expect.objectContaining({
        availability: {
          kill_switch: { admin: true, public: false },
          auto_rm: { admin: true, public: true },
        },
        public_rollout_enabled: true,
      }),
    );
  });

  it("shows policy controls without waiting for the slower egress-IP lookup", async () => {
    let resolveHealth;
    api.get.mockImplementation((path) => path === "/admin/order-execution/settings"
      ? Promise.resolve({ data: { settings: defaultPolicy } })
      : new Promise((resolve) => { resolveHealth = resolve; }));

    await act(async () => {
      root.render(<OrderExecutionAdminSettings />);
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Who can access it?");
    expect(container.textContent).toContain("New accounts: OFF · Monitor-only");
    const policyNavigation = container.querySelector('[aria-label="Order Execution policy sections"]');
    expect(policyNavigation.querySelector('a[href="#order-execution-access"]')).not.toBeNull();
    expect(policyNavigation.querySelector('a[href="#order-execution-defaults"]')).not.toBeNull();
    expect(policyNavigation.querySelector('a[href="#order-execution-live-readiness"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="advanced-order-execution-policy"]').open).toBe(false);
    expect(container.textContent).toContain("Checking…");
    expect(container.querySelector('[data-testid="order-execution-egress-health"]')).not.toBeNull();
    const whitelistConfirmation = Array.from(container.querySelectorAll("label"))
      .find((label) => label.textContent.includes("I confirmed the displayed backend egress IP is whitelisted"))
      .querySelector("input");
    expect(whitelistConfirmation.disabled).toBe(true);

    await act(async () => {
      resolveHealth({ data: { backend_egress_ip: "203.0.113.8", broker: { status: "DISCONNECTED" } } });
      await Promise.resolve();
    });
    expect(container.textContent).toContain("203.0.113.8");
    expect(whitelistConfirmation.disabled).toBe(false);
    const operationalConfirmation = Array.from(container.querySelectorAll("label"))
      .find((label) => label.textContent.includes("I verified Kite credentials, whitelist, postback, and reconnect behavior"))
      .querySelector("input");
    expect(operationalConfirmation.disabled).toBe(false);
  });

  it("keeps Live unavailable until the operator verifies Kite operations", async () => {
    api.get.mockImplementation((path) => path === "/admin/order-execution/settings"
      ? Promise.resolve({
        data: {
          settings: defaultPolicy,
          defaults: defaultPolicy,
          live_readiness: {
            ready: false,
            gates: [{ key: "server_gate", ready: true }],
          },
        },
      })
      : Promise.resolve({ data: { backend_egress_ip: "203.0.113.8" } }));

    await act(async () => {
      root.render(<OrderExecutionAdminSettings />);
      await Promise.resolve();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("label"))
        .find((label) => label.textContent.includes("Allow Live submissions"))
        .querySelector("input").click();
    });

    expect(container.textContent).toContain("operational-verification gate is ready");
    expect(Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent.includes("Save policy")).disabled).toBe(true);
    expect(api.put).not.toHaveBeenCalled();
  });

  it("resets only the policy defaults and warns before leaving unsaved changes", async () => {
    api.get.mockImplementation((path) => path === "/admin/order-execution/settings"
      ? Promise.resolve({
        data: {
          settings: {
            ...defaultPolicy,
            availability: {
              ...defaultPolicy.availability,
              auto_rm: { admin: true, public: true },
            },
          },
          defaults: defaultPolicy,
          live_readiness: { ready: false, gates: [{ key: "server_gate", ready: false }] },
        },
      })
      : Promise.resolve({ data: { backend_egress_ip: "203.0.113.8", broker: { status: "DISCONNECTED" } } }));
    window.confirm = jest.fn(() => true);

    await act(async () => {
      root.render(<OrderExecutionAdminSettings />);
      await Promise.resolve();
    });

    const resetButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent.includes("Reset defaults"));
    await act(async () => resetButton.click());
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("does not overwrite existing users"));
    expect(container.textContent).toContain("Unsaved policy changes");

    const beforeUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent.includes("Save policy"))
        .click();
      await Promise.resolve();
    });
    expect(api.put).toHaveBeenCalledWith(
      "/admin/order-execution/settings",
      expect.objectContaining({
        availability: expect.objectContaining({
          auto_rm: { admin: true, public: false },
        }),
      }),
    );
  });
});
