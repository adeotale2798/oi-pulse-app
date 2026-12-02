import { useMemo, memo, useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine,
} from "recharts";
import { readPositionsBook, subscribePositionsBook } from "@/lib/positionsBook";
import { openOiMarks, formatMarkHover, isMarkNearAtm, strikeKey, peTopKey, ceTopKey } from "@/lib/oiPositionMarks";
import { isPositionMarkGlowActive } from "@/lib/marketTimes";
import { buildAtmDistanceGuides } from "@/lib/atmDistanceGuides";
import DataLoadingState from "@/components/DataLoadingState";

const PUT_GREEN = "#16A34A";
const PUT_LIGHT = "#86EFAC";
const CALL_RED = "#DC2626";
const CALL_LIGHT = "#FCA5A5";

// Keep position P&L popovers inside the chart and use the side with room.
export function getPositionMarkTooltipPosition({
  anchorX,
  anchorY,
  markerHeight = 16,
  tooltipWidth,
  tooltipHeight,
  containerWidth,
  containerHeight,
}) {
  const gutter = 8;
  const gap = 6;
  const availableWidth = Math.max(0, containerWidth - gutter * 2);
  const measuredWidth = Math.min(tooltipWidth, availableWidth);
  const maxLeft = Math.max(gutter, containerWidth - measuredWidth - gutter);
  const left = Math.min(Math.max(anchorX - measuredWidth / 2, gutter), maxLeft);
  const maxTop = Math.max(gutter, containerHeight - tooltipHeight - gutter);
  const aboveTop = anchorY - tooltipHeight - gap;
  const belowTop = anchorY + markerHeight + gap;

  if (aboveTop >= gutter) return { left, top: aboveTop, placement: "above" };
  if (belowTop <= maxTop) return { left, top: belowTop, placement: "below" };
  return {
    left,
    top: Math.min(Math.max(aboveTop, gutter), maxTop),
    placement: "above",
  };
}

function formatOI(v) {
  if (v == null) return "—";
  const abs = Math.abs(v);
  if (abs >= 1e7) return (v / 1e7).toFixed(2) + "Cr";
  if (abs >= 1e5) return (v / 1e5).toFixed(2) + "L";
  if (abs >= 1e3) return (v / 1e3).toFixed(1) + "K";
  return v.toLocaleString();
}

function formatTime(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "—";
  }
}

export default memo(function OIChart({ current, previous, mode, atm, showOI = true, currentTime, prevTime, signalsMap, compact = false, chartKey = "", index: indexProp, expiry: expiryProp, keepPositionMarkGlowAfterClose = true, positionMarkGlowPct = 1, atmDistanceGuidesEnabled = false, atmDistanceGuideIntervalPct = 0.5, loading = false, updating = false }) {
  const spotPrice = current?.price ?? null;
  const spotPriceRef = useRef(spotPrice);
  spotPriceRef.current = spotPrice;
  const [book, setBook] = useState(() => readPositionsBook());
  const [hoverMark, setHoverMark] = useState(null);
  const [positionMarkPinned, setPositionMarkPinned] = useState(false);
  const [positionMarkTooltip, setPositionMarkTooltip] = useState(null);
  const positionMarkTooltipRef = useRef(null);
  const [, setClockTick] = useState(0);
  useEffect(() => subscribePositionsBook(setBook), []);
  useEffect(() => {
    const id = window.setInterval(() => setClockTick((tick) => tick + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const showGlow = isPositionMarkGlowActive(keepPositionMarkGlowAfterClose);
  const indexName = indexProp || current?.index;
  const chartExpiry = expiryProp || current?.expiry;
  const chartAnimationId = `${currentTime || current?.timestamp || ""}|${prevTime || previous?.timestamp || ""}|${showOI ? "oi" : "change"}`;
  const posMarks = useMemo(() => {
    if (!book || book.kite_connected === false || book.token_issue) return [];
    return openOiMarks(book?.positions, indexName, chartExpiry);
  }, [book, indexName, chartExpiry]);
  const activeHoverMark = hoverMark
    ? posMarks.find((mark) => mark.strike === hoverMark.strike && mark.side === hoverMark.side)
    : null;
  useLayoutEffect(() => {
    if (!hoverMark || !activeHoverMark) {
      setPositionMarkTooltip(null);
      return undefined;
    }

    const wrapper = wrapRef.current;
    const tooltip = positionMarkTooltipRef.current;
    if (!wrapper || !tooltip) return undefined;

    const placeTooltip = () => {
      const wrapperRect = wrapper.getBoundingClientRect();
      const tooltipRect = tooltip.getBoundingClientRect();
      const next = getPositionMarkTooltipPosition({
        anchorX: Number.isFinite(hoverMark.left) ? hoverMark.left : wrapperRect.width / 2,
        anchorY: Number.isFinite(hoverMark.top) ? hoverMark.top : 12,
        markerHeight: hoverMark.markerHeight || 16,
        tooltipWidth: tooltipRect.width,
        tooltipHeight: tooltipRect.height,
        containerWidth: wrapperRect.width,
        containerHeight: wrapperRect.height,
      });
      setPositionMarkTooltip((current) => (
        current
        && current.left === next.left
        && current.top === next.top
        && current.placement === next.placement
          ? current
          : next
      ));
    };

    placeTooltip();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(placeTooltip);
    observer.observe(wrapper);
    observer.observe(tooltip);
    return () => observer.disconnect();
  }, [hoverMark, activeHoverMark]);
  const markByStrike = useMemo(() => {
    const pe = new Map();
    const ce = new Map();
    for (const m of posMarks) {
      const k = strikeKey(m.strike);
      if (!k) continue;
      if (m.side === "CE") ce.set(k, m);
      else pe.set(k, m);
    }
    return { pe, ce };
  }, [posMarks]);
  const data = useMemo(() => {
    if (!current) return [];
    const prevMap = new Map();
    (previous?.strikes || []).forEach((s) => {
      const k = strikeKey(s.strike);
      if (k) prevMap.set(k, s);
    });
    return current.strikes.map((s) => {
      const p = prevMap.get(strikeKey(s.strike));
      const peNow = Number(s.pe_oi ?? 0);
      const ceNow = Number(s.ce_oi ?? 0);
      // If previous snapshot exists but this strike is missing, treat prev as 0
      // (new strike = full OI as build). If no previous at all, delta = 0.
      const pePrev = previous
        ? Number(p?.pe_oi ?? 0)
        : peNow;
      const cePrev = previous
        ? Number(p?.ce_oi ?? 0)
        : ceNow;
      const peDelta = peNow - pePrev;
      const ceDelta = ceNow - cePrev;

      // For stacked-change visualization we split each side into three segments:
      //   base    = min(prev, now)                    → solid bar (OI that stayed)
      //   up      = max(0, now - prev)                → striped segment on top (fresh OI written)
      //   down    = max(0, prev - now)                → outlined segment on top (OI unwound)
      // Total stack height equals the LATER-OF (prev, now), matching Sensibull's
      // "start-of-window bar overlayed with change" grouped-bar layout.
      const peBase = Math.min(peNow, pePrev);
      const peUp = peDelta > 0 ? peDelta : 0;
      const peDown = peDelta < 0 ? -peDelta : 0;
      const ceBase = Math.min(ceNow, cePrev);
      const ceUp = ceDelta > 0 ? ceDelta : 0;
      const ceDown = ceDelta < 0 ? -ceDelta : 0;
      const strike = strikeKey(s.strike);
      if (!strike) return null;
      return {
        strike,
        pe_now: peNow,
        pe_prev: pePrev,
        ce_now: ceNow,
        ce_prev: cePrev,
        pe_delta: peDelta,
        ce_delta: ceDelta,
        pe_base: peBase,
        pe_up: peUp,
        pe_down: peDown,
        ce_base: ceBase,
        ce_up: ceUp,
        ce_down: ceDown,
        pe_tag: markByStrike.pe.get(strike)?.tag || null,
        ce_tag: markByStrike.ce.get(strike)?.tag || null,
        pe_pos: markByStrike.pe.get(strike) || null,
        ce_pos: markByStrike.ce.get(strike) || null,
      };
    }).filter(Boolean);
  }, [current, previous, markByStrike]);
  const atmDistanceGuides = useMemo(() => buildAtmDistanceGuides({
    atm,
    strikes: data.map((item) => item.strike),
    intervalPct: atmDistanceGuideIntervalPct,
  }), [atm, data, atmDistanceGuideIntervalPct]);

  const [pressHold, setPressHold] = useState(false);
  const [touchTooltip, setTouchTooltip] = useState(false);
  const pressOrigin = useRef({ x: 0, y: 0 });
  const wrapRef = useRef(null);
  const [chartInitialDimension, setChartInitialDimension] = useState(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  useLayoutEffect(() => {
    if (!data.length) {
      setChartInitialDimension(null);
      return undefined;
    }

    const container = wrapRef.current;
    if (!container) return undefined;

    // Recharts starts at -1 by default; seed it from the real box before mounting the chart.
    const setMeasuredDimension = (width, height) => {
      if (width <= 0 || height <= 0) return false;
      setChartInitialDimension({ width: Math.round(width), height: Math.round(height) });
      return true;
    };
    const rect = container.getBoundingClientRect();
    if (setMeasuredDimension(rect.width, rect.height)) return undefined;
    if (typeof ResizeObserver === "undefined") return undefined;

    const observer = new ResizeObserver(([entry]) => {
      if (setMeasuredDimension(entry.contentRect.width, entry.contentRect.height)) {
        observer.disconnect();
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [data.length]);
  useEffect(() => {
    if (!positionMarkPinned) return undefined;
    const closeOutsideChart = (event) => {
      if (!wrapRef.current?.contains(event.target)) {
        setPositionMarkPinned(false);
        setHoverMark(null);
      }
    };
    document.addEventListener("pointerdown", closeOutsideChart);
    return () => document.removeEventListener("pointerdown", closeOutsideChart);
  }, [positionMarkPinned]);
  const showPositionMark = useCallback((mark) => {
    if (!positionMarkPinned) setHoverMark(mark);
  }, [positionMarkPinned]);
  const clearPositionMark = useCallback(() => {
    if (!positionMarkPinned) setHoverMark(null);
  }, [positionMarkPinned]);
  const pinPositionMark = useCallback((mark) => {
    setHoverMark(mark);
    setPositionMarkPinned(true);
  }, []);
  const dismissPositionMark = useCallback(() => {
    setHoverMark(null);
    setPositionMarkPinned(false);
  }, []);
  const markShape = useMemo(() => {
    const make = (segment, side) => (props) => (
      <g>
        <BarSeg {...props} />
        <PosMark
          {...props}
          segment={segment}
          side={side}
          showOI={showOI}
          compact={compact}
          spotPriceRef={spotPriceRef}
          showGlow={showGlow}
          positionMarkGlowPct={positionMarkGlowPct}
          wrapRef={wrapRef}
          dataRef={dataRef}
          onHover={showPositionMark}
          onPin={pinPositionMark}
          onDismiss={clearPositionMark}
        />
      </g>
    );
    return {
      pe_base: make("pe_base", "PE"),
      pe_up: make("pe_up", "PE"),
      pe_down: make("pe_down", "PE"),
      pe_delta: make("pe_delta", "PE"),
      ce_base: make("ce_base", "CE"),
      ce_up: make("ce_up", "CE"),
      ce_down: make("ce_down", "CE"),
      ce_delta: make("ce_delta", "CE"),
    };
  }, [showOI, compact, showGlow, positionMarkGlowPct, showPositionMark, pinPositionMark, clearPositionMark]);

  if (!data.length) {
    return (
      <div className={`${compact ? "h-[280px]" : "h-96"} rounded-md border border-slate-200 bg-white/70 dark:border-slate-700 dark:bg-slate-900/40`}>
        {loading ? (
          <DataLoadingState variant="panel" label="Brewing OI data…" />
        ) : (
          <div
            role="status"
            data-testid="oi-chart-unavailable"
            className="flex h-full min-h-[10rem] flex-col items-center justify-center gap-1 px-4 text-center text-sm text-slate-500 dark:text-slate-300"
          >
            <span className="font-medium text-slate-700 dark:text-slate-100">Live OI data is unavailable</span>
            <span className="text-xs">No current snapshot is available. Check the feed status above.</span>
          </div>
        )}
      </div>
    );
  }

  const ct = currentTime || current?.timestamp;
  const pt = prevTime || previous?.timestamp;
  const hasMarks = data.some((d) => d.pe_tag || d.ce_tag);
  const tickEvery = compact && data.length > 12 ? 1 : 0;
  const chartH = compact ? "h-[280px]" : "h-[440px]";
  const baseTopPad = hasMarks ? (compact ? 36 : 44) : (compact ? 28 : 28);
  const hasDistanceGuides = atmDistanceGuidesEnabled && atmDistanceGuides.length > 0;
  // Reserve space above the plot for outside labels only while the guides are active.
  const topPad = hasDistanceGuides ? Math.max(baseTopPad, 36) : baseTopPad;

  const endPressHold = () => setPressHold(false);
  const onChartPointerDown = (e) => {
    if (!compact) return;
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
    setTouchTooltip(true);
    setPressHold(true);
    pressOrigin.current = { x: e.clientX, y: e.clientY };
  };
  const onChartPointerMove = (e) => {
    if (!compact || !pressHold) return;
    const dx = e.clientX - pressOrigin.current.x;
    const dy = e.clientY - pressOrigin.current.y;
    if (dx * dx + dy * dy > 36) setPressHold(false);
  };

  return (
    <div className="w-full relative z-20 isolate overflow-visible" data-testid="oi-chart">
      {updating ? (
        <DataLoadingState
          variant="inline"
          label="Updating…"
          className="absolute right-2 top-2 z-30 rounded-sm bg-white/90 px-2 py-1 dark:bg-slate-900/90"
        />
      ) : null}
      <div
        ref={wrapRef}
        className={`w-full ${chartH} touch-manipulation relative overflow-visible`}
        onPointerDown={(e) => {
          onChartPointerDown(e);
          if (!e.target.closest?.("[data-testid^='oi-pos-mark-']")) dismissPositionMark();
        }}
        onPointerMove={onChartPointerMove}
        onPointerUp={endPressHold}
        onPointerCancel={endPressHold}
        onPointerLeave={() => { endPressHold(); }}
        onMouseLeave={clearPositionMark}
        onLostPointerCapture={endPressHold}
      >
        {chartInitialDimension && (
        <ResponsiveContainer width="100%" height="100%" debounce={50} initialDimension={chartInitialDimension}>
          <BarChart
            key={chartKey || undefined}
            data={data}
            margin={compact ? { top: topPad, right: 8, left: 0, bottom: 12 } : { top: topPad, right: 20, left: 10, bottom: 20 }}
            barCategoryGap={compact ? "12%" : "18%"}
          >
            {/* SVG patterns for the "increase" striped fills and the "decrease" outlined bars. */}
            <defs>
              <pattern id="pe-stripes" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
                <rect width="6" height="6" fill={PUT_LIGHT} />
                <line x1="0" y1="0" x2="0" y2="6" stroke={PUT_GREEN} strokeWidth="3" />
              </pattern>
              <pattern id="ce-stripes" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
                <rect width="6" height="6" fill={CALL_LIGHT} />
                <line x1="0" y1="0" x2="0" y2="6" stroke={CALL_RED} strokeWidth="3" />
              </pattern>
            </defs>
            <CartesianGrid stroke="#E2E8F0" vertical={false} />
            <XAxis
              dataKey="strike"
              tick={{ fontSize: compact ? 9 : 11, fill: "#475569" }}
              axisLine={{ stroke: "#CBD5E1" }}
              tickLine={false}
              angle={compact ? -35 : -40}
              textAnchor="end"
              height={compact ? 52 : 60}
              interval={tickEvery}
              tickMargin={compact ? 6 : 4}
            />
            <YAxis
              tick={{ fontSize: compact ? 9 : 11, fill: "#475569" }}
              axisLine={{ stroke: "#CBD5E1" }}
              tickLine={false}
              tickFormatter={formatOI}
              width={compact ? 40 : 64}
              hide={false}
              label={compact ? undefined : {
                value: "Call / Put OI",
                angle: -90,
                position: "insideLeft",
                style: { fill: "#64748B", fontSize: 11, textAnchor: "middle" },
                offset: 10,
              }}
            />
            <Tooltip
              cursor={compact ? false : { fill: "rgba(148,163,184,0.12)" }}
              allowEscapeViewBox={{ x: true, y: true }}
              offset={compact ? 8 : 10}
              wrapperStyle={{ pointerEvents: "none", outline: "none", background: "transparent", border: "none", boxShadow: "none", zIndex: 50 }}
              isAnimationActive={false}
              active={touchTooltip ? pressHold : undefined}
              content={
                <CustomTooltip
                  mode={mode}
                  atm={atm}
                  currentTime={ct}
                  prevTime={pt}
                  showOI={showOI}
                  compact={compact}
                />
              }
            />
            <Legend
              verticalAlign="bottom"
              wrapperStyle={{ zIndex: 0 }}
              content={<CustomLegend showOI={showOI} compact={compact} hasMarks={hasMarks} />}
            />
            {hasDistanceGuides && atmDistanceGuides.map((guide) => (
              <ReferenceLine
                key={`${guide.direction}-${guide.distancePct}`}
                x={guide.strike}
                stroke="#64748B"
                strokeDasharray="2 4"
                strokeWidth={1}
                label={{
                  value: guide.label,
                  position: "top",
                  fill: "#475569",
                  fontSize: compact ? 8 : 9,
                  fontFamily: "JetBrains Mono",
                  offset: compact ? 10 : 12,
                }}
              />
            ))}
            {atm && (
              <ReferenceLine
                x={atm}
                stroke="#0F172A"
                strokeDasharray="4 4"
                strokeWidth={1.2}
                label={{
                  value: compact
                    ? `ATM ${atm}`
                    : (spotPrice
                    ? `ATM ${atm}  ·  ₹${Number(spotPrice).toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                    : `ATM ${atm}`),
                  position: "insideTop",
                  fill: "#0F172A",
                  fontSize: compact ? 10 : 11,
                  fontWeight: 600,
                  fontFamily: "JetBrains Mono",
                }}
              />
            )}
            {showOI ? (
              <>
                {/* Show OI ON → Sensibull-style stacked bars: solid CURRENT (or PREVIOUS-if-smaller)
                    base + a small "Increase" striped segment OR "Decrease" outlined segment on top.
                    Total height = max(now, prev). Legend has 6 items (Put OI · Increase · Decrease · Call OI · Increase · Decrease). */}
                <Bar dataKey="pe_base" stackId="pe" name="Put OI" fill={PUT_GREEN} isAnimationActive animationId={chartAnimationId} animationDuration={420} animationEasing="ease-out" shape={hasMarks ? markShape.pe_base : undefined} />
                <Bar dataKey="pe_up" stackId="pe" name="Put Increase" fill="url(#pe-stripes)" isAnimationActive animationId={chartAnimationId} animationDuration={420} animationEasing="ease-out" shape={hasMarks ? markShape.pe_up : undefined} />
                <Bar dataKey="pe_down" stackId="pe" name="Put Decrease" fill="rgba(255,255,255,0)" stroke={PUT_GREEN} strokeWidth={1.5} isAnimationActive animationId={chartAnimationId} animationDuration={420} animationEasing="ease-out" shape={hasMarks ? markShape.pe_down : undefined} />
                <Bar dataKey="ce_base" stackId="ce" name="Call OI" fill={CALL_RED} isAnimationActive animationId={chartAnimationId} animationDuration={420} animationEasing="ease-out" shape={hasMarks ? markShape.ce_base : undefined} />
                <Bar dataKey="ce_up" stackId="ce" name="Call Increase" fill="url(#ce-stripes)" isAnimationActive animationId={chartAnimationId} animationDuration={420} animationEasing="ease-out" shape={hasMarks ? markShape.ce_up : undefined} />
                <Bar dataKey="ce_down" stackId="ce" name="Call Decrease" fill="rgba(255,255,255,0)" stroke={CALL_RED} strokeWidth={1.5} isAnimationActive animationId={chartAnimationId} animationDuration={420} animationEasing="ease-out" shape={hasMarks ? markShape.ce_down : undefined} />
              </>
            ) : (
              <>
                {/* Show OI OFF → render ONLY the CHANGE (signed delta) bars. Positive = up = increase,
                    Negative = down = decrease. y=0 baseline for clarity. */}
                <ReferenceLine y={0} stroke="#94A3B8" strokeWidth={1} />
                <Bar dataKey="pe_delta" name="Put OI Change" fill={PUT_GREEN} isAnimationActive animationId={chartAnimationId} animationDuration={420} animationEasing="ease-out" shape={hasMarks ? markShape.pe_delta : undefined} />
                <Bar dataKey="ce_delta" name="Call OI Change" fill={CALL_RED} isAnimationActive animationId={chartAnimationId} animationDuration={420} animationEasing="ease-out" shape={hasMarks ? markShape.ce_delta : undefined} />
              </>
            )}
          </BarChart>
        </ResponsiveContainer>
        )}
        {hoverMark && activeHoverMark ? (
          <div
            ref={positionMarkTooltipRef}
            className="pointer-events-none absolute z-40 min-w-[9.5rem] max-w-[calc(100vw-1rem)] rounded-md border px-2.5 py-1.5 shadow-lg"
            style={{
              left: `${positionMarkTooltip?.left ?? Math.max(8, hoverMark.left ?? 8)}px`,
              top: `${positionMarkTooltip?.top ?? Math.max(8, (hoverMark.top ?? 12) - 6)}px`,
              background: activeHoverMark.pnl >= 0 ? "#ECFDF5" : "#FEF2F2",
              borderColor: activeHoverMark.pnl >= 0 ? "#6EE7B7" : "#FECACA",
              pointerEvents: positionMarkPinned ? "auto" : "none",
            }}
            data-placement={positionMarkTooltip?.placement || "above"}
            data-testid="oi-pos-mark-hover"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="font-mono-data text-[10px] font-semibold text-slate-700">{activeHoverMark.strike} {activeHoverMark.side}</div>
              {positionMarkPinned ? (
                <button
                  type="button"
                  aria-label="Close position P&L"
                  data-testid="oi-pos-mark-dismiss"
                  className="-mr-1 -mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded text-sm leading-none text-slate-500 hover:bg-black/5 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
                  onClick={(event) => {
                    event.stopPropagation();
                    dismissPositionMark();
                  }}
                >
                  ×
                </button>
              ) : null}
            </div>
            <div className="text-[11px] text-slate-800">{formatMarkHover(activeHoverMark).split(" · ")[0]}</div>
            <div className={`text-[12px] font-semibold tabular-nums ${activeHoverMark.pnl >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
              {formatMarkHover(activeHoverMark).split(" · ")[1] || ""}
            </div>
          </div>
        ) : null}
      </div>
      {signalsMap && signalsMap.size > 0 && (
        <div className="w-full pl-[70px] pr-[20px] mt-1" data-testid="signal-strip">
          <div className="flex" style={{ gap: 0 }}>
            {data.map((d) => {
              const sig = signalsMap.get(d.strike);
              return (
                <div key={d.strike} className="flex-1 flex flex-col items-center gap-0.5 min-w-0">
                  {sig?.ce?.map((t, i) => (
                    <SignalIcon key={`ce-${i}`} tag={t} side="CE" />
                  ))}
                  {sig?.pe?.map((t, i) => (
                    <SignalIcon key={`pe-${i}`} tag={t} side="PE" />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});

function BarSeg({ x, y, width, height, fill, stroke, strokeWidth, opacity }) {
  const h = Number(height) || 0;
  const yy = Number(y) || 0;
  const w = Math.max(0, Number(width) || 0);
  const xx = Number(x) || 0;
  if (!Number.isFinite(xx) || !Number.isFinite(yy)) return null;
  return (
    <rect
      x={xx}
      y={h < 0 ? yy + h : yy}
      width={w}
      height={Math.abs(h)}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      opacity={opacity}
    />
  );
}

function pinHover(wrapRef, el, mark, onHover) {
  if (!mark) return onHover?.(null);
  const wrap = wrapRef?.current;
  if (!wrap || !el) return onHover?.(mark);
  const wr = wrap.getBoundingClientRect();
  const br = el.getBoundingClientRect();
  onHover?.({
    ...mark,
    left: br.left - wr.left + br.width / 2,
    top: br.top - wr.top,
    markerHeight: br.height,
  });
}

function PosMark({ x, y, width, height, payload, index, segment, side, showOI, compact, spotPriceRef, showGlow, positionMarkGlowPct, wrapRef, onHover, onPin, onDismiss, dataRef }) {
  const row = payload || dataRef?.current?.[index];
  if (!row || x == null || y == null || !Number.isFinite(Number(x))) return null;
  const pos = side === "CE" ? row.ce_pos : row.pe_pos;
  if (!pos?.tag) return null;
  const top = showOI
    ? (side === "CE" ? ceTopKey(row) : peTopKey(row))
    : (side === "CE" ? "ce_delta" : "pe_delta");
  if (segment !== top) return null;
  const r = compact ? 8 : 9;
  const cx = Number(x) + Number(width || 0) / 2;
  const topY = Math.min(Number(y) || 0, (Number(y) || 0) + (Number(height) || 0));
  let cy = topY - r - 2;
  if (cy < r + 1) cy = r + 1;
  const sold = pos.tag === "S";
  const configuredPct = Number(positionMarkGlowPct);
  const nearAtm = isMarkNearAtm(pos, spotPriceRef?.current, (Number.isFinite(configuredPct) && configuredPct > 0 ? configuredPct : 1) / 100);
  return (
    <g
      data-testid={`oi-pos-mark-${pos.side}-${pos.strike}`}
      role="button"
      tabIndex={0}
      aria-label={`${pos.strike} ${pos.side}, ${formatMarkHover(pos)}`}
      style={{ pointerEvents: "auto", cursor: "pointer" }}
      onMouseEnter={(e) => pinHover(wrapRef, e.currentTarget, pos, onHover)}
      onMouseLeave={onDismiss}
      onFocus={(e) => pinHover(wrapRef, e.currentTarget, pos, onHover)}
      onBlur={onDismiss}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pinHover(wrapRef, e.currentTarget, pos, onPin);
        }
      }}
      onClick={(e) => {
        e.stopPropagation();
        pinHover(wrapRef, e.currentTarget, pos, onPin);
      }}
    >
      <circle cx={cx} cy={cy} r={r + (compact ? 3 : 2)} fill="transparent" />
      {nearAtm && showGlow ? (
        <circle
          cx={cx}
          cy={cy}
          r={r + (compact ? 1.5 : 2)}
          fill={sold ? "#DC2626" : "#2563EB"}
          className={`oi-position-mark-glow ${sold ? "oi-position-mark-glow-short" : "oi-position-mark-glow-long"}`}
          data-testid={`oi-pos-mark-${pos.side}-${pos.strike}-aura`}
        />
      ) : null}
      <circle cx={cx} cy={cy} r={r} fill={sold ? "#DC2626" : "#2563EB"} stroke="#fff" strokeWidth={1.4} />
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        dominantBaseline="central"
        fill="#fff"
        fontSize={compact ? 8 : 10}
        fontWeight={800}
        fontFamily="Outfit, system-ui, sans-serif"
      >
        {pos.tag}
      </text>
    </g>
  );
}

function SignalIcon({ tag, side }) {
  const isCall = side === "CE";
  const cfg = {
    institution: { emoji: "🏦", cls: isCall ? "bg-rose-100 text-rose-700 border-rose-300" : "bg-emerald-100 text-emerald-700 border-emerald-300" },
    "gamma-wall": { emoji: "🚧", cls: isCall ? "bg-rose-100 text-rose-700 border-rose-300" : "bg-emerald-100 text-emerald-700 border-emerald-300" },
    velocity:    { emoji: "🔥", cls: isCall ? "bg-rose-100 text-rose-700 border-rose-300" : "bg-emerald-100 text-emerald-700 border-emerald-300" },
  }[tag.type] || { emoji: "•", cls: "bg-slate-100 text-slate-700 border-slate-300" };
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border text-[9px] leading-none px-1 py-0.5 whitespace-nowrap ${cfg.cls}`}
      title={`${side} · ${tag.tooltip}`}
      data-testid={`chart-signal-${tag.type}-${side}`}
    >
      <span className="text-[10px]">{cfg.emoji}</span>
      <span className="ml-0.5 font-semibold">{side}</span>
    </span>
  );
}

function CustomTooltip({ active, payload, label, atm, currentTime, prevTime, showOI, compact }) {
  if (!active || !payload || !payload.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  const isAtm = atm === d.strike;
  const ctLbl = formatTime(currentTime);
  const ptLbl = formatTime(prevTime);
  const peChg = `${d.pe_delta >= 0 ? "+" : ""}${formatOI(d.pe_delta)}`;
  const ceChg = `${d.ce_delta >= 0 ? "+" : ""}${formatOI(d.ce_delta)}`;
  if (compact) {
    return (
      <div
        className="pointer-events-none rounded-md border border-slate-200/50 bg-white/65 backdrop-blur-[2px] shadow-sm px-2 py-1.5 text-[10px] min-w-0 max-w-[10.5rem]"
        data-testid="oi-tooltip"
      >
        <div className="font-semibold text-slate-900 mb-1 leading-tight">
          Strike {label} {isAtm && <span className="text-[9px] text-amber-700 ml-0.5">ATM</span>}
        </div>
        <div className="space-y-0.5 font-mono-data">
          <TipRow color={PUT_GREEN} label="Put chg" value={peChg} deltaPositive={d.pe_delta >= 0} isDelta compact />
          <TipRow color={CALL_RED} label="Call chg" value={ceChg} deltaPositive={d.ce_delta >= 0} isDelta compact />
        </div>
      </div>
    );
  }
  return (
    <div className="bg-white border border-slate-200 rounded-md shadow-xl px-4 py-3 text-xs min-w-[240px]" data-testid="oi-tooltip">
      <div className="font-semibold text-slate-900 mb-2 text-sm">
        Strike {label} {isAtm && <span className="text-[10px] text-amber-600 ml-1">ATM</span>}
      </div>
      <div className="space-y-1.5 font-mono-data">
        {showOI ? (
          <>
            {/* Show OI ON → sensibull-style detail: previous OI + change + current OI on one row per side */}
            <TipRow color={PUT_GREEN} label={`Put OI at ${ptLbl}`} value={formatOI(d.pe_prev)} />
            <TipRow color={PUT_GREEN} label="Put OI chg" value={peChg} deltaPositive={d.pe_delta >= 0} isDelta />
            <TipRow color={PUT_GREEN} label={`Put OI at ${ctLbl}`} value={formatOI(d.pe_now)} muted />
            <div className="h-px bg-slate-100 my-1" />
            <TipRow color={CALL_RED} label={`Call OI at ${ptLbl}`} value={formatOI(d.ce_prev)} />
            <TipRow color={CALL_RED} label="Call OI chg" value={ceChg} deltaPositive={d.ce_delta >= 0} isDelta />
            <TipRow color={CALL_RED} label={`Call OI at ${ctLbl}`} value={formatOI(d.ce_now)} muted />
          </>
        ) : (
          <>
            {/* Show OI OFF → just the signed delta */}
            <TipRow color={PUT_GREEN} label="Put OI chg" value={peChg} deltaPositive={d.pe_delta >= 0} isDelta />
            <TipRow color={CALL_RED} label="Call OI chg" value={ceChg} deltaPositive={d.ce_delta >= 0} isDelta />
          </>
        )}
      </div>
    </div>
  );
}

function TipRow({ color, label, value, muted, isDelta, deltaPositive, compact }) {
  return (
    <div className={`flex items-center justify-between ${compact ? "gap-2" : "gap-4"}`}>
      <div className="flex items-center gap-2">
        <span className={`${compact ? "w-2 h-2" : "w-2.5 h-2.5"} rounded-sm`} style={{ background: color }} />
        <span className={muted ? "text-slate-500" : "text-slate-700"}>{label}</span>
      </div>
      <span
        className={
          isDelta
            ? deltaPositive
              ? "text-emerald-600 font-semibold"
              : "text-rose-600 font-semibold"
            : "text-slate-900 font-medium"
        }
      >
        {value}
      </span>
    </div>
  );
}

function CustomLegend({ showOI, compact, hasMarks }) {
  const items = showOI
    ? [
        { label: "Put OI", swatch: <span className="w-3 h-3 inline-block rounded-sm" style={{ background: PUT_GREEN }} /> },
        { label: "Increase", swatch: <SwatchStripe color={PUT_GREEN} light={PUT_LIGHT} /> },
        { label: "Decrease", swatch: <SwatchOutline color={PUT_GREEN} /> },
        { label: "Call OI", swatch: <span className="w-3 h-3 inline-block rounded-sm" style={{ background: CALL_RED }} /> },
        { label: "Increase", swatch: <SwatchStripe color={CALL_RED} light={CALL_LIGHT} /> },
        { label: "Decrease", swatch: <SwatchOutline color={CALL_RED} /> },
      ]
    : [
        { label: "Put OI chg", swatch: <span className="w-3 h-3 inline-block rounded-sm" style={{ background: PUT_GREEN }} /> },
        { label: "Call OI chg", swatch: <span className="w-3 h-3 inline-block rounded-sm" style={{ background: CALL_RED }} /> },
      ];
  return (
    <div className={`${compact ? "pt-1 text-[10px]" : "pt-3 text-xs"} text-slate-600`} style={{ fontFamily: "Outfit" }} data-testid="oi-legend">
      <div className="flex items-center justify-center gap-x-5 gap-y-2 flex-wrap">
        {items.map((it, i) => (
          <div key={i} className="flex items-center gap-1.5">
            {it.swatch}
            <span>{it.label}</span>
          </div>
        ))}
        {hasMarks ? (
          <>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-[9px] font-extrabold text-white">L</span>
              <span>Long</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-[9px] font-extrabold text-white">S</span>
              <span>Short</span>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

function SwatchStripe({ color, light }) {
  return (
    <span
      className="w-3 h-3 inline-block rounded-sm"
      style={{
        backgroundImage: `repeating-linear-gradient(45deg, ${color} 0 2px, ${light} 2px 4px)`,
      }}
    />
  );
}

function SwatchOutline({ color }) {
  return (
    <span
      className="w-3 h-3 inline-block rounded-sm"
      style={{ background: "transparent", border: `1.5px solid ${color}` }}
    />
  );
}
