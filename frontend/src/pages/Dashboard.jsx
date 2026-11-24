import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Header from "@/components/Header";
import Sidebar from "@/components/Sidebar";
import OIChart from "@/components/OIChart";
import TimeframePills from "@/components/TimeframePills";
import AlertsPanel from "@/components/AlertsPanel";
import SuggestionBox from "@/components/SuggestionBox";
import GuestBanner from "@/components/GuestBanner";
import DeskStatusRail from "@/components/DeskStatusRail";
import DeskQuickStart from "@/components/DeskQuickStart";
import KiteMaintenanceBanner from "@/components/KiteMaintenanceBanner";
import StrikeTable from "@/components/StrikeTable";
import SentimentBar from "@/components/SentimentBar";
import HugeShiftModal from "@/components/HugeShiftModal";
import OverflowTabBar from "@/components/OverflowTabBar";
import InfoTip from "@/components/InfoTip";
import InfoTilesRow, { DEFAULT_TILE_IDS } from "@/components/InfoTilesRow";
import MobileBottomNav from "@/components/MobileBottomNav";
import StrikeAroundChips from "@/components/StrikeAroundChips";
import MobileStickyChrome from "@/components/MobileStickyChrome";
import MobileIndexTicker from "@/components/MobileIndexTicker";
import ActivityFeed from "@/components/ActivityFeed";
import BuildupTable from "@/components/BuildupTable";
import GuestHolidayCalendarBanner from "@/components/GuestHolidayCalendarBanner";
import AdminUploadAdvisor from "@/components/AdminUploadAdvisor";
import OvernightGapBrief from "@/components/OvernightGapBrief";
import DeskAiMobileSheet from "@/components/DeskAiMobileSheet";
import MarketIntelPage from "@/components/MarketIntelPage";
import GlobalMarketsPage from "@/components/GlobalMarketsPage";
import MarketMemoryCard from "@/components/MarketMemoryCard";
import AdrAdminModal from "@/components/AdrAdminModal";
import MarketIntelPopup from "@/components/MarketIntelPopup";
import WriterDefenseMap from "@/components/WriterDefenseMap";
import CredentialsModal from "@/components/CredentialsModal";
import DeskAiKeysModal from "@/components/DeskAiKeysAdmin";
import MarketIntelSettingsModal from "@/components/MarketIntelAdmin";
import MorningRefreshModal from "@/components/MorningRefreshModal";
import TelegramPrefsModal from "@/components/TelegramPrefsModal";
import SettingsModal from "@/components/SettingsModal";
import IndexManagementModal from "@/components/IndexManagementModal";
import TradeJournalModal from "@/components/TradeJournalModal";
import ErrorLogModal from "@/components/ErrorLogModal";
import ApiConfigurationModal from "@/components/ApiConfigurationModal";
import { ADMIN_DIALOGS, getAdminDialogKeyDirection, getNextAdminDialog } from "@/lib/adminDialogCycle";
import ReplayScrubber from "@/components/ReplayScrubber";
import HolidaysTab from "@/components/HolidaysTab";
import PositionsPanel, { loadPositionsPrivacyMode, savePositionsPrivacyMode } from "@/components/PositionsPanel";
import SoundSettingsModal from "@/components/SoundSettingsModal";
import UploadModal from "@/components/UploadModal";
import EventRiskWidget from "@/components/EventRiskWidget";
import StraddleChart from "@/components/StraddleChart";
import CasPanel from "@/components/CasPanel";
import PageBrandTitle from "@/components/PageBrandTitle";
import SellCandidatesPanel from "@/components/SellCandidatesPanel";
import RightPanel from "@/components/RightPanel";
import {
  loadTabOrder,
  saveTabOrder,
  orderPages,
  moveIdBefore,
  moveIdByOffset,
  pinIdFirst,
  loadTileOrder,
  saveTileOrder,
} from "@/lib/tabOrder";
import { biasGuide, pcrGuide, maxPainGuide, supportGuide, resistanceGuide, dealerGammaGuide } from "@/lib/metricGuides";
import { computeDealerGammaFromSnapshots, formatGexExposure } from "@/lib/sellCandidates";
import { yearsToExpiry } from "@/lib/blackScholes";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { PanelRightOpen, PanelLeftOpen, ChevronLeft, ChevronRight, Play, HelpCircle, Bell, Eye, EyeOff } from "lucide-react";
import { Tabs, TabsContent as RadixTabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { fetchOIChange, fetchAlerts, clearAlerts, fetchStatus, fetchVRP, fetchTickers, fetchConfig, invalidateConfigCache, api, completeUserKiteSession, userKiteLoginUrl, userKiteStatus, prefetchStraddleHistory } from "@/lib/api";
import { isAuthStateUsable } from "@/lib/authBoot";
import { friendlyKiteConnectError } from "@/lib/kiteConnectError";
import { brokerSafeText } from "@/lib/brokerCopy";
import { safeHttpUrl } from "@/lib/safeUrl";
import MemberBrokerConnectModal from "@/components/MemberBrokerConnectModal";
import { applyMarketHoursFromStatus, getMarketOpenMinute, getMarketCloseMinute, nseCashSessionLive, isMarketQuiescent, EVENT_WARNING_MINUTE, istMinutesOfDay } from "@/lib/marketTimes";
import { setPositionsBookPollMs, refreshPositionsBook, notifyKiteConnected } from "@/lib/positionsBook";
import { connectSpotWS } from "@/lib/spotWs";
import { casIepPopupActive, mergeIndicativeClose, indicativeChangePct, roundAtm } from "@/lib/casIepPopup";
import { downloadOICsv } from "@/lib/csv";
import { toast } from "sonner";
import { useNotify } from "@/hooks/useNotify";
import useQuiescentAwarePolling from "@/hooks/useQuiescentAwarePolling";
import { useHugeShiftMonitor } from "@/hooks/useHugeShiftMonitor";
import { loadOISettings } from "@/lib/oiSettings";
import { playForAlert, unlockSounds } from "@/lib/sounds";
import { flushHiddenAlerts, surfaceAlert } from "@/lib/alertSurface";
import { applyUploadedHolidays, isTradingDayIST, nextTradingDayIST, specialSessionOpenMinute, todayIST } from "@/lib/holidays";
import { hugeShiftToastCopy, oiBoardAlertCopy, oiPctCopy, oiPressureCopy } from "@/lib/oiAlertCopy";
import {
  getDeskQuickStartAudience,
  initialRightPanelOpen,
  RIGHT_PANEL_WIDE_VIEWPORT_QUERY,
} from "@/lib/dashboardLayout";

import { DESK_IDS, INDEX_STEP, normalizeEnabledIndices, isMcxMajorId } from "@/lib/universe";
import { pickIndexLtp, indexDayMove, shouldReplaceSpotQuote } from "@/lib/indexQuotes";
import { annotateExpiries } from "@/lib/expiryKind";
import { atmWindow } from "@/lib/strikeRange";
import {
  HOME_PAGE,
  BOOT_VISIBLE_PAGES,
  activateDashboardPage,
  memberFeatureAllowed,
  pageAllowed,
  sanitizePageList,
} from "@/lib/dashboardPages";

// The responsive tab bar owns trigger IDs, so panels label themselves against those stable IDs.
const TabsContent = ({ value, ...props }) => (
  <RadixTabsContent
    {...props}
    id={`dashboard-panel-${value}`}
    aria-labelledby={`dashboard-tab-${value}`}
    value={value}
  />
);

const INDICES = DESK_IDS;
const POLL_OPTIONS = [15000, 30000, 60000];
const DEFAULT_POLL_MS = 15000;
const DASHBOARD_PAGES = [
  { v: "oi-change", l: "OI Change" },
  { v: "open-interest", l: "Open Interest" },
  { v: "strike-table", l: "Strike Table" },
  { v: "sell-candidates", l: "Sell Candidates" },
  { v: "buildup", l: "Build-up" },
  { v: "positions", l: "Positions" },
  { v: "alerts", l: "Alerts" },
  { v: "activity", l: "Activity" },
  { v: "holidays", l: "Events" },
  { v: "straddle", l: "Straddle" },
  { v: "index-events", l: "Index Risk" },
  { v: "cas", l: "CAS" },
  { v: "market-intel", l: "Mkt Intel" },
  { v: "adrs", l: "Global Markets" },
];
const DASHBOARD_HIDDEN_PAGES_LS = "oiDeskHiddenDashboardPages";
const DASHBOARD_PAGE_IDS = new Set(DASHBOARD_PAGES.map((page) => page.v));

function normalizeHiddenDashboardPages(value) {
  return Array.isArray(value)
    ? [...new Set(value.filter((id) => typeof id === "string" && DASHBOARD_PAGE_IDS.has(id)))]
    : [];
}

function loadHiddenDashboardPages() {
  try {
    return normalizeHiddenDashboardPages(JSON.parse(localStorage.getItem(DASHBOARD_HIDDEN_PAGES_LS) || "[]"));
  } catch {
    return [];
  }
}

const MEMBER_PAGE_FEATURES = {
  "oi-change": "oi_change",
  "open-interest": "open_interest",
  "strike-table": "strike_table",
  buildup: "buildup",
  positions: "positions",
  alerts: "alerts",
  activity: "activity",
  holidays: "events",
  straddle: "straddle",
  "index-events": "index_risk",
  "market-intel": "market_intel",
  adrs: "global_markets",
};

// Threshold on aggregate |PE - CE| change relative to base OI that triggers a
// frontend-side alert on each data-pull for the currently viewed timeframe.
const ALERT_INTENSITY = 0.35;
const NOTIF_LS = "oiDeskNotif";
const WALKTHROUGH_PAGES = [
  "oi-change", "open-interest", "strike-table", "buildup",
  "positions", "alerts", "activity", "holidays", "straddle", "index-events",
  "market-intel", "adrs",
];

function loadNotifEnabled() {
  try {
    const v = localStorage.getItem(NOTIF_LS);
    if (v === "1") return true;
    if (v === "0") return false;
  } catch { /* noop */ }
  try {
    return typeof Notification !== "undefined" && Notification.permission === "granted";
  } catch {
    return false;
  }
}
const ALERT_COOLDOWN_MS = 60000;
// User-configurable "OI change" toast threshold — fires when |PE change| OR
// |CE change| exceeds this percentage of the previous OI in the selected
// timeframe. Stored in localStorage so it survives reloads.
const CHANGE_ALERT_PCT_KEY = "oiChangeAlertPct";
const CHANGE_ALERT_PCT_DEFAULT = 5.0;
function loadChangeAlertPct() {
  try {
    const v = parseFloat(localStorage.getItem(CHANGE_ALERT_PCT_KEY) || "");
    return Number.isFinite(v) && v > 0 ? v : CHANGE_ALERT_PCT_DEFAULT;
  } catch { return CHANGE_ALERT_PCT_DEFAULT; }
}

const STRIKES_AROUND_KEY = "oiStrikesAround.v3";
const STRIKES_AROUND_ALLOWED = [2, 5, 10, 15, 20, 25];
function loadStrikesAround() {
  try {
    const v3 = localStorage.getItem(STRIKES_AROUND_KEY);
    if (v3 === "all") return "all";
    const n3 = Number(v3);
    if (v3 != null && STRIKES_AROUND_ALLOWED.includes(n3)) return n3;
  } catch { /* noop */ }
  return 5;
}

function istDateYmd(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

function formatDayLabel(iso) {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function formatClock(iso, withSeconds = false) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
      ...(withSeconds ? { second: "2-digit" } : {}),
    });
  } catch {
    return "";
  }
}

// Format an absolute OI delta with adaptive units so tiny changes don't collapse to "+0.00L".
function formatDelta(v) {
  if (v == null || Number.isNaN(v)) return "—";
  const abs = Math.abs(v);
  const sign = v > 0 ? "+" : v < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}${(abs / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${sign}${(abs / 1e5).toFixed(2)}L`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${Math.round(abs)}`;
}

// Minutes elapsed since today's NSE market open (admin market_open_ist), CLAMPED at
// configured close (market_close_ist). During market hours this returns the live
// open → now window; after close it caps at a full session so "Full Day"
// stays open–close. Before open (or on weekends/holidays), return the full
// prior session length — NEVER ~24h, which previously pulled yesterday's OI.
function minutesSinceMarketOpenIST() {
  const MARKET_OPEN_MIN = getMarketOpenMinute();
  const MARKET_CLOSE_MIN = getMarketCloseMinute();
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "numeric", minute: "numeric", second: "numeric", hour12: false,
  }).formatToParts(now);
  const h = parseInt(parts.find((p) => p.type === "hour").value, 10);
  const m = parseInt(parts.find((p) => p.type === "minute").value, 10);
  const s = parseInt(parts.find((p) => p.type === "second").value, 10);
  const nowMin = h * 60 + m + s / 60;
  const sessionLen = Math.max(1, MARKET_CLOSE_MIN - MARKET_OPEN_MIN);

  if (nowMin >= MARKET_OPEN_MIN && nowMin <= MARKET_CLOSE_MIN) {
    return Math.max(1, Math.ceil(nowMin - MARKET_OPEN_MIN));
  }
  // Pre-open / post-close / weekend: request a full session window. The backend
  // clamps lookback to the current (or last) session open anyway.
  return sessionLen;
}

// Turn a timeframe pill key into a concrete "minutes" value the API accepts.
function resolveMinutes(tf) {
  if (tf === "full") return Math.min(1440, minutesSinceMarketOpenIST());
  return Number(tf) || 15;
}

export default function Dashboard({ demoMode = false }) {
  const [activeIndex, setActiveIndex] = useState(() => {
    try {
      const day = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }).format(new Date());
      return day === "Wed" || day === "Thu" ? "SENSEX" : "NIFTY";
    } catch { return "NIFTY"; }
  });
  const [timeframe, setTimeframe] = useState(15);
  const [current, setCurrent] = useState(null);
  const [previous, setPrevious] = useState(null);
  const [status, setStatus] = useState(null);
  const [showMarketMemory, setShowMarketMemory] = useState(true);
  const [siteWalkthroughEnabled, setSiteWalkthroughEnabled] = useState(true);
  const [authState, setAuthState] = useState(() => {
    if (demoMode) {
      return { is_admin: false, is_guest: false, guest_name: null, admin_display_name: null };
    }
    try {
      const last = typeof window !== "undefined" ? window.__oi_last_auth_state : null;
      if (last && typeof last === "object") return last;
    } catch (_) { /* noop */ }
    return { is_admin: false, is_guest: false, guest_name: null, admin_display_name: null };
  });
  const [hiddenDashboardPages, setHiddenDashboardPages] = useState(loadHiddenDashboardPages);
  const [savingHiddenPages, setSavingHiddenPages] = useState(false);
  const memberPreferences = useMemo(
    () => authState.is_member ? authState.membership?.preferences || {} : {},
    [authState.is_member, authState.membership?.preferences],
  );
  const memberFeatures = authState.membership?.features || [];
  const memberCanUseAlertSounds = !!authState.is_admin
    || (authState.is_member && memberFeatures.includes("alert_sounds"));
  const playEntitledAlertSound = useCallback((kind) => {
    if (memberCanUseAlertSounds) playForAlert(kind);
  }, [memberCanUseAlertSounds]);
  const memberAlertIndexEnabled = !authState.is_member
    || (memberPreferences.alert_indices || []).includes(activeIndex);
  const memberCanReceiveOiChange = !authState.is_member
    || (memberFeatures.includes("oi_change_alerts")
      && memberPreferences.alert_types?.oi_change !== false);
  const memberCanReceiveOiShift = !authState.is_member
    || (memberFeatures.includes("oi_shift_alerts")
      && memberPreferences.alert_types?.oi_shift !== false);
  const memberCanReceiveMarketIntel = !authState.is_member
    || (memberFeatures.includes("market_intel")
      && memberPreferences.alert_types?.market_intel !== false);
  const memberCanSeeOvernightRisk = !authState.is_member
    || (memberFeatures.includes("overnight_position_risk")
      && memberPreferences.overnight_position_risk_enabled !== false);
  const canReadPersonalPositions = !!authState.is_admin
    || (authState.is_member && memberFeatures.includes("positions"));
  const quickStartRole = getDeskQuickStartAudience(authState, demoMode);

  useEffect(() => {
    setHiddenDashboardPages(authState.is_member
      ? normalizeHiddenDashboardPages(memberPreferences.hidden_dashboard_pages)
      : loadHiddenDashboardPages());
  }, [authState.is_member, memberPreferences.hidden_dashboard_pages]);
  const [alerts, setAlerts] = useState([]);
  const [dataStatus, setDataStatus] = useState(null);
  const [strikesAround, setStrikesAround] = useState(loadStrikesAround);
  const [strikeRange, setStrikeRange] = useState({ min: null, max: null });
  /** ±N chips keep ATM centered as spot moves. Manual min/max turns this off until a chip is picked again. */
  const [followAtm, setFollowAtm] = useState(true);
  const [credsOpen, setCredsOpen] = useState(false);
  const [memberBrokerOpen, setMemberBrokerOpen] = useState(false);
  const [deskAiKeysOpen, setDeskAiKeysOpen] = useState(false);
  const [miSettingsOpen, setMiSettingsOpen] = useState(false);
  const [adrAdminOpen, setAdrAdminOpen] = useState(false);
  const [morningRefreshOpen, setMorningRefreshOpen] = useState(false);
  const [telegramPrefsOpen, setTelegramPrefsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [indexManagerOpen, setIndexManagerOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [positionsPrivacyMode, setPositionsPrivacyMode] = useState(loadPositionsPrivacyMode);
  const [errorLogOpen, setErrorLogOpen] = useState(false);
  const [errorLogSource, setErrorLogSource] = useState("");
  const [apiConfigurationOpen, setApiConfigurationOpen] = useState(false);
  const [accountDialog, setAccountDialog] = useState(null);
  const [notifEnabled, setNotifEnabled] = useState(loadNotifEnabled);
  const [flash, setFlash] = useState(false);
  const [expiries, setExpiries] = useState([]);
  const [expiriesMeta, setExpiriesMeta] = useState([]);
  const [expiriesNote, setExpiriesNote] = useState(null);
  const [selectedExpiry, setSelectedExpiry] = useState(null);
  const [replayFrame, setReplayFrame] = useState(null);
  // Show OI ON (default) → Sensibull-style stacked bars: solid base + striped increase / outlined
  // decrease overlay. Flip to OFF to see ONLY the signed delta change bars around a y=0 baseline.
  const [showOI, setShowOI] = useState(true);
  const [replayOpen, setReplayOpen] = useState(false);
  const [gexGuideOpen, setGexGuideOpen] = useState(false);
  const [lastPulledAt, setLastPulledAt] = useState(null);
  const [lastUpdatedByIndex, setLastUpdatedByIndex] = useState({});
  const [lastPullChange, setLastPullChange] = useState(null); // { ce, pe, at }
  const [pulsePull, setPulsePull] = useState(false); // green flash on each fresh pull
  const [oiSettings, setOiSettings] = useState(loadOISettings());
  const [visiblePages, setVisiblePages] = useState(demoMode ? WALKTHROUGH_PAGES : BOOT_VISIBLE_PAGES);
  const [adminVisiblePages, setAdminVisiblePages] = useState(demoMode ? [] : BOOT_VISIBLE_PAGES);
  const [pagesReady, setPagesReady] = useState(false);
  const [tabOrder, setTabOrder] = useState(() => loadTabOrder());
  const [tileOrder, setTileOrder] = useState(() => loadTileOrder());
  const [layoutNonce, setLayoutNonce] = useState(0);
  const [hugeShift, setHugeShift] = useState(null);   // currently shown modal
  const hugeShiftQueueRef = useRef([]);                // queued shifts if multiple fire back-to-back
  const hugeShiftOpenRef = useRef(false);
  const [activity, setActivity] = useState([]);       // unusual activity feed events
  const [activityFilter, setActivityFilter] = useState("all");
  const [activeTab, setActiveTab] = useState(HOME_PAGE);
  const [globalMarketsEnabled, setGlobalMarketsEnabled] = useState(null);
  const [darkMode, setDarkMode] = useState(() => {
    try { return localStorage.getItem("darkMode") === "1"; } catch { return false; }
  });
  const [compact, setCompact] = useState(() => {
    try {
      const stored = localStorage.getItem("compact");
      if (stored === "1" || stored === "0") return stored === "1";
    } catch { /* noop */ }
    // Phone only — laptops keep sidebar open so ATM / expiry / strikes stay one click away.
    try { return window.matchMedia("(max-width: 767px)").matches; } catch { return false; }
  });
  const [soundsOpen, setSoundsOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadRefreshKey, setUploadRefreshKey] = useState(0);
  const adminDialogOpenState = {
    upload: uploadOpen,
    telegram: telegramPrefsOpen,
    journal: journalOpen,
    "error-log": errorLogOpen,
    "api-configuration": apiConfigurationOpen,
    "admin-configs": settingsOpen,
    "index-management": indexManagerOpen,
    "desk-ai-keys": deskAiKeysOpen,
    "market-intel": miSettingsOpen,
    "global-markets": adrAdminOpen,
  };
  const activeAdminDialog =
    ADMIN_DIALOGS.find(({ id }) => adminDialogOpenState[id])?.id || accountDialog;
  const openAdminDialog = useCallback((dialogId) => {
    if (!authState.is_admin) return;
    // Change the controlled open flags together so each modal keeps its mounted feature state.
    setUploadOpen(false);
    setTelegramPrefsOpen(false);
    setJournalOpen(false);
    setErrorLogOpen(false);
    setApiConfigurationOpen(false);
    setSettingsOpen(false);
    setIndexManagerOpen(false);
    setDeskAiKeysOpen(false);
    setMiSettingsOpen(false);
    setAdrAdminOpen(false);
    setAccountDialog(null);
    window.dispatchEvent(new CustomEvent("oi-admin-close-access"));
    window.dispatchEvent(new CustomEvent("oi-admin-close-password"));

    if (dialogId === "access-control" || dialogId === "change-password") {
      setAccountDialog(dialogId);
      window.dispatchEvent(new CustomEvent(
        dialogId === "access-control" ? "oi-admin-open-access" : "oi-admin-open-password",
      ));
      return;
    }

    const setters = {
      upload: setUploadOpen,
      telegram: setTelegramPrefsOpen,
      journal: setJournalOpen,
      "error-log": setErrorLogOpen,
      "api-configuration": setApiConfigurationOpen,
      "admin-configs": setSettingsOpen,
      "index-management": setIndexManagerOpen,
      "desk-ai-keys": setDeskAiKeysOpen,
      "market-intel": setMiSettingsOpen,
      "global-markets": setAdrAdminOpen,
    };
    setters[dialogId]?.(true);
  }, [authState.is_admin]);

  // Keep arrow navigation scoped to an open Admin dialog and out of editable controls.
  useEffect(() => {
    const onDialogState = (event) => {
      const id = event?.detail?.dialog;
      setAccountDialog(ADMIN_DIALOGS.some(({ id: dialogId }) => dialogId === id) ? id : null);
    };
    const onCycle = (event) => {
      if (!authState.is_admin) return;
      const nextDialog = getNextAdminDialog(activeAdminDialog, event?.detail?.direction);
      if (nextDialog) openAdminDialog(nextDialog);
    };
    window.addEventListener("oi-admin-dialog-state", onDialogState);
    window.addEventListener("oi-admin-dialog-cycle", onCycle);
    return () => {
      window.removeEventListener("oi-admin-dialog-state", onDialogState);
      window.removeEventListener("oi-admin-dialog-cycle", onCycle);
    };
  }, [activeAdminDialog, authState.is_admin, openAdminDialog]);
  useEffect(() => {
    if (!authState.is_admin || !activeAdminDialog) return undefined;
    const onKeyDown = (event) => {
      const direction = getAdminDialogKeyDirection(event);
      if (!direction) return;
      const nextDialog = getNextAdminDialog(activeAdminDialog, direction);
      if (!nextDialog) return;
      event.preventDefault();
      openAdminDialog(nextDialog);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeAdminDialog, authState.is_admin, openAdminDialog]);
  const [rightPanelOpen, setRightPanelOpen] = useState(() => {
    let savedValue = null;
    try {
      savedValue = localStorage.getItem("rightPanelOpen");
    } catch { /* Keep the responsive default when browser storage is unavailable. */ }
    try {
      return initialRightPanelOpen(
        savedValue,
        window.matchMedia(RIGHT_PANEL_WIDE_VIEWPORT_QUERY).matches,
      );
    } catch {
      return initialRightPanelOpen(savedValue, true);
    }
  });
  const [infoTilesOpen, setInfoTilesOpen] = useState(() => {
    try {
      const stored = localStorage.getItem("oiInfoTilesOpen");
      if (stored === "1" || stored === "0") return stored === "1";
    } catch { /* noop */ }
    return true;
  });
  const [headerRail, setHeaderRail] = useState(() => {
    if (demoMode) return true;
    try {
      const stored = localStorage.getItem("oiHeaderRail");
      if (stored === "1" || stored === "0") return stored === "1";
    } catch { /* noop */ }
    // The walkthrough starts compact; normal desk users retain their existing default.
    return false;
  });
  const infoTilesAutoOpenRef = useRef(null);
  const [rightPanelView, setRightPanelView] = useState(() => {
    try { return localStorage.getItem("rightPanelView") || "alerts"; } catch { return "alerts"; }
  });
  const [isMobile, setIsMobile] = useState(() => {
    try { return window.matchMedia("(max-width: 767px)").matches; } catch { return false; }
  });
  const [chromeSlim, setChromeSlim] = useState(false);
  const [replayJumpTs, setReplayJumpTs] = useState(null);
  const clearReplayJump = useCallback(() => setReplayJumpTs(null), []);
  useEffect(() => {
    if (demoMode) {
      setGlobalMarketsEnabled(true);
      return undefined;
    }
    let live = true;
    api.get("/global-markets/status", { timeout: 5000 })
      .then(({ data }) => { if (live) setGlobalMarketsEnabled(data?.enabled !== false); })
      .catch(() => { if (live) setGlobalMarketsEnabled(true); });
    const onSaved = (event) => {
      if (typeof event?.detail?.enabled === "boolean") setGlobalMarketsEnabled(event.detail.enabled);
    };
    window.addEventListener("global-markets-config-saved", onSaved);
    return () => { live = false; window.removeEventListener("global-markets-config-saved", onSaved); };
  }, [demoMode]);
  useEffect(() => {
    const openFilteredErrorLog = (event) => {
      setErrorLogSource(event?.detail?.source || "");
      setErrorLogOpen(true);
    };
    window.addEventListener("oi-open-error-log", openFilteredErrorLog);
    return () => window.removeEventListener("oi-open-error-log", openFilteredErrorLog);
  }, [demoMode]);
  useEffect(() => {
    if (!replayOpen) setReplayFrame(null);
  }, [replayOpen]);
  const [vixSessionOpen, setVixSessionOpen] = useState(() => {
    try {
      const raw = localStorage.getItem("vixSessionOpen");
      if (!raw) return null;
      const { date, vix } = JSON.parse(raw);
      const todayIst = istDateYmd();
      if (date !== todayIst) return null;
      return vix;
    } catch { return null; }
  });
  const seenActivityRef = useRef(new Set());          // dedupe key set per session
  const activeIndexRef = useRef(activeIndex);
  const [liveSpotPrices, setLiveSpotPrices] = useState({});
  const [tickerQuotes, setTickerQuotes] = useState({});
  const [casIepCfg, setCasIepCfg] = useState({
    enabled: true,
    force: false,
    startIst: "15:20",
    endIst: "15:30",
  });
  const [popupOpacity, setPopupOpacity] = useState({ overnight: 92, marketIntel: 92 });
  const [iepClockMin, setIepClockMin] = useState(() => istMinutesOfDay());
  const iepKeepRef = useRef(false);
  // Warm cache for ALL enabled indices so switching NIFTY ↔ SENSEX is instant.
  const oiCacheRef = useRef({});          // index -> last /change payload
  const expiryByIndexRef = useRef({});    // index -> { list, meta, note, selected }
  const expiryInflightRef = useRef({});   // index -> Promise coalescing parallel /expiries
  const timeframeRef = useRef(timeframe);
  const selectedExpiryRef = useRef(selectedExpiry);
  const enabledIndicesRef = useRef(DESK_IDS);
  const liveSpotPricesRef = useRef({});
  const liveSpotQuotesRef = useRef({});
  const tickerQuotesRef = useRef({});
  const pendingOiReloadRef = useRef(false);

  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);
  useEffect(() => { timeframeRef.current = timeframe; }, [timeframe]);
  useEffect(() => { selectedExpiryRef.current = selectedExpiry; }, [selectedExpiry]);
  useEffect(() => { liveSpotPricesRef.current = liveSpotPrices; }, [liveSpotPrices]);
  useEffect(() => { tickerQuotesRef.current = tickerQuotes; }, [tickerQuotes]);
  useEffect(() => {
    const id = setInterval(() => setIepClockMin(istMinutesOfDay()), 15000);
    return () => clearInterval(id);
  }, []);
  const iepWindowOn = casIepPopupActive({
    enabled: casIepCfg.enabled,
    force: casIepCfg.force || !!status?.market?.is_cas_iep_window,
    startIst: casIepCfg.startIst,
    endIst: casIepCfg.endIst,
    minutesOfDay: iepClockMin,
    tradingDay: isTradingDayIST(),
  });
  useEffect(() => { iepKeepRef.current = iepWindowOn; }, [iepWindowOn]);
  const wasIepRef = useRef(false);
  useEffect(() => {
    const was = wasIepRef.current;
    wasIepRef.current = iepWindowOn;
    if (!was || iepWindowOn) return;
    const quotes = tickerQuotesRef.current || {};
    setCurrent((prev) => {
      if (!prev) return prev;
      const iep = Number(quotes[prev.index]?.indicative_close_price);
      if (!(iep > 0)) return prev;
      const step = INDEX_STEP[prev.index] || 50;
      return { ...prev, atm: roundAtm(iep, step) };
    });
    setTickerQuotes((prev) => {
      let changed = false;
      const out = { ...prev };
      for (const [idx, row] of Object.entries(out)) {
        if (row && row.indicative_close_price != null) {
          const next = { ...row };
          delete next.indicative_close_price;
          delete next.indicative_change;
          delete next.indicative_change_pct;
          out[idx] = next;
          changed = true;
        }
      }
      return changed ? out : prev;
    });
  }, [iepWindowOn]);

  // Candidate rankings can change between OI polls as time-to-expiry decays.
  const [sellCandidateTick, setSellCandidateTick] = useState(Date.now());
  useEffect(() => {
    if (!authState.is_admin) return undefined;
    const interval = setInterval(() => setSellCandidateTick(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, [authState.is_admin]);

  // VRP (Volatility Risk Premium) — one per active index. Fetched on index
  // change and refreshed every 5 minutes (EOD data doesn't change intraday).
  const [vrp, setVrp] = useState(null);
  const fetchVrp = useCallback(async () => {
    try {
      const data = await fetchVRP(activeIndex, 30);
      setVrp(data);
    } catch (e) {
      console.error("fetchVRP failed", e);
    }
  }, [activeIndex]);
  useQuiescentAwarePolling(fetchVrp, 5 * 60_000, [fetchVrp, status?.market?.is_market_open], { status, delayMs: 10000, dedupeKey: "dash-vrp" });

  const lastAlertIdRef = useRef(null);
  const lastLocalAlertRef = useRef(0);
  const { alarm, siren, push: pushOs, requestPermission } = useNotify();
  const push = useCallback((title, body) => {
    if (!notifEnabled) return;
    pushOs(title, body);
  }, [notifEnabled, pushOs]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      api.get("/holidays").then((r) => {
        if (Array.isArray(r.data?.holidays) && r.data.holidays.length) applyUploadedHolidays(r.data.holidays);
      }).catch(() => {});
    }, 6000);
    return () => clearTimeout(t);
  }, []);

  // Poll status
  useEffect(() => {
    try { localStorage.setItem("rightPanelOpen", rightPanelOpen ? "1" : "0"); } catch (_) { /* noop */ }
  }, [rightPanelOpen]);
  useEffect(() => {
    try { localStorage.setItem("oiInfoTilesOpen", infoTilesOpen ? "1" : "0"); } catch (_) { /* noop */ }
  }, [infoTilesOpen]);
  useEffect(() => {
    if (demoMode) return;
    try { localStorage.setItem("oiHeaderRail", headerRail ? "1" : "0"); } catch (_) { /* noop */ }
  }, [demoMode, headerRail]);

  useEffect(() => {
    const unlock = () => { unlockSounds(); };
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("touchstart", unlock, { capture: true, passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock, { capture: true });
      window.removeEventListener("touchstart", unlock, { capture: true });
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) return;
      unlockSounds();
      flushHiddenAlerts({ toast, playSound: playEntitledAlertSound });
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [playEntitledAlertSound]);

  // Weekday 15:15 IST — force-open holiday/FII/event tiles so next-day risk is visible.
  useEffect(() => {
    const check = () => {
      try {
        const parts = Object.fromEntries(
          new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Kolkata",
            weekday: "short",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).formatToParts(new Date()).map((p) => [p.type, p.value]),
        );
        const wd = parts.weekday; // Mon..Sun
        if (wd === "Sat" || wd === "Sun") return;
        const minutes = Number(parts.hour) * 60 + Number(parts.minute);
        if (minutes < EVENT_WARNING_MINUTE) return;
        const dayKey = `${parts.year}-${parts.month}-${parts.day}`;
        if (infoTilesAutoOpenRef.current === dayKey) return;
        let already = false;
        try { already = localStorage.getItem("oiInfoTilesAutoOpenDay") === dayKey; } catch { /* noop */ }
        if (already) {
          infoTilesAutoOpenRef.current = dayKey;
          return;
        }
        infoTilesAutoOpenRef.current = dayKey;
        try { localStorage.setItem("oiInfoTilesAutoOpenDay", dayKey); } catch { /* noop */ }
        setInfoTilesOpen(true);
      } catch { /* noop */ }
    };
    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    try { localStorage.setItem("rightPanelView", rightPanelView); } catch (_) { /* noop */ }
  }, [rightPanelView]);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  useEffect(() => {
    if (isMobile) setCompact(true);
    else setDeskAiMobileOpen(false);
  }, [isMobile]);

  // The side panel stays opt-in on medium-width desks; saved user choices still win.
  const showRightPanel = isMobile
    ? false
    : rightPanelOpen;
  // A configured feed beats brief offline flaps for Positions + CAS + side panel.
  const kiteLiveConnected =
    status?.mode === "kite"
    || status?.mode === "live"
    || !!status?.has_kite_credentials
    || !!status?.kite_ok
    || !!status?.publisher_feed_configured
    || !!status?.publisher_feed_live;
  const startUserKite = async () => {
    if (demoMode) return;
    if (authState.is_member) {
      setMemberBrokerOpen(true);
      return;
    }
    try {
      const data = await userKiteLoginUrl();
      const href = safeHttpUrl(data?.login_url);
      if (href) window.location.assign(href);
      else toast.error("Broker login link unavailable");
    } catch (e) {
      const detail = e?.response?.data?.detail;
      const message = detail || "Could not start broker connection";
      toast.error(brokerSafeText(message));
    }
  };
  const openKiteCreds = authState.is_admin ? () => setCredsOpen(true) : startUserKite;

  useEffect(() => {
    const onSaved = (e) => {
      const settings = e?.detail;
      if (!settings || typeof settings !== "object") return;
      if (Array.isArray(settings.visible_pages)) setVisiblePages(sanitizePageList(settings.visible_pages));
      if (Array.isArray(settings.admin_visible_pages)) {
        setAdminVisiblePages(sanitizePageList(settings.admin_visible_pages, undefined, true));
      }
      if (Array.isArray(settings.enabled_indices) && settings.enabled_indices.length) {
        const next = normalizeEnabledIndices(settings.enabled_indices, !!settings.mcx_desk_on || settings.enabled_indices.some((i) => ["GOLD", "SILVER", "CRUDEOIL", "NATURALGAS"].includes(i)));
        setEnabledIndices(next);
        setActiveIndex((cur) => (next.includes(cur) ? cur : next[0]));
      }
      if (Array.isArray(settings.alert_enabled_indices) && settings.alert_enabled_indices.length) {
        setAlertEnabledIndices(settings.alert_enabled_indices);
      }
    };
    window.addEventListener("oi-settings-saved", onSaved);
    return () => window.removeEventListener("oi-settings-saved", onSaved);
  }, []);

  useEffect(() => {
    if (demoMode) return undefined;
    let stopped = false;
    let conn;
    const t = setTimeout(() => {
      if (stopped) return;
      conn = connectSpotWS(
      (message) => {
      if (message?.type !== "spot" || !Array.isArray(message.tickers)) return;
      const nextPrices = {};
      const quotePatch = {};
      message.tickers.forEach((ticker) => {
        if (!ticker?.index) return;
        const candidate = { price: ticker.price, asOf: ticker.timestamp };
        const previous = liveSpotQuotesRef.current[ticker.index];
        if (shouldReplaceSpotQuote(previous, candidate)) {
          liveSpotQuotesRef.current[ticker.index] = candidate;
          nextPrices[ticker.index] = Number(ticker.price);
        }
        quotePatch[ticker.index] = {
          ...ticker,
          price: liveSpotQuotesRef.current[ticker.index]?.price ?? null,
        };
      });
      if (Object.keys(nextPrices).length) {
        setLiveSpotPrices((prev) => ({ ...prev, ...nextPrices }));
      }
      setTickerQuotes((prev) => {
        let changed = false;
        const out = { ...prev };
        for (const [idx, ticker] of Object.entries(quotePatch)) {
          const cur = out[idx] || { index: idx };
          const next = { ...cur, index: idx };
          if (ticker.price != null) next.ltp = ticker.price;
          if (ticker.prev_close) next.prev_close = ticker.prev_close;
          if (ticker.day_open) next.day_open = ticker.day_open;
          if (ticker.change != null) next.change = ticker.change;
          if (ticker.change_pct != null) next.change_pct = ticker.change_pct;
          const iep = mergeIndicativeClose(cur, ticker, { keepLast: iepKeepRef.current });
          if (iep != null) {
            next.indicative_close_price = iep;
            if (ticker.indicative_change_pct != null) next.indicative_change_pct = ticker.indicative_change_pct;
            else if (ticker.indicative_change != null) next.indicative_change = ticker.indicative_change;
            else if (next.prev_close) next.indicative_change_pct = ((iep - Number(next.prev_close)) / Number(next.prev_close)) * 100;
          } else {
            delete next.indicative_close_price;
            delete next.indicative_change;
            delete next.indicative_change_pct;
          }
          if (ticker.final_close) next.final_close = ticker.final_close;
          out[idx] = next;
          changed = true;
        }
        return changed ? out : prev;
      });
      const match = message.tickers.find((ticker) => ticker.index === activeIndexRef.current);
      if (!match) return;
      setCurrent((prevCurrent) => {
        if (!prevCurrent || prevCurrent.index !== match.index) return prevCurrent;
        const ltp = match.price != null ? match.price : prevCurrent.price;
        const step = INDEX_STEP[match.index] || 50;
        const fromLtp = roundAtm(ltp, step) || prevCurrent.atm;
        const atm = iepKeepRef.current
          ? fromLtp
          : (Number(match.atm) > 0 ? match.atm : fromLtp);
        return {
          ...prevCurrent,
          price: match.price != null ? match.price : prevCurrent.price,
          atm,
        };
      });
    },
      undefined,
      undefined,
      { allowDuringQuiescent: true },
    );
    }, 600);
    return () => {
      stopped = true;
      clearTimeout(t);
      try { conn?.stop(); } catch (_) { /* noop */ }
    };
  }, [status, demoMode]);

  const tabOn = useCallback(
    (id) => {
      const requiredFeature = MEMBER_PAGE_FEATURES[id];
      const hasRequiredMemberFeature = memberFeatureAllowed(requiredFeature, {
        isMember: authState.is_member,
        features: authState.membership?.features,
      });
      // Member pages fail closed unless the plan explicitly grants that page.
      const pageIsVisible = pageAllowed(id, {
        isAdmin: !!authState.is_admin,
        visiblePages,
        adminPages: adminVisiblePages,
        pagesReady,
      });
      return (id !== "sell-candidates" || !!authState.is_admin)
        && hasRequiredMemberFeature
        && pageIsVisible
        && (id !== "adrs" || globalMarketsEnabled === true);
    },
    [
      authState.is_admin,
      authState.is_member,
      authState.membership?.features,
      visiblePages,
      adminVisiblePages,
      pagesReady,
      globalMarketsEnabled,
    ],
  );

  const notifyMarketNews = useCallback((article, additionalCount = 0) => {
    if (demoMode || !article?.title || !memberCanReceiveMarketIntel) return;
    const band = article.impact_band || "HIGH";
    const indexRisks = (article.index_impacts || [])
      .filter((impact) => ["HIGH", "ELEVATED"].includes(impact.risk_level))
      .map((impact) => `${impact.index} ${impact.risk_level}`);
    const alertBand = indexRisks.some((label) => label.endsWith("HIGH"))
      ? "HIGH"
      : indexRisks.length
        ? "ELEVATED"
        : band;
    const headline = `${indexRisks.length ? `Index risk: ${indexRisks.join(", ")} · ` : ""}${article.title}${additionalCount ? ` (+${additionalCount} more)` : ""}`;
    toast.warning(`${indexRisks.length ? "Index risk" : "Market news"} · ${alertBand}`, {
      description: headline,
      duration: 12000,
      action: {
        label: "View",
        onClick: () => {
          if (tabOn("market-intel")) setActiveTab("market-intel");
        },
      },
    });
    push(`${indexRisks.length ? "Index risk" : "Market news"} · ${alertBand}`, headline);
  }, [demoMode, memberCanReceiveMarketIntel, push, tabOn]);

  useEffect(() => {
    const allowedTabs = orderPages(DASHBOARD_PAGES, tabOrder)
      .filter((page) => {
        if (page.adminOnly && !authState.is_admin) return false;
        return tabOn(page.v) && !hiddenDashboardPages.includes(page.v);
      })
      .map((page) => page.v);
    if (allowedTabs.length === 0) return;
    if (!allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs.includes(HOME_PAGE) ? HOME_PAGE : allowedTabs[0]);
    }
  }, [authState.is_admin, activeTab, visiblePages, adminVisiblePages, tabOrder, tabOn, hiddenDashboardPages]);

  const dashboardTabs = useMemo(
    () =>
      orderPages(DASHBOARD_PAGES, tabOrder).filter(
        (t) => (!t.adminOnly || authState.is_admin)
          && tabOn(t.v)
          && !hiddenDashboardPages.includes(t.v),
      ),
    [tabOrder, authState.is_admin, tabOn, hiddenDashboardPages],
  );
  const hiddenDashboardTabOptions = useMemo(
    () => orderPages(DASHBOARD_PAGES, tabOrder).filter(
      (t) => (!t.adminOnly || authState.is_admin)
        && tabOn(t.v)
        && hiddenDashboardPages.includes(t.v),
    ),
    [tabOrder, authState.is_admin, tabOn, hiddenDashboardPages],
  );
  const dashboardPageIds = useMemo(
    () => dashboardTabs.map((page) => page.v),
    [dashboardTabs],
  );

  const updateHiddenDashboardPage = useCallback(async (pageId, hide) => {
    if (!DASHBOARD_PAGE_IDS.has(pageId) || !tabOn(pageId)) return false;
    const previous = hiddenDashboardPages;
    const next = normalizeHiddenDashboardPages(
      hide ? [...previous, pageId] : previous.filter((id) => id !== pageId),
    );
    const eligiblePageIds = DASHBOARD_PAGES
      .filter((page) => (!page.adminOnly || authState.is_admin) && tabOn(page.v))
      .map((page) => page.v);
    if (hide && eligiblePageIds.every((id) => next.includes(id))) {
      toast.error("Keep at least one dashboard page visible");
      return false;
    }

    setHiddenDashboardPages(next);
    if (!authState.is_member) {
      try {
        localStorage.setItem(DASHBOARD_HIDDEN_PAGES_LS, JSON.stringify(next));
        return true;
      } catch {
        setHiddenDashboardPages(previous);
        toast.error("Could not save your dashboard page choices");
        return false;
      }
    }

    setSavingHiddenPages(true);
    try {
      const { data } = await api.put("/membership/preferences", {
        ...memberPreferences,
        hidden_dashboard_pages: next,
      });
      const saved = normalizeHiddenDashboardPages(data?.preferences?.hidden_dashboard_pages);
      setHiddenDashboardPages(saved);
      setAuthState((current) => ({
        ...current,
        membership: {
          ...current.membership,
          preferences: data.preferences,
        },
      }));
      return true;
    } catch (error) {
      setHiddenDashboardPages(previous);
      toast.error(error?.response?.data?.detail || "Could not save your dashboard page choices");
      return false;
    } finally {
      setSavingHiddenPages(false);
    }
  }, [authState.is_admin, authState.is_member, hiddenDashboardPages, memberPreferences, tabOn]);

  const handleReorderTabs = useCallback(
    (dragId, dropId) => {
      setTabOrder((prev) => {
        const base = orderPages(DASHBOARD_PAGES, prev).map((p) => p.v);
        const next = moveIdBefore(base, dragId, dropId);
        saveTabOrder(next);
        return next;
      });
    },
    [],
  );

  const handleFavoriteTab = useCallback((id) => {
    setTabOrder((prev) => {
      const base = orderPages(DASHBOARD_PAGES, prev).map((p) => p.v);
      const next = pinIdFirst(base, id);
      saveTabOrder(next);
      return next;
    });
  }, []);

  const handleMoveTab = useCallback((id, delta) => {
    setTabOrder((prev) => {
      const base = orderPages(DASHBOARD_PAGES, prev).map((p) => p.v);
      const next = moveIdByOffset(base, id, delta);
      saveTabOrder(next);
      return next;
    });
  }, []);

  const handleReorderTiles = useCallback((dragId, dropId) => {
    setTileOrder((prev) => {
      const base = (prev && prev.length ? prev : DEFAULT_TILE_IDS).slice();
      for (const tid of DEFAULT_TILE_IDS) {
        if (!base.includes(tid)) base.push(tid);
      }
      const next = moveIdBefore(base, dragId, dropId);
      saveTileOrder(next);
      return next;
    });
  }, []);

  const handleFavoriteTile = useCallback((id) => {
    setTileOrder((prev) => {
      const base = (prev && prev.length ? prev : DEFAULT_TILE_IDS).slice();
      for (const tid of DEFAULT_TILE_IDS) {
        if (!base.includes(tid)) base.push(tid);
      }
      const next = pinIdFirst(base, id);
      saveTileOrder(next);
      return next;
    });
  }, []);

  const handleMoveTile = useCallback((id, delta) => {
    setTileOrder((prev) => {
      const base = (prev && prev.length ? prev : DEFAULT_TILE_IDS).slice();
      for (const tid of DEFAULT_TILE_IDS) {
        if (!base.includes(tid)) base.push(tid);
      }
      const next = moveIdByOffset(base, id, delta);
      saveTileOrder(next);
      return next;
    });
  }, []);

  const openDashboardPage = useCallback(async (pageId, label) => {
    const enabled = tabOn(pageId);
    const opened = await activateDashboardPage(pageId, {
      enabled,
      hiddenPages: hiddenDashboardPages,
      revealPage: (id) => updateHiddenDashboardPage(id, false),
      setActivePage: setActiveTab,
    });
    if (!enabled) {
      toast.error(pagesReady
        ? `${label} is not enabled for this account`
        : "Dashboard access is still loading. Try again shortly.");
    }
    return opened;
  }, [hiddenDashboardPages, pagesReady, tabOn, updateHiddenDashboardPage]);
  const openHolidaysTab = useCallback(
    () => openDashboardPage("holidays", "Events calendar"),
    [openDashboardPage],
  );
  const openIndexEventsTab = useCallback(
    () => openDashboardPage("index-events", "Index Risk events"),
    [openDashboardPage],
  );
  const showImpactTile = true;

  // Dark mode -> toggle html.dark class + persist
  useEffect(() => {
    const el = document.documentElement;
    if (darkMode) el.classList.add("dark"); else el.classList.remove("dark");
    try { localStorage.setItem("darkMode", darkMode ? "1" : "0"); } catch (_) { /* noop */ }
  }, [darkMode]);
  useEffect(() => {
    try { localStorage.setItem("compact", compact ? "1" : "0"); } catch (_) { /* noop */ }
  }, [compact]);
  // Ctrl/Cmd + B toggles compact sidebar
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        setCompact((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Capture the FIRST VIX value we see today as the session baseline so we can
  // compute today's % change accurately.
  useEffect(() => {
    const v = current?.vix;
    if (v == null || v <= 0 || vixSessionOpen) return;
    const today = istDateYmd();
    setVixSessionOpen(v);
    try { localStorage.setItem("vixSessionOpen", JSON.stringify({ date: today, vix: v })); } catch (_) { /* noop */ }
  }, [current?.vix, vixSessionOpen]);

  const loadStatus = useCallback(async () => {
    try {
      const s = await fetchStatus();
      applyMarketHoursFromStatus(s);
      setStatus(s);
    } catch (e) {
      console.error("loadStatus failed", e);
    }
    // Auth state is owned by AuthGate / Header — do not re-fetch on every OI poll.
  }, []);

  const refreshMemberBrokerStatus = useCallback(async () => {
    if (!authState.is_member) return null;
    try {
      const brokerStatus = await userKiteStatus();
      setAuthState((current) => ({ ...current, user_kite: brokerStatus }));
      return brokerStatus;
    } catch (error) {
      console.error("Could not refresh member broker status", error);
      return null;
    }
  }, [authState.is_member]);

  useEffect(() => {
    if (!authState.is_member) return undefined;
    refreshMemberBrokerStatus();
    const id = window.setInterval(refreshMemberBrokerStatus, 60_000);
    return () => window.clearInterval(id);
  }, [authState.is_member, refreshMemberBrokerStatus]);

  useEffect(() => {
    if (demoMode) return undefined;
    if (typeof window === "undefined") return undefined;
    const qs = new URLSearchParams(window.location.search);
    const token = qs.get("request_token");
    if (!token || authState.is_admin || !authState.is_guest) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const data = await completeUserKiteSession(token);
        if (cancelled) return;
        toast.success(`Broker connected${data?.kite_user_id ? ` · ${data.kite_user_id}` : ""}`);
        qs.delete("request_token");
        qs.delete("status");
        qs.delete("action");
        const next = qs.toString();
        window.history.replaceState({}, "", `${window.location.pathname}${next ? `?${next}` : ""}`);
        setActiveTab("positions");
        notifyKiteConnected();
        refreshPositionsBook().catch(() => {});
        await Promise.allSettled([loadStatus(), refreshMemberBrokerStatus()]);
      } catch (e) {
        if (!cancelled) toast.error(friendlyKiteConnectError(e?.response?.data?.detail || e.message || "Could not complete broker login"));
      }
    })();
    return () => { cancelled = true; };
  }, [authState.is_admin, authState.is_guest, loadStatus, refreshMemberBrokerStatus, demoMode]);

  useEffect(() => {
    if (demoMode) return undefined;
    if (typeof window === "undefined") return undefined;
    const qs = new URLSearchParams(window.location.search);
    const kiteStatus = qs.get("kite");
    if (kiteStatus !== "connected" && kiteStatus !== "connect") return undefined;
    qs.delete("kite");
    const next = qs.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${next ? `?${next}` : ""}`);
    setActiveTab("positions");
    if (kiteStatus === "connect") return undefined;
    notifyKiteConnected();
    refreshPositionsBook().catch(() => {});
    loadStatus();
    return undefined;
  }, [loadStatus, demoMode]);

  const [historyReady, setHistoryReady] = useState(true);
  const [availableHistoryMin, setAvailableHistoryMin] = useState(0);
  const [changeBundle, setChangeBundle] = useState(null);
  const [expiryReady, setExpiryReady] = useState(false);
  const [pollMs, setPollMs] = useState(DEFAULT_POLL_MS);
  const [enabledIndices, setEnabledIndices] = useState(INDICES);
  const [indexMeta, setIndexMeta] = useState({});
  // Admin Alert Settings focus — OI toasts/sounds only for these indices.
  // null = not loaded yet → do not client-suppress (backend /alerts already scopes).
  // A hardcoded ["NIFTY"] default used to swallow SENSEX-focus days while still
  // advancing the toast cursor, so alerts looked "dead" forever after.
  const [alertEnabledIndices, setAlertEnabledIndices] = useState(null);
  const alertEnabledRef = useRef(alertEnabledIndices);
  useEffect(() => {
    alertEnabledRef.current = alertEnabledIndices;
  }, [alertEnabledIndices]);
  const indexInAlertFocus = useCallback((idx) => {
    const list = alertEnabledRef.current;
    if (list == null) return true; // settings not loaded — allow
    if (!Array.isArray(list) || list.length === 0) return true;
    const u = String(idx || "").toUpperCase();
    return list.some((x) => String(x).toUpperCase() === u);
  }, []);
  const [oiLoading, setOiLoading] = useState(true);
  const [showStrikeRange, setShowStrikeRange] = useState(false);
  const [showWriterDefense, setShowWriterDefense] = useState(true);
  const [showSuggestion, setShowSuggestion] = useState(true);
  const [showChartSignals, setShowChartSignals] = useState(false);
  const [keepPositionMarkGlowAfterClose, setKeepPositionMarkGlowAfterClose] = useState(true);
  const [positionMarkGlowPct, setPositionMarkGlowPct] = useState(1);
  const [deskAiShow, setDeskAiShow] = useState(false);
  const [deskAiPositions, setDeskAiPositions] = useState(false);
  const [deskAiRadar, setDeskAiRadar] = useState(false);
  const [deskAiMobileOpen, setDeskAiMobileOpen] = useState(false);
  const memberProPreferences = authState.is_member && authState.membership?.plan === "pro"
    ? authState.membership.preferences || {}
    : {};
  const effectiveWriterDefense = !!authState.is_admin
    && (memberProPreferences.show_writer_defense ?? showWriterDefense);
  const effectiveSuggestion = !!authState.is_admin && showSuggestion;
  const effectiveChartSignals = !!authState.is_admin
    && (memberProPreferences.show_chart_signals ?? showChartSignals);
  const effectiveDeskAiShow = deskAiShow && (
    !authState.is_member
    || (authState.membership?.features || []).includes("desk_ai")
  );
  const openDeskAiPanel = useCallback(() => {
    setRightPanelView("desk-ai");
    setRightPanelOpen(true);
  }, []);
  const openDeskAiMobile = useCallback(() => {
    setDeskAiMobileOpen(true);
  }, []);
  // Wall-clock timestamp of the last /change response — used together with a
  // 1s ticker to render a LIVE countdown in the "warming up" banner so users
  // can see the exact time remaining until a true N-min compare unlocks.
  const availableFetchedAtRef = useRef(Date.now());
  const oiReqGenRef = useRef(0);
  const [warmingTick, setWarmingTick] = useState(Date.now());
  useEffect(() => {
    enabledIndicesRef.current = enabledIndices.length ? enabledIndices : INDICES;
  }, [enabledIndices]);
  useEffect(() => {
    if (historyReady) return undefined;
    const id = setInterval(() => setWarmingTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [historyReady]);

  const applyOiPayload = useCallback((data, { pulse = true } = {}) => {
    if (!data?.current) return;
    const idx = String(data.current.index || "").toUpperCase();
    if (idx && idx !== String(activeIndexRef.current || "").toUpperCase()) return;
    setCurrent(data.current);
    setPrevious(data.previous);
    setHistoryReady(data.history_ready !== false);
    setAvailableHistoryMin(Number(data.available_history_minutes || 0));
    availableFetchedAtRef.current = Date.now();
    setDataStatus(data.data_status || null);
    setChangeBundle({
      current: data.current,
      also_windows: data.also_windows || {},
      at: Date.now(),
    });
    setLastPulledAt(data.current?.timestamp || new Date().toISOString());
    if (pulse) {
      setPulsePull(true);
      setTimeout(() => setPulsePull(false), 600);
    }
  }, []);

  const istToday = useCallback(() => {
    try {
      return istDateYmd();
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, []);

  const ensureExpiryForIndex = useCallback(async (idx, { force = false } = {}) => {
    const today = istToday();
    const cached = expiryByIndexRef.current[idx];
    const selectedPast = !!(cached?.selected && String(cached.selected).slice(0, 10) < today);
    const selectedMissing = !!(
      cached?.selected
      && Array.isArray(cached.list)
      && cached.list.length
      && !cached.list.includes(cached.selected)
    );
    const staleDay = !!(cached?.asOf && cached.asOf !== today);
    const stub = !!(cached && cached.fetched === false);
    const thin =
      idx !== "BANKNIFTY"
      && Array.isArray(cached?.list)
      && cached.list.length <= 1
      && !cached?.thinTried;
    if (!force && !selectedPast && !selectedMissing && !staleDay && !stub && !thin && cached?.fetched) {
      return cached;
    }
    if (!force && expiryInflightRef.current[idx]) {
      return expiryInflightRef.current[idx];
    }
    const job = (async () => {
    try {
      const r = await api.get(`/expiries/${idx}`, { timeout: 8000 });
      const list = r.data.expiries || [];
      const meta = r.data.expiries_meta || [];
      const note = r.data.note || null;
      if (!list.length && cached?.list?.length) {
        const keep = { ...cached, fetched: true, asOf: today, thinTried: true, note: note || cached.note };
        expiryByIndexRef.current[idx] = keep;
        return keep;
      }
      const serverSel = r.data.selected && list.includes(r.data.selected) ? r.data.selected : null;
      // Keep a still-valid user/cache pick; otherwise take server nearest (weekly roll).
      let selected = serverSel || list[0] || null;
      if (
        cached?.selected
        && list.includes(cached.selected)
        && String(cached.selected).slice(0, 10) >= today
      ) {
        selected = cached.selected;
      }
      const thinTried = list.length <= 1 && idx !== "BANKNIFTY";
      const entry = { list, meta, note, selected, fetched: true, asOf: today, thinTried };
      expiryByIndexRef.current[idx] = entry;
      if (idx === activeIndexRef.current) {
        setExpiries(list);
        setExpiriesMeta(meta);
        setExpiriesNote(note);
        setSelectedExpiry(selected);
        setExpiryReady(true);
      }
      return entry;
    } catch (e) {
      console.error(`loadExpiries(${idx}) failed`, e);
      const prev = expiryByIndexRef.current[idx] || {};
      const entry = {
        list: prev.list || [],
        meta: prev.meta || [],
        note: prev.note || null,
        selected: prev.selected || null,
        fetched: true,
        asOf: today,
        thinTried: true,
      };
      expiryByIndexRef.current[idx] = entry;
      return entry;
    } finally {
      delete expiryInflightRef.current[idx];
    }
    })();
    expiryInflightRef.current[idx] = job;
    return job;
  }, [istToday]);

  // Poll OI for ALL enabled indices in the background; UI updates only for the active tab.
  const oiInflightRef = useRef(false);
  const oiWarmRestRef = useRef(false);
  const oiRestInflightRef = useRef(false);
  const loadOI = useCallback(async () => {
    if (oiInflightRef.current) {
      pendingOiReloadRef.current = true;
      return;
    }
    const active = activeIndexRef.current;

    const gen = ++oiReqGenRef.current;
    oiInflightRef.current = true;
    setOiLoading(true);
    const alsoFull = [
      ...(oiSettings.hugeShiftWindows || [1, 3, 5]),
      "session", // whole-day bias (9:15 → now) — independent of timeframe pill
    ].join(",");
    const minutes = resolveMinutes(timeframeRef.current);
    const bootLite = !oiWarmRestRef.current;

    try {
      const fetchOne = async (idx, { withAlso } = {}) => {
        const exp =
          idx === active
            ? (selectedExpiryRef.current || expiryByIndexRef.current[idx]?.selected || undefined)
            : (expiryByIndexRef.current[idx]?.selected || undefined);
        try {
          const data = await fetchOIChange(idx, minutes, {
            expiry: exp || undefined,
            also: withAlso ? alsoFull : undefined,
            timeout: 20000,
          });
          oiCacheRef.current[idx] = {
            current: data.current,
            previous: data.previous,
            history_ready: data.history_ready,
            available_history_minutes: data.available_history_minutes,
            data_status: data.data_status,
            also_windows: data.also_windows || {},
            expiry: exp || data.current?.expiry || null,
            at: Date.now(),
          };
          if (data.current?.timestamp) {
            setLastUpdatedByIndex((prev) => (
              prev[idx] === data.current.timestamp
                ? prev
                : { ...prev, [idx]: data.current.timestamp }
            ));
          }
          return { idx, data, ok: true };
        } catch (e) {
          if (e?.response?.status !== 503) console.error(`loadOI(${idx}) failed`, e);
          return { idx, ok: false };
        }
      };

      if (active) {
        const first = await fetchOne(active, { withAlso: !bootLite });
        if (gen !== oiReqGenRef.current) return;
        if (first.ok && first.data) {
          applyOiPayload(first.data, { pulse: true });
          const snapExp = first.data.current?.expiry;
          const snapList = Array.isArray(first.data.current?.expiries)
            ? first.data.current.expiries.map((d) => String(d).slice(0, 10)).filter(Boolean)
            : [];
          if (snapExp || snapList.length) {
            const iso = String(snapExp || snapList[0] || "").slice(0, 10);
            const cachedExp = expiryByIndexRef.current[active];
            const merged = [...new Set([...(cachedExp?.list || []), ...snapList, iso].filter(Boolean))].sort();
            const dates = merged.length ? merged : [iso];
            const meta = annotateExpiries(dates, active);
            const prevMeta = cachedExp?.meta || [];
            const listGrew = !cachedExp?.list?.length || dates.length > (cachedExp.list?.length || 0);
            const tagsDrift = dates.some((d) => {
              const prev = prevMeta.find((m) => m.date === d);
              const next = meta.find((m) => m.date === d);
              return (prev?.tag || "") !== (next?.tag || "");
            });
            if (listGrew || tagsDrift) {
              const entry = {
                list: dates,
                meta,
                note: cachedExp?.note || null,
                selected: cachedExp?.selected && merged.includes(cachedExp.selected) ? cachedExp.selected : iso,
                fetched: !!cachedExp?.fetched,
                asOf: istToday(),
              };
              expiryByIndexRef.current[active] = entry;
              if (active === activeIndexRef.current) {
                setExpiries(entry.list);
                setExpiriesMeta(entry.meta);
                setSelectedExpiry(entry.selected);
                setExpiryReady(true);
              }
            }
          }
        }
        setOiLoading(false);
        ensureExpiryForIndex(active).catch(() => {});
        const requestedAlsoKeys = alsoFull.split(",").filter(Boolean);
        const hasRequestedAlso = first.ok
          && requestedAlsoKeys.every((key) => Object.prototype.hasOwnProperty.call(first.data?.also_windows || {}, key));
        if (bootLite && first.ok && !hasRequestedAlso) {
          window.setTimeout(() => {
            fetchOIChange(active, minutes, {
              expiry: selectedExpiryRef.current || expiryByIndexRef.current[active]?.selected || undefined,
              also: alsoFull,
              timeout: 20000,
            }).then((data) => {
              if (!data) return;
              oiCacheRef.current[active] = {
                ...(oiCacheRef.current[active] || {}),
                also_windows: data.also_windows || {},
                at: Date.now(),
              };
              if (activeIndexRef.current === active) applyOiPayload(data, { pulse: false });
            }).catch(() => {});
          }, 2500);
        }
        const rest = (enabledIndicesRef.current || []).filter((i) => i && i !== active && !isMcxMajorId(i));
        const warmRest = () => {
          if (!rest.length || oiRestInflightRef.current) return;
          oiRestInflightRef.current = true;
          (async () => {
            try {
              for (const idx of rest) {
                await fetchOne(idx, { withAlso: false });
              }
            } finally {
              oiRestInflightRef.current = false;
            }
          })().catch(() => {});
        };
        if (!oiWarmRestRef.current) {
          oiWarmRestRef.current = true;
          window.setTimeout(warmRest, 4000);
        } else {
          warmRest();
        }
      }
    } catch (e) {
      if (gen !== oiReqGenRef.current) return;
      console.error("loadOI failed", e);
    } finally {
      oiInflightRef.current = false;
      if (gen === oiReqGenRef.current) setOiLoading(false);
      if (pendingOiReloadRef.current) {
        pendingOiReloadRef.current = false;
        loadOI();
      }
    }
  }, [oiSettings.hugeShiftWindows, ensureExpiryForIndex, applyOiPayload, istToday]);

  // Load expiries for the active index (hydrate from warm cache when available).
  useEffect(() => {
    if (demoMode) return undefined;
    let cancelled = false;
    const cached = expiryByIndexRef.current[activeIndex];
    if (cached?.selected || cached?.fetched) {
      setExpiries(cached.list || []);
      setExpiriesMeta(cached.meta || []);
      setExpiriesNote(cached.note || null);
      setSelectedExpiry(cached.selected || null);
      setExpiryReady(true);
    } else {
      setExpiryReady(false);
      setSelectedExpiry(null);
    }
    ensureExpiryForIndex(activeIndex).then((entry) => {
      if (cancelled || !entry) return;
      setExpiries(entry.list || []);
      setExpiriesMeta(entry.meta || []);
      setExpiriesNote(entry.note || null);
      setSelectedExpiry(entry.selected || null);
      setExpiryReady(true);
    }).catch((e) => {
      console.error("loadExpiries failed", e);
      if (!cancelled) setExpiryReady(true); // allow unscoped fetch as fallback
    });
    return () => { cancelled = true; };
  }, [activeIndex, ensureExpiryForIndex, demoMode]);

  const handleChangeExpiry = async (exp) => {
    setSelectedExpiry(exp);
    const prev = expiryByIndexRef.current[activeIndex] || {};
    expiryByIndexRef.current[activeIndex] = { ...prev, selected: exp, fetched: true };
    try {
      await api.post(`/expiries/${activeIndex}`, { expiry: exp });
    } catch (e) {
      console.error("setExpiry failed", e);
    }
  };

  const nseLive = nseCashSessionLive(status);

  // Poll alerts — toast/sound for new backend alerts regardless of which
  // dashboard tab is open (Positions, Straddle, etc.). Backend /alerts already
  // filters by admin alert-focus indices; do not re-filter here or a stale
  // client default can skip every toast while burning the cursor.
  const loadAlerts = useCallback(async () => {
    try {
      const data = await fetchAlerts();
      const list = data.alerts || [];
      setAlerts(list);

      if (!list.length) {
        // Empty poll must not leave cursor at null — otherwise the first real
        // alert looks like "first hydrate" and is silently swallowed.
        if (lastAlertIdRef.current === null) lastAlertIdRef.current = "";
        return;
      }

      const newestId = list[0].created_at;
      if (lastAlertIdRef.current === null) {
        // First non-empty hydrate — seed cursor only, no historical toasts.
        lastAlertIdRef.current = newestId;
        return;
      }
      // NSE cash/F&O closed (or status not in yet): keep the list, never toast last-session spikes.
      if (!nseLive || isMarketQuiescent(status)) {
        lastAlertIdRef.current = newestId;
        return;
      }
      if (newestId === lastAlertIdRef.current) return;

      const prevId = lastAlertIdRef.current;
      lastAlertIdRef.current = newestId;

      // Surface every new alert since last poll (newest last → toast newest on top).
      const fresh = [];
      for (const a of list) {
        if (prevId && a.created_at === prevId) break;
        // After clear/empty sentinel (""), treat entire current page as new
        // but cap so we do not spam a huge backlog.
        fresh.push(a);
        if (fresh.length >= 1) break;
      }
      for (const a of fresh.reverse()) {
        const isBullish = a.direction?.toLowerCase().includes("bullish") || a.severity === "info";
        const toastFn = isBullish ? toast.success : toast.error;
        const tf = timeframeRef.current;
        const winLabel = ({
          1: "1 min", 3: "3 mins", 5: "5 mins", 10: "10 mins", 15: "15 mins",
          30: "30 mins", 60: "1 Hr", 120: "2 Hrs", 180: "3 Hrs", full: "Full Day",
        })[tf] || (tf != null ? `${tf} mins` : "15 mins");
        const { title, description: desc } = oiBoardAlertCopy({
          index: a.index,
          direction: a.direction,
          windowLabel: winLabel,
          strikes: a.strikes,
          isAdmin: !!authState.is_admin,
        });
        const isDemoSample = demoMode && a.sample === true;
        surfaceAlert({
          toastFn,
          variant: isBullish ? "success" : "error",
          title: isDemoSample ? `Sample · ${title}` : title,
          description: isDemoSample
            ? `Illustrative walkthrough alert · ${desc || a.direction || "OI move"}`
            : desc || [
            a.index,
            a.direction,
            a.price != null ? `Price ${Number(a.price).toFixed(2)}` : null,
            a.atm != null ? `ATM ${a.atm}` : null,
          ].filter(Boolean).join(" · "),
          duration: 8000,
          // Sample alerts stay inside the app and cannot masquerade as live push or sound alerts.
          soundKind: isDemoSample ? undefined : "reversal",
          playSound: isDemoSample ? undefined : playEntitledAlertSound,
          pushFn: isDemoSample ? undefined : push,
          pushTitle: `OI Reversal · ${a.index}`,
          pushBody: a.direction || a.message || "OI alert",
        });
      }
      if (fresh.length) {
        setFlash(true);
        setTimeout(() => setFlash(false), 1800);
      }
    } catch (e) {
      console.error("loadAlerts failed", e);
    }
  }, [push, nseLive, status, demoMode, playEntitledAlertSound, authState.is_admin]);

  const loadTickers = useCallback(async () => {
    try {
      const data = await fetchTickers();
      const spots = {};
      for (const t of data?.tickers || []) {
        if (!t?.index) continue;
        const n = Number(t.ltp);
        const candidate = { price: n, asOf: t.as_of || data.fetched_at };
        if (shouldReplaceSpotQuote(liveSpotQuotesRef.current[t.index], candidate)) {
          liveSpotQuotesRef.current[t.index] = candidate;
          spots[t.index] = n;
        }
      }
      setTickerQuotes((prev) => {
        const out = { ...prev };
        for (const t of data?.tickers || []) {
          if (!t?.index) continue;
          const cur = out[t.index] || {};
          const currentQuote = liveSpotQuotesRef.current[t.index];
          const fallbackLtp = Number(t.ltp);
          const merged = {
            ...cur,
            ...t,
            ltp: currentQuote?.price
              ?? (Number.isFinite(fallbackLtp) && fallbackLtp > 0 ? fallbackLtp : cur.ltp),
          };
          const iep = mergeIndicativeClose(cur, t, { keepLast: iepKeepRef.current });
          if (iep != null) {
            merged.indicative_close_price = iep;
            if (t.indicative_change_pct != null) merged.indicative_change_pct = t.indicative_change_pct;
          } else {
            delete merged.indicative_close_price;
            delete merged.indicative_change_pct;
            delete merged.indicative_change;
          }
          out[t.index] = merged;
        }
        return out;
      });
      if (Object.keys(spots).length) {
        setLiveSpotPrices((prev) => {
          const out = { ...prev };
          for (const [idx, px] of Object.entries(spots)) {
            out[idx] = px;
          }
          return out;
        });
      }
    } catch (e) {
      console.error("loadTickers failed", e);
    }
  }, []);
  // Seed demo header data immediately instead of waiting for closed-market polling.
  useEffect(() => {
    if (!demoMode) return;
    loadTickers();
    loadAlerts();
  }, [demoMode, loadAlerts, loadTickers]);

  // ---- Straddle + Positions poll intervals (from API settings) ----
  const [straddlePollMs, setStraddlePollMs] = useState(15000); // until /config: then straddle_poll_interval_seconds
  const [positionsPollMs, setPositionsPollMs] = useState(2000);

  useEffect(() => {
    if (!activeIndex) return undefined;
    const t = window.setTimeout(() => {
      prefetchStraddleHistory(activeIndex, { expiry: selectedExpiry || undefined });
    }, 2500);
    return () => window.clearTimeout(t);
  }, [activeIndex, selectedExpiry]);

  // Other expiries fill after first OI paint inside loadOI (do not stampede /expiries here).

  const applyDeskAi = useCallback((d) => {
    if (!d) return;
    if (typeof d.desk_ai_show === "boolean") setDeskAiShow(d.desk_ai_show);
    else if (typeof d.desk_ai_admin === "boolean" || typeof d.desk_ai_public === "boolean") {
      setDeskAiShow(!!d.desk_ai_admin || !!d.desk_ai_public);
    }
    if (typeof d.desk_ai_positions === "boolean") setDeskAiPositions(d.desk_ai_positions);
    if (typeof d.desk_ai_radar === "boolean") setDeskAiRadar(d.desk_ai_radar);
  }, []);

  const applyServerSettings = useCallback((d) => {
    if (!d || typeof d !== "object") return;
    applyMarketHoursFromStatus(d);
    const oiSec = Number(d.oi_poll_interval_seconds ?? d.poll_interval_seconds);
    if (Number.isFinite(oiSec) && oiSec > 0) {
      const next = oiSec * 1000;
      setPollMs((prev) => (prev === next ? prev : next));
    }
    const straddleSec = Number(d.straddle_poll_interval_seconds);
    if (Number.isFinite(straddleSec) && straddleSec > 0) {
      const next = straddleSec * 1000;
      setStraddlePollMs((prev) => (prev === next ? prev : next));
    }
    const posSec = Number(d.positions_poll_interval_seconds);
    if (Number.isFinite(posSec) && posSec > 0) {
      const next = Math.max(1000, posSec * 1000);
      setPositionsPollMs((prev) => (prev === next ? prev : next));
      setPositionsBookPollMs(next);
    }
    if (Array.isArray(d.visible_pages)) setVisiblePages(sanitizePageList(d.visible_pages));
    if (Array.isArray(d.admin_visible_pages)) {
      setAdminVisiblePages(sanitizePageList(d.admin_visible_pages, undefined, true));
    }
    if (typeof d.sitewalkthrough_enabled === "boolean") {
      setSiteWalkthroughEnabled(d.sitewalkthrough_enabled);
    }
    if (Array.isArray(d.enabled_indices) && d.enabled_indices.length) {
      const next = normalizeEnabledIndices(d.enabled_indices, !!d.mcx_desk_on);
      setEnabledIndices(next);
      const day = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }).format(new Date());
      const dayKey = ({ Mon: "0", Tue: "1", Wed: "2", Thu: "3", Fri: "4" })[day];
      const configured = d.weekday_dashboard_defaults?.[dayKey];
      setActiveIndex((cur) => configured && next.includes(configured) ? configured : (next.includes(cur) ? cur : next[0]));
    }
    if (d.indices && typeof d.indices === "object") setIndexMeta(d.indices);
    if (Array.isArray(d.alert_enabled_indices) && d.alert_enabled_indices.length) {
      setAlertEnabledIndices(d.alert_enabled_indices);
    }
    if (typeof d.show_strike_range === "boolean") setShowStrikeRange(d.show_strike_range);
    if (typeof d.show_market_memory === "boolean") setShowMarketMemory(d.show_market_memory);
    if (typeof d.show_writer_defense === "boolean") setShowWriterDefense(d.show_writer_defense);
    if (typeof d.show_suggestion === "boolean") setShowSuggestion(d.show_suggestion);
    if (typeof d.show_chart_signals === "boolean") setShowChartSignals(d.show_chart_signals);
    if (typeof d.position_mark_glow_after_close === "boolean") setKeepPositionMarkGlowAfterClose(d.position_mark_glow_after_close);
    if (Number.isFinite(Number(d.position_mark_glow_pct))) setPositionMarkGlowPct(Number(d.position_mark_glow_pct));
    const toastOpacity = Number(d.alert_toast_opacity);
    if (Number.isFinite(toastOpacity)) {
      document.documentElement.style.setProperty("--oi-alert-toast-opacity", String(Math.max(60, Math.min(100, toastOpacity)) / 100));
    }
    setPopupOpacity({
      overnight: Math.max(60, Math.min(100, Number(d.overnight_popup_opacity) || 92)),
      marketIntel: Math.max(60, Math.min(100, Number(d.market_intel_popup_opacity) || 92)),
    });
    if ("cas_iep_enabled" in d || "cas_iep_force" in d || "cas_iep_start_ist" in d || "cas_iep_end_ist" in d) {
      setCasIepCfg((prev) => ({
        enabled: d.cas_iep_enabled !== false,
        force: !!d.cas_iep_force,
        startIst: d.cas_iep_start_ist || prev.startIst,
        endIst: d.cas_iep_end_ist || prev.endIst,
      }));
    }
    applyDeskAi(d);
    setPagesReady(true);
  }, [applyDeskAi]);

  const patchDeskAi = useCallback(async (patch) => {
    const prev = { show: deskAiShow, radar: deskAiRadar, positions: deskAiPositions };
    if (typeof patch.desk_ai_show === "boolean") setDeskAiShow(patch.desk_ai_show);
    if (typeof patch.desk_ai_radar === "boolean") setDeskAiRadar(patch.desk_ai_radar);
    if (typeof patch.desk_ai_positions === "boolean") setDeskAiPositions(patch.desk_ai_positions);
    try {
      const { data } = await api.post("/desk-ai", patch);
      applyDeskAi(data);
    } catch (e) {
      setDeskAiShow(prev.show);
      setDeskAiRadar(prev.radar);
      setDeskAiPositions(prev.positions);
      toast.error(e?.response?.data?.detail || "Could not save Desk AI");
    }
  }, [applyDeskAi, deskAiShow, deskAiRadar, deskAiPositions]);

  const fetchSettings = useCallback(async () => {
    try {
      const data = await fetchConfig();
      if (data) applyServerSettings(data);
    } catch (e) {
      console.error("Failed to fetch settings", e);
    }
  }, [applyServerSettings]);

  const toggleSiteWalkthrough = useCallback(async (enabled) => {
    const previous = siteWalkthroughEnabled;
    setSiteWalkthroughEnabled(enabled);
    try {
      // Save only this admin setting; anonymous walkthrough availability is checked by /auth/state.
      await api.post("/settings", { sitewalkthrough_enabled: enabled });
      invalidateConfigCache();
      toast.success(`Site walkthrough ${enabled ? "enabled" : "disabled"}`);
    } catch (error) {
      setSiteWalkthroughEnabled(previous);
      toast.error(error?.response?.data?.detail || "Could not update the site walkthrough");
    }
  }, [siteWalkthroughEnabled]);

  useEffect(() => {
    const onMaintenanceState = (event) => {
        const details = event.detail || {};
        if (typeof details.sitewalkthrough_enabled === "boolean") {
          setSiteWalkthroughEnabled(details.sitewalkthrough_enabled && details.maintenance_mode !== true);
        } else if (details.maintenance_mode === true) {
          setSiteWalkthroughEnabled(false);
        }
        if (typeof details.maintenance_mode === "boolean") {
          setAuthState((current) => ({ ...current, maintenance_mode: details.maintenance_mode }));
        }
        invalidateConfigCache();
      };
    window.addEventListener("oi-maintenance-state", onMaintenanceState);
    return () => window.removeEventListener("oi-maintenance-state", onMaintenanceState);
  }, []);

  // Boot: pull /config once so poll interval is correct before first OI tick.
  useEffect(() => {
    fetchConfig().then((data) => {
      applyServerSettings(data || {});
    }).catch(() => { setPagesReady(true); });
  }, [applyServerSettings, demoMode]);

  // Auth state — AuthGate already fetched; listen, then refresh later (no boot stampede).
  useEffect(() => {
    if (demoMode) return undefined;
    let cancelled = false;
    const refreshAuth = async () => {
      try {
        const { data } = await api.get("/auth/state");
        if (cancelled) return;
        if (!isAuthStateUsable(data)) return;
        setAuthState(data);
        try {
          window.dispatchEvent(new CustomEvent("oi-admin-auth-state", { detail: data }));
        } catch (_) { /* noop */ }
      } catch (_) { /* ignore */ }
    };
    const onState = (e) => {
      if (!cancelled && isAuthStateUsable(e?.detail)) setAuthState(e.detail);
    };
    window.addEventListener("oi-admin-auth-state", onState);
    try {
      const last = window.__oi_last_auth_state;
      if (last) setAuthState(last);
    } catch (_) { /* noop */ }
    const boot = setTimeout(refreshAuth, 8000);
    const id = setInterval(refreshAuth, 60_000);
    const onIndices = () => {
      if (cancelled) return;
      setSettingsOpen(false);
      setIndexManagerOpen(true);
    };
    window.addEventListener("oi-admin-open-indices", onIndices);
    return () => {
      cancelled = true;
      clearTimeout(boot);
      clearInterval(id);
      window.removeEventListener("oi-admin-auth-state", onState);
      window.removeEventListener("oi-admin-open-indices", onIndices);
    };
  }, [demoMode]);

  useEffect(() => {
    const onSaved = (e) => applyServerSettings(e?.detail);
    window.addEventListener("oi-settings-saved", onSaved);
    return () => window.removeEventListener("oi-settings-saved", onSaved);
  }, [applyServerSettings]);

  useQuiescentAwarePolling(fetchSettings, 60000, [fetchSettings, status?.market?.is_market_open], { status, dedupeKey: "dash-settings", delayMs: 8000 });

  // Status polling stops after close. Wake the demo at its actual session open;
  // normal desks retain the existing 09:00 pre-market wake-up.
  useEffect(() => {
    const now = new Date();
    const today = todayIST();
    const tradingDate = isTradingDayIST(today) ? today : nextTradingDayIST(today);
    const regularWakeMinute = demoMode ? 9 * 60 + 15 : 9 * 60;
    const todayOpenMinute = demoMode
      ? (specialSessionOpenMinute(today) ?? regularWakeMinute)
      : regularWakeMinute;
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === "hour")?.value || 0);
    const minute = Number(parts.find((p) => p.type === "minute")?.value || 0);
    const todayPreOpen = tradingDate === today && hour * 60 + minute < todayOpenMinute;
    const targetDate = todayPreOpen ? today : nextTradingDayIST(today);
    const targetOpenMinute = demoMode
      ? (specialSessionOpenMinute(targetDate) ?? regularWakeMinute)
      : regularWakeMinute;
    const targetHour = String(Math.floor(targetOpenMinute / 60)).padStart(2, "0");
    const targetMinute = String(targetOpenMinute % 60).padStart(2, "0");
    const target = new Date(`${targetDate}T${targetHour}:${targetMinute}:00+05:30`);
    const delay = Math.max(0, target.getTime() - Date.now());
    const id = window.setTimeout(() => loadStatus(), delay);
    return () => window.clearTimeout(id);
  }, [demoMode, loadStatus, status?.market?.is_market_open]);

  useQuiescentAwarePolling(loadStatus, 15000, [loadStatus], { status, dedupeKey: "dash-status", delayMs: 800 });
  const oiStatus = status
    ? { ...status, market: { ...status.market, is_market_open: status.market?.is_oi_polling === true } }
    : status;
  useQuiescentAwarePolling(loadOI, pollMs, [loadOI, pollMs, status?.market?.is_oi_polling], { status: oiStatus, dedupeKey: "dash-oi", delayMs: 0 });
  // Force an IMMEDIATE refetch whenever the user picks a different timeframe,
  // index, or expiry. Skip the first mount (poller already loads) and skip when
  // the expiry picker merely catches up to a snapshot we already painted.
  const oiCtxRef = useRef({ timeframe, activeIndex, selectedExpiry });
  const oiUserChangeReadyRef = useRef(false);
  useEffect(() => {
    if (!oiUserChangeReadyRef.current) {
      oiUserChangeReadyRef.current = true;
      oiCtxRef.current = { timeframe, activeIndex, selectedExpiry };
      return;
    }
    const prev = oiCtxRef.current;
    if (prev.timeframe === timeframe && prev.activeIndex === activeIndex && prev.selectedExpiry === selectedExpiry) return;
    const cached = oiCacheRef.current[activeIndex];
    const expiryCaughtUp =
      prev.timeframe === timeframe
      && prev.activeIndex === activeIndex
      && selectedExpiry
      && (cached?.expiry === selectedExpiry || cached?.current?.expiry === selectedExpiry);
    oiCtxRef.current = { timeframe, activeIndex, selectedExpiry };
    if (expiryCaughtUp) return;
    loadOI();
  }, [timeframe, activeIndex, selectedExpiry, loadOI]);
  // The walkthrough only polls local fixtures, so keep its three sample indices visibly animated.
  useQuiescentAwarePolling(loadTickers, demoMode ? 5000 : 60000, [loadTickers, status?.market?.is_market_open, demoMode], { status, dedupeKey: "dash-tickers", delayMs: 2500, allowDuringQuiescent: true });
  useQuiescentAwarePolling(
    async () => {
      await loadAlerts();
    },
    5000,
    [loadAlerts, status?.market?.is_market_open],
    { status, dedupeKey: "dash-alerts", delayMs: 2500 },
  );

  // When index changes, hydrate from warm cache immediately so the chart never goes cold.
  const prevIndexRef = useRef(activeIndex);
  useEffect(() => {
    if (prevIndexRef.current === activeIndex) return;
    prevIndexRef.current = activeIndex;
    setStrikeRange({ min: null, max: null });
    const cached = oiCacheRef.current[activeIndex];
    if (cached?.current) {
      applyOiPayload(cached, { pulse: false });
    } else {
      setChangeBundle(null);
      const live = liveSpotPricesRef.current?.[activeIndex];
      const tick = tickerQuotesRef.current?.[activeIndex];
      const price = pickIndexLtp({ idx: activeIndex, live, tickerLtp: tick?.ltp, current: null });
      setCurrent({
        index: activeIndex,
        price: price,
        atm: null,
        strikes: [],
        timestamp: null,
      });
      setPrevious(null);
    }
  }, [activeIndex, applyOiPayload]);

  // If enabled_indices no longer includes activeIndex, switch to the first enabled.
  useEffect(() => {
    if (enabledIndices.length && !enabledIndices.includes(activeIndex)) {
      setActiveIndex(enabledIndices[0]);
    }
  }, [enabledIndices, activeIndex]);

  // ATM ± N recenters whenever spot/ATM moves. "all" always uses the full chain.
  useEffect(() => {
    if (!current?.strikes?.length) return;
    if (!followAtm && strikesAround !== "all") return;
    const nums = current.strikes.map((s) => s.strike);
    const win = atmWindow(nums, current.atm, strikesAround);
    setStrikeRange((prev) => (prev.min === win.min && prev.max === win.max ? prev : win));
  }, [current, followAtm, strikesAround]);

  // Chart window = live ATM ± N (or manual min/max when followAtm is off).
  const filteredCurrent = useMemo(() => {
    if (!current) return null;
    let strikes = [...current.strikes].sort((a, b) => a.strike - b.strike);
    const nums = strikes.map((s) => s.strike);
    const win = followAtm || strikesAround === "all"
      ? atmWindow(nums, current.atm, strikesAround)
      : strikeRange;
    if (win.min != null && win.max != null && win.min !== "" && win.max !== "") {
      const lo = Math.min(Number(win.min), Number(win.max));
      const hi = Math.max(Number(win.min), Number(win.max));
      strikes = strikes.filter((s) => s.strike >= lo && s.strike <= hi);
    }
    return { ...current, strikes };
  }, [current, strikeRange, strikesAround, followAtm]);

  const handleToggleNotif = async () => {
    await unlockSounds();
    if (notifEnabled) {
      setNotifEnabled(false);
      try { localStorage.setItem(NOTIF_LS, "0"); } catch { /* noop */ }
      toast.message("Desk notifications off");
      return;
    }
    const perm = await requestPermission();
    if (perm === "denied") {
      toast.error("Notifications blocked by browser");
      return;
    }
    setNotifEnabled(true);
    try { localStorage.setItem(NOTIF_LS, "1"); } catch { /* noop */ }
    if (perm === "granted") {
      toast.success("Desktop notifications on — a test Chrome banner should appear now");
      pushOs(
        "StrikLenz notifications on",
        "Alerts will also show here when this window is in the background or on another screen.",
        { force: true },
      );
    } else {
      toast.success("In-app alerts on (browser permission pending)");
    }
  };

  const handleClearAlerts = async () => {
    await clearAlerts();
    setAlerts([]);
    // Sentinel (not null): next real alert must toast, not look like first hydrate.
    lastAlertIdRef.current = "";
    toast.success("Alerts cleared");
  };

  const applyStrikesAround = useCallback((n) => {
    setFollowAtm(true);
    setStrikesAround(n);
    try {
      localStorage.setItem(STRIKES_AROUND_KEY, String(n));
    } catch { /* noop */ }
    if (!current?.strikes?.length) return;
    setStrikeRange(atmWindow(current.strikes.map((s) => s.strike), current.atm, n));
  }, [current]);

  const handleStrikeRangeChange = useCallback((next) => {
    setFollowAtm(false);
    setStrikeRange(next);
  }, []);

  const handleReset = () => {
    applyStrikesAround(10);
  };

  const changeSummary = useMemo(() => {
    if (!filteredCurrent || !previous) return null;
    const prevMap = new Map();
    (previous.strikes || []).forEach((s) => prevMap.set(s.strike, s));
    let ce = 0, pe = 0, baseCE = 0, basePE = 0;
    for (const s of filteredCurrent.strikes) {
      const p = prevMap.get(s.strike);
      if (!p) continue;
      ce += s.ce_oi - p.ce_oi;
      pe += s.pe_oi - p.pe_oi;
      baseCE += p.ce_oi || 0;
      basePE += p.pe_oi || 0;
    }
    const denom = (baseCE + basePE) || 1;
    const rawIntensity = Math.abs(pe - ce) / denom;
    const intensity = Math.min(1, rawIntensity * 20);
    // Percentage change vs baseline for CE and PE separately — used by the
    // configurable Change Alert toast so the user can set "notify me when CE
    // or PE OI moves >= X %".
    const cePct = baseCE > 0 ? (ce / baseCE) * 100 : 0;
    const pePct = basePE > 0 ? (pe / basePE) * 100 : 0;
    return { ce, pe, cePct, pePct, baseCE, basePE, prevAt: previous?.timestamp, intensity, bullish: pe - ce >= 0 };
  }, [filteredCurrent, previous]);

  // Whole-day bias: session open (≈9:15 IST) → latest snapshot.
  // Independent of the timeframe pill so NIFTY/SENSEX/BANKNIFTY each show
  // their own day bias with the same methodology.
  const dayBiasSummary = useMemo(() => {
    const sessPrev = changeBundle?.also_windows?.session?.previous;
    if (!filteredCurrent || !sessPrev) return null;
    const prevMap = new Map();
    (sessPrev.strikes || []).forEach((s) => prevMap.set(s.strike, s));
    let ce = 0, pe = 0;
    for (const s of filteredCurrent.strikes || []) {
      const p = prevMap.get(s.strike);
      if (!p) continue;
      ce += (s.ce_oi || 0) - (p.ce_oi || 0);
      pe += (s.pe_oi || 0) - (p.pe_oi || 0);
    }
    const total = Math.abs(ce) + Math.abs(pe) || 1;
    const net = pe - ce;
    const intensity = Math.min(1, Math.abs(net) / total);
    return {
      ce,
      pe,
      intensity,
      bullish: net >= 0,
      minutes: changeBundle?.also_windows?.session?.minutes || null,
      prevAt: sessPrev.timestamp,
      asOf: filteredCurrent.timestamp,
    };
  }, [filteredCurrent, changeBundle]);

  // Frontend-side alert engine: fires a toast + browser notification whenever
  // the aggregated CE / PE change for the CURRENT timeframe crosses a strong
  // intensity threshold. Cooldown prevents repeated alerts on every 30s pull
  // while the same condition persists.
  const tfLabelMap = {
    1: "1 min", 3: "3 mins", 5: "5 mins", 10: "10 mins", 15: "15 mins",
    30: "30 mins", 60: "1 Hr", 120: "2 Hrs", 180: "3 Hrs", full: "Full Day",
  };
  const timeframeLabel = tfLabelMap[timeframe] || `${timeframe} min`;

  // Human-readable start-of-window label used for the mini time slider.
  const windowStartLabel = useMemo(() => {
    if (timeframe === "full") return "9:15 AM";
    if (current?.timestamp) {
      const mins = resolveMinutes(timeframe);
      const d = new Date(new Date(current.timestamp).getTime() - mins * 60000);
      return formatClock(d.toISOString(), true);
    }
    if (previous?.timestamp) return formatClock(previous.timestamp, true);
    return "—";
  }, [timeframe, previous, current]);

  // ---------- Trader intelligence panel ----------
  // Max Pain = strike with minimum aggregate option value at expiry
  // (Σ_all-strikes max(0, spot-K) * CE_OI + max(0, K-spot) * PE_OI).
  const marketIntel = useMemo(() => {
    if (!filteredCurrent?.strikes?.length) return null;
    const strikes = filteredCurrent.strikes;
    const spot = filteredCurrent.price || filteredCurrent.atm;

    // Max Pain
    let maxPainStrike = null;
    let minPain = Infinity;
    for (const s of strikes) {
      let pain = 0;
      for (const t of strikes) {
        pain += Math.max(0, s.strike - t.strike) * (t.ce_oi || 0);
        pain += Math.max(0, t.strike - s.strike) * (t.pe_oi || 0);
      }
      if (pain < minPain) { minPain = pain; maxPainStrike = s.strike; }
    }

    // Support & resistance = strikes with highest OI (writers = smart money)
    const byCE = [...strikes].sort((a, b) => (b.ce_oi || 0) - (a.ce_oi || 0));
    const byPE = [...strikes].sort((a, b) => (b.pe_oi || 0) - (a.pe_oi || 0));
    const resistance = byCE[0]?.strike;
    const support = byPE[0]?.strike;

    // PCR (Put/Call Ratio) on total OI in filtered window
    let totCE = 0, totPE = 0;
    strikes.forEach((s) => { totCE += s.ce_oi || 0; totPE += s.pe_oi || 0; });
    const pcr = totCE > 0 ? totPE / totCE : 0;

    // ATM-band buildup classification (uses previous snapshot deltas + price change)
    const prevMap = new Map();
    (previous?.strikes || []).forEach((s) => prevMap.set(s.strike, s));
    const priceDeltaPct = previous?.price && spot
      ? ((spot - previous.price) / previous.price) * 100
      : 0;

    let atmPeDelta = 0, atmCeDelta = 0;
    const atm = filteredCurrent.atm;
    for (const s of strikes) {
      if (Math.abs(s.strike - atm) <= (atm * 0.005)) {
        const p = prevMap.get(s.strike);
        if (p) { atmPeDelta += s.pe_oi - p.pe_oi; atmCeDelta += s.ce_oi - p.ce_oi; }
      }
    }

    // Overall verdict blends OI-change intensity (from changeSummary), PCR level
    // and short-term price movement into a single -100..+100 score.
    let oiScore = 0;
    if (changeSummary) {
      const norm = changeSummary.pe - changeSummary.ce;
      const base = Math.max(1, totCE + totPE);
      oiScore = Math.max(-1, Math.min(1, (norm / base) * 25));
    }
    const pcrScore = Math.max(-1, Math.min(1, (pcr - 1) / 1)); // >1 bullish
    const priceScore = Math.max(-1, Math.min(1, priceDeltaPct / 0.4));
    const blended = (oiScore * 0.5 + pcrScore * 0.2 + priceScore * 0.3);
    const score = Math.round(blended * 100);

    let label = "Neutral", tone = "slate";
    if (score >= 60) { label = "Strong Bullish"; tone = "emerald"; }
    else if (score >= 25) { label = "Bullish"; tone = "emerald"; }
    else if (score <= -60) { label = "Strong Bearish"; tone = "rose"; }
    else if (score <= -25) { label = "Bearish"; tone = "rose"; }

    return {
      maxPain: maxPainStrike, support, resistance, pcr, pcrScore,
      atmPeDelta, atmCeDelta, priceDeltaPct, score, label, tone,
    };
  }, [filteredCurrent, previous, changeSummary]);

  const gexToday = useMemo(() => {
    return computeDealerGammaFromSnapshots({
      current,
      previous,
      indexName: activeIndex,
      lotSize: oiSettings.lotSize?.[activeIndex],
    });
  }, [current, previous, activeIndex, oiSettings.lotSize]);
  const gexGuide = gexToday ? dealerGammaGuide(gexToday.gexLakhCrorePer1Pct, {
    byStrike: gexToday.byStrike,
    updatedAt: gexToday.snapshot.timestamp,
    spot: gexToday.snapshot.price,
    expiry: gexToday.snapshot.expiry,
    directionalScore: gexToday.isRetained ? null : marketIntel?.score,
    priceDeltaPct: gexToday.isRetained ? null : marketIntel?.priceDeltaPct,
    callOiChange: gexToday.isRetained ? null : changeSummary?.ce,
    putOiChange: gexToday.isRetained ? null : changeSummary?.pe,
    timeframeLabel,
    snapshotLabel: gexToday.isRetained ? "Last valid snapshot" : undefined,
    spotBandPct: gexToday.spotBandPct,
    includedStrikeCount: gexToday.includedStrikeCount,
    sourceStrikeCount: gexToday.sourceStrikeCount,
  }) : null;

  // Configurable "OI Change" toast threshold — user-editable in the warming-up
  // banner (see below). Persisted in localStorage.
  const [changeAlertPct, setChangeAlertPct] = useState(loadChangeAlertPct);
  useEffect(() => {
    try { localStorage.setItem(CHANGE_ALERT_PCT_KEY, String(changeAlertPct)); } catch { /* noop */ }
  }, [changeAlertPct]);
  // Track last-fired timestamp for the percentage-based toast so we don't spam
  // the user on every 15-second pull while the same condition persists.
  const lastPctAlertRef = useRef(0);

  const pushActivity = useCallback((ev) => {
    // Dedupe: same (type,index,strike,side,window,bucket-of-minute) inside a run.
    const bucket = Math.floor(Date.now() / (60 * 1000)); // 1-minute bucket
    const key = `${ev.type}|${ev.index}|${ev.strike || ""}|${ev.side || ""}|${ev.window || ""}|${bucket}`;
    if (seenActivityRef.current.has(key)) return;
    seenActivityRef.current.add(key);
    setActivity((prev) => [{ ...ev, id: `${key}:${Date.now()}` }, ...prev].slice(0, 200));
  }, []);

  useEffect(() => {
    if (!changeSummary || !lastPulledAt) return;
    // Update "last pull change" every time new data arrives so the UI can show
    // both when data was pulled and the OI change seen at that pull.
    setLastPullChange({ ce: changeSummary.ce, pe: changeSummary.pe, at: lastPulledAt, timeframeLabel });
    // Fire local alert ONLY while NSE cash/F&O is open — last-session OI must not toast.
    if (!nseCashSessionLive(status) || isMarketQuiescent(status)) return;
    if (!memberCanReceiveOiChange || !memberAlertIndexEnabled) return;
    // Admin Alert Settings: only alert for selected indices (OI may still load others).
    if (!indexInAlertFocus(activeIndex)) return;
    // Fire local alert if intensity crosses threshold and cooldown has elapsed.
    const now = Date.now();
    if (
      !authState.is_member &&
      changeSummary.intensity >= ALERT_INTENSITY &&
      now - lastLocalAlertRef.current > ALERT_COOLDOWN_MS
    ) {
      lastLocalAlertRef.current = now;
      const { title: msg, description: desc } = oiPressureCopy({
        index: activeIndex,
        bullish: changeSummary.bullish,
        windowLabel: timeframeLabel,
        pe: changeSummary.pe,
        ce: changeSummary.ce,
        isAdmin: !!authState.is_admin,
      });
      surfaceAlert({
        toastFn: changeSummary.bullish ? toast.success : toast.error,
        variant: changeSummary.bullish ? "success" : "error",
        title: msg,
        description: desc,
        duration: 6000,
        soundKind: "reversal",
        playSound: playEntitledAlertSound,
        pushFn: push,
        pushTitle: `OI Change · ${activeIndex}`,
        pushBody: msg,
      });
      try {
        pushActivity({
          type: "oi-intensity",
          index: activeIndex,
          at: new Date().toISOString(),
          message: msg,
          ce: changeSummary.ce,
          pe: changeSummary.pe,
        });
      } catch (_) { /* noop */ }
      setFlash(true);
      setTimeout(() => setFlash(false), 1800);
    }

    // -------- Custom-threshold "Change Alert" toast --------
    // Fires whenever |CE %| OR |PE %| change vs the previous-window baseline
    // crosses the user-configured `changeAlertPct` value. Independent cooldown
    // from the intensity-based alert above so both can coexist without spam.
    const cePctAbs = Math.abs(changeSummary.cePct || 0);
    const pePctAbs = Math.abs(changeSummary.pePct || 0);
    const worstPct = Math.max(cePctAbs, pePctAbs);
    if (
      worstPct >= (authState.is_member
        ? Number(memberPreferences.oi_change_threshold_pct || 15)
        : changeAlertPct) &&
      now - lastPctAlertRef.current > (authState.is_member
        ? Number(memberPreferences.alert_cooldown_seconds || 300) * 1000
        : ALERT_COOLDOWN_MS) &&
      previous // fire once we have a compare baseline (even while warming toward full window)
    ) {
      lastPctAlertRef.current = now;
      const which = cePctAbs >= pePctAbs ? "CE" : "PE";
      const pctVal = which === "CE" ? changeSummary.cePct : changeSummary.pePct;
      const { title, description: desc } = oiPctCopy({
        index: activeIndex,
        side: which,
        pct: pctVal,
        windowLabel: timeframeLabel,
        pe: changeSummary.pe,
        ce: changeSummary.ce,
        isAdmin: !!authState.is_admin,
      });
      const isBull = (which === "PE" && pctVal >= 0) || (which === "CE" && pctVal < 0);
      surfaceAlert({
        toastFn: isBull ? toast.success : toast.error,
        variant: isBull ? "success" : "error",
        title,
        description: desc,
        duration: 7000,
        soundKind: "reversal",
        playSound: playEntitledAlertSound,
        pushFn: push,
        pushTitle: `OI Change Alert · ${activeIndex}`,
        pushBody: title,
      });
      try {
        pushActivity({
          type: "oi-change-alert",
          index: activeIndex,
          side: which,
          at: new Date().toISOString(),
          message: title,
          ce: changeSummary.ce,
          pe: changeSummary.pe,
        });
      } catch (_) { /* noop */ }
      setFlash(true);
      setTimeout(() => setFlash(false), 1800);
    }
  }, [
    changeSummary, lastPulledAt, activeIndex, timeframeLabel, push, changeAlertPct,
    previous, status, pushActivity, indexInAlertFocus, authState.is_admin, authState.is_member,
    memberPreferences.oi_change_threshold_pct, memberPreferences.alert_cooldown_seconds,
    memberCanReceiveOiChange, memberAlertIndexEnabled, playEntitledAlertSound,
  ]);

  // -------- Huge OI shift monitor (ATM ± 1 across 1/3/5 min windows) --------
  const emitHugeShiftNotify = useCallback((shift) => {
    const copy = hugeShiftToastCopy({
      index: shift.index,
      side: shift.side,
      value: shift.value,
      window: shift.window,
      isAdmin: !!authState.is_admin,
    });
    surfaceAlert({
      toastFn: toast.error,
      variant: "error",
      title: copy.title,
      description: copy.description,
      duration: 8000,
      soundKind: "huge_shift",
      playSound: playEntitledAlertSound,
      pushFn: push,
      pushTitle: copy.title,
      pushBody: copy.description,
      // Modal is the UI while the desk is open; a toast on top cannot be tapped
      // (Radix dialog sets body pointer-events: none).
      skipToast: true,
    });
    if (authState.is_admin) {
      api.post("/telegram/huge-shift", {
        index: shift.index,
        side: shift.side,
        value: shift.value,
        direction: shift.value > 0 ? "build" : "unwind",
        window: shift.window,
        price: shift.price,
        atm: shift.atm,
        contributing: shift.contributing || [],
      }).catch(() => { /* silent — user already sees the modal */ });
    }
  }, [push, playEntitledAlertSound, authState.is_admin]);

  const saveMemberShiftAlert = useCallback((shift) => {
    if (!authState.is_member) return;
    api.post("/membership/alerts/oi-shift", {
      id: shift.id,
      index: shift.index,
      window: shift.window,
      side: shift.side,
      value: shift.value,
      atm: shift.atm,
      price: shift.price,
      contributing: shift.contributing || [],
    }).then(({ data }) => {
      if (!data?.alert) return;
      setAlerts((previous) => [
        data.alert,
        ...previous.filter((alert) => alert.alert_id !== data.alert.alert_id),
      ].sort((left, right) => String(right.created_at).localeCompare(String(left.created_at))).slice(0, 100));
    }).catch(() => {
      toast.error("OI shift alert appeared, but could not be saved to your Alerts inbox");
    });
  }, [authState.is_member]);

  const handleHugeShift = useCallback((shift) => {
    // Admin alert focus first — viewing SENSEX must not alert if only NIFTY is selected.
    if ((!authState.is_member && !indexInAlertFocus(shift.index))
      || (authState.is_member && !memberCanReceiveOiShift)
      || (authState.is_member && !(memberPreferences.alert_indices || []).includes(shift.index))) return;
    // Silence shifts for indices other than the currently viewed one.
    if (shift.index !== activeIndex) return;
    saveMemberShiftAlert(shift);
    // Bookmark the live snapshot time so Replay can jump here.
    const bookmarkTs = changeBundle?.current?.timestamp || current?.timestamp || shift.at || null;
    if (bookmarkTs) {
      try {
        const key = `oi_replay_bookmark_${shift.index}`;
        localStorage.setItem(key, JSON.stringify({
          ts: bookmarkTs,
          at: shift.at,
          side: shift.side,
          window: shift.window,
          value: shift.value,
        }));
      } catch (_) { /* noop */ }
      setReplayJumpTs(bookmarkTs);
    }
    // Also log to activity feed
    pushActivity({
      type: "huge-shift",
      index: shift.index,
      side: shift.side,
      window: shift.window,
      value: shift.value,
      at: shift.at,
      snapshotTs: bookmarkTs,
      message: `${shift.side} OI ${shift.value > 0 ? "build" : "unwind"} across ATM ± 1 in ${shift.window} min`,
    });
    // Always notify immediately (toast path = desktop Notification + Telegram + sound)
    // even when another modal is already open — queue only delays the modal UI.
    emitHugeShiftNotify(shift);
    try { toast.dismiss(); } catch { /* noop */ }
    const nextShift = { ...shift, snapshotTs: bookmarkTs };
    if (typeof document !== "undefined" && document.hidden) {
      hugeShiftQueueRef.current = [];
      hugeShiftOpenRef.current = true;
      setHugeShift(nextShift);
      return;
    }
    if (hugeShiftOpenRef.current) {
      hugeShiftQueueRef.current = [nextShift];
      return;
    }
    hugeShiftOpenRef.current = true;
    setHugeShift(nextShift);
  }, [
    activeIndex, pushActivity, changeBundle, current?.timestamp, indexInAlertFocus,
    emitHugeShiftNotify, saveMemberShiftAlert, authState.is_member, memberCanReceiveOiShift,
    memberPreferences.alert_indices,
  ]);

  const dismissHugeShift = useCallback(() => {
    hugeShiftOpenRef.current = false;
    setHugeShift(null);
    setTimeout(() => {
      const next = hugeShiftQueueRef.current.shift();
      if (next) {
        try { toast.dismiss(); } catch { /* noop */ }
        hugeShiftOpenRef.current = true;
        setHugeShift(next);
        try { playEntitledAlertSound("huge_shift"); } catch (_) { /* noop */ }
      }
    }, 250);
  }, [playEntitledAlertSound]);

  const dismissAllHugeShifts = useCallback(() => {
    hugeShiftQueueRef.current = [];
    hugeShiftOpenRef.current = false;
    setHugeShift(null);
  }, []);

  const replayHugeShiftMoment = useCallback((ts) => {
    if (!ts) return;
    setReplayJumpTs(ts);
    setReplayOpen(true);
    setActiveTab("oi-change");
    hugeShiftOpenRef.current = false;
    setHugeShift(null);
    hugeShiftQueueRef.current = [];
  }, []);

  useHugeShiftMonitor({
    index: activeIndex,
    windows: oiSettings.hugeShiftWindows,
    thresholdAbs: authState.is_member
      ? Number(memberPreferences.oi_shift_threshold_contracts || 100000)
      : oiSettings.hugeShiftAbs,
    cooldownMs: 120000,
    onShift: handleHugeShift,
    // Only evaluate while market is open and this index is in admin alert focus.
    enabled:
      !(status?.market && status.market.is_market_open === false)
      && (authState.is_member
        ? memberCanReceiveOiShift && memberAlertIndexEnabled
        : indexInAlertFocus(activeIndex)),
    // Fed from the main loadOI batch (`also=` windows) — no extra API calls.
    changeBundle,
  });

  // -------- Per-strike activity detector (gamma wall / institution / fast velocity) --------
  // Also builds a Map<strike, {ce:[tags], pe:[tags]}> that the OI chart uses to
  // render institution / gamma-wall / velocity icons UNDER each bar.
  const perStrikeSignals = useMemo(() => {
    const map = new Map();
    if (!filteredCurrent?.strikes?.length || !previous?.strikes?.length) return map;
    const prevMap = new Map();
    previous.strikes.forEach((s) => prevMap.set(s.strike, s));
    const minutes = Math.max(1, resolveMinutes(timeframe));
    const gwWindow = oiSettings.gammaWallMinutes || 3;
    const gwThresh = oiSettings.gammaWallAbs || 200_000;
    const gwScale = minutes >= gwWindow ? 1 : minutes / gwWindow;
    const gwEffective = gwThresh * gwScale;

    const lot = oiSettings.lotSize?.[activeIndex] || 1;
    const oiMin = oiSettings.instOiMin || 50_000;
    const premCr = oiSettings.instPremiumCr || 10;
    let vSum = 0, vCount = 0;
    filteredCurrent.strikes.forEach((s) => { vSum += (s.ce_volume || 0) + (s.pe_volume || 0); vCount += 2; });
    const avgVolume = vCount > 0 ? vSum / vCount : 0;

    const velMin = oiSettings.velocityFastMin || 50_000;

    for (const s of filteredCurrent.strikes) {
      const p = prevMap.get(s.strike);
      if (!p) continue;
      const ceDelta = s.ce_oi - p.ce_oi;
      const peDelta = s.pe_oi - p.pe_oi;
      const ceVel = ceDelta / minutes;
      const peVel = peDelta / minutes;

      const ceTags = [];
      const peTags = [];

      if (ceDelta >= gwEffective) ceTags.push({ type: "gamma-wall", value: ceDelta, tooltip: `Gamma wall (+${(ceDelta / 1e5).toFixed(2)}L CE OI in last ${minutes} min)` });
      if (peDelta >= gwEffective) peTags.push({ type: "gamma-wall", value: peDelta, tooltip: `Gamma wall (+${(peDelta / 1e5).toFixed(2)}L PE OI in last ${minutes} min)` });

      if (Math.abs(ceVel) >= velMin) ceTags.push({ type: "velocity", value: ceVel, tooltip: `Fast CE OI ${ceDelta > 0 ? "build" : "unwind"} (${Math.round(ceVel / 1000)}K/min)` });
      if (Math.abs(peVel) >= velMin) peTags.push({ type: "velocity", value: peVel, tooltip: `Fast PE OI ${peDelta > 0 ? "build" : "unwind"} (${Math.round(peVel / 1000)}K/min)` });

      const cePrem = (s.ce_ltp || 0) * (s.ce_oi || 0) * lot;
      const pePrem = (s.pe_ltp || 0) * (s.pe_oi || 0) * lot;
      if ((s.ce_oi || 0) > oiMin && (s.ce_volume || 0) > avgVolume && cePrem >= premCr * 1e7) {
        ceTags.push({ type: "institution", value: cePrem, tooltip: `Institutional footprint · ₹${(cePrem / 1e7).toFixed(1)}Cr premium · vol ${(s.ce_volume / 1000).toFixed(0)}K` });
      }
      if ((s.pe_oi || 0) > oiMin && (s.pe_volume || 0) > avgVolume && pePrem >= premCr * 1e7) {
        peTags.push({ type: "institution", value: pePrem, tooltip: `Institutional footprint · ₹${(pePrem / 1e7).toFixed(1)}Cr premium · vol ${(s.pe_volume / 1000).toFixed(0)}K` });
      }

      if (ceTags.length || peTags.length) {
        map.set(s.strike, { ce: ceTags, pe: peTags });
      }
    }
    return map;
  }, [filteredCurrent, previous, timeframe, activeIndex, oiSettings]);

  // Same signals, side-effect: push into activity feed. (kept separate so the
  // useMemo above stays pure.)
  useEffect(() => {
    if (!filteredCurrent?.strikes?.length || !previous?.strikes?.length) return;
    const prevMap = new Map();
    previous.strikes.forEach((s) => prevMap.set(s.strike, s));
    const minutes = Math.max(1, resolveMinutes(timeframe));
    const gwWindow = oiSettings.gammaWallMinutes || 3;
    const gwThresh = oiSettings.gammaWallAbs || 200_000;
    const gwScale = minutes >= gwWindow ? 1 : minutes / gwWindow;
    const gwEffective = gwThresh * gwScale;

    const lot = oiSettings.lotSize?.[activeIndex] || 1;
    const oiMin = oiSettings.instOiMin || 50_000;
    const premCr = oiSettings.instPremiumCr || 10;
    // Average volume for institutional check
    let vSum = 0, vCount = 0;
    filteredCurrent.strikes.forEach((s) => { vSum += (s.ce_volume || 0) + (s.pe_volume || 0); vCount += 2; });
    const avgVolume = vCount > 0 ? vSum / vCount : 0;

    const atmVal = filteredCurrent.atm;
    for (const s of filteredCurrent.strikes) {
      // Only care about strikes near ATM (± 5 steps) to reduce noise
      if (Math.abs(s.strike - atmVal) > (filteredCurrent.strikes[1]?.strike - filteredCurrent.strikes[0]?.strike || 50) * 5) continue;
      const p = prevMap.get(s.strike);
      if (!p) continue;
      const ceDelta = s.ce_oi - p.ce_oi;
      const peDelta = s.pe_oi - p.pe_oi;

      // Gamma wall — CE side
      if (ceDelta >= gwEffective) {
        pushActivity({
          type: "gamma-wall", index: activeIndex, strike: s.strike, side: "CE",
          value: ceDelta, window: minutes, at: new Date().toISOString(),
          message: `Gamma wall building at ${s.strike} CE (+${(ceDelta / 1e5).toFixed(2)}L)`,
        });
      }
      if (peDelta >= gwEffective) {
        pushActivity({
          type: "gamma-wall", index: activeIndex, strike: s.strike, side: "PE",
          value: peDelta, window: minutes, at: new Date().toISOString(),
          message: `Gamma wall building at ${s.strike} PE (+${(peDelta / 1e5).toFixed(2)}L)`,
        });
      }

      // Velocity — fast build only
      const ceVel = ceDelta / minutes;
      const peVel = peDelta / minutes;
      if (Math.abs(ceVel) >= (oiSettings.velocityFastMin || 50_000)) {
        pushActivity({
          type: "velocity", index: activeIndex, strike: s.strike, side: "CE",
          value: ceDelta, window: minutes, at: new Date().toISOString(),
          message: `🔥 Fast CE OI ${ceDelta > 0 ? "build" : "unwind"} at ${s.strike} (${Math.round(ceVel / 1000)}K/min)`,
        });
      }
      if (Math.abs(peVel) >= (oiSettings.velocityFastMin || 50_000)) {
        pushActivity({
          type: "velocity", index: activeIndex, strike: s.strike, side: "PE",
          value: peDelta, window: minutes, at: new Date().toISOString(),
          message: `🔥 Fast PE OI ${peDelta > 0 ? "build" : "unwind"} at ${s.strike} (${Math.round(peVel / 1000)}K/min)`,
        });
      }

      // Institution
      const cePrem = (s.ce_ltp || 0) * (s.ce_oi || 0) * lot;
      const pePrem = (s.pe_ltp || 0) * (s.pe_oi || 0) * lot;
      if ((s.ce_oi || 0) > oiMin && (s.ce_volume || 0) > avgVolume && cePrem >= premCr * 1e7) {
        pushActivity({
          type: "institution", index: activeIndex, strike: s.strike, side: "CE",
          value: null, at: new Date().toISOString(),
          message: `🏦 Institutional footprint on ${s.strike} CE (₹${(cePrem / 1e7).toFixed(1)}Cr premium)`,
        });
      }
      if ((s.pe_oi || 0) > oiMin && (s.pe_volume || 0) > avgVolume && pePrem >= premCr * 1e7) {
        pushActivity({
          type: "institution", index: activeIndex, strike: s.strike, side: "PE",
          value: null, at: new Date().toISOString(),
          message: `🏦 Institutional footprint on ${s.strike} PE (₹${(pePrem / 1e7).toFixed(1)}Cr premium)`,
        });
      }
    }
  }, [filteredCurrent, previous, timeframe, activeIndex, oiSettings, pushActivity]);

  // Also log backend reversal alerts for alert-focus indices into the activity feed.
  useEffect(() => {
    if (!alerts.length) return;
    const a = alerts[0];
    if (!indexInAlertFocus(a.index)) return;
    const bullish = a.direction?.toLowerCase().includes("bullish");
    pushActivity({
      type: bullish ? "reversal-bullish" : "reversal-bearish",
      index: a.index, at: a.created_at,
      message: a.direction || a.message || "OI reversal",
    });
  }, [alerts, pushActivity, indexInAlertFocus]);

  const focusedAlerts = useMemo(() => {
    if (alertEnabledIndices == null) return alerts || [];
    if (!Array.isArray(alertEnabledIndices) || !alertEnabledIndices.length) {
      return alerts || [];
    }
    return (alerts || []).filter((a) => indexInAlertFocus(a.index));
  }, [alerts, alertEnabledIndices, indexInAlertFocus]);

  const mobileIndexQuotes = useMemo(() => {
    const idxs = enabledIndices.length ? enabledIndices : INDICES;
    const out = {};
    for (const idx of idxs) {
      const t = tickerQuotes[idx];
      const live = liveSpotPrices?.[idx];
      const price = pickIndexLtp({
        idx,
        live,
        tickerLtp: t?.ltp,
        current,
      });
      const move = indexDayMove({ price, ticker: t });
      out[idx] = { price, changePts: move.pts, changePct: move.pct, ltp: t?.ltp, iep: t?.indicative_close_price };
    }
    return out;
  }, [enabledIndices, tickerQuotes, liveSpotPrices, current]);

  const mobileIndexTicker = (
    <MobileIndexTicker
      activeIndex={activeIndex}
      onSelectIndex={setActiveIndex}
      spotPrices={liveSpotPrices}
      tickers={Object.values(tickerQuotes)}
      indices={enabledIndices.length ? enabledIndices : INDICES}
    />
  );

  return (
    <div className="oi-shell relative h-[100dvh] max-h-[100dvh] flex flex-col overflow-hidden overscroll-none">
      {demoMode && (
        <div className="z-40 flex min-h-9 flex-wrap items-center justify-center gap-x-2 gap-y-1 border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-center text-[11px] text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
          <span className="rounded-full bg-amber-200 px-2 py-0.5 font-bold tracking-wide dark:bg-amber-900">PUBLIC DEMO</span>
          <span>StrikLenz dashboard · fictional sample data · changes are temporary and reset on refresh</span>
        </div>
      )}
      {authState.is_guest && !authState.is_member && (
        <GuestBanner
          guestName={authState.guest_name}
          adminName={authState.admin_display_name}
          showKiteConnect={tabOn("positions")}
          onConnectKite={startUserKite}
        />
      )}
      <DeskStatusRail
          dataStatus={dataStatus}
          marketOpen={status?.market?.is_market_open === true}
          mode={status?.mode}
          snapshotTs={current?.timestamp || dataStatus?.as_of}
          market={status?.market}
          lastPulledAt={lastPulledAt}
          status={status}
          isAdmin={!!authState.is_admin}
          onOpenCreds={() => { if (!demoMode && authState.is_admin) setCredsOpen(true); }}
          mobileTicker={mobileIndexTicker}
          pollMs={pollMs}
        />
      <KiteMaintenanceBanner status={status} />
      <GuestHolidayCalendarBanner
        isAdmin={!!authState.is_admin}
        onOpenUpload={() => setUploadOpen(true)}
      />
      {authState.is_admin && (
        <AdminUploadAdvisor
          isAdmin
          refreshKey={uploadRefreshKey}
          onOpenUpload={() => setUploadOpen(true)}
        />
      )}
      {/* This carry brief contains explicit trade guidance, so it remains Admin-only. */}
      {!demoMode && authState.is_admin && memberCanSeeOvernightRisk && (
        <OvernightGapBrief
          isAdmin={!!authState.is_admin}
          canReadPositions={canReadPersonalPositions}
          indices={enabledIndices.length ? enabledIndices : INDICES}
          vix={current?.vix || status?.vix}
          activeIndex={activeIndex}
          popupOpacity={popupOpacity.overnight}
        />
      )}
      <Header
        demoMode={demoMode}
        status={status}
        current={current}
        dataStatus={dataStatus}
        assumedAdmin={!!authState.is_admin}
        memberBrokerStatus={authState.user_kite}
        memberCanUseBroker={!!authState.is_member && memberFeatures.includes("positions")}
        onOpenMemberBroker={() => setMemberBrokerOpen(true)}
        publicAccessOpen={!!authState.public_access_open}
        publicLandingEnabled={!!authState.public_landing_enabled}
        siteWalkthroughEnabled={siteWalkthroughEnabled}
        siteWalkthroughDisabled={!!authState.maintenance_mode}
        onToggleSiteWalkthrough={toggleSiteWalkthrough}
        onTogglePublicLanding={async (enabled) => {
          try {
            await api.post("/auth/public-landing", { enabled });
            window.location.reload();
          } catch (err) {
            toast.error(err?.response?.data?.detail || "Could not update public landing setting");
          }
        }}
        onOpenCreds={() => { if (authState.is_admin) setCredsOpen(true); }}
        onOpenDeskAiKeys={() => { if (authState.is_admin) setDeskAiKeysOpen(true); }}
        onOpenMiSettings={() => { if (authState.is_admin) setMiSettingsOpen(true); }}
        onOpenAdrSettings={() => { if (authState.is_admin) setAdrAdminOpen(true); }}
        onOpenMorningRefresh={() => { if (authState.is_admin) setMorningRefreshOpen(true); }}
        onOpenTelegramPrefs={() => { if (authState.is_admin) setTelegramPrefsOpen(true); }}
        onOpenSettings={() => { if (authState.is_admin) setSettingsOpen(true); }}
        onOpenIndexManager={() => {
          if (!authState.is_admin) return;
          setSettingsOpen(false);
          setIndexManagerOpen(true);
        }}
        onOpenJournal={() => { if (authState.is_admin) setJournalOpen(true); }}
        onOpenErrorLog={() => { if (authState.is_admin) setErrorLogOpen(true); }}
        onOpenApiConfiguration={() => { if (authState.is_admin) setApiConfigurationOpen(true); }}
        onOpenSounds={() => { if (memberCanUseAlertSounds) setSoundsOpen(true); }}
        showAlertSounds={memberCanUseAlertSounds}
        onOpenUpload={() => { if (authState.is_admin) setUploadOpen(true); }}
        onDownloadCsv={() => downloadOICsv(current, previous, activeIndex)}
        notifEnabled={notifEnabled}
        onToggleNotif={handleToggleNotif}
        onOpenHolidays={openHolidaysTab}
        onOpenEvents={openHolidaysTab}
        vixSessionOpen={vixSessionOpen}
        activeIndex={activeIndex}
        onSelectIndex={setActiveIndex}
        tickerData={Object.values(tickerQuotes)}
        enabledIndices={enabledIndices}
        lastPulledAt={lastPulledAt}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((v) => !v)}
        compact={compact}
        onToggleCompact={() => setCompact((v) => !v)}
        headerRail={headerRail}
        onToggleHeaderRail={() => setHeaderRail((v) => !v)}
        slimStatusRail
        positionsPollMs={positionsPollMs}
        positionsPublic={tabOn("positions")}
        showDeskAi={effectiveDeskAiShow}
        deskAiAvailable={!authState.is_member || memberFeatures.includes("desk_ai")}
        onOpenDeskAiPanel={() => {
          if (!deskAiShow) patchDeskAi({ desk_ai_show: true });
          openDeskAiPanel();
        }}
        onOpenDeskAiMobile={openDeskAiMobile}
        onDeskAiChange={(next) => {
          if (typeof next?.show === "boolean") patchDeskAi({ desk_ai_show: next.show });
        }}
        spotPrices={liveSpotPrices}
        onFreshPullDone={() => {
          // Clear warm caches then re-hydrate every enabled index after Fresh Pull.
          oiCacheRef.current = {};
          loadOI();
          loadStatus();
        }}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {!compact && (
          <>
            <button
              type="button"
              className="md:hidden fixed top-[4.75rem] bottom-0 left-0 right-0 z-[35] bg-slate-950/50 backdrop-blur-[2px]"
              aria-label="Close sidebar"
              data-testid="sidebar-mobile-backdrop"
              onClick={() => setCompact(true)}
            />
            <div className="fixed md:static z-40 md:z-auto top-[4.75rem] bottom-0 left-0 md:inset-auto w-[min(18rem,88vw)] md:w-auto max-w-[90vw] md:max-w-none shadow-2xl md:shadow-none overflow-y-auto" data-testid="sidebar-mobile-sheet">
              <Sidebar
                indices={enabledIndices.length ? enabledIndices : INDICES}
                activeIndex={activeIndex}
                onChangeIndex={setActiveIndex}
                current={current}
                spotPrices={liveSpotPrices}
                strikesAround={strikesAround}
                onChangeStrikesAround={applyStrikesAround}
                strikeRange={strikeRange}
                onChangeStrikeRange={handleStrikeRangeChange}
                onReset={handleReset}
                expiries={expiries}
                expiriesMeta={expiriesMeta}
                expiriesNote={expiriesNote}
                selectedExpiry={selectedExpiry}
                onChangeExpiry={handleChangeExpiry}
                showStrikeRange={showStrikeRange}
                lastUpdatedByIndex={lastUpdatedByIndex}
                marketOpen={!(status?.market && status.market.is_market_open === false)}
                indicativeClose={tickerQuotes?.[activeIndex]?.indicative_close_price}
                indicativeChangePct={indicativeChangePct(tickerQuotes?.[activeIndex])}
                indicativeQuotes={tickerQuotes}
                indicativeWindowOn={!demoMode && iepWindowOn}
                onCollapse={() => setCompact(true)}
                layoutNonce={layoutNonce}
              />
            </div>
          </>
        )}
        {compact && (
          <button
            type="button"
            data-testid="btn-show-sidebar"
            onClick={() => setCompact(false)}
            className="hidden md:flex shrink-0 w-8 flex-col items-center justify-start gap-2 border-r border-slate-200 bg-white/90 px-1 py-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:bg-emerald-50 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-900/90 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-200"
            title="Show sidebar"
          >
            <PanelLeftOpen className="w-4 h-4" />
            <span className="[writing-mode:vertical-rl] rotate-180">Sidebar</span>
          </button>
        )}

        <main
          className={`flex-1 min-h-0 overflow-hidden p-0 sm:px-4 md:px-5 dark:text-slate-200 flex flex-col ${
            infoTilesOpen ? "sm:pt-4 md:pt-5 sm:pb-4 md:pb-5" : "sm:pt-1.5 md:pt-2 sm:pb-4 md:pb-5"
          } max-md:pb-[calc(3.25rem+env(safe-area-inset-bottom,0px))]`}
        >
          <div className="md:hidden shrink-0">
            <MobileStickyChrome
              chromeSlim={chromeSlim}
              activeIndex={activeIndex}
              indices={enabledIndices.length ? enabledIndices : INDICES}
              onSelectIndex={setActiveIndex}
              spotPrices={liveSpotPrices}
              indexQuotes={mobileIndexQuotes}
              tabs={dashboardTabs}
              activeTab={activeTab}
              onChangeTab={(id) => {
                setActiveTab(id);
                setCompact(true);
              }}
              onReorder={handleReorderTabs}
              onFavorite={handleFavoriteTab}
              onMove={handleMoveTab}
              onHideTab={(id) => updateHiddenDashboardPage(id, true)}
              hiddenTabs={hiddenDashboardTabOptions}
              onRestoreTab={(id) => updateHiddenDashboardPage(id, false)}
              savingPagePreferences={savingHiddenPages}
              infoTilesOpen={infoTilesOpen}
              onToggleInfoTiles={setInfoTilesOpen}
              infoTiles={
                <InfoTilesRow
                  order={tileOrder}
                  onReorder={handleReorderTiles}
                  onFavorite={handleFavoriteTile}
                  onMove={handleMoveTile}
                  isAdmin={!!authState.is_admin}
                  showImpact={showImpactTile}
                  activeIndex={activeIndex}
                  onOpenHolidays={openHolidaysTab}
                  onOpenIndexEvents={openIndexEventsTab}
                  compact
                  testId="dashboard-info-tiles-mobile"
                />
              }
            />
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full flex-1 min-h-0 flex flex-col px-2 pt-0 md:pt-0 sm:px-0">
            {/* Same-row chrome: tabs collapse into More as tiles take space (desk density). */}
            <div
              className={`hidden md:flex items-center gap-2 flex-nowrap shrink-0 min-w-0 w-full ${
                infoTilesOpen ? "mb-2 sm:mb-3" : "mb-0"
              } ${!showRightPanel ? "max-w-[min(72rem,100%)] mx-auto" : ""}`}
              data-testid="dashboard-chrome-row"
            >
              <div className="min-w-0 flex-1 flex items-center overflow-visible">
                <OverflowTabBar
                  tabs={dashboardTabs}
                  value={activeTab}
                  onChange={setActiveTab}
                  onReorder={handleReorderTabs}
                  onFavorite={handleFavoriteTab}
                  onMove={handleMoveTab}
                  onHideTab={(id) => updateHiddenDashboardPage(id, true)}
                  hiddenTabs={hiddenDashboardTabOptions}
                  onRestoreTab={(id) => updateHiddenDashboardPage(id, false)}
                  savingPagePreferences={savingHiddenPages}
                />
              </div>

              {infoTilesOpen ? (
                <>
                  <div
                    className="shrink-0 relative z-30 overflow-x-auto max-w-[58%] lg:max-w-[62%] xl:max-w-none"
                    data-testid="dashboard-info-tiles-wrap"
                  >
                    <InfoTilesRow
                      order={tileOrder}
                      onReorder={handleReorderTiles}
                      onFavorite={handleFavoriteTile}
                      onMove={handleMoveTile}
                      isAdmin={!!authState.is_admin}
                      showImpact={showImpactTile}
                      activeIndex={activeIndex}
                      onOpenHolidays={openHolidaysTab}
                      onOpenIndexEvents={openIndexEventsTab}
                      compact
                      testId="dashboard-info-tiles"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setInfoTilesOpen(false)}
                    title="Hide info tiles — more room for charts & tables"
                    aria-label="Hide info tiles"
                    aria-expanded="true"
                    data-testid="btn-toggle-info-tiles"
                    className="shrink-0 inline-flex items-center justify-center h-8 w-8 rounded-sm text-slate-400 hover:text-emerald-700 hover:bg-emerald-50/80 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setInfoTilesOpen(true)}
                  title="Show holiday / FII / event tiles"
                  aria-label="Show info tiles"
                  aria-expanded="false"
                  data-testid="btn-toggle-info-tiles"
                  className="shrink-0 inline-flex items-center gap-1 h-8 px-2 rounded-sm text-[10px] font-semibold uppercase tracking-wide text-slate-400 hover:text-emerald-700 hover:bg-emerald-50/80 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Events
                </button>
              )}
            </div>

            <div className="relative w-full flex-1 min-h-0">
            <PanelGroup direction="horizontal" autoSaveId="oi-pulse-split" className="w-full h-full min-h-0">
              <Panel defaultSize={showRightPanel ? 72 : 100} minSize={50} className={`${flash ? "alert-flash" : ""} min-h-0 overflow-hidden`}>
                {/* Events keeps the dashboard viewport fixed; its directory owns the scroll area. */}
                <div
                  className={`h-full min-h-0 space-y-3 sm:space-y-4 px-2 sm:px-0 pr-2 ${
                    activeTab === "holidays"
                      ? "flex flex-col overflow-hidden"
                      : "overflow-y-auto overscroll-y-auto md:overscroll-contain"
                  }`}
                  style={{ WebkitOverflowScrolling: "touch" }}
                  onScroll={(e) => {
                    if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) return;
                    setChromeSlim(e.currentTarget.scrollTop > 64);
                  }}
                >
                {activeTab === HOME_PAGE && quickStartRole && (
                  <DeskQuickStart
                    key={quickStartRole}
                    audience={quickStartRole}
                    canOpenPositions={quickStartRole !== "admin" && tabOn("positions")}
                    onOpenPositions={quickStartRole !== "admin" && tabOn("positions")
                      ? () => setActiveTab("positions")
                      : undefined}
                  />
                )}
                {/* Directional summaries are Admin-only; shared OI measurements remain available to members. */}
                {authState.is_admin && (dayBiasSummary || changeSummary) && (
                  <div className={`sticky top-0 z-30 ${!showRightPanel ? "max-w-[min(72rem,100%)] mx-auto w-full" : ""}`}>
                  <SentimentBar
                    ceDelta={dayBiasSummary?.ce ?? changeSummary?.ce ?? 0}
                    peDelta={dayBiasSummary?.pe ?? changeSummary?.pe ?? 0}
                    marketOpen={!(status?.market && status.market.is_market_open === false)}
                    wholeDay
                    sessionMinutes={dayBiasSummary?.minutes}
                  />
                  </div>
                )}
                {activeTab === "oi-change" && !historyReady && (() => {
                  // Live countdown: available minutes grows by (now - fetchedAt).
                  const elapsedSinceFetchSec = Math.max(0, (warmingTick - availableFetchedAtRef.current) / 1000);
                  const liveAvailMin = availableHistoryMin + elapsedSinceFetchSec / 60;
                  const targetMin = resolveMinutes(timeframe);
                  const remainingSec = Math.max(0, Math.round((targetMin - liveAvailMin) * 60));
                  const mm = Math.floor(remainingSec / 60);
                  const ss = remainingSec % 60;
                  const clock = `${mm}:${String(ss).padStart(2, "0")}`;
                  return (
                    <div
                      data-testid="history-warming-banner"
                      className="rounded-md border border-slate-200 bg-slate-50 text-slate-600 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-700 px-3 py-1.5 text-[11px] flex items-center gap-2 flex-wrap max-w-[min(72rem,100%)] mx-auto w-full"
                    >
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
                      {previous ? (
                        <span>
                          Showing last {liveAvailMin.toFixed(1)} min (warming to {timeframeLabel}).
                          <span className="ml-1 opacity-80">Full compare in {clock}</span>
                        </span>
                      ) : (
                        <span>
                          Collecting snapshots for {timeframeLabel} · {liveAvailMin.toFixed(1)} min so far · unlocks in {clock}
                        </span>
                      )}
                    </div>
                  );
                })()}
                <div
                  className={`oi-panel oi-3d-stage oi-rise p-4 transition-[box-shadow,border-color,background-color] duration-200 ${
                    pulsePull && activeTab === "oi-change" ? "ring-2 ring-emerald-300 border-emerald-300" : ""
                  } ${
                    activeTab === "oi-change" && changeSummary
                      ? (changeSummary.bullish ? "oi-change-tone-bull" : "oi-change-tone-bear")
                      : ""
                  } ${
                    !showRightPanel ? "max-w-[min(72rem,100%)] mx-auto w-full" : ""
                  }`}
                  data-testid="oi-change-card"
                  style={
                    // Bias wash is OI-Change only — Positions / other tabs stay clean & independent.
                    activeTab === "oi-change" && changeSummary
                      ? {
                          "--oi-change-wash": changeSummary.bullish
                            ? `rgba(22,163,74,${Math.max(0.10, changeSummary.intensity * 0.24).toFixed(3)})`
                            : `rgba(220,38,38,${Math.max(0.10, changeSummary.intensity * 0.24).toFixed(3)})`,
                        }
                      : undefined
                  }
                >
                  {(tabOn("oi-change")) && (
                    <TabsContent value="oi-change" className="mt-0">
                      <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
                      <div className="flex items-center gap-4 flex-wrap min-w-0">
                        <PageBrandTitle
                          title={`OI Change on ${formatDayLabel(current?.timestamp)}`}
                          testId="oi-change-page-title"
                        />
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              data-testid="btn-how-to-read"
                              className="text-xs text-sky-600 hover:text-sky-700 hover:underline flex items-center gap-1"
                            >
                              <HelpCircle className="w-3 h-3" />
                              How to read this?
                            </button>
                          </PopoverTrigger>
                          <PopoverContent align="start" className="w-80 text-xs text-slate-700 space-y-2">
                            <div className="font-semibold text-slate-900 text-sm">How to read this chart</div>
                            <p>
                              Each strike shows two grouped bars — <span className="text-emerald-600 font-semibold">Put OI</span> on the left and <span className="text-rose-600 font-semibold">Call OI</span> on the right.
                            </p>
                            <ul className="space-y-1 pl-3 list-disc">
                              <li><span className="font-semibold">Solid</span> segment = OI at the start of the window</li>
                              <li><span className="font-semibold">Diagonal-striped</span> top = <span className="text-emerald-700">Increase</span> in OI (fresh writers)</li>
                              <li><span className="font-semibold">Outlined</span> top = <span className="text-slate-700">Decrease</span> (writers unwound)</li>
                            </ul>
                            <p className="text-slate-500">
                              Hover a strike to see the exact OI at both timestamps and the change.
                            </p>
                          </PopoverContent>
                        </Popover>
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                          <Switch
                            data-testid="switch-show-oi"
                            checked={showOI}
                            onCheckedChange={setShowOI}
                            className="data-[state=checked]:bg-sky-500"
                          />
                          <span>Show OI</span>
                        </label>
                        {authState.is_admin && <Popover>
                          <PopoverTrigger asChild>
                            <button
                              data-testid="btn-gex-levels-desktop"
                              className="hidden sm:inline-flex text-xs items-center gap-1.5 text-violet-600 hover:text-violet-700 hover:underline disabled:opacity-60 disabled:no-underline"
                              disabled={!gexToday}
                            >
                              <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-violet-100 text-violet-700 font-bold text-[10px]">Γ</span>
                              <span>GEX guide</span>
                              {gexToday && (
                                <span data-testid="gex-trigger-value" className="font-semibold text-violet-700">
                                  {formatGexExposure(gexToday.gexLakhCrorePer1Pct)}
                                </span>
                              )}
                            </button>
                          </PopoverTrigger>
                          {gexToday && (
                            <PopoverContent
                              align="center"
                              collisionPadding={8}
                              className="box-border min-w-0 w-[360px] max-w-[calc(100vw-1rem)] max-h-[min(70vh,32rem)] space-y-1.5 overflow-x-hidden overflow-y-auto overscroll-contain p-3 text-xs text-slate-700"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="font-semibold text-slate-900 text-sm">GEX guide · {activeIndex}</div>
                              </div>
                              {gexGuide}
                            </PopoverContent>
                          )}
                        </Popover>}
                        {authState.is_admin && gexToday && (
                          <button
                            type="button"
                            data-testid="btn-gex-levels"
                            className="sm:hidden inline-flex min-h-8 items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 text-[11px] font-semibold text-violet-800 active:bg-violet-100"
                            onClick={() => setGexGuideOpen(true)}
                          >
                            <span aria-hidden="true">Γ</span>
                            <span>GEX</span>
                            <span className="tabular-nums">{formatGexExposure(gexToday.gexLakhCrorePer1Pct)}</span>
                          </button>
                        )}
                        {/* A bottom sheet avoids the chart-overlapping, anchor-positioned phone popover. */}
                        {authState.is_admin && <Dialog open={gexGuideOpen} onOpenChange={setGexGuideOpen}>
                          <DialogContent
                            overlayClassName="bg-black/25"
                            className="hidden max-md:flex max-md:fixed max-md:left-[6px] max-md:right-[6px] max-md:top-1/2 max-md:bottom-auto max-md:h-auto max-md:max-h-[min(70dvh,38rem)] max-md:w-auto max-md:max-w-none max-md:translate-x-0 max-md:translate-y-[-50%] max-md:flex-col max-md:gap-2 max-md:overflow-hidden max-md:rounded-xl max-md:p-3"
                          >
                            <div className="shrink-0 border-b border-slate-200 pb-2 dark:border-slate-700">
                              <DialogTitle className="text-sm">GEX · {activeIndex}</DialogTitle>
                              <DialogDescription className="mt-1 text-[10px]">
                                Move-speed estimate and separate direction check.
                              </DialogDescription>
                            </div>
                            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 text-xs">
                              {gexGuide}
                            </div>
                          </DialogContent>
                        </Dialog>}
                        <button
                          data-testid="btn-replay-change"
                          onClick={() => setReplayOpen((v) => !v)}
                          className={`text-xs flex items-center gap-1 hover:underline ${
                            replayOpen ? "text-sky-700 font-semibold" : "text-sky-600 hover:text-sky-700"
                          }`}
                        >
                          Replay Change
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-sky-100 text-sky-600">
                            <Play className="w-2.5 h-2.5 fill-current" />
                          </span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        {lastPulledAt && (
                          <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-slate-500 font-mono-data mr-2" data-testid="last-pulled">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Pulled {formatClock(lastPulledAt, true)}
                          </span>
                        )}
                      </div>
                    </div>
                    {replayOpen && (
                      <div className="mb-2">
                        <ReplayScrubber
                          index={activeIndex}
                          minutes={180}
                          jumpToTs={replayJumpTs}
                          onJumpConsumed={clearReplayJump}
                          onReplayFrame={setReplayFrame}
                        />
                      </div>
                    )}
                    {isMobile && (
                      <div className="mb-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5">
                        <StrikeAroundChips
                          dense
                          strikesAround={strikesAround}
                          onChange={applyStrikesAround}
                        />
                      </div>
                    )}
                    {current?.atm != null && (
                      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-mono-data text-slate-700" data-testid="oi-change-atm-strip">
                        <span>ATM <b className="text-slate-950">{Number(current.atm).toLocaleString("en-IN")}</b></span>
                        {current?.pcr != null && (
                          <span>PCR <b className={Number(current.pcr) >= 1 ? "text-emerald-800" : "text-rose-800"}>{Number(current.pcr).toFixed(2)}</b></span>
                        )}
                        {typeof strikesAround === "number" && (
                          <span className="text-slate-600">
                            ±{strikesAround} · {filteredCurrent?.strikes?.length || 0} strikes shown
                          </span>
                        )}
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              className="ml-auto inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800"
                              data-testid="change-alert-threshold-wrapper"
                              title="Toast when CE or PE OI change hits this percent"
                            >
                              <Bell className="w-3 h-3" />
                              ≥{changeAlertPct}%
                            </button>
                          </PopoverTrigger>
                          <PopoverContent align="end" className="w-48 p-3 space-y-1.5" data-testid="change-alert-threshold-menu">
                            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">OI change toast</div>
                            <label className="flex items-center gap-1.5 text-[12px] text-slate-700">
                              <span>Alert on ≥</span>
                              <input
                                data-testid="change-alert-threshold"
                                type="number"
                                step="0.5"
                                min="0.1"
                                value={changeAlertPct}
                                onChange={(e) => {
                                  const v = parseFloat(e.target.value);
                                  if (Number.isFinite(v) && v > 0) setChangeAlertPct(v);
                                }}
                                className="w-14 px-1 py-0.5 rounded border border-slate-200 bg-white font-mono-data text-right"
                              />
                              <span>%</span>
                            </label>
                          </PopoverContent>
                        </Popover>
                      </div>
                    )}
                    <div
                      className={`transition-opacity duration-300 ${oiLoading && current?.index && current.index !== activeIndex ? "opacity-40" : "opacity-100"}`}
                    >
                    <OIChart
                      key={`${activeIndex}-${timeframe}-${showOI ? "oi" : "chg"}`}
                      compact={isMobile}
                      index={activeIndex}
                      expiry={selectedExpiry || current?.expiry}
                      current={current?.index && current.index !== activeIndex ? null : filteredCurrent}
                      previous={current?.index && current.index !== activeIndex ? null : (replayFrame || previous)}
                      atm={current?.atm}
                      mode={status?.mode}
                      showOI={showOI}
                      currentTime={current?.timestamp}
                      prevTime={(replayFrame || previous)?.timestamp}
                      signalsMap={effectiveChartSignals ? perStrikeSignals : null}
                      keepPositionMarkGlowAfterClose={keepPositionMarkGlowAfterClose}
                      positionMarkGlowPct={positionMarkGlowPct}
                      loading={oiLoading}
                      updating={oiLoading && !!current?.strikes?.length}
                    />
                    {marketIntel && (authState.is_admin ? (
                      <div
                        className="relative z-0 mt-3 grid grid-cols-2 md:grid-cols-5 gap-2 text-[11px] font-mono-data"
                        data-testid="market-intel"
                      >
                        <div
                          className={`col-span-2 md:col-span-1 flex items-center gap-2 rounded-md px-3 py-2 border ${
                            marketIntel.tone === "emerald"
                              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                              : marketIntel.tone === "rose"
                                ? "bg-rose-50 border-rose-200 text-rose-800"
                                : "bg-slate-50 border-slate-200 text-slate-700"
                          }`}
                          data-testid="market-verdict"
                        >
                          <span className="uppercase tracking-widest text-[9px] opacity-70 flex items-center gap-1">
                            Bias
                            <InfoTip testId="market-verdict-tip">
                              {biasGuide(marketIntel.score)}
                            </InfoTip>
                          </span>
                          <span className="text-sm font-semibold" data-testid="market-verdict-label">{marketIntel.label}</span>
                          <span className={`ml-auto text-[10px] tabular-nums ${marketIntel.score >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                            {marketIntel.score >= 0 ? "+" : ""}{marketIntel.score}
                          </span>
                        </div>
                        <IntelCell label="PCR" value={marketIntel.pcr.toFixed(2)}
                          hint={marketIntel.pcr >= 1.05 ? "Bullish (≥1.05)" : marketIntel.pcr <= 0.95 ? "Bearish (≤0.95)" : "Neutral"}
                          tone={marketIntel.pcr >= 1.05 ? "emerald" : marketIntel.pcr <= 0.95 ? "rose" : "slate"}
                          tip={pcrGuide(marketIntel.pcr)} />
                        <IntelCell label="Max Pain" value={marketIntel.maxPain?.toLocaleString()}
                          hint={
                            current?.price && marketIntel.maxPain
                              ? current.price > marketIntel.maxPain
                                ? `Spot ${((current.price - marketIntel.maxPain) / marketIntel.maxPain * 100).toFixed(2)}% above`
                                : `Spot ${((marketIntel.maxPain - current.price) / marketIntel.maxPain * 100).toFixed(2)}% below`
                              : ""
                          }
                          tone={current?.price > marketIntel.maxPain ? "emerald" : "rose"}
                          tip={maxPainGuide(current?.price, marketIntel.maxPain)} />
                        <IntelCell label="Support" value={marketIntel.support?.toLocaleString()}
                          hint="Highest Put OI" tone="emerald"
                          tip={supportGuide()} />
                        <IntelCell label="Resistance" value={marketIntel.resistance?.toLocaleString()}
                          hint="Highest Call OI" tone="rose"
                          tip={resistanceGuide()} />
                      </div>
                    ) : (
                      <div className="relative z-0 mt-3 grid grid-cols-2 gap-2 text-[11px] font-mono-data" data-testid="market-intel-neutral">
                        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                          <span className="block text-[9px] uppercase tracking-widest text-slate-500">PCR</span>
                          <span className="mt-1 block text-sm font-semibold text-slate-700">{marketIntel.pcr.toFixed(2)}</span>
                        </div>
                        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                          <span className="block text-[9px] uppercase tracking-widest text-slate-500">Max Pain</span>
                          <span className="mt-1 block text-sm font-semibold text-slate-700">{marketIntel.maxPain?.toLocaleString() || "—"}</span>
                        </div>
                      </div>
                    ))}
                    <div className="mt-3 pt-3 border-t border-slate-100 space-y-3">
                      <div className="flex items-center justify-between text-xs font-mono-data text-slate-600">
                        <span data-testid="window-start-label">{windowStartLabel}</span>
                        <span className="flex-1 mx-3 h-1.5 rounded-full bg-slate-100 relative">
                          <span className="absolute inset-y-0 left-0 rounded-full bg-sky-500" style={{ width: "100%" }} />
                          <span className="absolute -top-1 left-0 w-3.5 h-3.5 rounded-full bg-sky-500 border-2 border-white shadow" />
                          <span className="absolute -top-1 right-0 w-3.5 h-3.5 rounded-full bg-sky-500 border-2 border-white shadow" />
                        </span>
                        <span data-testid="window-end-label">{formatClock(current?.timestamp, true) || formatClock(lastPulledAt, true) || "—"}</span>
                      </div>
                      <TimeframePills value={timeframe} onChange={setTimeframe} />
                    </div>
                    {(
                      <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-[auto_1fr_1fr] gap-6 items-start text-base" data-testid="change-summary">
                        <div className="space-y-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="inline-flex items-center px-3 py-1.5 rounded-md bg-gradient-to-br from-emerald-600 to-teal-600 text-white text-sm font-medium" data-testid="change-summary-title">
                              Change on {formatDayLabel(current?.timestamp)}
                            </div>
                            {typeof current?.pcr === "number" && current.pcr > 0 && (
                              <div
                                data-testid="pcr-pill"
                                title={`Put/Call OI Ratio for ${activeIndex}${selectedExpiry ? " · expiry " + selectedExpiry : ""} · > 1 = bullish (more puts), < 1 = bearish (more calls)`}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-mono-data ${
                                  current.pcr > 1
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-rose-50 text-rose-700 border-rose-200"
                                }`}
                              >
                                <span className="uppercase tracking-widest text-[9px] opacity-70">
                                  {activeIndex} PCR
                                </span>
                                <span className="text-sm font-semibold">
                                  {current.pcr.toFixed(2)}
                                </span>
                                <span className="text-[10px]">
                                  {current.pcr > 1 ? "▲" : "▼"}
                                </span>
                              </div>
                            )}
                          </div>
                          {lastPullChange && (
                            <div className="text-xs text-slate-500 font-mono-data leading-tight" data-testid="last-pull-change">
                              OI last pulled at{" "}
                              <span className="text-slate-900">{formatClock(lastPullChange.at, true)}</span>
                              <br />
                              in last {lastPullChange.timeframeLabel}:{" "}
                              <span className={lastPullChange.pe >= 0 ? "text-emerald-600" : "text-rose-600"}>
                                PE {formatDelta(lastPullChange.pe)}
                              </span>
                              {" · "}
                              <span className={lastPullChange.ce >= 0 ? "text-rose-600" : "text-emerald-600"}>
                                CE {formatDelta(lastPullChange.ce)}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="space-y-2 font-mono-data">
                          <div className="flex items-center gap-3">
                            <span className="text-slate-500 w-32 text-sm">Call OI change:</span>
                            <span className={`text-2xl leading-none ${changeSummary && changeSummary.ce >= 0 ? "text-rose-600 font-bold" : "text-emerald-600 font-bold"} ${!historyReady && changeSummary ? "opacity-60" : ""}`} data-testid="summary-ce-change" title={!historyReady ? `Approximate — only ${availableHistoryMin.toFixed(1)} min of history` : undefined}>
                              {changeSummary ? `${!historyReady ? "≈ " : ""}${formatDelta(changeSummary.ce)}` : "—"}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-slate-500 w-32 text-sm">Put OI change:</span>
                            <span className={`text-2xl leading-none ${changeSummary && changeSummary.pe >= 0 ? "text-emerald-600 font-bold" : "text-rose-600 font-bold"} ${!historyReady && changeSummary ? "opacity-60" : ""}`} data-testid="summary-pe-change" title={!historyReady ? `Approximate — only ${availableHistoryMin.toFixed(1)} min of history` : undefined}>
                              {changeSummary ? `${!historyReady ? "≈ " : ""}${formatDelta(changeSummary.pe)}` : "—"}
                            </span>
                          </div>
                        </div>
                        <div className="space-y-2 font-mono-data">
                          <div className="flex items-center gap-3">
                            <span className="text-slate-500 w-44 text-sm">
                              {activeIndex} at {formatClock((replayFrame || previous)?.timestamp) || "—"}:
                            </span>
                            <span className="text-slate-900 text-lg font-semibold" data-testid="summary-price-prev">
                              {(replayFrame || previous)?.price
                                ? (replayFrame || previous).price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                : "—"}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-slate-500 w-44 text-sm">
                              {activeIndex} at {formatClock(current?.timestamp) || "—"}:
                            </span>
                            <span className="text-slate-900 text-lg font-semibold" data-testid="summary-price-now">
                              {current?.price
                                ? current.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                : "—"}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                    </div>
                  </TabsContent>
                )}

                  {(tabOn("open-interest")) && (
                    <TabsContent value="open-interest" className="mt-0">
                      <PageBrandTitle
                        kicker={activeIndex}
                        title="Absolute Open Interest"
                        className="mb-2"
                        testId="open-interest-page-title"
                      />
                    {isMobile && (
                      <div className="mb-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5" data-testid="oi-tab-strike-around">
                        <StrikeAroundChips
                          dense
                          strikesAround={strikesAround}
                          onChange={applyStrikesAround}
                        />
                      </div>
                    )}
                    <OIChart
                      compact={isMobile}
                      index={activeIndex}
                      expiry={selectedExpiry || current?.expiry}
                      current={filteredCurrent}
                      previous={null}
                      atm={current?.atm}
                      mode={status?.mode}
                      chartKey={`${activeIndex}-abs`}
                      keepPositionMarkGlowAfterClose={keepPositionMarkGlowAfterClose}
                      positionMarkGlowPct={positionMarkGlowPct}
                      loading={oiLoading}
                      updating={oiLoading && !!current?.strikes?.length}
                    />
                  </TabsContent>
                  )}

                  {(tabOn("strike-table")) && (
                    <TabsContent value="strike-table" className="mt-0">
                    <PageBrandTitle
                      kicker={activeIndex}
                      title="Strike-wise OI Table"
                      className="mb-2"
                      testId="strike-table-page-title"
                    />
                    <StrikeTable
                      current={filteredCurrent}
                      previous={previous}
                      atm={current?.atm}
                      timeframeMin={resolveMinutes(timeframe)}
                      oiSettings={oiSettings}
                      lotSize={oiSettings.lotSize?.[activeIndex] || 1}
                      expiry={selectedExpiry}
                      vixNow={current?.vix || status?.vix}
                      showSignals={effectiveChartSignals}
                    />
                    <div className="mt-3 pt-3 border-t border-slate-100">
                      <TimeframePills value={timeframe} onChange={setTimeframe} />
                    </div>
                  </TabsContent>
                  )}

                  {tabOn("sell-candidates") && (
                    <TabsContent value="sell-candidates" className="mt-0">
                      <div className="flex items-center justify-between mb-2 gap-2 min-w-0">
                        <PageBrandTitle
                          kicker={activeIndex}
                          title="Sell Candidates — Admin analysis"
                          testId="sell-candidates-page-title"
                        />
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Timeframe: <b>{timeframeLabel}</b> · recomputes every minute
                        </div>
                      </div>
                      <SellCandidatesPanel
                        current={filteredCurrent}
                        previous={previous}
                        indexName={activeIndex}
                        lotSize={oiSettings.lotSize?.[activeIndex]}
                        vixNow={current?.vix || status?.vix}
                        vixOpen={vixSessionOpen}
                        step={indexMeta[activeIndex]?.step || INDEX_STEP[activeIndex] || 50}
                        vrp={vrp}
                        lastComputedAt={sellCandidateTick}
                      />
                      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-700">
                        <TimeframePills value={timeframe} onChange={setTimeframe} />
                      </div>
                    </TabsContent>
                  )}

                  {(tabOn("buildup")) && (
                    <TabsContent value="buildup" className="mt-0">
                    <PageBrandTitle
                      kicker={activeIndex}
                      title={authState.is_admin ? "Long / Short Build-up" : "Build-up Measurements"}
                      className="mb-2"
                      testId="buildup-page-title"
                    />
                    <BuildupTable
                      current={filteredCurrent}
                      previous={previous}
                      atm={current?.atm}
                      timeframeLabel={timeframeLabel}
                      neutralOnly={!authState.is_admin}
                    />
                    <div className="mt-3 pt-3 border-t border-slate-100">
                      <TimeframePills value={timeframe} onChange={setTimeframe} />
                    </div>
                  </TabsContent>
                  )}

                  {(tabOn("positions")) && (
                    <TabsContent value="positions" forceMount className={activeTab === "positions" ? "mt-0" : "hidden"}>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <div className="text-sm font-semibold">My Positions</div>
                      <label
                        className="inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-2 rounded-sm border border-slate-200 bg-white px-2.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50"
                        title="Mask Qty, Avg, P&L and ₹ amounts on Positions and Today P&L in the header"
                        data-testid="positions-privacy-toggle"
                      >
                        {positionsPrivacyMode ? <EyeOff className="h-3.5 w-3.5 text-slate-600" /> : <Eye className="h-3.5 w-3.5 text-slate-600" />}
                        <span>Privacy</span>
                        <Switch
                          checked={positionsPrivacyMode}
                          onCheckedChange={(on) => {
                            const next = !!on;
                            setPositionsPrivacyMode(next);
                            savePositionsPrivacyMode(next);
                          }}
                          className="scale-90 origin-center"
                          data-testid="positions-privacy-switch"
                        />
                      </label>
                    </div>
                    <PositionsPanel
                      isKiteMode={authState.is_admin ? kiteLiveConnected : true}
                      isAdmin={!!authState.is_admin}
                      isGuest={!!authState.is_guest}
                      isMember={!!authState.is_member}
                      memberBrokerStatus={authState.user_kite}
                      privacyMode={positionsPrivacyMode}
                      hasKiteCredentials={status
                        ? !!(status.has_kite_credentials ?? status.publisher_feed_configured)
                        : null}
                      current={filteredCurrent || current}
                      previous={previous}
                      vix={current?.vix || status?.vix}
                      activeIndex={activeIndex}
                      expiry={selectedExpiry}
                      step={indexMeta[activeIndex]?.step || INDEX_STEP[activeIndex] || 50}
                      expiriesMeta={expiriesMeta}
                      onPinNearestWeekly={handleChangeExpiry}
                      positionsPollMs={positionsPollMs}
                      onOpenKite={openKiteCreds}
                      onOpenMemberJournal={memberFeatures.includes("trade_journal")
                        ? () => window.location.assign("/account/journal")
                        : undefined}
                      pollEnabled
                      deskAiShow={deskAiShow}
                      deskAiAsk
                      deskAiPositions={deskAiPositions}
                      deskAiRadar={deskAiRadar}
                      canConfigureDeskAi={!!authState.is_admin}
                      onDeskAiPositions={(on) => patchDeskAi({ desk_ai_positions: !!on })}
                      onDeskAiRadar={(on) => patchDeskAi({ desk_ai_radar: !!on })}
                      tickerByIndex={tickerQuotes}
                      onOpenTelegramPrefs={authState.is_admin ? () => setTelegramPrefsOpen(true) : undefined}
                      adrUserKey={authState.admin_username || authState.guest_name || (authState.is_admin ? "admin" : "guest")}
                      onAdjustmentAlert={authState.is_admin ? (payload) => {
                        pushActivity({
                          type: "adjust-watch",
                          index: activeIndex,
                          strike: payload.strike,
                          side: payload.side,
                          at: new Date().toISOString(),
                          message: `⚠️ ${payload.tradingsymbol}: spot ${payload.spot?.toFixed?.(2)} · ${payload.coveredPct}% band covered — consider adjustment`,
                        });
                      } : undefined}
                    />
                  </TabsContent>
                  )}

                  {(tabOn("alerts")) && (
                    <TabsContent value="alerts" className="mt-0">
                    <AlertsPanel
                      alerts={focusedAlerts}
                      onClear={handleClearAlerts}
                      activeIndex={activeIndex}
                      canClear={authState.is_admin}
                      onOpenTelegramPrefs={authState.is_admin ? () => setTelegramPrefsOpen(true) : undefined}
                    />
                  </TabsContent>
                  )}

                  {(tabOn("activity")) && (
                    <TabsContent value="activity" className="mt-0">
                    <ActivityFeed
                      events={activity.filter((e) => e.index === activeIndex)}
                      activeIndex={activeIndex}
                      onClear={() => { setActivity([]); seenActivityRef.current.clear(); }}
                      filter={activityFilter}
                      onSetFilter={setActivityFilter}
                    />
                  </TabsContent>
                  )}

                  {(tabOn("holidays")) && (
                    <TabsContent value="holidays" className="mt-0 h-full min-h-0 flex flex-1 flex-col overflow-hidden">
                    <HolidaysTab />
                  </TabsContent>
                  )}

                  {(tabOn("straddle")) && (
                    <TabsContent value="straddle" className="mt-0">
                    <div className={!showRightPanel ? "max-w-[min(72rem,100%)] mx-auto w-full" : ""}>
                    <StraddleChart
                      key={`tab-${activeIndex}-${selectedExpiry || "auto"}`}
                      index={activeIndex}
                      expiry={selectedExpiry}
                      position="long"
                      qty={1}
                      pollMs={straddlePollMs}
                      maxPoints={7200}
                      useWs={true}
                    />
                    </div>
                  </TabsContent>
                  )}

                  {(tabOn("index-events")) && (
                  <TabsContent value="index-events" className="mt-0">
                      <EventRiskWidget
                        activeIndex={activeIndex}
                        refreshKey={uploadRefreshKey}
                        isAdmin={!!authState.is_admin}
                        allowDismiss={false}
                      />
                    </TabsContent>
                  )}

                  {(tabOn("cas")) && (
                    <TabsContent value="cas" className="mt-0">
                      <CasPanel
                        isAdmin={!!authState.is_admin}
                        isKiteMode={kiteLiveConnected}
                        onOpenKite={openKiteCreds}
                      />
                    </TabsContent>
                  )}

                  {(tabOn("market-intel")) && (
                    <TabsContent value="market-intel" forceMount className={activeTab === "market-intel" ? "mt-0" : "hidden"}>
                      <MarketIntelPage isAdmin={!!authState.is_admin} demoMode={demoMode} />
                    </TabsContent>
                  )}
                  {(tabOn("adrs")) && (
                    <TabsContent value="adrs" className="mt-0">
                      <GlobalMarketsPage
                        isAdmin={!!authState.is_admin}
                        userKey={authState.admin_username || authState.guest_name || (authState.is_admin ? "admin" : "guest")}
                        active={activeTab === "adrs"}
                        onOpenAdmin={() => setAdrAdminOpen(true)}
                      />
                    </TabsContent>
                  )}

                {(activeTab === "oi-change" || activeTab === "open-interest") && (
                <div className="mt-3 pt-3 border-t border-slate-200/80 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 flex-wrap">
                  {activeTab === "oi-change" && showMarketMemory ? <div className="w-full"><MarketMemoryCard index={activeIndex} marketOpen={status?.market?.is_market_open} neutralOnly={!authState.is_admin} /></div> : null}
                  <div data-testid="footer-refresh">
                    OI last pulled —{" "}
                    <span className="font-mono-data text-slate-900">
                      {lastPulledAt
                        ? formatClock(lastPulledAt, true)
                        : status?.last_updated_at
                          ? new Date(status.last_updated_at).toLocaleTimeString()
                          : "—"}
                    </span>
                  </div>
                  <div className="text-slate-500 inline-flex items-center gap-2">
                    {status?.market?.is_market_open === true
                      ? `Auto-refresh every ${Math.round(pollMs / 1000)}s`
                      : "Auto-refresh stopped"}
                    <span className="inline-flex items-center rounded-sm bg-white border border-slate-200 px-1.5 py-0.5 font-mono-data text-emerald-800 dark:bg-slate-900 dark:border-slate-700 dark:text-emerald-300">
                      {status?.market?.is_market_open === false
                        ? "Market closed"
                        : (status?.mode === "kite" || status?.mode === "live")
                          ? "Live"
                          : "Offline"}
                    </span>
                  </div>
                </div>
                )}
                </div>

                {activeTab === "open-interest" && effectiveWriterDefense && (
                  <WriterDefenseMap
                    current={filteredCurrent}
                    sessionPrevious={changeBundle?.also_windows?.session?.previous}
                    band={3}
                    marketOpen={!(status?.market && status.market.is_market_open === false)}
                  />
                )}
                </div>
              </Panel>
              {showRightPanel && (
                <>
                  <PanelResizeHandle className="w-1 mx-1 bg-slate-200 hover:bg-sky-400 transition-colors cursor-col-resize rounded-full" data-testid="right-panel-handle" />
                  <Panel defaultSize={28} minSize={18} maxSize={55} className="min-h-0 overflow-hidden">
                    <RightPanel
                      view={rightPanelView}
                      onChangeView={setRightPanelView}
                      onClose={() => setRightPanelOpen(false)}
                      isAdmin={!!authState.is_admin}
                      demoMode={demoMode}
                      visiblePages={dashboardPageIds}
                      adminPages={dashboardPageIds}
                      hideMarketIntel={!tabOn("market-intel")}
                      alerts={focusedAlerts}
                      onClearAlerts={handleClearAlerts}
                      canClearAlerts={authState.is_admin}
                      activeIndex={activeIndex}
                      enabledIndices={enabledIndices}
                      filteredCurrent={filteredCurrent}
                      current={current}
                      previous={previous}
                      atm={current?.atm}
                      timeframeMin={resolveMinutes(timeframe)}
                      timeframeLabel={timeframeLabel}
                      oiSettings={oiSettings}
                      lotSize={oiSettings.lotSize?.[activeIndex] || 1}
                      selectedExpiry={selectedExpiry}
                      vixNow={current?.vix || status?.vix}
                      vixOpen={vixSessionOpen}
                      vrp={vrp}
                      indexStep={indexMeta[activeIndex]?.step || INDEX_STEP[activeIndex] || 50}
                      expiriesMeta={expiriesMeta}
                      onPinNearestWeekly={handleChangeExpiry}
                      positionsPollMs={positionsPollMs}
                      activity={activity}
                      activityFilter={activityFilter}
                      setActivityFilter={setActivityFilter}
                      clearActivity={() => { setActivity([]); seenActivityRef.current.clear(); }}
                      isKiteMode={kiteLiveConnected}
                      status={status}
                      showOI={showOI}
                      keepPositionMarkGlowAfterClose={keepPositionMarkGlowAfterClose}
                      positionMarkGlowPct={positionMarkGlowPct}
                      // pass configured straddle poll interval (ms)
                      straddlePollMs={straddlePollMs}
                      uploadRefreshKey={uploadRefreshKey}
                      onOpenKite={openKiteCreds}
                      deskAiShow={deskAiShow}
                      deskAiAsk
                      deskAiPositions={deskAiPositions}
                      deskAiRadar={deskAiRadar}
                      canConfigureDeskAi={!!authState.is_admin}
                      onDeskAiPositions={(on) => patchDeskAi({ desk_ai_positions: !!on })}
                      onDeskAiRadar={(on) => patchDeskAi({ desk_ai_radar: !!on })}
                      onOpenTelegramPrefs={authState.is_admin ? () => setTelegramPrefsOpen(true) : undefined}
                      suggestion={
                        effectiveSuggestion ? (
                          <SuggestionBox
                            indexName={activeIndex}
                            marketIntel={marketIntel}
                            changeSummary={changeSummary}
                            spot={current?.price || current?.atm}
                            vixNow={current?.vix || status?.vix}
                            vixOpen={vixSessionOpen}
                            sessionDate={dataStatus?.data_date || current?.timestamp || lastPulledAt}
                            isLiveSession={!!status?.market?.is_market_open}
                          />
                        ) : null
                      }
                    />
                  </Panel>
                </>
              )}
            </PanelGroup>
            {!showRightPanel && !isMobile && (
              <button
                type="button"
                onClick={() => setRightPanelOpen(true)}
                data-testid="btn-open-right-panel"
                className="hidden md:flex absolute right-0 top-1/3 z-40 -translate-y-1/2 flex-col items-center gap-2 rounded-l-md border border-r-0 border-slate-200 bg-white/95 px-1.5 py-3 text-[10px] font-semibold uppercase tracking-wider text-slate-600 shadow-sm hover:bg-emerald-50 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-300"
                title="Show side panel"
              >
                <PanelRightOpen className="w-4 h-4" />
                <span className="[writing-mode:vertical-rl] rotate-180">Panel</span>
              </button>
            )}
            </div>
          </Tabs>
        </main>
      </div>

      {isMobile && (
        <MobileBottomNav
          activeTab={activeTab}
          isAdmin={!!authState.is_admin}
          visiblePages={dashboardPageIds}
          adminPages={dashboardPageIds}
          deskOpen={!compact}
          onOpenDesk={() => setCompact((v) => !v)}
          onOpenAdminTools={() => window.dispatchEvent(new Event("oi-toggle-admin-tools"))}
          onChangeTab={(id) => {
            setCompact(true);
            setActiveTab(id);
          }}
        />
      )}

      {authState.is_admin && (
        <CredentialsModal
          open={credsOpen}
          onOpenChange={setCredsOpen}
          onSaved={async () => {
            await Promise.allSettled([
              loadStatus(),
              loadOI(),
              refreshPositionsBook(),
              fetchTickers(),
            ]);
            notifyKiteConnected();
          }}
        />
      )}
      {authState.is_member && (
        <MemberBrokerConnectModal
          open={memberBrokerOpen}
          onOpenChange={setMemberBrokerOpen}
          onCredentialsSaved={async () => {
            await Promise.allSettled([refreshMemberBrokerStatus(), refreshPositionsBook()]);
          }}
          onConnected={async () => {
            await Promise.allSettled([refreshMemberBrokerStatus(), refreshPositionsBook()]);
            notifyKiteConnected();
          }}
        />
      )}
      {authState.is_admin && (
        <DeskAiKeysModal open={deskAiKeysOpen} onOpenChange={setDeskAiKeysOpen} />
      )}
      {authState.is_admin && (
        <MarketIntelSettingsModal open={miSettingsOpen} onOpenChange={setMiSettingsOpen} />
      )}
      {authState.is_admin && (
        <AdrAdminModal open={adrAdminOpen} onOpenChange={setAdrAdminOpen} />
      )}

      {authState.is_admin && (
        <MorningRefreshModal
          open={morningRefreshOpen}
          onOpenChange={setMorningRefreshOpen}
          onRefreshed={async () => {
            await Promise.allSettled([
              loadStatus(),
              loadOI(),
              refreshPositionsBook(),
              fetchTickers(),
            ]);
            notifyKiteConnected();
          }}
          onNeedFullSetup={() => setCredsOpen(true)}
        />
      )}

      {authState.is_admin && (
        <TelegramPrefsModal
          open={telegramPrefsOpen}
          onOpenChange={setTelegramPrefsOpen}
        />
      )}

      <MarketIntelPopup
        isAdmin={!!authState.is_admin}
        enabled={demoMode || !!authState.is_admin || (
          !!authState.is_guest && memberFeatureAllowed("market_intel", {
            isMember: authState.is_member,
            features: authState.membership?.features,
          })
        )}
        popupOpacity={popupOpacity.marketIntel}
        onNewsAlert={notifyMarketNews}
        onOpenPage={() => {
          if (tabOn("market-intel")) setActiveTab("market-intel");
        }}
      />

      <DeskAiMobileSheet
        open={deskAiMobileOpen}
        onOpenChange={setDeskAiMobileOpen}
        activeIndex={activeIndex}
        enabledIndices={enabledIndices}
        isAdmin={!!authState.is_admin}
        demoMode={demoMode}
        showDeskAi={effectiveDeskAiShow}
        deskAiAvailable={!authState.is_member || memberFeatures.includes("desk_ai")}
        onDeskAiChange={(next) => {
          if (typeof next?.show === "boolean") patchDeskAi({ desk_ai_show: next.show });
        }}
      />

      <SettingsModal
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        isAdmin={authState.is_admin}
        onSaved={(settings) => {
          applyServerSettings(settings);
          loadStatus();
        }}
        onLocalSaved={setOiSettings}
      />

      {authState.is_admin && (
        <TradeJournalModal
          open={journalOpen}
          onOpenChange={setJournalOpen}
          refreshIntervalMs={positionsPollMs}
        />
      )}
      {authState.is_admin && (
        <ErrorLogModal open={errorLogOpen} onOpenChange={setErrorLogOpen} initialSource={errorLogSource} />
      )}
      {authState.is_admin && (
        <ApiConfigurationModal open={apiConfigurationOpen} onOpenChange={setApiConfigurationOpen} />
      )}

      <HugeShiftModal
        shift={hugeShift}
        isAdmin={!!authState.is_admin}
        onClose={dismissHugeShift}
        onCloseAll={dismissAllHugeShifts}
        onReplayAtMoment={replayHugeShiftMoment}
      />

      <IndexManagementModal
        open={indexManagerOpen}
        onOpenChange={setIndexManagerOpen}
        onChanged={(data) => {
          invalidateConfigCache();
          if (Array.isArray(data?.enabled_indices) && data.enabled_indices.length) {
            setEnabledIndices(normalizeEnabledIndices(data.enabled_indices, true));
          }
          fetchConfig({ force: true }).then((cfg) => applyServerSettings(cfg || {})).catch(() => {});
          loadTickers();
          try { window.dispatchEvent(new CustomEvent("oi-settings-saved", { detail: data || {} })); } catch (_) {}
        }}
      />

      <SoundSettingsModal open={soundsOpen} onOpenChange={setSoundsOpen} />
      <UploadModal
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        onUploaded={(kind) => {
          setUploadRefreshKey((k) => k + 1);
          if (kind === "holidays") {
            api.get("/holidays").then((r) => {
              if (Array.isArray(r.data?.holidays) && r.data.holidays.length) applyUploadedHolidays(r.data.holidays);
            }).catch(() => {});
          }
        }}
      />
    </div>
  );
}

function IntelCell({ label, value, hint, tone = "slate", tip }) {
  const toneClass =
    tone === "emerald"
      ? "text-emerald-700 dark:text-emerald-300"
      : tone === "rose"
        ? "text-rose-700 dark:text-rose-300"
        : "text-slate-800 dark:text-slate-100";
  return (
    <div
      className="oi-insight-tile px-3 py-2.5 flex flex-col leading-tight"
      data-testid={`intel-${label.toLowerCase().replace(/\s+/g, "-")}`}
    >
      <span className="uppercase tracking-widest text-[9px] text-slate-400 flex items-center gap-1 font-semibold">
        {label}
        {tip && (
          <InfoTip testId={`intel-${label.toLowerCase().replace(/\s+/g, "-")}-tip`}>
            {tip}
          </InfoTip>
        )}
      </span>
      <span className={`text-base font-semibold tabular-nums tracking-tight mt-0.5 ${toneClass}`}>{value ?? "—"}</span>
      {hint ? <span className="text-[10px] text-slate-500 truncate mt-0.5">{hint}</span> : null}
    </div>
  );
}
