// Keep both resizable panels useful by default only when the viewport can support them.
export const RIGHT_PANEL_WIDE_VIEWPORT_QUERY = "(min-width: 1280px)";

export function initialRightPanelOpen(savedValue, isWideViewport) {
  if (savedValue === "1") return true;
  if (savedValue === "0") return false;
  return isWideViewport === true;
}

export function getDeskQuickStartAudience(authState, demoMode = false) {
  if (demoMode) return null;
  if (authState?.is_admin) return "admin";
  if (authState?.is_member) return "member";
  if (authState?.is_guest) return "guest";
  return null;
}
