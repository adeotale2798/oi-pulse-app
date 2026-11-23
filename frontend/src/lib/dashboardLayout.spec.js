import {
  getDeskQuickStartAudience,
  initialRightPanelOpen,
} from "@/lib/dashboardLayout";

describe("right panel responsive default", () => {
  it("opens by default only when there is room for both desk panels", () => {
    expect(initialRightPanelOpen(null, true)).toBe(true);
    expect(initialRightPanelOpen(null, false)).toBe(false);
  });

  it("preserves an explicitly saved panel preference at every viewport size", () => {
    expect(initialRightPanelOpen("1", false)).toBe(true);
    expect(initialRightPanelOpen("0", true)).toBe(false);
  });

  it("selects only the authenticated role and never enables the guide in demo mode", () => {
    expect(getDeskQuickStartAudience({ is_admin: true, is_member: true })).toBe("admin");
    expect(getDeskQuickStartAudience({ is_guest: true })).toBe("guest");
    expect(getDeskQuickStartAudience({ is_member: true })).toBe("member");
    expect(getDeskQuickStartAudience({ is_admin: true }, true)).toBeNull();
    expect(getDeskQuickStartAudience({})).toBeNull();
  });
});
