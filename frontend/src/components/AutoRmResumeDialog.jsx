import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const RESUME_BATCH_SIZE = 100;

function positionKey(position) {
  return JSON.stringify([
    String(position.tradingsymbol || "").toUpperCase(),
    String(position.product || ""),
  ]);
}

function formatPrice(value) {
  if (value == null || value === "") return null;
  const price = Number(value);
  return Number.isFinite(price) ? `₹${price.toFixed(2)}` : null;
}

export default function AutoRmResumeDialog({
  positions = [],
  autoRmEnabled = false,
  mode = "monitor",
  disabled = false,
  onResumeRequested,
}) {
  const allPausedPositions = useMemo(
    () => (Array.isArray(positions) ? positions : []).filter(
      (position) => position.status === "PAUSED_BY_USER",
    ),
    [positions],
  );
  const pausedPositions = useMemo(
    () => allPausedPositions.filter((position) => (
      String(position.tradingsymbol || "").trim()
      && String(position.product || "").trim()
    )),
    [allPausedPositions],
  );
  const invalidPausedCount = allPausedPositions.length - pausedPositions.length;
  const [open, setOpen] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [batchResults, setBatchResults] = useState([]);
  const [batchError, setBatchError] = useState("");
  const [progress, setProgress] = useState("");

  const selectedPositions = pausedPositions.filter((position) => (
    selectedKeys.has(positionKey(position))
  ));
  const allSelected = pausedPositions.length > 0
    && selectedPositions.length === pausedPositions.length;
  const requestedCount = batchResults.filter((item) => item.outcome === "REQUESTED").length;
  const alreadyRequestedCount = batchResults.filter(
    (item) => item.outcome === "ALREADY_REQUESTED",
  ).length;
  const failedCount = batchResults.filter(
    (item) => item.outcome === "FAILED" || item.outcome === "UNKNOWN",
  ).length;

  useEffect(() => {
    const availableKeys = new Set(pausedPositions.map(positionKey));
    setSelectedKeys((current) => {
      const next = new Set([...current].filter((key) => availableKeys.has(key)));
      return next.size === current.size ? current : next;
    });
    if (!allPausedPositions.length && !batchResults.length) setOpen(false);
  }, [allPausedPositions.length, batchResults.length, pausedPositions]);

  const togglePosition = (position, checked) => {
    const key = positionKey(position);
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const selectAll = (checked) => {
    setSelectedKeys(checked
      ? new Set(pausedPositions.map(positionKey))
      : new Set());
  };

  const submitResumeRequests = async () => {
    if (
      !selectedPositions.length
      || submitting
      || disabled
      || !autoRmEnabled
    ) return;

    const count = selectedPositions.length;
    const noun = count === 1 ? "position" : "positions";
    const confirmed = window.confirm(
      `Request Auto RM protection for ${count} selected ${noun}? Live mode may submit protective BUY stop orders when safety gates are ready. No positions will be closed.`,
    );
    if (!confirmed) return;

    setSubmitting(true);
    setBatchError("");
    setBatchResults([]);
    setProgress("");
    const results = [];
    let responseError = "";
    const batches = [];
    // Keep requests bounded while still allowing Select all across larger accounts.
    for (let index = 0; index < selectedPositions.length; index += RESUME_BATCH_SIZE) {
      batches.push(selectedPositions.slice(index, index + RESUME_BATCH_SIZE));
    }

    for (const [batchIndex, batch] of batches.entries()) {
      setProgress(`Submitting group ${batchIndex + 1} of ${batches.length}…`);
      try {
        const { data } = await api.post("/order-execution/auto-rm/resume-batch", {
          positions: batch.map(({ tradingsymbol, product }) => ({ tradingsymbol, product })),
          confirm_resume: true,
        });
        if (!Array.isArray(data?.results) || data.results.length !== batch.length) {
          throw new Error("Auto RM did not return a result for every selected position.");
        }
        results.push(...data.results);
        setBatchResults([...results]);
      } catch (requestError) {
        responseError = requestError?.response?.data?.detail
          || requestError?.message
          || "Could not confirm the resume request. Refresh status before retrying.";
        results.push(...batch.map((position) => ({
          tradingsymbol: position.tradingsymbol,
          product: position.product,
          outcome: "UNKNOWN",
          detail: "The request outcome is unconfirmed. Refresh status before retrying.",
        })));
        setBatchResults([...results]);
        setBatchError(responseError);
        break;
      }
    }

    setSelectedKeys(new Set());
    setProgress("");
    const finalRequestedCount = results.filter((item) => item.outcome === "REQUESTED").length;
    const finalAlreadyRequestedCount = results.filter(
      (item) => item.outcome === "ALREADY_REQUESTED",
    ).length;
    const finalFailedCount = results.filter(
      (item) => item.outcome === "FAILED" || item.outcome === "UNKNOWN",
    ).length;
    if (finalRequestedCount + finalAlreadyRequestedCount > 0) {
      toast.success(
        `${finalRequestedCount + finalAlreadyRequestedCount} Auto RM resume request(s) accepted`,
      );
    }
    if (finalFailedCount > 0) {
      toast.error(`${finalFailedCount} position(s) need review; see the result below`);
    }
    if (responseError && !finalFailedCount) {
      toast.error(responseError);
    }
    try {
      await onResumeRequested?.();
    } catch {
      setBatchError((current) => current || "Requests were sent, but status refresh failed. Refresh to verify each position.");
    } finally {
      setProgress("");
      setSubmitting(false);
    }
  };

  if (!allPausedPositions.length && !batchResults.length) return null;

  return (
    <>
      <section className={`flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${allPausedPositions.length > 0 ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-slate-50"}`}>
        <div className="min-w-0">
          <h4 className={`text-sm font-semibold ${allPausedPositions.length > 0 ? "text-amber-950" : "text-slate-800"}`}>
            {allPausedPositions.length > 0 ? "Paused protection" : "Resume request results"}
            {allPausedPositions.length > 0 && (
              <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs">{allPausedPositions.length}</span>
            )}
          </h4>
          <p className={`mt-1 text-xs leading-5 ${allPausedPositions.length > 0 ? "text-amber-900" : "text-slate-600"}`}>
            {allPausedPositions.length > 0
              ? "Choose the positions whose protective stop you want Auto RM to retry."
              : "Review the outcome of your last protection request."}
          </p>
          {invalidPausedCount > 0 && (
            <p className="mt-1 text-xs text-rose-800">
              {invalidPausedCount} paused position(s) are missing a symbol or product and cannot be resumed here.
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="auto-rm-open-resume-manager"
          disabled={disabled || (allPausedPositions.length > 0 && !autoRmEnabled)}
          onClick={() => setOpen(true)}
        >
          {allPausedPositions.length === 0
            ? "View results"
            : !autoRmEnabled
              ? "Turn on Auto RM first"
              : `Manage paused (${allPausedPositions.length})`}
        </Button>
      </section>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          data-testid="auto-rm-resume-manager"
          className="w-[calc(100vw-1rem)] max-w-xl max-h-[min(90dvh,calc(100dvh-1rem))] overflow-x-hidden overflow-y-auto overscroll-contain bg-white p-4 text-slate-900 sm:p-6"
        >
          <DialogHeader>
            <DialogTitle>Resume paused protection</DialogTitle>
            <DialogDescription>
              Select the broker-confirmed short positions Auto RM should retry. {mode === "live"
                ? "Live mode may submit BUY stop orders when the safety gates are ready."
                : "Monitor-only will not send broker orders; switching to Live may submit BUY stop orders when the safety gates are ready."} This action never closes positions. A request is not confirmation that a stop is active.
            </DialogDescription>
          </DialogHeader>

          {!autoRmEnabled && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Auto RM is off for this account. Turn it on and save before requesting protection.
            </p>
          )}

          {pausedPositions.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  data-testid="auto-rm-select-all-paused"
                  className="h-4 w-4 accent-emerald-700"
                  checked={allSelected}
                  onChange={(event) => selectAll(event.target.checked)}
                  disabled={disabled || submitting || !autoRmEnabled}
                />
                Select all {pausedPositions.length} selectable
              </label>
              <span className="text-xs text-slate-600" aria-live="polite">
                {selectedPositions.length} selected
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="auto-rm-clear-resume-selection"
                onClick={() => selectAll(false)}
                disabled={disabled || submitting || selectedPositions.length === 0}
              >
                Clear selection
              </Button>
            </div>
          )}

          {allPausedPositions.length > 0 ? (
            <ul className="max-h-[min(48dvh,28rem)] space-y-2 overflow-y-auto overscroll-contain pr-1">
            {allPausedPositions.map((position, index) => {
              const isSelectable = Boolean(
                String(position.tradingsymbol || "").trim()
                && String(position.product || "").trim(),
              );
              const key = isSelectable ? positionKey(position) : `unselectable-${index}`;
              const symbol = String(position.tradingsymbol || "").trim() || "Unknown instrument";
              const product = String(position.product || "").trim() || "Unknown product";
              const averagePrice = formatPrice(position.average_sell_price);
              const contractDetails = [
                position.strike != null && `${position.strike} ${position.option_type || ""}`.trim(),
                position.expiry,
              ].filter(Boolean).join(" · ");
              return (
                <li key={key}>
                  <label className="flex min-h-11 items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      aria-label={`Select ${symbol} ${product}`}
                      className="mt-1 h-4 w-4 shrink-0 accent-emerald-700"
                      checked={selectedKeys.has(key)}
                      onChange={(event) => togglePosition(position, event.target.checked)}
                      disabled={disabled || submitting || !autoRmEnabled || !isSelectable}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-all text-sm font-semibold text-slate-800">
                        {symbol}
                      </span>
                      {contractDetails && (
                        <span className="mt-0.5 block text-xs text-slate-500">{contractDetails}</span>
                      )}
                      <span className="mt-1 block text-xs leading-5 text-slate-600">
                        Net short {position.quantity} · {product}
                        {averagePrice && ` · avg sell ${averagePrice}`}
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-amber-800">
                        {position.error || "Protective stop was cancelled manually"}
                      </span>
                      {!isSelectable && (
                        <span className="mt-1 block text-xs text-rose-700">
                          Cannot resume: this position is missing its symbol or product.
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
            </ul>
          ) : (
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              No user-paused protections currently need action.
            </p>
          )}

          {batchError && (
            <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {batchError}
            </p>
          )}

          {progress && <p role="status" className="text-xs text-slate-600">{progress}</p>}

          {batchResults.length > 0 && (
            <section
              aria-label="Protection resume results"
              className="space-y-2 rounded-lg border border-slate-200 p-3"
            >
              <div
                role={failedCount > 0 ? "alert" : "status"}
                className="text-xs font-medium text-slate-800"
              >
                {requestedCount} request(s) queued · {alreadyRequestedCount} already queued · {failedCount} need review
              </div>
              <ul className="max-h-32 space-y-2 overflow-y-auto text-xs">
                {batchResults.map((item, index) => (
                  <li key={`${positionKey(item)}-${index}`} className="break-words border-t border-slate-100 pt-2 first:border-0 first:pt-0">
                    <strong>{item.tradingsymbol} · {item.product}</strong>
                    <span className="ml-1 text-slate-600">
                      {item.outcome === "REQUESTED"
                        ? "Resume request queued"
                        : item.outcome === "ALREADY_REQUESTED"
                          ? "Resume was already queued"
                          : item.outcome === "UNKNOWN"
                            ? "Request outcome unconfirmed"
                            : "Not queued"}
                    </span>
                    {item.detail && <span className="mt-0.5 block text-rose-700">{item.detail}</span>}
                  </li>
                ))}
              </ul>
              <p className="text-xs leading-5 text-slate-600">
                Verify each position shows Protected and the broker confirms an open stop before relying on it.
              </p>
            </section>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              Close
            </Button>
            <Button
              type="button"
              data-testid="auto-rm-resume-selected"
              onClick={submitResumeRequests}
              disabled={
                disabled
                || submitting
                || !autoRmEnabled
                || selectedPositions.length === 0
              }
            >
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {submitting
                ? `Requesting protection (${selectedPositions.length})…`
                : `Resume protection for ${selectedPositions.length} selected`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
