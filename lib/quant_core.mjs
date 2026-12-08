// Shared zero-dependency quantitative core for BTC Analysis engines.
// Strict causal conventions:
//   1. Indicators at index i only read bars[0..i].
//   2. Backtest weight w[i] (decided at close of bar i) harvests return of bar i+1.
//   3. Live fetchers strictly discard unclosed bars and paginate >= 1200 bars so EMA(200) converges.

export function ema(values, period) {
  const k = 2 / (period + 1);
  const out = Array(values.length).fill(null);
  let prev;
  for (let i = 0; i < values.length; i++) {
    if (values[i] == null) continue;
    if (prev === undefined) {
      if (i < period - 1) continue;
      let sum = 0, cnt = 0;
      for (let j = i - period + 1; j <= i; j++) {
        if (values[j] != null) { sum += values[j]; cnt++; }
      }
      if (cnt < period) continue;
      prev = sum / period;
      out[i] = prev;
    } else {
      prev = values[i] * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

export function sma(values, period) {
  const out = Array(values.length).fill(null);
  let sum = 0, cnt = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] != null) { sum += values[i]; cnt++; }
    if (i >= period && values[i - period] != null) { sum -= values[i - period]; cnt--; }
    if (cnt === period) out[i] = sum / period;
  }
  return out;
}

export function atr(bars, period = 10) {
  const n = bars.length;
  const tr = Array(n).fill(0);
  const out = Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      tr[i] = bars[i].h - bars[i].l;
    } else {
      const pc = bars[i - 1].c;
      tr[i] = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - pc), Math.abs(bars[i].l - pc));
    }
  }
  let prev;
  for (let i = 1; i < n; i++) {
    if (i < period) continue;
    if (i === period) {
      let s = 0;
      for (let j = 1; j <= period; j++) s += tr[j];
      prev = s / period;
      out[i] = prev;
    } else {
      prev = (prev * (period - 1) + tr[i]) / period;
      out[i] = prev;
    }
  }
  return out;
}

export function supertrend(bars, period = 10, factor = 3.0) {
  const a = atr(bars, period);
  const dir = Array(bars.length).fill(0);
  const line = Array(bars.length).fill(null);
  let fU = null, fL = null, pd = 1;
  for (let i = 0; i < bars.length; i++) {
    if (a[i] == null) continue;
    const hl2 = (bars[i].h + bars[i].l) / 2;
    const bU = hl2 + factor * a[i];
    const bL = hl2 - factor * a[i];
    if (fU == null) {
      fU = bU; fL = bL; pd = 1; dir[i] = 1; line[i] = fL;
      continue;
    }
    fU = (bU < fU || bars[i - 1].c > fU) ? bU : fU;
    fL = (bL > fL || bars[i - 1].c < fL) ? bL : fL;
    const d = pd === 1 ? (bars[i].c < fL ? -1 : 1) : (bars[i].c > fU ? 1 : -1);
    dir[i] = d;
    pd = d;
    line[i] = d === 1 ? fL : fU;
  }
  return { dir, line, atr: a };
}

// Kaufman Efficiency Ratio: |close[i] - close[i-period]| / sum(|close[j] - close[j-1]|)
// Range [0, 1]: near 0 = pure chop/whipsaw, near 1 = clean directional impulse.
export function ker(closes, period = 24) {
  const out = Array(closes.length).fill(null);
  for (let i = period; i < closes.length; i++) {
    let path = 0;
    for (let j = i - period + 1; j <= i; j++) path += Math.abs(closes[j] - closes[j - 1]);
    out[i] = path > 0 ? Math.abs(closes[i] - closes[i - period]) / path : 0;
  }
  return out;
}

// Signal generator for Baseline & Engine 1 (KER Anti-Chop + optional Inverse-Volatility Sizing)
export function signalEngine1(bars, {
  emaFast = 50,
  emaSlow = 200,
  stAtr = 10,
  stFactor = 3.0,
  kerLen = 24,
  kerThreshold = 0.22,   // set 0 to disable KER anti-chop (= exact Baseline)
  invVolTarget = null,   // e.g. 0.020 (2.0% 4H ATR target); null = full 100% spot when active
  volAtrLen = 20,
} = {}) {
  const n = bars.length;
  const cl = bars.map(b => b.c);
  const eF = ema(cl, emaFast);
  const eS = ema(cl, emaSlow);
  const st = supertrend(bars, stAtr, stFactor);
  const er = kerLen > 0 ? ker(cl, kerLen) : Array(n).fill(1);
  const aVol = invVolTarget != null ? atr(bars, volAtrLen) : null;

  const state = Array(n).fill(0);
  const weights = Array(n).fill(0);
  const blockedByChop = Array(n).fill(false);

  let pos = 0, curWeight = 0;
  for (let i = 0; i < n; i++) {
    if (eF[i] == null || eS[i] == null || er[i] == null) {
      pos = 0;
      curWeight = 0;
      continue;
    }
    const bullRegime = eF[i] > eS[i];
    const stUp = st.dir[i] > 0;
    if (!bullRegime || !stUp) {
      pos = 0;
      curWeight = 0;
    } else if (pos === 0) {
      if (er[i] >= kerThreshold) {
        pos = 1;
        if (invVolTarget != null && aVol[i] != null) {
          const atrPct = aVol[i] / cl[i];
          curWeight = Math.min(1, invVolTarget / Math.max(atrPct, 0.005));
        } else {
          curWeight = 1;
        }
      } else {
        blockedByChop[i] = true;
      }
    }
    state[i] = pos;
    weights[i] = pos === 1 ? curWeight : 0;
  }
  return { weights, state, emaFast: eF, emaSlow: eS, stDir: st.dir, stLine: st.line, ker: er, blockedByChop };
}

// Causal single-asset evaluator (supports fractional weights in [0, 1], idle carry yield, next-bar open fill, latency)
export function evaluateSingleAsset(bars, rawWeights, {
  cost = 0.0005,
  startIdx = 0,
  endIdx = bars.length - 1,
  latency = 0,
  useNextOpen = false,
  idleCarryAnnual = 0,   // annualized net yield earned on (1 - weight) idle capital
  carryRollCost = 0,     // extra one-way cost when shifting between active & carry sleeve
} = {}) {
  const cl = bars.map(b => b.c);
  const op = bars.map(b => b.o);
  let eq = 1, peak = 1, maxDD = 0, wSum = 0, steps = 0, turnover = 0;
  let prevW = 0, epStartEq = null;
  const trades = [];
  const eqCurve = Array(bars.length).fill(1);
  const barCarry = idleCarryAnnual > 0 ? Math.pow(1 + idleCarryAnnual, 1 / (365 * 6)) - 1 : 0;

  let dayBucket = null, dayStartEq = 1;
  const dailyRets = [];

  for (let i = startIdx; i < endIdx; i++) {
    const srcIdx = i - latency;
    const w = srcIdx >= 0 ? Math.max(0, Math.min(1, rawWeights[srcIdx] || 0)) : 0;
    const idle = 1 - w;

    if (w !== prevW) {
      const turn = Math.abs(w - prevW);
      const totalRate = cost + (idleCarryAnnual > 0 ? carryRollCost : 0);
      turnover += turn;

      if (useNextOpen) {
        // Between close[i] and open[i+1], previous weight is still held
        const gapRet = prevW * (op[i + 1] / cl[i] - 1) + (1 - prevW) * (barCarry * 0.05);
        eq *= (1 + gapRet);
        eq *= (1 - totalRate * turn);
        if (prevW === 0 && w > 0) epStartEq = eq;
        if (prevW > 0 && w === 0 && epStartEq != null) { trades.push(eq / epStartEq - 1); epStartEq = null; }
        prevW = w;
        const intraRet = w * (cl[i + 1] / op[i + 1] - 1) + idle * (barCarry * 0.95);
        eq *= (1 + intraRet);
      } else {
        eq *= (1 - totalRate * turn);
        if (prevW === 0 && w > 0) epStartEq = eq;
        if (prevW > 0 && w === 0 && epStartEq != null) { trades.push(eq / epStartEq - 1); epStartEq = null; }
        prevW = w;
        eq *= (1 + w * (cl[i + 1] / cl[i] - 1) + idle * barCarry);
      }
    } else {
      eq *= (1 + w * (cl[i + 1] / cl[i] - 1) + idle * barCarry);
    }

    wSum += w;
    steps++;
    eqCurve[i + 1] = eq;
    if (eq > peak) peak = eq;
    const dd = eq / peak - 1;
    if (dd < maxDD) maxDD = dd;

    const day = Math.floor(bars[i + 1].t / 86400000);
    if (dayBucket === null) dayBucket = day;
    else if (day !== dayBucket) {
      dailyRets.push(eq / dayStartEq - 1);
      dayStartEq = eq;
      dayBucket = day;
    }
  }
  if (prevW > 0 && epStartEq != null) trades.push(eq / epStartEq - 1);

  const wins = trades.filter(x => x > 0);
  const losses = trades.filter(x => x <= 0);
  const gp = wins.reduce((a, x) => a + x, 0);
  const gl = Math.abs(losses.reduce((a, x) => a + x, 0));
  const days = Math.max(1, (bars[endIdx].t - bars[startIdx].t) / 86400000);
  const cagr = Math.pow(Math.max(eq, 1e-9), 365 / days) - 1;

  const meanD = dailyRets.reduce((a, x) => a + x, 0) / (dailyRets.length || 1);
  const stdD = Math.sqrt(dailyRets.reduce((a, x) => a + (x - meanD) ** 2, 0) / (dailyRets.length || 1));
  const sharpe = stdD > 0 ? (meanD / stdD) * Math.sqrt(365) : 0;

  return {
    totalReturn: eq - 1,
    cagr,
    maxDD,
    mar: maxDD < 0 ? cagr / Math.abs(maxDD) : 0,
    sharpe,
    pf: gl > 0 ? gp / gl : (gp > 0 ? Infinity : 0),
    winRate: trades.length ? wins.length / trades.length : 0,
    count: trades.length,
    trades,
    exposure: steps > 0 ? wSum / steps : 0,
    annualTurnover: (turnover / days) * 365,
    eqCurve,
    dailyRets,
  };
}

export function buyHoldStats(bars, startIdx = 0, endIdx = bars.length - 1) {
  let peak = bars[startIdx].c, maxDD = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    const c = bars[i].c;
    if (c > peak) peak = c;
    const dd = c / peak - 1;
    if (dd < maxDD) maxDD = dd;
  }
  const days = Math.max(1, (bars[endIdx].t - bars[startIdx].t) / 86400000);
  const totalReturn = bars[endIdx].c / bars[startIdx].c - 1;
  const cagr = Math.pow(1 + totalReturn, 365 / days) - 1;
  return { totalReturn, cagr, maxDD, mar: maxDD < 0 ? cagr / Math.abs(maxDD) : 0 };
}

// Paginated closed-bar 4H fetcher (>= 1200 bars so EMA(200) converges with zero warm-up drift)
export async function fetchClosedBars4H(baseAsset = 'BTC', minBars = 1200) {
  const okxInst = `${baseAsset}-USDT`;
  const binSym = `${baseAsset}USDT`;

  // 1. Primary: OKX paginated (300 per page, reverse chronological, d[8]==='1' confirms closed bar)
  try {
    const map = new Map();
    let after = '';
    for (let page = 0; page < Math.ceil((minBars + 100) / 300) + 1; page++) {
      const url = `https://www.okx.com/api/v5/market/candles?instId=${okxInst}&bar=4H&limit=300` + (after ? `&after=${after}` : '');
      const r = await fetch(url);
      if (!r.ok) break;
      const j = await r.json();
      if (j.code !== '0' || !Array.isArray(j.data) || j.data.length === 0) break;
      for (const d of j.data) {
        if (d[8] === '1') {
          const t = +d[0];
          map.set(t, { t, o: +d[1], h: +d[2], l: +d[3], c: +d[4], v: +d[5] });
        }
      }
      after = j.data[j.data.length - 1][0];
      if (map.size >= minBars || j.data.length < 100) break;
    }
    if (map.size >= 600) {
      const bars = [...map.values()].sort((a, b) => a.t - b.t);
      return { bars, src: `OKX ${okxInst} (${bars.length} closed bars)` };
    }
  } catch { /* fall through to Binance mirror */ }

  // 2. Fallback: Binance public data mirror (1000 per page, k[6] < now confirms closed bar)
  const now = Date.now();
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const map = new Map();
      let endTime = now;
      for (let page = 0; page < Math.ceil((minBars + 50) / 1000) + 1; page++) {
        const url = `${host}/api/v3/klines?symbol=${binSym}&interval=4h&limit=1000&endTime=${endTime}`;
        const r = await fetch(url);
        if (!r.ok) break;
        const rows = await r.json();
        if (!Array.isArray(rows) || rows.length === 0) break;
        for (const k of rows) {
          if (+k[6] < now) {
            const t = +k[0];
            map.set(t, { t, o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });
          }
        }
        endTime = +rows[0][0] - 1;
        if (map.size >= minBars || rows.length < 500) break;
      }
      if (map.size >= 600) {
        const bars = [...map.values()].sort((a, b) => a.t - b.t);
        return { bars, src: `Binance ${binSym} (${bars.length} closed bars)` };
      }
    } catch { /* try next host */ }
  }
  throw new Error(`Failed to fetch >=600 closed 4H bars for ${baseAsset}`);
}
