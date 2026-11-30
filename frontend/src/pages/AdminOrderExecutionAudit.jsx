import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, AlertTriangle, ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Clock3, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { buildExecutionAuditRows } from "@/lib/orderExecutionAudit";
import { Button } from "@/components/ui/button";

const IST = "Asia/Kolkata";

function todayIstDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function shiftIstDate(dateText, amount) {
  const [year, month, day] = String(dateText || "").split("-").map(Number);
  if (!year || !month || !day) return dateText;
  const shifted = new Date(Date.UTC(year, month - 1, day + amount));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

function formatTime(value) {
  if (!value) return "—";
  const text = String(value);
  const withTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)
    ? text
    : `${text.replace(" ", "T")}+05:30`;
  const parsed = new Date(withTimezone);
  if (Number.isNaN(parsed.getTime())) return text;
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(parsed).replace(/\b(am|pm)\b/i, (period) => period.toUpperCase());
  return `${formatted} IST`;
}

function millisecondsUntilNextIstMidnight(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type) => Number(parts.find((item) => item.type === type)?.value);
  // Calculate the boundary in UTC so the browser's local timezone cannot shift IST midnight.
  const nextMidnightUtc = Date.UTC(part("year"), part("month") - 1, part("day") + 1) - (330 * 60 * 1000);
  return Math.max(nextMidnightUtc - now.getTime() + 1000, 1000);
}

function statusClass(status) {
  const normalized = String(status || "").toUpperCase();
  if (["FILLED", "COMPLETE", "PROTECTED", "ACTIVE", "PASS"].includes(normalized)) {
    return "border-emerald-200 bg-emerald-50 text-emerald-800";
  }
  if (["FAILED", "DEGRADED", "REJECTED"].includes(normalized) || normalized.includes("FAIL")) {
    return "border-rose-200 bg-rose-50 text-rose-800";
  }
  if (["SKIPPED", "DEFERRED"].includes(normalized)
    || normalized.includes("UNCONFIRMED")
    || normalized.includes("UNAVAILABLE")) {
    return "border-amber-200 bg-amber-50 text-amber-900";
  }
  if (normalized.includes("PARTIAL") || normalized === "OPEN" || normalized.includes("PENDING")) {
    return "border-sky-200 bg-sky-50 text-sky-800";
  }
  return "border-slate-200 bg-slate-50 text-slate-700";
}

function Quantity({ value }) {
  return value == null ? "—" : Number(value).toLocaleString("en-IN");
}

function needsAttention(row) {
  return [row.applicationStatus, row.brokerStatus].some((status) =>
    /FAIL|DEGRAD|REJECT|UNCONFIRM|UNAVAIL|UNKNOWN|PARTIAL/i.test(String(status || "")),
  );
}

function CheckEvidence({ checks, applicationStatus }) {
  if (!checks?.length) return null;
  return (
    <ul className="mt-1 space-y-0.5">
      {checks.map((check, index) => {
        const result = check.result
          || (check.passed
            ? "PASS"
            : String(applicationStatus).toUpperCase() === "SKIPPED"
              ? "NOT MET"
              : "FAIL");
        const resultClass = result === "PASS"
          ? "text-emerald-700"
          : result === "FAIL"
            ? "text-rose-700"
            : result === "NOT MET"
              ? "text-amber-800"
              : "text-slate-600";
        return (
          <li key={`${check.name}-${index}`} className={resultClass}>
            {String(check.name || "check").replace(/_/g, " ")}: {result}
            {check.detail != null && ` · ${String(check.detail)}`}
          </li>
        );
      })}
    </ul>
  );
}

function AuditCard({ row }) {
  const hasEvidence = row.applicationStatus
    || row.cancellationStatus
    || row.rawBrokerStatus
    || row.attemptCount != null
    || row.checks.length > 0;
  return (
    <article className="min-w-0 rounded-lg border border-slate-200 bg-white p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold text-slate-900">{row.feature}</div>
          <div className="mt-0.5 text-xs text-slate-500">{row.action}</div>
          <time className="mt-2 block text-xs text-slate-500">{formatTime(row.recordedAt)}</time>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-bold ${statusClass(row.brokerStatus)}`}>
          {row.brokerStatus}
        </span>
      </header>
      <div className="mt-4 grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-4">
        <div className="min-w-0">
          <span className="text-slate-500">Instrument</span>
          <div className="break-all font-medium text-slate-900">{row.symbol || "—"}</div>
        </div>
        <div className="min-w-0"><span className="text-slate-500">Side</span><div className="font-medium text-slate-900">{row.side || "—"}</div></div>
        <div className="col-span-2 min-w-0 sm:col-span-2">
          <span className="text-slate-500">Broker order</span>
          <div className="break-all font-mono text-slate-800">{row.orderId || "No broker ID"}</div>
          {row.tag && <div className="mt-1 break-all text-slate-500">Tag: {row.tag}</div>}
        </div>
        <div><span className="text-slate-500">Requested</span><div className="font-medium text-slate-900"><Quantity value={row.requestedQuantity} /></div></div>
        <div><span className="text-slate-500">Filled</span><div className="font-medium text-slate-900"><Quantity value={row.filledQuantity} /></div></div>
        <div><span className="text-slate-500">Pending</span><div className="font-medium text-slate-900"><Quantity value={row.pendingQuantity} /></div></div>
        <div>
          <span className="text-slate-500">Trade fills</span>
          <div className="font-medium text-slate-900">
            {row.tradeCount == null
              ? "Unavailable"
              : `${row.tradeCount} / ${Number(row.tradeQuantity || 0).toLocaleString("en-IN")} qty`}
          </div>
        </div>
      </div>
      {row.detail && (
        <div className="mt-4 break-words rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
          <div className="mb-1 font-semibold">Recorded detail</div>
          {row.detail}
        </div>
      )}
      {hasEvidence && (
        <details className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <summary className="cursor-pointer font-medium text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700">
            Execution evidence
          </summary>
          <div className="mt-2 space-y-1">
            {row.applicationStatus && <div>App: {row.applicationStatus}</div>}
            {row.cancellationStatus && <div>Cancel: {row.cancellationStatus}</div>}
            {row.rawBrokerStatus && row.rawBrokerStatus !== row.brokerStatus && (
              <div>Kite status: {row.rawBrokerStatus}</div>
            )}
            {row.attemptCount != null && <div>{row.recordCountLabel}: {row.attemptCount}</div>}
          <CheckEvidence checks={row.checks} applicationStatus={row.applicationStatus} />
          </div>
        </details>
      )}
    </article>
  );
}

function selectAuditDate(setSelectedDate, setFilter, setSearchTerm, setData, dateText) {
  setSelectedDate(dateText);
  setFilter("all");
  setSearchTerm("");
  setData(null);
}

export default function AdminOrderExecutionAudit() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [filter, setFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedDate, setSelectedDate] = useState(() => todayIstDate());

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: response } = await api.get("/admin/order-execution/audit/today", {
        params: { date: selectedDate },
        timeout: 20_000,
      });
      setData(response);
    } catch (requestError) {
      const status = requestError?.response?.status;
      if (status === 401) {
        navigate("/admin/login", { replace: true });
        return;
      }
      const detail = requestError?.response?.data?.detail;
      setError(status === 503 && /Admin authentication is temporarily unavailable/i.test(detail || "")
        ? "Admin authentication is temporarily unavailable. The server could not verify the saved Admin session, so this is not proof of an invalid password. Retry; server logs contain a sanitized session-store diagnostic."
        : detail
          || (status === 403 ? "This audit is available to the Admin only." : "Could not load today's execution audit. Retry after checking the connection."));
    } finally {
      setLoading(false);
    }
  }, [navigate, selectedDate]);

  useEffect(() => {
    loadAudit();
  }, [loadAudit, refreshKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      // Move the default audit view to the new session date instead of leaving yesterday selected.
      setSelectedDate(todayIstDate());
      setData(null);
      setFilter("all");
      setSearchTerm("");
    }, millisecondsUntilNextIstMidnight());
    return () => window.clearTimeout(timer);
  }, [selectedDate]);

  const rows = useMemo(() => buildExecutionAuditRows(data), [data]);
  const attentionCount = rows.filter(needsAttention).length;
  const visibleRows = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "kill_switch" && row.feature !== "Kill Switch") return false;
      if (filter === "auto_rm" && row.feature !== "Auto RM") return false;
      if (filter === "attention" && !needsAttention(row)) return false;
      if (!query) return true;
      const searchable = [
        row.feature, row.action, row.symbol, row.side, row.orderId, row.tag,
        row.brokerStatus, row.applicationStatus, row.detail, JSON.stringify(row.checks),
      ].join(" ").toLowerCase();
      return searchable.includes(query);
    });
  }, [filter, rows, searchTerm]);
  const snapshot = data?.broker_snapshot || {};
  const filledCount = new Set(
    rows.filter((row) => row.filledQuantity > 0).map((row) => row.orderId),
  ).size;
  const foundCount = new Set(
    rows.filter((row) => row.brokerOrderFound).map((row) => row.orderId),
  ).size;
  const unresolvedCount = rows.filter((row) =>
    row.brokerStatus.includes("UNCONFIRMED") || row.brokerStatus.includes("UNAVAILABLE")
  ).length;

  return (
    <main className="min-h-screen bg-slate-50 px-3 py-4 text-slate-900 sm:px-6 sm:py-7">
      <div className="mx-auto max-w-[1500px]">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => navigate("/dashboard")}
            >
              <ArrowLeft />
              Desk
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-700" />
                <h1 className="truncate text-lg font-bold sm:text-xl">Daily execution audit</h1>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Admin-only · {data?.date || "Today"} · India Standard Time
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-xs font-semibold text-slate-600 sm:inline">Audit date</span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              data-testid="execution-audit-prev-day"
              aria-label="Previous audit day"
              title="Previous audit day"
              onClick={() => selectAuditDate(setSelectedDate, setFilter, setSearchTerm, setData, shiftIstDate(selectedDate, -1))}
              disabled={loading}
              className="h-9 w-9 shrink-0"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <input
              type="date"
              value={selectedDate}
              max={todayIstDate()}
              onChange={(event) => {
                selectAuditDate(setSelectedDate, setFilter, setSearchTerm, setData, event.target.value);
              }}
              aria-label="Select execution audit date"
              data-testid="execution-audit-date"
              className="w-[9.5rem] rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-100"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              data-testid="execution-audit-next-day"
              aria-label="Next audit day"
              title="Next audit day"
              onClick={() => selectAuditDate(setSelectedDate, setFilter, setSearchTerm, setData, shiftIstDate(selectedDate, 1))}
              disabled={loading || selectedDate >= todayIstDate()}
              className="h-9 w-9 shrink-0"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRefreshKey((value) => value + 1)}
              disabled={loading}
            >
              <RefreshCw className={loading ? "animate-spin" : ""} />
              Refresh
            </Button>
          </div>
        </header>

        <section className="mb-4 flex items-start gap-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
          <Activity className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Read-only view of this IST day's runtime records and Kite orderbook/trades. Daily attempt summaries are cleared at the next IST day boundary; order-action idempotency records and active Auto RM protection mappings are retained for safety.
          </p>
        </section>

        {error && (
          <section role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">{error}</div>
            <Button type="button" variant="outline" size="sm" onClick={() => setRefreshKey((value) => value + 1)}>
              Retry
            </Button>
          </section>
        )}

        <section className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Audit records</div>
            <div className="mt-1 text-xl font-bold">{rows.length}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Broker orders found</div>
            <div className="mt-1 text-xl font-bold">{foundCount}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">With reported fills</div>
            <div className="mt-1 text-xl font-bold">{filledCount}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">Needs reconciliation</div>
            <div className="mt-1 text-xl font-bold">{unresolvedCount}</div>
          </div>
        </section>

        <section
          className={`mb-4 rounded-lg border p-3 ${
            snapshot.orders_available && snapshot.trades_available
              ? "border-emerald-200 bg-emerald-50"
              : "border-amber-200 bg-amber-50"
          }`}
          aria-live="polite"
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            {snapshot.orders_available && snapshot.trades_available
              ? <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              : <AlertTriangle className="h-4 w-4 text-amber-700" />}
            Broker reconciliation evidence
          </div>
          <div className="mt-2 grid gap-1 text-xs text-slate-700 sm:grid-cols-2">
            <div>Orderbook: {snapshot.orders_available ? "loaded" : snapshot.orders_error || "not loaded"}</div>
            <div>Trade book: {snapshot.trades_available ? "loaded" : snapshot.trades_error || "not loaded"}</div>
            <div className="flex items-center gap-1 sm:col-span-2">
              <Clock3 className="h-3.5 w-3.5" />
              Last snapshot: {formatTime(snapshot.generated_at || data?.generated_at)}
            </div>
          </div>
          {snapshot.orders_available && !snapshot.trades_available && (
            <p className="mt-2 text-xs text-amber-900">
              Broker order statuses are available, but individual trade fills could not be verified from the trade book.
            </p>
          )}
        </section>

        {data?.date && data.date < todayIstDate() && (
          <section
            data-testid="execution-audit-historical-note"
            className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"
          >
            Historical IST date selected. Runtime records are limited to {data.date}; Kite's live orderbook and trade book are current-day only, so historical broker verification is intentionally not shown.
          </section>
        )}

        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">Kill Switch and Auto RM activity</h2>
              <span className="text-xs text-slate-500">Showing {visibleRows.length} of {rows.length}</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {data?.date && data.date < todayIstDate()
                ? "Historical application records for the selected date only; current Kite books are not used to infer old order outcomes."
                : "Broker status and quantities come from today's Kite snapshot. A missing orderbook match is unconfirmed, not assumed rejected."}
            </p>
          </div>
          {rows.length > 0 && (
            <div className="flex flex-col gap-3 border-b border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter audit records">
                {[
                  ["all", `All (${rows.length})`],
                  ["kill_switch", "Kill Switch"],
                  ["auto_rm", "Auto RM"],
                  ["attention", `Needs attention (${attentionCount})`],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                      filter === value
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="sm:w-80">
                <span className="sr-only">Search audit records</span>
                <input
                  type="search"
                  aria-label="Search audit records"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Search symbol, order ID, or error"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
              </label>
            </div>
          )}
          {loading && !data ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading today's audit…</div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {error
                ? "Audit data could not be loaded. Retry to check the Admin session and database connection."
                : "No Kill Switch or Auto RM records were found for this IST day."}
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No records match these filters. Clear the search or choose another filter.
            </div>
          ) : (
            <div className="grid gap-3 p-3 lg:grid-cols-2" data-testid="execution-audit-records">
              {visibleRows.map((row) => <AuditCard key={row.id} row={row} />)}
            </div>
          )}
        </section>

        {!loading && data?.read_only && (
          <p className="mt-3 text-right text-[11px] text-slate-500">
            Snapshot refreshed {formatTime(data.generated_at)} · runtime records are read-only here
          </p>
        )}
      </div>
    </main>
  );
}
