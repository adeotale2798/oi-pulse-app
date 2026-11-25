import React, { act } from "react";
import { createRoot } from "react-dom/client";
import AuthGate from "@/components/AuthGate";
import { api } from "@/lib/api";

jest.mock("react-router-dom", () => {
  const ReactModule = require("react");
  return {
    Link: ({ to, children, ...props }) => ReactModule.createElement("a", { href: to, ...props }, children),
    Navigate: ({ to }) => ReactModule.createElement("div", { "data-testid": "navigate", "data-to": to }),
    useLocation: () => ({ pathname: "/dashboard" }),
  };
});

jest.mock("@/hooks/useQuiescentAwarePolling", () => {
  const ReactModule = require("react");
  const useMockPolling = (callback) => ReactModule.useEffect(() => { callback(); }, []);
  return {
    __esModule: true,
    default: useMockPolling,
  };
});

jest.mock("@/lib/authBoot", () => ({
  isAuthStateUsable: (state) => Boolean(state) && state.auth_unavailable !== true,
  isTransientHttpError: () => false,
  storedDeskSession: () => null,
  optimisticDeskAuthState: () => null,
  withTimeout: (promise) => promise,
}));

jest.mock("@/lib/api", () => ({
  api: { get: jest.fn(), post: jest.fn() },
  clearGuestAuth: jest.fn(),
  clearAdminAuth: jest.fn(),
  persistGuestAuth: jest.fn(),
  persistAdminSession: jest.fn(),
}));

jest.mock("@/pages/Dashboard", () => () => null);

describe("AuthGate disabled-plan access", () => {
  let container;
  let root;
  let originalPath;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    originalPath = window.location.pathname;
    window.history.replaceState({}, "", "/dashboard");
    delete window.__oi_last_auth_state;
    window.localStorage.setItem("oi_entry_terms_acceptance", "2026-11-23");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.history.replaceState({}, "", originalPath);
    delete window.__oi_last_auth_state;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("shows a polite subscription prompt when Basic access is disabled", async () => {
    api.get.mockResolvedValue({ data: {
      is_member: true,
      membership: {
        plan: "normal",
        enabled: false,
        available_paid_plans: ["premium", "pro"],
      },
    } });

    await act(async () => {
      root.render(<AuthGate><div data-testid="member-dashboard">Desk</div></AuthGate>);
      await Promise.resolve();
    });

    expect(container.querySelector("[data-testid='member-dashboard']")).toBeNull();
    expect(container.textContent).toContain("The Basic plan is currently unavailable");
    expect(container.querySelector('a[href="/account?plan=premium"]')).not.toBeNull();
    expect(container.querySelector('a[href="/account?plan=pro"]')).not.toBeNull();
    expect(container.querySelector('a[href="/account"]')).not.toBeNull();
  });

  it("keeps dashboard access available when Basic is enabled", async () => {
    api.get.mockImplementation((path) => Promise.resolve({
      data: path === "/auth/state"
        ? { is_member: true, membership: { plan: "normal", enabled: true, features: ["oi_change"] } }
        : path === "/legal/terms"
          ? { revision: "2026-11-23" }
          : { revision: "2026-11-23", accepted: true, has_previous_acceptance: true, notice_due: false },
    }));

    await act(async () => {
      root.render(<AuthGate><div data-testid="member-dashboard">Desk</div></AuthGate>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector("[data-testid='member-dashboard']")).not.toBeNull();
    expect(container.textContent).not.toContain("subscription");
  });

  it("restores an authenticated Google member directly to the dashboard", async () => {
    api.get.mockImplementation((path) => Promise.resolve({
      data: path === "/auth/state"
        ? {
            requires_login: false,
            is_admin: false,
            is_guest: false,
            is_member: true,
            membership: { plan: "normal", enabled: true, features: ["oi_change"] },
          }
        : path === "/legal/terms"
          ? { revision: "2026-11-23" }
          : { revision: "2026-11-23", accepted: true, has_previous_acceptance: true, notice_due: false },
    }));

    await act(async () => {
      root.render(<AuthGate><div data-testid="member-dashboard">Desk</div></AuthGate>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(api.get).toHaveBeenCalledWith("/auth/state", { timeout: 2500 });
    expect(container.querySelector("[data-testid='member-dashboard']")).not.toBeNull();
  });

  it("refreshes auth state immediately after a protected Admin request returns 401", async () => {
    let authStateReads = 0;
    api.get.mockImplementation((path) => {
      if (path === "/auth/state") {
        authStateReads += 1;
        return Promise.resolve({ data: { is_admin: true, is_guest: false, is_member: false } });
      }
      if (path === "/legal/terms") return Promise.resolve({ data: { revision: "2026-11-23" } });
      return Promise.resolve({ data: { accepted: true, has_previous_acceptance: true } });
    });

    await act(async () => {
      root.render(<AuthGate><div data-testid="admin-dashboard">Admin desk</div></AuthGate>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const readsBeforeExpiredSession = authStateReads;

    await act(async () => {
      window.dispatchEvent(new Event("oi-admin-session-expired"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(authStateReads).toBe(readsBeforeExpiredSession + 1);
  });

  it("keeps the last verified Admin view when auth state reports a temporary outage", async () => {
    window.__oi_last_auth_state = {
      requires_login: false,
      is_admin: true,
      is_guest: false,
      is_member: false,
    };
    api.get.mockImplementation((path) => Promise.resolve({
      data: path === "/auth/state"
        ? { auth_unavailable: true, is_admin: false, is_guest: false }
        : path === "/legal/terms"
          ? { revision: "2026-11-23", content: "Current terms." }
          : { revision: "2026-11-23", accepted: true, has_previous_acceptance: true },
    }));

    await act(async () => {
      root.render(<AuthGate><div data-testid="admin-dashboard">Admin desk</div></AuthGate>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector("[data-testid='admin-dashboard']")).not.toBeNull();
    expect(window.__oi_last_auth_state.is_admin).toBe(true);
  });

  it("keeps the local bypass warning clear of the mobile navigation dock", async () => {
    api.get.mockImplementation((path) => Promise.resolve({
      data: path === "/auth/state"
        ? { is_admin: true, local_dev_admin_bypass: true }
        : path === "/legal/terms"
          ? { revision: "2026-11-23" }
          : { revision: "2026-11-23", accepted: true, has_previous_acceptance: true, notice_due: false },
    }));

    await act(async () => {
      root.render(<AuthGate><div data-testid="admin-dashboard">Desk</div></AuthGate>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const warning = container.querySelector('[role="status"]');
    expect(warning.textContent).toContain("Local development");
    expect(warning.className).toContain("bottom-24");
    expect(warning.className).toContain("z-30");
    expect(warning.className).toContain("md:z-[100]");
  });
});
