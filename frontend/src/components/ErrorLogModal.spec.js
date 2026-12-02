import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { api } from "@/lib/api";
import ErrorLogModal from "./ErrorLogModal";

jest.mock("@/lib/api", () => ({
  api: { get: jest.fn(), post: jest.fn() },
  apiDetail: jest.requireActual("@/lib/apiErrors").apiDetail,
}));
jest.mock("@/components/AdminDialogNavigation", () => () => null);
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("@/components/ui/dialog", () => {
  const ReactModule = require("react");
  const passthrough = ({ children, ...props }) => ReactModule.createElement("div", props, children);
  return {
    Dialog: ({ open, children }) => (open ? ReactModule.createElement("div", null, children) : null),
    DialogContent: passthrough,
    DialogHeader: passthrough,
    DialogTitle: passthrough,
    DialogDescription: passthrough,
  };
});

describe("ErrorLogModal loading state", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.removeItem("oiHiddenErrorSources");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockReset();
    api.post.mockReset().mockResolvedValue({ data: { unseen: 0 } });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("does not present initial zero counts while the request is still pending", async () => {
    let resolveRequest;
    api.get.mockImplementation(() => new Promise((resolve) => { resolveRequest = resolve; }));

    await act(async () => {
      root.render(<ErrorLogModal open onOpenChange={jest.fn()} />);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="error-log-stats"]').textContent).toContain("Loading…");
    expect(container.querySelector('[data-testid="error-log-visible-count"]').textContent).toBe("Loading…");
    expect(container.querySelector('[data-testid="error-log-scroll"]').textContent).toContain("Loading errors…");
    expect(container.textContent).not.toContain("0 records");

    await act(async () => {
      resolveRequest({
        data: {
          errors: [{
            id: "error-1",
            ts: "2026-11-23T12:00:00+00:00",
            source: "api",
            kind: "ValueError",
            message: "Invalid response",
            path: "/api/example",
            traceback: "Traceback (most recent call last):\nValueError: Invalid response",
            count: 1,
          }],
          sources: ["api"],
          stored: 1,
          oldest: "2026-11-23T12:00:00+00:00",
          newest: "2026-11-23T12:00:00+00:00",
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[data-testid="error-log-stats"]').textContent).toContain("1 record");
    expect(container.querySelector('[data-testid="error-log-visible-count"]').textContent).toBe("1 shown");
    expect(container.textContent).toContain("Invalid response");
    expect(container.querySelector('[data-testid="error-log-details-error-1"]').textContent)
      .toContain("ValueError: Invalid response");
  });

  it("loads an initial source once instead of duplicating the request after filter state sync", async () => {
    api.get.mockResolvedValue({
      data: { errors: [], sources: ["market_intel"], stored: 0, oldest: null, newest: null },
    });

    await act(async () => {
      root.render(<ErrorLogModal open initialSource="market_intel" onOpenChange={jest.fn()} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith("/errors", {
      params: { limit: 80, source: "market_intel" },
      timeout: 20000,
    });
  });

  it("falls back to all sources when the requested source no longer exists", async () => {
    api.get
      .mockResolvedValueOnce({
        data: { errors: [], sources: ["api"], stored: 1, oldest: null, newest: null },
      })
      .mockResolvedValueOnce({
        data: {
          errors: [{ id: "error-1", ts: "2026-11-23T12:00:00+00:00", source: "api", kind: "ValueError", message: "Invalid response" }],
          sources: ["api"],
          stored: 1,
          oldest: null,
          newest: null,
        },
      });

    await act(async () => {
      root.render(<ErrorLogModal open initialSource="market_intel" onOpenChange={jest.fn()} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.get.mock.calls[0][1].params).toEqual({ limit: 80, source: "market_intel" });
    expect(api.get.mock.calls[1][1].params).toEqual({ limit: 80 });
    expect(container.textContent).toContain("Invalid response");
  });

  it("shows unavailable instead of zero when the Error Log API fails", async () => {
    api.get.mockRejectedValue({ response: { data: { detail: "Database unavailable" } } });

    await act(async () => {
      root.render(<ErrorLogModal open onOpenChange={jest.fn()} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[data-testid="error-log-stats"]').textContent).toContain("Unavailable");
    expect(container.querySelector('[data-testid="error-log-visible-count"]').textContent).toBe("Unavailable");
    expect(container.textContent).toContain("Database unavailable");
    expect(container.textContent).not.toContain("No stored errors yet");
    expect(container.textContent).toContain("Error entries are unavailable. Use Refresh to try again.");
    expect(container.querySelector('[data-testid="error-log-modal"]').className).toContain("h-auto");
    expect(container.querySelector('[data-testid="error-log-scroll"]').className).toContain("h-32");
  });

  it("keeps the Hide sources menu aligned inside the phone-width modal", async () => {
    api.get.mockResolvedValue({
      data: { errors: [], sources: [], stored: 0, oldest: null, newest: null },
    });

    await act(async () => {
      root.render(<ErrorLogModal open onOpenChange={jest.fn()} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      container.querySelector('[data-testid="error-hide-sources"]').click();
    });

    const menu = container.querySelector('[data-testid="error-hide-sources-menu"]');
    expect(menu.className).toContain("max-md:right-0");
    expect(menu.className).toContain("max-md:left-auto");
  });

  it("distinguishes Admin auth outages from error-log storage failures and allows retry", async () => {
    api.get
      .mockRejectedValueOnce({
        response: {
          status: 503,
          data: { detail: "Admin authentication is temporarily unavailable" },
        },
      })
      .mockResolvedValueOnce({
        data: { errors: [], sources: [], stored: 0, oldest: null, newest: null },
      });

    await act(async () => {
      root.render(<ErrorLogModal open onOpenChange={jest.fn()} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[data-testid="error-log-stats"]').textContent)
      .toContain("Not checked");
    expect(container.querySelector('[data-testid="error-log-error"]').textContent)
      .toContain("error-log request did not reach storage");
    expect(container.querySelector('[data-testid="error-flush"]').disabled).toBe(true);

    await act(async () => {
      container.querySelector('[data-testid="error-log-modal"] button').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(api.get).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="error-log-stats"]').textContent)
      .toContain("0 records");
    expect(container.querySelector('[data-testid="error-log-error"]')).toBeNull();
    expect(container.querySelector('[data-testid="error-flush"]').disabled).toBe(false);
    expect(container.querySelector('[data-testid="error-log-modal"]').className).toContain("h-auto");
  });

  it("explains when the server cannot be reached", async () => {
    api.get.mockRejectedValue({ code: "ERR_NETWORK", message: "Network Error" });

    await act(async () => {
      root.render(<ErrorLogModal open onOpenChange={jest.fn()} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[data-testid="error-log-error"]').textContent)
      .toBe("Could not reach the server. Check your connection and retry.");
  });

  it("explains when loading the error log times out", async () => {
    api.get.mockRejectedValue({
      code: "ECONNABORTED",
      message: "timeout of 20000ms exceeded",
    });

    await act(async () => {
      root.render(<ErrorLogModal open onOpenChange={jest.fn()} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[data-testid="error-log-error"]').textContent)
      .toBe("The error log took too long to load. Check the backend connection and retry.");
  });
});
