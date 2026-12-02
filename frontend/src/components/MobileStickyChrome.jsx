import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, PanelsTopLeft, Plus, RotateCcw } from "lucide-react";

import { DESK_IDS, INDEX_SHORT, INDEX_DOT, usesIndexOverflow } from "@/lib/universe";
import { pickIndexLtp } from "@/lib/indexQuotes";
import TabHideContextMenu from "./TabHideContextMenu";

/**
 * Mobile-only sticky context bar.
 * Keeps brand + index quotes + dashboard tabs visible while charts scroll
 * underneath. The slim rail keeps each enabled index's daily move visible;
 * GIFT is paired with NIFTY in the full rail and omitted when slim.
 * Desktop is unaffected (md:hidden).
 *
 * Tabs support drag-and-drop reorder when `onReorder` is provided.
 */
export default function MobileStickyChrome({
  activeIndex,
  indices = DESK_IDS,
  onSelectIndex,
  spotPrice,
  spotPrices = {},
  indexQuotes = {},
  giftNiftyQuote = null,
  tabs = [],
  activeTab,
  onChangeTab,
  onReorder,
  onFavorite,
  onMove,
  onResetLayout,
  onHideTab,
  hiddenTabs = [],
  onRestoreTab,
  savingPagePreferences = false,
  infoTilesOpen,
  onToggleInfoTiles,
  infoTiles,
  chromeSlim = false,
}) {
  const [draggingId, setDraggingId] = useState(null);
  const [overId, setOverId] = useState(null);
  const [hiddenMenuOpen, setHiddenMenuOpen] = useState(false);
  const [hiddenMenuPos, setHiddenMenuPos] = useState({ top: 0, left: 0 });
  const hiddenPagesWrapRef = useRef(null);
  const hiddenPagesButtonRef = useRef(null);
  const hiddenPagesMenuRef = useRef(null);
  const skipClickRef = useRef(false);

  const canReorder = typeof onReorder === "function";
  const canFavorite = typeof onFavorite === "function";
  const canMove = typeof onMove === "function";
  const canCustomizePages = typeof onHideTab === "function" && typeof onRestoreTab === "function";
  const hasHiddenTabs = canCustomizePages && hiddenTabs.length > 0;

  const placeHiddenMenu = useCallback(() => {
    const button = hiddenPagesButtonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = 176;
    setHiddenMenuPos({
      top: Math.round(rect.bottom + 4),
      left: Math.round(Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))),
    });
  }, []);

  useEffect(() => {
    if (!hiddenMenuOpen) return undefined;
    placeHiddenMenu();
    const onDoc = (event) => {
      if (hiddenPagesWrapRef.current?.contains(event.target)) return;
      if (hiddenPagesMenuRef.current?.contains(event.target)) return;
      setHiddenMenuOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setHiddenMenuOpen(false);
    };
    window.addEventListener("resize", placeHiddenMenu);
    window.addEventListener("scroll", placeHiddenMenu, true);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", placeHiddenMenu);
      window.removeEventListener("scroll", placeHiddenMenu, true);
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [hiddenMenuOpen, placeHiddenMenu]);

  useEffect(() => {
    if (hiddenTabs.length === 0) setHiddenMenuOpen(false);
  }, [hiddenTabs.length]);

  const list = useMemo(() => indices.filter(Boolean), [indices]);

  const onDragStart = (e, id) => {
    if (!canReorder) return;
    skipClickRef.current = false;
    setDraggingId(id);
    try {
      e.dataTransfer.setData("text/plain", id);
      e.dataTransfer.effectAllowed = "move";
    } catch {
      /* noop */
    }
  };

  const onDragEnd = () => {
    setDraggingId(null);
    setOverId(null);
  };

  const onDragOverTab = (e, id) => {
    if (!canReorder || !draggingId) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = "move";
    } catch {
      /* noop */
    }
    if (overId !== id) setOverId(id);
  };

  const onDropTab = (e, dropId) => {
    if (!canReorder) return;
    e.preventDefault();
    let from = draggingId;
    try {
      from = e.dataTransfer.getData("text/plain") || from;
    } catch {
      /* noop */
    }
    setDraggingId(null);
    setOverId(null);
    if (from && dropId && from !== dropId) {
      skipClickRef.current = true;
      onReorder(from, dropId);
    }
  };

  const onTabClick = (id) => {
    if (skipClickRef.current) {
      skipClickRef.current = false;
      return;
    }
    onChangeTab?.(id);
  };

  const onTabDoubleClick = (e, id) => {
    if (!canFavorite) return;
    e.preventDefault();
    e.stopPropagation();
    skipClickRef.current = true;
    onFavorite(id);
    onChangeTab?.(id);
  };

  const onTabKeyDown = (e, id) => {
    if (!canMove || !e.altKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    onMove(id, e.key === "ArrowLeft" ? -1 : 1);
  };

  const tipParts = [];
  if (canReorder) tipParts.push("Drag to reorder");
  if (canFavorite) tipParts.push("double-click to pin first");
  if (canMove) tipParts.push("Alt+←/→ to nudge");
  tipParts.push("click to open");
  if (canCustomizePages && tabs.length > 1) {
    tipParts.push("long-press or use Shift+F10 for page options");
  }
  const tabTitle = tipParts.join(" · ");
  const many = usesIndexOverflow(list);
  const giftPrice = Number(giftNiftyQuote?.last ?? giftNiftyQuote?.ltp);
  const hasGiftQuote = !chromeSlim
    && list.includes("NIFTY")
    && Number.isFinite(giftPrice)
    && giftPrice > 0;
  const gridColumnCount = many ? (hasGiftQuote ? 4 : 3) : list.length + (hasGiftQuote ? 1 : 0);
  const indexGridColumns = gridColumnCount >= 4 ? "grid-cols-4" : gridColumnCount >= 3 ? "grid-cols-3" : "grid-cols-2";

  const chip = (idx) => {
    const active = idx === activeIndex;
    const q = indexQuotes?.[idx] || {};
    const raw = q.price ?? pickIndexLtp({ idx, live: spotPrices?.[idx], tickerLtp: q.ltp });
    const spotN = raw != null && Number.isFinite(Number(raw)) ? Number(raw) : null;
    const spotTxt = spotN != null
      ? spotN.toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 0 })
      : "—";
    const pct = q.changePct != null && Number.isFinite(Number(q.changePct))
      ? Number(q.changePct)
      : null;
    const pts = q.changePts != null && Number.isFinite(Number(q.changePts))
      ? Number(q.changePts)
      : null;
    const iepN = q.iep != null && Number(q.iep) > 0 ? Number(q.iep) : null;
    const up = (pts ?? pct ?? 0) > 0;
    const down = (pts ?? pct ?? 0) < 0;
    const moveCls = up ? "text-emerald-700 dark:text-emerald-300" : down ? "text-rose-700 dark:text-rose-300" : "text-slate-500";
    const moveTxt = pts != null ? `${pts > 0 ? "+" : ""}${pts.toFixed(Math.abs(pts) >= 100 ? 0 : 1)}` : "";
    const pctTxt = pct != null ? `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%` : "";
    const slimMoveTxt = moveTxt || pctTxt;
    const moveTitle = moveTxt
      ? `Today's change ${moveTxt} points${pctTxt ? ` · ${pctTxt}` : ""}`
      : pctTxt
        ? `Today's change ${pctTxt}`
        : "";
    const giftChange = giftNiftyQuote?.change == null ? null : Number(giftNiftyQuote.change);
    const giftPct = giftNiftyQuote?.change_pct == null ? null : Number(giftNiftyQuote.change_pct);
    const showGiftQuote = idx === "NIFTY" && hasGiftQuote;
    const giftMove = Number.isFinite(giftPct) ? giftPct : giftChange;
    const giftMoveCls = giftMove > 0.05
      ? "text-emerald-700 dark:text-emerald-300"
      : giftMove < -0.05
        ? "text-rose-700 dark:text-rose-300"
        : "text-slate-500 dark:text-slate-400";
    const giftSessionOpen = giftNiftyQuote?.open_now === true;
    const giftPriceTxt = showGiftQuote
      ? giftPrice.toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 0 })
      : "";
    const giftChangeTxt = Number.isFinite(giftChange)
      ? `${giftChange > 0 ? "+" : ""}${giftChange.toFixed(Math.abs(giftChange) >= 100 ? 0 : 1)}`
      : "";
    const giftPctTxt = Number.isFinite(giftPct)
      ? `${giftPct > 0 ? "+" : ""}${giftPct.toFixed(2)}%`
      : "";
    return (
      <button
        key={idx}
        type="button"
        onClick={() => onSelectIndex?.(idx)}
        data-testid={`mobile-index-${idx}`}
        className={`min-w-0 ${showGiftQuote || (many && hasGiftQuote) ? "col-span-2" : ""} rounded-xl border text-left transition-colors ${
          chromeSlim ? "px-1 py-0.5" : "px-1.5 py-1.5"
        } ${
          active
            ? "border-emerald-400 bg-emerald-50 shadow-sm dark:border-emerald-700 dark:bg-emerald-950/40"
            : "border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
        }`}
      >
        <div className={`flex min-w-0 ${showGiftQuote ? "items-stretch gap-1" : "flex-col"}`}>
          <div className={`min-w-0 ${showGiftQuote ? "flex-1" : ""}`}>
            <div className="flex items-center gap-1 min-w-0">
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${INDEX_DOT[idx] || "bg-slate-400"}`} />
              <span className={`truncate text-[10px] font-bold ${active ? "text-emerald-900 dark:text-emerald-100" : "text-slate-700 dark:text-slate-200"}`}>
                {INDEX_SHORT[idx] || idx}
              </span>
              {chromeSlim ? (
                <span
                  className="ml-auto min-w-0 truncate font-mono-data text-[10px] tabular-nums text-slate-800 dark:text-slate-100"
                  data-testid={`mobile-index-quote-${idx}`}
                >
                  {spotTxt}
                  {slimMoveTxt ? (
                    <span
                      className={`ml-1 ${moveCls}`}
                      data-testid={`mobile-index-change-${idx}`}
                      title={moveTitle}
                    >
                      {" "}{slimMoveTxt}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </div>
            {!chromeSlim && (
              <>
                <div className={`mt-0.5 font-mono-data text-[11px] tabular-nums truncate ${active ? "text-slate-800 dark:text-slate-100" : "text-slate-600 dark:text-slate-300"}`}>
                  {spotTxt}
                </div>
                <div className={`font-mono-data text-[9px] tabular-nums leading-tight truncate ${moveCls}`}>
                  {pts != null ? `${pts > 0 ? "+" : ""}${pts.toFixed(Math.abs(pts) >= 100 ? 0 : 1)}` : "—"}
                  {pct != null ? ` ${pct > 0 ? "+" : ""}${pct.toFixed(2)}%` : ""}
                </div>
                {iepN != null && (idx === "NIFTY" || idx === "SENSEX") ? (
                  <div className="font-mono-data text-[9px] font-semibold text-amber-800 dark:text-amber-200 tabular-nums truncate" data-testid={`mobile-iep-${idx}`}>
                    IEP {iepN.toLocaleString("en-IN", { maximumFractionDigits: 1 })}
                  </div>
                ) : null}
              </>
            )}
          </div>
          {showGiftQuote && (
            <div
              className="min-w-0 flex-1 border-l border-slate-200 pl-1 dark:border-slate-700"
              data-testid="gift-nifty-inline"
              aria-label={`GIFT NIFTY quote${giftSessionOpen ? " · live" : " · closed"}`}
            >
              <div className="flex min-w-0 items-center gap-1">
                <span
                  aria-hidden="true"
                  data-testid="gift-nifty-session-indicator"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${giftSessionOpen ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"}`}
                />
                <span
                  className="min-w-0 truncate text-[9px] font-bold tracking-tight text-slate-700 dark:text-slate-200"
                  data-testid="gift-nifty-inline-label"
                >
                  GIFT NIFTY
                </span>
              </div>
              <div className="mt-0.5 truncate font-mono-data text-[11px] font-semibold tabular-nums text-slate-800 dark:text-slate-100" data-testid="gift-nifty-inline-price">
                {giftPriceTxt}
              </div>
              <div className={`font-mono-data text-[9px] leading-tight tabular-nums truncate ${giftMoveCls}`} data-testid="gift-nifty-inline-change">
                {[giftChangeTxt, giftPctTxt].filter(Boolean).join(" ")}
              </div>
            </div>
          )}
        </div>
      </button>
    );
  };

  return (
    <div
      data-testid="mobile-sticky-chrome"
      className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/75 backdrop-blur-md dark:border-slate-700 dark:bg-slate-950/75"
    >
      <div className="px-2 py-1.5 space-y-1">
        <div className="flex items-center gap-2">
        <div
          className={`min-w-0 flex-1 grid gap-1 ${indexGridColumns}`}
          data-testid="mobile-index-switcher"
        >
          {many ? (
            <>
              <label className="col-span-2 min-w-0">
                <span className="sr-only">Switch index</span>
                <select
                  data-testid="mobile-index-select"
                  value={activeIndex}
                  onChange={(e) => onSelectIndex?.(e.target.value)}
                  className="w-full h-full min-h-0 rounded-xl border border-slate-200 bg-slate-50 px-1.5 text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {list.map((idx) => (
                    <option key={idx} value={idx}>
                      {INDEX_SHORT[idx] || idx}
                    </option>
                  ))}
                </select>
              </label>
              {chip(activeIndex)}
            </>
          ) : (
            list.map((idx) => chip(idx))
          )}
        </div>
        </div>
      </div>

      {tabs.length > 0 && (
        <div className="border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1 px-1.5 py-1">
            <div className="relative min-w-0 flex-1">
              <div
                data-testid="mobile-sticky-tabs"
                className="tabs-scroll flex w-full min-w-0 items-stretch gap-1 overflow-x-auto pr-36"
                role="tablist"
                aria-label="Dashboard views — drag, double-click, or Alt+arrows to reorder; long-press a page for options"
              >
                {tabs.map((t) => {
                  const active = t.v === activeTab;
                  const isOver = canReorder && overId === t.v && draggingId && draggingId !== t.v;
                  return (
                    <TabHideContextMenu
                      key={t.v}
                      tabId={t.v}
                      label={t.l}
                      canHide={canCustomizePages && tabs.length > 1}
                      disabled={savingPagePreferences}
                      onHide={onHideTab}
                      className="inline-flex shrink-0 items-stretch"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-testid={`tab-${t.v}`}
                        draggable={canReorder}
                        onDragStart={(e) => onDragStart(e, t.v)}
                        onDragEnd={onDragEnd}
                        onDragOver={(e) => onDragOverTab(e, t.v)}
                        onDragLeave={() => {
                          if (overId === t.v) setOverId(null);
                        }}
                        onDrop={(e) => onDropTab(e, t.v)}
                        onClick={() => onTabClick(t.v)}
                        onDoubleClick={(e) => onTabDoubleClick(e, t.v)}
                        onKeyDown={(e) => onTabKeyDown(e, t.v)}
                        title={tabTitle}
                        className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors min-h-[32px] ${
                          canReorder ? "cursor-grab active:cursor-grabbing" : ""
                        } ${draggingId === t.v ? "opacity-40" : ""} ${
                          isOver ? "ring-2 ring-emerald-400" : ""
                        } ${
                          active
                            ? "bg-emerald-600 text-white dark:bg-emerald-500"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        }`}
                      >
                        {t.l}
                      </button>
                    </TabHideContextMenu>
                  );
                })}
              </div>
              {(hasHiddenTabs || typeof onResetLayout === "function" || typeof onToggleInfoTiles === "function") && (
                <div
                  data-testid="mobile-dashboard-tab-actions"
                  className="absolute -right-1.5 top-1/2 z-30 flex -translate-y-1/2 items-center gap-1 rounded-l-full rounded-r-none border border-r-0 border-slate-300/70 bg-white/40 py-1 pl-1 pr-1.5 shadow-sm backdrop-blur-sm dark:border-slate-700/80 dark:bg-slate-900/40"
                >
                  {hasHiddenTabs && (
                    <div ref={hiddenPagesWrapRef} className="relative shrink-0">
                      <button
                        ref={hiddenPagesButtonRef}
                        type="button"
                        data-testid="dashboard-add-page-mobile"
                        aria-label="Restore hidden dashboard pages"
                        aria-expanded={hiddenMenuOpen}
                        title="Restore a hidden dashboard page"
                        disabled={savingPagePreferences}
                        onClick={() => setHiddenMenuOpen((open) => !open)}
                        className="relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-emerald-700 transition-colors hover:bg-emerald-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 disabled:cursor-not-allowed disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                      >
                        <PanelsTopLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="absolute -right-0.5 -top-0.5 inline-flex h-3 w-3 items-center justify-center rounded-full border border-white bg-emerald-600 text-white shadow-sm dark:border-slate-950">
                          <Plus className="h-2 w-2" aria-hidden="true" />
                        </span>
                      </button>
                      {hiddenMenuOpen && typeof document !== "undefined" && createPortal(
                        <div
                          ref={hiddenPagesMenuRef}
                          role="menu"
                          data-testid="dashboard-hidden-pages-menu-mobile"
                          className="fixed z-[240] min-w-44 overflow-hidden rounded-md border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                          style={{ top: hiddenMenuPos.top, left: hiddenMenuPos.left }}
                        >
                          {hiddenTabs.map((tab) => (
                            <button
                              key={tab.v}
                              type="button"
                              role="menuitem"
                              data-testid={`dashboard-restore-mobile-${tab.v}`}
                              disabled={savingPagePreferences}
                              onClick={() => {
                                onRestoreTab(tab.v);
                                setHiddenMenuOpen(false);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Plus className="h-3.5 w-3.5 text-emerald-600" />
                              {tab.l}
                            </button>
                          ))}
                        </div>,
                        document.body,
                      )}
                    </div>
                  )}
                  {typeof onResetLayout === "function" && (
                    <button
                      type="button"
                      data-testid="btn-reset-layout-mobile"
                      onClick={onResetLayout}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-white/60 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
                      title="Reset tab order, tile order, and expiry list height"
                      aria-label="Reset layout"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {typeof onToggleInfoTiles === "function" && (
                    <button
                      type="button"
                      onClick={() => onToggleInfoTiles(!infoTilesOpen)}
                      title={infoTilesOpen ? "Hide holiday / FII / event tiles" : "Show holiday / FII / event tiles"}
                      aria-label={infoTilesOpen ? "Hide events" : "Show events"}
                      aria-expanded={!!infoTilesOpen}
                      data-testid="btn-toggle-info-tiles-mobile"
                      className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 ${
                        infoTilesOpen
                          ? "bg-emerald-100/70 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200"
                          : "bg-transparent text-slate-600 hover:bg-white/60 hover:text-emerald-800 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-emerald-200"
                      }`}
                    >
                      <ChevronDown
                        className={`h-3 w-3 transition-transform duration-200 ${infoTilesOpen ? "rotate-180" : ""}`}
                        aria-hidden="true"
                      />
                      Events
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {typeof onToggleInfoTiles === "function" && infoTilesOpen && (
        <div
          className="border-t border-slate-100 px-2 py-2 dark:border-slate-800"
          data-testid="mobile-info-tiles-bar"
        >
          <div
            className="min-w-0 relative z-30"
            data-testid="mobile-info-tiles-wrap"
          >
            {infoTiles}
          </div>
        </div>
      )}
    </div>
  );
}
