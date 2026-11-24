import fs from "fs";
import path from "path";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Login from "@/pages/Login";
import { api, fetchTickers, persistGuestAuth } from "@/lib/api";

jest.mock("react-router-dom", () => {
  const ReactModule = require("react");
  return {
    Link: ({ to, children, ...props }) => ReactModule.createElement("a", { href: to, ...props }, children),
    useNavigate: () => (path) => { globalThis.__lastLoginNavigation = path; },
    useLocation: () => ({ pathname: globalThis.window.location.pathname, search: globalThis.window.location.search }),
  };
});

jest.mock("framer-motion", () => {
  const ReactModule = require("react");
  const motion = new Proxy({}, {
    get: (_target, tag) => ReactModule.forwardRef(({
      initial, animate, transition, whileInView, viewport, exit, ...props
    }, ref) => ReactModule.createElement(tag, { ...props, ref })),
  });
  return { motion };
});

jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() } }));
jest.mock("@/lib/api", () => ({
  api: { get: jest.fn(), post: jest.fn() },
  fetchTickers: jest.fn(),
  persistGuestAuth: jest.fn(),
}));
jest.mock("@/components/landing/BrowserMock", () => {
  const ReactModule = require("react");
  return ({ snap, marketData, status, chipAlign }) => ReactModule.createElement("div", {
    "data-testid": "login-market-preview",
    "data-status": status,
    "data-chip-align": chipAlign,
    "data-sensex-price": snap?.indices?.SENSEX?.price ?? "",
    "data-oi-timestamp": marketData?.oi?.current?.timestamp ?? "",
  });
});
jest.mock("@/components/landing/BrowserMock", () => {
  const ReactModule = require("react");
  return ({ snap, marketData, status, chipAlign }) => ReactModule.createElement("div", {
    "data-testid": "login-market-preview",
    "data-status": status,
    "data-chip-align": chipAlign,
    "data-sensex-price": snap?.indices?.SENSEX?.price ?? "",
    "data-oi-timestamp": marketData?.oi?.current?.timestamp ?? "",
  });
});

describe("Login and signup account card", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    window.sessionStorage.clear();
    window.localStorage.clear();
    delete globalThis.__lastLoginNavigation;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockReset();
    api.post.mockReset();
    fetchTickers.mockReset();
    persistGuestAuth.mockReset();
    fetchTickers.mockResolvedValue({ mode: "offline", tickers: [] });
    window.history.replaceState({}, "", "/login");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  async function renderWithAuthState(
    guestLoginEnabled,
    googleLoginEnabled = true,
    membershipSignupEnabled = false,
    marketStatus = { is_market_open: false },
    loginOiPreview = {
      current: { timestamp: "2026-10-28T09:30:00+05:30", strikes: [{ strike: 25000, ce_oi: 100, pe_oi: 120 }] },
      data_status: { is_live: true },
    },
  ) {
    api.get.mockImplementation((path) => Promise.resolve({
      data: path === "/auth/state"
        ? {
          google_login_enabled: googleLoginEnabled,
          guest_login_enabled: guestLoginEnabled,
          membership_signup_enabled: membershipSignupEnabled,
        }
        : path === "/legal/terms"
          ? { revision: "2026-11-23" }
          : path === "/market/status"
          ? marketStatus
          : loginOiPreview,
    }));
    await act(async () => {
      root.render(<Login />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  function changeInput(selector, value) {
    const input = container.querySelector(selector);
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  it("shows Google sign-in only when guest sign-in is disabled", async () => {
    await renderWithAuthState(false);

    expect(container.textContent).toContain("Continue with Google");
    expect(container.textContent).not.toContain("guest access");
    expect(container.querySelector("#guest-name")).toBeNull();
  });

  it("shows the guest form only when the server enables guest sign-in", async () => {
    await renderWithAuthState(true);

    expect(container.textContent).toContain("Continue with Google");
    expect(container.textContent).toContain("or continue as guest");
    expect(container.querySelector("#guest-name")).not.toBeNull();
  });

  it("keeps guest entry available when Google is disabled but guest sign-in is enabled", async () => {
    await renderWithAuthState(true, false);

    expect(container.querySelector("#member-email")).not.toBeNull();
    expect(container.querySelector("#guest-name")).not.toBeNull();
    expect(container.textContent).not.toContain("Continue with Google");
  });

  it("uses the StrikLenz brand and legal footer", async () => {
    await renderWithAuthState(false);
    expect(container.querySelector("h1").textContent).toBe("Login to StrikLenz");
    expect(container.textContent).toContain("Open interest. Read the market with clarity.");
    expect(container.textContent).toContain("Terms of Service");
    expect(container.querySelector(".slz-auth-visual")).not.toBeNull();
    expect(container.querySelector(".slz-auth-card")).not.toBeNull();
  });

  it("uses the app brand palette instead of black auth buttons", async () => {
    const authCss = fs.readFileSync(path.join(__dirname, "../styles/auth.css"), "utf8");
    expect(authCss).toContain("#059669");
    expect(authCss).toContain("#047857");
    expect(authCss).not.toContain("#0b1020");
    expect(authCss).not.toContain("#0b1c24");
  });

  it("renders the reference-style free-account card with Google and email options", async () => {
    window.history.replaceState({}, "", "/signup");
    await renderWithAuthState(false, true, true);
    expect(container.querySelector("h1").textContent).toBe("Create your StrikLenz account");
    expect(container.querySelector(".slz-auth-card")).not.toBeNull();
    expect(Array.from(container.querySelectorAll(".slz-auth-tabs a")).map((link) => link.textContent)).toEqual(["Login", "Sign Up"]);
    expect(container.textContent).toContain("Continue with Google");
    expect(container.textContent).toContain("Basic is free");
    expect(container.querySelector("#signup-first-name")).not.toBeNull();
    expect(container.querySelector("#signup-last-name")).not.toBeNull();
    expect(container.querySelector("#member-email")).not.toBeNull();
    expect(container.querySelector("#signup-password")).not.toBeNull();
    expect(container.querySelector("#signup-confirm-password")).not.toBeNull();
    expect(container.querySelector('input[type="checkbox"]')).not.toBeNull();
  });

  it("allows email registration when Google OAuth is unavailable", async () => {
    window.history.replaceState({}, "", "/signup");
    await renderWithAuthState(false, false, true);
    expect(container.querySelector("#signup-first-name")).not.toBeNull();
    expect(container.querySelector("#signup-last-name")).not.toBeNull();
    expect(container.querySelector("#signup-submit-button")).not.toBeNull();
    expect(container.textContent).not.toContain("Continue with Google");
  });

  it("submits email sign-in and persists the member session", async () => {
    await renderWithAuthState(false);
    api.post.mockResolvedValue({ data: {
      token: "email-member-token",
      name: "Asha Rao",
      email: "asha@example.test",
      expires_in_seconds: 3600,
      expires_at: "2026-11-09T00:00:00+00:00",
    } });
    await act(async () => {
      changeInput("#member-email", "asha@example.test");
      changeInput("#login-password", "correct horse battery");
      container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(api.post).toHaveBeenCalledWith("/auth/password-login", {
      email: "asha@example.test",
      password: "correct horse battery",
    });
    expect(persistGuestAuth).toHaveBeenCalledWith(expect.objectContaining({ token: "email-member-token", name: "Asha Rao" }));
    expect(globalThis.__lastLoginNavigation).toBe("/dashboard");
  });

  it("submits manual registration only with the required details and terms consent", async () => {
    window.history.replaceState({}, "", "/signup");
    await renderWithAuthState(false, true, true);
    api.post.mockResolvedValue({ data: {
      token: "new-email-member-token",
      name: "Asha Rao",
      email: "asha@example.test",
      expires_in_seconds: 3600,
      expires_at: "2026-11-09T00:00:00+00:00",
    } });
    await act(async () => {
      changeInput("#signup-first-name", "Asha");
      changeInput("#signup-last-name", "Rao");
      changeInput("#member-email", "asha@example.test");
      changeInput("#signup-password", "correct horse battery");
      changeInput("#signup-confirm-password", "correct horse battery");
      container.querySelector('input[type="checkbox"]').click();
      container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(api.post).toHaveBeenCalledWith("/auth/signup", expect.objectContaining({
      first_name: "Asha",
      last_name: "Rao",
      email: "asha@example.test",
      password: "correct horse battery",
      confirm_password: "correct horse battery",
      accepted_terms: true,
      terms_revision: "2026-11-23",
    }));
    expect(persistGuestAuth).toHaveBeenCalledWith(expect.objectContaining({ token: "new-email-member-token", name: "Asha Rao" }));
    expect(globalThis.__lastLoginNavigation).toBe("/dashboard");
  });

  it("keeps the card responsive and offers guest access only on Login", async () => {
    await renderWithAuthState(true);
    expect(container.querySelector(".slz-auth-visual")).not.toBeNull();
    expect(container.querySelector(".slz-auth-main")).not.toBeNull();
    expect(container.querySelector(".slz-auth-card")).not.toBeNull();
    expect(container.querySelector("#guest-name")).not.toBeNull();
    expect(api.get).toHaveBeenCalledTimes(4);
    expect(api.get).toHaveBeenCalledWith("/auth/state", { timeout: 3500 });
    expect(api.get).toHaveBeenCalledWith("/public/login-preview/oi");
    expect(api.get).toHaveBeenCalledWith("/market/status");
    expect(api.get).toHaveBeenCalledWith("/legal/terms");
  });

  it("shows live status in the preserved left panel only when public quotes and OI are live", async () => {
    fetchTickers.mockResolvedValue({
      mode: "live",
      tickers: ["NIFTY", "BANKNIFTY", "SENSEX"].map((index) => ({
        index,
        ltp: index === "SENSEX" ? 84000 : 25000,
        change_pct: 0.2,
        is_live: true,
      })),
    });
    await renderWithAuthState(
      false,
      true,
      false,
      { is_market_open: true, is_oi_polling: true },
      { current: { timestamp: "2026-10-28T09:30:00+05:30", strikes: [{ strike: 25000, ce_oi: 100, pe_oi: 120 }] }, data_status: { is_live: true } },
    );

    const preview = container.querySelector("[data-testid='login-market-preview']");
    expect(fetchTickers).toHaveBeenCalled();
    expect(preview.dataset.status).toBe("live");
    expect(preview.dataset.sensexPrice).toBe("84000");
    expect(preview.dataset.oiTimestamp).toBe("2026-10-28T09:30:00+05:30");
  });

  it("keeps the login form usable when the public OI preview has no snapshot", async () => {
    await renderWithAuthState(
      false,
      true,
      false,
      { is_market_open: false },
      {
        index: "NIFTY",
        current: { index: "NIFTY", strikes: [] },
        previous: null,
        available: false,
        data_status: { is_live: false, label: "OFFLINE" },
      },
    );

    expect(container.querySelector("[data-testid='login-market-preview']").dataset.status).toBe("unavailable");
    expect(container.querySelector("#login-password")).not.toBeNull();
  });

  it("persists the returned Google member session and opens the dashboard", async () => {
    window.sessionStorage.setItem("oi_google_oauth_state", "expected-state");
    window.history.replaceState({}, "", "/login?code=google-code&state=expected-state");
    api.get.mockResolvedValue({ data: { google_login_enabled: true, guest_login_enabled: false } });
    api.post.mockResolvedValue({
      data: {
        token: "member-session-token",
        name: "Returning Member",
        email: "member@example.test",
        expires_in_seconds: 30 * 24 * 60 * 60,
        expires_at: "2026-11-27T00:00:00+00:00",
      },
    });

    await act(async () => {
      root.render(<Login />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(api.post).toHaveBeenCalledWith("/auth/google/exchange", expect.objectContaining({
      code: "google-code",
      redirect_uri: expect.stringMatching(/\/login$/),
    }));
    expect(persistGuestAuth).toHaveBeenCalledWith({
      token: "member-session-token",
      name: "Returning Member",
      expiresInSeconds: 30 * 24 * 60 * 60,
      expiresAt: "2026-11-27T00:00:00+00:00",
    });
    expect(globalThis.__lastLoginNavigation).toBe("/dashboard");
  });
});
