import React, { act } from "react";
import { createRoot } from "react-dom/client";
import EntryTermsGate, { ENTRY_TERMS_REVISION } from "@/components/EntryTermsGate";
import { toast } from "sonner";
import { api } from "@/lib/api";

jest.mock("react-router-dom", () => {
  const ReactModule = require("react");
  return {
    Link: ({ to, children, ...props }) => ReactModule.createElement("a", { href: to, ...props }, children),
  };
});

jest.mock("sonner", () => ({
  toast: jest.fn(),
}));

jest.mock("@/lib/api", () => ({
  api: { get: jest.fn(), post: jest.fn(() => Promise.resolve({ data: { ok: true } })) },
  clearAdminAuth: jest.fn(),
  clearGuestAuth: jest.fn(),
}));

jest.mock("@/components/ui/dialog", () => {
  const ReactModule = require("react");
  return {
    Dialog: ({ children }) => ReactModule.createElement("div", null, children),
    DialogContent: ({ children }) => ReactModule.createElement("section", { role: "dialog" }, children),
    DialogDescription: ({ children }) => ReactModule.createElement("p", null, children),
    DialogHeader: ({ children }) => ReactModule.createElement("header", null, children),
    DialogTitle: ({ children }) => ReactModule.createElement("h2", null, children),
  };
});

describe("post-login entry terms gate", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    api.get.mockResolvedValue({
      data: {
        revision: ENTRY_TERMS_REVISION,
        content: null,
        accepted: false,
        has_previous_acceptance: false,
        notice_due: false,
      },
    });
    api.post.mockResolvedValue({ data: { ok: true } });
    toast.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("uses the branded loading state while one request verifies Terms", async () => {
    let resolveStatus;
    api.get.mockReturnValue(new Promise((resolve) => {
      resolveStatus = resolve;
    }));

    await act(async () => {
      root.render(<EntryTermsGate><div data-testid="desk">Desk</div></EntryTermsGate>);
      await Promise.resolve();
    });

    expect(container.textContent).toContain("StrikLenz is brewing data…");
    expect(container.textContent).not.toContain("Checking current Terms");
    expect(container.textContent).not.toContain("Updated Terms");
    expect(container.querySelector("[data-testid='desk']")).toBeNull();
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith("/legal/terms/status");

    await act(async () => {
      resolveStatus({
        data: {
          revision: ENTRY_TERMS_REVISION,
          content: null,
          accepted: true,
          has_previous_acceptance: true,
          notice_due: false,
        },
      });
      await Promise.resolve();
    });

    expect(container.querySelector("[data-testid='desk']")).not.toBeNull();
  });

  it("blocks the desk until the checkbox and accept action are used", async () => {
    api.get.mockResolvedValue({
      data: {
        revision: ENTRY_TERMS_REVISION,
        content: "Current published terms",
        accepted: false,
        has_previous_acceptance: false,
        notice_due: false,
      },
    });

    await act(async () => {
      root.render(<EntryTermsGate><div data-testid="desk">Desk</div></EntryTermsGate>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector("[role='dialog']")).not.toBeNull();
    expect(container.querySelector("h2").textContent).toBe("Welcome to StrikLenz");
    expect(container.querySelector(".slz-entry-terms-icon").getAttribute("aria-hidden")).toBe("true");
    expect(container.textContent).toContain("Before you continue");
    expect(container.textContent).toContain("Current published terms");
    expect(container.querySelector("[data-testid='desk']")).toBeNull();

    const checkbox = container.querySelector("input[type='checkbox']");
    const accept = container.querySelector(".slz-entry-terms-accept");
    expect(accept.disabled).toBe(true);

    await act(async () => {
      checkbox.click();
      await Promise.resolve();
    });
    expect(accept.disabled).toBe(false);

    await act(async () => {
      accept.click();
      await Promise.resolve();
    });
    expect(container.querySelector("[data-testid='desk']")).not.toBeNull();
    expect(window.localStorage.getItem("oi_entry_terms_acceptance")).toBe(ENTRY_TERMS_REVISION);
    expect(api.post).toHaveBeenCalledWith("/legal/terms/accept", { revision: ENTRY_TERMS_REVISION });
  });

  it("does not render a repeat gate for the accepted revision", async () => {
    api.get.mockResolvedValue({
      data: {
        revision: ENTRY_TERMS_REVISION,
        content: null,
        accepted: true,
        has_previous_acceptance: true,
        notice_due: false,
      },
    });

    await act(async () => {
      root.render(<EntryTermsGate><div data-testid="desk">Desk</div></EntryTermsGate>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector("[role='dialog']")).toBeNull();
    expect(container.querySelector("[data-testid='desk']")).not.toBeNull();
  });

  it("shows a one-time notice without blocking a returning user after a Terms update", async () => {
    api.get.mockResolvedValue({
      data: {
        revision: "2026-12-01-1",
        content: "Updated Terms",
        accepted: false,
        has_previous_acceptance: true,
        notice_due: true,
      },
    });

    await act(async () => {
      root.render(<EntryTermsGate><div data-testid="desk">Desk</div></EntryTermsGate>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector("[role='dialog']")).toBeNull();
    expect(container.querySelector("[data-testid='desk']")).not.toBeNull();
    expect(toast).toHaveBeenCalledWith(
      "Terms have been updated. Please review the current version.",
      expect.objectContaining({ id: "terms-updated-2026-12-01-1" }),
    );
    expect(api.post).toHaveBeenCalledWith("/legal/terms/notified", { revision: "2026-12-01-1" });
  });

  it("explains a temporary backend outage and retries without bypassing Terms verification", async () => {
    jest.useFakeTimers();
    let statusRequests = 0;
    api.get.mockImplementation(() => {
      if (statusRequests === 0) {
        statusRequests += 1;
        return Promise.reject({ response: { status: 503 } });
      }
      statusRequests += 1;
      return Promise.resolve({
        data: {
          revision: ENTRY_TERMS_REVISION,
          content: "Current Terms",
          accepted: true,
          has_previous_acceptance: true,
          notice_due: false,
        },
      });
    });

    await act(async () => {
      root.render(<EntryTermsGate><div data-testid="desk">Desk</div></EntryTermsGate>);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector("h1").textContent).toBe("We can’t verify the latest Terms yet");
    expect(container.querySelector("[role='alert']").textContent).toContain(
      "The desk server is temporarily unavailable",
    );
    expect(container.textContent).toContain("We’ll retry automatically");
    expect(container.querySelector("[data-testid='desk']")).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(2000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector("[data-testid='desk']")).not.toBeNull();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.get).toHaveBeenNthCalledWith(1, "/legal/terms/status");
    expect(api.get).toHaveBeenNthCalledWith(2, "/legal/terms/status");
  });
});
