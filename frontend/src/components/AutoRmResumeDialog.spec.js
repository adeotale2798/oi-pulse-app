import React, { act } from "react";
import { createRoot } from "react-dom/client";
import AutoRmResumeDialog from "./AutoRmResumeDialog";
import { api } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  api: { post: jest.fn() },
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

describe("AutoRmResumeDialog", () => {
  let container;
  let root;
  let originalConfirm;

  const positions = [
    {
      tradingsymbol: "NIFTY-26NOV-24000-PE",
      product: "NRML",
      quantity: 390,
      strike: 24000,
      option_type: "PE",
      expiry: "2026-11-26",
      average_sell_price: 19.67,
      status: "PAUSED_BY_USER",
      error: "Protective stop was cancelled manually",
    },
    {
      tradingsymbol: "SENSEX-26NOV-83000-CE",
      product: "NRML",
      quantity: 20,
      strike: 83000,
      option_type: "CE",
      expiry: "2026-11-26",
      average_sell_price: 45.25,
      status: "PAUSED_BY_USER",
      error: "Protective stop was cancelled manually",
    },
  ];

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    originalConfirm = window.confirm;
    window.confirm = jest.fn(() => true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    api.post.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.confirm = originalConfirm;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  async function renderDialog(onResumeRequested = jest.fn(), rows = positions) {
    await act(async () => {
      root.render(
        <AutoRmResumeDialog
          positions={rows}
          autoRmEnabled
          mode="live"
          onResumeRequested={onResumeRequested}
        />,
      );
    });
    await act(async () => {
      container.querySelector('[data-testid="auto-rm-open-resume-manager"]').click();
    });
    return onResumeRequested;
  }

  it("submits only the paused positions selected by the user", async () => {
    api.post.mockResolvedValue({ data: { results: [{
      tradingsymbol: positions[0].tradingsymbol,
      product: positions[0].product,
      outcome: "REQUESTED",
      status: "REARM_REQUESTED",
    }] } });
    const onResumeRequested = await renderDialog();

    await act(async () => {
      document.body.querySelector(`[aria-label="Select ${positions[0].tradingsymbol} NRML"]`).click();
    });
    expect(document.body.querySelector('[data-testid="auto-rm-resume-selected"]').textContent)
      .toContain("1 selected");

    await act(async () => {
      document.body.querySelector('[data-testid="auto-rm-resume-selected"]').click();
    });

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("1 selected position"));
    expect(api.post).toHaveBeenCalledWith("/order-execution/auto-rm/resume-batch", {
      positions: [{
        tradingsymbol: positions[0].tradingsymbol,
        product: positions[0].product,
      }],
      confirm_resume: true,
    });
    expect(document.body.textContent).toContain("Resume request queued");
    expect(onResumeRequested).toHaveBeenCalledTimes(1);
  });

  it("selects all paused positions and reports per-position failures", async () => {
    api.post.mockResolvedValue({ data: { results: [
      {
        tradingsymbol: positions[0].tradingsymbol,
        product: positions[0].product,
        outcome: "REQUESTED",
        status: "REARM_REQUESTED",
      },
      {
        tradingsymbol: positions[1].tradingsymbol,
        product: positions[1].product,
        outcome: "FAILED",
        detail: "No user-paused protection exists for this position",
      },
    ] } });
    await renderDialog();

    await act(async () => {
      document.body.querySelector('[data-testid="auto-rm-select-all-paused"]').click();
    });
    expect(document.body.querySelector('[data-testid="auto-rm-resume-selected"]').textContent)
      .toContain("2 selected");

    await act(async () => {
      document.body.querySelector('[data-testid="auto-rm-resume-selected"]').click();
    });

    expect(api.post).toHaveBeenCalledWith("/order-execution/auto-rm/resume-batch", {
      positions: positions.map(({ tradingsymbol, product }) => ({ tradingsymbol, product })),
      confirm_resume: true,
    });
    expect(document.body.querySelector('[role="alert"]').textContent)
      .toContain("1 request(s) queued");
    expect(document.body.textContent).toContain("No user-paused protection exists");
    expect(document.body.textContent).toContain("Verify each position shows Protected");
  });

  it("shows paused positions with incomplete identifiers and disables their selection", async () => {
    const incompletePositions = [
      ...positions,
      {
        product: "NRML",
        quantity: 5,
        status: "PAUSED_BY_USER",
      },
      {
        tradingsymbol: "BANKNIFTY-TEST-PE",
        quantity: 10,
        status: "PAUSED_BY_USER",
      },
    ];
    await renderDialog(jest.fn(), incompletePositions);

    expect(document.body.querySelector('[data-testid="auto-rm-open-resume-manager"]').textContent)
      .toContain("Manage paused (4)");
    expect(document.body.textContent)
      .toContain("2 paused position(s) are missing a symbol or product");
    expect(document.body.textContent).toContain("Unknown instrument");
    expect(document.body.textContent).toContain("Unknown product");

    const invalidCheckboxes = [
      document.body.querySelector('[aria-label="Select Unknown instrument NRML"]'),
      document.body.querySelector('[aria-label="Select BANKNIFTY-TEST-PE Unknown product"]'),
    ];
    expect(invalidCheckboxes.every((checkbox) => checkbox.disabled)).toBe(true);

    await act(async () => {
      document.body.querySelector('[data-testid="auto-rm-select-all-paused"]').click();
    });
    expect(document.body.querySelector('[data-testid="auto-rm-select-all-paused"]').closest("label").textContent)
      .toContain("Select all 2 selectable");
    expect(document.body.querySelector('[data-testid="auto-rm-resume-selected"]').textContent)
      .toContain("2 selected");
  });

  it("submits Select all in bounded groups without dropping positions", async () => {
    const manyPositions = Array.from({ length: 101 }, (_, index) => ({
      tradingsymbol: `NIFTY-TEST-${index}`,
      product: "NRML",
      quantity: 1,
      status: "PAUSED_BY_USER",
    }));
    api.post.mockImplementation(async (_path, payload) => ({
      data: {
        results: payload.positions.map((position) => ({
          ...position,
          outcome: "REQUESTED",
          status: "REARM_REQUESTED",
        })),
      },
    }));
    await renderDialog(jest.fn(), manyPositions);

    await act(async () => {
      document.body.querySelector('[data-testid="auto-rm-select-all-paused"]').click();
    });
    await act(async () => {
      document.body.querySelector('[data-testid="auto-rm-resume-selected"]').click();
    });

    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post.mock.calls[0][1].positions).toHaveLength(100);
    expect(api.post.mock.calls[1][1].positions).toHaveLength(1);
    expect(document.body.textContent).toContain("101 request(s) queued");
  });

  it("does not submit when the explicit confirmation is declined", async () => {
    window.confirm.mockReturnValue(false);
    await renderDialog();
    await act(async () => {
      document.body.querySelector(`[aria-label="Select ${positions[0].tradingsymbol} NRML"]`).click();
      document.body.querySelector('[data-testid="auto-rm-resume-selected"]').click();
    });

    expect(api.post).not.toHaveBeenCalled();
  });
});
