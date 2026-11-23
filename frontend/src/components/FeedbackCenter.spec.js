import React, { act } from "react";
import { createRoot } from "react-dom/client";
import FeedbackCenter from "@/components/FeedbackCenter";
import { api } from "@/lib/api";
import { toast } from "sonner";

jest.mock("@/lib/api", () => ({
  api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() },
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("react-router-dom", () => {
  const ReactModule = require("react");
  return {
    Link: ({ to, children, ...props }) => ReactModule.createElement("a", { href: to, ...props }, children),
  };
});

describe("FeedbackCenter", () => {
  let container;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.get.mockResolvedValue({ data: { items: [] } });
    api.post.mockResolvedValue({ data: {} });
    api.patch.mockResolvedValue({ data: {} });
    toast.error.mockReset();
    toast.success.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("submits a user's feedback through the authenticated multipart API", async () => {
    await act(async () => {
      root.render(<FeedbackCenter />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const textarea = container.querySelector("textarea");
    const valueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      "value",
    ).set;
    await act(async () => {
      valueSetter.call(textarea, "The expiry label is unclear.");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector("form").dispatchEvent(new Event("submit", {
        bubbles: true,
        cancelable: true,
      }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(api.post).toHaveBeenCalledWith(
      "/feedback",
      expect.any(FormData),
    );
    expect(api.post.mock.calls[0][1].get("category")).toBe("bug");
    expect(api.post.mock.calls[0][1].get("platform")).toBe("web");
    expect(api.post.mock.calls[0][1].get("description")).toBe("The expiry label is unclear.");
    expect(toast.success).toHaveBeenCalledWith(
      "Thank you. Your feedback was sent to the StrikLenz team.",
    );
  });

  it("prefills the account email and submits category-card and star selections", async () => {
    api.get.mockResolvedValue({
      data: { items: [], account_email: "asha@example.test" },
    });

    await act(async () => {
      root.render(<FeedbackCenter />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const email = container.querySelector('input[type="email"]');
    expect(email.value).toBe("asha@example.test");
    const textarea = container.querySelector("textarea");
    const valueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      "value",
    ).set;
    const emailSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set;
    await act(async () => {
      container.querySelector('button[aria-label="Suggest a feature"]').click();
      container.querySelector('input[type="radio"][value="4"]').click();
      emailSetter.call(email, "follow-up@example.test");
      email.dispatchEvent(new Event("input", { bubbles: true }));
      email.dispatchEvent(new Event("change", { bubbles: true }));
      valueSetter.call(textarea, "A custom market view would help.");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector("form").dispatchEvent(new Event("submit", {
        bubbles: true,
        cancelable: true,
      }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const body = api.post.mock.calls[0][1];
    expect(body.get("category")).toBe("feature_request");
    expect(body.get("rating")).toBe("4");
    expect(body.get("contact_email")).toBe("follow-up@example.test");
  });
});
