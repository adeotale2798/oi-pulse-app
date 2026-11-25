import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, AlertTriangle, ArrowLeft, CheckCircle2, Clock3, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { buildExecutionAuditRows } from "@/lib/orderExecutionAudit";
import { Button } from "@/components/ui/button";

function formatTime(value) {
  if (!value) return "—";
  const text = String(value);
  const withTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)
    ? text
    : `${text.replace(" ", "T")}+05:30`;
  const parsed = new Date(withTimezone);
  if (Number.isNaN(parsed.getTime())) return text;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(parsed);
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

function AuditRow({ row }) {
  return (
    <tr className="border-b border-slate-100 align-top last:border-0">
      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-500">{formatTime(row.recordedAt)}</td>
      <td className="px-3 py-3">
        <div className="font-semibold text-slate-900">{row.feature}</div>
        <div className="mt-1 text-xs text-slate-500">{row.action}</div>
      </td>
      <td className="px-3 py-3">
        <div className="font-medium text-slate-900">{row.symbol || "—"}</div>
        <div className="mt-1 text-xs text-slate-500">{row.side || "—"}</div>
      </td>
      <td className="px-3 py-3">
        <div className="font-mono text-xs text-slate-800">{row.orderId || "No broker ID"}</div>
        {row.tag && <div className="mt-1 text-[10px] text-slate-500">Tag: {row.tag}</div>}
      </td>
      <td className="px-3 py-3">
        <span className={`inline-flex rounded-full border px-2 py-1 text-[10px] font-bold ${statusClass(row.brokerStatus)}`}>
          {row.brokerStatus}
        </span>
        {row.rawBrokerStatus && row.rawBrokerStatus !== row.brokerStatus && (
          <div className="mt-1 text-[10px] text-slate-500">Kite: {row.rawBrokerStatus}</div>
        )}
        {row.applicationStatus && (
          <div className="mt-1 text-[10px] text-slate-500">App: {row.applicationStatus}</div>
        )}
        {row.cancellationStatus && (
          <div className="mt-1 text-[10px] text-slate-500">Cancel: {row.cancellationStatus}</div>
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-700">
        <div>Requested: <Quantity value={row.requestedQuantity} /></div>
        <div className="mt-1">Filled: <Quantity value={row.filledQuantity} /></div>
        <div className="mt-1">Pending: <Quantity value={row.pendingQuantity} /></div>
        <div className="mt-1 text-slate-500">
          Trades: {row.tradeCount == null ? "unavailable" : `${row.tradeCount} / ${Number(row.tradeQuantity || 0).toLocaleString("en-IN")} qty`}
        </div>
      </td>
      <td className="max-w-xs px-3 py-3 text-xs text-slate-600">
        {row.detail || "—"}
        {row.attemptCount != null && <div className="mt-1">{row.recordCountLabel}: {row.attemptCount}</div>}
        <CheckEvidence checks={row.checks} applicationStatus={row.applicationStatus} />
      </td>
    </tr>
  );
}

function AuditCard({ row }) {
  return (
    <article className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900">{row.feature} · {row.action}</div>
          <div className="mt-1 text-xs text-slate-500">{formatTime(row.recordedAt)}</div>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-bold ${statusClass(row.brokerStatus)}`}>
          {row.brokerStatus}
        </span>
      </div>
      <div className="mt-3 grid min-w-0 grid-cols-2 gap-2 text-xs">
        <div className="min-w-0">
          <span className="text-slate-500">Symbol</span>
          <div className="break-all font-medium text-slate-900">{row.symbol || "—"}</div>
        </div>
        <div><span className="text-slate-500">Side</span><div className="font-medium text-slate-900">{row.side || "—"}</div></div>
        <div className="col-span-2 min-w-0">
          <span className="text-slate-500">Broker order</span>
          <div className="break-all font-mono text-slate-800">{row.orderId || "No broker ID"}</div>
          {row.tag && <div className="mt-1 break-all text-slate-500">Tag: {row.tag}</div>}
        </div>
        {row.rawBrokerStatus && row.rawBrokerStatus !== row.brokerStatus && (
          <div className="col-span-2">
            <span className="text-slate-500">Kite status</span>
            <div className="font-medium text-slate-900">{row.rawBrokerStatus}</div>
          </div>
        )}
        <div><span className="text-slate-500">Requested</span><div className="font-medium"><Quantity value={row.requestedQuantity} /></div></div>
        <div><span className="text-slate-500">Filled / pending</span><div className="font-medium"><Quantity value={row.filledQuantity} /> / <Quantity value={row.pendingQuantity} /></div></div>
        <div className="col-span-2">
          <span className="text-slate-500">Trade fills</span>
          <div className="font-medium text-slate-900">
            {row.tradeCount == null
              ? "Unavailable"
              : `${row.tradeCount} / ${Number(row.tradeQuantity || 0).toLocaleString("en-IN")} qty`}
          </div>
        </div>
      </div>
      {(row.applicationStatus || row.cancellationStatus || row.detail || row.checks.length > 0) && (
        <div className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-600">
          {row.applicationStatus && <div>App: {row.applicationStatus}</div>}
          {row.cancellationStatus && <div>Cancel: {row.cancellationStatus}</div>}
          {row.detail && <div className="mt-1 break-words">{row.detail}</div>}
          {row.attemptCount != null && <div className="mt-1">{row.recordCountLabel}: {row.attemptCount}</div>}
          <CheckEvidence checks={row.checks} applicationStatus={row.applicationStatus} />
        </div>
      )}
    </article>
  );
}

export default function AdminOrderExecutionAudit() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: response } = await api.get("/admin/order-execution/audit/today", {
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
  }, [navigate]);

  useEffect(() => {
    loadAudit();
  }, [loadAudit, refreshKey]);

  const rows = useMemo(() => buildExecutionAuditRows(data), [data]);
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
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRefreshKey((value) => value + 1)}
            disabled={loading}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} />
            Refresh
          </Button>
        </header>

        <section className="mb-4 flex items-start gap-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
          <Activity className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Read-only view. The runtime persists day-scoped check results and attempt counts for Kill Switch / Auto RM;
            this page reads those records with today's Kite orderbook and trades. A missing orderbook match is unconfirmed, not assumed rejected.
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

        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold">Kill Switch and Auto RM activity</h2>
            <p className="mt-1 text-xs text-slate-500">
              Broker status and quantities come from the current-day Kite snapshot; app status records what the protection runtime attempted or observed.
            </p>
          </div>
          {loading && !data ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading today's audit…</div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {error
                ? "Audit data could not be loaded. Retry to check the Admin session and database connection."
                : "No Kill Switch or Auto RM records were found for this IST day."}
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto xl:block" data-testid="execution-audit-table">
                <table className="w-full min-w-[1100px] text-left">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Time (IST)</th>
                      <th className="px-3 py-2 font-semibold">Feature / action</th>
                      <th className="px-3 py-2 font-semibold">Instrument</th>
                      <th className="px-3 py-2 font-semibold">Broker order</th>
                      <th className="px-3 py-2 font-semibold">Broker / app status</th>
                      <th className="px-3 py-2 font-semibold">Quantity evidence</th>
                      <th className="px-3 py-2 font-semibold">Details</th>
                    </tr>
                  </thead>
                  <tbody>{rows.map((row) => <AuditRow key={row.id} row={row} />)}</tbody>
                </table>
              </div>
              <div className="space-y-2 p-3 xl:hidden" data-testid="execution-audit-cards">
                {rows.map((row) => <AuditCard key={row.id} row={row} />)}
              </div>
            </>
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
