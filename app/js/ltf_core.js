// Pure helpers shared by the browser app and the Node snapshot builder.
// No DOM and no Node APIs here, so both sides compute the exact same numbers.

export const HOUR_MS = 3600000;
const SQRT_8_OVER_PI = Math.sqrt(8 / Math.PI);

// Recovers the per-4H-bar sigma the LTF engine used for its probability HUD.
// The engine does not output it, so we recompute it the same way and then prove the
// match by re-running the engine's own probability function against the engine output.
export function sigma4hBar(feeds, out, { atr, computeCalibratedProbabilities }) {
  const hud = out?.calibrated_probability_hud;
  if (!hud) return null;
  try {
    const decisionMs = Date.parse(out.decision_timestamp_utc);
    const closed = feeds.bars4h.filter(b => b.t + 4 * HOUR_MS <= decisionMs);
    const k = closed.length - 1;
    const sigma = (atr(closed, 20)[k] / closed[k].c) / SQRT_8_OVER_PI;
    const check = computeCalibratedProbabilities(out.price_usd, sigma, 4);
    if (check && JSON.stringify(check.horizons) === JSON.stringify(hud.horizons)) {
      return { sigma, exact: true };
    }
  } catch { /* fall through to the rounded estimate */ }
  return sigmaFromHud(hud);
}

// Fallback when the feeds are not available: back out sigma from the engine's rounded 7D figure.
export function sigmaFromHud(hud) {
  const s7 = hud?.horizons?.d7?.sigma_1sd_pct;
  if (!(s7 > 0)) return null;
  return { sigma: (s7 / 100 / Math.sqrt(168)) * 2, exact: false };
}

// Touch probability (%) of one price level within `hours`, computed by the engine's own function.
// The engine reports touch odds only at 48H and 7D, so the bar length is rescaled to map any
// horizon onto its 48H slot: sigmaPerHour' * sqrt(48) == sigmaPerHour * sqrt(hours).
export function touchPct(computeCalibratedProbabilities, price, sigmaBar, level, hours) {
  if (!(price > 0) || !(sigmaBar > 0) || !(level > 0) || level === price) return null;
  const up = level > price;
  const res = computeCalibratedProbabilities(price, sigmaBar, (4 * 48) / hours, {
    targetUp: up ? level : price * 2,
    targetDn: up ? price / 2 : level,
  });
  const race = res?.custom_barrier_race;
  if (!race) return null;
  return up ? race.touch_up_48h_pct : race.touch_dn_48h_pct;
}

// Which barrier is hit first (engine's zero-parameter race).
export function raceFirst(computeCalibratedProbabilities, price, sigmaBar, upLevel, dnLevel) {
  if (!(upLevel > price) || !(dnLevel > 0) || !(dnLevel < price)) return null;
  const res = computeCalibratedProbabilities(price, sigmaBar, 4, { targetUp: upLevel, targetDn: dnLevel });
  const race = res?.custom_barrier_race;
  return race ? { up: race.prob_hit_up_first_pct, dn: race.prob_hit_dn_first_pct } : null;
}

// Closed 1H closes from 15m bars (an hour counts only when all four 15m bars exist).
export function hourlyCloses(bars15m, maxHours = 24 * 14) {
  const t = [], c = [];
  let bucket = null, count = 0, last = 0;
  const flush = () => { if (bucket !== null && count === 4) { t.push(bucket * HOUR_MS + HOUR_MS); c.push(last); } };
  for (const b of bars15m) {
    const bk = Math.floor(b.t / HOUR_MS);
    if (bk !== bucket) { flush(); bucket = bk; count = 0; }
    count++; last = b.c;
  }
  flush();
  const from = Math.max(0, t.length - maxHours);
  return { t: t.slice(from), c: c.slice(from) };
}

// Rolling 24H change, high and low from closed 15m bars.
export function stats24h(bars15m) {
  const n = bars15m.length;
  if (n < 97) return null;
  const win = bars15m.slice(n - 96);
  let high = -Infinity, low = Infinity;
  for (const b of win) { if (b.h > high) high = b.h; if (b.l < low) low = b.l; }
  const ref = bars15m[n - 97].c, last = bars15m[n - 1].c;
  return {
    last_usd: last,
    as_of_ms: bars15m[n - 1].t + 15 * 60000,
    change_pct: +(((last / ref) - 1) * 100).toFixed(2),
    high_usd: high,
    low_usd: low,
  };
}
