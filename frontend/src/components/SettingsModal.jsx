import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import AdminDialogNavigation from "@/components/AdminDialogNavigation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { api } from "@/lib/api";
import { toast } from "sonner";
import { Settings2, Bell, Clock, Database, LayoutGrid, Activity, Shield } from "lucide-react";
import { loadOISettings, saveOISettings, DEFAULT_OI_SETTINGS } from "@/lib/oiSettings";
import { settingsAreWritable } from "@/lib/settingsWriteGuard";
import { countChangedSettings } from "@/lib/settingsSnapshot";
import {
  ATM_DISTANCE_GUIDE_MAX_INTERVAL_PCT,
  ATM_DISTANCE_GUIDE_MIN_INTERVAL_PCT,
  isValidAtmDistanceGuideInterval,
} from "@/lib/atmDistanceGuides";
import InfoTip from "@/components/InfoTip";
import OrderExecutionAdminSettings from "@/components/OrderExecutionAdminSettings";

import { DESK_IDS, isMcxMajorId } from "@/lib/universe";

const ALL_INDICES = DESK_IDS;
const HARD_ADMIN_PAGES = new Set([]);
const DASHBOARD_PAGES = [
  { id: "oi-change", label: "OI Change" },
  { id: "open-interest", label: "Open Interest" },
  { id: "strike-table", label: "Strike Table" },
  { id: "sell-candidates", label: "Sell Candidates", hardAdmin: true },
  { id: "buildup", label: "Build-up" },
  { id: "positions", label: "Positions" },
  { id: "alerts", label: "Alerts" },
  { id: "activity", label: "Activity" },
  { id: "holidays", label: "Events" },
  { id: "straddle", label: "Straddle" },
  { id: "index-events", label: "Index Risk" },
  { id: "cas", label: "CAS Expiry" },
  { id: "market-intel", label: "Market Intelligence" },
  { id: "adrs", label: "Global Markets" },
];
const ALL_PAGE_IDS = DASHBOARD_PAGES.map((p) => p.id);
const VALID_PAGE_IDS = new Set(ALL_PAGE_IDS);
const LAST_DESK_SAVE_KEY = "oiSettingsStatus.lastDeskSaveAt";
const LAST_DEVICE_SAVE_KEY = "oiSettingsStatus.lastDeviceSaveAt";
const SETTINGS_PANES = [
  { id: "alerts", label: "Alerts", hint: "OI reversal, tracked names, today focus" },
  { id: "market", label: "Market timing", hint: "Hours, CAS IEP preview, session TTL", admin: true },
  { id: "data", label: "Data collection", hint: "OI / straddle / positions poll", admin: true },
  { id: "pages", label: "Dashboard pages", hint: "Public vs admin ticks, OI extras", admin: true },
  { id: "signals", label: "Chart signals", hint: "Huge shift, gamma, velocity, lots" },
  { id: "execution", label: "Order Execution", hint: "Availability, defaults, live safety", admin: true },
];

function readSavedAt(key) {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function storeSavedAt(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // The save itself has succeeded; this timestamp is only a convenience.
  }
}

function formatSavedAt(value) {
  if (!value) return "Not recorded";
  return new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }) + " IST";
}

function normalizeLoadedSettings(d) {
  const next = { ...(d || {}) };
  for (const key of [
    "threshold_pct",
    "cooldown_seconds",
    "compare_minutes",
    "oi_poll_interval_seconds",
    "straddle_poll_interval_seconds",
    "positions_poll_interval_seconds",
    "market_intel_ingest_seconds",
    "market_intel_retention_days",
    "market_intel_min_history_days",
    "admin_session_ttl_minutes",
    "alert_toast_opacity",
    "overnight_popup_opacity",
    "market_intel_popup_opacity",
  ]) {
    if (next[key] == null || next[key] === "") continue;
    const n = key === "threshold_pct" ? parseFloat(next[key]) : parseInt(next[key], 10);
    if (Number.isFinite(n)) next[key] = n;
  }
  next.atm_distance_guides_enabled = typeof next.atm_distance_guides_enabled === "boolean"
    ? next.atm_distance_guides_enabled
    : true;
  const guideInterval = Number(next.atm_distance_guide_interval_pct);
  next.atm_distance_guide_interval_pct = isValidAtmDistanceGuideInterval(guideInterval)
    ? guideInterval
    : 0.5;
  return next;
}

export default function SettingsModal({
  open,
  onOpenChange,
  onSaved,
  onLocalSaved,
  isAdmin = false,
}) {
  const [settings, setSettings] = useState(null);
  const [knownIndices, setKnownIndices] = useState(DESK_IDS);
  const [local, setLocal] = useState(loadOISettings());
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [savedDeskSettings, setSavedDeskSettings] = useState(null);
  const [savedLocalSettings, setSavedLocalSettings] = useState(null);
  const [lastDeskSavedAt, setLastDeskSavedAt] = useState(() => readSavedAt(LAST_DESK_SAVE_KEY));
  const [lastDeviceSavedAt, setLastDeviceSavedAt] = useState(() => readSavedAt(LAST_DEVICE_SAVE_KEY));
  const [lastLoadedAt, setLastLoadedAt] = useState(null);
  const [saveError, setSaveError] = useState("");
  const [pane, setPane] = useState("alerts");
  const [orderExecutionDirty, setOrderExecutionDirty] = useState(false);

  const changePane = (nextPane) => {
    if (nextPane === pane) return;
    if (
      pane === "execution"
      && orderExecutionDirty
      && !window.confirm("Order Execution has unsaved changes. Discard them and leave this tile?")
    ) return;
    setOrderExecutionDirty(false);
    setPane(nextPane);
  };

  const changeModalOpen = (nextOpen) => {
    if (
      !nextOpen
      && pane === "execution"
      && orderExecutionDirty
      && !window.confirm("Order Execution has unsaved changes. Discard them and close Admin configuration?")
    ) return;
    if (!nextOpen) setOrderExecutionDirty(false);
    onOpenChange(nextOpen);
  };

  useEffect(() => {
    if (!open) return;
    setLoadError(null);
    setSaveError("");
    setSettings(null);
    const storedLocal = loadOISettings();
    setLocal(storedLocal);
    setSavedLocalSettings(storedLocal);
    api.get("/settings", {
      params: { _: Date.now(), reload: 1 },
      headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
    })
      .then((r) => {
        const d = normalizeLoadedSettings(r.data || {});
        setSettings(d);
        setSavedDeskSettings(d);
        setLastLoadedAt(Date.now());
        const enabled = Array.isArray(d.enabled_indices) ? d.enabled_indices : [];
        const known = Array.isArray(d.known_indices) ? d.known_indices : [];
        const pool = [...new Set([...known, ...enabled])].filter(Boolean);
        if (pool.length) setKnownIndices(pool);
        const kiteLots = d.lot_sizes && typeof d.lot_sizes === "object" ? d.lot_sizes : {};
        const lotSize = { ...storedLocal.lotSize };
        Object.entries(kiteLots).forEach(([k, v]) => {
          const n = Number(v);
          if (k && n > 0 && !lotSize[k]) lotSize[k] = n;
        });
        const nextLocal = { ...storedLocal, lotSize };
        setLocal(nextLocal);
        if (saveOISettings(nextLocal)) {
          setSavedLocalSettings(nextLocal);
        } else {
          setSaveError("Could not sync saved lot sizes to this browser. Check browser storage permissions.");
        }
      })
      .catch((e) => {
        setLoadError(e?.response?.data?.detail || e.message || "Failed to load settings");
        // Provide sensible defaults so the modal is still usable.
        setSettings({
          threshold_pct: 15,
          compare_minutes: 3,
          cooldown_seconds: 120,
          enabled_indices: DESK_IDS,
          straddle_enabled_indices: ["NIFTY", "SENSEX"],
          oi_poll_interval_seconds: 15,
          straddle_poll_interval_seconds: 15,
          positions_poll_interval_seconds: 2,
          market_open_ist: "09:15",
          market_close_ist: "15:40",
          second_session_ist: "12:00",
          expire_admin_on_market_close: false,
          admin_session_ttl_minutes: 480,
          alert_enabled_indices: ["NIFTY"],
          weekday_dashboard_defaults: { "0": "NIFTY", "1": "NIFTY", "2": "SENSEX", "3": "SENSEX", "4": "NIFTY" },
          show_strike_range: false,
          show_market_memory: true,
          visible_pages: DASHBOARD_PAGES
            .filter((p) => !p.hardAdmin && p.id !== "cas")
            .map((p) => p.id),
          admin_visible_pages: ALL_PAGE_IDS,
          show_writer_defense: true,
          show_suggestion: true,
          show_chart_signals: false,
          atm_distance_guides_enabled: true,
          atm_distance_guide_interval_pct: 0.5,
          position_mark_glow_after_close: true,
          position_mark_glow_pct: 1,
          alert_toast_opacity: 90,
          overnight_popup_opacity: 92,
          market_intel_popup_opacity: 92,
        });
      });
  }, [open, isAdmin, loadAttempt]);

  const toggleIndex = (idx) => {
    const cur = new Set(settings.enabled_indices || []);
    if (cur.has(idx)) {
      if (cur.size <= 1) {
        toast.error("Keep at least one tracked index");
        return;
      }
      cur.delete(idx);
    } else cur.add(idx);
    setSettings({
      ...settings,
      enabled_indices: Array.from(cur),
    });
  };

  const toggleAlertIndex = (idx) => {
    const cur = new Set(settings.alert_enabled_indices || []);
    if (cur.has(idx)) {
      if (cur.size <= 1) {
        toast.error("Keep at least one alert index");
        return;
      }
      cur.delete(idx);
    } else cur.add(idx);
    setSettings({ ...settings, alert_enabled_indices: Array.from(cur) });
  };

  const toggleVisiblePage = (pageId) => {
    if (HARD_ADMIN_PAGES.has(pageId) || DASHBOARD_PAGES.find((page) => page.id === pageId)?.hardAdmin) return;
    const cur = new Set(Array.isArray(settings.visible_pages) ? settings.visible_pages : ALL_PAGE_IDS);
    for (const id of HARD_ADMIN_PAGES) cur.delete(id);
    if (cur.has(pageId)) {
      if (cur.size <= 1) {
        toast.error("Keep at least one public page visible");
        return;
      }
      cur.delete(pageId);
    } else cur.add(pageId);
    setSettings({ ...settings, visible_pages: Array.from(cur) });
  };

  const toggleAdminPage = (pageId) => {
    const cur = new Set(
      Array.isArray(settings.admin_visible_pages) && settings.admin_visible_pages.length
        ? settings.admin_visible_pages
        : ALL_PAGE_IDS,
    );
    if (cur.has(pageId)) {
      if (cur.size <= 1) {
        toast.error("Keep at least one page on your dashboard");
        return;
      }
      cur.delete(pageId);
    } else cur.add(pageId);
    setSettings({ ...settings, admin_visible_pages: Array.from(cur) });
  };

  const setLocalField = (k, v) => setLocal((prev) => ({ ...prev, [k]: v }));
  const setLot = (idx, v) => setLocal((prev) => ({ ...prev, lotSize: { ...prev.lotSize, [idx]: v } }));

  const savePersonalSettings = async () => {
    setSaving(true);
    setSaveError("");
    try {
      if (!saveOISettings(local)) {
        throw new Error("Could not save personal settings to this browser. Check browser storage permissions and retry.");
      }
      setSavedLocalSettings(local);
      const savedAt = Date.now();
      setLastDeviceSavedAt(savedAt);
      storeSavedAt(LAST_DEVICE_SAVE_KEY, savedAt);
      onLocalSaved?.(local);
      toast.success("Personal thresholds saved on this device");
    } catch (e) {
      const message = e?.response?.data?.detail || e.message || "Unexpected save error";
      setSaveError(`Personal save failed: ${message}`);
      toast.error("Failed to save personal thresholds: " + message);
    } finally {
      setSaving(false);
    }
  };

  const saveDeskSettings = async () => {
    if (!settingsAreWritable({ loaded: settings !== null, error: loadError })) {
      const message = "Saved desk settings could not be loaded. Retry before saving.";
      setSaveError(`Desk save failed: ${message}`);
      toast.error(message);
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      const knownIndexSet = new Set(knownIndices);
      const enabledIndices = (settings.enabled_indices || []).filter((index) => knownIndexSet.has(index));
      const alertIndices = (settings.alert_enabled_indices || []).filter((index) => knownIndexSet.has(index));
      if (!enabledIndices.length || !alertIndices.length) {
        throw new Error("Select at least one currently available index for tracking and alerts.");
      }
      const guideInterval = Number(settings.atm_distance_guide_interval_pct);
      if (!isValidAtmDistanceGuideInterval(guideInterval)) {
        throw new Error(
          `ATM guide interval must be between ${ATM_DISTANCE_GUIDE_MIN_INTERVAL_PCT}% and ${ATM_DISTANCE_GUIDE_MAX_INTERVAL_PCT}% in 0.25% steps.`,
        );
      }
      let positionsPoll = parseInt(settings.positions_poll_interval_seconds, 10);
      if (!Number.isFinite(positionsPoll)) positionsPoll = 2;
      positionsPoll = Math.min(3600, Math.max(1, positionsPoll));
      const payload = {
        threshold_pct: settings.threshold_pct,
        cooldown_seconds: settings.cooldown_seconds,
        compare_minutes: settings.compare_minutes,
        enabled_indices: enabledIndices,
        alert_enabled_indices: alertIndices,
        weekday_dashboard_defaults: settings.weekday_dashboard_defaults || { "0": "NIFTY", "1": "NIFTY", "2": "SENSEX", "3": "SENSEX", "4": "NIFTY" },
        lot_sizes: local.lotSize || {},
        oi_poll_interval_seconds: settings.oi_poll_interval_seconds,
        straddle_poll_interval_seconds: settings.straddle_poll_interval_seconds,
        positions_poll_interval_seconds: positionsPoll,
        market_open_ist: settings.market_open_ist,
        market_close_ist: settings.market_close_ist,
        second_session_ist: settings.second_session_ist,
        cas_iep_enabled: settings.cas_iep_enabled !== false,
        cas_iep_start_ist: settings.cas_iep_start_ist || "15:20",
        cas_iep_end_ist: settings.cas_iep_end_ist || "15:30",
        cas_iep_interval_seconds: settings.cas_iep_interval_seconds ?? 5,
        cas_iep_force: !!settings.cas_iep_force,
        expire_admin_on_market_close: settings.expire_admin_on_market_close,
        admin_session_ttl_minutes: settings.admin_session_ttl_minutes,
        mcx_desk_on: !!settings.mcx_desk_on,
        show_strike_range: settings.show_strike_range,
        show_market_memory: settings.show_market_memory !== false,
        show_writer_defense: settings.show_writer_defense,
        show_suggestion: settings.show_suggestion !== false,
        show_chart_signals: settings.show_chart_signals,
        atm_distance_guides_enabled: settings.atm_distance_guides_enabled !== false,
        atm_distance_guide_interval_pct: guideInterval,
        position_mark_glow_after_close: settings.position_mark_glow_after_close !== false,
        position_mark_glow_pct: (() => {
          const v = Number(settings.position_mark_glow_pct);
          return Number.isFinite(v) && v >= 0.01 ? v : 1;
        })(),
        alert_toast_opacity: settings.alert_toast_opacity ?? 90,
        overnight_popup_opacity: settings.overnight_popup_opacity ?? 92,
        market_intel_popup_opacity: settings.market_intel_popup_opacity ?? 92,
        market_intel_ingest_seconds: settings.market_intel_ingest_seconds,
        market_intel_retention_days: settings.market_intel_retention_days,
        market_intel_min_history_days: settings.market_intel_min_history_days,
        market_intel_popup_enabled: settings.market_intel_popup_enabled !== false,
        visible_pages: Array.from(new Set(
          (Array.isArray(settings.visible_pages) ? settings.visible_pages : [])
            .filter((id) => VALID_PAGE_IDS.has(id) && !HARD_ADMIN_PAGES.has(id)
              && !DASHBOARD_PAGES.find((page) => page.id === id)?.hardAdmin),
        )),
        admin_visible_pages: Array.from(new Set(
          (Array.isArray(settings.admin_visible_pages) && settings.admin_visible_pages.length
            ? settings.admin_visible_pages
            : ALL_PAGE_IDS
          ).filter((id) => VALID_PAGE_IDS.has(id) && !HARD_ADMIN_PAGES.has(id)),
        )),
      };
      if (!payload.visible_pages.length) throw new Error("Keep at least one public page visible");
      if (!payload.admin_visible_pages.length) throw new Error("Keep at least one page on your dashboard");
      const { data } = await api.post("/settings", payload);
      const saved = normalizeLoadedSettings(data || payload);
      setSettings(saved);
      setSavedDeskSettings(saved);
      const deskSavedAt = Date.now();
      setLastDeskSavedAt(deskSavedAt);
      storeSavedAt(LAST_DESK_SAVE_KEY, deskSavedAt);
      setLoadError(null);
      onSaved?.(saved);
      try {
        window.dispatchEvent(new CustomEvent("oi-settings-saved", { detail: saved }));
      } catch { /* noop */ }
      toast.success("Desk settings saved to server");
    } catch (e) {
      const message = e?.response?.data?.detail || e.message || "Unexpected save error";
      setSaveError(`Desk save failed: ${message}`);
      toast.error("Failed to save desk settings: " + message);
    } finally {
      setSaving(false);
    }
  };

  const resetLocal = () => {
    setLocal({ ...DEFAULT_OI_SETTINGS });
    toast.info("Browser-local thresholds reset; save to apply");
  };

  const deskDraft = settings ? { ...settings, lot_sizes: local.lotSize || {} } : null;
  const deskChangeCount = isAdmin
    ? countChangedSettings(deskDraft, savedDeskSettings)
    : 0;
  const personalChangeCount = countChangedSettings(local, savedLocalSettings);
  const deskDirty = deskChangeCount > 0;
  const deviceDirty = personalChangeCount > 0;
  const configurationLoaded = settings !== null && !loadError;
  const deskStatus = loadError
    ? "Unavailable"
    : deskDirty
      ? "Unsaved changes"
      : configurationLoaded
        ? "Loaded"
        : "Loading";
  const deviceStatus = deviceDirty ? "Unsaved changes" : "Saved in this browser";

  return (
    <Dialog open={open} onOpenChange={changeModalOpen}>
      <DialogContent data-testid="settings-modal" className="flex h-[min(90dvh,calc(100dvh-1rem))] max-h-[min(90dvh,calc(100dvh-1rem))] max-w-2xl min-w-0 flex-col gap-3 overflow-hidden max-sm:gap-2 max-sm:p-4 max-md:top-[max(0.5rem,env(safe-area-inset-top))] max-md:translate-y-0 max-md:w-[calc(100vw-1rem)]">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <Settings2 className="w-4 h-4" />
              {isAdmin ? "Admin configuration" : "Settings"}
            <AdminDialogNavigation />
          </DialogTitle>
          <DialogDescription>
            Pick a tile, then edit that group. Save shared desk settings and browser-local thresholds separately.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5 text-[10px]" data-testid="settings-storage-labels">
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">
            Desk configuration <b className="ml-1 text-slate-800">{isAdmin ? "Saved to server" : "Admin-managed"}</b>
          </span>
          <span className="rounded-full border border-blue-100 bg-blue-50 px-2 py-1 text-blue-700">
            Personal thresholds <b className="ml-1">Saved on this device</b>
          </span>
        </div>

        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
            loadError ? "border-rose-200 bg-rose-50 text-rose-800" : "border-slate-200 bg-slate-50 text-slate-700"
          }`}
          role={loadError ? "alert" : "status"}
          aria-live="polite"
          data-testid="settings-health"
        >
          <div className="min-w-0">
            <div className="font-semibold">
              {loadError ? "Configuration unavailable" : configurationLoaded ? "Configuration loaded" : "Loading configuration…"}
              {!loadError && (deskDirty || deviceDirty)
                ? <span className="ml-2 text-amber-700">Unsaved changes</span>
                : null}
            </div>
            <div className="mt-0.5 flex flex-wrap gap-x-3 text-[10px]">
              <span>Desk (server): <b>{deskStatus}</b></span>
              <span>Personal settings (this device): <b>{deviceStatus}</b></span>
            </div>
            <div className="mt-0.5 text-[10px]">
              {lastLoadedAt ? `Loaded ${formatSavedAt(lastLoadedAt)}` : "Load time not available"}
              {" · "}Last saved: desk {formatSavedAt(lastDeskSavedAt)}, device {formatSavedAt(lastDeviceSavedAt)}
            </div>
            {loadError ? (
              <p className="mt-1 break-words text-[11px]">{loadError} — saved desk settings are required before server changes can be saved.</p>
            ) : null}
            {saveError ? (
              <p className="mt-1 break-words text-[11px] text-rose-700" data-testid="settings-save-error">
                Save failed: {saveError}
              </p>
            ) : null}
          </div>
          {loadError ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
              Retry load
            </Button>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1" data-testid="settings-scroll-content">
        {loadError && (
          <div className="rounded-md bg-amber-50 px-3 py-2 text-[10px] text-amber-800">
            Fallback values are shown. Server settings cannot be saved until the saved configuration loads successfully.
          </div>
        )}

        {!settings ? (
          <div className="py-12 text-center text-xs text-slate-500">Loading settings…</div>
        ) : (
        <>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1" data-testid="settings-pane-tiles">
          {SETTINGS_PANES.filter((p) => !p.admin || isAdmin).map((p) => {
            const Icon = p.id === "alerts" ? Bell : p.id === "market" ? Clock : p.id === "data" ? Database : p.id === "pages" ? LayoutGrid : p.id === "execution" ? Shield : Activity;
            const on = pane === p.id;
            return (
              <button
                key={p.id}
                type="button"
                data-testid={`settings-pane-${p.id}`}
                aria-pressed={on}
                onClick={() => changePane(p.id)}
                className={`text-left rounded-lg border px-2.5 py-2 min-h-[3.5rem] ${
                  on ? "border-emerald-600 bg-emerald-50 shadow-sm" : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-900">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {p.label}
                </div>
                <div className="text-[10px] text-slate-500 leading-snug mt-0.5">{p.hint}</div>
              </button>
            );
          })}
        </div>
        <div className="space-y-6 pt-2">
          {pane === "alerts" ? (
          <section className="space-y-4">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
              Server-side OI reversal engine
            </div>
            <div>
              {isAdmin ? (
                <div className="mt-3 rounded-md border border-emerald-100 bg-emerald-50/50 p-3">
                  <Label className="text-xs uppercase tracking-wider text-slate-500 mb-1 block">Dashboard weekday default</Label>
                  <p className="mb-2 text-[10px] text-slate-500">Choose which index opens first on each trading day. This affects the dashboard only; it does not disable other indices.</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {[["0", "Mon"], ["1", "Tue"], ["2", "Wed"], ["3", "Thu"], ["4", "Fri"]].map(([key, label]) => (
                      <label key={key} className="text-[10px] font-semibold text-slate-600">
                        {label}
                        <select
                          className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-1 text-xs"
                          value={settings.weekday_dashboard_defaults?.[key] || (key === "2" || key === "3" ? "SENSEX" : "NIFTY")}
                          onChange={(e) => setSettings({ ...settings, weekday_dashboard_defaults: { ...(settings.weekday_dashboard_defaults || {}), [key]: e.target.value } })}
                        >
                          {["NIFTY", "SENSEX", "BANKNIFTY"].filter((idx) => knownIndices.includes(idx)).map((idx) => <option key={idx}>{idx}</option>)}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <Label className="text-xs uppercase tracking-wider text-slate-500 flex items-center gap-1">
                  OI change threshold
                  <InfoTip title="OI Change Threshold" testId="tip-threshold-pct">
                    The minimum % change in Call or Put OI that must occur (between the current snapshot and the compared one) before a reversal alert fires. Lower = more alerts, higher = only meaningful shifts.
                  </InfoTip>
                </Label>
                <span className="text-xs font-mono-data font-semibold">
                  {settings.threshold_pct ?? 15}%
                </span>
              </div>
              <Slider
                data-testid="slider-threshold"
                min={5}
                max={50}
                step={1}
                value={[settings.threshold_pct ?? 15]}
                onValueChange={(v) => setSettings({ ...settings, threshold_pct: v[0] })}
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <Label className="text-xs uppercase tracking-wider text-slate-500 flex items-center gap-1">
                  Compare with snapshot from
                  <InfoTip title="Compare Window" testId="tip-compare-min">
                    How many minutes back the reversal detector should look for the &quot;before&quot; snapshot. 3 min = quick reactions, 15+ min = smoother signals. Match this to your trading style.
                  </InfoTip>
                </Label>
                <span className="text-xs font-mono-data font-semibold">
                  {settings.compare_minutes ?? 3} min ago
                </span>
              </div>
              <Slider
                data-testid="slider-compare"
                min={1}
                max={30}
                step={1}
                value={[settings.compare_minutes ?? 3]}
                onValueChange={(v) => setSettings({ ...settings, compare_minutes: v[0] })}
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <Label className="text-xs uppercase tracking-wider text-slate-500 flex items-center gap-1">
                  Alert cooldown
                  <InfoTip title="Cooldown between alerts" testId="tip-cooldown">
                    Silences repeat alerts of the same kind for N seconds. Prevents notification spam when OI is trending. Start with 120 s (2 min); raise if you get too many, lower if you want faster warnings.
                  </InfoTip>
                </Label>
                <span className="text-xs font-mono-data font-semibold">
                  {settings.cooldown_seconds ?? 120}s
                </span>
              </div>
              <Slider
                data-testid="slider-cooldown"
                min={30}
                max={600}
                step={30}
                value={[settings.cooldown_seconds ?? 120]}
                onValueChange={(v) => setSettings({ ...settings, cooldown_seconds: v[0] })}
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-3 mb-2">
                <Label className="text-xs uppercase tracking-wider text-slate-500">
                  Tracked indices (polled every cycle). Unchecking stops the poll; the name stays in Admin settings while it is Enabled in Index management.
                </Label>
                <label className="inline-flex items-center gap-2 text-[12px] font-semibold text-slate-700" data-testid="settings-mcx-desk-toggle">
                  MCX
                  <Switch
                    checked={!!settings.mcx_desk_on}
                    onCheckedChange={(on) => setSettings({ ...settings, mcx_desk_on: !!on })}
                  />
                </label>
              </div>
              <p className="text-[11px] text-slate-500 mb-2">
                {settings.mcx_desk_on
                  ? "MCX on — only names you Enable (Gold, Crude, …) are polled."
                  : "MCX off — no commodity data. Use Index management to Enable a name after turning this on."}
              </p>
              <div className="space-y-1.5">
                {knownIndices.filter((idx) => settings.mcx_desk_on || !isMcxMajorId(idx)).map((idx) => (
                  <label
                    key={idx}
                    className="flex items-center gap-2 py-1 px-2 rounded-sm hover:bg-slate-50 cursor-pointer"
                  >
                    <Checkbox
                      data-testid={`enabled-${idx}`}
                      checked={settings.enabled_indices?.includes(idx)}
                      onCheckedChange={() => toggleIndex(idx)}
                    />
                    <span className="text-sm font-medium">{idx}</span>
                  </label>
                ))}
              </div>
              {isAdmin ? (
                <button
                  type="button"
                  className="mt-2 text-[11px] font-semibold text-emerald-700 hover:underline"
                  onClick={() => {
                    onOpenChange(false);
                    try { window.dispatchEvent(new CustomEvent("oi-admin-open-indices")); } catch (_) {}
                  }}
                >
                  Discover more indices from the broker…
                </button>
              ) : null}
            </div>

            <div>
              <Label className="text-xs uppercase tracking-wider text-slate-500 mb-1 block flex items-center gap-1">
                Alert focus indices (today)
                <InfoTip title="Weekday alert defaults">
                  Defaults: Mon/Tue/Fri → NIFTY · Wed/Thu → SENSEX (weekly expiry focus).
                  Changing this saves an override for today only — resets to weekday default on the next day.
                  Tracked indices may still load OI for other indices; toast / sound / Telegram alerts fire only for the checked focus list.
                </InfoTip>
              </Label>
              <div className="text-[10px] text-slate-500 mb-2">
                {settings.alert_indices_override_date
                  ? `Manual override for ${settings.alert_indices_override_date} (resets tomorrow)`
                  : "Using weekday default — edit to override for today"}
              </div>
              <div className="space-y-1.5">
                {knownIndices.map((idx) => (
                  <label
                    key={`alert-${idx}`}
                    className="flex items-center gap-2 py-1 px-2 rounded-sm hover:bg-slate-50 cursor-pointer"
                  >
                    <Checkbox
                      data-testid={`alert-enabled-${idx}`}
                      checked={(settings.alert_enabled_indices || []).includes(idx)}
                      onCheckedChange={() => toggleAlertIndex(idx)}
                    />
                    <span className="text-sm font-medium">{idx}</span>
                  </label>
                ))}
              </div>
            </div>
            {isAdmin ? (
              <div className="space-y-3">
                <div className="flex justify-between mb-1">
                  <Label className="text-xs uppercase tracking-wider text-slate-500">Desktop alert opacity</Label>
                  <span className="text-xs font-mono-data font-semibold">{settings.alert_toast_opacity ?? 90}%</span>
                </div>
                <Slider
                  data-testid="slider-alert-toast-opacity"
                  min={60}
                  max={100}
                  step={1}
                  value={[settings.alert_toast_opacity ?? 90]}
                  onValueChange={(v) => setSettings({ ...settings, alert_toast_opacity: v[0] })}
                />
                <p className="mt-1 text-[10px] text-slate-500">Controls ordinary desktop alerts and the mobile alert tray. Huge OI Shift stays separate.</p>
                <div className="pt-2 border-t border-slate-100">
                  <Label className="text-xs uppercase tracking-wider text-slate-500">Floating popup opacity</Label>
                  <div className="mt-2 space-y-2.5">
                    {[
                      ["Overnight carry", "overnight_popup_opacity"],
                      ["Market Intel", "market_intel_popup_opacity"],
                    ].map(([label, key]) => (
                      <div key={key}>
                        <div className="flex justify-between text-[11px] text-slate-600"><span>{label}</span><span className="font-mono-data font-semibold">{settings[key] ?? 92}%</span></div>
                        <Slider min={60} max={100} step={1} value={[settings[key] ?? 92]} onValueChange={(v) => setSettings({ ...settings, [key]: v[0] })} data-testid={`slider-${key}`} />
                      </div>
                    ))}
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">Applies to each docked popup and its minimized chip on desktop and mobile.</p>
                </div>
              </div>
            ) : null}
          </section>
          ) : null}

          {isAdmin && pane === "market" ? (
              <section className="space-y-4 pt-2">
                <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
                  Market hours &amp; admin policy (Admin Only)
                </div>
                <div className="text-xs text-slate-500">
                  Index F&amp;O closes at 15:40 IST under CAS rules (from 2026-08-03). Equity CAS stocks stop at 15:15; other equities at 15:30. This app polls OI until the close you set below.
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs uppercase tracking-wider text-slate-500 mb-1 block">Market open (IST)</Label>
                    <Input
                      data-testid="market-open-ist"
                      type="time"
                      value={settings.market_open_ist || "09:15"}
                      onChange={(e) => setSettings({ ...settings, market_open_ist: e.target.value })}
                      className="h-9"
                    />
                  </div>
                  <div>
                    <Label className="text-xs uppercase tracking-wider text-slate-500 mb-1 block">Market close (IST)</Label>
                    <Input
                      data-testid="market-close-ist"
                      type="time"
                      value={settings.market_close_ist || "15:40"}
                      onChange={(e) => setSettings({ ...settings, market_close_ist: e.target.value })}
                      className="h-9"
                    />
                  </div>
                  <div className="col-span-2">
                    <Label className="text-xs uppercase tracking-wider text-slate-500 mb-1 block">
                      2nd session notify (IST)
                    </Label>
                    <Input
                      data-testid="second-session-ist"
                      type="time"
                      value={settings.second_session_ist || "12:00"}
                      onChange={(e) => setSettings({ ...settings, second_session_ist: e.target.value })}
                      className="h-9 max-w-[12rem]"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Big clock toast + desktop notify at this time (default 12:00).
                    </p>
                  </div>
                </div>
                <div className="rounded-md border border-slate-200 p-3 space-y-2" data-testid="cas-iep-config">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox
                      data-testid="cas-iep-enabled"
                      checked={settings.cas_iep_enabled !== false}
                      onCheckedChange={(ck) => setSettings({ ...settings, cas_iep_enabled: !!ck })}
                    />
                    <span className="text-sm font-medium">Show CAS indicative close (IEP) in the header</span>
                  </label>
                  <p className="text-[10px] text-slate-500">
                    IEP is the broker quote <code>indicative_close_price</code> under LTP on header index tiles
                    (<code>ticker-*-iep</code>) and as Indicative Close on the sidebar spot. It never replaces LTP.
                    Default window 15:20–15:30 IST (broker IEP stops when the cash close settles). Off = no extra Quote calls. Preview now shows that UI at the current time so you can test without waiting for CAS.
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-[10px] uppercase text-slate-500">IEP start</Label>
                      <Input type="time" data-testid="cas-iep-start" className="h-8" value={settings.cas_iep_start_ist || "15:20"} onChange={(e) => setSettings({ ...settings, cas_iep_start_ist: e.target.value })} />
                    </div>
                    <div>
                      <Label className="text-[10px] uppercase text-slate-500">IEP end</Label>
                      <Input type="time" data-testid="cas-iep-end" className="h-8" value={settings.cas_iep_end_ist || "15:30"} onChange={(e) => setSettings({ ...settings, cas_iep_end_ist: e.target.value })} />
                    </div>
                    <div>
                      <Label className="text-[10px] uppercase text-slate-500">Quote interval (s)</Label>
                      <Input type="number" min={5} max={60} data-testid="cas-iep-interval" className="h-8" value={settings.cas_iep_interval_seconds ?? 5} onChange={(e) => setSettings({ ...settings, cas_iep_interval_seconds: Number(e.target.value) || 5 })} />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer pt-1">
                    <Checkbox
                      data-testid="cas-iep-force"
                      checked={!!settings.cas_iep_force}
                      onCheckedChange={(ck) => setSettings({ ...settings, cas_iep_force: !!ck })}
                    />
                    <span className="text-sm font-medium">Preview IEP UI now (ignore the clock)</span>
                  </label>
                </div>
                <label className="flex items-center gap-2 py-1 cursor-pointer">
                  <Checkbox
                    data-testid="expire-admin-on-close"
                    checked={!!settings.expire_admin_on_market_close}
                    onCheckedChange={(ck) => setSettings({ ...settings, expire_admin_on_market_close: !!ck })}
                  />
                  <span className="text-sm">Expire admin sessions on market close (off by default)</span>
                </label>
                <label className="flex items-center gap-2 py-1 cursor-pointer">
                  <Checkbox
                    data-testid="position-mark-glow-after-close"
                    checked={settings.position_mark_glow_after_close !== false}
                    onCheckedChange={(ck) => setSettings({ ...settings, position_mark_glow_after_close: !!ck })}
                  />
                  <span className="text-sm">Keep near-ATM position glow after market close</span>
                  <span className="ml-1 inline-flex items-center gap-1 text-[10px] font-mono-data" title="Chart position markers">
                    <b className="rounded-sm border border-rose-200 bg-rose-50 px-1 text-rose-700">S</b>
                    <span className="text-slate-500">short</span>
                    <b className="rounded-sm border border-blue-200 bg-blue-50 px-1 text-blue-700">L</b>
                    <span className="text-slate-500">long</span>
                  </span>
                </label>
                <div className="text-[10px] text-slate-500 -mt-1 pl-6">
                  Off stops the chart ring at the Market close time above; it does not add a second clock.
                </div>
                <div className="ml-6 max-w-xs">
                  <Label className="text-xs uppercase tracking-wider text-slate-500 mb-1 block">S / L glow distance from spot (%)</Label>
                  <Input
                    data-testid="position-mark-glow-pct"
                    type="number"
                    min={0.01}
                    max={5}
                    step={0.01}
                    value={settings.position_mark_glow_pct ?? 1}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setSettings({ ...settings, position_mark_glow_pct: raw === "" ? "" : Number(raw) });
                    }}
                    className="h-8 font-mono-data"
                  />
                  <p className="mt-1 text-[10px] text-slate-500">0.01%–5%. Only marks within this distance of the live spot get the slow red S / blue L aura. Default: 1%.</p>
                </div>
                <label className="flex items-center gap-2 py-1 cursor-pointer">
                  <Checkbox
                    data-testid="show-strike-range"
                    checked={!!settings.show_strike_range}
                    onCheckedChange={(ck) => setSettings({ ...settings, show_strike_range: !!ck })}
                  />
                  <span className="text-sm">Show Strike Range steppers in sidebar</span>
                </label>
                <div className="text-[10px] text-slate-500 -mt-1 pl-6">
                  Off by default. When on, Min/Max ± controls the OI chart window directly (step = index strike size).
                </div>
                <div>
                  <Label className="text-xs uppercase tracking-wider text-slate-500 mb-1 block">Admin session TTL (minutes)</Label>
                  <Input
                    data-testid="admin-session-ttl"
                    type="number"
                    min={30}
                    max={1440}
                    value={settings.admin_session_ttl_minutes ?? 480}
                    onChange={(e) => setSettings({ ...settings, admin_session_ttl_minutes: Number(e.target.value) || 480 })}
                    className="h-9"
                  />
                </div>
              </section>
          ) : null}

          {isAdmin && pane === "data" ? (
              <section className="space-y-4 pt-2">
                <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
                  Data collection
                </div>
                <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                  <div><div className="text-xs font-medium text-slate-800">Market Memory</div><div className="text-[10px] text-slate-500">Show this historical level-memory panel on OI Change for all desk users.</div></div>
                  <Switch checked={settings.show_market_memory !== false} onCheckedChange={(checked) => setSettings({ ...settings, show_market_memory: !!checked })} data-testid="show-market-memory" />
                </div>
                <div>
                  <Label className="text-xs uppercase tracking-wider text-slate-500 mb-2 block flex items-center gap-1">
                    OI Data Pull Interval
                    <InfoTip title="OI Poll Interval">
                      How frequently to pull OI data from the market. Options: 15s (frequent), 30s (balanced), 60s (conservative).
                    </InfoTip>
                  </Label>
                  <div className="flex gap-2">
                    {[15, 30, 60].map((val) => (
                      <Button
                        key={val}
                        variant={settings.oi_poll_interval_seconds === val ? "default" : "outline"}
                        size="sm"
                        onClick={() => setSettings({ ...settings, oi_poll_interval_seconds: val })}
                        className="flex-1 text-xs"
                      >
                        {val}s
                      </Button>
                    ))}
                  </div>
                </div>

                <div>
                  <Label className="text-xs uppercase tracking-wider text-slate-500 mb-2 block flex items-center gap-1">
                    Straddle Data Pull Interval
                    <InfoTip title="Straddle Poll Interval">
                      How often the straddle chart and sampler pull ATM premium. Uses this value as-is (15 / 30 / 60 / 120 seconds).
                    </InfoTip>
                  </Label>
                  <div className="flex gap-2">
                    {[15, 30, 60, 120].map((val) => (
                      <Button
                        key={val}
                        variant={settings.straddle_poll_interval_seconds === val ? "default" : "outline"}
                        size="sm"
                        onClick={() => setSettings({ ...settings, straddle_poll_interval_seconds: val })}
                        className="flex-1 text-xs"
                        data-testid={`straddle-poll-${val}`}
                      >
                        {val}s
                      </Button>
                    ))}
                  </div>
                </div>

                <div>
                  <Label className="text-xs uppercase tracking-wider text-slate-500 mb-2 block flex items-center gap-1">
                    Positions Auto-Refresh (seconds)
                    <InfoTip title="Positions Poll Interval">
                      Target time between the starts of consecutive Positions requests. A slow broker response does not add another full wait, and requests never overlap. Header Today P&L uses the same poll. Very short intervals make frequent broker requests; increase it to reduce request volume. Whole seconds, 1–3600. Default 2.
                    </InfoTip>
                  </Label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={3600}
                      step={1}
                      value={settings.positions_poll_interval_seconds ?? 2}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") {
                          setSettings({ ...settings, positions_poll_interval_seconds: "" });
                          return;
                        }
                        const n = parseInt(raw, 10);
                        if (!Number.isFinite(n)) return;
                        setSettings({ ...settings, positions_poll_interval_seconds: n });
                      }}
                      onBlur={() => {
                        let n = parseInt(settings.positions_poll_interval_seconds, 10);
                        if (!Number.isFinite(n)) n = 2;
                        n = Math.min(3600, Math.max(1, n));
                        setSettings({ ...settings, positions_poll_interval_seconds: n });
                      }}
                      className="w-28 h-8 text-sm font-mono-data"
                      data-testid="positions-poll-seconds"
                    />
                    <span className="text-xs text-slate-500">seconds</span>
                  </div>
                  <p className="mt-1 text-[10px] leading-snug text-slate-500">
                    Target interval between request starts. Slow responses won’t overlap; if one takes longer than this value, the next request starts as soon as it finishes.
                  </p>
                </div>

                <p className="text-xs leading-5 text-slate-500">
                  Straddle history is collected automatically for every enabled index.
                </p>
              </section>
          ) : null}

          {isAdmin && pane === "pages" ? (
              <section className="space-y-4 pt-2">
                <div className="text-xs text-slate-500">
                  Tick <b>Public</b> to show a page to guests. Tick <b>Admin</b> to keep it on your own desk.
                  They are independent — you can hide a page from yourself without hiding it from guests, and the other way around.
                  Tick Positions (Public) so guests can connect their broker. Last-upload stamps stay admin-only.
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {DASHBOARD_PAGES.map((page) => {
                    const hardAdmin = !!page.hardAdmin || HARD_ADMIN_PAGES.has(page.id);
                    const publicDisabled = hardAdmin;
                    const guestOn = publicDisabled
                      ? false
                      : (Array.isArray(settings.visible_pages) ? settings.visible_pages : ALL_PAGE_IDS).includes(page.id);
                    const adminList = Array.isArray(settings.admin_visible_pages) && settings.admin_visible_pages.length
                      ? settings.admin_visible_pages
                      : ALL_PAGE_IDS;
                    const adminOn = adminList.includes(page.id);
                    const hint = page.id === "holidays"
                      ? "Optional Events page. Holiday / FII / Events / Index Impact tiles stay on the dashboard even if this page is off."
                      : page.id === "index-events"
                      ? "Optional Index Risk page. Unticking it does not hide the four info tiles (including Index Impact)."
                      : page.id === "positions"
                        ? "Guests connect their own broker for Positions. Charts stay on your publisher feed. Header Today P&L stays admin-only."
                        : page.id === "sell-candidates"
                          ? "Admin-only analysis; it is never available to guests or paid members."
                        : page.id === "cas"
                            ? "Guests can view; only admin can Activate / Live."
                            : page.id === "adrs"
                              ? "Global Markets includes indices, FX, commodities, crypto and the ADR Monitor. Tick Admin for your desk; Public for guests."
                            : null;
                    const tickClass = "rounded-full h-[18px] w-[18px] border-slate-300 shadow-none data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600 data-[state=checked]:text-white";
                    return (
                    <div
                      key={page.id}
                      className="rounded-md border border-slate-200 bg-white px-3 py-2.5 space-y-2"
                      data-testid={`dashboard-page-tile-${page.id}`}
                    >
                      <div>
                        <div className="text-sm font-medium text-slate-900">{page.label}</div>
                        {hint ? <div className="text-[10px] text-slate-500 leading-snug mt-0.5">{hint}</div> : null}
                      </div>
                      <div className="flex items-center gap-5">
                        <label className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${publicDisabled ? "opacity-40" : "text-slate-700 cursor-pointer"}`}>
                          <Checkbox
                            data-testid={`visible-page-${page.id}`}
                            disabled={publicDisabled}
                            checked={guestOn}
                            onCheckedChange={() => toggleVisiblePage(page.id)}
                            aria-label={`${page.label} public`}
                            className={tickClass}
                          />
                          Public
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                          <Checkbox
                            data-testid={`admin-page-${page.id}`}
                            checked={adminOn}
                            onCheckedChange={() => toggleAdminPage(page.id)}
                            aria-label={`${page.label} admin`}
                            className={tickClass}
                          />
                          Admin
                        </label>
                      </div>
                    </div>
                    );
                  })}
                </div>

                <label
                  className="flex items-start gap-2 py-2 px-3 rounded-sm hover:bg-slate-50 cursor-pointer border border-slate-200"
                  data-testid="show-writer-defense-row"
                >
                  <Checkbox
                    data-testid="show-writer-defense"
                    className="mt-0.5"
                    checked={settings.show_writer_defense !== false}
                    onCheckedChange={(ck) => setSettings({ ...settings, show_writer_defense: !!ck })}
                  />
                  <div>
                    <div className="text-sm font-medium">Writer Defense map</div>
                    <div className="text-[10px] text-slate-500">
                      Show ATM± Put/Call OI held vs cracked on the Open Interest page only (below the OI last-pulled strip).
                    </div>
                  </div>
                </label>

                <label
                  className="flex items-start gap-2 py-2 px-3 rounded-sm hover:bg-slate-50 cursor-pointer border border-slate-200"
                  data-testid="show-suggestion-row"
                >
                  <Checkbox
                    data-testid="show-suggestion"
                    className="mt-0.5"
                    checked={settings.show_suggestion !== false}
                    onCheckedChange={(ck) => setSettings({ ...settings, show_suggestion: !!ck })}
                  />
                  <div>
                    <div className="text-sm font-medium">Admin suggestion window</div>
                    <div className="text-[10px] text-slate-500">
                      Show the OI posture analysis under the right panel on the Admin desk only.
                    </div>
                  </div>
                </label>

                <label
                  className="flex items-start gap-2 py-2 px-3 rounded-sm hover:bg-slate-50 cursor-pointer border border-slate-200"
                  data-testid="show-chart-signals-row"
                >
                  <Checkbox
                    data-testid="show-chart-signals"
                    className="mt-0.5"
                    checked={!!settings.show_chart_signals}
                    onCheckedChange={(ck) => setSettings({ ...settings, show_chart_signals: !!ck })}
                  />
                  <div>
                    <div className="text-sm font-medium">Chart signal chips (gamma / institution)</div>
                    <div className="text-[10px] text-slate-500">
                      Show CE/PE gamma-wall, institution, and velocity chips under the OI Change chart (and matching badges on Strike Table). Off by default — thresholds still live under local OI settings below.
                    </div>
                  </div>
                </label>
              </section>
          ) : null}

          {pane === "signals" ? (
          <>
          <div className="rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-[10px] leading-snug text-blue-800" data-testid="signal-storage-note">
            Signal thresholds and alert windows are saved in this browser only; they do not change other users’ settings. Admin chart display options below are shared desk settings. Lot sizes can be saved separately on this device or synced to the desk.
          </div>
          {isAdmin ? (
            <section className="space-y-3 rounded-md border border-slate-200 p-3" data-testid="atm-distance-guides-settings">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
                  ATM distance guides
                </div>
                <p className="mt-1 text-[10px] leading-snug text-slate-500">
                  Dotted guides on the OI Change chart extend across the currently visible strike range on both sides of ATM.
                </p>
              </div>
              <label className="flex items-start gap-2 text-xs">
                <Switch
                  data-testid="atm-distance-guides-enabled"
                  checked={settings.atm_distance_guides_enabled !== false}
                  onCheckedChange={(enabled) => setSettings({ ...settings, atm_distance_guides_enabled: !!enabled })}
                />
                <span>
                  <span className="block font-medium text-slate-700">Show ATM distance guides</span>
                  <span className="block text-[10px] text-slate-500">Shared across the desk; applies to NIFTY, SENSEX, and BANKNIFTY.</span>
                </span>
              </label>
              <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2">
                <Label htmlFor="atm-distance-guide-interval" className="text-xs text-slate-700">
                  Interval from ATM
                </Label>
                <div className="relative">
                  <Input
                    id="atm-distance-guide-interval"
                    data-testid="atm-distance-guide-interval"
                    type="number"
                    min={ATM_DISTANCE_GUIDE_MIN_INTERVAL_PCT}
                    max={ATM_DISTANCE_GUIDE_MAX_INTERVAL_PCT}
                    step="0.25"
                    value={settings.atm_distance_guide_interval_pct ?? 0.5}
                    onChange={(event) => setSettings({
                      ...settings,
                      atm_distance_guide_interval_pct: event.target.value === "" ? "" : Number(event.target.value),
                    })}
                    className="pr-6 text-right font-mono-data text-xs"
                  />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-500">%</span>
                </div>
              </div>
              <p className="text-[10px] leading-snug text-slate-500">
                Interval 0.25%–2.00% in 0.25% steps. Signed labels sit above the chart; the last guide snaps to the nearest strike at each visible edge.
              </p>
            </section>
          ) : null}
          <section className="space-y-3 pt-2">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500 flex items-center gap-1">
              Huge OI shift popup (ATM ± 1 strikes)
              <InfoTip title="Huge OI Shift Popup">
                Blocking modal that fires when the total change in Call OR Put OI across the ATM strike and its neighbours (ATM+step, ATM-step) crosses your threshold in any monitored window. Meant to catch massive institutional footprints you should NEVER miss.
              </InfoTip>
            </div>
            <NumberField
              label="Threshold (per side, aggregate |ΔOI|)"
              hint="Sum of CE or PE ΔOI across ATM, ATM+step and ATM-step. In OI contracts."
              value={local.hugeShiftAbs}
              onChange={(v) => setLocalField("hugeShiftAbs", v)}
              testId="huge-shift-abs"
              min={100000}
              step={100000}
              suffix={local.hugeShiftAbs >= 1e7 ? `${(local.hugeShiftAbs / 1e7).toFixed(2)} Cr` : `${(local.hugeShiftAbs / 1e5).toFixed(2)} L`}
            />
            <div>
              <Label className="text-xs uppercase tracking-wider text-slate-500 mb-1 block">
                Windows monitored
              </Label>
              <div className="flex gap-2 flex-wrap">
                {[1, 3, 5, 10, 15].map((w) => {
                  const checked = local.hugeShiftWindows.includes(w);
                  return (
                    <label key={w} className="inline-flex items-center gap-1 text-xs cursor-pointer">
                      <Checkbox
                        data-testid={`huge-shift-window-${w}`}
                        checked={checked}
                        onCheckedChange={(ck) => {
                          const set = new Set(local.hugeShiftWindows);
                          if (ck) set.add(w); else set.delete(w);
                          setLocalField("hugeShiftWindows", Array.from(set).sort((a, b) => a - b));
                        }}
                      />
                      {w}m
                    </label>
                  );
                })}
              </div>
            </div>
          </section>

          {/* ------------- Gamma wall ------------- */}
          <section className="space-y-3 pt-2 border-t border-slate-200">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500 flex items-center gap-1">
              Gamma wall detection
              <InfoTip title="Gamma Wall">
                A single strike where institutions dump a huge amount of OI in a short window — usually to defend that price. Once flagged as a &quot;wall&quot;, the market often struggles to cross it. Threshold: how much CE or PE OI must build on ONE strike within the window below.
              </InfoTip>
            </div>
            <NumberField
              label="Min single-strike ΔOI"
              hint="Absolute OI added on either side of a single strike within the window below."
              value={local.gammaWallAbs}
              onChange={(v) => setLocalField("gammaWallAbs", v)}
              testId="gamma-wall-abs"
              min={10000}
              step={10000}
              suffix={local.gammaWallAbs >= 1e5 ? `${(local.gammaWallAbs / 1e5).toFixed(2)} L` : `${(local.gammaWallAbs / 1e3).toFixed(1)} K`}
            />
            <NumberField
              label="Window (minutes)"
              hint="If active timeframe ≥ window, threshold applies as-is. Smaller timeframes scale proportionally."
              value={local.gammaWallMinutes}
              onChange={(v) => setLocalField("gammaWallMinutes", v)}
              testId="gamma-wall-min"
              min={1}
              step={1}
            />
          </section>

          {/* ------------- Velocity badges ------------- */}
          <section className="space-y-3 pt-2 border-t border-slate-200">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500 flex items-center gap-1">
              OI velocity badges (per strike)
              <InfoTip title="OI Velocity">
                Rate of OI change per minute. Fast build-up = fresh aggressive positioning; Medium = normal; Slow = little conviction. Helps identify which strikes are getting the most fresh money right now.
              </InfoTip>
            </div>
            <NumberField
              label="🔥 Fast build-up ≥"
              hint="OI change per minute (absolute)"
              value={local.velocityFastMin}
              onChange={(v) => setLocalField("velocityFastMin", v)}
              testId="vel-fast"
              min={1000}
              step={1000}
            />
            <NumberField
              label="🟢 Medium ≥"
              value={local.velocityMediumMin}
              onChange={(v) => setLocalField("velocityMediumMin", v)}
              testId="vel-med"
              min={100}
              step={100}
            />
          </section>

          {/* ------------- Institutional detector ------------- */}
          <section className="space-y-3 pt-2 border-t border-slate-200">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500 flex items-center gap-1">
              🏦 Institutional activity detector
              <InfoTip title="Institutional Activity">
                Flags strikes where all THREE conditions hit at once: high open interest, above-average volume, and total premium value (LTP × OI × lot size) ≥ ₹X Crore. When all three trigger, an institution is almost certainly parked on that strike.
              </InfoTip>
            </div>
            <NumberField
              label="Min OI"
              value={local.instOiMin}
              onChange={(v) => setLocalField("instOiMin", v)}
              testId="inst-oi-min"
              min={1000}
              step={1000}
            />
            <NumberField
              label="Min premium (₹ Cr) — LTP × OI × lot"
              value={local.instPremiumCr}
              onChange={(v) => setLocalField("instPremiumCr", v)}
              testId="inst-prem-cr"
              min={1}
              step={1}
              suffix="Cr"
            />
            <div>
              <Label className="text-xs uppercase tracking-wider text-slate-500 mb-1 block">
                Lot sizes
              </Label>
              <p className="mb-1 text-[10px] text-slate-500">Personal Save stores these on this device; Desk Save also syncs them to the shared desk.</p>
              <div className="grid grid-cols-3 gap-2">
                {knownIndices.map((idx) => (
                  <div key={idx} className="flex flex-col">
                    <span className="text-[10px] text-slate-500 mb-0.5">{idx}</span>
                    <Input
                      type="number"
                      min={1}
                      value={local.lotSize?.[idx] ?? ""}
                      onChange={(e) => setLot(idx, Number(e.target.value) || 0)}
                      className="h-8 text-xs"
                      data-testid={`lot-${idx}`}
                    />
                  </div>
                ))}
              </div>
            </div>
          </section>
          </>
          ) : null}
          {isAdmin && pane === "execution" ? (
            <OrderExecutionAdminSettings onDirtyChange={setOrderExecutionDirty} />
          ) : null}
          </div>
        </>
        )}
        </div>

        {pane !== "execution" && (
        <div className="flex flex-col items-stretch gap-2 border-t border-slate-200 bg-background pt-3 sm:flex-row sm:items-center sm:justify-between" data-testid="settings-save-bar">
          <Button
            variant="ghost"
            size="sm"
            onClick={resetLocal}
            className="self-start text-xs text-slate-500 hover:text-slate-800"
            data-testid="btn-reset-local"
          >
            Reset thresholds
          </Button>
          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:justify-end" data-testid="settings-save-actions">
            {isAdmin ? (
              <Button
                data-testid="btn-save-desk-settings"
                onClick={saveDeskSettings}
                disabled={saving || deskChangeCount === 0 || !settingsAreWritable({ loaded: settings !== null, error: loadError })}
                className="w-full rounded-sm bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 disabled:opacity-70 sm:w-auto max-sm:flex-col max-sm:gap-1 max-sm:whitespace-normal max-sm:leading-tight"
              >
                {saving ? "Saving…" : "Save desk settings"}
                <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] text-white max-sm:whitespace-normal" data-testid="desk-change-count">
                  {deskChangeCount} {deskChangeCount === 1 ? "setting" : "settings"} changed
                </span>
              </Button>
            ) : null}
            <Button
              data-testid="btn-save-personal-settings"
              onClick={savePersonalSettings}
              disabled={saving || personalChangeCount === 0}
              className="w-full rounded-sm bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 disabled:opacity-70 sm:w-auto max-sm:flex-col max-sm:gap-1 max-sm:whitespace-normal max-sm:leading-tight"
            >
              {saving ? "Saving…" : "Save personal thresholds"}
              <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] text-white max-sm:whitespace-normal" data-testid="personal-change-count">
                {personalChangeCount} {personalChangeCount === 1 ? "setting" : "settings"} changed
              </span>
            </Button>
          </div>
        </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function NumberField({ label, hint, value, onChange, testId, min, step, suffix }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-0.5">
        <Label className="text-xs text-slate-700">{label}</Label>
        {suffix && (
          <span className="text-[10px] text-slate-500 font-mono-data">{suffix}</span>
        )}
      </div>
      <Input
        data-testid={testId}
        type="number"
        min={min}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="h-8 text-xs font-mono-data"
      />
      {hint && <div className="text-[10px] text-slate-400 mt-0.5">{hint}</div>}
    </div>
  );
}
