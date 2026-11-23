import {
  annotateExpiries,
  expiryTag,
  isMonthlyExpiry,
  lastWeekdayOfMonthUtc,
  monthlyExpiryDateUtc,
  monthlyExpiryWeekdayJs,
} from "./expiryKind.js";

describe("expiry kind helpers", () => {
  it("uses the expected exchange weekday for each index family", () => {
    expect(monthlyExpiryWeekdayJs("NIFTY BANK")).toBe(2);
    expect(monthlyExpiryWeekdayJs("SENSEX")).toBe(4);
    expect(monthlyExpiryWeekdayJs("BANKEX")).toBe(4);
    expect(monthlyExpiryWeekdayJs("MCX")).toBe(4);
  });

  it("finds monthly dates and rolls a holiday-adjusted expiry back to a session", () => {
    expect(lastWeekdayOfMonthUtc(2026, 8, 2)).toBe("2026-08-25");
    expect(monthlyExpiryDateUtc(2026, 11, "NIFTY")).toBe("2026-11-23");
    expect(monthlyExpiryDateUtc(2026, 8, "SENSEX")).toBe("2026-08-27");
    expect(isMonthlyExpiry("2026-08-25", "NIFTY")).toBe(true);
    expect(isMonthlyExpiry("2026-08-27", "NIFTY")).toBe(false);
    expect(expiryTag("2026-08-25", "NIFTY")).toBe("M");
    expect(expiryTag("invalid", "NIFTY")).toBe("W");
  });

  it("annotates valid and malformed expiry values and supports an empty list", () => {
    const result = annotateExpiries(
      ["2026-08-25", "2026-09-01", "invalid", ""],
      "NIFTY",
      "2026-08-25",
    );

    expect(result).toHaveLength(3);
    expect(result[0]).toMatchObject({
      date: "2026-08-25",
      tag: "M",
      type: "monthly",
      days_to_expiry: 0,
      label: expect.stringMatching(/Aug/),
    });
    expect(result[1].days_to_expiry).toBe(7);
    expect(result[2]).toMatchObject({
      date: "invalid",
      tag: "W",
      days_to_expiry: null,
      label: "invalid",
    });
    expect(annotateExpiries(null, "NIFTY", "invalid")).toEqual([]);
    expect(annotateExpiries(["2026-08-25"])[0].days_to_expiry).toEqual(expect.any(Number));
  });
});
