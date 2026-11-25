import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SettingsModal from "./SettingsModal";
import { api } from "@/lib/api";
import { toast } from "sonner";

jest.mock("@/lib/api", () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock("sonner", () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  },
}));

jest.mock("@/components/ui/dialog", () => {
  const React = require("react");
  const element = (tag) => ({ children, ...props }) => React.createElement(tag, props, children);
  return {
    Dialog: ({ open, children, onOpenChange }) => open ? React.createElement(
      "div",
      null,
      children,
      React.createElement("button", {
        type: "button",
        "data-testid": "mock-close-settings",
        onClick: () => onOpenChange(false),
      }, "Close settings"),
    ) : null,
    DialogContent: element("div"),
    DialogHeader: element("header"),
    DialogTitle: element("h2"),
    DialogDescription: element("p"),
  };
});

jest.mock("@/components/AdminDialogNavigation", () => () => null);
jest.mock("@/components/InfoTip", () => ({ children }) => <span>{children}</span>);
jest.mock("@/components/ui/input", () => {
  const React = require("react");
  return { Input: (props) => React.createElement("input", props) };
});
jest.mock("@/components/ui/label", () => {
  const React = require("react");
  return { Label: ({ children, ...props }) => React.createElement("label", props, children) };
});
jest.mock("@/components/ui/button", () => {
  const React = require("react");
  return {
    Button: ({ variant, size, ...props }) => React.createElement("button", props),
  };
});
jest.mock("@/components/ui/checkbox", () => {
  const React = require("react");
  return {
    Checkbox: ({ checked, onCheckedChange, ...props }) => React.createElement("button", {
      ...props,
      type: "button",
      role: "checkbox",
      "aria-checked": String(!!checked),
      onClick: () => onCheckedChange(!checked),
    }),
  };
});
jest.mock("@/components/ui/switch", () => {
  const React = require("react");
  return {
    Switch: ({ checked, onCheckedChange, ...props }) => React.createElement("button", {
      ...props,
      type: "button",
      role: "switch",
      "aria-checked": String(!!checked),
      onClick: () => onCheckedChange(!checked),
    }),
  };
});
jest.mock("@/components/ui/slider", () => {
  const React = require("react");
  return {
    Slider: ({ value = [], onValueChange, ...props }) => React.createElement("input", {
      ...props,
      type: "range",
      value: value[0] ?? 0,
      onChange: (event) => onValueChange([Number(event.target.value)]),
    }),
  };
});

const savedDesk = {
  threshold_pct: 15,
  cooldown_seconds: 120,
  compare_minutes: 3,
  enabled_indices: ["NIFTY", "SENSEX", "BANKNIFTY"],
  alert_enabled_indices: ["NIFTY"],
  straddle_enabled_indices: ["NIFTY", "SENSEX"],
  known_indices: ["NIFTY", "SENSEX", "BANKNIFTY"],
  visible_pages: ["oi-change"],
  admin_visible_pages: ["oi-change"],
  weekday_dashboard_defaults: {
    "0": "NIFTY",
    "1": "NIFTY",
    "2": "SENSEX",
    "3": "SENSEX",
    "4": "NIFTY",
  },
  lot_sizes: { NIFTY: 65, SENSEX: 20, BANKNIFTY: 30 },
  positions_poll_interval_seconds: 2,
};

const orderExecutionPolicy = {
  public_rollout_enabled: false,
  availability: {
    kill_switch: { admin: true, public: false },
    auto_rm: { admin: true, public: false },
  },
  kill_switch: {
    atm_exclusion_percentage: 0.5,
    maximum_atm_exclusion_percentage: 5,
    indices: { NIFTY: true, BANKNIFTY: true, SENSEX: true },
    additional_indices: [],
    order_types: ["MARKET", "LIMIT", "SL", "SL-M"],
    cancel_pending_buy_orders: true,
    square_off_partially_filled_buys: true,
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
    enabled_for_new_users: false,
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

describe("SettingsModal mobile layout and independent saves", () => {
  let container;
  let root;
  let originalWidth;
  let originalConfirm;

  beforeEach(() => {
    localStorage.clear();
    api.get.mockReset().mockResolvedValue({ data: savedDesk });
    api.post.mockReset().mockImplementation(async (_path, payload) => ({ data: payload }));
    toast.success.mockReset();
    toast.error.mockReset();
    originalWidth = window.innerWidth;
    originalConfirm = window.confirm;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    global.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    window.confirm = originalConfirm;
  });

  async function renderAdminSettings(onOpenChange = jest.fn()) {
    await act(async () => {
      root.render(<SettingsModal open onOpenChange={onOpenChange} isAdmin />);
      await Promise.resolve();
    });
    return document.querySelector('[data-testid="settings-modal"]');
  }

  it("keeps settings scrollable and the save bar reachable in a phone-width dialog", async () => {
    const modal = await renderAdminSettings();
    const content = modal.querySelector('[data-testid="settings-scroll-content"]');
    const saveBar = modal.querySelector('[data-testid="settings-save-bar"]');
    const saveActions = modal.querySelector('[data-testid="settings-save-actions"]');

    expect(modal.className).toContain("overflow-hidden");
    expect(modal.className).toContain("max-sm:p-4");
    expect(modal.querySelector("h2").className).toContain("flex-wrap");
    expect(content.className).toContain("overflow-y-auto");
    expect(content.contains(saveBar)).toBe(false);
    expect(saveBar.className).toContain("flex-col");
    expect(saveActions.className).toContain("grid-cols-1");
    for (const actionId of ["btn-save-desk-settings", "btn-save-personal-settings"]) {
      const action = modal.querySelector(`[data-testid="${actionId}"]`);
      expect(action.className).toContain("w-full");
      expect(action.className).toContain("max-sm:flex-col");
    }
  });

  it("saves shared ATM distance guide settings from the Chart signals tile", async () => {
    const modal = await renderAdminSettings();

    await act(async () => {
      modal.querySelector('[data-testid="settings-pane-signals"]').click();
    });

    const toggle = modal.querySelector('[data-testid="atm-distance-guides-enabled"]');
    const interval = modal.querySelector('[data-testid="atm-distance-guide-interval"]');
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(interval.value).toBe("0.5");

    await act(async () => toggle.click());
    const setInputValue = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set;
    await act(async () => {
      setInputValue.call(interval, "1");
      interval.dispatchEvent(new Event("input", { bubbles: true }));
      interval.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      modal.querySelector('[data-testid="btn-save-desk-settings"]').click();
    });

    expect(api.post).toHaveBeenCalledWith("/settings", expect.objectContaining({
      atm_distance_guides_enabled: false,
      atm_distance_guide_interval_pct: 1,
    }));
  });

  it("adds Order Execution as the sixth Admin tile and loads its policy in that panel", async () => {
    api.get.mockImplementation((path) => {
      if (path === "/admin/order-execution/settings") {
        return Promise.resolve({ data: { settings: orderExecutionPolicy } });
      }
      if (path === "/order-execution/broker-health") {
        return Promise.resolve({ data: { broker: { status: "DISCONNECTED" } } });
      }
      return Promise.resolve({ data: savedDesk });
    });

    const modal = await renderAdminSettings();
    const tileIds = Array.from(
      modal.querySelectorAll('button[data-testid^="settings-pane-"]'),
    ).map((tile) => tile.dataset.testid);
    expect(tileIds).toEqual([
      "settings-pane-alerts",
      "settings-pane-market",
      "settings-pane-data",
      "settings-pane-pages",
      "settings-pane-signals",
      "settings-pane-execution",
    ]);

    await act(async () => {
      modal.querySelector('[data-testid="settings-pane-execution"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(modal.querySelector('[data-testid="settings-pane-execution"]').getAttribute("aria-pressed"))
      .toBe("true");
    expect(modal.querySelector('[data-testid="order-execution-admin-settings"]')).not.toBeNull();
    expect(modal.textContent).toContain("Who can access it?");
    expect(modal.querySelector('[data-testid="settings-save-bar"]')).toBeNull();
    expect(Array.from(modal.querySelectorAll("button")).some((button) => button.textContent.includes("Save policy"))).toBe(true);
  });

  it("warns before discarding unsaved Order Execution policy when switching tiles or closing", async () => {
    api.get.mockImplementation((path) => {
      if (path === "/admin/order-execution/settings") {
        return Promise.resolve({ data: { settings: orderExecutionPolicy } });
      }
      if (path === "/order-execution/broker-health") {
        return Promise.resolve({ data: { broker: { status: "DISCONNECTED" } } });
      }
      return Promise.resolve({ data: savedDesk });
    });
    const onOpenChange = jest.fn();
    const modal = await renderAdminSettings(onOpenChange);
    await act(async () => {
      modal.querySelector('[data-testid="settings-pane-execution"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const publicControl = Array.from(modal.querySelectorAll("label"))
      .find((label) => label.textContent.includes("Enable for Public"))
      .querySelector("input");
    await act(async () => publicControl.click());

    window.confirm = jest.fn(() => false);
    await act(async () => modal.querySelector('[data-testid="settings-pane-signals"]').click());
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Discard them and leave this tile"));
    expect(modal.querySelector('[data-testid="order-execution-admin-settings"]')).not.toBeNull();

    window.confirm.mockReturnValue(true);
    await act(async () => modal.querySelector('[data-testid="settings-pane-signals"]').click());
    expect(modal.querySelector('[data-testid="order-execution-admin-settings"]')).toBeNull();

    await act(async () => {
      modal.querySelector('[data-testid="settings-pane-execution"]').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const reopenedPublicControl = Array.from(modal.querySelectorAll("label"))
      .find((label) => label.textContent.includes("Enable for Public"))
      .querySelector("input");
    await act(async () => reopenedPublicControl.click());
    window.confirm.mockReturnValue(false);
    await act(async () => document.querySelector('[data-testid="mock-close-settings"]').click());
    expect(onOpenChange).not.toHaveBeenCalled();

    window.confirm.mockReturnValue(true);
    await act(async () => document.querySelector('[data-testid="mock-close-settings"]').click());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("keeps the Admin-only Order Execution tile hidden from member settings", async () => {
    await act(async () => {
      root.render(<SettingsModal open onOpenChange={jest.fn()} />);
      await Promise.resolve();
    });

    const modal = document.querySelector('[data-testid="settings-modal"]');
    expect(modal.querySelector('[data-testid="settings-pane-execution"]')).toBeNull();
  });

  it("saves browser-local thresholds without posting desk settings", async () => {
    localStorage.setItem("oiPulseSettings.v1", JSON.stringify({ gammaWallAbs: 123456 }));
    const modal = await renderAdminSettings();

    await act(async () => {
      modal.querySelector('[data-testid="btn-reset-local"]').click();
    });
    expect(modal.querySelector('[data-testid="personal-change-count"]').textContent).toContain("changed");

    await act(async () => {
      modal.querySelector('[data-testid="btn-save-personal-settings"]').click();
    });

    expect(api.post).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem("oiPulseSettings.v1")).gammaWallAbs).toBe(200000);
    expect(toast.success).toHaveBeenCalledWith("Personal thresholds saved on this device");
  });

  it("posts shared desk changes without replacing browser-local settings", async () => {
    localStorage.setItem("oiPulseSettings.v1", JSON.stringify({ gammaWallAbs: 123456 }));
    const modal = await renderAdminSettings();
    const trackedNifty = modal.querySelector('[data-testid="enabled-NIFTY"]');

    await act(async () => {
      trackedNifty.click();
    });
    await act(async () => {
      modal.querySelector('[data-testid="btn-save-desk-settings"]').click();
    });

    expect(api.post).toHaveBeenCalledWith("/settings", expect.objectContaining({
      enabled_indices: ["SENSEX", "BANKNIFTY"],
    }));
    expect(JSON.parse(localStorage.getItem("oiPulseSettings.v1")).gammaWallAbs).toBe(123456);
    expect(toast.success).toHaveBeenCalledWith("Desk settings saved to server");
  });

  it("keeps desk edits and shows a retryable inline error when the server save fails", async () => {
    api.post.mockRejectedValueOnce({
      response: { data: { detail: "Server unavailable" } },
    });
    const modal = await renderAdminSettings();
    const trackedNifty = modal.querySelector('[data-testid="enabled-NIFTY"]');

    await act(async () => {
      trackedNifty.click();
    });
    await act(async () => {
      modal.querySelector('[data-testid="btn-save-desk-settings"]').click();
    });

    expect(modal.querySelector('[data-testid="enabled-NIFTY"]').getAttribute("aria-checked")).toBe("false");
    expect(modal.querySelector('[data-testid="desk-change-count"]').textContent).toContain("1 setting changed");
    expect(modal.querySelector('[data-testid="settings-save-error"]').textContent).toContain("Server unavailable");
    expect(modal.querySelector('[data-testid="btn-save-desk-settings"]').disabled).toBe(false);
  });

  it("blocks desk writes until configuration loads and retries successfully", async () => {
    api.get
      .mockRejectedValueOnce(new Error("Settings offline"))
      .mockResolvedValueOnce({ data: savedDesk });
    const modal = await renderAdminSettings();

    expect(modal.querySelector('[data-testid="settings-health"]').textContent).toContain("Configuration unavailable");
    expect(modal.querySelector('[data-testid="btn-save-desk-settings"]').disabled).toBe(true);

    await act(async () => {
      modal.querySelector("button").click();
      await Promise.resolve();
    });

    expect(modal.querySelector('[data-testid="settings-health"]').textContent).toContain("Configuration loaded");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("keeps Sell Candidates Admin-only and persists the Admin suggestion toggle", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        ...savedDesk,
        visible_pages: ["oi-change", "sell-candidates"],
        admin_visible_pages: ["open-interest", "sell-candidates"],
        show_suggestion: true,
      },
    });
    const modal = await renderAdminSettings();

    await act(async () => {
      modal.querySelector('[data-testid="settings-pane-pages"]').click();
    });

    const publicCandidates = modal.querySelector('[data-testid="visible-page-sell-candidates"]');
    expect(publicCandidates).not.toBeNull();
    expect(publicCandidates.disabled).toBe(true);
    expect(modal.querySelector('[data-testid="admin-page-sell-candidates"]')).not.toBeNull();
    const showSuggestion = modal.querySelector('[data-testid="show-suggestion"]');
    expect(showSuggestion.getAttribute("aria-checked")).toBe("true");
    await act(async () => {
      showSuggestion.click();
    });

    await act(async () => {
      modal.querySelector('[data-testid="visible-page-open-interest"]').click();
    });
    await act(async () => {
      modal.querySelector('[data-testid="btn-save-desk-settings"]').click();
    });

    expect(api.post).toHaveBeenCalledWith("/settings", expect.objectContaining({
      visible_pages: ["oi-change", "open-interest"],
      admin_visible_pages: ["open-interest", "sell-candidates"],
      show_suggestion: false,
    }));
  });
});
