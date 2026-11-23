jest.mock("@/lib/holidays", () => ({
  upcomingHolidays: () => [],
  todayIST: () => "2026-11-25",
  daysBetweenIST: () => 0,
  isTradingDayIST: () => true,
  isFullHolidayIST: () => false,
}));

import { carryVerdict } from "./overnightBrief";
import { sellerCarryAdvice } from "./carryFocus";

describe("carry verdict data sufficiency", () => {
  it("does not describe an overnight hold as sized when session OI is missing", () => {
    const verdict = carryVerdict({ weekday: 2 });

    expect(verdict.band).toBe("CHECK_DATA");
    expect(verdict.advice).toMatch(/OI evidence is missing or incomplete/i);
    expect(verdict.notes).toContain("Session OI evidence is missing or incomplete for enabled indices");
    expect(sellerCarryAdvice({ band: verdict.band, isAdmin: true })).toMatch(/verify current data/i);
  });

  it("retains a cautious event verdict while identifying missing OI evidence", () => {
    const verdict = carryVerdict({
      weekday: 2,
      events: [{ impact: "critical" }],
    });

    expect(verdict.band).toBe("REDUCE");
    expect(verdict.advice).toMatch(/OI evidence is missing or incomplete/i);
  });

  it("requires session OI evidence for every enabled index", () => {
    const verdict = carryVerdict({
      weekday: 2,
      biases: [{ bullish: true, pct: 20 }, null],
    });

    expect(verdict.band).toBe("CHECK_DATA");
    expect(verdict.advice).toMatch(/enabled indices/i);
  });

  it("keeps the existing carry band when valid session OI evidence exists", () => {
    const verdict = carryVerdict({
      weekday: 2,
      biases: [{ bullish: true, pct: 20 }],
    });

    expect(verdict.band).toBe("CARRY_OK");
    expect(verdict.advice).toMatch(/Session OI and calendar look carry-able/i);
  });
});
