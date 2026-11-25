export function isPositiveAdrThreshold(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0;
}

export const ADR_DAILY_BUDGET_MESSAGE =
  "Twelve Data's daily app budget is reached. Requests resume after 00:00 UTC.";

export function getAdrPollFeedback(result) {
  if (result?.ok !== true) {
    if (result?.reason === "daily_budget_exhausted") {
      return { tone: "error", message: ADR_DAILY_BUDGET_MESSAGE };
    }
    return {
      tone: "error",
      message: `ADR poll failed: ${result?.reason || "unknown reason"}`,
    };
  }
  if (result.reason === "markets_closed") {
    return { tone: "message", message: "ADR poll skipped: US markets are closed." };
  }
  return {
    tone: "success",
    message: `ADR poll completed: ${Number(result.stored) || 0} stored, ${Number(result.failed) || 0} failed.`,
  };
}
