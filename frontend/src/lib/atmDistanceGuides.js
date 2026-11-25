export const ATM_DISTANCE_GUIDE_MIN_INTERVAL_PCT = 0.25;
export const ATM_DISTANCE_GUIDE_MAX_INTERVAL_PCT = 2;

export function isValidAtmDistanceGuideInterval(value) {
  const interval = Number(value);
  return Number.isFinite(interval)
    && interval >= ATM_DISTANCE_GUIDE_MIN_INTERVAL_PCT
    && interval <= ATM_DISTANCE_GUIDE_MAX_INTERVAL_PCT
    && Math.abs(interval * 4 - Math.round(interval * 4)) < 1e-8;
}

function formatPercent(value) {
  return Number(value.toFixed(2)).toString();
}

export function buildAtmDistanceGuides({ atm, strikes, intervalPct }) {
  const atmValue = Number(atm);
  if (!Number.isFinite(atmValue) || atmValue <= 0 || !isValidAtmDistanceGuideInterval(intervalPct)) {
    return [];
  }

  const visibleStrikes = Array.from(new Set(
    (Array.isArray(strikes) ? strikes : [])
      .map(Number)
      .filter((strike) => Number.isFinite(strike) && strike > 0),
  )).sort((a, b) => a - b);
  if (!visibleStrikes.length) return [];

  const interval = Number(intervalPct);
  const minStrike = visibleStrikes[0];
  const maxStrike = visibleStrikes[visibleStrikes.length - 1];
  const maxStepsByDirection = new Map([
    [-1, Math.floor(((atmValue - minStrike) / atmValue * 100) / interval + 0.5 + 1e-8)],
    [1, Math.floor(((maxStrike - atmValue) / atmValue * 100) / interval + 0.5 + 1e-8)],
  ]);
  const stepCount = Math.max(...maxStepsByDirection.values());
  const occupiedStrikes = new Set();
  const guides = [];

  // Extend to each visible edge, rounding the final interval to its nearest listed strike.
  for (let step = 1; step <= stepCount; step += 1) {
    const distancePct = Number((interval * step).toFixed(2));
    for (const direction of [-1, 1]) {
      if (step > maxStepsByDirection.get(direction)) continue;
      const rawTarget = atmValue * (1 + (direction * distancePct) / 100);
      const target = Math.max(minStrike, Math.min(maxStrike, rawTarget));

      let nearest = null;
      let nearestDistance = Infinity;
      for (const strike of visibleStrikes) {
        const distance = Math.abs(strike - target);
        const tieBreaksOutward = distance === nearestDistance
          && (direction < 0 ? strike < nearest : strike > nearest);
        if (distance < nearestDistance || tieBreaksOutward) {
          nearest = strike;
          nearestDistance = distance;
        }
      }

      if (
        nearest == null
        || nearest === atmValue
        || (direction < 0 && nearest >= atmValue)
        || (direction > 0 && nearest <= atmValue)
        || occupiedStrikes.has(nearest)
      ) continue;

      occupiedStrikes.add(nearest);
      guides.push({
        strike: nearest,
        direction,
        distancePct,
        label: `${direction > 0 ? "+" : "-"}${formatPercent(distancePct)}%`,
      });
    }
  }

  return guides;
}
