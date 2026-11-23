import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { api } from "@/lib/api";
import ErrorLogModal from "./ErrorLogModal";

jest.mock("@/lib/api", () => ({ api: { get: jest.fn(), post: jest.fn() } }));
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
  });
});
