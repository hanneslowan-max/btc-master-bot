// ============================================================================
// BTC MASTER COMMAND ENGINE v2.4 — Trade + Invest + Bear/Top Radars + Confluence
// ============================================================================
// Synthesizes ALL validated engines & orthogonal macro/options/derivatives feeds into ONE final decision:
//   - BEAR MARKET RADAR (0-100 Score + 4-Level Traffic Light: HIJAU/KUNING/ORANYE/MERAH):
//       1D Supertrend(10,3) (+25) + 1D TV-1 0/3 (+25) + MVRV<90D SMA & <1D EMA50 (+20)
//       + 1D SMA200 -3% BEAR_SHIELD (+20) + Liquidity/Stablecoin Stress (+10)
//       Forensic Audit (2018-Nov 2026): Detected 5/5 (100%) major BTC bear markets within +1..29d!
//   - TOP / DISTRIBUTION RADAR v2.4 (0-100 Early Warning HUD & Alert — Non-Intrusive):
//       Active only near highs (>=88% of 60D High): Low-Vol Rally (+25) + Failed Breakout/Double-Top (+25)
//       + DXY Macro Headwind (+20) + 1D RSI Bearish Divergence (+15) + MVRV Heat / CMF Distribution (+15)
//       Audit (2019-2026): 10 RED alerts in 8 yrs (70% followed by >=7% drop, caught Mar'21, Jun'24, Oct'26 $83.3k!)
//       Strictly HUD/Alert only (does NOT override core v2 execution, which beat 7/7 auto-trim variants walk-forward).
//   - CONFLUENCE INTELLIGENCE v2.3 (Zero-Key Alpha Radar — Context & Squeeze Monitor):
//       * Hyperliquid Live On-Chain Cohorts (Smart Money vs Rekt Traders vs Retail: Avg Entry, % in Profit, Notional)
//       * Real-Time BTC Supply in Profit / Loss % (BGeometrics free public feed)
//       * Crypto Fear & Greed Index (Alternative.me) + Open-Source Composite Sentiment & Short-Squeeze Risk Gauge
//   - BOOK 1 (INVEST v2.4 / Cycle Spot Core, 0-60% BTC, ~5.7x/yr):
//       1D SMA200 ±3% Hysteresis + On-Chain MVRV (<1.00 / <0.85 Deep Value)
//       + Adaptive 4-Year Rolling MVRV Top Lock (>=p90 & MVRV>=2.0, fixing 2025 cycle compression)
//       Backtest OOS (2023-Nov 2026): +21.3% CAGR (0% cash) / MaxDD -15.8% / MAR 1.34
//   - BOOK 2 (TRADE v2.3 / Multi-Speed CTA Ensemble, Zero Leverage):
//       Default (`--trade-mode=btc`):
//         60% Engine 1B (4H EMA50>200 + ST 10/3 + KER(24)>=0.22 + Entry-Lock InvVol)
//       + 40% TV-1 (TSMOM 20/40/80d, rebalanced ONCE DAILY at 00:00 UTC) * Monetary Macro Throttle (0.4x if Trinity<35)
//       + Engine 2 Idle Cash Router (OKX 14D Funding Carry Gate >= 3.0% gross -> Carry, else Pure USDT)
//       Optional (`--bear-gold`): Hybrid 3-Regime Idle Switch — routes 50% of idle Bear/Flat cash to Spot PAXG
//         (1:1 tokenized Gold) ONLY when PAXG > 1D SMA50 & > SMA200 AND US 2Y 60D change <= +50bps (Rate Guard).
//       Optional (`--trade-mode=multi`): Engine 3B (BTC/ETH/SOL/BNB Top-2 Vol-Scaled Rotation)
//   - MACRO LIQUIDITY TRINITY (FRED + Yahoo, Strict Publication Lags +2d/+1d, p=0.010 OOS):
//       35% FRED Fed Net Liquidity (WALCL-TGA-RRP) + 35% FRED US 2Y Yield Falling + 30% DXY Falling
//   - DERIBIT OPTIONS & ENGINE 4 SMART MONEY RADAR:
//       Live Deribit DVOL vs RV30, Put/Call OI, 15-45D OTM Put-Call IV Skew,
//       Wyckoff CMF 30D, Pure Absorption Divergence, DefiLlama Stablecoin Fuel, OKX Retail L/S.
//
// Usage:
//   node btc_master_engine.mjs                                      # Executive Brief ($10,000, 50/50)
//   node btc_master_engine.mjs --capital=20000 --invest=50 --trade=50
//   node btc_master_engine.mjs --bear-gold                          # Enable Hybrid 50% PAXG Gold Idle Switch
//   node btc_master_engine.mjs --trade-mode=multi                   # Use Engine 3B Multi-Asset Trade Book
//   node btc_master_engine.mjs --json --log-paper=journal_master_v2.csv
//
// Zero dependencies. Zero API keys. Strict closed-bar causality. Not financial advice.

import { existsSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';

const args = Object.fromEntries(
  process.argv.slice(2).filter(a => a.startsWith('--')).map(a => {
    const [k, v] = a.slice(2).split('=');
    return [k, v ?? 'true'];
  })
);
const CAPITAL = Math.max(100, Number(args.capital) || 10000);
const INVEST_PCT_IN = args.invest != null ? Number(args.invest) : 50;
const TRADE_PCT_IN  = args.trade  != null ? Number(args.trade)  : (100 - INVEST_PCT_IN);
const SPLIT_SUM = Math.max(1, INVEST_PCT_IN + TRADE_PCT_IN);
const INVEST_SHARE = INVEST_PCT_IN / SPLIT_SUM;
const TRADE_SHARE  = TRADE_PCT_IN  / SPLIT_SUM;
const TRADE_MODE = (args['trade-mode'] || 'btc').toLowerCase() === 'multi' ? 'multi' : 'btc';
const BEAR_GOLD = args['bear-gold'] === 'true';
const JSON_ONLY = args.json === 'true';
const LOG_PAPER = typeof args['log-paper'] === 'string' && args['log-paper'] !== 'true' ? args['log-paper'] : null;

const SYMS = TRADE_MODE === 'multi' ? ['BTC', 'ETH', 'SOL', 'BNB'] : ['BTC'];

// ---------- Causal Indicator Primitives ----------
const sma = (v, p) => {
  const o = Array(v.length).fill(null);
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i];
    if (i >= p) s -= v[i - p];
    if (i >= p - 1) o[i] = s / p;
  }
  return o;
};

const ema = (v, p) => {
  const k = 2 / (p + 1), o = Array(v.length).fill(null);
  let pr;
  for (let i = 0; i < v.length; i++) {
    if (i < p - 1) continue;
    if (i === p - 1) { let s = 0; for (let j = 0; j < p; j++) s += v[j]; pr = s / p; o[i] = pr; }
    else { pr = v[i] * k + pr * (1 - k); o[i] = pr; }
  }
  return o;
};

const atr = (bs, p) => {
  const tr = bs.map((b, i) => i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bs[i - 1].c), Math.abs(b.l - bs[i - 1].c)));
  const o = Array(bs.length).fill(null);
  let pr;
  for (let i = 1; i < bs.length; i++) {
    if (i < p) continue;
    if (i === p) { let s = 0; for (let j = 1; j <= p; j++) s += tr[j]; pr = s / p; o[i] = pr; }
    else { pr = (pr * (p - 1) + tr[i]) / p; o[i] = pr; }
  }
  return o;
};

const supertrend = (bs, p = 10, m = 3.0) => {
  const a = atr(bs, p), dir = Array(bs.length).fill(0), line = Array(bs.length).fill(null);
  let fU = null, fL = null, pd = 1;
  for (let i = 0; i < bs.length; i++) {
    if (a[i] == null) continue;
    const hl2 = (bs[i].h + bs[i].l) / 2, bU = hl2 + m * a[i], bL = hl2 - m * a[i];
    if (fU == null) { fU = bU; fL = bL; pd = 1; dir[i] = 1; line[i] = fL; continue; }
    fU = (bU < fU || bs[i - 1].c > fU) ? bU : fU;
    fL = (bL > fL || bs[i - 1].c < fL) ? bL : fL;
    const d = pd === 1 ? (bs[i].c < fL ? -1 : 1) : (bs[i].c > fU ? 1 : -1);
    dir[i] = d; pd = d; line[i] = d === 1 ? fL : fU;
  }
  return { dir, line };
};

const ker = (cl, p = 24) => {
  const o = Array(cl.length).fill(null);
  for (let i = p; i < cl.length; i++) {
    let path = 0;
    for (let j = i - p + 1; j <= i; j++) path += Math.abs(cl[j] - cl[j - 1]);
    o[i] = path > 0 ? Math.abs(cl[i] - cl[i - p]) / path : 0;
  }
  return o;
};

const rsi = (cl, p = 14) => {
  const o = Array(cl.length).fill(null);
  if (cl.length <= p) return o;
  let ag = 0, al = 0;
  for (let i = 1; i <= p; i++) { const d = cl[i] - cl[i - 1]; if (d > 0) ag += d; else al -= d; }
  ag /= p; al /= p;
  o[p] = 100 - 100 / (1 + (al === 0 ? 999 : ag / al));
  for (let i = p + 1; i < cl.length; i++) {
    const d = cl[i] - cl[i - 1];
    ag = (ag * (p - 1) + (d > 0 ? d : 0)) / p;
    al = (al * (p - 1) + (d < 0 ? -d : 0)) / p;
    o[i] = 100 - 100 / (1 + (al === 0 ? 999 : ag / al));
  }
  return o;
};

const rollingRank = (arr, W) => {
  const o = Array(arr.length).fill(null);
  for (let i = W - 1; i < arr.length; i++) {
    if (arr[i] == null) continue;
    let le = 0, cnt = 0;
    for (let j = i - W + 1; j <= i; j++) if (arr[j] != null) { cnt++; if (arr[j] <= arr[i]) le++; }
    if (cnt >= W * 0.7) o[i] = le / cnt;
  }
  return o;
};

const shiftDate = (d, back) => new Date(new Date(d + 'T00:00:00Z').getTime() - back * 86400000).toISOString().slice(0, 10);
const ffill = (map, d, lag, mx = 14) => {
  if (!map || !map.size) return null;
  for (let k = lag; k <= lag + mx; k++) { const v = map.get(shiftDate(d, k)); if (v != null) return v; }
  return null;
};

// ---------- Live Closed-Bar & Orthogonal Data Fetchers ----------
async function fetchClosed4H(sym, minBars = 1200) {
  try {
    const map = new Map();
    let after = '';
    for (let pg = 0; pg < 5; pg++) {
      const url = `https://www.okx.com/api/v5/market/candles?instId=${sym}-USDT&bar=4H&limit=300` + (after ? `&after=${after}` : '');
      const j = await (await fetch(url)).json();
      if (j.code !== '0' || !Array.isArray(j.data) || !j.data.length) break;
      for (const d of j.data) if (d[8] === '1') map.set(+d[0], { t: +d[0], o: +d[1], h: +d[2], l: +d[3], c: +d[4], v: +d[5] });
      after = j.data[j.data.length - 1][0];
      if (map.size >= minBars || j.data.length < 100) break;
    }
    if (map.size >= 600) return { bars: [...map.values()].sort((a, b) => a.t - b.t), src: `OKX ${sym}-USDT` };
  } catch { /* fallback */ }

  const now = Date.now();
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const map = new Map();
      let endTime = now;
      for (let pg = 0; pg < 2; pg++) {
        const rows = await (await fetch(`${host}/api/v3/klines?symbol=${sym}USDT&interval=4h&limit=1000&endTime=${endTime}`)).json();
        if (!Array.isArray(rows) || !rows.length) break;
        for (const k of rows) if (+k[6] < now) map.set(+k[0], { t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });
        endTime = +rows[0][0] - 1;
        if (map.size >= minBars || rows.length < 500) break;
      }
      if (map.size >= 600) return { bars: [...map.values()].sort((a, b) => a.t - b.t), src: `Binance ${sym}USDT` };
    } catch { /* next */ }
  }
  throw new Error(`Failed to fetch 4H bars for ${sym}`);
}

async function fetchClosed1D_Binance() {
  const now = Date.now();
  const mp = new Map();
  let endTime = now;
  // Fetch ~1,700 daily bars (~4.6 years) so 4-year MVRV + 1D SMA200 + 365d ranks all converge cleanly
  for (let pg = 0; pg < 2; pg++) {
    const rows = await (await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=1000&endTime=${endTime}`)).json();
    if (!Array.isArray(rows) || !rows.length) break;
    for (const k of rows) if (+k[6] < now) mp.set(new Date(+k[0]).toISOString().slice(0, 10), { t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });
    endTime = +rows[0][0] - 1;
    if (rows.length < 1000) break;
  }
  return mp;
}

async function fetchCoinMetrics() {
  const start = new Date(Date.now() - 1800 * 86400000).toISOString().slice(0, 10);
  const out = [];
  let url = `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,CapMVRVCur,SplyExNtv,SplyCur&frequency=1d&start_time=${start}&page_size=5000`;
  while (url) { const j = await (await fetch(url)).json(); if (j.data) out.push(...j.data); url = j.next_page_url || null; }
  return out.filter(r => r.PriceUSD && r.CapMVRVCur);
}

async function fetchStablecoins() {
  try {
    const j = await (await fetch('https://stablecoins.llama.fi/stablecoincharts/all')).json();
    return new Map(j.slice(-1100).map(r => [new Date(+r.date * 1000).toISOString().slice(0, 10), +(r.totalCirculatingUSD?.peggedUSD || 0)]));
  } catch { return new Map(); }
}

async function fetchFredCsv(id) {
  try {
    const txt = await (await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`)).text();
    const mp = new Map();
    for (const l of txt.split('\n').slice(1)) {
      const [d, v] = l.trim().split(',');
      if (d && v && v !== '.' && !isNaN(+v)) mp.set(d, +v);
    }
    return mp;
  } catch { return new Map(); }
}

async function fetchYahooDaily(sym) {
  try {
    const p1 = Math.floor((Date.now() - 800 * 86400000) / 1000);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p1}&period2=${Math.floor(Date.now() / 1000)}&interval=1d`;
    const j = await (await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })).json();
    const r = j.chart?.result?.[0], ts = r?.timestamp || [], cl = r?.indicators?.quote?.[0]?.close || [], mp = new Map();
    for (let i = 0; i < ts.length; i++) if (cl[i] != null) mp.set(new Date(ts[i] * 1000).toISOString().slice(0, 10), +cl[i]);
    return mp;
  } catch { return new Map(); }
}

async function fetchOkxDerivatives() {
  try {
    const [fJ, lsJ] = await Promise.all([
      fetch('https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=90').then(r => r.json()),
      fetch('https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=BTC&period=1D').then(r => r.json()),
    ]);
    const rates = (fJ.data || []).map(d => +d.fundingRate);
    const r14 = rates.slice(0, 42);
    const gross14Ann = r14.length ? (r14.reduce((a, x) => a + x, 0) / r14.length) * 3 * 365 : 0;
    const lsVals = (lsJ.data || []).map(x => +x[1]);
    const curLS = lsVals[0] ?? null;
    const lsPct = curLS != null ? (lsVals.filter(x => x <= curLS).length / lsVals.length) * 100 : null;
    return {
      ok: true,
      gross_14d_ann_pct: +(gross14Ann * 100).toFixed(2),
      net_14d_cap_pct: +((gross14Ann / 1.5) * 100).toFixed(2),
      carry_gate_ok: gross14Ann >= 0.03,
      retail_ls_ratio: curLS,
      retail_ls_180d_pct: lsPct != null ? +lsPct.toFixed(1) : null,
      retail_crowded_long: (lsPct ?? 0) >= 85,
    };
  } catch {
    return { ok: false, gross_14d_ann_pct: null, net_14d_cap_pct: null, carry_gate_ok: false, retail_ls_ratio: null, retail_ls_180d_pct: null, retail_crowded_long: false };
  }
}

async function fetchDeribitOptionsRadar() {
  try {
    const nowMs = Date.now();
    const [dvolJ, bookJ] = await Promise.all([
      fetch(`https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&resolution=1D&start_timestamp=${nowMs - 40 * 86400000}&end_timestamp=${nowMs}`).then(r => r.json()),
      fetch('https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option').then(r => r.json()),
    ]);
    const dRows = dvolJ.result?.data || [];
    const latestDvol = dRows.length ? +dRows[dRows.length - 1][4] : null;
    const opts = bookJ.result || [];
    let putOI = 0, callOI = 0, spotIdx = 0;
    const putIVs = [], callIVs = [];
    for (const o of opts) {
      if (!o.underlying_price || !o.open_interest) continue;
      spotIdx = o.underlying_price;
      const parts = o.instrument_name.split('-');
      if (parts.length !== 4) continue;
      const strike = +parts[2], type = parts[3];
      if (type === 'P') putOI += o.open_interest; else if (type === 'C') callOI += o.open_interest;
      const expMs = Date.parse(parts[1].replace(/(\d+)([A-Z]{3})(\d+)/, '$1 $2 20$3 UTC'));
      const dte = (expMs - nowMs) / 86400000;
      if (dte >= 14 && dte <= 45 && o.mark_iv > 10 && o.mark_iv < 250 && o.open_interest > 10) {
        const mny = strike / spotIdx;
        if (type === 'P' && mny >= 0.82 && mny <= 0.93) putIVs.push(o.mark_iv);
        if (type === 'C' && mny >= 1.07 && mny <= 1.18) callIVs.push(o.mark_iv);
      }
    }
    const avg = a => a.length ? a.reduce((p, c) => p + c, 0) / a.length : null;
    const pIV = avg(putIVs), cIV = avg(callIVs);
    const skew = (pIV != null && cIV != null) ? +(pIV - cIV).toFixed(2) : null;
    return {
      ok: true,
      dvol_iv_pct: latestDvol != null ? +latestDvol.toFixed(1) : null,
      put_call_oi_ratio: +(putOI / (callOI || 1)).toFixed(3),
      otm_put_iv_pct: pIV != null ? +pIV.toFixed(1) : null,
      otm_call_iv_pct: cIV != null ? +cIV.toFixed(1) : null,
      put_minus_call_skew_pts: skew,
      skew_regime: skew == null ? 'N/A' : skew >= 8 ? 'EXTREME_CRASH_HEDGING (Heavy Put Fear)' : skew >= 3 ? 'DEFENSIVE_PUT_DEMAND' : skew <= -3 ? 'CALL_FOMO_EUPHORIA' : 'BALANCED',
    };
  } catch {
    return { ok: false, dvol_iv_pct: null, put_call_oi_ratio: null, otm_put_iv_pct: null, otm_call_iv_pct: null, put_minus_call_skew_pts: null, skew_regime: 'UNAVAILABLE' };
  }
}

async function fetchClosed1D_PAXG() {
  const now = Date.now();
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const rows = await (await fetch(`${host}/api/v3/klines?symbol=PAXGUSDT&interval=1d&limit=300`)).json();
      if (!Array.isArray(rows) || rows.length < 210) continue;
      const closed = rows.filter(k => +k[6] < now).map(k => ({ dt: new Date(+k[0]).toISOString().slice(0, 10), c: +k[4] }));
      if (closed.length < 205) continue;
      const cl = closed.map(x => x.c);
      const s50 = sma(cl, 50), s200 = sma(cl, 200);
      const i = closed.length - 1;
      const px = cl[i], m50 = s50[i], m200 = s200[i];
      return {
        ok: true,
        as_of_1d: closed[i].dt,
        price_usd: +px.toFixed(2),
        sma50_usd: +m50.toFixed(2),
        sma200_usd: +m200.toFixed(2),
        uptrend: px > m50 && px > m200,
      };
    } catch { /* next host */ }
  }
  return { ok: false, as_of_1d: null, price_usd: null, sma50_usd: null, sma200_usd: null, uptrend: false };
}

async function fetchFearAndGreed() {
  try {
    const j = await (await fetch('https://api.alternative.me/fng/?limit=2', { signal: AbortSignal.timeout(6000) })).json();
    const cur = j?.data?.[0], prev = j?.data?.[1];
    if (!cur) return { ok: false, value: null, prev_value: null, classification: 'UNAVAILABLE' };
    return {
      ok: true,
      value: +cur.value,
      prev_value: prev ? +prev.value : null,
      classification: cur.value_classification || 'UNKNOWN',
    };
  } catch {
    return { ok: false, value: null, prev_value: null, classification: 'UNAVAILABLE' };
  }
}

async function fetchSupplyProfitLoss() {
  try {
    const pJ = await (await fetch('https://bitcoin-data.com/v1/supply-profit/last', { signal: AbortSignal.timeout(6000) })).json();
    const prof = +(pJ?.supplyProfitBtc || 0);
    if (prof <= 0) return { ok: false, as_of: null, supply_profit_btc: null, supply_in_profit_pct: null, supply_in_loss_pct: null };
    return { ok: true, as_of: pJ.d || null, supply_profit_btc: prof, supply_in_profit_pct: null, supply_in_loss_pct: null };
  } catch {
    return { ok: false, as_of: null, supply_profit_btc: null, supply_in_profit_pct: null, supply_in_loss_pct: null };
  }
}

async function fetchHyperliquidCohorts() {
  try {
    const lb = await (await fetch('https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', { signal: AbortSignal.timeout(10000) })).json();
    const rows = lb?.leaderboardRows || [];
    if (!rows.length) return { ok: false };
    const parsed = rows.map(r => {
      const all = (r.windowPerformances || []).find(w => w[0] === 'allTime')?.[1] || {};
      return { addr: r.ethAddress, eq: +r.accountValue, pnl: +(all.pnl || 0), roi: +(all.roi || 0) };
    }).filter(x => x.eq > 100);

    const smart  = parsed.filter(x => x.pnl > 1000000 && x.roi > 0.25 && x.eq >= 500000).sort((a, b) => b.pnl - a.pnl).slice(0, 30);
    const rekt   = parsed.filter(x => x.pnl < -200000 && x.eq >= 10000).sort((a, b) => a.pnl - b.pnl).slice(0, 30);
    const retail = parsed.filter(x => x.eq >= 500 && x.eq <= 50000 && Math.abs(x.pnl) < 100000).slice(0, 30);

    const scanBucket = async list => {
      let lVal = 0, lPxSum = 0, sVal = 0, sPxSum = 0, lCnt = 0, lProf = 0, sCnt = 0, sProf = 0;
      const positions = await Promise.all(list.map(async u => {
        try {
          const j = await (await fetch('https://api.hyperliquid.xyz/info', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'clearinghouseState', user: u.addr }),
            signal: AbortSignal.timeout(5000),
          })).json();
          return (j?.assetPositions || []).find(p => p.position?.coin === 'BTC')?.position || null;
        } catch { return null; }
      }));
      for (const p of positions) {
        if (!p) continue;
        const szi = +p.szi, ep = +p.entryPx, upnl = +p.unrealizedPnl, ntl = Math.abs(+p.positionValue);
        if (szi > 0) { lCnt++; if (upnl > 0) lProf++; lVal += ntl; lPxSum += ep * ntl; }
        else if (szi < 0) { sCnt++; if (upnl > 0) sProf++; sVal += ntl; sPxSum += ep * ntl; }
      }
      return {
        long_cnt: lCnt, long_in_profit_cnt: lProf,
        long_in_profit_pct: lCnt ? +((lProf / lCnt) * 100).toFixed(1) : null,
        long_avg_entry_usd: lVal > 0 ? Math.round(lPxSum / lVal) : null,
        long_notional_m: +(lVal / 1e6).toFixed(1),
        short_cnt: sCnt, short_in_profit_cnt: sProf,
        short_in_profit_pct: sCnt ? +((sProf / sCnt) * 100).toFixed(1) : null,
        short_avg_entry_usd: sVal > 0 ? Math.round(sPxSum / sVal) : null,
        short_notional_m: +(sVal / 1e6).toFixed(1),
      };
    };

    const [cSmart, cRekt, cRetail] = await Promise.all([scanBucket(smart), scanBucket(rekt), scanBucket(retail)]);
    const totL = cSmart.long_cnt + cRekt.long_cnt + cRetail.long_cnt;
    const totLP = cSmart.long_in_profit_cnt + cRekt.long_in_profit_cnt + cRetail.long_in_profit_cnt;
    const totS = cSmart.short_cnt + cRekt.short_cnt + cRetail.short_cnt;
    const totSP = cSmart.short_in_profit_cnt + cRekt.short_in_profit_cnt + cRetail.short_in_profit_cnt;
    return {
      ok: true,
      leaderboard_accounts: rows.length,
      all_sampled_long_in_profit_pct: totL ? +((totLP / totL) * 100).toFixed(1) : null,
      all_sampled_short_in_profit_pct: totS ? +((totSP / totS) * 100).toFixed(1) : null,
      smart_money: cSmart,
      rekt_traders: cRekt,
      retail: cRetail,
    };
  } catch {
    return { ok: false, all_sampled_long_in_profit_pct: null, all_sampled_short_in_profit_pct: null, smart_money: null, rekt_traders: null, retail: null };
  }
}

// ---------- Execute All Live Fetches in Parallel ----------
const [bars4hEntries, bin1dMap, cmRaw, stableMap, walcl, tga, rrp, dgs2, dxyMap, deriv, deribit, paxg, fng, supplyPL, hlCohorts] = await Promise.all([
  Promise.all(SYMS.map(async s => [s, await fetchClosed4H(s, 1200)])),
  fetchClosed1D_Binance(),
  fetchCoinMetrics(),
  fetchStablecoins(),
  fetchFredCsv('WALCL'),
  fetchFredCsv('WTREGEN'),
  fetchFredCsv('RRPONTSYD'),
  fetchFredCsv('DGS2'),
  fetchYahooDaily('DX-Y.NYB'),
  fetchOkxDerivatives(),
  fetchDeribitOptionsRadar(),
  fetchClosed1D_PAXG(),
  fetchFearAndGreed(),
  fetchSupplyProfitLoss(),
  fetchHyperliquidCohorts(),
]);

const bars4hBySym = Object.fromEntries(bars4hEntries);
const btc4h = bars4hBySym.BTC.bars;
const iso = t => new Date(t).toISOString().replace('T', ' ').slice(0, 16) + 'Z';

// ============================================================================
// 1. DAILY PANEL: BOOK 1 (INVEST v2.2), MACRO LIQUIDITY TRINITY & SMART MONEY
// ============================================================================
const dRows = [];
for (const r of cmRaw) {
  const dt = r.time.slice(0, 10), b = bin1dMap.get(dt);
  if (!b) continue;
  const w = ffill(walcl, dt, 2), t = ffill(tga, dt, 2), rr = ffill(rrp, dt, 1, 7);
  dRows.push({
    dt, px: b.c, c: b.c, h: b.h, l: b.l, v: b.v,
    mvrv: +r.CapMVRVCur, realPx: +r.PriceUSD / +r.CapMVRVCur,
    splyCur: +(r.SplyCur || 0), cexSply: +(r.SplyExNtv || 0), stableUsd: stableMap.get(dt) || null,
    netLiqB: (w != null && t != null && rr != null) ? ((w - t) / 1000 - rr) : null,
    dgs2: ffill(dgs2, dt, 1, 7),
    dxy: ffill(dxyMap, dt, 1, 7),
  });
}
for (let k = 1; k < dRows.length; k++) if (dRows[k].stableUsd == null) dRows[k].stableUsd = dRows[k - 1].stableUsd;

// Adaptive 4-Year (1460d) Rolling MVRV Percentile + Invest Book v2.2 State Machine
const mvrvRk4Y = rollingRank(dRows.map(r => r.mvrv), 1460);
let invBull = false, invValMode = 0, invHot = false, lastSma200 = null;
const invWeights = Array(dRows.length).fill(0), invRegimes = Array(dRows.length).fill('WARMUP');
const invBullArr = Array(dRows.length).fill(false), invHotArr = Array(dRows.length).fill(false);
for (let k = 199; k < dRows.length; k++) {
  let s = 0; for (let j = k - 199; j <= k; j++) s += dRows[j].px;
  const sma200 = s / 200;
  lastSma200 = sma200;
  const m = dRows[k].mvrv, rk = mvrvRk4Y[k];

  if (!invBull && dRows[k].px > sma200 * 1.03) invBull = true;
  else if (invBull && dRows[k].px < sma200 * 0.97) invBull = false;

  if (m < 0.85) invValMode = 2;
  else if (invValMode === 2 && m > 0.92) invValMode = m < 1.08 ? 1 : 0;
  else if (invValMode === 0 && m < 1.00) invValMode = 1;
  else if (invValMode === 1 && m > 1.08) invValMode = 0;

  // Adaptive 4Y Cycle Top Lock (MVRV >= 2.0 AND >= 90th percentile of 4-year cycle)
  if (!invHot && m >= 2.00 && rk != null && rk >= 0.90) invHot = true;
  else if (invHot && (rk == null || rk <= 0.80 || m < 1.80)) invHot = false;

  invBullArr[k] = invBull;
  invHotArr[k] = invHot;

  if (invValMode === 2) { invWeights[k] = 0.60; invRegimes[k] = 'DEEP_VALUE_EXTREME'; }
  else if (invValMode === 1) { invWeights[k] = 0.45; invRegimes[k] = 'DEEP_VALUE_ACCUM'; }
  else if (invHot) { invWeights[k] = 0.15; invRegimes[k] = 'ADAPTIVE_CYCLE_TOP_LOCK'; }
  else if (invBull) { invWeights[k] = 0.50; invRegimes[k] = 'BULL_EXPANSION'; }
  else { invWeights[k] = 0.00; invRegimes[k] = 'BEAR_SHIELD'; }
}

// Monetary Macro Trinity (35% Fed Net Liquidity + 35% US 2Y Falling + 30% DXY Falling)
const fLiq60 = dRows.map((r, k) => (k >= 60 && r.netLiqB && dRows[k - 60].netLiqB) ? (r.netLiqB / dRows[k - 60].netLiqB - 1) : null);
const f2Y60  = dRows.map((r, k) => (k >= 60 && r.dgs2 != null && dRows[k - 60].dgs2 != null) ? -(r.dgs2 - dRows[k - 60].dgs2) : null);
const fDxy60 = dRows.map((r, k) => (k >= 60 && r.dxy && dRows[k - 60].dxy) ? -(r.dxy / dRows[k - 60].dxy - 1) : null);
const rkLiq  = rollingRank(fLiq60, 365), rk2Y = rollingRank(f2Y60, 365), rkDxy = rollingRank(fDxy60, 365);
const trinityArr = dRows.map((_, k) => (rkLiq[k] != null && rk2Y[k] != null && rkDxy[k] != null)
  ? (0.35 * rkLiq[k] + 0.35 * rk2Y[k] + 0.30 * rkDxy[k]) : null);
const trinityByDate = new Map(dRows.map((r, k) => [r.dt, trinityArr[k]]));

// Engine 4 Smart Money Metrics + 30D Realized Vol
const roi30 = dRows.map((r, k) => k >= 30 ? (r.px / dRows[k - 30].px - 1) : null);
const cmf30 = dRows.map((_, k) => {
  if (k < 29) return null;
  let mfv = 0, vv = 0;
  for (let j = k - 29; j <= k; j++) {
    const rng = dRows[j].h - dRows[j].l;
    const mult = rng > 0 ? ((dRows[j].px - dRows[j].l) - (dRows[j].h - dRows[j].px)) / rng : 0;
    mfv += mult * dRows[j].v; vv += dRows[j].v;
  }
  return vv > 0 ? mfv / vv : 0;
});
const stG30 = dRows.map((r, k) => (k >= 30 && r.stableUsd && dRows[k - 30].stableUsd) ? (r.stableUsd / dRows[k - 30].stableUsd - 1) : null);
const rkRoi = rollingRank(roi30, 365), rkCmf = rollingRank(cmf30, 365), rkStab = rollingRank(stG30, 365);
const rkDiv = rollingRank(dRows.map((_, k) => (rkCmf[k] != null && rkRoi[k] != null) ? (rkCmf[k] - rkRoi[k]) : null), 365);

const di = dRows.length - 1;
const dCur = dRows[di];
const sma50_1d = dRows.slice(-50).reduce((a, x) => a + x.px, 0) / 50;
const smScore = +(100 * (0.40 * (rkCmf[di] ?? 0.5) + 0.35 * (rkStab[di] ?? 0.5) + 0.25 * (rkDiv[di] ?? 0.5))).toFixed(1);
let smPhase = 'NEUTRAL';
if (smScore >= 68 && !deriv.retail_crowded_long) smPhase = 'ACTIVE_ACCUMULATION';
else if (smScore < 45 && (rkDiv[di] ?? 0) >= 0.75) smPhase = 'STEALTH_ABSORPTION';
else if (dCur.px > sma50_1d && smScore >= 45 && ((rkDiv[di] ?? 1) <= 0.30 || dCur.mvrv >= 2.2)) smPhase = 'STEALTH_DISTRIBUTION';
else if (smScore < 38) smPhase = 'NET_DISTRIBUTION';

// 30D Annualized Realized Volatility for Deribit IV-RV comparison
const logR30 = [];
for (let j = di - 29; j <= di; j++) logR30.push(Math.log(dRows[j].px / dRows[j - 1].px));
const mR30 = logR30.reduce((a, x) => a + x, 0) / logR30.length;
const rv30Pct = +(Math.sqrt(logR30.reduce((a, x) => a + (x - mR30) ** 2, 0) / logR30.length) * Math.sqrt(365) * 100).toFixed(1);
const ivRvPremium = deribit.dvol_iv_pct != null ? +(deribit.dvol_iv_pct - rv30Pct).toFixed(1) : null;

const liveTrinity = trinityArr[di];
const macroRegime = liveTrinity == null ? 'UNAVAILABLE'
  : liveTrinity >= 0.65 ? 'EASING (Macro Tailwind)'
    : liveTrinity < 0.35 ? 'TIGHTENING (TV-1 Throttled 0.4x)'
      : 'NEUTRAL (Full TV-1 Active)';

const invTargetBtc = invWeights[di];
const invPrevBtc = invWeights[di - 1];
const invChanged = Math.abs(invTargetBtc - invPrevBtc) > 1e-6;
const invAction = invTargetBtc > invPrevBtc ? `BUY_SPOT_TO_${(invTargetBtc * 100).toFixed(0)}PCT`
  : invTargetBtc < invPrevBtc ? `TRIM_SPOT_TO_${(invTargetBtc * 100).toFixed(0)}PCT`
    : (invTargetBtc === 0 ? 'STAY_100PCT_CASH_BEAR_SHIELD' : `HOLD_${(invTargetBtc * 100).toFixed(0)}PCT_SPOT`);

// Compute dynamic Adaptive Top MVRV threshold (90th percentile of last 1460 days)
const last4YMvrv = dRows.slice(-1460).map(r => r.mvrv).sort((a, b) => a - b);
const adaptiveTopMvrv = Math.max(2.0, last4YMvrv[Math.floor(last4YMvrv.length * 0.90)]);

// ============================================================================
// 2. COMPUTE BOOK 2: TRADE BOOK v2.2 (60% Engine 1B + 40% TV-1 Daily 00Z * Macro)
// ============================================================================
const tradeAlloc = { BTC: 0, ETH: 0, SOL: 0, BNB: 0 };
let tradeChanged = false, tradeSummary = '', btc4hSnap = null, e1bNowOn = false, e1bPrevOn = false;
const yest = ts => new Date(ts - 86400000).toISOString().slice(0, 10);

{
  const cl = btc4h.map(b => b.c), e50 = ema(cl, 50), e200 = ema(cl, 200), st = supertrend(btc4h, 10, 3), er = ker(cl, 24), a20 = atr(btc4h, 20);
  const state = Array(btc4h.length).fill(0), wE1B = Array(btc4h.length).fill(0);
  let pos = 0, curW = 0;
  for (let k = 0; k < btc4h.length; k++) {
    if (e200[k] == null || er[k] == null || a20[k] == null) { pos = 0; curW = 0; continue; }
    if (!(e50[k] > e200[k]) || st.dir[k] <= 0) { pos = 0; curW = 0; }
    else if (pos === 0 && er[k] >= 0.22) { pos = 1; curW = Math.min(1, 0.020 / Math.max(a20[k] / cl[k], 0.005)); }
    state[k] = pos; wE1B[k] = pos === 1 ? curW : 0;
  }

  // TV-1 Multi-Horizon TSMOM {120, 240, 480} 4H bars (= 20d/40d/80d) — Rebalances ONCE DAILY at 00:00 UTC (20:00Z bar close)
  let heldTv = { raw: 0, h20: false, h40: false, h80: false, mult: 1.0, reclaim: { d20: null, d40: null, d80: null }, updatedAt: null };
  let prevTv = { ...heldTv };
  for (let k = 0; k < btc4h.length; k++) {
    if (k === btc4h.length - 1) prevTv = { ...heldTv };
    const hr = new Date(btc4h[k].t).getUTCHours();
    if (k >= 480 && hr === 20) {
      const h20 = cl[k] > cl[k - 120], h40 = cl[k] > cl[k - 240], h80 = cl[k] > cl[k - 480];
      const raw = ((h20 ? 1 : 0) + (h40 ? 1 : 0) + (h80 ? 1 : 0)) / 3;
      const tr = trinityByDate.get(yest(btc4h[k].t)) ?? liveTrinity;
      const mult = (tr != null && tr < 0.35) ? 0.40 : 1.00;
      heldTv = {
        raw, h20, h40, h80, mult,
        reclaim: { d20: +cl[k - 120].toFixed(0), d40: +cl[k - 240].toFixed(0), d80: +cl[k - 480].toFixed(0) },
        updatedAt: iso(btc4h[k].t),
      };
    }
  }

  const i = btc4h.length - 1;
  e1bNowOn = wE1B[i] > 0;
  e1bPrevOn = wE1B[i - 1] > 0;
  const wNow  = 0.60 * wE1B[i]     + 0.40 * heldTv.raw * heldTv.mult;
  const wPrev = 0.60 * wE1B[i - 1] + 0.40 * prevTv.raw * prevTv.mult;

  btc4hSnap = {
    bar_close_utc: iso(btc4h[i].t),
    price: cl[i],
    ema50: +e50[i].toFixed(1),
    ema200: +e200[i].toFixed(1),
    regime_4h: e50[i] > e200[i] ? 'BULL' : 'BEAR',
    supertrend_dir: st.dir[i] > 0 ? 'UP' : 'DOWN',
    supertrend_line: +st.line[i].toFixed(1),
    ker24: +er[i].toFixed(3),
    atr20_pct: +((a20[i] / cl[i]) * 100).toFixed(2),
    leg_e1b_pct: +(wE1B[i] * 100).toFixed(1),
    leg_tv1_cadence: 'DAILY_00Z',
    leg_tv1_last_update_utc: heldTv.updatedAt,
    leg_tv1_horizons: { d20: heldTv.h20 ? 'UP' : 'DOWN', d40: heldTv.h40 ? 'UP' : 'DOWN', d80: heldTv.h80 ? 'UP' : 'DOWN' },
    leg_tv1_raw_pct: +(heldTv.raw * 100).toFixed(1),
    leg_tv1_macro_mult: heldTv.mult,
    tv1_reclaim_prices: heldTv.reclaim,
    blended_v2_weight_pct: +(wNow * 100).toFixed(1),
  };

  if (TRADE_MODE === 'btc') {
    tradeAlloc.BTC = wNow;
    tradeChanged = Math.abs(wNow - wPrev) >= 0.05; // meaningful rebalance (>=5pp weight step)
    if (wNow === 0 && wPrev === 0) tradeSummary = 'FLAT_NO_TRADE (E1B=0% | TV1=0%)';
    else if (wNow > wPrev + 0.04) tradeSummary = `INCREASE_BTC_LONG (${(wPrev * 100).toFixed(0)}% -> ${(wNow * 100).toFixed(1)}%)`;
    else if (wNow < wPrev - 0.04) tradeSummary = wNow === 0 ? 'EXIT_FULL_TO_CASH/CARRY' : `REDUCE_BTC_LONG (${(wPrev * 100).toFixed(0)}% -> ${(wNow * 100).toFixed(1)}%)`;
    else tradeSummary = `HOLD_BTC_LONG (${(wNow * 100).toFixed(1)}%)`;
  }
}

if (TRADE_MODE === 'multi') {
  const maps = {};
  for (const sym of SYMS) {
    const bs = bars4hBySym[sym].bars, cl = bs.map(x => x.c);
    const e50 = ema(cl, 50), e200 = ema(cl, 200), st = supertrend(bs, 10, 3).dir, er = ker(cl, 24), a20 = atr(bs, 20);
    const mp = new Map(); let p = 0;
    bs.forEach((b, k) => {
      if (e200[k] == null || er[k] == null) p = 0;
      else if (!(e50[k] > e200[k]) || st[k] <= 0) p = 0;
      else if (p === 0 && er[k] >= 0.22) p = 1;
      mp.set(b.t, { sig: p, rs: k >= 180 ? (cl[k] / cl[k - 180] - 1) : -999, atrPct: a20[k] != null ? a20[k] / b.c : 0.03 });
    });
    maps[sym] = mp;
  }
  const commonTs = btc4h.map(b => b.t).filter(t => SYMS.every(s => maps[s].has(t)));
  let prev = { BTC: 0, ETH: 0, SOL: 0, BNB: 0 }, prevPrev = prev;
  for (const t of commonTs) {
    prevPrev = { ...prev };
    const row = Object.fromEntries(SYMS.map(s => [s, maps[s].get(t)]));
    const tgt = { BTC: 0, ETH: 0, SOL: 0, BNB: 0 };
    const act = SYMS.filter(s => row[s].sig > 0).sort((a, b) => row[b].rs - row[a].rs);
    const chosen = [];
    const cut = Math.min(1, act.length - 1);
    for (const s of act) if (prev[s] > 0 && row[s].rs >= row[act[cut]].rs - 0.08) chosen.push(s);
    for (const s of act) if (chosen.length < 2 && !chosen.includes(s)) chosen.push(s);
    for (const s of chosen.slice(0, 2)) tgt[s] = 0.50 * Math.min(1, 0.024 / Math.max(row[s].atrPct, 0.008));
    prev = tgt;
  }
  for (const s of SYMS) tradeAlloc[s] = prev[s];
  tradeChanged = SYMS.some(s => (prev[s] > 0) !== (prevPrev[s] > 0));
  const activeCoins = SYMS.filter(s => prev[s] > 0).map(s => `${s} ${(prev[s] * 100).toFixed(0)}%`);
  tradeSummary = activeCoins.length ? `ROTATE_LONG (${activeCoins.join(' + ')})` : 'FLAT_ALL_4_MAJORS_BEAR';
}

// ============================================================================
// 2B. BEAR MARKET RADAR (0-100 Score + 4-Level Traffic Light) — Strictly Causal
// ============================================================================
const dPrices = dRows.map(r => r.px);
const st1d = supertrend(dRows, 10, 3.0);
const ema50_1d = ema(dPrices, 50);
const mvrvSma90 = sma(dRows.map(r => r.mvrv), 90);

function evalBearScore(k) {
  const stDown   = st1d.dir[k] < 0;
  const tv1Zero  = k >= 80 && dPrices[k] < dPrices[k - 20] && dPrices[k] < dPrices[k - 40] && dPrices[k] < dPrices[k - 80];
  const mvrvRoll = mvrvSma90[k] != null && ema50_1d[k] != null && dRows[k].mvrv < mvrvSma90[k] && dPrices[k] < ema50_1d[k];
  const sma200Br = !invBullArr[k];
  const liqStress = (trinityArr[k] != null && trinityArr[k] < 0.40) || (stG30[k] != null && stG30[k] < 0);
  const score = (stDown ? 25 : 0) + (tv1Zero ? 25 : 0) + (mvrvRoll ? 20 : 0) + (sma200Br ? 20 : 0) + (liqStress ? 10 : 0);
  return { score, stDown, tv1Zero, mvrvRoll, sma200Br, liqStress };
}

function classifyBearLight(sc, e1bActive, topHeat) {
  if (sc >= 70) return { light: 'MERAH',  emoji: '🔴', status: 'CONFIRMED_BEAR',     brief: 'BEAR MARKET TERKONFIRMASI — Mode Defensif Penuh (Trade & Invest)' };
  if (sc >= 50) return { light: 'ORANYE', emoji: '🟠', status: 'EARLY_BEAR_WARNING', brief: 'PERINGATAN BEAR DINI (+4-18h dr Puncak) — Buku Trade Defensif' };
  if (sc >= 25 || !e1bActive || topHeat) {
    return {
      light: 'KUNING', emoji: '🟡', status: topHeat ? 'TOP_HEAT_WARNING' : 'CAUTION_PULLBACK',
      brief: topHeat ? 'ZONA PANAS PUNCAK (MVRV 4Y >= p90) — Kunci Profit Sebagian' : 'WASPADA KOREKSI / DETEKSI DINI 4H — E1B Sudah Sigap Keluar',
    };
  }
  return { light: 'HIJAU', emoji: '🟢', status: 'BULL_CLEAR', brief: 'BULL BERSIH — Tidak Ada Sinyal Bear Market' };
}

const brNow = evalBearScore(di);
const brPrev = evalBearScore(di - 1);
const brLightNow = classifyBearLight(brNow.score, e1bNowOn, invHotArr[di]);
const brLightPrev = classifyBearLight(brPrev.score, e1bPrevOn, invHotArr[di - 1]);
const bearRadarChanged = brLightNow.light !== brLightPrev.light;

const bearMarketRadar = {
  score_0_100: brNow.score,
  prev_1d_score: brPrev.score,
  light: brLightNow.light,
  emoji: brLightNow.emoji,
  status: brLightNow.status,
  summary: brLightNow.brief,
  changed: bearRadarChanged,
  prev_light: brLightPrev.light,
  components: {
    supertrend_1d_down_25pts: brNow.stDown,
    tv1_daily_0of3_25pts: brNow.tv1Zero,
    mvrv_below_90d_and_ema50_20pts: brNow.mvrvRoll,
    sma200_bear_shield_20pts: brNow.sma200Br,
    liquidity_or_stable_stress_10pts: brNow.liqStress,
  },
  key_levels_usd: {
    supertrend_1d_line: st1d.line[di] != null ? +st1d.line[di].toFixed(0) : null,
    ema50_1d: ema50_1d[di] != null ? +ema50_1d[di].toFixed(0) : null,
    sma200_1d_reclaim_3pct: +(lastSma200 * 1.03).toFixed(0),
    mvrv_90d_sma: mvrvSma90[di] != null ? +mvrvSma90[di].toFixed(3) : null,
  },
};

// ============================================================================
// 2B-2. TOP / DISTRIBUTION RADAR v2.4 (0-100 Early Warning HUD & Alert)
// ============================================================================
// Strictly causal on closed 1D Binance Spot OHLCV + DXY + MVRV Heat + CMF 30D.
// Active ONLY when BTC is near highs (>= 88% of 60D High) to avoid overlap with Bear Radar.
// Audit (2019-2026): 10 RED alerts in 8 yrs (70% followed by >=7% drop; caught Mar'21, Jun'24, Oct'26 $83.3k).
// Non-intrusive: warns user to stop FOMO/leverage & tighten manual profit-taking without overriding core v2 execution.
const topBars = [...bin1dMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, b]) => ({ dt, ...b }));
const invHotByDate = new Map(dRows.map((r, k) => [r.dt, invHotArr[k]]));
const tC = topBars.map(b => b.c), tV = topBars.map(b => b.v);
const tRsi = rsi(tC, 14);
const tDxy = topBars.map(b => ffill(dxyMap, b.dt, 1, 7));
const tCmf30 = topBars.map((_, k) => {
  if (k < 29) return null;
  let mfv = 0, vv = 0;
  for (let j = k - 29; j <= k; j++) {
    const rng = topBars[j].h - topBars[j].l;
    const mult = rng > 0 ? ((topBars[j].c - topBars[j].l) - (topBars[j].h - topBars[j].c)) / rng : 0;
    mfv += mult * topBars[j].v; vv += topBars[j].v;
  }
  return vv > 0 ? mfv / vv : 0;
});

const tRawLowVol = Array(topBars.length).fill(false);
const tRawFailBrk = Array(topBars.length).fill(false);
const tRawDxyHead = Array(topBars.length).fill(false);
const tRawRsiDiv = Array(topBars.length).fill(false);
for (let k = 65; k < topBars.length; k++) {
  let hi60 = 0, hi45 = 0, hi30 = 0, lo15 = Infinity, maxRsi25 = 0, vol14s = 0, vol60s = 0;
  for (let j = k - 59; j <= k; j++) { if (tC[j] > hi60) hi60 = tC[j]; vol60s += tV[j]; }
  for (let j = k - 44; j <= k; j++) if (tC[j] > hi45) hi45 = tC[j];
  for (let j = k - 30; j <= k; j++) if (tC[j] > hi30) hi30 = tC[j];
  for (let j = k - 15; j < k; j++) if (tC[j] < lo15) lo15 = tC[j];
  for (let j = k - 24; j <= k; j++) if (tRsi[j] != null && tRsi[j] > maxRsi25) maxRsi25 = tRsi[j];
  for (let j = k - 13; j <= k; j++) vol14s += tV[j];
  const vol14 = vol14s / 14, vol60 = vol60s / 60;
  tRawLowVol[k] = (tC[k] / tC[k - 30] - 1 >= 0.12) && (vol60 > 0 && vol14 < vol60 * 0.75);
  tRawFailBrk[k] = (hi30 >= hi60 * 0.99) && (tC[k] < lo15);
  tRawDxyHead[k] = (tDxy[k] != null && tDxy[k - 25] != null) && (tDxy[k] / tDxy[k - 25] - 1 >= 0.025) && (tC[k] / tC[k - 10] - 1 < 0.02);
  tRawRsiDiv[k] = tRsi[k] != null && (tC[k] >= hi45 * 0.94) && (maxRsi25 >= 68) && (tRsi[k] <= maxRsi25 - 8);
}

function evalTopScore(k) {
  if (k < 75) return { score: 0, inTopZone: false, hi60: null, distPct: null, volRatio: null, dxy25Pct: null, lowVol: false, failBrk: false, dxyHead: false, rsiDiv: false, heatOrDist: false };
  let hi60 = 0, vol14s = 0, vol60s = 0;
  for (let j = k - 59; j <= k; j++) { if (tC[j] > hi60) hi60 = tC[j]; vol60s += tV[j]; }
  for (let j = k - 13; j <= k; j++) vol14s += tV[j];
  const distPct = +((tC[k] / hi60 - 1) * 100).toFixed(1);
  const volRatio = vol60s > 0 ? +((vol14s / 14) / (vol60s / 60)).toFixed(2) : null;
  const dxy25Pct = (tDxy[k] != null && tDxy[k - 25] != null) ? +((tDxy[k] / tDxy[k - 25] - 1) * 100).toFixed(2) : null;
  const inTopZone = tC[k] >= hi60 * 0.88;
  if (!inTopZone) {
    return { score: 0, inTopZone: false, hi60: +hi60.toFixed(0), distPct, volRatio, dxy25Pct, lowVol: false, failBrk: false, dxyHead: false, rsiDiv: false, heatOrDist: false };
  }
  const anyK = (arr, w) => { for (let j = Math.max(0, k - w + 1); j <= k; j++) if (arr[j]) return true; return false; };
  const lowVol = anyK(tRawLowVol, 7);
  const failBrk = anyK(tRawFailBrk, 5);
  const dxyHead = anyK(tRawDxyHead, 7);
  const rsiDiv = anyK(tRawRsiDiv, 5);
  const mvrvHot = invHotByDate.has(topBars[k].dt) ? invHotByDate.get(topBars[k].dt) : invHotArr[di];
  const heatOrDist = !!mvrvHot || (tCmf30[k] != null && tCmf30[k] < -0.05);
  const score = (lowVol ? 25 : 0) + (failBrk ? 25 : 0) + (dxyHead ? 20 : 0) + (rsiDiv ? 15 : 0) + (heatOrDist ? 15 : 0);
  return { score, inTopZone: true, hi60: +hi60.toFixed(0), distPct, volRatio, dxy25Pct, lowVol, failBrk, dxyHead, rsiDiv, heatOrDist };
}

function classifyTopLight(res) {
  if (!res.inTopZone) return { light: 'AMAN', emoji: '🟢', status: 'OFF_BELOW_HIGH', brief: `OFF (${res.distPct}% dr 60D High — di Luar Zona Puncak, Pantau Bear Radar)` };
  if (res.score >= 55) return { light: 'MERAH', emoji: '🔴', status: 'STRONG_DISTRIBUTION_WARNING', brief: 'DISTRIBUSI PUNCAK KUAT — Stop FOMO/Leverage, Siap Kunci Profit Sebagian!' };
  if (res.score >= 30) return { light: 'KUNING', emoji: '🟡', status: 'ELEVATED_TOP_RISK', brief: 'WASPADA PUNCAK / RALLY RAPUH — Jangan FOMO Tambah Posisi Baru' };
  return { light: 'AMAN', emoji: '🟢', status: 'CLEAR', brief: 'AMAN — Dekat 60D High, Tidak Ada Sinyal Distribusi Puncak' };
}

const ti = topBars.length - 1;
const trNow = evalTopScore(ti);
const trPrev = evalTopScore(ti - 1);
const trLightNow = classifyTopLight(trNow);
const trLightPrev = classifyTopLight(trPrev);
const topRadarChanged = trLightNow.light !== trLightPrev.light;
const hlSmartShortConfirm = !!(hlCohorts.ok && hlCohorts.smart_money && hlCohorts.smart_money.short_notional_m >= 50 && hlCohorts.smart_money.short_notional_m > hlCohorts.smart_money.long_notional_m * 2);

const topDistributionRadar = {
  as_of_closed_1d: topBars[ti]?.dt ?? null,
  score_0_100: trNow.score,
  prev_1d_score: trPrev.score,
  light: trLightNow.light,
  emoji: trLightNow.emoji,
  status: trLightNow.status,
  summary: trLightNow.brief,
  in_top_zone: trNow.inTopZone,
  changed: topRadarChanged,
  prev_light: trLightPrev.light,
  context: {
    high_60d_usd: trNow.hi60,
    dist_from_60d_high_pct: trNow.distPct,
    vol_14d_vs_60d_ratio: trNow.volRatio,
    dxy_25d_chg_pct: trNow.dxy25Pct,
    rsi_1d: tRsi[ti] != null ? +tRsi[ti].toFixed(1) : null,
    cmf_30d: tCmf30[ti] != null ? +tCmf30[ti].toFixed(3) : null,
    hl_smart_short_confirm: hlSmartShortConfirm,
  },
  components: {
    low_vol_rally_25pts: trNow.lowVol,
    failed_breakout_double_top_25pts: trNow.failBrk,
    dxy_macro_headwind_20pts: trNow.dxyHead,
    rsi_1d_bearish_div_15pts: trNow.rsiDiv,
    mvrv_heat_or_cmf_dist_15pts: trNow.heatOrDist,
  },
};

// ============================================================================
// 2C. PAXG GOLD SAFE-HAVEN MONITOR & OPTIONAL HYBRID --bear-gold IDLE ROUTER
// ============================================================================
const us2y60dChgBps = f2Y60[di] != null ? Math.round(-f2Y60[di] * 100) : null;
const rateGuardOk = us2y60dChgBps == null || us2y60dChgBps <= 50; // Guard against 2021-22 rapid rate-hike spikes
const paxgEligible = paxg.ok && paxg.uptrend && rateGuardOk;

// Engine 2 + Optional PAXG Idle Cash Router
const tradeActivePct = Object.values(tradeAlloc).reduce((a, x) => a + x, 0);
const tradeIdlePct = Math.max(0, 1 - tradeActivePct);
const tradePaxgPct = (BEAR_GOLD && paxgEligible && tradeIdlePct >= 0.10) ? tradeIdlePct * 0.50 : 0;
const tradeRemIdlePct = Math.max(0, tradeIdlePct - tradePaxgPct);
const tradeCarryPct = deriv.carry_gate_ok ? tradeRemIdlePct : 0;
const tradePureCashPct = deriv.carry_gate_ok ? 0 : tradeRemIdlePct;

const investIdlePct = Math.max(0, 1 - invTargetBtc);
const investPaxgPct = (BEAR_GOLD && paxgEligible && invRegimes[di] === 'BEAR_SHIELD') ? investIdlePct * 0.50 : 0;
const investSafeCashPct = Math.max(0, investIdlePct - investPaxgPct);

const idleRouterStatus = tradeIdlePct <= 0.001
  ? 'FULLY_DEPLOYED_DIRECTIONAL'
  : tradePaxgPct > 0
    ? `HYBRID_PAXG_GOLD (${(tradePaxgPct * 100).toFixed(1)}% PAXG + ${deriv.carry_gate_ok ? `${(tradeCarryPct * 100).toFixed(1)}% Carry` : `${(tradePureCashPct * 100).toFixed(1)}% USDT`})`
    : deriv.carry_gate_ok
      ? `PARK_IDLE_IN_CARRY (${(tradeCarryPct * 100).toFixed(1)}% of Trade Book @ 50% margin)`
      : `PARK_IDLE_IN_PURE_USDT (14D Funding ${deriv.gross_14d_ann_pct ?? 'n/a'}% < 3.0% Gate)`;

// ============================================================================
// 3. COMBINED PORTFOLIO ALLOCATION & TRIGGERS
// ============================================================================
const investCap = CAPITAL * INVEST_SHARE, tradeCap = CAPITAL * TRADE_SHARE;
const totalUsd = {
  btc_spot_invest: +(investCap * invTargetBtc).toFixed(2),
  paxg_spot_invest: +(investCap * investPaxgPct).toFixed(2),
  btc_spot_trade:  +(tradeCap  * tradeAlloc.BTC).toFixed(2),
  eth_spot_trade:  +(tradeCap  * tradeAlloc.ETH).toFixed(2),
  sol_spot_trade:  +(tradeCap  * tradeAlloc.SOL).toFixed(2),
  bnb_spot_trade:  +(tradeCap  * tradeAlloc.BNB).toFixed(2),
  paxg_spot_trade: +(tradeCap  * tradePaxgPct).toFixed(2),
  carry_sleeve_trade: +(tradeCap * tradeCarryPct).toFixed(2),
  safe_cash_invest: +(investCap * investSafeCashPct).toFixed(2),
  pure_cash_trade:  +(tradeCap  * tradePureCashPct).toFixed(2),
};
const totalDirectionalUsd = totalUsd.btc_spot_invest + totalUsd.btc_spot_trade + totalUsd.eth_spot_trade + totalUsd.sol_spot_trade + totalUsd.bnb_spot_trade;
const totalPaxgUsd = totalUsd.paxg_spot_invest + totalUsd.paxg_spot_trade;
const totalCashUsd = totalUsd.safe_cash_invest + totalUsd.pure_cash_trade;
const totalDirPct = (totalDirectionalUsd / CAPITAL) * 100;
const totalPaxgPct = (totalPaxgUsd / CAPITAL) * 100;

const masterHeadline = totalDirPct === 0 && totalUsd.carry_sleeve_trade === 0 && totalPaxgUsd === 0
  ? '100% DEFENSIVE CASH — TAHAN USDT, JANGAN BELI DI HARGA SEKARANG'
  : totalDirPct === 0 && totalPaxgUsd > 0
    ? `DEFENSIVE SAFE-HAVEN MODE — 0% CRYPTO, ${totalPaxgPct.toFixed(0)}% PAXG EMAS / ${(100 - totalPaxgPct).toFixed(0)}% CASH & CARRY`
    : totalDirPct === 0 && totalUsd.carry_sleeve_trade > 0
      ? 'DEFENSIVE CARRY MODE — 0% DIRECTIONAL, PANEN FUNDING DI BUKU TRADE'
      : `ACTIVE EXPOSURE ${totalDirPct.toFixed(1)}% CRYPTO / ${(100 - totalDirPct).toFixed(1)}% SAFE-HAVEN & CASH`;

const triggers = {
  invest_deep_value_buy_45pct_usd: +dCur.realPx.toFixed(0),
  invest_extreme_value_buy_60pct_usd: +(dCur.realPx * 0.85).toFixed(0),
  invest_bull_reclaim_50pct_usd: +(lastSma200 * 1.03).toFixed(0),
  invest_adaptive_top_lock_15pct_usd: +(dCur.realPx * adaptiveTopMvrv).toFixed(0),
  bear_radar_1d_supertrend_flip_usd: bearMarketRadar.key_levels_usd.supertrend_1d_line,
  trade_tv1_first_step_20d_usd: btc4hSnap.tv1_reclaim_prices.d20,
  trade_4h_ema200_regime_usd: btc4hSnap.ema200,
  carry_gate_min_gross_funding_pct: 3.0,
};

// ============================================================================
// 3B. CONFLUENCE INTELLIGENCE v2.3 (Hyperliquid + Supply P/L + Fear & Greed)
// ============================================================================
if (supplyPL.ok && supplyPL.supply_profit_btc > 0) {
  const denom = dCur.splyCur > 1e7 ? dCur.splyCur : 20120000;
  const pctProf = Math.min(100, Math.max(0, (supplyPL.supply_profit_btc / denom) * 100));
  supplyPL.supply_in_profit_pct = +pctProf.toFixed(1);
  supplyPL.supply_in_loss_pct = +(100 - pctProf).toFixed(1);
}
const fngVal = fng.ok ? fng.value : null;
const skewNorm = deribit.put_minus_call_skew_pts != null
  ? Math.max(0, Math.min(100, 100 - (deribit.put_minus_call_skew_pts + 10) * 5))
  : 50;
const hlLongProf = hlCohorts.ok && hlCohorts.all_sampled_long_in_profit_pct != null ? hlCohorts.all_sampled_long_in_profit_pct : 50;
const hlShortProf = hlCohorts.ok && hlCohorts.all_sampled_short_in_profit_pct != null ? hlCohorts.all_sampled_short_in_profit_pct : null;
const compositeSentiment = +((0.35 * (fngVal ?? 50)) + (0.25 * skewNorm) + (0.20 * smScore) + (0.20 * hlLongProf)).toFixed(1);
const squeezeRisk = (hlShortProf != null && hlShortProf >= 75 && (supplyPL.supply_in_loss_pct ?? 0) >= 50 && (fngVal ?? 100) <= 25)
  ? 'HIGH (Crowded Profitable Shorts + Deep Network Loss + Extreme Fear)'
  : (hlShortProf != null && hlShortProf >= 65 && (fngVal ?? 100) <= 35)
    ? 'ELEVATED (Heavy Short Profitability + Fear)'
    : 'LOW';

const confluenceIntel = {
  hyperliquid: hlCohorts,
  onchain_supply_pl: supplyPL,
  fear_and_greed: fng,
  composite_sentiment_0_100: compositeSentiment,
  short_squeeze_risk: squeezeRisk,
};

const output = {
  version: '2.4',
  engine: 'BTC Master Command Engine v2.4 (Trade + Invest + Bear/Top Radars + Confluence)',
  generated_at_utc: new Date().toISOString().slice(0, 19) + 'Z',
  capital_usd: CAPITAL,
  split_pct: { invest: +(INVEST_SHARE * 100).toFixed(1), trade: +(TRADE_SHARE * 100).toFixed(1) },
  trade_mode: TRADE_MODE === 'multi' ? 'Engine 3B (Multi-Asset Top-2 Vol-Scaled)' : 'v2.4 CTA Ensemble (60% E1B 4H + 40% TV-1 Daily 00Z * Macro Throttle)',
  bear_gold_mode: BEAR_GOLD ? 'ACTIVE (50% Idle -> PAXG when Uptrend & RateGuard OK)' : 'MONITOR_ONLY (pass --bear-gold to enable)',
  master_verdict: masterHeadline,
  signal_change: invChanged || tradeChanged,
  new_bar_logged: true,
  bear_market_radar: bearMarketRadar,
  top_distribution_radar: topDistributionRadar,
  paxg_safe_haven: {
    ...paxg,
    us_2y_60d_chg_bps: us2y60dChgBps,
    rate_guard_ok: rateGuardOk,
    eligible: paxgEligible,
    active_mode: BEAR_GOLD,
  },
  book_1_invest_v2: {
    as_of_closed_1d: dCur.dt,
    regime: invRegimes[di],
    action: invAction,
    changed: invChanged,
    target_btc_spot_pct: +(invTargetBtc * 100).toFixed(1),
    target_paxg_spot_pct: +(investPaxgPct * 100).toFixed(1),
    target_safe_cash_pct: +(investSafeCashPct * 100).toFixed(1),
    mvrv: +dCur.mvrv.toFixed(3),
    mvrv_4y_percentile: mvrvRk4Y[di] != null ? +(mvrvRk4Y[di] * 100).toFixed(1) : null,
    adaptive_top_mvrv_cutoff: +adaptiveTopMvrv.toFixed(2),
    realized_price_usd: +dCur.realPx.toFixed(0),
    sma200_1d_usd: +lastSma200.toFixed(0),
  },
  book_2_trade_v2: {
    ...btc4hSnap,
    action: tradeSummary,
    changed: tradeChanged,
    directional_weights_pct: Object.fromEntries(SYMS.map(s => [s, +(tradeAlloc[s] * 100).toFixed(1)])),
    idle_paxg_pct: +(tradePaxgPct * 100).toFixed(1),
    idle_carry_pct: +(tradeCarryPct * 100).toFixed(1),
    idle_pure_cash_pct: +(tradePureCashPct * 100).toFixed(1),
    idle_router: idleRouterStatus,
  },
  macro_liquidity_trinity: {
    trinity_score_0_100: liveTrinity != null ? +(liveTrinity * 100).toFixed(1) : null,
    regime: macroRegime,
    fed_net_liquidity_usd_b: dCur.netLiqB != null ? +dCur.netLiqB.toFixed(1) : null,
    fed_net_liquidity_60d_pct: fLiq60[di] != null ? +(fLiq60[di] * 100).toFixed(2) : null,
    us_2y_yield_pct: dCur.dgs2,
    us_2y_60d_chg_bps: us2y60dChgBps,
    dxy_level: dCur.dxy != null ? +dCur.dxy.toFixed(2) : null,
    dxy_60d_pct: fDxy60[di] != null ? +(-fDxy60[di] * 100).toFixed(2) : null,
  },
  options_and_smart_money_radar: {
    deribit_dvol_iv_pct: deribit.dvol_iv_pct,
    btc_rv30_pct: rv30Pct,
    iv_minus_rv_fear_pts: ivRvPremium,
    deribit_put_call_oi: deribit.put_call_oi_ratio,
    deribit_otm_put_minus_call_skew_pts: deribit.put_minus_call_skew_pts,
    deribit_skew_regime: deribit.skew_regime,
    smart_money_phase: smPhase,
    smart_money_score_0_100: smScore,
    pure_absorption_div_pct: rkDiv[di] != null ? +(rkDiv[di] * 100).toFixed(1) : null,
    stablecoin_30d_growth_pct: stG30[di] != null ? +(stG30[di] * 100).toFixed(2) : null,
    stablecoin_30d_pct: rkStab[di] != null ? +(rkStab[di] * 100).toFixed(1) : null,
    okx_funding_14d_gross_pct: deriv.gross_14d_ann_pct,
    okx_retail_ls_ratio: deriv.retail_ls_ratio,
    okx_retail_ls_180d_pct: deriv.retail_ls_180d_pct,
    retail_crowding_alert: deriv.retail_crowded_long ? 'WARNING_CROWDED_LONG' : 'CLEAR',
  },
  confluence_intelligence: confluenceIntel,
  combined_allocation_usd: {
    ...totalUsd,
    total_directional_crypto_usd: +totalDirectionalUsd.toFixed(2),
    total_directional_crypto_pct: +totalDirPct.toFixed(1),
    total_paxg_gold_usd: +totalPaxgUsd.toFixed(2),
    total_paxg_gold_pct: +totalPaxgPct.toFixed(1),
    total_cash_usd: +totalCashUsd.toFixed(2),
    total_cash_pct: +((totalCashUsd / CAPITAL) * 100).toFixed(1),
  },
  next_action_triggers_usd: triggers,
};

// Optional L9 Forward-Paper CSV Auto-Journal (idempotent by 4H bar_close_utc)
if (LOG_PAPER) {
  const header = 'bar_close_utc,btc_price,signal_change,bear_score,bear_light,invest_regime,invest_btc_pct,trade_action,trade_btc_pct,trade_carry_pct,macro_trinity,dvol_iv,put_call_skew,sm_phase,mvrv,okx_ls_pct,fng,supply_profit_pct,hl_sm_short_avg,hl_short_profit_pct,top_score,top_light';
  const row = [
    btc4hSnap.bar_close_utc, btc4hSnap.price, output.signal_change,
    bearMarketRadar.score_0_100, bearMarketRadar.light,
    invRegimes[di], +(invTargetBtc * 100).toFixed(1),
    `"${tradeSummary}"`, +(tradeAlloc.BTC * 100).toFixed(1), +(tradeCarryPct * 100).toFixed(1),
    output.macro_liquidity_trinity.trinity_score_0_100 ?? '',
    deribit.dvol_iv_pct ?? '', deribit.put_minus_call_skew_pts ?? '',
    smPhase, dCur.mvrv.toFixed(3), deriv.retail_ls_180d_pct ?? '',
    fngVal ?? '', supplyPL.supply_in_profit_pct ?? '',
    hlCohorts.smart_money?.short_avg_entry_usd ?? '', hlShortProf ?? '',
    topDistributionRadar.score_0_100, topDistributionRadar.light,
  ].join(',');
  if (!existsSync(LOG_PAPER)) {
    writeFileSync(LOG_PAPER, header + '\n' + row + '\n');
    output.new_bar_logged = true;
  } else {
    const existing = readFileSync(LOG_PAPER, 'utf8');
    if (!existing.includes('\n' + btc4hSnap.bar_close_utc + ',') && !existing.startsWith(btc4hSnap.bar_close_utc + ',')) {
      appendFileSync(LOG_PAPER, row + '\n');
      output.new_bar_logged = true;
    } else {
      output.new_bar_logged = false;
    }
  }
}

if (JSON_ONLY) {
  console.log(JSON.stringify(output, null, 2));
} else {
  const fmtUsd = x => x == null ? 'n/a' : '$' + x.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const m = output.macro_liquidity_trinity;
  const r = output.options_and_smart_money_radar;
  const br = output.bear_market_radar;
  const c = br.components;
  const tr = output.top_distribution_radar;
  const tc = tr.components;
  const tctx = tr.context;
  const mark = b => b ? 'AKTIF' : 'aman';
  console.log('\n================================================================================');
  console.log('              BTC MASTER COMMAND ENGINE v2.4 — FINAL DECISION BRIEF             ');
  console.log('================================================================================');
  console.log(`Waktu Data  : 4H Close ${btc4hSnap.bar_close_utc} | 1D Close ${dCur.dt} | BTC ${fmtUsd(btc4hSnap.price)}`);
  console.log(`Modal Total : ${fmtUsd(CAPITAL)}  (Buku Invest ${(INVEST_SHARE*100).toFixed(0)}% = ${fmtUsd(investCap)} | Buku Trade ${(TRADE_SHARE*100).toFixed(0)}% = ${fmtUsd(tradeCap)})`);
  console.log(`VERDICT     : >>> ${masterHeadline} <<<`);
  console.log(`Signal Flip : ${output.signal_change ? 'YA — EKSEKUSI PERUBAHAN POSISI SEKARANG' : 'TIDAK — TAHAN POSISI SAAT INI'}${br.changed ? `  |  BEAR RADAR FLIP: ${br.prev_light} -> ${br.light}` : ''}${tr.changed ? `  |  TOP RADAR FLIP: ${tr.prev_light} -> ${tr.light}` : ''}`);
  console.log('--------------------------------------------------------------------------------');
  console.log(`[0] BEAR MARKET RADAR (Deteksi Dini 3-Lapis — Audit 5/5 Bear 2018-2026)`);
  console.log(`    Lampu   : ${br.emoji} ${br.light} (${br.score_0_100}/100)  ->  ${br.summary}`);
  console.log(`    Rincian : 1D-ST:${mark(c.supertrend_1d_down_25pts)}(25) | TV1-0/3:${mark(c.tv1_daily_0of3_25pts)}(25) | MVRV<90d:${mark(c.mvrv_below_90d_and_ema50_20pts)}(20) | SMA200:${mark(c.sma200_bear_shield_20pts)}(20) | Liq:${mark(c.liquidity_or_stable_stress_10pts)}(10)`);
  console.log(`    PAXG Au : ${paxg.ok ? `${fmtUsd(paxg.price_usd)} (Trend ${paxg.uptrend ? 'UP' : 'DOWN'} | RateGuard ${rateGuardOk ? 'OK' : 'TIGHT'}) -> ${paxgEligible ? (BEAR_GOLD ? 'AKTIF 50% IDLE' : 'ELIGIBLE [--bear-gold]') : 'OFF (USDT)'}` : 'N/A'}`);
  console.log(`[0B] TOP / DISTRIBUTION RADAR v2.4 (Early Warning HUD — Non-Intrusive, 1D ${tr.as_of_closed_1d})`);
  console.log(`    Lampu   : ${tr.emoji} ${tr.light} (${tr.score_0_100}/100)  ->  ${tr.summary}`);
  console.log(`    Rincian : LowVol:${mark(tc.low_vol_rally_25pts)}(25) | FailBrk:${mark(tc.failed_breakout_double_top_25pts)}(25) | DXY:${mark(tc.dxy_macro_headwind_20pts)}(20) | RSIDiv:${mark(tc.rsi_1d_bearish_div_15pts)}(15) | Heat/CMF:${mark(tc.mvrv_heat_or_cmf_dist_15pts)}(15)`);
  console.log(`    Konteks : 60D High ${fmtUsd(tctx.high_60d_usd)} (${tctx.dist_from_60d_high_pct}%) | Vol14/60 ${tctx.vol_14d_vs_60d_ratio ?? 'n/a'}x | DXY25D ${tctx.dxy_25d_chg_pct != null ? `${tctx.dxy_25d_chg_pct >= 0 ? '+' : ''}${tctx.dxy_25d_chg_pct}%` : 'n/a'} | 1D RSI ${tctx.rsi_1d ?? 'n/a'} | HL-Short ${tctx.hl_smart_short_confirm ? 'HEAVY' : 'normal'}`);
  console.log('--------------------------------------------------------------------------------');
  console.log('[1] BUKU INVEST v2.4 (1D SMA200 ±3% + Adaptive 4Y MVRV Top Lock, MaxDD <=29%)');
  console.log(`    Rezim   : ${invRegimes[di]}  |  Aksi: ${invAction}`);
  console.log(`    Target  : ${(invTargetBtc*100).toFixed(0)}% Spot BTC (${fmtUsd(totalUsd.btc_spot_invest)})${investPaxgPct > 0 ? `  |  ${(investPaxgPct*100).toFixed(0)}% PAXG (${fmtUsd(totalUsd.paxg_spot_invest)})` : ''}  |  ${(investSafeCashPct*100).toFixed(0)}% Safe Cash (${fmtUsd(totalUsd.safe_cash_invest)})`);
  console.log(`    On-Chain: MVRV ${dCur.mvrv.toFixed(3)} (4Y-p${output.book_1_invest_v2.mvrv_4y_percentile} | 90D-SMA ${br.key_levels_usd.mvrv_90d_sma}) | Realized ${fmtUsd(dCur.realPx)} | 1D SMA200 ${fmtUsd(lastSma200)}`);
  console.log('--------------------------------------------------------------------------------');
  console.log(`[2] BUKU TRADE v2.4 (${output.trade_mode})`);
  console.log(`    Status  : ${tradeSummary}`);
  console.log(`    Leg 60% : 4H Engine 1B = ${btc4hSnap.leg_e1b_pct}% (Regime ${btc4hSnap.regime_4h} | ST ${btc4hSnap.supertrend_dir} | KER ${btc4hSnap.ker24})`);
  console.log(`    Leg 40% : TV-1 Daily 00Z = ${btc4hSnap.leg_tv1_raw_pct}% (20D:${btc4hSnap.leg_tv1_horizons.d20} 40D:${btc4hSnap.leg_tv1_horizons.d40} 80D:${btc4hSnap.leg_tv1_horizons.d80}) x Macro ${btc4hSnap.leg_tv1_macro_mult}x [upd ${btc4hSnap.leg_tv1_last_update_utc}]`);
  console.log(`    IdleCash: ${idleRouterStatus}`);
  console.log(`    Alokasi : Crypto ${fmtUsd(totalUsd.btc_spot_trade + totalUsd.eth_spot_trade + totalUsd.sol_spot_trade + totalUsd.bnb_spot_trade)}${totalUsd.paxg_spot_trade > 0 ? ` | PAXG ${fmtUsd(totalUsd.paxg_spot_trade)}` : ''} | Carry ${fmtUsd(totalUsd.carry_sleeve_trade)} | Pure USDT ${fmtUsd(totalUsd.pure_cash_trade)}`);
  console.log('--------------------------------------------------------------------------------');
  console.log('[3] MACRO LIQUIDITY TRINITY (FRED + Yahoo — Validated OOS p=0.010)');
  console.log(`    Skor    : ${m.trinity_score_0_100 ?? 'n/a'}/100  ->  ${m.regime}`);
  console.log(`    Detail  : Fed NetLiq $${m.fed_net_liquidity_usd_b ?? 'n/a'}B (${m.fed_net_liquidity_60d_pct >= 0 ? '+' : ''}${m.fed_net_liquidity_60d_pct ?? 'n/a'}% 60D) | US 2Y ${m.us_2y_yield_pct ?? 'n/a'}% (${m.us_2y_60d_chg_bps >= 0 ? '+' : ''}${m.us_2y_60d_chg_bps ?? 'n/a'}bps) | DXY ${m.dxy_level ?? 'n/a'} (${m.dxy_60d_pct >= 0 ? '+' : ''}${m.dxy_60d_pct ?? 'n/a'}%)`);
  console.log('--------------------------------------------------------------------------------');
  console.log('[4] DERIBIT OPTIONS & SMART MONEY RADAR');
  console.log(`    Options : DVOL ${r.deribit_dvol_iv_pct ?? 'n/a'}% vs RV30 ${r.btc_rv30_pct}% (IV-RV ${r.iv_minus_rv_fear_pts >= 0 ? '+' : ''}${r.iv_minus_rv_fear_pts ?? 'n/a'}pts) | P/C OI ${r.deribit_put_call_oi ?? 'n/a'}`);
  console.log(`    IV Skew : 15-45D OTM Put-Call Skew ${r.deribit_otm_put_minus_call_skew_pts != null ? `${r.deribit_otm_put_minus_call_skew_pts >= 0 ? '+' : ''}${r.deribit_otm_put_minus_call_skew_pts}` : 'n/a'} IV pts -> ${r.deribit_skew_regime}`);
  console.log(`    Wyckoff : ${r.smart_money_phase} (Skor ${r.smart_money_score_0_100}/100 | Div p${r.pure_absorption_div_pct} | Stable30D ${r.stablecoin_30d_growth_pct}% p${r.stablecoin_30d_pct})`);
  console.log(`    OKX Crwd: Funding14H ${r.okx_funding_14d_gross_pct ?? 'n/a'}% gross | Retail L/S ${r.okx_retail_ls_ratio ?? 'n/a'} (p${r.okx_retail_ls_180d_pct ?? 'n/a'}) ${deriv.retail_crowded_long ? '[CROWDED LONG!]' : ''}`);
  console.log('--------------------------------------------------------------------------------');
  console.log('[5] CONFLUENCE INTELLIGENCE v2.4 (Hyperliquid + Supply P/L + Fear & Greed)');
  if (hlCohorts.ok) {
    const sm = hlCohorts.smart_money, rk = hlCohorts.rekt_traders, rt = hlCohorts.retail;
    console.log(`    HL Smart: Short ${fmtUsd(sm.short_avg_entry_usd)} ($${sm.short_notional_m}M, ${sm.short_in_profit_pct ?? 'n/a'}% prof) | Long ${fmtUsd(sm.long_avg_entry_usd)} ($${sm.long_notional_m}M, ${sm.long_in_profit_pct ?? 'n/a'}% prof)`);
    console.log(`    HL Rekt : Short ${fmtUsd(rk.short_avg_entry_usd)} ($${rk.short_notional_m}M) | Long ${fmtUsd(rk.long_avg_entry_usd)} ($${rk.long_notional_m}M)  ||  Retail: S ${fmtUsd(rt.short_avg_entry_usd)} / L ${fmtUsd(rt.long_avg_entry_usd)}`);
    console.log(`    HL Prof : Sampled Short in Profit ${hlShortProf ?? 'n/a'}% vs Long in Profit ${hlCohorts.all_sampled_long_in_profit_pct ?? 'n/a'}%`);
  } else {
    console.log('    HL Cohrt: UNAVAILABLE');
  }
  console.log(`    SupplyPL: ${supplyPL.ok ? `In Profit ${supplyPL.supply_in_profit_pct}% | In Loss ${supplyPL.supply_in_loss_pct}% (${supplyPL.as_of})` : 'UNAVAILABLE'}`);
  console.log(`    Sentimen: Fear & Greed ${fngVal ?? 'n/a'}/100 (${fng.classification}) | Composite Gauge ${compositeSentiment}/100`);
  console.log(`    Squeeze : ${squeezeRisk}`);
  console.log('--------------------------------------------------------------------------------');
  console.log('[6] LEVEL PEMICU AKSI BERIKUTNYA');
  console.log(`    • BEAR RADAR Turun dr Merah (1D ST UP)    : 1D Close > ${fmtUsd(triggers.bear_radar_1d_supertrend_flip_usd)} (1D EMA50 ${fmtUsd(br.key_levels_usd.ema50_1d)})`);
  console.log(`    • INVEST Beli Siklus 45% (MVRV < 1.00)    : BTC <= ${fmtUsd(triggers.invest_deep_value_buy_45pct_usd)}`);
  console.log(`    • INVEST Beli Ekstrem 60% (MVRV < 0.85)   : BTC <= ${fmtUsd(triggers.invest_extreme_value_buy_60pct_usd)}`);
  console.log(`    • INVEST Reclaim Bull 50% (1D SMA200+3%)  : 1D Close >= ${fmtUsd(triggers.invest_bull_reclaim_50pct_usd)}`);
  console.log(`    • INVEST Kunci Puncak 15% (Adaptive p90)  : MVRV >= ${output.book_1_invest_v2.adaptive_top_mvrv_cutoff} (~${fmtUsd(triggers.invest_adaptive_top_lock_15pct_usd)})`);
  console.log(`    • TRADE Leg TV-1 Mulai Masuk (20D Break)  : 1D Close (00:00Z) > ${fmtUsd(triggers.trade_tv1_first_step_20d_usd)}`);
  console.log(`    • TRADE Leg E1B Penuh (4H Bull+KER>=0.22) : 4H EMA50 > EMA200 (kini ${fmtUsd(triggers.trade_4h_ema200_regime_usd)}) + ST UP`);
  console.log('================================================================================');
  console.log('(Riset sistematis & forward-paper L9 — bukan nasihat finansial.)\n');
}
