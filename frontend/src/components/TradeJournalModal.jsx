import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  ImagePlus,
  RefreshCw,
  Save,
  Trash2,
  Trophy,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import AdminDialogNavigation from "@/components/AdminDialogNavigation";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  fetchJournalMonth,
  fetchJournalYear,
  fetchJournalDay,
  fetchJournalPeriod,
  syncJournal,
  saveJournalDay,
  addJournalScreenshot,
  deleteJournalScreenshot,
  fetchMemberJournalMonth,
  fetchMemberJournalYear,
  fetchMemberJournalDay,
  fetchMemberJournalPeriod,
  saveMemberJournalDay,
  addMemberJournalScreenshot,
  deleteMemberJournalScreenshot,
} from "@/lib/api";
import { toast } from "sonner";
import { holidayCellLabel, holidayShortName, isHoliday, isJournalSessionDayIST, isSpecialSessionIST, nextTradingDayIST, previousTradingDayIST } from "@/lib/holidays";
import { overlayMonthOnYearHeat } from "@/lib/journalYearHeat";
import { HEATMAP_IDS, INDEX_SHORT } from "@/lib/universe";
import { journalSavePayload, resolveJournalSaveDoc } from "@/lib/journalSave";
import { compactPnl, exactPnl, fmtInr } from "@/lib/journalMoney";
import { bookedPct, fmtBookedPct, madeAfterCharges, weekEquity } from "@/lib/journalPct";
import { isSiteWalkthroughPath } from "@/lib/siteWalkthroughApi";
import InfoTip from "@/components/InfoTip";
import DownloadTradesButton from "@/components/DownloadTradesButton";
import TradeCycleArchiveButton from "@/components/TradeCycleArchiveButton";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_SHORT = ["S", "M", "T", "W", "T", "F", "S"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const EMPTY_JOURNAL_DAYS = [];

function todayIstYmd(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

function Money({ v, privacy, signed = true }) {
  if (privacy) return "••••";
  if (v == null || Number.isNaN(Number(v))) return "—";
  const exact = signed ? exactPnl(v) : fmtInr(v);
  return (
    <span title={exact}>
      <span className="lg:hidden">{compactPnl(v)}</span>
      <span className="hidden lg:inline">{exact}</span>
    </span>
  );
}

function cellPnl(doc) {
  if (!doc) return 0;
  if (doc.booked_pnl != null) return Number(doc.booked_pnl) || 0;
  if (doc.pnl_exited != null) return Number(doc.pnl_exited) || 0;
  if (doc.display_pnl != null) return Number(doc.display_pnl) || 0;
  return 0;
}

function isTraded(doc) {
  if (!doc) return false;
  if ((doc.exited_count || 0) > 0) return true;
  if ((doc.partial_count || 0) > 0) return true;
  if (Math.abs(Number(doc.booked_pnl) || 0) > 0.009) return true;
  if (Math.abs(Number(doc.pnl_exited) || 0) > 0.009) return true;
  if ((doc.legs || []).some((l) => l && (l.exited || l.partial || Math.abs(Number(l.realised) || 0) > 0.009))) return true;
  return false;
}

function monthMatrix(year, month) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const startDow = first.getUTCDay();
  const daysIn = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(null);
  for (let d = 1; d <= daysIn; d++) {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ day: d, iso });
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}

function cellPct(doc) {
  if (!doc) return null;
  if (doc.booked_pct != null && Number.isFinite(Number(doc.booked_pct))) return Number(doc.booked_pct);
  return bookedPct(madeAfterCharges(doc), doc.funds_base);
}

function weekBuckets(cells, byDate) {
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) {
    const slice = cells.slice(i, i + 7).filter(Boolean);
    let pnl = 0;
    let booked = 0;
    let trades = 0;
    const holidays = [];
    let tradingDays = 0;
    const docs = [];
    for (const c of slice) {
      const hol = isHoliday(c.iso);
      if (hol && !isSpecialSessionIST(c.iso)) holidays.push(hol);
      if (isJournalSessionDayIST(c.iso)) tradingDays += 1;
      if (!isJournalSessionDayIST(c.iso)) continue;
      const doc = byDate.get(c.iso);
      if (!isTraded(doc)) continue;
      pnl += cellPnl(doc);
      booked += 1;
      trades += Number(doc.trade_count || doc.exited_count || 0);
      docs.push(doc);
    }
    const eq = weekEquity(docs);
    weeks.push({
      pnl,
      booked,
      trades,
      tradingDays,
      holidays,
      label: `Week ${weeks.length + 1}`,
      funds_base: eq.funds_base,
      booked_pct: eq.booked_pct,
      inferred_withdrawn: eq.inferred_withdrawn,
      inferred_deposited: eq.inferred_deposited,
    });
  }
  return weeks;
}

function cellClasses(pnl, traded, maxAbs) {
  if (!traded) return { box: "bg-slate-50 border-slate-200 text-slate-500", amt: "text-slate-400", invert: false };
  const mag = Math.min(1, Math.abs(pnl) / Math.max(maxAbs, 1));
  if (pnl > 0) {
    if (mag > 0.62) return { box: "bg-emerald-600 border-emerald-700 text-white", amt: "text-white", invert: true };
    if (mag > 0.28) return { box: "bg-emerald-100 border-emerald-400", amt: "text-emerald-800", invert: false };
    return { box: "bg-emerald-50 border-emerald-300", amt: "text-emerald-700", invert: false };
  }
  if (pnl < 0) {
    if (mag > 0.62) return { box: "bg-rose-500 border-rose-600 text-white", amt: "text-white", invert: true };
    if (mag > 0.28) return { box: "bg-rose-100 border-rose-400", amt: "text-rose-800", invert: false };
    return { box: "bg-rose-50 border-rose-300", amt: "text-rose-700", invert: false };
  }
  return { box: "bg-sky-50 border-sky-200", amt: "text-sky-800", invert: false };
}

function heatCell(v, maxAbs) {
  const n = Number(v) || 0;
  if (Math.abs(n) < 0.01) return "bg-white text-slate-300";
  const mag = Math.min(1, Math.abs(n) / Math.max(maxAbs, 1));
  if (n > 0) {
    if (mag > 0.66) return "bg-emerald-600 text-white";
    if (mag > 0.33) return "bg-emerald-200 text-emerald-950";
    return "bg-emerald-50 text-emerald-800";
  }
  if (mag > 0.66) return "bg-rose-500 text-white";
  if (mag > 0.33) return "bg-rose-200 text-rose-950";
  return "bg-rose-50 text-rose-800";
}

function Gauge({ pct }) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  return (
    <div className="relative h-14 w-14 shrink-0">
      <svg viewBox="0 0 36 36" className="h-14 w-14 -rotate-90">
        <circle cx="18" cy="18" r="14" fill="none" stroke="#e2e8f0" strokeWidth="4" />
        <circle
          cx="18"
          cy="18"
          r="14"
          fill="none"
          stroke={p >= 50 ? "#059669" : "#e11d48"}
          strokeWidth="4"
          strokeDasharray={`${(p / 100) * 87.96} 87.96`}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-slate-800">
        {p.toFixed(p % 1 ? 1 : 0)}%
      </div>
    </div>
  );
}

export default function TradeJournalModal({
  open,
  onOpenChange,
  privacy = false,
  memberMode = false,
  refreshIntervalMs = 60_000,
}) {
  const initialToday = useMemo(() => todayIstYmd(), []);
  const walkthroughMode = isSiteWalkthroughPath();
  const [year, setYear] = useState(() => Number(initialToday.slice(0, 4)));
  const [month, setMonth] = useState(() => Number(initialToday.slice(5, 7)));
  const [tab, setTab] = useState("calendar");
  const [localArchive, setLocalArchive] = useState(null);
  const [archiveView, setArchiveView] = useState(false);
  const [data, setData] = useState(null);
  const [yearData, setYearData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [dayDoc, setDayDoc] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [memberUnavailable, setMemberUnavailable] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null);
  const [refreshError, setRefreshError] = useState("");
  const [tradeCycleSaving, setTradeCycleSaving] = useState(null);
  const [tradeCycleSettingLoading, setTradeCycleSettingLoading] = useState(false);
  const [tradeCycleSettingSaving, setTradeCycleSettingSaving] = useState(false);
  const [tradeCycleSettingError, setTradeCycleSettingError] = useState("");
  const [tradeCycleSettingRetry, setTradeCycleSettingRetry] = useState(0);
  const [periodFrom, setPeriodFrom] = useState(() => `${initialToday.slice(0, 7)}-01`);
  const [periodTo, setPeriodTo] = useState(() => initialToday);
  const [periodIndex, setPeriodIndex] = useState("ALL");
  const [periodData, setPeriodData] = useState(null);
  const [periodLoading, setPeriodLoading] = useState(false);
  useEffect(() => {
    // The public walkthrough must not fetch or mutate Admin trade-cycle settings.
    if (!open || memberMode || walkthroughMode) return undefined;
    let cancelled = false;
    setTradeCycleSettingLoading(true);
    setTradeCycleSettingError("");
    api.get("/settings", { params: { _: Date.now() } })
      .then(({ data: saved }) => {
        if (cancelled) return;
        if (!saved || typeof saved !== "object") {
          throw new Error("Settings response was invalid");
        }
        setTradeCycleSaving(saved.trade_cycle_saving_enabled !== false);
      })
      .catch((error) => {
        if (cancelled) return;
        setTradeCycleSaving(null);
        setTradeCycleSettingError(error?.response?.data?.detail || error.message || "Could not load the trade-cycle setting");
      })
      .finally(() => {
        if (!cancelled) setTradeCycleSettingLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, tradeCycleSettingRetry, memberMode, walkthroughMode]);

  const toggleTradeCycleSaving = async () => {
    if (walkthroughMode || tradeCycleSaving === null || tradeCycleSettingSaving) return;
    const nextValue = !tradeCycleSaving;
    setTradeCycleSettingSaving(true);
    setTradeCycleSettingError("");
    try {
      const { data: saved } = await api.post("/settings", {
        trade_cycle_saving_enabled: nextValue,
      });
      if (typeof saved?.trade_cycle_saving_enabled !== "boolean") {
        throw new Error("The server did not confirm the trade-cycle setting");
      }
      setTradeCycleSaving(saved.trade_cycle_saving_enabled);
      toast.success(saved.trade_cycle_saving_enabled
        ? "Your trade-cycle history is now being saved"
        : "Your trade-cycle history will no longer be saved");
    } catch (error) {
      const message = error?.response?.data?.detail || error.message || "Could not save the trade-cycle setting";
      setTradeCycleSettingError(message);
      toast.error(message);
    } finally {
      setTradeCycleSettingSaving(false);
    }
  };

  const loadMonth = useCallback(async (y, m) => {
    setLoading(true);
    try {
      // Keep the Positions presentation shared while preserving member-owned API boundaries.
      const d = await (memberMode ? fetchMemberJournalMonth : fetchJournalMonth)(y, m);
      setData(d);
      setLastRefreshedAt(new Date());
      setRefreshError("");
    } catch (e) {
      if (memberMode && e?.response?.status === 403) {
        setMemberUnavailable(true);
        return;
      }
      setRefreshError("Journal could not be loaded; retrying automatically.");
      toast.error(e?.response?.data?.detail || "Could not load journal");
    } finally {
      setLoading(false);
    }
  }, [memberMode]);

  const loadYear = useCallback(async (y) => {
    try {
      const d = await (memberMode ? fetchMemberJournalYear : fetchJournalYear)(y);
      setYearData(d);
    } catch (e) {
      if (memberMode && e?.response?.status === 403) {
        setMemberUnavailable(true);
        return;
      }
      toast.error(e?.response?.data?.detail || "Could not load year recap");
    }
  }, [memberMode]);

  useEffect(() => {
    if (!open || archiveView) return;
    loadMonth(year, month);
  }, [open, year, month, archiveView, loadMonth]);

  useEffect(() => {
    if (!open) return;
    loadYear(year);
  }, [open, year, loadYear]);

  useEffect(() => {
    if (!open || !periodFrom || !periodTo) return;
    if (periodFrom > periodTo) return;
    let cancelled = false;
    setPeriodLoading(true);
    (memberMode
      ? fetchMemberJournalPeriod(periodFrom, periodTo)
      : fetchJournalPeriod(periodFrom, periodTo, periodIndex))
      .then((d) => {
        if (cancelled) return;
        setPeriodData(d);
      })
      .catch((e) => {
        if (cancelled) return;
        if (memberMode && e?.response?.status === 403) {
          setMemberUnavailable(true);
          return;
        }
        toast.error(e?.response?.data?.detail || "Could not load period totals");
      })
      .finally(() => { if (!cancelled) setPeriodLoading(false); });
    return () => { cancelled = true; };
  }, [open, periodFrom, periodTo, periodIndex, memberMode]);

  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const importedMonthDays = useMemo(
    () => archiveView && localArchive?.byDate
      ? Object.values(localArchive.byDate).filter((day) => day.date.startsWith(monthKey))
      : [],
    [archiveView, localArchive, monthKey],
  );
  const savedMonthDays = data?.days || EMPTY_JOURNAL_DAYS;
  const calendarDays = useMemo(
    () => archiveView ? importedMonthDays : savedMonthDays,
    [archiveView, importedMonthDays, savedMonthDays],
  );
  const byDate = useMemo(() => {
    const m = new Map();
    calendarDays.forEach((d) => m.set(d.date, d));
    return m;
  }, [calendarDays]);

  const cells = useMemo(() => monthMatrix(year, month), [year, month]);
  const weeks = useMemo(() => weekBuckets(cells, byDate), [cells, byDate]);
  const archiveStats = useMemo(() => {
    if (!archiveView) return null;
    const cyclePnls = importedMonthDays.flatMap((day) => day.cycles.map(
      (cycle) => Number(cycle.booked_pnl ?? cycle.realised) || 0,
    ));
    const winners = cyclePnls.filter((pnl) => pnl > 0);
    const losers = cyclePnls.filter((pnl) => pnl < 0);
    const grossWins = winners.reduce((total, pnl) => total + pnl, 0);
    const grossLosses = Math.abs(losers.reduce((total, pnl) => total + pnl, 0));
    const dayWins = importedMonthDays.filter((day) => day.booked_pnl > 0).length;
    const net = importedMonthDays.reduce((total, day) => total + day.booked_pnl, 0);
    const averageWin = winners.length ? grossWins / winners.length : 0;
    const averageLoss = losers.length ? grossLosses / losers.length : 0;
    return {
      net_pnl: net,
      trading_days: importedMonthDays.length,
      trade_win_rate: cyclePnls.length ? (100 * winners.length) / cyclePnls.length : 0,
      trade_wins: winners.length,
      trade_losses: losers.length,
      win_rate: importedMonthDays.length ? (100 * dayWins) / importedMonthDays.length : 0,
      profit_factor: grossLosses ? grossWins / grossLosses : (grossWins ? "∞" : "—"),
      avg_win: averageWin,
      avg_loss: averageLoss,
      avg_win_loss_ratio: averageLoss ? (averageWin / averageLoss).toFixed(2) : "—",
      booked_pct: null,
      desk_score: "—",
    };
  }, [archiveView, importedMonthDays]);
  const stats = archiveView ? (archiveStats || {}) : (data?.stats || {});
  const tagsCatalog = data?.tags || [];
  const maxAbs = useMemo(() => {
    let m = 1;
    calendarDays.forEach((d) => {
      m = Math.max(m, Math.abs(cellPnl(d)));
    });
    return m;
  }, [calendarDays]);

  const shiftMonth = (dir) => {
    let m = month + dir;
    let y = year;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    selectCalendarMonth(y, m);
  };

  const goThisMonth = () => {
    const t = todayIstYmd();
    setArchiveView(false);
    selectCalendarMonth(Number(t.slice(0, 4)), Number(t.slice(5, 7)), { syncPeriod: true });
  };

  const selectCalendarMonth = (y, m, { syncPeriod = !archiveView } = {}) => {
    setYear(y);
    setMonth(m);
    setSelected(null);
    setDayDoc(null);
    if (syncPeriod) {
      const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
      const monthEndDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const monthEnd = `${y}-${String(m).padStart(2, "0")}-${String(monthEndDay).padStart(2, "0")}`;
      const today = todayIstYmd();
      setPeriodFrom(monthStart);
      setPeriodTo(today.slice(0, 7) === monthStart.slice(0, 7) ? today : monthEnd);
      setPeriodData(null);
    }
  };

  const applyDayPayload = useCallback((iso, d, { preserveNotes = false } = {}) => {
    const wrn = (d.win_trades || 0) + (d.loss_trades || 0);
    const next = {
      went_well: d.went_well || "",
      went_wrong: d.went_wrong || "",
      notes: d.notes || "",
      tags: d.tags || [],
      rating: d.rating || null,
      followed_plan: d.followed_plan ?? null,
      pnl_total: d.display_pnl ?? d.booked_pnl ?? d.pnl_exited ?? d.frozen_pnl,
      pnl_exited: d.pnl_exited,
      pnl_open: d.pnl_open,
      booked_pnl: d.booked_pnl ?? d.pnl_exited,
      booked_pct: d.booked_pct,
      funds_base: d.funds_base,
      funds_total: d.funds_total,
      funds_close: d.funds_close,
      inferred_cashflow: d.inferred_cashflow,
      booked_after_charges: d.booked_after_charges,
      brokerage: d.brokerage,
      charges_total: d.charges_total,
      frozen_pnl: d.frozen_pnl,
      eod_locked: !!d.eod_locked,
      trade_count: d.trade_count || 0,
      exited_count: d.exited_count || 0,
      partial_count: d.partial_count || 0,
      win_trades: d.win_trades || 0,
      loss_trades: d.loss_trades || 0,
      winrate: wrn ? (100 * (d.win_trades || 0) / wrn) : null,
      legs: d.legs || [],
      screenshots: d.screenshots || [],
      empty: !!d.empty,
      date: iso,
    };
    setDayDoc((current) => {
      if (!preserveNotes || current?.date !== iso) return next;
      return {
        ...next,
        went_well: current.went_well,
        went_wrong: current.went_wrong,
        notes: current.notes,
        tags: current.tags,
        rating: current.rating,
        followed_plan: current.followed_plan,
        screenshots: current.screenshots,
      };
    });
  }, []);

  const loadDay = async (iso) => {
    setSelected(iso);
    const d = await (memberMode ? fetchMemberJournalDay : fetchJournalDay)(iso);
    applyDayPayload(iso, d);
  };

  const syncBrokerJournal = async () => {
    if (memberMode || syncing || walkthroughMode) return;
    setSyncing(true);
    setRefreshError("");
    try {
      const synced = await syncJournal();
      if (!synced?.ok || !synced.day || !synced.date) {
        throw new Error("The server did not confirm the broker journal sync");
      }

      const requests = [
        { key: "month", load: () => fetchJournalMonth(year, month) },
        { key: "year", load: () => fetchJournalYear(year) },
      ];
      if (periodFrom && periodTo && periodFrom <= periodTo) {
        requests.push({
          key: "period",
          load: () => fetchJournalPeriod(periodFrom, periodTo, periodIndex),
        });
      }
      const results = await Promise.allSettled(requests.map(({ load }) => load()));
      let failed = false;
      results.forEach((result, index) => {
        if (result.status !== "fulfilled") {
          failed = true;
          return;
        }
        switch (requests[index].key) {
          case "month":
            setData(result.value);
            break;
          case "year":
            setYearData(result.value);
            break;
          case "period":
            setPeriodData(result.value);
            break;
          default:
            break;
        }
      });
      if (selected === synced.date) {
        applyDayPayload(synced.date, synced.day, { preserveNotes: true });
      }
      setLastRefreshedAt(new Date());
      setRefreshError(failed ? "Broker sync completed, but some journal views could not be refreshed." : "");
      if (failed) {
        toast.error("Broker sync completed, but some journal views could not be refreshed.");
      } else if (synced.pnl_frozen) {
        toast.success("Broker positions and charges synced; journal P&L remains EOD-locked");
      } else {
        toast.success("Broker positions and charges synced to the journal");
      }
    } catch (error) {
      const message = error?.response?.data?.detail || error.message || "Could not sync broker data to the journal";
      setRefreshError(message);
      toast.error(message);
    } finally {
      setSyncing(false);
    }
  };

  // Re-read saved snapshots; backend reconciliation does not push updates into this modal.
  useEffect(() => {
    if (!open || archiveView || walkthroughMode) return undefined;
    const intervalMs = Math.max(1000, Number(refreshIntervalMs) || 60_000);
    let cancelled = false;
    let refreshing = false;

    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const requests = [
          {
            key: "month",
            load: () => (memberMode ? fetchMemberJournalMonth : fetchJournalMonth)(year, month),
          },
        ];
        if (periodFrom && periodTo && periodFrom <= periodTo) {
          requests.push({
            key: "period",
            load: () => (memberMode
              ? fetchMemberJournalPeriod(periodFrom, periodTo)
              : fetchJournalPeriod(periodFrom, periodTo, periodIndex)),
          });
        }
        if (tab === "year") {
          requests.push({
            key: "year",
            load: () => (memberMode ? fetchMemberJournalYear : fetchJournalYear)(year),
          });
        }
        if (selected === todayIstYmd()) {
          requests.push({
            key: "day",
            load: () => (memberMode ? fetchMemberJournalDay : fetchJournalDay)(selected),
          });
        }

        const results = await Promise.allSettled(requests.map(({ load }) => load()));
        if (cancelled) return;
        let failed = false;
        results.forEach((result, index) => {
          if (result.status !== "fulfilled") {
            failed = true;
            if (memberMode && result.reason?.response?.status === 403) {
              setMemberUnavailable(true);
            }
            return;
          }
          switch (requests[index].key) {
            case "month":
              setData(result.value);
              break;
            case "period":
              setPeriodData(result.value);
              break;
            case "year":
              setYearData(result.value);
              break;
            case "day":
              applyDayPayload(selected, result.value, { preserveNotes: true });
              break;
            default:
              break;
          }
        });
        setRefreshError(failed ? "Journal refresh failed; showing the last saved figures." : "");
        if (!failed) setLastRefreshedAt(new Date());
      } catch {
        if (!cancelled) setRefreshError("Journal refresh failed; showing the last saved figures.");
      } finally {
        refreshing = false;
      }
    };

    const timer = setInterval(refresh, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    open,
    archiveView,
    walkthroughMode,
    refreshIntervalMs,
    memberMode,
    year,
    month,
    periodFrom,
    periodTo,
    periodIndex,
    tab,
    selected,
    applyDayPayload,
  ]);

  const openDay = async (iso) => {
    if (archiveView) {
      setSelected((current) => current === iso ? null : iso);
      setDayDoc(null);
      return;
    }
    if (selected === iso && dayDoc) {
      setSelected(null);
      setDayDoc(null);
      return;
    }
    try {
      await loadDay(iso);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not open day");
    }
  };

  const shiftJournalDay = async (dir) => {
    if (!selected) return;
    const next = dir < 0 ? previousTradingDayIST(selected) : nextTradingDayIST(selected);
    if (!next || next === selected) return;
    const [y, m] = next.split("-").map(Number);
    if (y !== year || m !== month) {
      selectCalendarMonth(y, m);
      await loadMonth(y, m);
    }
    await loadDay(next);
  };

  const save = async (override = null) => {
    const doc = resolveJournalSaveDoc(override, dayDoc);
    const payload = journalSavePayload(doc);
    if (!payload) return;
    setSaving(true);
    try {
      await (memberMode ? saveMemberJournalDay : saveJournalDay)(payload.day, payload.body);
      toast.success("Journal saved");
      await Promise.all([loadMonth(year, month), loadYear(year)]);
      try {
        await loadDay(payload.day);
      } catch {
        /* keep the editor as saved locally */
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const onFiles = async (files) => {
    if (!dayDoc?.date) return;
    for (const file of Array.from(files || []).slice(0, 4)) {
      if (!file.type.startsWith("image/")) continue;
      const dataUrl = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      try {
        const addScreenshot = memberMode ? addMemberJournalScreenshot : addJournalScreenshot;
        const fetchDay = memberMode ? fetchMemberJournalDay : fetchJournalDay;
        const meta = await addScreenshot(dayDoc.date, {
          name: file.name,
          mime: file.type,
          data: dataUrl,
        });
        const d = await fetchDay(dayDoc.date);
        setDayDoc((prev) => ({ ...prev, screenshots: d.screenshots || [...(prev.screenshots || []), meta] }));
      } catch (e) {
        toast.error(e?.response?.data?.detail || "Image rejected (keep under ~450KB)");
      }
    }
  };

  const removeShot = async (id) => {
    const removeScreenshot = memberMode ? deleteMemberJournalScreenshot : deleteJournalScreenshot;
    await removeScreenshot(dayDoc.date, id);
    setDayDoc((prev) => ({
      ...prev,
      screenshots: (prev.screenshots || []).filter((s) => s.id !== id),
    }));
  };

  const toggleTag = (t) => {
    setDayDoc((prev) => {
      const cur = new Set(prev.tags || []);
      if (cur.has(t)) cur.delete(t);
      else cur.add(t);
      return { ...prev, tags: Array.from(cur) };
    });
  };

  const monthLabel = new Date(year, month - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
  const today = archiveView ? null : data?.today;
  const avgWin = Number(stats.avg_win) || 0;
  const avgLoss = Math.abs(Number(stats.avg_loss) || 0);
  const barTotal = avgWin + avgLoss || 1;
  const heat = useMemo(
    () => overlayMonthOnYearHeat(yearData?.heatmap, archiveView ? null : data, year, month),
    [yearData, data, year, month, archiveView],
  );
  const heatMax = Math.max(1, ...(heat?.month_nets || []).map((v) => Math.abs(v)));
  const yearStats = useMemo(() => {
    const s = yearData?.stats;
    if (s && (Number(s.trading_days) || 0) > 0) return s;
    const nets = heat?.month_nets || [];
    const net = nets.reduce((a, b) => a + (Number(b) || 0), 0);
    const days = (heat?.months || []).reduce((a, m) => a + (Number(m.trading_days) || 0), 0);
    if (days) return { ...(s || {}), net_pnl: net, trading_days: days };
    return s || {};
  }, [yearData, heat]);
  const focused = !!(selected && dayDoc && tab === "calendar");
  const periodStats = periodData?.stats || {};
  const periodChips = memberMode ? ["ALL"] : ["ALL", ...(periodData?.indices || [])];
  useEffect(() => {
    if (memberMode || periodIndex === "ALL" || !Array.isArray(periodData?.indices)) return;
    if (!periodData.indices.includes(periodIndex)) setPeriodIndex("ALL");
  }, [memberMode, periodData, periodIndex]);
  const selectedArchiveDay = archiveView ? localArchive?.byDate?.[selected] : null;
  // Uploaded cycle records remain in this tab's React state and never enter journal APIs.
  const importArchive = (archive) => {
    setLocalArchive(archive);
    setArchiveView(true);
    const firstArchiveDate = archive.fromDate || `${archive.month}-01`;
    setYear(Number(firstArchiveDate.slice(0, 4)));
    setMonth(Number(firstArchiveDate.slice(5, 7)));
    setTab("calendar");
    setSelected(null);
    setDayDoc(null);
  };
  const clearLocalArchive = () => {
    setLocalArchive(null);
    setArchiveView(false);
    setSelected(null);
    setDayDoc(null);
  };

  if (memberUnavailable) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pro journal unavailable</DialogTitle>
            <DialogDescription>
              A Pro subscription with journal access is required to view or save this private journal.
            </DialogDescription>
          </DialogHeader>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="text-left text-sm font-semibold text-emerald-700 hover:underline"
          >
            Account settings
          </button>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="z-[90] w-[min(98vw,80rem)] max-w-[80rem] h-[min(96dvh,calc(100dvh-0.5rem))] max-h-[min(96dvh,calc(100dvh-0.5rem))] overflow-hidden flex flex-col p-0 gap-0 max-lg:left-0 max-lg:top-0 max-lg:translate-x-0 max-lg:translate-y-0 max-lg:w-full max-lg:max-w-none max-lg:h-[100dvh] max-lg:max-h-[100dvh] max-lg:rounded-none sm:rounded-2xl lg:rounded-2xl border-slate-200"
        data-testid="trade-journal-modal"
      >
        <div className="px-4 sm:px-5 pt-4 pb-3 pr-12 border-b border-emerald-100 bg-[linear-gradient(135deg,#ecfdf5_0%,#fff_45%,#f8fafc_100%)] shrink-0">
          <DialogHeader className="text-left space-y-1.5">
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
                <BookOpen className="w-4 h-4" />
              </span>
              Trade journal
              {!memberMode ? <AdminDialogNavigation /> : null}
            </DialogTitle>
            <DialogDescription className="text-slate-600">
              {walkthroughMode ? (
                <span className="mb-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">
                  Fictional walkthrough data · not live
                </span>
              ) : null}
              <span className="hidden sm:inline">
                {walkthroughMode
                  ? "Explore a fictional journal with sample entries, calendar totals, and notes. Walkthrough changes stay in this browser session."
                  : memberMode
                  ? "Your private daily P&L summary is captured from your Positions refresh. Notes and screenshots are saved to your member journal; detailed trade cycles are only retained when enabled by the administrator."
                  : "Daily booked P&L (full exits and partial closes) is stored from the last Positions auto-refresh and frozen at session close. Brokerage lives in our database — not in the broker feed."}
              </span>
              <span className="sm:hidden text-[12px]">
                {walkthroughMode
                  ? "Fictional sample journal · not live"
                  : memberMode
                    ? "Your booked P&L · tap a day to journal"
                    : "Booked P&L (exits + partials) · tap a day to journal"}
              </span>
            </DialogDescription>
          </DialogHeader>
          {!walkthroughMode ? (
            <div className="mt-1 flex items-center justify-between gap-2">
              <div
                  className={`min-w-0 text-[10px] ${refreshError ? "text-rose-700" : "text-slate-500"}`}
                  role="status"
                  aria-live="polite"
                  data-testid="journal-refresh-status"
              >
                  {refreshError || (lastRefreshedAt
                    ? `Journal refreshed ${lastRefreshedAt.toLocaleTimeString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        hour: "numeric",
                        minute: "2-digit",
                        second: "2-digit",
                      })} IST`
                    : "Loading saved journal data…")}
              </div>
              {!memberMode ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 shrink-0 rounded-full px-2.5 text-[10px]"
                    data-testid="journal-sync"
                    onClick={syncBrokerJournal}
                    disabled={syncing}
                    aria-label={syncing ? "Syncing broker data to journal" : "Sync broker data to journal"}
                  >
                    <RefreshCw className={`mr-1 h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
                    {syncing ? "Syncing…" : "Sync now"}
                  </Button>
              ) : null}
            </div>
          ) : null}
          <div className="mt-3 flex gap-1 rounded-full bg-white border border-slate-200 p-0.5 w-fit shadow-sm">
            <button
              type="button"
              onClick={() => setTab("calendar")}
              className={`h-8 px-3 rounded-full text-[12px] font-semibold ${tab === "calendar" ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
            >
              Calendar
            </button>
            <button
              type="button"
              onClick={() => { setArchiveView(false); setTab("year"); }}
              className={`h-8 px-3 rounded-full text-[12px] font-semibold ${tab === "year" ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
              data-testid="journal-year-tab"
            >
              Year heatmap
            </button>
          </div>
        </div>

        <div className="px-3 sm:px-5 py-3 lg:py-2 space-y-3 flex-1 min-h-0 overflow-y-auto max-lg:pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          {!memberMode && !walkthroughMode ? <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-800">
                Save my trade cycles
                <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] ${tradeCycleSaving ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                  {tradeCycleSettingLoading ? "Loading" : tradeCycleSaving ? "On" : "Off"}
                </span>
              </div>
              <p className="mt-0.5 text-[10px] leading-snug text-slate-500">
                Off stops saving your admin cycle history. Existing cycles and daily Journal P&amp;L stay; guest history is unchanged.
              </p>
              {tradeCycleSettingError ? (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-rose-700" role="alert">
                  <span>{tradeCycleSettingError}</span>
                  {tradeCycleSaving === null ? (
                    <button
                      type="button"
                      className="font-semibold underline underline-offset-2"
                      onClick={() => setTradeCycleSettingRetry((retry) => retry + 1)}
                    >
                      Retry
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Save my trade cycles"
              aria-checked={tradeCycleSaving === true}
              disabled={tradeCycleSaving === null || tradeCycleSettingLoading || tradeCycleSettingSaving}
              onClick={toggleTradeCycleSaving}
              data-testid="journal-trade-cycle-saving"
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-50 ${tradeCycleSaving ? "bg-emerald-600" : "bg-slate-300"}`}
            >
              <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${tradeCycleSaving ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div> : null}
          {!focused && (
            <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm space-y-2" data-testid="journal-period-panel">
              <div className="grid grid-cols-1 gap-2 min-w-0 sm:flex sm:flex-wrap sm:items-end">
            {!archiveView && (
            <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0 sm:contents">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 min-w-0 block">
                  From
                  <input
                    type="date"
                    value={periodFrom}
                    onChange={(e) => {
                      setPeriodData(null);
                      setPeriodFrom(e.target.value);
                    }}
                    className="mt-0.5 block h-11 sm:h-8 w-full min-w-0 max-w-full rounded-lg sm:rounded-md border border-slate-200 bg-white px-3 sm:px-2 text-base sm:text-[13px] font-medium text-slate-800"
                    data-testid="journal-period-from"
                  />
                </label>
                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 min-w-0 block">
                  To
                  <input
                    type="date"
                    value={periodTo}
                    onChange={(e) => {
                      setPeriodData(null);
                      setPeriodTo(e.target.value);
                    }}
                    className="mt-0.5 block h-11 sm:h-8 w-full min-w-0 max-w-full rounded-lg sm:rounded-md border border-slate-200 bg-white px-3 sm:px-2 text-base sm:text-[13px] font-medium text-slate-800"
                    data-testid="journal-period-to"
                  />
                </label>
                </div>
                <div className="flex flex-wrap gap-1 min-w-0">
                  {periodChips.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPeriodIndex(id)}
                      data-testid={`journal-period-index-${id}`}
                      className={`h-8 px-2.5 rounded-full text-[11px] font-semibold border ${
                        periodIndex === id ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-600 border-slate-200"
                      }`}
                    >
                      {id === "ALL" ? "All instruments" : (INDEX_SHORT[id] || id)}
                    </button>
                  ))}
                </div>
                {periodLoading ? <span className="text-[11px] text-slate-400">Updating…</span> : null}
                {!memberMode ? <DownloadTradesButton compact from={periodFrom} to={periodTo} index={periodIndex} /> : null}
                </>
                )}
                {!memberMode ? <TradeCycleArchiveButton onArchiveLoaded={importArchive} /> : null}
              </div>
              {!archiveView && (
              <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Booked profit</div>
                  <div className={`text-[15px] sm:text-lg font-bold font-mono-data leading-tight ${Number(periodStats.booked_pnl) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    {privacy ? "••••" : <Money v={periodStats.booked_pnl} />}
                  </div>
                  {periodStats.booked_pct != null ? (
                    <div className={`text-[11px] font-semibold font-mono-data mt-0.5 ${Number(periodStats.booked_pct) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                      {privacy ? "··" : fmtBookedPct(periodStats.booked_pct, { signed: true })}{memberMode ? " of wallet · charges excluded" : " of wallet after charges"}
                    </div>
                  ) : (
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {periodStats.charges_are_all_indices
                        ? "Instrument % after charges unavailable: charges apply to the whole book"
                        : "% after we store a wallet snapshot"}
                    </div>
                  )}
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">{memberMode ? "Broker charges" : "Charges & taxes"}</div>
                  <div className="text-[15px] sm:text-lg font-bold font-mono-data text-slate-800 leading-tight">
                    {memberMode ? "Not included" : privacy ? "••••" : <Money v={periodStats.charges_total} signed={false} />}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {memberMode ? "Member summaries store booked P&L only" : periodStats.charges_are_all_indices ? "Broker charges are for the whole book, not this index" : "Brokerage + taxes on stored days"}
                  </div>
                </div>
                <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Win %</div>
                  <div className="text-[15px] sm:text-lg font-bold font-mono-data text-slate-900 leading-tight">
                    {periodStats.trade_counts_available === false ? "—" : `${Number(periodStats.win_rate || 0).toFixed(2)}%`}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {periodStats.trade_counts_available === false
                      ? "Trade counts unavailable for aggregate-only records"
                      : `${periodStats.win_trades || 0} wins · ${periodStats.loss_trades || 0} losses`}
                  </div>
                </div>
                <div className="rounded-xl border border-violet-100 bg-violet-50/50 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">{memberMode ? "Booked days" : "After charges"}</div>
                  <div className={`text-[15px] sm:text-lg font-bold font-mono-data leading-tight ${Number(periodStats.booked_after_charges) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    {memberMode ? (periodStats.trading_days || 0) : privacy ? "••••" : (periodStats.booked_after_charges == null ? "—" : <Money v={periodStats.booked_after_charges} />)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {memberMode
                      ? "Charges excluded from P&L"
                      : periodStats.charges_are_all_indices
                        ? "Whole-book charges cannot be allocated by instrument"
                        : `${periodStats.trading_days || 0} booked days`}
                  </div>
                </div>
              </div>
              {periodIndex === "ALL" && periodStats.by_index && Object.keys(periodStats.by_index).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(periodStats.by_index).map(([idx, v]) => (
                    <span key={idx} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                      {INDEX_SHORT[idx] || idx}
                      <span className={`font-mono-data ${Number(v) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{privacy ? "••••" : <Money v={v} />}</span>
                    </span>
                  ))}
                </div>
              )}
              </>
              )}
              {/* Hidden for now: withdrawal/deposit feed is not available.
                  The estimate logic remains available if a broker ledger becomes available. */}
            </div>
          )}
          {tab === "calendar" && (
            <>
              {archiveView && !focused && (
                <div className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between" data-testid="journal-local-archive-banner">
                  <div>
                    <div className="font-semibold">Viewing uploaded trade-cycle P&amp;L · {localArchive?.name}</div>
                    <div className="mt-0.5">Browser-tab memory only; not uploaded or saved. Refreshing or closing this tab clears it. These cycle totals are separate from the saved daily journal P&amp;L.</div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-full border-amber-400 bg-white text-amber-900"
                      onClick={() => setArchiveView(false)}
                      data-testid="journal-show-saved"
                    >
                      Show saved journal
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 rounded-full bg-rose-700 text-white hover:bg-rose-800"
                      onClick={clearLocalArchive}
                      data-testid="journal-clear-local-archive"
                    >
                      Clear local archive
                    </Button>
                  </div>
                </div>
              )}
              {!focused && (
              <>
              <div className="lg:hidden rounded-xl border border-emerald-200 bg-white px-3 py-2 flex items-center justify-between gap-2 shadow-sm min-w-0">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">{archiveView ? "Local cycle P&L" : "Month booked"}</div>
                  <div className={`text-lg font-bold font-mono-data leading-tight ${Number(stats.net_pnl) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    {privacy ? "••••" : <Money v={stats.net_pnl} />}
                    {stats.booked_pct != null ? (
                      <span className="ml-1 text-[13px]">{privacy ? "" : fmtBookedPct(stats.booked_pct)}</span>
                    ) : null}
                  </div>
                </div>
                <div className="text-right text-[11px] text-slate-600 leading-snug">
                  <div>{stats.trading_days || 0} days · {stats.trade_win_rate ?? 0}% trades</div>
                  <div>{stats.win_rate ?? 0}% day wins · PF {stats.profit_factor ?? "—"}</div>
                </div>
              </div>
              <div className="hidden lg:grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white px-3 py-2.5 flex items-center gap-3 shadow-sm">
                  <Gauge pct={stats.trade_win_rate} />
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-600 font-semibold">{archiveView ? "Cycle win %" : "Trade win %"}</div>
                    <div className="text-lg font-semibold font-mono-data text-slate-900">{stats.trade_win_rate ?? 0}%</div>
                    <div className="text-[10px] text-slate-600">
                      {stats.trade_wins || 0} booked wins · {stats.trade_losses || 0} losses
                    </div>
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
                  <div className="text-[10px] uppercase tracking-wide text-slate-600 font-semibold">Avg win / loss</div>
                  <div className="text-lg font-semibold font-mono-data text-slate-900">{stats.avg_win_loss_ratio ?? "—"}</div>
                  <div className="mt-1.5 h-2 rounded-full overflow-hidden flex bg-slate-100">
                    <div className="bg-emerald-500" style={{ width: `${(100 * avgWin) / barTotal}%` }} />
                    <div className="bg-rose-400" style={{ width: `${(100 * avgLoss) / barTotal}%` }} />
                  </div>
                  <div className="flex justify-between text-[10px] mt-1 font-semibold">
                    <span className="text-emerald-800">{privacy ? "••••" : <Money v={avgWin} />}</span>
                    <span className="text-rose-700">{privacy ? "••••" : <Money v={-avgLoss} />}</span>
                  </div>
                </div>
                <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white px-3 py-2.5 flex items-center gap-3 shadow-sm">
                  <Gauge pct={stats.win_rate} />
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-600 font-semibold">{archiveView ? "Archive day win %" : "Day win %"}</div>
                    <div className="text-lg font-semibold font-mono-data text-slate-900">{stats.win_rate ?? 0}%</div>
                    <div className="text-[10px] text-slate-600 flex items-center gap-1">
                      <Trophy className="w-3 h-3 text-amber-600" />
                      Desk {stats.desk_score ?? "—"} · PF {stats.profit_factor ?? "—"}
                    </div>
                  </div>
                </div>
              </div>
              </>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" className="h-8 w-8 p-0" onClick={() => shiftMonth(-1)} data-testid="journal-prev-month">
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <div className="text-sm sm:text-base font-semibold min-w-0 flex-1 sm:flex-none sm:min-w-[10rem] text-center text-slate-900" data-testid="journal-month-label">{monthLabel}</div>
                <Button size="sm" variant="outline" className="h-8 w-8 p-0" onClick={() => shiftMonth(1)} data-testid="journal-next-month">
                  <ChevronRight className="w-4 h-4" />
                </Button>
                <Button size="sm" variant="outline" className="h-8 rounded-full text-[11px]" onClick={goThisMonth}>
                  This month
                </Button>
                <div className="flex-1" />
                {!focused && (
                <div className="hidden lg:flex items-center gap-2 text-sm">
                  <span className="text-[11px] uppercase tracking-wide text-slate-600 font-semibold">Monthly stats</span>
                  <span className={`font-semibold font-mono-data ${Number(stats.net_pnl) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    {privacy ? "••••" : <Money v={stats.net_pnl} />}
                  </span>
                  {stats.booked_pct != null ? (
                    <span className={`text-[12px] font-semibold font-mono-data ${Number(stats.booked_pct) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                      {privacy ? "··" : fmtBookedPct(stats.booked_pct, { signed: true })}
                    </span>
                  ) : null}
                  <span className="text-[12px] text-slate-500">{stats.trading_days || 0} days</span>
                  {stats.funds_base ? (
                    <span className="text-[11px] text-slate-400 font-mono-data" title={memberMode ? "Booked P&L ÷ wallet; charges are not included." : "Month % is booked after charges ÷ this month’s wallet (opening cash + collateral), not SPAN"}>
                      wallet {privacy ? "••••" : fmtInr(stats.funds_base, 0)}
                    </span>
                  ) : null}
                </div>
                )}
              </div>

              <AnimatePresence mode="wait">
              {!focused && (
              <motion.div
                key="journal-cal"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.22 }}
                className="flex gap-2 min-w-0"
              >
              <div className="min-w-0 flex-1">
                  <div className="grid grid-cols-7 gap-0.5 lg:gap-2 text-[10px] lg:text-[12px] uppercase tracking-wide text-slate-500 font-semibold mb-1">
                    {WEEKDAYS.map((d, i) => (
                      <div key={d} className="text-center">
                        <span className="lg:hidden">{WEEKDAYS_SHORT[i]}</span>
                        <span className="hidden lg:inline">{d}</span>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-0.5 lg:gap-2" data-testid="journal-calendar">
                    {cells.map((c, i) => {
                      if (!c) return <div key={`e-${i}`} />;
                      const doc = byDate.get(c.iso);
                      const pnl = cellPnl(doc);
                      const pct = cellPct(doc);
                      const traded = isTraded(doc);
                      const isToday = c.iso === today;
                      const isSel = c.iso === selected;
                      const session = isJournalSessionDayIST(c.iso);
                      const special = isSpecialSessionIST(c.iso) && session;
                      const holiday = isHoliday(c.iso);
                      const muhuratDay = Boolean(holiday && holiday.session === "muhurat");
                      const closedHoliday = Boolean(holiday && !muhuratDay);
                      const showBook = traded && session;
                      const tone = showBook ? cellClasses(pnl, true, maxAbs) : (special || muhuratDay)
                        ? { box: "bg-violet-50 border-violet-300 text-violet-900", amt: "text-violet-900", invert: false }
                        : closedHoliday
                        ? { box: "bg-amber-50 border-amber-300 text-amber-900", amt: "text-amber-900", invert: false }
                        : !session
                          ? { box: "bg-slate-50 border-slate-200 text-slate-400", amt: "text-slate-400", invert: false, weekend: true }
                          : { box: "bg-white border-slate-200 text-slate-600", amt: "text-slate-400", invert: false };
                      const decided = (doc?.win_trades || 0) + (doc?.loss_trades || 0);
                      const wr = decided > 0 ? `${Math.round((100 * (doc.win_trades || 0)) / decided)}%` : null;
                      const hasNote = !!(doc?.went_well || doc?.went_wrong || doc?.notes);
                      const exits = Number(doc?.exited_count || 0)
                        + (memberMode ? Number(doc?.partial_count || 0) : 0);
                      return (
                        <button
                          key={c.iso}
                          type="button"
                          onClick={() => openDay(c.iso)}
                          data-testid={`journal-cell-${c.iso}`}
                          className={`rounded-md lg:rounded-3xl border p-1 lg:p-2.5 min-h-[52px] lg:min-h-[118px] text-left transition-all lg:hover:shadow-lg lg:hover:-translate-y-0.5 ${tone.box} ${
                            isSel ? "ring-2 ring-emerald-500 shadow-md" : "lg:shadow-sm"
                          }`}
                        >
                          <div className={`flex justify-between items-start ${tone.invert ? "text-white/80" : "text-slate-600"}`}>
                            <span className={`font-semibold text-[11px] lg:text-[15px] leading-none ${tone.invert ? "text-white" : "text-slate-800"}`}>{c.day}</span>
                            <span className="flex items-center gap-0.5">
                              {isToday ? <span className="h-1.5 w-1.5 lg:h-2 lg:w-2 rounded-full bg-sky-500" title="Today" /> : null}
                              <span className="hidden lg:flex items-center gap-0.5">
                                {hasNote ? <FileText className="w-3 h-3" /> : null}
                                {doc?.screenshot_count > 0 ? <span title="Has screenshot">🖼</span> : null}
                                {doc?.eod_locked && session ? <span title="Locked after last Positions refresh" className="text-[8px] font-bold">EOD</span> : null}
                              </span>
                            </span>
                          </div>
                          <div className="lg:hidden mt-1 min-w-0">
                            {showBook ? (
                              <>
                              <div className={`text-[11px] font-bold font-mono-data leading-tight truncate ${tone.amt}`}>
                                {privacy ? "··" : compactPnl(pnl)}
                              </div>
                              {pct != null ? (
                                <div className={`text-[9px] font-semibold font-mono-data leading-tight ${tone.amt}`}>
                                  {privacy ? "··" : fmtBookedPct(pct)}
                                </div>
                              ) : null}
                              </>
                            ) : special || muhuratDay ? (
                              <div className="text-[9px] leading-tight text-violet-800 truncate" title={holidayShortName(holiday, "Muhurat")}>Muh.</div>
                            ) : closedHoliday ? (
                              <div className="text-[9px] leading-tight text-amber-800 truncate" title={holidayShortName(holiday)}>
                                {holidayCellLabel(holiday)}
                              </div>
                            ) : !session ? (
                              <div className="text-[9px] text-slate-400">—</div>
                            ) : (
                              <div className="h-3" />
                            )}
                          </div>
                          <div className="hidden lg:block">
                          {showBook ? (
                            <>
                              <div className={`mt-2 text-[17px] font-bold font-mono-data leading-tight ${tone.amt}`}>
                                {privacy ? "••••" : exactPnl(pnl)}
                              </div>
                              <div className={`text-[10px] font-semibold uppercase tracking-wide mt-0.5 ${tone.invert ? "text-white/75" : "text-slate-500"}`}>
                                Booked
                              </div>
                              {pct != null ? (
                                <div className={`text-[13px] font-bold font-mono-data leading-tight ${tone.amt}`} title={memberMode ? `Booked P&L ÷ wallet ${doc.funds_base ? fmtInr(doc.funds_base, 0) : "(not recorded)"}; charges excluded` : doc.funds_base ? `after charges, of wallet ${fmtInr(doc.funds_base, 0)}` : "after charges ÷ wallet (not SPAN)"}>
                                  {privacy ? "····" : fmtBookedPct(pct, { signed: true })}
                                </div>
                              ) : null}
                              {doc.charges_total > 0 && !privacy ? (
                                <div className={`text-[10px] mt-0.5 ${tone.invert ? "text-white/80" : "text-slate-500"}`}>
                                  after charges {exactPnl(doc.booked_after_charges ?? (pnl - Number(doc.charges_total || 0)))}
                                </div>
                              ) : null}
                              <div className={`text-[12px] mt-0.5 ${tone.invert ? "text-white/80" : "text-slate-500"}`}>
                                {exits} exit{exits === 1 ? "" : "s"}
                              </div>
                              {wr ? (
                                <div className={`text-[10px] font-semibold ${tone.invert ? "text-white/90" : "text-slate-600"}`}>{wr}</div>
                              ) : null}
                            </>
                          ) : special || muhuratDay ? (
                            <div className="text-[12px] text-violet-800 mt-3 leading-tight font-medium" title={holidayShortName(holiday, "Muhurat")}>
                              {session ? "Muhurat" : "Muhurat · weekend"}
                              <div className="text-[11px] font-normal mt-0.5">
                                {holidayShortName(holiday, "Special session")}
                              </div>
                            </div>
                          ) : closedHoliday ? (
                            <div className="text-[12px] text-amber-800 mt-3 leading-tight font-medium" title={holidayShortName(holiday)}>
                              Holiday
                              <div className="text-[11px] font-normal mt-0.5">{holidayShortName(holiday)}</div>
                            </div>
                          ) : !session ? (
                            <div className="text-[12px] text-slate-500 mt-3 font-medium">Market closed</div>
                          ) : (
                            <div className="mt-6" />
                          )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <div
                    className="lg:hidden mt-2 grid gap-1"
                    style={{ gridTemplateColumns: `repeat(${Math.max(weeks.length, 1)}, minmax(0, 1fr))` }}
                    data-testid="journal-weekly-recap-mobile"
                  >
                    {weeks.map((w, wi) => (
                      <div key={w.label} className="rounded-lg border border-slate-200 bg-white px-1 py-1.5 text-center">
                        <div className="text-[8px] uppercase tracking-wide text-slate-400 font-semibold">W{wi + 1}</div>
                        <div className={`text-[10px] font-bold font-mono-data leading-tight truncate ${w.booked ? (w.pnl >= 0 ? "text-emerald-700" : "text-rose-700") : "text-slate-300"}`}>
                          {privacy ? "··" : (w.booked ? compactPnl(w.pnl) : "—")}
                        </div>
                        {w.booked && w.booked_pct != null ? (
                          <div className={`text-[8px] font-semibold font-mono-data ${w.pnl >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                            {privacy ? "··" : fmtBookedPct(w.booked_pct)}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="hidden lg:flex w-[10.5rem] shrink-0 flex-col gap-2" data-testid="journal-weekly-recap">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold px-0.5">Weekly recap</div>
                  {weeks.map((w) => (
                    <div key={w.label} className="flex-1 min-h-[5rem] rounded-3xl border border-slate-200 bg-white px-2.5 py-2.5 shadow-sm flex flex-col">
                      <div className="text-[10px] font-semibold text-slate-700">{w.label}</div>
                      <div className={`text-[15px] font-bold font-mono-data leading-tight ${w.pnl >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                        {privacy ? "••••" : exactPnl(w.pnl)}
                      </div>
                      {w.booked_pct != null ? (
                        <div className={`text-[12px] font-bold font-mono-data ${w.pnl >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          {privacy ? "····" : fmtBookedPct(w.booked_pct, { signed: true })}
                        </div>
                      ) : null}
                      {w.funds_base ? (
                        <div className="text-[9px] text-slate-500 font-mono-data leading-tight" title="First session wallet this week (opening cash + collateral)">
                          wallet {privacy ? "••••" : fmtInr(w.funds_base, 0)}
                        </div>
                      ) : null}
                      {w.inferred_withdrawn >= 1000 ? (
                        <div className="text-[9px] text-amber-800 leading-tight" title="The broker has no withdrawal API. Estimated from wallet change vs prior close (includes overnight MTM).">
                          est. out {privacy ? "••••" : fmtInr(w.inferred_withdrawn, 0)}
                        </div>
                      ) : null}
                      {w.inferred_deposited >= 1000 ? (
                        <div className="text-[9px] text-sky-800 leading-tight" title="The broker has no deposit API. Estimated from wallet change vs prior close.">
                          est. in {privacy ? "••••" : fmtInr(w.inferred_deposited, 0)}
                        </div>
                      ) : null}
                      <div className="mt-auto">
                        <span className="inline-flex items-center rounded-full bg-slate-100 text-slate-600 text-[10px] font-medium px-1.5 py-0.5">
                          {w.tradingDays} day{w.tradingDays === 1 ? "" : "s"}
                        </span>
                      </div>
                      {w.holidays?.length ? (
                        <div className="text-[9px] text-amber-700 leading-tight mt-0.5" title={w.holidays.map((h) => holidayShortName(h)).join(", ")}>
                          Holiday · {w.holidays.map((h) => holidayShortName(h)).join(", ")}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </motion.div>
              )}
              </AnimatePresence>
              {archiveView && selectedArchiveDay ? (
                <section className="rounded-2xl border border-amber-200 bg-white p-3 shadow-sm" data-testid="journal-local-archive-day">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        {new Date(`${selectedArchiveDay.date}T12:00:00`).toLocaleDateString("en-IN", {
                          weekday: "short", day: "numeric", month: "short", year: "numeric",
                        })} · {selectedArchiveDay.cycles.length} closed cycle{selectedArchiveDay.cycles.length === 1 ? "" : "s"}
                      </h3>
                      <p className="text-[10px] text-slate-500">Cycle-ledger total from the uploaded archive; not the saved journal snapshot.</p>
                    </div>
                    <div className={`font-mono-data text-base font-bold ${selectedArchiveDay.booked_pnl >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                      {privacy ? "••••" : exactPnl(selectedArchiveDay.booked_pnl)}
                    </div>
                  </div>
                  <div className="space-y-2">
                    {selectedArchiveDay.cycles.map((cycle, index) => {
                      const pnl = Number(cycle.booked_pnl ?? cycle.realised) || 0;
                      const identity = cycle.cycle_id || `${cycle.tradingsymbol || "cycle"}-${index}`;
                      return (
                        <article key={identity} className="rounded-lg border border-slate-200 p-2.5" data-testid="journal-local-archive-cycle">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="break-words text-xs font-semibold text-slate-900">
                                {cycle.display_name || cycle.tradingsymbol || "Trade cycle"}
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-600">
                                {[cycle.index, cycle.side, cycle.direction, `qty ${cycle.closed_quantity ?? "—"}`].filter(Boolean).join(" · ")}
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-500">
                                Entry {cycle.entry_time_ist || cycle.entry_date || "—"} · Exit {cycle.exit_time_ist || cycle.exit_date || "—"}
                              </div>
                            </div>
                            <div className={`shrink-0 font-mono-data text-xs font-bold ${pnl >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                              {privacy ? "••••" : exactPnl(pnl)}
                            </div>
                          </div>
                          <details className="mt-2 text-[10px]">
                            <summary className="cursor-pointer font-semibold text-emerald-800">View full archived record</summary>
                            <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-slate-50 p-2 text-[9px] text-slate-700">
                              {privacy ? "Hidden while privacy mode is enabled." : JSON.stringify(cycle, null, 2)}
                            </pre>
                          </details>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ) : null}
              {loading && !focused && <div className="text-xs text-slate-600">Loading calendar…</div>}
              {!focused && !archiveView && (
                <p className="text-[10px] text-slate-500 leading-snug">
                  {memberMode
                    ? <>Day % = booked P&amp;L ÷ the recorded <b>wallet</b>; charges are not included in member summaries. Weekly/monthly % use the first stored wallet of that week/month.</>
                    : <>Day % = booked P&amp;L <b>after charges</b> ÷ that morning’s <b>wallet</b> (opening cash + collateral). Not leftover margin, not SPAN on hedges, not leveraged notional. Weekly/monthly % use the first stored wallet of that week/month. The broker does not publish withdrawals — estimated in/out is the gap vs the prior close.</>}
                </p>
              )}
            </>
          )}

          {tab === "year" && (
            <div className="space-y-3" data-testid="journal-year-heatmap">
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" className="h-8 w-8 p-0" onClick={() => setYear((y) => y - 1)}>
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <div className="text-base font-semibold">{year}</div>
                <Button size="sm" variant="outline" className="h-8 w-8 p-0" onClick={() => setYear((y) => y + 1)}>
                  <ChevronRight className="w-4 h-4" />
                </Button>
                <div className="flex-1" />
                <span className={`font-semibold font-mono-data ${Number(yearStats?.net_pnl) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                  {privacy ? "••••" : <Money v={yearStats?.net_pnl} />}
                </span>
                <span className="text-[12px] text-slate-500">{yearStats?.trading_days || 0} days</span>
              </div>
              <div className="lg:hidden space-y-1.5" data-testid="journal-year-heatmap-mobile">
                {MONTH_SHORT.map((m, i) => {
                  const net = Number(heat?.month_nets?.[i] || 0);
                  const days = heat?.months?.[i]?.trading_days || 0;
                  const by = heat?.by_index || {};
                  if (Math.abs(net) < 0.01 && !days) {
                    return (
                      <div key={m} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-[12px] text-slate-400">
                        <span className="font-semibold text-slate-500">{m}</span>
                        <span>—</span>
                      </div>
                    );
                  }
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => { selectCalendarMonth(year, i + 1); setTab("calendar"); }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-left shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-slate-800">{m}</span>
                        <span className={`font-mono-data font-bold text-[13px] ${net >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          {privacy ? "••••" : compactPnl(net)}
                          {heat?.months?.[i]?.booked_pct != null ? (
                            <span className="ml-1 text-[11px]">{privacy ? "" : fmtBookedPct(heat.months[i].booked_pct)}</span>
                          ) : null}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-2 text-[10px] font-mono-data text-slate-500">
                        {(heat?.indices || HEATMAP_IDS).filter((idx) => idx !== "OTHER").map((idx) => {
                          const v = Number(by[idx]?.[i] || 0);
                          if (Math.abs(v) < 0.01) return null;
                          return (
                            <span key={idx} className={v >= 0 ? "text-emerald-700" : "text-rose-700"}>
                              {INDEX_SHORT[idx] || idx} {compactPnl(v)}
                            </span>
                          );
                        })}
                        {Math.abs(Number(heat?.other?.[i] || 0)) >= 0.01 ? (
                          <span className={Number(heat.other[i]) >= 0 ? "text-emerald-700" : "text-rose-700"}>
                            Others {compactPnl(heat.other[i])}
                          </span>
                        ) : null}
                        <span className="text-slate-400">{days}d</span>
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="hidden lg:block overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-[11px] min-w-[40rem]">
                  <thead>
                    <tr className="text-slate-600 bg-slate-50">
                      <th className="text-left p-2 font-medium">Index / instrument</th>
                      {MONTH_SHORT.map((m, i) => (
                        <th key={m} className="p-2 font-medium">
                          <button
                            type="button"
                            className="hover:text-emerald-700 hover:underline"
                            onClick={() => { selectCalendarMonth(year, i + 1); setTab("calendar"); }}
                            title={`Open ${m} on Calendar`}
                          >
                            {m}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(heat?.indices || HEATMAP_IDS).filter((idx) => idx !== "OTHER").map((idx) => (
                      <tr key={idx}>
                        <td className="p-2 font-semibold text-slate-700">{idx}</td>
                        {(heat?.by_index?.[idx] || Array(12).fill(0)).map((v, i) => (
                          <td key={i} className={`p-1.5 text-center font-mono-data font-semibold ${heatCell(v, heatMax)}`}>
                            {Math.abs(Number(v) || 0) < 0.01 ? "—" : (privacy ? "••••" : exactPnl(v))}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {(heat.other || []).some((v) => Math.abs(Number(v) || 0) >= 0.01) ? (
                      <tr data-testid="journal-heatmap-others">
                        <td className="p-2 font-semibold text-slate-500">Others</td>
                        {(heat.other || Array(12).fill(0)).map((v, i) => (
                          <td key={i} className={`p-1.5 text-center font-mono-data font-semibold ${heatCell(v, heatMax)}`}>
                            {Math.abs(Number(v) || 0) < 0.01 ? "—" : (privacy ? "••••" : exactPnl(v))}
                          </td>
                        ))}
                      </tr>
                    ) : null}
                    <tr className="border-t border-slate-100">
                      <td className="p-2 font-semibold">Month</td>
                      {(heat?.month_nets || Array(12).fill(0)).map((v, i) => (
                        <td key={i} className={`p-1.5 text-center font-mono-data font-bold ${heatCell(v, heatMax)}`}>
                          {Math.abs(Number(v) || 0) < 0.01 ? "—" : (privacy ? "••••" : exactPnl(v))}
                          {heat?.months?.[i]?.booked_pct != null && Math.abs(Number(v) || 0) >= 0.01 ? (
                            <div className="text-[10px] font-semibold opacity-90">{privacy ? "" : fmtBookedPct(heat.months[i].booked_pct)}</div>
                          ) : null}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-600">
                Month totals are booked P&amp;L (full exits and partial closes) for each stored day. Open a month on Calendar to journal that book.
              </p>
            </div>
          )}

          {focused && (
            <motion.div
              key="journal-focus"
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 16 }}
              transition={{ duration: 0.24 }}
              className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-start"
              data-testid="journal-day-focus"
            >
              <button
                type="button"
                onClick={() => openDay(selected)}
                data-testid="journal-focus-date"
                className="shrink-0 w-full lg:w-[6.5rem] rounded-2xl border-2 border-emerald-500 bg-emerald-600 text-white px-3 py-3 text-left shadow-md hover:bg-emerald-700"
                title="Click to return to calendar"
              >
                <div className="text-[10px] uppercase tracking-wide text-emerald-100 font-semibold">Selected</div>
                <div className="text-3xl font-bold leading-none mt-1">
                  {Number(String(dayDoc.date).slice(8, 10))}
                </div>
                <div className="text-[11px] mt-1 text-emerald-50">
                  {new Date(`${dayDoc.date}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short" })}
                </div>
                <div className="text-[10px] mt-2 text-emerald-100">Tap to calendar</div>
              </button>
            <div className="rounded-2xl border border-emerald-100 p-4 space-y-3 bg-gradient-to-br from-white via-white to-emerald-50/40 shadow-sm flex-1 min-w-0" data-testid="journal-day-editor">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant="outline" className="h-8 rounded-full text-[11px]" data-testid="journal-prev-day" onClick={() => shiftJournalDay(-1)}>
                    <ChevronLeft className="w-3.5 h-3.5 mr-0.5" /> Previous Day
                  </Button>
                  <div className="text-sm font-semibold">
                    {new Date(`${dayDoc.date}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                  </div>
                  <Button type="button" size="sm" variant="outline" className="h-8 rounded-full text-[11px]" data-testid="journal-next-day" onClick={() => shiftJournalDay(1)}>
                    Next Day <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                  </Button>
                </div>
                <div className="min-w-0 text-right">
                  <div className={`text-[18px] md:text-[22px] font-bold font-mono-data leading-tight ${Number(dayDoc.booked_pnl ?? dayDoc.pnl_exited) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    Booked {privacy ? "••••" : <Money v={dayDoc.booked_pnl ?? dayDoc.pnl_exited} signed={false} />}
                    {(() => {
                      const p = dayDoc.booked_pct != null ? Number(dayDoc.booked_pct) : bookedPct(madeAfterCharges(dayDoc), dayDoc.funds_base);
                      if (p == null) return null;
                      return (
                        <span className="ml-2" data-testid="journal-day-booked-pct">
                          {privacy ? "····" : fmtBookedPct(p, { signed: true })}
                        </span>
                      );
                    })()}
                    {dayDoc.eod_locked ? <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider text-violet-600">Locked 15:46</span> : <span className="ml-2 text-[10px] font-medium text-slate-400">Live until 15:46 IST</span>}
                  </div>
                  {dayDoc.funds_base ? (
                    <div className="text-[11px] text-slate-500 mt-0.5 font-mono-data">
                      of wallet {privacy ? "••••" : fmtInr(dayDoc.funds_base, 0)} (opening cash + collateral — not SPAN / hedges)
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400 mt-0.5">Wallet % appears after the next Positions snapshot today.</div>
                  )}
                  {Math.abs(Number(dayDoc.inferred_cashflow) || 0) >= 1000 ? (
                    <div className="text-[11px] text-amber-800 mt-0.5" title="The broker provides no withdrawal/deposit ledger. This is wallet vs prior close (overnight MTM included).">
                      Est. {Number(dayDoc.inferred_cashflow) < 0 ? "withdrawn" : "deposited"}{" "}
                      {privacy ? "••••" : fmtInr(Math.abs(Number(dayDoc.inferred_cashflow)), 0)} vs prior close
                    </div>
                  ) : null}
                  <div className="text-[11px] text-slate-500 mt-0.5" data-testid="journal-after-charges">
                    {privacy
                      ? "after charges ••••"
                      : memberMode
                        ? "Broker charges are not included in member summaries"
                      : dayDoc.charges_total != null
                        ? (
                          <>
                            after charges{" "}
                            <Money v={dayDoc.booked_after_charges ?? ((Number(dayDoc.booked_pnl ?? dayDoc.pnl_exited) || 0) - Number(dayDoc.charges_total))} signed={false} />
                          </>
                        )
                        : "charges pending"}
                    {dayDoc.brokerage != null && !privacy ? (
                      <span className="ml-2 text-slate-400">· brokerage <Money v={dayDoc.brokerage} signed={false} /></span>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-[11px] text-slate-500 mr-0.5">Day score</span>
                  <InfoTip title="Day score 1–5" testId="journal-rating-tip">
                    <p>How the session felt as a seller — saved on this date in the journal.</p>
                    <p className="mt-1"><b>1</b> poor process / chased · <b>3</b> okay · <b>5</b> followed the plan cleanly.</p>
                    <p className="mt-1">Tap a number to set it. Save stores notes, tags, and this score in the database.</p>
                  </InfoTip>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`h-8 w-8 rounded-md text-sm font-bold border ${
                        dayDoc.rating === n ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-500"
                      }`}
                      onClick={() => {
                        const next = { ...dayDoc, rating: n };
                        setDayDoc(next);
                        save(next);
                      }}
                      data-testid={`journal-rating-${n}`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
                <Stat label="Booked trades" value={(dayDoc.win_trades + dayDoc.loss_trades) || (dayDoc.exited_count + dayDoc.partial_count) || 0} />
                <Stat label="Winners" value={dayDoc.win_trades} />
                <Stat label="Losers" value={dayDoc.loss_trades} />
                <Stat label="Winrate" value={dayDoc.winrate != null ? `${dayDoc.winrate.toFixed(1)}%` : "—"} />
                {!memberMode ? (
                  <>
                    <Stat label="Brokerage" value={privacy ? "••••" : <Money v={dayDoc.brokerage} signed={false} />} />
                    <Stat label="All charges" value={privacy ? "••••" : <Money v={dayDoc.charges_total} signed={false} />} />
                  </>
                ) : null}
              </div>

              {(dayDoc.legs || []).filter((leg) => leg.exited || leg.partial || Math.abs(Number(leg.realised) || 0) > 0.009).length > 0 && (
                <div className="max-h-28 overflow-auto rounded-md border border-slate-100 text-[11px]">
                  {dayDoc.legs.filter((leg) => leg.exited || leg.partial || Math.abs(Number(leg.realised) || 0) > 0.009).map((leg, i) => (
                    <div key={i} className="flex justify-between gap-2 px-2 py-1 border-b border-slate-50">
                      <span className="truncate">
                        {leg.tradingsymbol}
                        {leg.partial ? " · partial" : ""}
                      </span>
                      <span className={`font-mono-data ${(leg.realised ?? leg.pnl) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                        {privacy ? "••••" : <Money v={leg.realised ?? leg.pnl} />}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-1">
                {tagsCatalog.map((t) => {
                  const on = (dayDoc.tags || []).includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTag(t)}
                      className={`h-7 px-2 rounded-full text-[10px] font-semibold border ${
                        on ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-600 border-slate-200"
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center gap-2 text-[12px] text-slate-600">
                <input
                  type="checkbox"
                  checked={dayDoc.followed_plan === true}
                  onChange={(e) => setDayDoc((p) => ({ ...p, followed_plan: e.target.checked }))}
                />
                Followed the plan (hold / reduce / close)
              </label>

              <div className="grid md:grid-cols-2 gap-2">
                <label className="text-[11px] text-slate-500 block">
                  What went well
                  <textarea
                    value={dayDoc.went_well}
                    onChange={(e) => setDayDoc((p) => ({ ...p, went_well: e.target.value }))}
                    className="mt-1 w-full min-h-[88px] rounded-md border border-slate-200 p-2 text-sm text-slate-800"
                    data-testid="journal-went-well"
                  />
                </label>
                <label className="text-[11px] text-slate-500 block">
                  What went wrong
                  <textarea
                    value={dayDoc.went_wrong}
                    onChange={(e) => setDayDoc((p) => ({ ...p, went_wrong: e.target.value }))}
                    className="mt-1 w-full min-h-[88px] rounded-md border border-slate-200 p-2 text-sm text-slate-800"
                    data-testid="journal-went-wrong"
                  />
                </label>
              </div>
              <label className="text-[11px] text-slate-500 block">
                Session notes
                <textarea
                  value={dayDoc.notes}
                  onChange={(e) => setDayDoc((p) => ({ ...p, notes: e.target.value }))}
                  className="mt-1 w-full min-h-[64px] rounded-md border border-slate-200 p-2 text-sm"
                  data-testid="journal-notes"
                />
              </label>

              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="text-[11px] text-slate-500">Screenshots</span>
                  <label className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-slate-200 text-[11px] cursor-pointer hover:bg-slate-50">
                    <ImagePlus className="w-3.5 h-3.5" />
                    Add
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      multiple
                      onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }}
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(dayDoc.screenshots || []).map((s) => (
                    <div key={s.id} className="relative w-24 h-20 rounded-md overflow-hidden border border-slate-200 bg-slate-100">
                      {s.data ? (
                        <img alt={s.name} src={`data:${s.mime};base64,${s.data}`} className="w-full h-full object-cover" />
                      ) : (
                        <div className="text-[10px] p-2 text-slate-500">{s.name}</div>
                      )}
                      <button
                        type="button"
                        className="absolute top-0.5 right-0.5 h-5 w-5 rounded bg-white/90 text-rose-600 flex items-center justify-center"
                        onClick={() => removeShot(s.id)}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    save();
                  }}
                  disabled={saving}
                  data-testid="journal-save"
                  className="bg-emerald-700 hover:bg-emerald-800 text-white"
                >
                  <Save className="w-3.5 h-3.5 mr-1.5" />
                  {saving ? "Saving…" : "Save journal"}
                </Button>
              </div>
            </div>
            </motion.div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-lg bg-white px-2 py-1.5 border border-slate-200 shadow-sm">
      <div className="text-[10px] uppercase tracking-wide text-slate-600 font-semibold">{label}</div>
      <div className="font-semibold font-mono-data text-slate-900">{value ?? "—"}</div>
    </div>
  );
}
