import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, Loader2, Shield, ShieldAlert, Wifi, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { api, API } from "@/lib/api";
import AutoRmResumeDialog from "@/components/AutoRmResumeDialog";

function normalizeRuntimeError(value) {
  if (!value) return "";
  const text = String(value).trim();
  if (!text) return "";
  if (/^(ValueError|TypeError|KeyError)$/i.test(text)) {
    return "Broker data or account configuration was invalid; reconnect Kite and verify the linked account before retrying.";
  }
  if (/^(ConnectionError|TimeoutError|OSError)$/i.test(text)) {
    return "Broker connection failed; reconnect Kite and retry.";
  }
  if (/^RuntimeError$/i.test(text)) {
    return "Order Execution could not reconcile this account; check server logs and retry.";
  }
  return text;
}
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import InfoTip from "@/components/InfoTip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const FEATURES = {
  kill_switch: { title: "Kill Switch", button: "Kill Switch" },
  auto_rm: { title: "Auto RM", button: "Auto RM" },
};
const FEATURE_GUIDANCE = {
  kill_switch: "Watches only this account's eligible near-ATM option BUY orders. Live actions can cancel qualifying pending quantity and exit only broker-confirmed new long exposure.",
  auto_rm: "Protects only broker-confirmed short options with BUY stops. Unfilled SELL quantity is not protected; manage manually paused stops from the separate resume window. Positions are not auto-exited at day end.",
};

const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100";
const apiBaseUrl = String(API || "").replace(/\/+$/, "");
const postbackUrl = `${apiBaseUrl || "/api"}/order-execution/kite-postback`;
const postbackUsesLoopback = /^https?:\/\/(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?(?:\/|$)/i.test(postbackUrl);
const postbackUsesPublicHttps = /^https:\/\//i.test(postbackUrl) && !postbackUsesLoopback;
const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function executionEventIstDate(value) {
  const parsed = value ? new Date(value) : null;
  return parsed && Number.isFinite(parsed.getTime()) ? istDateFormatter.format(parsed) : "";
}

function StatusBadge({ status }) {
  const tone = status === "ACTIVE" || status === "CONNECTED" || status === "HEALTHY"
    ? "bg-emerald-100 text-emerald-800"
    : status === "DEGRADED" || status === "ERROR"
      ? "bg-rose-100 text-rose-800"
      : status === "DISABLED" || status === "NOT RUNNING" || status === "DISCONNECTED"
        ? "bg-slate-100 text-slate-600"
        : "bg-amber-100 text-amber-800";
  return <span className={`rounded-full px-2 py-1 text-[10px] font-bold tracking-wide ${tone}`}>{status || "STARTING"}</span>;
}

function getReconciliationStatus(item) {
  if (!item?.settings?.enabled) return "NOT RUNNING";
  if (item.broker?.status === "RECONCILING") return "RECONCILING";
  if (item.broker?.status === "DEGRADED") return "DEGRADED";
  if (item.reconciliation?.reconciliation_stale) return "STALE";
  if (!item.summary?.last_reconciled_at || !item.broker?.connected) return "PENDING";
  return "HEALTHY";
}

function ToggleRow({ label, checked, onChange, hint }) {
  return (
    <label className="flex items-start justify-between gap-4 border-t border-slate-100 py-3">
      <span>
        <span className="block text-sm font-medium text-slate-800">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function ChoiceList({ label, options, values, onChange }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((option) => (
          <label key={option} className="inline-flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-700"
              checked={values.includes(option)}
              onChange={(event) => onChange(
                event.target.checked
                  ? [...values, option]
                  : values.filter((value) => value !== option)
              )}
            />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function eventTime(value) {
  if (!value) return "Time unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString("en-IN");
}

function positionStatusLabel(status) {
  if (status === "PAUSED_BY_USER") return "Paused by you";
  if (status === "REARM_REQUESTED") return "Resume requested";
  return status;
}

function getFeatureNextAction(feature, item, settings, isDirty) {
  const broker = item?.broker || {};
  const title = FEATURES[feature].title;
  const egressGateReady = item?.live_readiness?.gates?.find(
    (gate) => gate.key === "egress_ip_confirmation",
  )?.ready === true;
  if (!broker.connected) {
    return "Connect Kite to start reconciling this broker account. You can save preferences before connecting.";
  }
  if (settings?.enabled && (
    broker.status === "DEGRADED"
    || item?.reconciliation?.reconciliation_stale
  )) {
    return "Kite WebSocket is connected, but broker reconciliation is degraded or stale. Review the reported error and wait for a fresh successful reconciliation before relying on protection.";
  }
  if (isDirty) return `Save settings to apply your ${title} preferences.`;
  if (!item?.live_execution_available && !egressGateReady) {
    return "Whitelist this backend IP in the Kite developer app, then ask Admin to confirm the whitelist.";
  }
  if (!item?.live_execution_available) {
    const blockers = (item?.live_readiness?.blockers || [])
      .filter((blocker) => !blocker.toLowerCase().includes("whitelist"))
      .join(" ");
    return `Live unavailable—Admin approval required.${blockers ? ` ${blockers}` : ""}`;
  }
  if (settings?.mode === "monitor") {
    return "Monitor-only is active; qualifying activity is recorded but no broker orders are sent.";
  }
  return "Live readiness is available for this account.";
}

export default function OrderExecutionControls({ stacked = false, adminView = false }) {
  const [status, setStatus] = useState(null);
  const [activeFeature, setActiveFeature] = useState(null);
  const [draft, setDraft] = useState(null);
  const [events, setEvents] = useState([]);
  const todayIst = istDateFormatter.format(new Date());
  const currentDayEvents = events.filter(
    (event) => executionEventIstDate(event.created_at) === todayIst,
  );
  const [positions, setPositions] = useState([]);
  const [pendingSellOrders, setPendingSellOrders] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadingDialog, setLoadingDialog] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState("");
  const [brokerHealth, setBrokerHealth] = useState(null);
  const [brokerHealthLoading, setBrokerHealthLoading] = useState(false);
  const [brokerHealthError, setBrokerHealthError] = useState("");
  const socketRef = useRef(null);
  const hasDialogDetailsRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get("/order-execution/status");
      setStatus(data);
      setError("");
      return data;
    } catch (requestError) {
      if (requestError?.response?.status !== 401 && requestError?.response?.status !== 403) {
        setError(requestError?.response?.data?.detail || "Protection status is unavailable");
      }
      return null;
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 20_000);
    const onPolicy = () => refresh();
    window.addEventListener("oi-order-execution-policy-saved", onPolicy);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("oi-order-execution-policy-saved", onPolicy);
      if (socketRef.current) socketRef.current.close();
    };
  }, [refresh]);

  const visibleFeatures = useMemo(
    () => Object.keys(FEATURES).filter((feature) => status?.[feature]?.available),
    [status],
  );
  const unavailableAdminFeatures = useMemo(
    () => Object.keys(FEATURES).filter((feature) => !status?.[feature]?.available),
    [status],
  );
  const unavailableAdminNames = unavailableAdminFeatures.map((feature) => FEATURES[feature].title);
  const adminAvailabilityMessage = unavailableAdminNames.length === Object.keys(FEATURES).length
    ? "Kill Switch and Auto RM are hidden because Admin availability is off. In Admin Settings → Order Execution, enable “Enable for Admin” for the features you need, then save the policy."
    : `${unavailableAdminNames[0]} is hidden because Admin availability is off. Enable “Enable for Admin” for it in Admin Settings → Order Execution, then save the policy.`;
  const adminStatusError = status === null && error;
  // Admin must see why availability-gated controls are absent instead of an empty header slot.

  const refreshBrokerHealth = useCallback(async () => {
    setBrokerHealthLoading(true);
    setBrokerHealthError("");
    try {
      const { data } = await api.get("/order-execution/broker-health", { timeout: 10000 });
      setBrokerHealth(data);
    } catch (requestError) {
      setBrokerHealth(null);
      setBrokerHealthError(requestError?.response?.data?.detail || "Kite setup details are unavailable");
    } finally {
      setBrokerHealthLoading(false);
    }
  }, []);

  const refreshDetails = useCallback(async (feature, currentStatus) => {
    if (!feature || !currentStatus?.[feature]?.available) return;
    if (!hasDialogDetailsRef.current) {
      // Only the first read should mask the form; stream refreshes keep it editable.
      setLoadingDialog(true);
      void refreshBrokerHealth();
    }
    const route = `/order-execution/${feature === "kill_switch" ? "kill-switch" : "auto-rm"}`;
    const historyPath = `${route}/history`;
    // Status already carries the account settings; history and positions must not delay the editable form.
    const settings = currentStatus[feature].settings;
    const completeStatusSettings = feature === "kill_switch"
      ? settings?.indices && Array.isArray(settings.order_types)
      : Array.isArray(settings?.segments)
        && Array.isArray(settings?.eligible_exchanges)
        && Array.isArray(settings?.option_types);
    const settingsRequest = completeStatusSettings
      ? Promise.resolve({ data: { settings } })
      : api.get(route);
    const historyRequest = api.get(historyPath);
    const positionsRequest = feature === "auto_rm"
      ? api.get("/order-execution/auto-rm/positions")
      : Promise.resolve({ data: { positions: [], pending_sell_orders: [] } });

    const settingsResult = await Promise.allSettled([settingsRequest]);
    if (settingsResult[0].status === "fulfilled") {
      setDraft(settingsResult[0].value.data.settings);
      hasDialogDetailsRef.current = true;
    } else {
      setError(settingsResult[0].reason?.response?.data?.detail || "Could not load protection settings");
    }
    setLoadingDialog(false);

    const [historyResult, positionsResult] = await Promise.allSettled([
      historyRequest,
      positionsRequest,
    ]);
    if (historyResult.status === "fulfilled") {
      setEvents(historyResult.value.data.events || []);
    } else {
      setError(historyResult.reason?.response?.data?.detail || "Could not load protection history");
    }
    if (positionsResult.status === "fulfilled") {
      setPositions(positionsResult.value.data.positions || []);
      setPendingSellOrders(positionsResult.value.data.pending_sell_orders || []);
    } else {
      setError(positionsResult.reason?.response?.data?.detail || "Could not load account positions");
    }
  }, [refreshBrokerHealth]);

  const openFeature = async (feature) => {
    const currentStatus = status || await refresh();
    if (!currentStatus?.[feature]?.available) return;
    hasDialogDetailsRef.current = false;
    setActiveFeature(feature);
    setDraft(null);
    setEvents([]);
    setPositions([]);
    setPendingSellOrders([]);
    setError("");
    await refreshDetails(feature, currentStatus);
  };

  const reloadFeature = useCallback(async () => {
    const currentStatus = await refresh();
    if (activeFeature) await refreshDetails(activeFeature, currentStatus);
  }, [activeFeature, refresh, refreshDetails]);

  const refreshStreamState = useCallback(async (events) => {
    await refresh();
    const activeEvents = events.filter((event) => (
      event.feature === activeFeature || event.type === "snapshot"
    ));
    if (!activeEvents.length) return;
    try {
      if (
        activeFeature === "auto_rm"
        && activeEvents.some((event) => event.type === "status" || event.type === "snapshot")
      ) {
        const { data } = await api.get("/order-execution/auto-rm/positions");
        setPositions(data.positions || []);
        setPendingSellOrders(data.pending_sell_orders || []);
      }
      if (activeEvents.some((event) => (
        event.type === "order_event"
        || (event.type === "snapshot" && event.latest_event?.feature === activeFeature)
      ))) {
        const historyPath = `/order-execution/${activeFeature === "kill_switch" ? "kill-switch" : "auto-rm"}/history`;
        const { data } = await api.get(historyPath);
        setEvents(data.events || []);
      }
    } catch (requestError) {
      setError(requestError?.response?.data?.detail || "Could not refresh protection details");
    }
  }, [activeFeature, refresh]);

  const streamEnabled = !!(activeFeature && status?.[activeFeature]?.settings?.enabled);
  useEffect(() => {
    if (!streamEnabled) return undefined;
    let cancelled = false;
    let socket;
    let retryTimer;
    let refreshTimer;
    let pendingEvents = [];
    let reconnectAttempt = 0;
    const connect = async () => {
      if (cancelled) return;
      try {
        const { data } = await api.post("/order-execution/stream-token");
        if (cancelled) return;
        const wsUrl = `${API.replace(/^http/, "ws")}/order-execution/stream?token=${encodeURIComponent(data.token)}`;
        socket = new WebSocket(wsUrl);
        socketRef.current = socket;
        socket.onopen = () => {
          reconnectAttempt = 0;
        };
        socket.onmessage = (message) => {
          let event;
          try {
            event = JSON.parse(message.data);
          } catch {
            return;
          }
          if (event.type === "connected" || event.type === "heartbeat") return;
          pendingEvents.push(event);
          if (refreshTimer) window.clearTimeout(refreshTimer);
          // Coalesce a reconciliation's status/order burst into one authenticated refresh.
          refreshTimer = window.setTimeout(() => {
            const events = pendingEvents;
            pendingEvents = [];
            if (!cancelled) refreshStreamState(events);
          }, 200);
        };
        socket.onerror = () => {
          setError("Live status stream disconnected; refreshing from the authenticated API.");
        };
        socket.onclose = () => {
          socketRef.current = null;
          if (cancelled) return;
          const delay = Math.min(30_000, 1_000 * (2 ** reconnectAttempt));
          reconnectAttempt += 1;
          retryTimer = window.setTimeout(connect, delay);
        };
      } catch {
        if (cancelled) return;
        setError("Live status stream is unavailable; retrying while status refresh continues.");
        const delay = Math.min(30_000, 1_000 * (2 ** reconnectAttempt));
        reconnectAttempt += 1;
        retryTimer = window.setTimeout(connect, delay);
      }
    };
    connect();
    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      if (refreshTimer) window.clearTimeout(refreshTimer);
      if (socket) socket.close();
      socketRef.current = null;
    };
  }, [activeFeature, refreshStreamState, streamEnabled]);

  const update = (path, value) => {
    setDraft((current) => {
      if (!current) return current;
      const next = JSON.parse(JSON.stringify(current));
      const parts = path.split(".");
      let target = next;
      for (const part of parts.slice(0, -1)) target = target[part];
      target[parts[parts.length - 1]] = value;
      return next;
    });
  };

  const save = async () => {
    if (!activeFeature || !draft) return;
    const previous = status?.[activeFeature]?.settings || {};
    const confirmEnable = draft.enabled && !previous.enabled;
    const confirmLive = draft.mode === "live" && previous.mode !== "live";
    const confirmAdopt = activeFeature === "auto_rm"
      && draft.adopt_existing_positions
      && !previous.adopt_existing_positions;
    if (confirmEnable && !window.confirm(`Enable ${FEATURES[activeFeature].title} for this broker account?`)) return;
    if (confirmLive && !window.confirm("Live mode can send real broker orders. Continue only after verifying account, product, and whitelisted backend IP.")) return;
    if (confirmAdopt && !window.confirm("Adopting existing short positions will create broker-side protective orders for them. Continue?")) return;
    setSaving(true);
    setError("");
    try {
      const route = activeFeature === "kill_switch" ? "kill-switch" : "auto-rm";
      const { data: updatedFeature } = await api.put(`/order-execution/${route}`, {
        settings: draft,
        confirm_enable: confirmEnable,
        confirm_live: confirmLive,
        confirm_adopt_existing: confirmAdopt,
      });
      toast.success(`${FEATURES[activeFeature].title} settings saved`);
      if (updatedFeature?.settings && typeof updatedFeature.available === "boolean") {
        const nextStatus = { ...(status || {}), [activeFeature]: updatedFeature };
        setStatus(nextStatus);
        await refreshDetails(activeFeature, nextStatus);
      } else {
        await reloadFeature();
      }
    } catch (requestError) {
      const message = requestError?.response?.data?.detail || "Could not save protection settings";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const setFeatureEnabled = async (feature, enabled) => {
    const current = status?.[feature]?.settings;
    if (!current || current.enabled === enabled || saving) return;
    const next = { ...current, enabled };
    const confirmEnable = enabled && !current.enabled;
    const confirmLive = enabled && next.mode === "live";
    const confirmAdopt = feature === "auto_rm"
      && confirmEnable
      && next.adopt_existing_positions;
    const title = FEATURES[feature].title;
    const modeMessage = confirmLive
      ? "This account is set to Live mode and may place real broker orders."
      : "Monitor mode does not place broker orders.";
    if (confirmEnable && !window.confirm(`Turn on ${title}? ${modeMessage}`)) return;
    if (confirmAdopt && !window.confirm("Auto RM will also protect existing short positions. Continue?")) return;

    setSaving(true);
    setError("");
    try {
      const route = feature === "kill_switch" ? "kill-switch" : "auto-rm";
      const { data: updatedFeature } = await api.put(`/order-execution/${route}`, {
        settings: next,
        confirm_enable: confirmEnable,
        confirm_live: confirmLive,
        confirm_adopt_existing: confirmAdopt,
      });
      // The PUT response contains the reconciled feature state; avoid a second full status request.
      if (updatedFeature?.settings && typeof updatedFeature.available === "boolean") {
        setStatus((current) => current ? { ...current, [feature]: updatedFeature } : current);
      } else {
        await refresh();
      }
      toast.success(`${title} turned ${enabled ? "on" : "off"}`);
    } catch (requestError) {
      const message = requestError?.response?.data?.detail || `Could not turn ${title} ${enabled ? "on" : "off"}`;
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const featureStatus = activeFeature ? status?.[activeFeature] : null;
  const title = activeFeature ? FEATURES[activeFeature].title : "";
  const broker = featureStatus?.broker || {};
  const summary = featureStatus?.summary || {};
  const liveGates = featureStatus?.live_readiness?.gates || [];
  const draftDirty = !!(
    draft
    && featureStatus?.settings
    && JSON.stringify(draft) !== JSON.stringify(featureStatus.settings)
  );
  const killPreviewSamples = [
    { symbol: "NIFTY-SAMPLE-24000-CE", strike: 24000, optionType: "CE" },
    { symbol: "NIFTY-SAMPLE-24200-PE", strike: 24200, optionType: "PE" },
  ].map((sample) => {
    const distance = Math.abs(sample.strike - 24000) / 24000 * 100;
    const exempt = (draft?.allowlisted_symbols || []).some(
      (symbol) => String(symbol).toUpperCase() === sample.symbol,
    );
    const qualifies = !!(
      draft?.indices?.NIFTY
      && (draft.order_types || []).includes("MARKET")
      && !exempt
      && distance <= Number(draft.atm_exclusion_percentage || 0)
    );
    return { ...sample, distance, qualifies };
  });
  const sampleAverage = (19 * 325 + 23 * 65) / 390;
  const sampleTrigger = Math.floor(
    (sampleAverage * Number(draft?.multiplier || 0) + Number(draft?.additional_premium || 0) + 1e-10) / 0.05,
  ) * 0.05;
  const sampleLimit = sampleTrigger + 0.05 * Number(draft?.limit_offset_ticks || 1);
  const autoPreviewEligible = !!(
    (draft?.eligible_exchanges || []).includes("NFO")
    && (draft?.segments || []).includes("NFO-OPT")
    && (draft?.option_types || []).includes("PE")
  );

  return (
    <>
      {visibleFeatures.length > 0 && (
        <div className={stacked ? "flex flex-col gap-2 border-t border-slate-200 pt-2" : "inline-flex items-center gap-2 border-r border-slate-200 pr-2"}>
          <div className={stacked ? "flex flex-col gap-2" : "inline-flex items-center gap-1"}>
            {visibleFeatures.map((feature) => {
              const item = status[feature];
              const isEnabled = !!item.settings?.enabled;
              const featureSettings = activeFeature === feature && draft ? draft : item.settings;
              const featureDirty = activeFeature === feature && draftDirty;
              const featureNextAction = getFeatureNextAction(feature, item, featureSettings, featureDirty);
              const tone = item.status === "DEGRADED" || item.status === "ERROR"
                ? "border-rose-300 text-rose-700"
                : isEnabled ? "border-emerald-300 text-emerald-700" : "border-slate-300 text-slate-600";
              return (
                <div
                  key={feature}
                  className={`flex items-center gap-1 ${stacked ? "w-full justify-between" : ""}`}
                  data-testid={`order-execution-control-${feature}`}
                >
                  <Button
                    type="button"
                    data-testid={`order-execution-open-${feature}`}
                    variant="outline"
                    size="sm"
                    onClick={() => openFeature(feature)}
                    className={`${stacked ? "min-w-0 flex-1 justify-start" : "h-8 px-2"} ${tone}`}
                    title={`${FEATURES[feature].title} settings; status ${item.status || "STARTING"}; broker ${item.broker?.status || "DISCONNECTED"}`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {feature === "kill_switch" ? <Shield className="h-3.5 w-3.5" /> : <Activity className="h-3.5 w-3.5" />}
                      {FEATURES[feature].button}
                    </span>
                  </Button>
                  <InfoTip
                    title={`${FEATURES[feature].title} status and next action`}
                    testId={`order-execution-info-${feature}`}
                    size="xs"
                    className="h-6 w-5 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                  >
                    <div className="space-y-1">
                      <p><strong>Next action:</strong> {featureNextAction}</p>
                      <p>{FEATURE_GUIDANCE[feature]}</p>
                    </div>
                  </InfoTip>
                  <Switch
                    checked={isEnabled}
                    onCheckedChange={(enabled) => setFeatureEnabled(feature, enabled)}
                    disabled={saving}
                    aria-label={`Enable ${FEATURES[feature].title}`}
                    data-testid={`order-execution-toggle-${feature}`}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {adminView && adminStatusError && (
        stacked ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            data-testid="order-execution-status-unavailable"
          >
            <span>Order Execution controls could not load: {error}</span>
            <button type="button" className="shrink-0 font-semibold underline underline-offset-2" onClick={refresh}>
              Retry
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-amber-700 hover:bg-amber-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600"
            aria-label={`Order Execution controls could not load: ${error}. Retry`}
            title={`Order Execution controls could not load: ${error}. Click to retry.`}
            data-testid="order-execution-status-unavailable"
            onClick={refresh}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </button>
        )
      )}
      {adminView && status && unavailableAdminFeatures.length > 0 && (
        stacked ? (
          <div
            role="status"
            className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900"
            data-testid="order-execution-admin-availability"
          >
            {adminAvailabilityMessage}
          </div>
        ) : (
          <span
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-amber-700"
            role="img"
            aria-label={adminAvailabilityMessage}
            title={adminAvailabilityMessage}
            data-testid="order-execution-admin-availability"
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
        )
      )}

      <Dialog
        open={!!activeFeature}
        onOpenChange={(open) => {
          if (!open) {
            hasDialogDetailsRef.current = false;
            setActiveFeature(null);
            setDraft(null);
            setEvents([]);
            setPositions([]);
            setPendingSellOrders([]);
            setLoadingDialog(false);
            setPreviewOpen(false);
            setError("");
          }
        }}
      >
        <DialogContent className="w-[calc(100vw-1rem)] max-w-2xl max-h-[min(90dvh,calc(100dvh-1rem))] overflow-x-hidden overflow-y-auto overscroll-contain bg-white p-4 text-slate-900 sm:p-6">
          <DialogHeader>
            <DialogTitle>{title} settings</DialogTitle>
            <DialogDescription>
              Settings apply only to this broker account. Monitor-only never sends orders; Live requires Admin and server safety checks.
            </DialogDescription>
          </DialogHeader>

          {loadingDialog && !draft ? (
            <div className="flex min-h-32 items-center justify-center text-sm text-slate-500"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading account settings…</div>
          ) : !draft ? (
            <div className="space-y-3">
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                {error || "Could not load protection settings"}
              </div>
              <Button type="button" variant="outline" onClick={() => openFeature(activeFeature)}>
                Retry loading settings
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    Protection status <StatusBadge status={featureStatus?.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <div className="flex items-center gap-1" data-testid="order-execution-websocket-status">
                      {broker.connected ? <Wifi className="h-3.5 w-3.5 text-emerald-600" /> : <WifiOff className="h-3.5 w-3.5 text-rose-600" />}
                      Kite WebSocket <StatusBadge status={broker.connected ? "CONNECTED" : "DISCONNECTED"} />
                    </div>
                    <div className="flex items-center gap-1" data-testid="order-execution-reconciliation-status">
                      <span>Broker reconciliation</span>
                      <StatusBadge status={getReconciliationStatus(featureStatus)} />
                    </div>
                  </div>
                </div>
                <nav
                  aria-label={`${title} settings sections`}
                  className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-2"
                >
                  {[
                    ["order-execution-mode", "Mode"],
                    ["order-execution-core", "Core settings"],
                    ["order-execution-optional", "Optional rules"],
                    ["order-execution-activity", "Activity"],
                  ].map(([id, label]) => (
                    <a
                      key={id}
                      href={`#${id}`}
                      className="text-xs font-medium text-slate-600 underline-offset-2 hover:text-emerald-800 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
                    >
                      {label}
                    </a>
                  ))}
                </nav>
                <details className="border-t border-slate-200 pt-2">
                  <summary className="w-fit cursor-pointer text-xs font-medium text-slate-600 hover:text-slate-900">
                    Technical status
                  </summary>
                  <dl className="mt-2 grid gap-2 text-xs text-slate-500 sm:grid-cols-3">
                    <div>
                      <dt>Last event</dt>
                      <dd>{eventTime(summary.last_event_at)}</dd>
                    </div>
                    <div>
                      <dt>Last successful reconciliation</dt>
                      <dd>{summary.last_reconciled_at ? eventTime(summary.last_reconciled_at) : "Not completed yet"}</dd>
                    </div>
                    <div>
                      <dt>Recent latency</dt>
                      <dd>{summary.recent_latency_ms ?? "—"} ms</dd>
                    </div>
                  </dl>
                </details>
              </div>
              {featureStatus?.settings?.enabled && featureStatus?.reconciliation?.reconciliation_stale && (
                <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  Broker reconciliation is stale or has not completed yet. Do not rely on protection until the account reconnects and a fresh reconciliation is reported.
                </div>
              )}

              {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</div>}
              {(summary.error || featureStatus?.error || broker.error) && (
                <div role="alert" className="flex gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{normalizeRuntimeError(summary.error || featureStatus?.error || broker.error)}</span>
                </div>
              )}

              <div id="order-execution-mode" className="scroll-mt-4">
                <div className="mb-1 flex items-center gap-1">
                  <span className="text-sm font-semibold text-slate-800">Action mode</span>
                  <InfoTip
                    title={`${title}: Monitor only vs Live`}
                    testId={`order-execution-mode-info-${activeFeature}`}
                  >
                    {activeFeature === "kill_switch"
                      ? "Monitor only watches qualifying activity on this broker account and records what would be acted on; it never cancels or places orders. Live mode may cancel qualifying pending BUY orders and close confirmed filled quantities for this account."
                      : "Monitor only checks this account's eligible short options and reports protection status; it never places or changes orders. Live mode may submit or adjust protective BUY stop orders after positions are reconciled. A stop trigger does not guarantee a fill."}
                  </InfoTip>
                </div>
                <select
                  aria-label="Action mode"
                  className={inputClass}
                  value={draft.mode}
                  onChange={(event) => update("mode", event.target.value)}
                >
                  <option value="monitor">Monitor only (no broker orders)</option>
                  <option value="live" disabled={!featureStatus?.live_execution_available}>Live orders</option>
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  Monitor only never sends broker orders.
                </p>
              </div>
              {!featureStatus?.live_execution_available && (
                <p className="text-xs text-amber-700">Live orders are unavailable until Admin and server safety checks pass. Guest accounts cannot use Live orders.</p>
              )}

              <details className="rounded-xl border border-slate-200 px-3 py-2">
                <summary className="cursor-pointer text-sm font-semibold text-slate-800">
                  Kite Connect setup for Live mode
                </summary>
                <div className="mt-3 space-y-3 pb-2 text-xs leading-5 text-slate-600">
                  <p>
                    In the Kite Developer Console for the app connected to this broker account,
                    add the backend's public, static egress IP to the app's IP whitelist.
                    StrikLenz cannot verify Kite's whitelist from its API.
                  </p>
                  <div>
                    <div className="font-semibold text-slate-700">Backend IP to whitelist</div>
                    <code className="block break-all rounded bg-slate-50 p-2">
                      {brokerHealthLoading ? "Checking…" : brokerHealth?.backend_egress_ip || "Unavailable"}
                    </code>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-700">Optional order postback URL</div>
                    <code className="block break-all rounded bg-slate-50 p-2">{postbackUrl}</code>
                    <p className="mt-1">
                      Add this in the Kite app's postback configuration if your app supports it.
                      Postbacks supplement account-scoped monitoring and do not replace reconciliation.
                    </p>
                  </div>
                  {brokerHealthError && <p role="status" className="text-amber-800">{brokerHealthError}</p>}
                  {!postbackUsesPublicHttps && (
                    <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-900">
                      This URL is not a public HTTPS endpoint. Do not enter a localhost URL in Kite;
                      deploy the backend on a publicly reachable HTTPS address first.
                    </p>
                  )}
                  <p>
                    The IP and URL are setup details only. Live orders also require Admin approval
                    and server configuration; guest accounts remain monitor-only.
                  </p>
                </div>
              </details>

              {activeFeature === "kill_switch" ? (
                <div className="space-y-4">
                  <section id="order-execution-core" className="scroll-mt-4 space-y-4 rounded-xl border border-slate-200 p-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-800">Core settings</h3>
                      <p className="mt-1 text-xs text-slate-500">Choose which indices to watch and how close to spot a BUY order must be to qualify.</p>
                    </div>
                  <Field label="ATM exclusion (%)">
                    <input className={inputClass} type="number" min="0" max={featureStatus?.constraints?.maximum_atm_exclusion_percentage ?? 10} step="0.1" value={draft.atm_exclusion_percentage} onChange={(event) => update("atm_exclusion_percentage", event.target.value)} />
                  </Field>
                  <ChoiceList
                    label="Watch these indices"
                    options={[
                      ...["NIFTY", "BANKNIFTY", "SENSEX"],
                      ...(featureStatus?.constraints?.additional_indices || []),
                    ]}
                    values={[
                      ...Object.keys(draft.indices).filter((index) => draft.indices[index]),
                      ...(draft.additional_indices || []),
                    ]}
                    onChange={(values) => {
                      update("indices", Object.fromEntries(["NIFTY", "BANKNIFTY", "SENSEX"].map((index) => [index, values.includes(index)])));
                      update("additional_indices", (featureStatus?.constraints?.additional_indices || []).filter((index) => values.includes(index)));
                    }}
                  />
                  </section>
                  <details id="order-execution-optional" className="scroll-mt-4 rounded-lg border border-slate-200 px-3">
                    <summary className="cursor-pointer py-3 text-sm font-medium text-slate-700">Optional rules · order types, exclusions, and time window</summary>
                    <div className="space-y-4 pb-3">
                      <p className="text-xs text-slate-500">Most accounts can leave these defaults unchanged. Use these only to narrow which qualifying orders are monitored.</p>
                      <ChoiceList label="Order types" options={featureStatus?.constraints?.order_types || ["MARKET", "LIMIT", "SL", "SL-M"]} values={draft.order_types} onChange={(values) => update("order_types", values)} />
                      <ToggleRow label="Cancel remaining qualifying BUY quantity" checked={draft.cancel_pending_buy_orders} onChange={(value) => update("cancel_pending_buy_orders", value)} />
                      <ToggleRow label="Exit confirmed filled opening quantity" checked={draft.square_off_partially_filled_buys} onChange={(value) => update("square_off_partially_filled_buys", value)} />
                      <Field label="Skip symbols (comma separated)">
                        <input className={inputClass} value={(draft.allowlisted_symbols || []).join(", ")} onChange={(event) => update("allowlisted_symbols", event.target.value.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean))} />
                      </Field>
                      <Field label="Skip order tags (comma separated)">
                        <input className={inputClass} value={(draft.allowlisted_tags || []).join(", ")} onChange={(event) => update("allowlisted_tags", event.target.value.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean))} />
                      </Field>
                      <ToggleRow label="Limit monitoring to a time window" checked={draft.session_restriction.enabled} onChange={(value) => update("session_restriction.enabled", value)} />
                      {draft.session_restriction.enabled && (
                        <div className="grid gap-3 sm:grid-cols-2">
                          {["start", "end"].map((key) => (
                            <Field key={key} label={`${key === "start" ? "Start" : "End"} time (IST)`}>
                              <input className={inputClass} type="time" value={draft.session_restriction[key]} onChange={(event) => update(`session_restriction.${key}`, event.target.value)} />
                            </Field>
                          ))}
                        </div>
                      )}
                    </div>
                  </details>
                  <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                    <div>Latest action: {summary.last_action || "No action recorded"}</div>
                    <div className="mt-1">Cancelled: {summary.cancelled_orders ?? 0} · Squared-off quantity: {summary.squared_off_quantity ?? 0}</div>
                  </div>
                  <details
                    className="rounded-lg border border-slate-200 px-3 py-2"
                    open={previewOpen}
                    onToggle={(event) => setPreviewOpen(event.currentTarget.open)}
                    data-testid="order-execution-sample-preview"
                  >
                    <summary className="cursor-pointer py-2 text-sm font-semibold text-slate-800">Preview with sample orders (no broker orders)</summary>
                    <p className="py-2 text-xs text-slate-600">
                      Fictional NIFTY BUY MARKET option orders at a sample spot of 24,000. The preview applies your current index, order-type, exemption, and ATM-band settings only; it does not read or change your broker account.
                    </p>
                    <ul className="space-y-2 pb-2 text-xs">
                      {killPreviewSamples.map((sample) => (
                        <li key={sample.symbol} className="rounded-lg bg-slate-50 p-2">
                          <strong>{sample.symbol}</strong> · strike {sample.strike} · sample order 390 qty (325 filled, 65 pending) · {sample.distance.toFixed(3)}% from spot ·{" "}
                          <span className={sample.qualifies ? "font-semibold text-emerald-700" : "font-semibold text-slate-500"}>
                            {sample.qualifies ? "would qualify" : "would not qualify"}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="pb-2 text-xs text-slate-600">
                      For a qualifying partially filled order, Live may cancel the remaining 65 pending BUY quantity, reconcile again, then exit only confirmed opening quantity still held. Monitor-only records the event and never changes the broker order.
                    </p>
                  </details>
                </div>
              ) : (
                <div className="space-y-4">
                  <section id="order-execution-core" className="scroll-mt-4 space-y-4 rounded-xl border border-slate-200 p-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-800">Core settings</h3>
                      <p className="mt-1 text-xs text-slate-500">Protection trigger = average sell price × multiplier + extra premium. A trigger does not guarantee a fill.</p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Stop-loss multiplier">
                        <input className={inputClass} type="number" min={featureStatus?.constraints?.minimum_multiplier ?? 1} max={featureStatus?.constraints?.maximum_multiplier ?? 20} step="0.1" value={draft.multiplier} onChange={(event) => update("multiplier", event.target.value)} />
                      </Field>
                      <Field label="Additional premium (₹)">
                        <input className={inputClass} type="number" min="0" max={featureStatus?.constraints?.maximum_additional_premium ?? 100000} step="0.05" value={draft.additional_premium} onChange={(event) => update("additional_premium", event.target.value)} />
                      </Field>
                    </div>
                  </section>
                  <p className="text-xs text-slate-600">Checks each matching short option separately across strikes and expiries. Unmatched symbols are marked for review and never acted on.</p>
                  <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 sm:grid-cols-4">
                    <div><strong>{positions.length}</strong><br />Positions checked</div>
                    <div><strong>{summary.protected_positions ?? 0}</strong><br />Protected</div>
                    <div><strong>{summary.pending_stop_orders ?? 0}</strong><br />Pending stops</div>
                    <div><strong>{summary.rejected_stop_orders ?? 0}</strong><br />Failed stops</div>
                  </div>
                  <AutoRmResumeDialog
                    positions={positions}
                    autoRmEnabled={featureStatus?.settings?.enabled === true}
                    mode={featureStatus?.settings?.mode || "monitor"}
                    disabled={saving}
                    onResumeRequested={reloadFeature}
                  />
                  <details
                    className="rounded-lg border border-slate-200 px-3 py-2"
                    open={previewOpen}
                    onToggle={(event) => setPreviewOpen(event.currentTarget.open)}
                    data-testid="order-execution-sample-preview"
                  >
                    <summary className="cursor-pointer py-2 text-sm font-semibold text-slate-800">Preview with sample positions (no broker orders)</summary>
                    <div className="space-y-2 pb-2 text-xs text-slate-600">
                      <p>Fictional scale-in: sell 325 at ₹19, then 65 at ₹23. The combined short position is 390; the broker-reconciled weighted average is ₹{sampleAverage.toFixed(4)}.</p>
                      <p>For a matching NFO option position, the current {draft.multiplier}× + ₹{draft.additional_premium} rule gives a BUY stop trigger of ₹{sampleTrigger.toFixed(2)} and limit of ₹{sampleLimit.toFixed(2)} (₹0.05 tick). The preview never submits an order.</p>
                      <p className={autoPreviewEligible ? "font-semibold text-emerald-700" : "font-semibold text-amber-700"}>
                        {autoPreviewEligible
                          ? "This fictional NFO-OPT PE matches your current exchange, segment, and option-type filters."
                          : "This fictional NFO-OPT PE does not match your current exchange, segment, or option-type filters."}
                      </p>
                      <p>While the second SELL is partially filled, only the broker-confirmed net short quantity receives protection. After the remaining quantity fills, the old stop is canceled and verified before a replacement is calculated from Kite's new average and net quantity.</p>
                      <p>If a stop is cancelled manually, the position appears as Paused by you. Use the Resume protection window to request a new stop, then verify the broker confirms it is active. Auto RM does not automatically exit positions at day end.</p>
                    </div>
                  </details>
                  {positions.length > 0 && (
                    <ul className="max-h-36 space-y-1 overflow-auto rounded-lg border border-slate-200 p-2 text-xs">
                      {positions.map((position, index) => (
                        <li key={`${position.tradingsymbol}-${position.product || ""}-${index}`} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 py-1 last:border-0">
                          <div className="min-w-0 break-words">
                            <span className="font-medium text-slate-700">
                              <span className="break-all">{position.tradingsymbol}</span>
                              {position.strike != null && ` · ${position.strike} ${position.option_type || ""} · ${position.expiry || ""}`}
                            </span>
                            <div className="mt-1 text-slate-500">
                              Net short {position.quantity}
                              {position.average_sell_price != null && ` · avg ₹${Number(position.average_sell_price).toFixed(2)}`}
                              {position.trigger_price != null && ` · stop ₹${Number(position.trigger_price).toFixed(2)} / limit ₹${Number(position.limit_price).toFixed(2)}`}
                              {position.pending_stop_quantity != null && ` · pending stop qty ${position.pending_stop_quantity}`}
                              {position.protective_order_id && ` · order ${position.protective_order_id}`}
                            </div>
                            {position.error && <div className="mt-1 text-amber-700">{position.error}</div>}
                          </div>
                          <span className="flex items-start gap-2">
                            <span
                              className={position.status === "DEGRADED" ? "text-rose-700" : position.status === "PAUSED_BY_USER" ? "text-amber-700" : "text-slate-500"}
                              title={position.status === "PAUSED_BY_USER" ? "The protective stop was cancelled manually. Resume it explicitly." : undefined}
                            >
                              {positionStatusLabel(position.status)}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <section className="rounded-lg border border-slate-200 p-3" aria-label="Pending eligible SELL orders">
                    <h4 className="text-xs font-semibold text-slate-800">Pending eligible SELL orders</h4>
                    {pendingSellOrders.length === 0 ? (
                      <p className="mt-1 text-xs text-slate-500">None detected. Auto RM protects confirmed net short positions, not unfilled SELL quantity.</p>
                    ) : (
                      <ul className="mt-2 space-y-2 text-xs">
                        {pendingSellOrders.map((order) => (
                          <li key={order.order_id} className="min-w-0 rounded-lg bg-slate-50 p-2 break-words">
                            <strong className="break-all">{order.tradingsymbol}</strong>
                            {` · ${order.strike} ${order.option_type} · ${order.expiry} · ${order.product}`}
                            <div className="mt-1 text-slate-500">
                              Order <span className="break-all">{order.order_id}</span> · filled {order.filled_quantity}/{order.quantity} · pending {order.pending_quantity} · {order.status}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                  <details id="order-execution-optional" className="scroll-mt-4 rounded-lg border border-slate-200 px-3">
                    <summary className="cursor-pointer py-3 text-sm font-medium text-slate-700">Optional rules · contract filters and stop handling</summary>
                    <div className="space-y-4 pb-3">
                      <p className="text-xs text-slate-500">Most accounts can leave these defaults unchanged. Adjust them only to narrow eligible contracts or change broker-failure handling.</p>
                      <ChoiceList label="Option segments" options={featureStatus?.constraints?.eligible_segments || ["NFO-OPT", "BFO-OPT"]} values={draft.segments} onChange={(values) => update("segments", values)} />
                      <ChoiceList label="Option exchanges" options={featureStatus?.constraints?.eligible_exchanges || ["NFO", "BFO"]} values={draft.eligible_exchanges || []} onChange={(values) => update("eligible_exchanges", values)} />
                      <ChoiceList label="Option types" options={["CE", "PE"]} values={draft.option_types} onChange={(values) => update("option_types", values)} />
                      <ToggleRow
                        label="Also protect existing short positions"
                        hint="Confirm this separately when saving."
                        checked={draft.adopt_existing_positions}
                        onChange={(value) => update("adopt_existing_positions", value)}
                      />
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Stop limit offset (ticks)">
                          <input className={inputClass} type="number" min="1" max="20" step="1" value={draft.limit_offset_ticks} onChange={(event) => update("limit_offset_ticks", Number(event.target.value))} />
                        </Field>
                        <Field label="Stop rejection">
                          <select className={inputClass} value={draft.rejection_behavior} onChange={(event) => update("rejection_behavior", event.target.value)}>
                            <option value="degraded">Keep enabled and report DEGRADED</option>
                            <option value="stop_new_protection">Stop new attempts and report DEGRADED</option>
                          </select>
                        </Field>
                        <Field label="Broker connection loss">
                          <select className={inputClass} value={draft.connectivity_behavior} onChange={(event) => update("connectivity_behavior", event.target.value)}>
                            <option value="degraded">Keep enabled and report DEGRADED</option>
                            <option value="stop_new_protection">Stop new attempts and report DEGRADED</option>
                          </select>
                        </Field>
                      </div>
                    </div>
                  </details>
                </div>
              )}

              <details id="order-execution-activity" className="scroll-mt-4 border-t border-slate-200 pt-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-800">Recent activity · today</summary>
                {currentDayEvents.length === 0 ? (
                  <p className="py-2 text-xs text-slate-500">No activity recorded for this IST day.</p>
                ) : (
                  <ul className="max-h-40 space-y-2 overflow-auto py-2">
                    {currentDayEvents.slice(0, 10).map((item, index) => (
                      <li key={`${item.broker_order_id || item.event_type}-${item.created_at || index}`} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                        <span className="font-medium text-slate-700">{item.trading_symbol || item.event_type || item.status}</span>
                        <span className="text-slate-500">{item.status || item.order_status} · {eventTime(item.created_at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </details>

              <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-3 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={reloadFeature} disabled={saving}>Refresh status</Button>
                <Button type="button" onClick={save} disabled={saving || loadingDialog}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save {title}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
