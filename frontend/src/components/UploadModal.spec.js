import React, { act } from "react";
import { createRoot } from "react-dom/client";
import UploadModal from "@/components/UploadModal";
import { api } from "@/lib/api";
import { toast } from "sonner";

jest.mock("@/lib/api", () => ({
  API: "http://localhost:8000/api",
  api: { get: jest.fn(), post: jest.fn() },
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

jest.mock("@/components/AdminDialogNavigation", () => () => null);

jest.mock("@/components/ui/dialog", () => {
  const ReactModule = require("react");
  const element = (tag) => ({ children, ...props }) => ReactModule.createElement(tag, props, children);
  return {
    Dialog: ({ open, children }) => open ? ReactModule.createElement("div", null, children) : null,
    DialogContent: element("div"),
    DialogHeader: element("header"),
    DialogTitle: element("h2"),
    DialogDescription: element("p"),
  };
});

jest.mock("@/components/ui/button", () => {
  const ReactModule = require("react");
  return { Button: ({ children, variant, size, ...props }) => ReactModule.createElement("button", props, children) };
});

jest.mock("@/components/ui/label", () => {
  const ReactModule = require("react");
  return { Label: ({ children, ...props }) => ReactModule.createElement("label", props, children) };
});

describe("UploadModal", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockReset();
    api.post.mockReset();
    toast.success.mockReset();
    toast.error.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("offers reuse and preserves existing constituent state", async () => {
    api.get.mockResolvedValue({ data: {
      nifty50: {
        uploaded_at: "2026-01-01T00:00:00Z",
        confirmed_at: null,
        row_count: 50,
        source_filename: "nifty.csv",
      },
    } });
    api.post.mockResolvedValue({ data: {
      confirmed_at: "2026-11-27T05:30:00Z",
      row_count: 50,
    } });

    await act(async () => {
      root.render(<UploadModal open onOpenChange={jest.fn()} onUploaded={jest.fn()} />);
      await Promise.resolve();
    });

    const reuse = container.querySelector('[data-testid="upload-reuse-current"]');
    expect(reuse).not.toBeNull();
    expect(reuse.textContent).toContain("Use existing constituents");
    expect(container.querySelector('[data-testid="constituent-upload-summary"]').textContent)
      .toContain("50 saved rows");
    expect(container.querySelector('[data-testid="constituent-upload-summary"]').textContent)
      .toContain("Last uploaded 01 Jan 2026");

    await act(async () => {
      reuse.click();
      await Promise.resolve();
    });

    expect(api.post).toHaveBeenCalledWith("/admin/upload/reuse/nifty50");
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("existing data confirmed"));
  });

  it("offers existing constituents for all three indices while their uploads are fresh", async () => {
    const uploadedAt = new Date().toISOString();
    api.get.mockResolvedValue({ data: {
      nifty50: { uploaded_at: uploadedAt, row_count: 50, source_filename: "nifty.csv" },
      banknifty: { uploaded_at: uploadedAt, row_count: 12, source_filename: "banknifty.csv" },
      sensex: { uploaded_at: uploadedAt, row_count: 30, source_filename: "sensex.csv" },
    } });
    api.post.mockResolvedValue({ data: {
      confirmed_at: uploadedAt,
      row_count: 50,
    } });

    await act(async () => {
      root.render(<UploadModal open onOpenChange={jest.fn()} onUploaded={jest.fn()} />);
      await Promise.resolve();
    });

    const select = container.querySelector('[data-testid="upload-type"]');
    const setSelectValue = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
    for (const [uploadType, endpoint] of [
      ["nifty50", "/admin/upload/reuse/nifty50"],
      ["banknifty", "/admin/upload/reuse/banknifty"],
      ["sensex", "/admin/upload/reuse/sensex"],
    ]) {
      if (select.value !== uploadType) {
        await act(async () => {
          setSelectValue.call(select, uploadType);
          select.dispatchEvent(new Event("change", { bubbles: true }));
          await Promise.resolve();
        });
      }

      const reuse = container.querySelector('[data-testid="upload-reuse-current"]');
      expect(reuse).not.toBeNull();
      expect(reuse.textContent).toContain("Use existing constituents");
      const summary = container.querySelector('[data-testid="constituent-upload-summary"]');
      expect(summary.textContent).toContain(`${{ nifty50: 50, banknifty: 12, sensex: 30 }[uploadType]} saved rows`);
      expect(summary.textContent).toContain("Last uploaded");
      await act(async () => {
        reuse.click();
        await Promise.resolve();
      });
      expect(api.post).toHaveBeenLastCalledWith(endpoint);
    }
  });

  it("fetches holiday data from NSE and keeps the manual fallback", async () => {
    api.get.mockResolvedValue({ data: {
      holidays: {
        uploaded_at: "2026-11-20T00:00:00Z",
        confirmed_at: null,
        row_count: 16,
        source_filename: "holiday.csv",
      },
    } });
    api.post.mockResolvedValue({ data: {
      refreshed_year: "2027",
      rows_saved: 18,
      row_count: 34,
      uploaded_at: "2026-11-27T06:00:00Z",
      source_filename: "NSE Download: Equity trading holidays (2027)",
    } });

    await act(async () => {
      root.render(<UploadModal open onOpenChange={jest.fn()} onUploaded={jest.fn()} />);
      await Promise.resolve();
    });

    await act(async () => {
      const select = container.querySelector('[data-testid="upload-type"]');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
      setter.call(select, "holidays");
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
    });

    const fetchButton = container.querySelector('[data-testid="upload-refresh-holidays"]');
    expect(fetchButton).not.toBeNull();

    await act(async () => {
      fetchButton.click();
      await Promise.resolve();
    });

    expect(api.post).toHaveBeenCalledWith("/admin/upload/holidays/refresh");
    expect(container.querySelector('[data-testid="upload-success"]').textContent).toContain("18 rows saved");
    expect(container.querySelector('[data-testid="upload-format-hint"]')).not.toBeNull();
  });
});
