import React, { act } from "react";
import { createRoot } from "react-dom/client";
import DeskQuickStart from "@/components/DeskQuickStart";

describe("role-aware desk quick start", () => {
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

  it("does not render the Admin quick start", async () => {
    await act(async () => {
      root.render(<DeskQuickStart audience="admin" />);
    });

    expect(container.querySelector("[data-testid='desk-quick-start']")).toBeNull();
  });

  it("keeps guest guidance separate from publisher OI and offers only entitled Positions", async () => {
    const onOpenPositions = jest.fn();
    await act(async () => {
      root.render(
        <DeskQuickStart
          audience="guest"
          canOpenPositions
          onOpenPositions={onOpenPositions}
        />,
      );
    });

    expect(container.textContent).toContain("GUEST DESK");
    expect(container.textContent).toContain("publisher feed");
    expect(container.textContent).toContain("your own book");
    expect(container.querySelector("button")?.textContent).toContain("Dismiss");
    const openPositions = [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "Open Positions");
    expect(openPositions).toBeDefined();
    await act(async () => openPositions.click());
    expect(onOpenPositions).toHaveBeenCalledTimes(1);
    expect(container.querySelector("button")?.textContent).toContain("Dismiss");
  });

  it("omits Positions action when the user's access does not allow it", async () => {
    await act(async () => {
      root.render(<DeskQuickStart audience="member" canOpenPositions={false} />);
    });

    expect(container.textContent).toContain("MEMBER DESK");
    expect(container.textContent).toContain("private to your member account");
    expect(container.textContent).not.toContain("Open Positions");
  });

  it("persists dismissal per role without sharing it with another role", async () => {
    await act(async () => root.render(<DeskQuickStart audience="guest" />));
    await act(async () => {
      container.querySelector("[data-testid='desk-quick-start-dismiss']").click();
    });

    expect(window.localStorage.getItem("oiDeskQuickStartDismissed:v1:guest")).toBe("1");
    expect(container.querySelector("[data-testid='desk-quick-start']")).toBeNull();

    await act(async () => root.render(<DeskQuickStart key="member" audience="member" />));
    expect(container.querySelector("[data-testid='desk-quick-start']")).not.toBeNull();
  });
});
