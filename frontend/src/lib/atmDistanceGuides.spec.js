import {
  buildAtmDistanceGuides,
  isValidAtmDistanceGuideInterval,
} from "./atmDistanceGuides";

describe("ATM distance guides", () => {
  it("maps signed percentage targets to visible strikes on both sides of ATM", () => {
    const strikes = Array.from({ length: 41 }, (_, index) => 9800 + index * 10);
    const guides = buildAtmDistanceGuides({ atm: 10000, strikes, intervalPct: 0.5 });

    expect(guides).toEqual([
      { strike: 9950, direction: -1, distancePct: 0.5, label: "-0.5%" },
      { strike: 10050, direction: 1, distancePct: 0.5, label: "+0.5%" },
      { strike: 9900, direction: -1, distancePct: 1, label: "-1%" },
      { strike: 10100, direction: 1, distancePct: 1, label: "+1%" },
      { strike: 9850, direction: -1, distancePct: 1.5, label: "-1.5%" },
      { strike: 10150, direction: 1, distancePct: 1.5, label: "+1.5%" },
      { strike: 9800, direction: -1, distancePct: 2, label: "-2%" },
      { strike: 10200, direction: 1, distancePct: 2, label: "+2%" },
    ]);
  });

  it("clips out-of-range targets and avoids duplicate lines on coarse strike grids", () => {
    const guides = buildAtmDistanceGuides({
      atm: 10000,
      strikes: [9950, 10000, 10050],
      intervalPct: 0.5,
    });

    expect(guides).toEqual([
      { strike: 9950, direction: -1, distancePct: 0.5, label: "-0.5%" },
      { strike: 10050, direction: 1, distancePct: 0.5, label: "+0.5%" },
    ]);
  });

  it("extends guides through the full visible range, including 2.5% and 3%", () => {
    const strikes = Array.from({ length: 61 }, (_, index) => 9700 + index * 10);
    const guides = buildAtmDistanceGuides({ atm: 10000, strikes, intervalPct: 0.5 });

    expect(guides).toHaveLength(12);
    expect(guides.slice(-4).map((guide) => guide.label)).toEqual([
      "-2.5%", "+2.5%", "-3%", "+3%",
    ]);
    expect(guides.find((guide) => guide.label === "+3%").strike).toBe(10300);
  });

  it("snaps a final near-edge interval to the chart boundary", () => {
    const strikes = Array.from({ length: 51 }, (_, index) => 81300 + index * 100);
    const guides = buildAtmDistanceGuides({
      atm: 83800,
      strikes,
      intervalPct: 0.5,
    });

    expect(guides.some((guide) => guide.label === "-3%" && guide.strike === 81300)).toBe(true);
    expect(guides.some((guide) => guide.label === "+3%" && guide.strike === 86300)).toBe(true);
  });

  it("accepts only quarter-percent intervals from 0.25% through 2%", () => {
    expect(isValidAtmDistanceGuideInterval(0.5)).toBe(true);
    expect(isValidAtmDistanceGuideInterval(0.75)).toBe(true);
    expect(isValidAtmDistanceGuideInterval(0.3)).toBe(false);
    expect(isValidAtmDistanceGuideInterval(2.25)).toBe(false);
    expect(buildAtmDistanceGuides({ atm: 10000, strikes: [9900, 10000, 10100], intervalPct: 0 })).toEqual([]);
  });
});
