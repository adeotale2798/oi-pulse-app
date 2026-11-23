import React, { act } from "react";
import { createRoot } from "react-dom/client";
import AdminLegalTermsEditor from "@/components/AdminLegalTermsEditor";
import { api } from "@/lib/api";
import { toast } from "sonner";

jest.mock("@/lib/api", () => ({
  api: { get: jest.fn(), put: jest.fn() },
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("react-router-dom", () => {
  const ReactModule = require("react");
  return {
    Link: ({ to, children, ...props }) => ReactModule.createElement("a", { href: to, ...props }, children),
    useParams: () => ({ document: "terms" }),
  };
});

describe("AdminLegalTermsEditor", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockResolvedValue({ data: { revision: "2026-11-23", content: null } });
    api.put.mockResolvedValue({ data: { revision: "2026-12-01-1", content: "Updated Terms", changed: true } });
    toast.error.mockReset();
    toast.success.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("does not publish the unchanged fallback and publishes edited content", async () => {
    await act(async () => {
      root.render(<AdminLegalTermsEditor />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const textarea = container.querySelector("textarea");
    const publish = container.querySelector("button");
    expect(textarea.value.length).toBeGreaterThan(100);
    expect(publish.disabled).toBe(true);

    const valueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      "value",
    ).set;
    await act(async () => {
      valueSetter.call(textarea, `${textarea.value}\n\nAdded paragraph.`);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(publish.disabled).toBe(false);

    await act(async () => {
      publish.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(api.put).toHaveBeenCalledWith(
      "/admin/legal/terms",
      { content: expect.stringContaining("Added paragraph.") },
    );
    expect(toast.success).toHaveBeenCalledWith("Terms published as 2026-12-01-1.");
  });
});
