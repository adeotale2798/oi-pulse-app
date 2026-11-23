import React, { act } from "react";
import { createRoot } from "react-dom/client";
import EntryTermsGate, { ENTRY_TERMS_REVISION } from "@/components/EntryTermsGate";

jest.mock("react-router-dom", () => {
  const ReactModule = require("react");
  return {
    Link: ({ to, children, ...props }) => ReactModule.createElement("a", { href: to, ...props }, children),
  };
});

jest.mock("@/lib/api", () => ({
  api: { post: jest.fn(() => Promise.resolve({ data: { ok: true } })) },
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
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  it("blocks the desk until the checkbox and accept action are used", async () => {
    await act(async () => {
      root.render(<EntryTermsGate><div data-testid="desk">Desk</div></EntryTermsGate>);
      await Promise.resolve();
    });

    expect(container.querySelector("[role='dialog']")).not.toBeNull();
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
  });

  it("does not render a repeat gate for the accepted revision", async () => {
    window.localStorage.setItem("oi_entry_terms_acceptance", ENTRY_TERMS_REVISION);

    await act(async () => {
      root.render(<EntryTermsGate><div data-testid="desk">Desk</div></EntryTermsGate>);
      await Promise.resolve();
    });

    expect(container.querySelector("[role='dialog']")).toBeNull();
    expect(container.querySelector("[data-testid='desk']")).not.toBeNull();
  });
});
