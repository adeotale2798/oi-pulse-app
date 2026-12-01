import React, { act } from "react";
import { createRoot } from "react-dom/client";
import {
  api,
  fetchJournalDay,
  fetchJournalMonth,
  fetchJournalYear,
  fetchJournalPeriod,
  syncJournal,
} from "@/lib/api";
import TradeJournalModal from "./TradeJournalModal";

jest.mock("@/lib/api", () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
  },
  fetchJournalMonth: jest.fn(),
  fetchJournalYear: jest.fn(),
  fetchJournalPeriod: jest.fn(),
  syncJournal: jest.fn(),
  fetchJournalDay: jest.fn(),
  saveJournalDay: jest.fn(),
  addJournalScreenshot: jest.fn(),
  deleteJournalScreenshot: jest.fn(),
}));

jest.mock("@/components/ui/dialog", () => {
  const React = require("react");
  const passthrough = ({ children, ...props }) => {
    delete props.open;
    delete props.onOpenChange;
    return React.createElement("div", props, children);
  };
  return {
    Dialog: passthrough,
    DialogContent: passthrough,
    DialogHeader: passthrough,
    DialogTitle: passthrough,
    DialogDescription: passthrough,
  };
});

jest.mock("@/components/ui/button", () => ({
  Button: ({ children, ...props }) => {
    delete props.size;
    delete props.variant;
    return <button {...props}>{children}</button>;
  },
}));

jest.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => <>{children}</>,
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
  },
}));

jest.mock("lucide-react", () => {
  const Icon = () => null;
  return {
    BookOpen: Icon,
    ChevronLeft: Icon,
    ChevronRight: Icon,
    FileText: Icon,
    ImagePlus: Icon,
    RefreshCw: Icon,
    Save: Icon,
    Trash2: Icon,
    Trophy: Icon,
  };
});

jest.mock("@/components/AdminDialogNavigation", () => () => null);
jest.mock("@/components/InfoTip", () => () => null);
jest.mock("@/components/DownloadTradesButton", () => () => null);
jest.mock("@/components/TradeCycleArchiveButton", () => ({ onArchiveLoaded }) => (
  <button
    type="button"
    data-testid="archive-import-fixture"
    onClick={() => onArchiveLoaded({
      name: "striklenz-cycle-archive-2026-06-12-to-2026-07-05.jsonl.gz",
      month: null,
      fromDate: "2026-06-12",
      toDate: "2026-07-05",
      count: 2,
      byDate: {
        "2026-06-12": {
          date: "2026-06-12",
          booked_pnl: 500,
          pnl_exited: 500,
          exited_count: 1,
          trade_count: 25,
          cycles: [{
            cycle_id: "local-cycle",
            status: "closed",
            exit_date: "2026-06-12",
            booked_pnl: 500,
            closed_quantity: 25,
            display_name: "NIFTY 24000 CE",
            index: "NIFTY",
            side: "CE",
            direction: "short",
            entry_time_ist: "09:30",
            exit_time_ist: "10:15",
            events: [{ kind: "exit" }],
            fills: [{ price: 100 }],
          }],
        },
        "2026-07-05": {
          date: "2026-07-05",
          booked_pnl: -80,
          pnl_exited: -80,
          exited_count: 1,
          trade_count: 5,
          cycles: [{
            cycle_id: "local-cycle-july",
            status: "closed",
            exit_date: "2026-07-05",
            booked_pnl: -80,
            closed_quantity: 5,
            display_name: "BANKNIFTY 52000 PE",
            index: "BANKNIFTY",
            side: "PE",
            direction: "short",
            entry_time_ist: "11:10",
            exit_time_ist: "11:40",
            events: [{ kind: "exit" }],
            fills: [{ price: 200 }],
          }],
        },
      },
    })}
  >
    Import test archive
  </button>
));

jest.mock("@/lib/holidays", () => ({
  holidayCellLabel: () => "",
  holidayShortName: () => "",
  isHoliday: () => null,
  isJournalSessionDayIST: () => true,
  isSpecialSessionIST: () => false,
  nextTradingDayIST: (day) => {
    const date = new Date(`${day}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  },
  previousTradingDayIST: (day) => {
    const date = new Date(`${day}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
  },
}));

jest.mock("@/lib/journalYearHeat", () => ({
  overlayMonthOnYearHeat: () => ({ month_nets: Array(12).fill(0), months: [] }),
}));

jest.mock("@/lib/universe", () => ({
  HEATMAP_IDS: ["NIFTY"],
  INDEX_SHORT: { NIFTY: "NIFTY" },
  DESK_IDS: ["NIFTY"],
}));

jest.mock("@/lib/journalSave", () => ({
  journalSavePayload: () => null,
  resolveJournalSaveDoc: () => null,
}));

jest.mock("@/lib/journalMoney", () => ({
  compactPnl: (value) => String(value),
  exactPnl: (value) => String(value),
  fmtInr: (value) => String(value),
}));

jest.mock("@/lib/journalPct", () => ({
  bookedPct: () => null,
  fmtBookedPct: (value) => String(value),
  madeAfterCharges: () => 0,
  weekEquity: () => ({ funds_base: null, booked_pct: null }),
}));

jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}));

describe("TradeJournalModal local archive calendar", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    global.IS_REACT_ACT_ENVIRONMENT = true;
    api.get.mockResolvedValue({ data: { trade_cycle_saving_enabled: true } });
    api.post.mockResolvedValue({ data: { trade_cycle_saving_enabled: true } });
    syncJournal.mockResolvedValue({
      ok: true,
      date: "2026-10-29",
      positions_count: 2,
      day: { date: "2026-10-29", booked_pnl: 125, legs: [] },
    });
    fetchJournalMonth.mockResolvedValue({
      today: "2026-10-07",
      days: [],
      stats: {},
      tags: [],
    });
    fetchJournalPeriod.mockResolvedValue({ stats: {} });
    fetchJournalYear.mockResolvedValue({ stats: {}, heatmap: {} });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it("saves the admin trade-cycle preference without changing saved daily journal P&L", async () => {
    api.post.mockResolvedValueOnce({ data: { trade_cycle_saving_enabled: false } });
    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} />,
    ));

    const toggle = container.querySelector('[data-testid="journal-trade-cycle-saving"]');
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(container.textContent).toContain("daily Journal P&L stay");
    expect(container.textContent).toContain("guest history is unchanged");

    await act(async () => toggle.click());

    expect(api.post).toHaveBeenCalledWith("/settings", {
      trade_cycle_saving_enabled: false,
    });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("shows imported cycle P&L in a separate calendar and never opens the saved-day editor", async () => {
    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} />,
    ));
    await act(async () => container.querySelector('[data-testid="archive-import-fixture"]').click());

    expect(container.querySelector('[data-testid="journal-local-archive-banner"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="journal-month-label"]').textContent).toBe("June 2026");
    expect(container.querySelector('[data-testid="journal-period-panel"]').textContent).not.toContain("Booked profit");

    await act(async () => container.querySelector('[data-testid="journal-cell-2026-06-12"]').click());
    expect(container.querySelector('[data-testid="journal-local-archive-day"]').textContent).toContain("NIFTY 24000 CE");
    expect(container.querySelector('[data-testid="journal-day-editor"]')).toBeNull();
    expect(fetchJournalDay).not.toHaveBeenCalled();

    await act(async () => container.querySelector('[data-testid="journal-next-month"]').click());
    expect(container.querySelector('[data-testid="journal-month-label"]').textContent).toBe("July 2026");
    await act(async () => container.querySelector('[data-testid="journal-cell-2026-07-05"]').click());
    expect(container.querySelector('[data-testid="journal-local-archive-day"]').textContent).toContain("BANKNIFTY 52000 PE");
    expect(fetchJournalDay).not.toHaveBeenCalled();
  });

  it("clears the imported data and returns to the saved journal calendar", async () => {
    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} />,
    ));
    await act(async () => container.querySelector('[data-testid="archive-import-fixture"]').click());
    await act(async () => container.querySelector('[data-testid="journal-clear-local-archive"]').click());

    expect(container.querySelector('[data-testid="journal-local-archive-banner"]')).toBeNull();
    expect(container.querySelector('[data-testid="journal-month-label"]').textContent).toBeTruthy();
  });

  it("refreshes saved month and period data while the journal is open", async () => {
    jest.useFakeTimers();
    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} refreshIntervalMs={2000} />,
    ));

    expect(fetchJournalMonth).toHaveBeenCalledTimes(1);
    expect(fetchJournalPeriod).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(2000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchJournalMonth).toHaveBeenCalledTimes(2);
    expect(fetchJournalPeriod).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="journal-refresh-status"]').textContent).toContain("Journal refreshed");
  });

  it("syncs the reporting dates and totals range with the selected calendar month", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-01T10:00:00+05:30"));
    fetchJournalPeriod.mockImplementation(async (from, to, index) => ({
      from,
      to,
      index,
      indices: [],
      stats: { booked_pnl: from === "2026-11-01" ? 110 : 120 },
    }));

    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} />,
    ));

    expect(container.querySelector('[data-testid="journal-period-from"]').value).toBe("2026-12-01");
    expect(container.querySelector('[data-testid="journal-period-to"]').value).toBe("2026-12-01");

    await act(async () => container.querySelector('[data-testid="journal-prev-month"]').click());

    expect(container.querySelector('[data-testid="journal-month-label"]').textContent).toBe("November 2026");
    expect(container.querySelector('[data-testid="journal-period-from"]').value).toBe("2026-11-01");
    expect(container.querySelector('[data-testid="journal-period-to"]').value).toBe("2026-11-30");
    expect(fetchJournalPeriod).toHaveBeenLastCalledWith("2026-11-01", "2026-11-30", "ALL");

    await act(async () => container.querySelector('[data-testid="journal-next-month"]').click());

    expect(container.querySelector('[data-testid="journal-month-label"]').textContent).toBe("December 2026");
    expect(container.querySelector('[data-testid="journal-period-from"]').value).toBe("2026-12-01");
    expect(container.querySelector('[data-testid="journal-period-to"]').value).toBe("2026-12-01");
    expect(fetchJournalPeriod).toHaveBeenLastCalledWith("2026-12-01", "2026-12-01", "ALL");
  });

  it("syncs the reporting range when a month is opened from the year heatmap", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-01T10:00:00+05:30"));

    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} />,
    ));
    await act(async () => container.querySelector('[data-testid="journal-year-tab"]').click());
    await act(async () => {
      container.querySelector('[data-testid="journal-year-heatmap"] button').click();
    });
    await act(async () => {
      container.querySelector('[title="Open Oct on Calendar"]').click();
    });

    expect(container.querySelector('[data-testid="journal-month-label"]').textContent).toBe("October 2025");
    expect(container.querySelector('[data-testid="journal-period-from"]').value).toBe("2025-10-01");
    expect(container.querySelector('[data-testid="journal-period-to"]').value).toBe("2025-10-31");
    expect(fetchJournalPeriod).toHaveBeenLastCalledWith("2025-10-01", "2025-10-31", "ALL");
  });

  it("syncs the reporting range when day navigation crosses into another month", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-01T10:00:00+05:30"));
    fetchJournalDay.mockImplementation(async (date) => ({ date, legs: [] }));

    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} />,
    ));
    await act(async () => container.querySelector('[data-testid="journal-cell-2026-12-01"]').click());
    await act(async () => container.querySelector('[data-testid="journal-prev-day"]').click());
    await act(async () => container.querySelector('[data-testid="journal-focus-date"]').click());

    expect(container.querySelector('[data-testid="journal-month-label"]').textContent).toBe("November 2026");
    expect(container.querySelector('[data-testid="journal-period-from"]').value).toBe("2026-11-01");
    expect(container.querySelector('[data-testid="journal-period-to"]').value).toBe("2026-11-30");
    expect(fetchJournalPeriod).toHaveBeenLastCalledWith("2026-11-01", "2026-11-30", "ALL");
    expect(fetchJournalDay).toHaveBeenLastCalledWith("2026-11-30");
  });

  it("shows enabled and period-traded instruments as journal filters", async () => {
    fetchJournalPeriod
      .mockResolvedValueOnce({
        from: "2026-10-01",
        to: "2026-10-29",
        indices: ["NIFTY", "GOLD", "TATAMOTORS"],
        stats: {
          indices: ["NIFTY", "GOLD", "TATAMOTORS"],
          trade_counts_available: true,
        },
      })
      .mockResolvedValueOnce({
        from: "2026-10-01",
        to: "2026-10-29",
        indices: ["NIFTY", "GOLD", "TATAMOTORS"],
        stats: {
          indices: ["NIFTY", "GOLD", "TATAMOTORS"],
          charges_are_all_indices: true,
          booked_after_charges: null,
          booked_pct: null,
          trade_counts_available: false,
        },
      });

    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} />,
    ));

    expect(container.querySelector('[data-testid="journal-period-index-NIFTY"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="journal-period-index-GOLD"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="journal-period-index-TATAMOTORS"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="journal-period-index-BANKNIFTY"]')).toBeNull();

    await act(async () => container.querySelector('[data-testid="journal-period-index-TATAMOTORS"]').click());
    expect(container.textContent).toContain("Instrument % after charges unavailable");
    expect(container.textContent).toContain("Whole-book charges cannot be allocated by instrument");
    expect(container.textContent).toContain("Trade counts unavailable for aggregate-only records");
  });

  it("manually syncs the broker book and charges before refreshing journal views", async () => {
    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} />,
    ));

    await act(async () => container.querySelector('[data-testid="journal-sync"]').click());

    expect(syncJournal).toHaveBeenCalledTimes(1);
    expect(fetchJournalMonth).toHaveBeenCalledTimes(2);
    expect(fetchJournalYear).toHaveBeenCalledTimes(2);
    expect(fetchJournalPeriod).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="journal-refresh-status"]').textContent).toContain("Journal refreshed");
  });

  it("refreshes selected current-day P&L without replacing notes being edited", async () => {
    jest.useFakeTimers();
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const today = `${parts.find((part) => part.type === "year").value}-${parts.find((part) => part.type === "month").value}-${parts.find((part) => part.type === "day").value}`;
    fetchJournalMonth.mockResolvedValue({
      today,
      days: [{ date: today, booked_pnl: 100, pnl_exited: 100, exited_count: 1, trade_count: 1 }],
      stats: {},
      tags: [],
    });
    fetchJournalDay
      .mockResolvedValueOnce({
        date: today,
        booked_pnl: 100,
        pnl_exited: 100,
        notes: "Saved note",
        legs: [],
      })
      .mockResolvedValue({
        date: today,
        booked_pnl: 250,
        pnl_exited: 250,
        notes: "Server note",
        legs: [],
      });

    await act(async () => root.render(
      <TradeJournalModal open onOpenChange={() => {}} refreshIntervalMs={2000} />,
    ));
    await act(async () => {
      container.querySelector(`[data-testid="journal-cell-${today}"]`).click();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="journal-notes"]').value).toBe("Saved note");
    expect(container.textContent).toContain("Booked 100");

    await act(async () => {
      jest.advanceTimersByTime(2000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchJournalDay).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="journal-notes"]').value).toBe("Saved note");
    expect(container.textContent).toContain("Booked 250");
  });
});
