import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X, Moon, AlertTriangle, Minimize2, Maximize2, Grip, GripHorizontal, AlignLeft, AlignCenter, AlignRight, Sparkles } from "lucide-react";
import { api, fetchOIChange, fetchJournalPeriod, subscribeExtras } from "@/lib/api";
import { Switch } from "@/components/ui/switch";
import {
  CARRY_PANEL_WIDTH,
  CARRY_PANEL_HEIGHT,
  CARRY_PANEL_HEIGHT_KEY,
  CARRY_PANEL_WIDTH_KEY,
  clampCarryLeft,
  clampDockBottom,
  clampFloatingPanelSize,
  deskHeaderClearance,
  FLOATING_DOCK_SIDE_EVENT,
  moveOpposingDock,
  readCarryLeft,
  snapCarryLeft,
  snapDockFromClientX,
  writeCarryLeft,
} from "@/lib/carryDock";
import { carryCase, eventDisplayName, sellerCarryAdvice, summarizeBook, writerBiasLine } from "@/lib/carryFocus";
import { compactBookFromPositions, compactJournalFromPeriod, compactTradeMemory, daysAgoIST, tapeFromBiasRow } from "@/lib/deskAiTape";
import { formatEvidenceAsOf, parseGuideSections } from "@/lib/deskAiLayout";
import { todayIST } from "@/lib/holidays";
import { cashSessionFocusIndex, overnightBiasIndices } from "@/lib/deskFocus";
import {
  briefTriggerKey,
  carryHorizonLabel,
  carryVerdict,
  carryWindowItems,
  dayLabel,
  holidayCarryAdvice,
  nextSessionOpenMs,
  readBriefMinimize,
  writeBriefMinimize,
  sessionBiasFromSnapshots,
  shouldAutoShowBrief,
} from "@/lib/overnightBrief";
import { DESK_IDS } from "@/lib/universe";
import { useFloatingDockFocus } from "@/lib/floatingDock";

function isPhone() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
}

function readCarryBottom() {
  try {
    const n = Number(localStorage.getItem("oiCarryBriefBottomPx"));
    if (!Number.isFinite(n) || n < 8 || n > 2400) return null;
    // Old builds let the sheet be dragged to the top of the phone and cover the desk.
    if (isPhone() && n > 140) return null;
    return n;
  } catch { /* noop */ }
  return null;
}

function writeCarryBottom(px) {
  try { localStorage.setItem("oiCarryBriefBottomPx", String(Math.round(px))); } catch { /* noop */ }
}

function readCarrySize(key, fallback) {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n >= 160 && n <= 1200 ? n : fallback;
  } catch {
    return fallback;
  }
}

function writeCarrySize(key, value) {
  try { localStorage.setItem(key, String(Math.round(value))); } catch { /* noop */ }
}

function readCarryIconOnly() {
  try { return localStorage.getItem("oiCarryBriefIconOnly") === "1"; } catch { return false; }
}

function writeCarryIconOnly(on) {
  try { localStorage.setItem("oiCarryBriefIconOnly", on ? "1" : "0"); } catch { /* noop */ }
}

const CARRY_AI_KEY = "oiCarryDeskAi";

function readCarryAi() {
  try { return localStorage.getItem(CARRY_AI_KEY) === "1"; } catch { return false; }
}

function writeCarryAi(on) {
  try { localStorage.setItem(CARRY_AI_KEY, on ? "1" : "0"); } catch { /* noop */ }
}

function dockClearance() {
  if (typeof window === "undefined") return 12;
  const mobile = window.matchMedia("(max-width: 767px)").matches;
  const safe = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("env(safe-area-inset-bottom)")) || 0;
  return mobile ? 52 + (Number.isFinite(safe) ? safe : 0) : 12;
}

function getISTParts(dt = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
  }).formatToParts(dt);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  const map = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = map[get("weekday")] ?? 0;
  const h = Number(get("hour") || 0);
  const m = Number(get("minute") || 0);
  const y = get("year");
  const mo = get("month");
  const d = get("day");
  return {
    weekday,
    minutesOfDay: h * 60 + m,
    dateISO: `${y}-${mo}-${d}`,
  };
}

function fmtDelta(v) {
  if (v == null || Number.isNaN(v)) return "—";
  const abs = Math.abs(v);
  const sign = v > 0 ? "+" : v < 0 ? "−" : "";
  if (abs >= 1e5) return `${sign}${(abs / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${Math.round(abs)}`;
}

/**
 * Sticky “Should I carry?” overnight gap brief.
 * Auto-opens from 14:00 IST on a trading day through next market open.
 * Desktop: drag the header horizontally (left / middle / right) or use snap buttons.
 * Phone: chip by default; expanded sheet is full-width at the dock (not over the chart).
 */
export default function OvernightGapBrief({
  isAdmin = false,
  canReadPositions = false,
  indices = DESK_IDS,
  vix = null,
  activeIndex = null,
  popupOpacity = 92,
}) {
  const { bringToFront, zIndexClass } = useFloatingDockFocus("overnight", true);
  const [now, setNow] = useState(() => new Date());
  const [active, setActive] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [triggerKey, setTriggerKey] = useState(null);
  const [biases, setBiases] = useState([]);
  const [loading, setLoading] = useState(false);
  const [gift, setGift] = useState(null);
  const [indexImpacts, setIndexImpacts] = useState([]);
  const [bottomPx, setBottomPx] = useState(() => readCarryBottom());
  const [iconOnly, setIconOnly] = useState(() => readCarryIconOnly());
  const [leftPx, setLeftPx] = useState(() => readCarryLeft());
  const [panelWidth, setPanelWidth] = useState(() => readCarrySize(CARRY_PANEL_WIDTH_KEY, CARRY_PANEL_WIDTH));
  const [panelHeight, setPanelHeight] = useState(() => readCarrySize(CARRY_PANEL_HEIGHT_KEY, CARRY_PANEL_HEIGHT));
  const [viewportWidth, setViewportWidth] = useState(() => (
    typeof window !== "undefined" ? window.innerWidth : 1200
  ));
  const [viewportHeight, setViewportHeight] = useState(() => (
    typeof window !== "undefined" ? window.innerHeight : 800
  ));
  const [vixLive, setVixLive] = useState(null);
  const [book, setBook] = useState(null);
  const [guide, setGuide] = useState(null);
  const [tradeMemory, setTradeMemory] = useState(null);
  const [carryAi, setCarryAi] = useState(() => readCarryAi());
  const dragRef = useRef(null);
  const boxRef = useRef(null);
  const skipClickRef = useRef(false);
  const userPinnedRef = useRef(null);
  const packedBookRef = useRef({ book: null, adjust: null, journal: null, memory: null });

  useEffect(() => {
    if (active) bringToFront();
  }, [active, bringToFront]);

  const setLeft = (px) => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1200;
    const next = clampCarryLeft(px, w, isPhone() ? 280 : panelSize.width);
    setLeftPx(next);
    writeCarryLeft(next);
  };

  const snap = (mode) => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1200;
    setLeft(snapCarryLeft(mode, w, isPhone() ? 280 : panelSize.width));
    if (mode === "left" || mode === "right") moveOpposingDock("overnight", mode, w);
  };

  const panelSize = clampFloatingPanelSize(
    panelWidth,
    panelHeight,
    viewportWidth,
    viewportHeight,
    {
      minWidth: 360,
      minHeight: 260,
      maxWidth: 720,
      maxHeight: 680,
      headerClearance: deskHeaderClearance(),
      bottomClearance: dockClearance(),
      defaultWidth: CARRY_PANEL_WIDTH,
      defaultHeight: CARRY_PANEL_HEIGHT,
    },
  );

  const applyPanelSize = (width, height) => {
    const next = clampFloatingPanelSize(width, height, window.innerWidth, window.innerHeight, {
      minWidth: 360,
      minHeight: 260,
      maxWidth: 720,
      maxHeight: 680,
      headerClearance: deskHeaderClearance(),
      bottomClearance: dockClearance(),
      defaultWidth: CARRY_PANEL_WIDTH,
      defaultHeight: CARRY_PANEL_HEIGHT,
    });
    setPanelWidth(next.width);
    setPanelHeight(next.height);
    writeCarrySize(CARRY_PANEL_WIDTH_KEY, next.width);
    writeCarrySize(CARRY_PANEL_HEIGHT_KEY, next.height);
    const nextLeft = clampCarryLeft(leftPx ?? 12, window.innerWidth, next.width);
    setLeftPx(nextLeft);
    writeCarryLeft(nextLeft);
    const nextBottom = clampDockBottom(bottomPx ?? dockClearance(), window.innerHeight, {
      minBottom: dockClearance(),
      headerClearance: deskHeaderClearance(),
      panelHeight: next.height,
    });
    setBottomPx(nextBottom);
    writeCarryBottom(nextBottom);
  };

  const minimize = () => {
    const until = nextSessionOpenMs(new Date());
    if (triggerKey) writeBriefMinimize(triggerKey, until);
    userPinnedRef.current = "min";
    setMinimized(true);
    setIconOnly(false);
    writeCarryIconOnly(false);
  };

  const expand = () => {
    bringToFront();
    userPinnedRef.current = "open";
    setIconOnly(false);
    writeCarryIconOnly(false);
    setMinimized(false);
  };

  const dismissUntilOpen = () => {
    minimize();
  };

  const clampBottom = useCallback((raw) => {
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const h = boxRef.current?.offsetHeight || (minimized ? 48 : 320);
    return clampDockBottom(raw, vh, {
      minBottom: dockClearance(),
      headerClearance: deskHeaderClearance(),
      panelHeight: h,
    });
  }, [minimized]);

  useLayoutEffect(() => {
    const apply = () => {
      setViewportWidth(window.innerWidth);
      setViewportHeight(window.innerHeight);
      setLeftPx((prev) => {
        if (prev == null) return prev;
        const next = clampCarryLeft(prev, window.innerWidth, panelSize.width);
        if (next !== prev) writeCarryLeft(next);
        return next;
      });
      setBottomPx((prev) => {
        const next = clampBottom(prev != null ? prev : dockClearance());
        if (next !== prev) writeCarryBottom(next);
        return next;
      });
    };
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, [clampBottom, panelSize.height, panelSize.width]);

  useEffect(() => {
    const onOpposingDockMove = (event) => {
      if (event.detail?.target !== "overnight") return;
      const nextLeft = clampCarryLeft(
        event.detail.left,
        window.innerWidth,
        isPhone() ? 280 : panelSize.width,
      );
      setLeftPx(nextLeft);
      writeCarryLeft(nextLeft);
      const nextBottom = clampBottom(event.detail.bottom);
      setBottomPx(nextBottom);
      writeCarryBottom(nextBottom);
    };
    window.addEventListener(FLOATING_DOCK_SIDE_EVENT, onOpposingDockMove);
    return () => window.removeEventListener(FLOATING_DOCK_SIDE_EVENT, onOpposingDockMove);
  }, [clampBottom, panelSize.width]);

  const onCarryPointerDown = (e, kind = "mobile") => {
    bringToFront();
    const desktop = !isPhone();
    if (kind === "mobile" && desktop) return;
    if (kind === "move" && !desktop) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const startBottom = bottomPx != null ? bottomPx : dockClearance();
    const startLeft = leftPx != null ? leftPx : 12;
    dragRef.current = {
      kind,
      startY: e.clientY,
      startX: e.clientX,
      startBottom,
      startLeft,
      startWidth: boxRef.current?.getBoundingClientRect().width || panelSize.width,
      startHeight: boxRef.current?.getBoundingClientRect().height || panelSize.height,
      moved: false,
    };
  };

  const onCarryPointerMove = (e) => {
    if (!dragRef.current) return;
    if (Math.abs(e.clientY - dragRef.current.startY) > 6 || Math.abs(e.clientX - dragRef.current.startX) > 6) {
      dragRef.current.moved = true;
    }
    const kind = dragRef.current.kind;
    if (kind === "resize") {
      dragRef.current.moved = true;
      applyPanelSize(
        dragRef.current.startWidth + (e.clientX - dragRef.current.startX),
        dragRef.current.startHeight + (dragRef.current.startY - e.clientY),
      );
      return;
    }
    if (kind === "move" || kind === "both") {
      const w = typeof window !== "undefined" ? window.innerWidth : 1200;
      const panel = minimized || isPhone() ? 72 : panelSize.width;
      setLeftPx(clampCarryLeft(dragRef.current.startLeft + (e.clientX - dragRef.current.startX), w, panel));
    }
    if (!minimized && isPhone() && kind !== "both") return;
    const dy = dragRef.current.startY - e.clientY;
    setBottomPx(clampBottom(dragRef.current.startBottom + dy));
  };

  const onCarryPointerUp = (e) => {
    if (!dragRef.current) return;
    skipClickRef.current = !!dragRef.current?.moved;
    const kind = dragRef.current.kind;
    const moved = dragRef.current.moved;
    const startY = dragRef.current.startY;
    const startX = dragRef.current.startX;
    const startLeft = dragRef.current.startLeft;
    const shouldExpand = minimized && !moved;
    if (kind === "move" || kind === "both") {
      if (moved) {
        const width = minimized ? 72 : panelSize.width;
        const droppedLeft = clampCarryLeft(
          startLeft + (e.clientX - startX),
          window.innerWidth,
          width,
        );
        setLeft(droppedLeft);
        if (!isPhone()) {
          moveOpposingDock(
            "overnight",
            snapDockFromClientX(droppedLeft + width / 2, window.innerWidth),
            window.innerWidth,
          );
        }
      }
    }
    if (!minimized && isPhone() && kind !== "both") {
      const swipeDown = e.clientY - startY;
      dragRef.current = null;
      try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
      if (swipeDown > 36) minimize();
      return;
    }
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
    setBottomPx((prev) => {
      const next = clampBottom(prev != null ? prev : dockClearance());
      writeCarryBottom(next);
      return next;
    });
    if (shouldExpand) {
      userPinnedRef.current = "open";
      setMinimized(false);
    }
  };

  const onResizeKeyDown = (e) => {
    const step = e.shiftKey ? 48 : 24;
    if (e.key === "ArrowLeft") applyPanelSize(panelWidth - step, panelHeight);
    else if (e.key === "ArrowRight") applyPanelSize(panelWidth + step, panelHeight);
    else if (e.key === "ArrowUp") applyPanelSize(panelWidth, panelHeight + step);
    else if (e.key === "ArrowDown") applyPanelSize(panelWidth, panelHeight - step);
    else return;
    e.preventDefault();
  };

  const carryPosStyle = (() => {
    const bottom = isPhone() && !minimized
      ? `${dockClearance()}px`
      : (bottomPx != null ? `${bottomPx}px` : undefined);
    if (isPhone() && !minimized) return { bottom };
    const left = leftPx != null ? `${leftPx}px` : "12px";
    return { bottom, left, right: "auto" };
  })();

  useEffect(() => {
    if (leftPx != null) return;
    const w = typeof window !== "undefined" ? window.innerWidth : 1200;
    const n = clampCarryLeft(12, w, panelSize.width);
    setLeftPx(n);
    writeCarryLeft(n);
  }, [leftPx, panelSize.width]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onExtras = (data) => {
      setGift(data?.gift_nifty || null);
      if (data?.vix != null) setVixLive(data.vix);
    };
    return subscribeExtras(onExtras, { delayMs: 20000 });
  }, []);

  const ist = useMemo(() => getISTParts(now), [now]);
  const events = useMemo(
    () => carryWindowItems(ist.weekday, { indexImpacts }),
    [ist.weekday, indexImpacts],
  );
  const holidayNote = useMemo(() => holidayCarryAdvice(ist.weekday), [ist.weekday]);

  // Auto-show when trigger fires; phone stays a chip unless the user opened it.
  useEffect(() => {
    const key = briefTriggerKey(ist.dateISO, ist.weekday, ist.minutesOfDay);
    if (!key || !shouldAutoShowBrief(ist.weekday, ist.minutesOfDay, ist.dateISO)) {
      setActive(false);
      setMinimized(false);
      setTriggerKey(null);
      userPinnedRef.current = null;
      return;
    }
    setTriggerKey(key);
    const min = readBriefMinimize(key);
    if (userPinnedRef.current === "open") {
      setMinimized(false);
      setActive(true);
      return;
    }
    if (userPinnedRef.current === "min" || min) {
      setMinimized(true);
      setActive(true);
      return;
    }
    setMinimized(isPhone());
    setActive(true);
  }, [ist.dateISO, ist.weekday, ist.minutesOfDay]);

  const loadBiases = useCallback(async () => {
    if (!active || minimized) return;
    const enabled = new Set(
      (Array.isArray(indices) ? indices : DESK_IDS)
        .map((index) => String(index || "").toUpperCase()),
    );
    // Disabled indices have no guaranteed session snapshots and must not block desk evidence.
    const names = overnightBiasIndices(ist.weekday, activeIndex)
      .filter((index) => enabled.has(index));
    if (!names.length) {
      setBiases([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const rows = [];
      for (const idx of names) {
        try {
          // /change serves stored snapshots after close; this read does not resume OI polling.
          const data = await fetchOIChange(idx, 15, { also: "session" });
          const sessPrev = data?.also_windows?.session?.previous;
          const bias = sessionBiasFromSnapshots(data?.current, sessPrev);
          rows.push({
            index: idx,
            bias,
            minutes: data?.also_windows?.session?.minutes ?? null,
            price: data?.current?.price ?? null,
            atm: data?.current?.atm ?? null,
            pcr: data?.current?.pcr ?? null,
            expiry: data?.current?.expiry ?? null,
            asOf: data?.current?.timestamp ?? null,
            dataStatus: data?.data_status?.label ?? null,
          });
        } catch {
          rows.push({ index: idx, bias: null, minutes: null, price: null });
        }
      }
      setBiases(rows);
    } finally {
      setLoading(false);
    }
  }, [active, minimized, activeIndex, ist.weekday, indices]);

  const loadIndexImpacts = useCallback(async () => {
    if (!active || minimized) return;
    const names = overnightBiasIndices(ist.weekday, activeIndex);
    if (!names.length) return;
    try {
      const packs = await Promise.all(
        names.map(async (idx) => {
          try {
            const { data } = await api.get(`/events/${idx}`);
            return { index: idx, events: data?.events || [] };
          } catch {
            return { index: idx, events: [] };
          }
        }),
      );
      setIndexImpacts(packs);
    } catch {
      setIndexImpacts(names.map((idx) => ({ index: idx, events: [] })));
    }
  }, [active, minimized, activeIndex, ist.weekday]);

  useEffect(() => {
    const t = setTimeout(() => { loadBiases(); }, 3000);
    return () => clearTimeout(t);
  }, [loadBiases]);

  useEffect(() => {
    const t = setTimeout(() => { loadIndexImpacts(); }, 3400);
    return () => clearTimeout(t);
  }, [loadIndexImpacts]);

  const loadBook = useCallback(async () => {
    if (!active || minimized) return;
    try {
      // Carry guidance is Admin-only, so only Admin book and journal data may enter this context.
      const [positionsRes, journalRes, memRes] = await Promise.all([
        isAdmin && canReadPositions ? api.get("/positions") : Promise.resolve({ data: null }),
        isAdmin ? fetchJournalPeriod(daysAgoIST(30, todayIST()), todayIST(), "ALL").catch(() => null) : Promise.resolve(null),
        isAdmin
          ? api.get("/desk-memory", { params: { days: 180 } }).catch(() => ({ data: { status: "unavailable" } }))
          : Promise.resolve({ data: null }),
      ]);
      if (isAdmin && canReadPositions) setBook(summarizeBook(positionsRes.data?.positions || []));
      const memory = isAdmin ? compactTradeMemory(memRes?.data) : null;
      setTradeMemory(memory);
      packedBookRef.current = {
        ...(isAdmin && canReadPositions ? compactBookFromPositions(positionsRes.data) : {}),
        ...(isAdmin ? { journal: compactJournalFromPeriod(journalRes) } : {}),
        memory,
      };
    } catch {
      setBook(null);
    }
  }, [isAdmin, canReadPositions, active, minimized]);

  useEffect(() => {
    if (!active || minimized) return undefined;
    const t = setTimeout(loadBook, 20000);
    return () => clearTimeout(t);
  }, [loadBook, active, minimized]);

  useEffect(() => {
    if (!active || minimized) return undefined;
    let cancelled = false;
    const t = setTimeout(() => {
      api.get("/settings")
        .then((r) => {
          if (cancelled || typeof r.data?.desk_ai_carry !== "boolean") return;
          setCarryAi(r.data.desk_ai_carry);
          writeCarryAi(r.data.desk_ai_carry);
        })
        .catch(() => { /* keep local */ });
    }, 20000);
    return () => { cancelled = true; clearTimeout(t); };
  }, [active, minimized]);

  const toggleCarryAi = (on) => {
    if (!isAdmin) return;
    setCarryAi(!!on);
    writeCarryAi(!!on);
    api.post("/desk-ai", { desk_ai_carry: !!on }).catch(() => { /* local still applies */ });
  };

  const giftPct = gift?.change_pct != null ? Number(gift.change_pct) : null;
  const vixNow = (() => {
    const fromLive = vixLive?.last ?? vixLive?.ltp ?? vixLive;
    const raw = vix != null ? vix : fromLive;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  const kase = useMemo(
    () =>
      carryCase({
        weekday: ist.weekday,
        vix: vixNow,
        giftPct,
        biases,
        events,
        book,
        holidayAdvice: holidayNote,
      }),
    [ist.weekday, vixNow, giftPct, biases, events, book, holidayNote],
  );
  const verdict = useMemo(
    () =>
      carryVerdict({
        biases: biases.map((b) => b.bias),
        events,
        giftPct,
        weekday: ist.weekday,
        vix: vixNow,
      }),
    [biases, events, giftPct, ist.weekday, vixNow],
  );
  const advice = sellerCarryAdvice({
    band: verdict.band,
    holidayAdvice: holidayNote,
    vix: vixNow,
    giftPct,
    focusCount: kase.results.length + kase.holidays.length,
    isAdmin,
  });
  const orderedBiases = useMemo(() => {
    const focus = cashSessionFocusIndex(ist.weekday);
    return [...biases].sort((a, b) => {
      const rank = (id) => (id === focus ? 0 : id === "BANKNIFTY" ? 1 : id === activeIndex ? 2 : 3);
      return rank(a.index) - rank(b.index);
    });
  }, [biases, activeIndex, ist.weekday]);

  const payloadRef = useRef({});
  payloadRef.current = {
    why: kase.why,
    whyNot: kase.whyNot,
    results: kase.results,
    holidays: kase.holidays,
    book,
    vix: vixNow,
    vix_quote: vix == null && vixLive && typeof vixLive === "object" ? {
      source: vixLive.source,
      fetchedAt: vixLive.ts,
    } : null,
    giftPct,
    gift_quote: gift ? {
      source: gift.source,
      fetchedAt: gift.ts,
      isProxy: gift.is_proxy,
    } : null,
    weekday: ist.weekday,
    band: verdict.band,
    oi: biases.map(tapeFromBiasRow).filter((r) => r && r.idx),
    adjust: packedBookRef.current?.adjust,
    journal: packedBookRef.current?.journal,
    memory: tradeMemory || packedBookRef.current?.memory,
  };

  useEffect(() => {
    if (!isAdmin || !active || minimized || !carryAi || isPhone()) {
      setGuide(null);
      return undefined;
    }
    let cancelled = false;
    const run = async () => {
      const p = payloadRef.current;
      try {
        const { data } = await api.post("/desk-guide", {
          surface: "carry",
          why: p.why,
          whyNot: p.whyNot,
          results: (p.results || []).map((e) => ({
            name: eventDisplayName(e),
            date: e.date,
            daysAway: e.daysAway,
            index: e.index,
          })),
          holidays: (p.holidays || []).map((e) => ({ name: eventDisplayName(e), date: e.date })),
          book: p.book,
          adjust: p.adjust,
          oi: p.oi,
          journal: p.journal,
          memory: p.memory,
          vix: p.vix,
          vix_quote: p.vix_quote,
          giftPct: p.giftPct,
          gift_quote: p.gift_quote,
          weekday: p.weekday,
          band: p.band,
        });
        if (!cancelled) setGuide(data || null);
      } catch {
        if (!cancelled) setGuide(null);
      }
    };
    run();
    const id = setInterval(run, 5 * 60_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [isAdmin, active, minimized, carryAi, tradeMemory]);

  if (!active) return null;

  const bandTextCls =
    verdict.band === "DO_NOT_CARRY"
      ? "border-rose-500 text-rose-950 dark:text-rose-100"
      : verdict.band === "REDUCE"
        ? "border-amber-500 text-amber-950 dark:text-amber-100"
        : verdict.band === "CHECK_DATA"
          ? "border-slate-400 text-slate-900 dark:text-slate-100"
          : "border-emerald-500 text-emerald-950 dark:text-emerald-100";
  const bandBgCls =
    verdict.band === "DO_NOT_CARRY"
      ? "bg-rose-50 dark:bg-rose-950/40"
      : verdict.band === "REDUCE"
        ? "bg-amber-50 dark:bg-amber-950/40"
        : verdict.band === "CHECK_DATA"
          ? "bg-slate-50 dark:bg-slate-900/80"
          : "bg-emerald-50 dark:bg-emerald-950/40";
  const popupSurfaceRgb =
    verdict.band === "DO_NOT_CARRY"
      ? { light: "255 241 242", dark: "76 5 25" }
      : verdict.band === "REDUCE"
        ? { light: "255 251 235", dark: "69 26 3" }
        : verdict.band === "CHECK_DATA"
          ? { light: "248 250 252", dark: "15 23 42" }
          : { light: "236 253 245", dark: "2 44 34" };

  const bandLabel =
    verdict.band === "DO_NOT_CARRY"
      ? "Do not hold overnight"
      : verdict.band === "REDUCE"
        ? "Reduce overnight size"
        : verdict.band === "CHECK_DATA"
          ? "Check live OI data"
          : "Overnight hold is sized";
  const scoreLabel = verdict.band === "CHECK_DATA" ? "OI unavailable" : `${verdict.score}/100`;

  const title = "Hold overnight?";
  const dockHint = snapDockFromClientX(
    (leftPx ?? 12) + 80,
    typeof window !== "undefined" ? window.innerWidth : 1200,
  );
  const guideText = (() => {
    const raw = (guide?.guide || "").trim();
    if (!raw) return "";
    if (/WHAT CHANGED|OPTION BUYER|OPTION SELLER|WHY IT MATTERS/i.test(raw)) return "";
    return raw;
  })();
  const phoneOpen = typeof window !== "undefined" && isPhone();

  if (minimized) {
    return (
      <button
        type="button"
        data-testid="overnight-gap-brief-chip"
        ref={boxRef}
        data-icon-only={iconOnly ? "1" : "0"}
        data-dock={dockHint}
        onClick={() => {
          if (skipClickRef.current) {
            skipClickRef.current = false;
            return;
          }
          expand();
        }}
        className={`oi-configurable-popup fixed ${zIndexClass} md:bottom-3 flex items-center rounded-full border-2 shadow-lg text-xs font-semibold touch-none ${bandTextCls} ${bandBgCls} ${
          iconOnly ? "p-2.5" : "gap-2 px-3 py-2"
        } ${bottomPx == null ? "bottom-[3.25rem] md:bottom-3" : ""}`}
        style={{ ...carryPosStyle, "--oi-popup-opacity": String(Math.max(60, Math.min(100, Number(popupOpacity) || 92)) / 100) }}
        onPointerDown={(e) => onCarryPointerDown(e, "both")}
        onPointerMove={onCarryPointerMove}
        onPointerUp={onCarryPointerUp}
        onPointerCancel={onCarryPointerUp}
        title="Open carry brief · drag to move"
        aria-label="Carry brief"
      >
        <Moon className={iconOnly ? "w-5 h-5" : "w-3.5 h-3.5"} />
        {!iconOnly && (
          <>
            <span>Overnight</span>
            <span className="opacity-70 font-mono-data">{scoreLabel}</span>
            <Maximize2 className="w-3.5 h-3.5 opacity-70" />
          </>
        )}
      </button>
    );
  }

  return (
    <div
      data-testid="overnight-gap-brief"
      ref={boxRef}
      data-dock={dockHint}
      className={`oi-configurable-popup oi-carry-popup fixed ${zIndexClass} md:bottom-3 flex flex-col rounded-xl border-2 shadow-lg ${bandTextCls} ${
        phoneOpen ? "left-3 right-3" : ""
      } ${bottomPx == null ? "bottom-[3.25rem] md:bottom-3" : ""}`}
      style={{
        ...carryPosStyle,
        "--oi-popup-surface-opacity": String(Math.max(60, Math.min(100, Number(popupOpacity) || 92)) / 100),
        "--oi-popup-bg-light-rgb": popupSurfaceRgb.light,
        "--oi-popup-bg-dark-rgb": popupSurfaceRgb.dark,
        ...(phoneOpen
          ? { maxHeight: "calc(100vh - 80px)" }
          : {
              width: `${panelSize.width}px`,
              height: `${panelSize.height}px`,
            }),
      }}
      role="dialog"
      aria-label={title}
    >
      <div className="flex items-center gap-1 px-2 py-1.5 shrink-0 border-b border-current/15">
        <button
          type="button"
          className="md:hidden p-1 opacity-70 touch-none"
          aria-label="Swipe down to close carry brief"
          data-testid="overnight-gap-brief-drag"
          onPointerDown={(e) => onCarryPointerDown(e, "mobile")}
          onPointerMove={onCarryPointerMove}
          onPointerUp={onCarryPointerUp}
          onPointerCancel={onCarryPointerUp}
        >
          <GripHorizontal className="w-4 h-4" />
        </button>
        <div
          className="hidden md:flex items-center gap-1.5 min-w-0 flex-1 cursor-grab active:cursor-grabbing touch-none"
          data-testid="overnight-gap-brief-dock-drag"
          onPointerDown={(e) => onCarryPointerDown(e, "move")}
          onPointerMove={onCarryPointerMove}
          onPointerUp={onCarryPointerUp}
          onPointerCancel={onCarryPointerUp}
          title="Drag anywhere horizontally"
        >
          <Moon className="w-4 h-4 shrink-0 opacity-80" />
          <div className="min-w-0 text-sm font-semibold leading-tight">{title}</div>
        </div>
        <div className="md:hidden min-w-0 flex-1 text-sm font-semibold leading-tight">{title}</div>
        <label
          className="hidden md:inline-flex items-center gap-1.5 shrink-0 text-[10px] font-bold uppercase tracking-widest"
          data-testid="overnight-gap-ai-toggle"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Sparkles className="w-3.5 h-3.5" />
          AI
          <Switch
            checked={!!carryAi}
            onCheckedChange={toggleCarryAi}
            className="scale-90 origin-center"
            data-testid="overnight-gap-ai-switch"
          />
        </label>
        <div className="hidden md:inline-flex items-center rounded-md bg-white/50 dark:bg-black/20 p-0.5" data-testid="overnight-gap-brief-dock-toggle">
          <button type="button" onClick={() => snap("left")} className="p-1 rounded opacity-80 hover:opacity-100" aria-label="Snap carry brief left" title="Left">
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => snap("center")} className="p-1 rounded opacity-80 hover:opacity-100" aria-label="Snap carry brief to center" title="Center">
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => snap("right")} className="p-1 rounded opacity-80 hover:opacity-100" aria-label="Snap carry brief right" title="Right">
            <AlignRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={minimize}
          className="opacity-80 hover:opacity-100 h-8 w-8 inline-flex items-center justify-center rounded"
          aria-label="Minimize overnight brief until next session"
          title="Minimize until next market open"
          data-testid="overnight-gap-brief-minimize"
        >
          <Minimize2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={dismissUntilOpen}
          className="opacity-80 hover:opacity-100 h-8 w-8 inline-flex items-center justify-center rounded"
          aria-label="Close overnight brief"
          data-testid="overnight-gap-brief-dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className={`px-3 pb-10 pt-2 space-y-2 text-sm leading-relaxed min-h-0 ${
        phoneOpen ? "overflow-y-auto" : "flex-1 overflow-y-auto"
      }`}>
        <div
          className="flex items-center justify-between gap-2 rounded-md bg-white/70 dark:bg-black/20 px-2 py-1"
          data-testid="overnight-gap-verdict"
        >
          <span className="font-semibold">{bandLabel}</span>
          <span className="font-mono-data opacity-70">{scoreLabel}</span>
        </div>
        <p className="leading-snug opacity-90" data-testid="overnight-gap-advice">
          {advice}
        </p>

        {guideText && carryAi && !phoneOpen ? (
          <div
            className="rounded-md border border-emerald-300/80 bg-emerald-50/90 dark:bg-emerald-950/40 px-2 py-1.5 leading-snug font-medium"
            data-testid="overnight-gap-guide"
          >
            <div className="flex items-center gap-1 text-[10px] uppercase tracking-widest text-emerald-800 dark:text-emerald-200 mb-1 font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              Overnight coach · {guide?.source === "llm" ? "AI model" : "rules"}
            </div>
            {(() => {
              const sec = parseGuideSections(guideText);
              const scenarioLabels = {
                baseCase: "Base case",
                gapUp: "Gap up",
                gapDown: "Gap down",
                reassessIf: "Reassess if",
              };
              const scenarios = Object.entries(sec.scenarios || {})
                .filter(([, lines]) => lines.length);
              const evidence = guide?.evidence_quality;
              if (sec.do.length || sec.dont.length || scenarios.length) {
                return (
                  <div className="space-y-2">
                    {scenarios.length ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5">
                        {scenarios.map(([key, lines]) => (
                          <div key={key}>
                            <div className="text-[10px] uppercase tracking-widest text-slate-600 dark:text-slate-300 mb-0.5">
                              {scenarioLabels[key]}
                            </div>
                            <ul className="space-y-1">{lines.map((s) => <li key={s}>{s}</li>)}</ul>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {sec.do.length || sec.dont.length ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {sec.do.length ? (
                          <div>
                            <div className="text-[10px] uppercase tracking-widest text-emerald-700 mb-0.5">Do</div>
                            <ul className="space-y-1">{sec.do.map((s) => <li key={s}>{s}</li>)}</ul>
                          </div>
                        ) : null}
                        {sec.dont.length ? (
                          <div>
                            <div className="text-[10px] uppercase tracking-widest text-rose-700 mb-0.5">Don&apos;t</div>
                            <ul className="space-y-1">{sec.dont.map((s) => <li key={s}>{s}</li>)}</ul>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {evidence && Array.isArray(evidence.sources) ? (
                      <div className="border-t border-emerald-200/70 dark:border-emerald-800/70 pt-1.5 text-[10px] font-normal text-slate-600 dark:text-slate-300">
                        <div className="font-semibold">
                          Timestamp coverage: {evidence.level || "limited"} ({evidence.covered}/{evidence.total} source timestamps)
                        </div>
                        <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                          {evidence.sources.map((source) => (
                            <span key={source.name}>
                              {source.name}{source.source ? ` · ${source.source}` : ""}
                              {source.ageMinutes != null ? ` · ${source.timeKind === "fetched" ? "fetched " : ""}${source.ageMinutes}m ago` : " · time unknown"}
                              {source.status ? ` · ${source.status}` : ""}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              }
              return <div className="whitespace-pre-wrap">{guideText}</div>;
            })()}
          </div>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5" data-testid="overnight-gap-case">
          <div className="rounded-md bg-white/70 dark:bg-black/20 px-2 py-1.5">
            <div className="text-[10px] uppercase tracking-widest opacity-60 mb-1">Why carry</div>
            <ul className="space-y-1 leading-snug">
              {kase.why.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-md bg-white/70 dark:bg-black/20 px-2 py-1.5">
            <div className="text-[10px] uppercase tracking-widest opacity-60 mb-1">Why not</div>
            <ul className="space-y-1 leading-snug">
              {kase.whyNot.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-0.5" data-testid="overnight-gap-gift">
          <span>
            <span className="opacity-60 mr-1">GIFT</span>
            {giftPct != null && Number.isFinite(giftPct) ? (
              <span className={`font-mono-data font-semibold ${
                giftPct > 0.05 ? "text-emerald-700" : giftPct < -0.05 ? "text-rose-700" : ""
              }`}>
                {giftPct >= 0 ? "+" : ""}{giftPct.toFixed(2)}%
              </span>
            ) : (
              <span className="opacity-50">—</span>
            )}
          </span>
          <span>
            <span className="opacity-60 mr-1">VIX</span>
            <span className="font-mono-data font-semibold">{vixNow != null ? vixNow.toFixed(1) : "—"}</span>
          </span>
          <span className="opacity-70">{carryHorizonLabel(ist.weekday)}</span>
          {book?.shortCount != null ? (
            <span className="opacity-70">Book {book.shortCount} short{book.shortCount === 1 ? "" : "s"}</span>
          ) : null}
        </div>

        <div data-testid="overnight-gap-biases">
          {loading && biases.length === 0 ? (
            <div className="opacity-60">Loading session OI…</div>
          ) : (
            <div className="space-y-0.5">
              {orderedBiases.map((row) => {
                const line = writerBiasLine(row);
                const on = row.index === activeIndex;
                const bag = book?.byIndex?.[row.index];
                return (
                  <div
                    key={row.index}
                    className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md px-2 py-0.5 ${on ? "bg-white/80 dark:bg-black/30" : ""}`}
                    data-testid={`overnight-bias-${row.index}`}
                  >
                    <span className="font-semibold w-[5.5rem] shrink-0">{row.index}</span>
                    <span className="font-medium">{line.short}</span>
                    {row.bias ? (
                      <span className="ml-auto font-mono-data opacity-60 text-[10px]">
                        PE {fmtDelta(row.bias.pe)} · CE {fmtDelta(row.bias.ce)}
                      </span>
                    ) : (
                      <span className="ml-auto opacity-50">—</span>
                    )}
                    {row.asOf || row.dataStatus ? (
                      <span className="w-full text-[10px] text-slate-600 dark:text-slate-300">
                        {row.dataStatus ? `${row.dataStatus} · ` : ""}
                        {row.asOf ? `${formatEvidenceAsOf(row.asOf)} snapshot` : "timestamp unavailable"}
                      </span>
                    ) : null}
                    {bag ? (
                      <span className="w-full sm:w-auto sm:ml-0 text-[10px] opacity-60">
                        You: {bag.pe} PE short{bag.pe === 1 ? "" : "s"} · {bag.ce} CE
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <div className="text-[10px] uppercase tracking-widest opacity-60 mb-0.5 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" />
            Results &amp; next open
          </div>
          {kase.results.length === 0 && kase.holidays.length === 0 && kase.other.length === 0 ? (
            <div className="opacity-60 px-0.5">No holiday or heavy index-impact in the carry window.</div>
          ) : (
            <ul className="space-y-1" data-testid="overnight-gap-events">
              {kase.results.map((e) => (
                <li key={`r|${e.date}|${e.name}`} className="leading-snug px-0.5 break-words">
                  <span className="font-medium">Result · {dayLabel(e.daysAway, ist.weekday)}</span>
                  {" · "}
                  {eventDisplayName(e)}
                </li>
              ))}
              {kase.holidays.map((e) => (
                <li key={`h|${e.date}|${e.name}`} className="leading-snug px-0.5 break-words">
                  <span className="font-medium">Holiday · {dayLabel(e.daysAway, ist.weekday)}</span>
                  {" · "}
                  {eventDisplayName(e)}
                </li>
              ))}
              {kase.other.map((e) => (
                <li key={`o|${e.date}|${e.name}`} className="leading-snug px-0.5 break-words">
                  <span className="font-medium">{dayLabel(e.daysAway, ist.weekday)}</span>
                  {" · "}
                  {eventDisplayName(e)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <button
        type="button"
        className="hidden md:flex absolute bottom-0 right-0 h-8 w-8 items-center justify-center cursor-nwse-resize touch-none rounded-tl-md bg-black/5 hover:bg-black/10"
        aria-label="Resize overnight brief"
        title="Drag to resize · use arrow keys for precise sizing"
        data-testid="overnight-gap-brief-resize"
        onPointerDown={(e) => onCarryPointerDown(e, "resize")}
        onPointerMove={onCarryPointerMove}
        onPointerUp={onCarryPointerUp}
        onPointerCancel={onCarryPointerUp}
        onKeyDown={onResizeKeyDown}
      >
        <Grip className="h-4 w-4 rotate-[-45deg] opacity-70" aria-hidden="true" />
      </button>
    </div>
  );
}
