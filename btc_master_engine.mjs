// ============================================================================
// BTC MASTER COMMAND ENGINE v2.10.0 — Trade + Invest + Bear/Bull Regime Radars
// ============================================================================
// Synthesizes ALL validated engines & orthogonal macro/options/derivatives feeds into ONE final decision:
//   - BEAR MARKET RADAR (0-100 Score + 4-Level Traffic Light: HIJAU/KUNING/ORANYE/MERAH):
//       1D Supertrend(10,3) (+25) + 1D TV-1 0/3 (+25) + MVRV<90D SMA & <1D EMA50 (+20)
//       + 1D SMA200 -3% BEAR_SHIELD (+20) + Liquidity/Stablecoin Stress (+10)
//       Forensic Audit (2018-Nov 2026): Detected 5/5 (100%) major BTC bear markets within +1..29d!
//   - TOP / DISTRIBUTION RADAR v2.9 (Full Regime-Split BULL vs BEAR — Early Warning & No-FOMO Gate):
//       Active only near highs (>=88% of 60D High): Low-Vol Rally (+25) + Failed Breakout/Double-Top (+25)
//       + DXY Macro Headwind (+20) + 1D RSI Bearish Divergence (+15) + MVRV Heat / CMF Distribution (+15)
//       Regime Split (1D SMA200):
//         * BEAR-TOP (<SMA200, LOCKED v2.8): RED >= 40 + FailBrk (4/4 = 100% bear relief tops).
//         * BULL-TOP (>=SMA200, UPGRADED v2.9): RED >= 55, adding Bull Cycle-Hot FailBrk (+15 when MVRVHot+FailBrk)
//           & Bull Macro Credit SMA50 Crack (+30 when MVRV>=2.2 + FailBrk + CreditCrack + Close<SMA50).
//       Audit (2018-2026): N=14 RED, 93% >=-7% / 86% >=-10% 30D (D/U 4.8x, MC p=0.0003; OOS 10/10 p=0.0041;
//       Bull-Only 90% >=-7% p=0.0109; L7 11/11 plateau); improves Book 2 No-FOMO OOS CAGR & Sharpe!
//   - PRE-PUMP IGNITION RADAR v2.9 (Full Regime-Split BEAR-M1 + BULL-LAUNCHPAD — Passive HUD):
//       Regime Split (1D SMA200):
//         * BEAR-PRE-PUMP (<SMA200, LOCKED v2.7 M1): Reset(MVRV365<=p60) + Base(>=-10% SMA50) + NoChase(14D<=+8%)
//           + AntiSpotDump(Tkr14>=p15) + VolDry(<0.75x, +25) + BBW-Sqz(<=p25, +25) + SpotAbs(+20) + MacroOK(+15) + DeepVal(+15/5).
//         * BULL-PRE-PUMP (>=SMA200, UPGRADED v2.9): Classic M1 OR Post-Shakeout Calm Launchpad
//           (Shakeout 20d minRSI<=45 [+25] + TrendReclaim >SMA50 & RSI rising [+25] + CalmBase BBW<=p45 [+20]
//           + SpotAbs [+15] + MacroOK [+15]; gated by !MVRVHot, !TopRed10, !CreditCrack, Ret7<=+8%, Tkr14>=p25).
//       Audit (2018-2026): N=16 HIJAU (>=70), 88% >=+10% 30D (OOS 88% 7/8, 0% crash, U/D 14.9x, MC p=0.0001;
//       OOS all 4 MC p<0.026; Bull-Only U/D 8.8x C30 +21.7% p=0.031; L7 rock-solid plateau).
//   - CONFLUENCE INTELLIGENCE v2.5.0 (Zero-Key Alpha Radar — Passive HUD):
//       * Real-Time BTC Supply in Profit / Loss % (BGeometrics free public feed)
//       * Crypto Fear & Greed Index (Alternative.me) + OKX Funding / Composite Sentiment & Short-Squeeze Risk Gauge
//       * Whale Flow Monitor: CoinMetrics Exchange Reserve 7D/14D Drain + Coinbase Spot Premium 1D/7D/Live
//       * Chasing vs Bounce Detector (0/4..4/4): 60D High + MVRV>=1.0 + 1D SMA200 + 1D ST UP + OKX OI/Spot Taker
//       * Macro Credit Stress HUD: Yahoo HYG/IEF Credit Proxy + ^VIX + ^NDX + FRED HY OAS (Early Crack vs Peak VIX)
//       * US Spot BTC ETF Daily Flow HUD: Bitbo daily $M table (1D/5D/10D net flows, IBIT, inflow/outflow streak)
//   - BOOK 1 (INVEST v2.4 / Cycle Spot Core, 0-60% BTC, ~5.7x/yr):
//       1D SMA200 ±3% Hysteresis + On-Chain MVRV (<1.00 / <0.85 Deep Value)
//       + Adaptive 4-Year Rolling MVRV Top Lock (>=p90 & MVRV>=2.0, fixing 2025 cycle compression)
//       Backtest OOS (2023-Nov 2026): +21.3% CAGR (0% cash) / MaxDD -15.8% / MAR 1.34
//   - BOOK 2 (TRADE v2.7 / Multi-Speed CTA + G3 Liquidity Ensemble, Zero Leverage):
//       Default (`--trade-mode=btc`):
//         52.5% Engine 1B (4H EMA50>200 + ST 10/3 + KER(24)>=0.22 + Entry-Lock InvVol + No-FOMO Top/Credit Gate)
//       + 32.5% TV-1 (TSMOM 20/40/80d, rebalanced ONCE DAILY at 00:00 UTC) * Monetary Macro Throttle (0.4x if Trinity<35)
//       + 15.0% Price-Confirmed G3 Global CB Liquidity Leg (FedNet + ECB USD + BOJ USD, 72D ROC EMA12 causal lead-45d > 0
//               AND >=1/3 TV-1 horizon UP; strict pub lags Fed +2d, ECB +5d, BOJ +40d, FX +1d; auto-fallback to 60/40 if offline)
//         Audit (2018-2026): OOS 23-26 MAR 1.53->1.93 (+26%), DD -20.9%->-18.6%, L7 27/27 OOS, Delta-Sharpe perm p=0.020 (24-26 p=0.003).
//       + Stateful 15% Rebalance Band (cuts noisy small flips -56%; OOS MAR 1.29 -> 1.52, IS MAR unchanged 2.16)
//       + Engine 2 Idle Cash Router (OKX 14D Funding Carry Gate >= 3.0% gross -> Carry, else Pure USDT)
//       Optional (`--bear-gold`): Hybrid 3-Regime Idle Switch — routes 50% of idle Bear/Flat cash to Spot PAXG
//         (1:1 tokenized Gold) ONLY when PAXG > 1D SMA50 & > SMA200 AND US 2Y 60D change <= +50bps (Rate Guard).
//       Optional (`--trade-mode=multi`): Engine 3B (BTC/ETH/SOL/BNB Top-2 Vol-Scaled Rotation)
//   - MACRO LIQUIDITY TRINITY + G3 GLOBAL CB PIPELINE (FRED + Yahoo, Strict Publication Lags):
//       Trinity (p=0.011 IS / p=0.032 OOS24): 35% FRED Fed Net Liquidity + 35% US 2Y Falling + 30% DXY Falling
//       G3 Pipeline (p=0.001 OOS 90D): FedNet (+2d) + ECB USD (+5d) + BOJ USD (+40d), 72D ROC EMA12 (Now = 45-60D season, Lead-45d = active leg)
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
//   node btc_master_engine.mjs --as-of=2024-02-04 --json            # Strict Zero-Lookahead Historical Replay
//
// Zero dependencies. Zero API keys. Strict closed-bar causality. Not financial advice.

import { execFile } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = Object.fromEntries(
  process.argv.slice(2).filter(a => a.startsWith('--')).map(a => {
    const [k, v] = a.slice(2).split('=');
    return [k, v ?? 'true'];
  })
);
const CLI_CAPITAL = Math.max(100, Number(args.capital) || 10000);
const INVEST_PCT_IN = args.invest != null ? Number(args.invest) : 50;
const TRADE_PCT_IN  = args.trade  != null ? Number(args.trade)  : (100 - INVEST_PCT_IN);
const SPLIT_SUM = Math.max(1, INVEST_PCT_IN + TRADE_PCT_IN);
const CLI_INVEST_SHARE = INVEST_PCT_IN / SPLIT_SUM;
const CLI_TRADE_SHARE  = TRADE_PCT_IN  / SPLIT_SUM;
const CLI_TRADE_MODE = (args['trade-mode'] || 'btc').toLowerCase() === 'multi' ? 'multi' : 'btc';
const CLI_BEAR_GOLD = args['bear-gold'] === 'true';
const CLI_JSON_ONLY = args.json === 'true';
const CLI_LOG_PAPER = typeof args['log-paper'] === 'string' && args['log-paper'] !== 'true' ? args['log-paper'] : null;
const CLI_AS_OF = typeof args['as-of'] === 'string' && args['as-of'] !== 'true' ? args['as-of'].trim() : null;

const CLI_SYMS = CLI_TRADE_MODE === 'multi' ? ['BTC', 'ETH', 'SOL', 'BNB'] : ['BTC'];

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

const emaSafe = (v, p) => {
  const k = 2 / (p + 1), o = Array(v.length).fill(null);
  let pr = null;
  for (let i = 0; i < v.length; i++) {
    if (v[i] == null) continue;
    pr = pr == null ? v[i] : (v[i] * k + pr * (1 - k));
    o[i] = pr;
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

// ---------- Resilient Timeout + Retry HTTP Helper ----------
async function fetchSafe(url, opts = {}, timeoutMs = 12000, retries = 1) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastErr;
}

// ---------- Live Closed-Bar & Orthogonal Data Fetchers ----------
async function fetchClosed4H(sym, minBars = 1200) {
  try {
    const map = new Map();
    let after = '';
    for (let pg = 0; pg < 5; pg++) {
      const url = `https://www.okx.com/api/v5/market/candles?instId=${sym}-USDT&bar=4H&limit=300` + (after ? `&after=${after}` : '');
      const j = await (await fetchSafe(url)).json();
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
        const rows = await (await fetchSafe(`${host}/api/v3/klines?symbol=${sym}USDT&interval=4h&limit=1000&endTime=${endTime}`)).json();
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
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const mp = new Map();
      let endTime = now;
      // Fetch ~1,700 daily bars (~4.6 years) so 4-year MVRV + 1D SMA200 + 365d ranks all converge cleanly
      for (let pg = 0; pg < 2; pg++) {
        const rows = await (await fetchSafe(`${host}/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=1000&endTime=${endTime}`)).json();
        if (!Array.isArray(rows) || !rows.length) break;
        for (const k of rows) if (+k[6] < now) mp.set(new Date(+k[0]).toISOString().slice(0, 10), { t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], tbv: k[9] != null ? +k[9] : null });
        endTime = +rows[0][0] - 1;
        if (rows.length < 1000) break;
      }
      if (mp.size >= 1500) return mp;
    } catch { /* next host */ }
  }
  // Fallback: OKX 1Dutc spot candles
  const mp = new Map();
  let after = '';
  for (let pg = 0; pg < 7; pg++) {
    const url = 'https://www.okx.com/api/v5/market/history-candles?instId=BTC-USDT&bar=1Dutc&limit=300' + (after ? `&after=${after}` : '');
    const j = await (await fetchSafe(pg === 0 ? 'https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=1Dutc&limit=300' : url)).json();
    if (j.code !== '0' || !Array.isArray(j.data) || !j.data.length) break;
    for (const d of j.data) if (d[8] === '1') mp.set(new Date(+d[0]).toISOString().slice(0, 10), { t: +d[0], o: +d[1], h: +d[2], l: +d[3], c: +d[4], v: +d[5], tbv: null });
    after = j.data[j.data.length - 1][0];
    if (mp.size >= 1750 || j.data.length < 100) break;
  }
  if (mp.size < 250) throw new Error('Failed to fetch 1D BTC bars from Binance and OKX');
  return mp;
}

async function fetchCoinMetrics() {
  const start = new Date(Date.now() - 1800 * 86400000).toISOString().slice(0, 10);
  const out = [];
  let url = `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,CapMVRVCur,SplyExNtv,SplyCur,AdrActCnt&frequency=1d&start_time=${start}&page_size=5000`;
  while (url) { const j = await (await fetchSafe(url, {}, 15000)).json(); if (j.data) out.push(...j.data); url = j.next_page_url || null; }
  return out.filter(r => r.PriceUSD && r.CapMVRVCur);
}

async function fetchStablecoins() {
  try {
    const j = await (await fetchSafe('https://stablecoins.llama.fi/stablecoincharts/all', {}, 15000)).json();
    return new Map(j.slice(-1100).map(r => [new Date(+r.date * 1000).toISOString().slice(0, 10), +(r.totalCirculatingUSD?.peggedUSD || 0)]));
  } catch { return new Map(); }
}

function isoWeekFriday(yw) {
  const m = /^(\d{4})-W(\d{2})$/.exec(yw);
  if (!m) return null;
  const yr = +m[1], wk = +m[2];
  const jan4 = new Date(Date.UTC(yr, 0, 4));
  const mon1 = jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86400000;
  return new Date(mon1 + ((wk - 1) * 7 + 4) * 86400000).toISOString().slice(0, 10);
}

async function fetchDbnomicsSeries(path, { scale = 1, monthStart = false, isoWeek = false } = {}) {
  const j = await (await fetchSafe(`https://api.db.nomics.world/v22/series/${path}?observations=1`, {}, 12000)).json();
  const doc = j?.series?.docs?.[0];
  const periods = doc?.period || [], values = doc?.value || [];
  const mp = new Map();
  for (let i = 0; i < periods.length; i++) {
    const rawV = values[i];
    if (rawV == null || rawV === 'NA' || isNaN(+rawV)) continue;
    let dt = String(periods[i]);
    if (isoWeek) dt = isoWeekFriday(dt);
    else if (monthStart && /^\d{4}-\d{2}$/.test(dt)) dt = `${dt}-01`;
    if (dt && /^\d{4}-\d{2}-\d{2}$/.test(dt)) mp.set(dt, +rawV * scale);
  }
  return mp;
}

async function fetchNyFedRrp() {
  const j = await (await fetchSafe('https://markets.newyorkfed.org/api/rp/reverserepo/propositions/search.json?startDate=2013-01-01', {}, 12000)).json();
  const mp = new Map();
  for (const op of (j?.repo?.operations || [])) {
    if (op?.operationDate && op?.totalAmtAccepted != null && !isNaN(+op.totalAmtAccepted)) {
      mp.set(String(op.operationDate).slice(0, 10), +op.totalAmtAccepted / 1e9);
    }
  }
  return mp;
}

async function fetchBojAssets100mYen() {
  // 1) Historical 1957..2025 via IMF IFS Central Bank Assets (Millions JPY -> /100 = 100M JPY, exact FRED JPNASSETS unit)
  const mp = await fetchDbnomicsSeries('IMF/IFS/M.JP.FAA_XDC', { scale: 0.01, monthStart: true }).catch(() => new Map());
  // 2) Recent 2025..now via Official Bank of Japan Monthly Balance Sheet releases (thousand JPY -> /100000 = 100M JPY)
  const curYr = new Date().getUTCFullYear();
  const years = [];
  for (let y = 2025; y <= curYr; y++) years.push(y);
  await Promise.all(years.map(async yr => {
    try {
      const idxHtml = await (await fetchSafe(`https://www.boj.or.jp/en/statistics/boj/other/acmai/release/${yr}/index.htm`, {}, 9000)).text();
      const links = [...idxHtml.matchAll(/href="([^"]*\/ac(\d{2})(\d{2})(\d{2})\.htm)"/gi)];
      const monthEndByYm = new Map();
      for (const m of links) {
        const href = m[1], yy = m[2], mm = m[3], dd = +m[4];
        const ym = `20${yy}-${mm}`;
        const prev = monthEndByYm.get(ym);
        if (!prev || dd > prev.dd) monthEndByYm.set(ym, { dd, href });
      }
      // Only fetch month-end releases (skip ongoing partial month if day < 25)
      const targets = [...monthEndByYm.entries()].filter(([, info]) => info.dd >= 25);
      for (let i = 0; i < targets.length; i += 6) {
        await Promise.all(targets.slice(i, i + 6).map(async ([ym, info]) => {
          try {
            const h = await (await fetchSafe(`https://www.boj.or.jp${info.href}`, {}, 8000)).text();
            const plain = (h.split(/<main/i)[1] || h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
            const totMatch = /Assets\s*\(thousand yen\)[\s\S]{0,1200}?\bTotal\s+([\d,]{12,18})\b/i.exec(plain);
            if (totMatch) {
              const thousandYen = Number(totMatch[1].replace(/,/g, ''));
              if (isFinite(thousandYen) && thousandYen > 1e11) {
                mp.set(`${ym}-01`, +(thousandYen / 100000).toFixed(1));
              }
            }
          } catch { /* skip single month */ }
        }));
      }
    } catch { /* skip year */ }
  }));
  return mp;
}

let fredActive = 0;
const fredQueue = [];
function withFredSlot(fn) {
  return new Promise((res, rej) => {
    const run = async () => {
      fredActive++;
      try { res(await fn()); } catch (e) { rej(e); }
      finally {
        fredActive--;
        if (fredQueue.length) fredQueue.shift()();
      }
    };
    if (fredActive < 1) run(); else fredQueue.push(run);
  });
}

function curlTextAsync(url, timeoutSec = 5) {
  return new Promise((res, rej) => {
    execFile('curl', ['--http1.1', '-fsSL', '--max-time', String(timeoutSec), '-A', 'Mozilla/5.0', url], { maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout) rej(err || new Error('empty curl output'));
      else res(stdout);
    });
  });
}

async function fetchDgs2Official() {
  const mp = await fetchDbnomicsSeries('FED/H15/RIFLGFCY02_N.B').catch(() => new Map());
  const curYr = new Date().getUTCFullYear();
  await Promise.all([curYr - 1, curYr].map(async yr => {
    try {
      const csv = await (await fetchSafe(`https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${yr}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${yr}&page&_format=csv`, {}, 9000)).text();
      const lines = csv.trim().split('\n');
      if (lines.length < 2) return;
      const cols = lines[0].split(',').map(s => s.replace(/"/g, '').trim());
      const i2y = cols.indexOf('2 Yr');
      if (i2y < 0) return;
      for (const l of lines.slice(1)) {
        const parts = l.split(',').map(s => s.replace(/"/g, '').trim());
        const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(parts[0] || '');
        const v = Number(parts[i2y]);
        if (m && isFinite(v) && v > 0) mp.set(`${m[3]}-${m[1]}-${m[2]}`, v);
      }
    } catch { /* fallback to H.15 */ }
  }));
  return mp;
}

let blsCachePromise = null;
async function fetchBlsCpiOfficial(seriesCode) {
  const mp = await fetchDbnomicsSeries(`BLS/cu/${seriesCode}`, { monthStart: true }).catch(() => new Map());
  try {
    if (!blsCachePromise) {
      const curYr = new Date().getUTCFullYear();
      blsCachePromise = fetchSafe('https://api.bls.gov/publicAPI/v1/timeseries/data', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ seriesid: ['CUSR0000SA0', 'CUSR0000SA0L1E'], startyear: '2023', endyear: String(curYr) }),
      }, 9000).then(r => r.json()).catch(() => null);
    }
    const j = await blsCachePromise;
    const ser = (j?.Results?.series || []).find(s => s.seriesID === seriesCode);
    for (const d of (ser?.data || [])) {
      const mm = /^M(0[1-9]|1[0-2])$/.exec(d.period || '');
      if (mm && d.year && !isNaN(+d.value)) mp.set(`${d.year}-${mm[1]}-01`, +d.value);
    }
  } catch { /* fallback to DBnomics */ }
  return mp;
}

export async function fetchFredCsv(id) {
  // Primary Akamai-proof Official Central-Bank, US Treasury, BLS & DBnomics Zero-Key Pipelines
  try {
    let primary = null;
    if (id === 'WALCL') primary = await fetchDbnomicsSeries('FED/H41/RESPPA_N.WW');
    else if (id === 'WTREGEN') primary = await fetchDbnomicsSeries('FED/H41/RESPPLLDT_XAW_N.WW');
    else if (id === 'RRPONTSYD') primary = await fetchNyFedRrp();
    else if (id === 'DGS2') primary = await fetchDgs2Official();
    else if (id === 'ECBASSETSW') primary = await fetchDbnomicsSeries('ECB/ILM/W.U2.C.T000000.Z5.Z01', { isoWeek: true });
    else if (id === 'JPNASSETS') primary = await fetchBojAssets100mYen();
    else if (id === 'CPIAUCSL') primary = await fetchBlsCpiOfficial('CUSR0000SA0');
    else if (id === 'CPILFESL') primary = await fetchBlsCpiOfficial('CUSR0000SA0L1E');
    else if (id === 'DEXUSEU') primary = await fetchDbnomicsSeries('FED/H10/RXI%24US_N.B.EU');
    else if (id === 'DEXJPUS') primary = await fetchDbnomicsSeries('FED/H10/RXI_N.B.JA');
    if (primary && primary.size > 20) return primary;
  } catch { /* fall through to FRED backup */ }

  return withFredSlot(async () => {
    const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`;
    try {
      const txt = await curlTextAsync(url, 5).catch(async () => (await fetchSafe(url, {}, 5000, 0)).text());
      const mp = new Map();
      for (const l of txt.split('\n').slice(1)) {
        const [d, v] = l.trim().split(',');
        if (d && v && v !== '.' && !isNaN(+v)) mp.set(d, +v);
      }
      if (mp.size > 0) return mp;
    } catch { /* graceful empty fallback when FRED Akamai blocks datacenter IP */ }
    return new Map();
  });
}

async function fetchYahooDaily(sym) {
  try {
    const p1 = Math.floor((Date.now() - 800 * 86400000) / 1000);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p1}&period2=${Math.floor(Date.now() / 1000)}&interval=1d`;
    const j = await (await fetchSafe(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 12000)).json();
    const r = j.chart?.result?.[0], ts = r?.timestamp || [], cl = r?.indicators?.quote?.[0]?.close || [], mp = new Map();
    for (let i = 0; i < ts.length; i++) if (cl[i] != null) mp.set(new Date(ts[i] * 1000).toISOString().slice(0, 10), +cl[i]);
    return mp;
  } catch { return new Map(); }
}

async function fetchOkxDerivatives() {
  try {
    const [fJ, lsJ] = await Promise.all([
      fetchSafe('https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=90', {}, 10000).then(r => r.json()),
      fetchSafe('https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=BTC&period=1D', {}, 10000).then(r => r.json()),
    ]);
    const rates = (fJ.data || []).map(d => +d.fundingRate);
    const r14 = rates.slice(0, 42);
    const gross14Ann = r14.length ? (r14.reduce((a, x) => a + x, 0) / r14.length) * 3 * 365 : 0;
    const latest8h = rates.length ? rates[0] : null;
    const lsVals = (lsJ.data || []).map(x => +x[1]);
    const curLS = lsVals[0] ?? null;
    const lsPct = curLS != null ? (lsVals.filter(x => x <= curLS).length / lsVals.length) * 100 : null;
    return {
      ok: true,
      gross_14d_ann_pct: +(gross14Ann * 100).toFixed(2),
      net_14d_cap_pct: +((gross14Ann / 1.5) * 100).toFixed(2),
      latest_8h_funding_pct: latest8h != null ? +(latest8h * 100).toFixed(4) : null,
      latest_8h_ann_pct: latest8h != null ? +(latest8h * 3 * 365 * 100).toFixed(2) : null,
      carry_gate_ok: gross14Ann >= 0.03,
      retail_ls_ratio: curLS,
      retail_ls_180d_pct: lsPct != null ? +lsPct.toFixed(1) : null,
    };
  } catch {
    return { ok: false, gross_14d_ann_pct: null, net_14d_cap_pct: null, latest_8h_funding_pct: null, latest_8h_ann_pct: null, carry_gate_ok: false, retail_ls_ratio: null, retail_ls_180d_pct: null };
  }
}

async function fetchDeribitOptionsRadar() {
  try {
    const nowMs = Date.now();
    const [dvolJ, bookJ] = await Promise.all([
      fetchSafe(`https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&resolution=1D&start_timestamp=${nowMs - 40 * 86400000}&end_timestamp=${nowMs}`, {}, 10000).then(r => r.json()),
      fetchSafe('https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option', {}, 10000).then(r => r.json()),
    ]);
    const dRows = dvolJ.result?.data || [];
    const latestDvol = dRows.length ? +dRows[dRows.length - 1][4] : null;
    const opts = bookJ.result || [];
    let putOI = 0, callOI = 0, spotIdx = 0;
    const putIVs = [], callIVs = [];
    const byExp = new Map();
    for (const o of opts) {
      if (!o.underlying_price || !o.open_interest) continue;
      spotIdx = o.underlying_price;
      const parts = o.instrument_name.split('-');
      if (parts.length !== 4) continue;
      const code = parts[1], strike = +parts[2], type = parts[3];
      if (type === 'P') putOI += o.open_interest; else if (type === 'C') callOI += o.open_interest;
      const expMs = Date.parse(code.replace(/(\d+)([A-Z]{3})(\d+)/, '$1 $2 20$3 08:00:00 UTC'));
      const dte = (expMs - nowMs) / 86400000;
      if (dte >= 14 && dte <= 45 && o.mark_iv > 10 && o.mark_iv < 250 && o.open_interest > 10) {
        const mny = strike / spotIdx;
        if (type === 'P' && mny >= 0.82 && mny <= 0.93) putIVs.push(o.mark_iv);
        if (type === 'C' && mny >= 1.07 && mny <= 1.18) callIVs.push(o.mark_iv);
      }
      if (isFinite(expMs) && expMs > nowMs && dte <= 42 && (type === 'C' || type === 'P')) {
        let rec = byExp.get(code);
        if (!rec) { rec = { code, expMs, totOi: 0, strikes: new Map() }; byExp.set(code, rec); }
        rec.totOi += o.open_interest;
        const sc = rec.strikes.get(strike) || { C: 0, P: 0 };
        sc[type] += o.open_interest;
        rec.strikes.set(strike, sc);
      }
    }
    let majorExpiry = null;
    const majors = [];
    for (const rec of byExp.values()) {
      const d = new Date(rec.expMs);
      const daysInMo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      const isLastFri = d.getUTCDay() === 5 && (d.getUTCDate() + 7 > daysInMo);
      if (isLastFri || rec.totOi >= 25000) {
        const tier = d.getUTCMonth() === 11 && isLastFri ? 'YEARLY_MEGA' : ([2, 5, 8].includes(d.getUTCMonth()) && isLastFri ? 'QUARTERLY' : 'MONTHLY');
        majors.push({ ...rec, tier });
      }
    }
    if (majors.length && spotIdx > 0) {
      majors.sort((a, b) => a.expMs - b.expMs);
      const tgt = majors[0];
      const calcMp = (minS = 0, maxS = Infinity) => {
        const sts = [...tgt.strikes.keys()].filter(s => s >= minS && s <= maxS).sort((a, b) => a - b);
        if (!sts.length) return null;
        let bestP = Infinity, bestS = null;
        for (const t of sts) {
          let p = 0;
          for (const s of sts) {
            const sc = tgt.strikes.get(s);
            if (t > s) p += (t - s) * sc.C;
            if (t < s) p += (s - t) * sc.P;
          }
          if (p < bestP) { bestP = p; bestS = t; }
        }
        return bestS;
      };
      let putWall = null, putWallOi = 0, callWall = null, callWallOi = 0;
      for (const [s, sc] of tgt.strikes.entries()) {
        if (s >= spotIdx * 0.88 && s <= spotIdx * 1.005 && sc.P > putWallOi) { putWallOi = sc.P; putWall = s; }
        if (s >= spotIdx * 0.995 && s <= spotIdx * 1.12 && sc.C > callWallOi) { callWallOi = sc.C; callWall = s; }
      }
      const hrs = +((tgt.expMs - nowMs) / 3600000).toFixed(1);
      majorExpiry = {
        expiry_code: tgt.code,
        tier: tgt.tier,
        hours_to_expiry: hrs,
        pin_window_36h_active: hrs > 0 && hrs <= 36,
        total_oi_btc: Math.round(tgt.totOi),
        full_max_pain_usd: calcMp(),
        active_band_max_pain_usd: calcMp(spotIdx * 0.75, spotIdx * 1.25) ?? calcMp(),
        put_wall_below_usd: putWall,
        call_wall_above_usd: callWall,
      };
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
      major_expiry_pin: majorExpiry,
    };
  } catch {
    return { ok: false, dvol_iv_pct: null, put_call_oi_ratio: null, otm_put_iv_pct: null, otm_call_iv_pct: null, put_minus_call_skew_pts: null, skew_regime: 'UNAVAILABLE', major_expiry_pin: null };
  }
}

async function fetchClosed1D_PAXG() {
  const now = Date.now();
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const rows = await (await fetchSafe(`${host}/api/v3/klines?symbol=PAXGUSDT&interval=1d&limit=300`, {}, 10000)).json();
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
    const j = await (await fetchSafe('https://api.alternative.me/fng/?limit=2', {}, 6000)).json();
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
    const pJ = await (await fetchSafe('https://bitcoin-data.com/v1/supply-profit/last', {}, 6000)).json();
    const prof = +(pJ?.supplyProfitBtc || 0);
    if (prof <= 0) return { ok: false, as_of: null, supply_profit_btc: null, supply_in_profit_pct: null, supply_in_loss_pct: null };
    return { ok: true, as_of: pJ.d || null, supply_profit_btc: prof, supply_in_profit_pct: null, supply_in_loss_pct: null };
  } catch {
    return { ok: false, as_of: null, supply_profit_btc: null, supply_in_profit_pct: null, supply_in_loss_pct: null };
  }
}

async function fetchCoinbaseSpotData() {
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const startIso = new Date((nowSec - 20 * 86400) * 1000).toISOString();
    const endIso = new Date(nowSec * 1000).toISOString();
    const hdr = { 'User-Agent': 'btc-master-engine/2.4.2' };

    const fetchLiveOffshorePx = async () => {
      for (const url of [
        'https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT',
        'https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT',
      ]) {
        try {
          const j = await (await fetchSafe(url, {}, 5000, 0)).json();
          if (j?.price && +j.price > 0) return +j.price;
        } catch { /* next */ }
      }
      try {
        const j = await (await fetchSafe('https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT', {}, 5000, 0)).json();
        const p = +(j?.data?.[0]?.last || 0);
        if (p > 0) return p;
      } catch { /* fallback null */ }
      return null;
    };

    const [candles, cbTick, offshorePx] = await Promise.all([
      fetchSafe(`https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start=${startIso}&end=${endIso}`, { headers: hdr }, 8000)
        .then(r => r.json()).catch(() => []),
      fetchSafe('https://api.exchange.coinbase.com/products/BTC-USD/ticker', { headers: hdr }, 6000)
        .then(r => r.json()).catch(() => null),
      fetchLiveOffshorePx(),
    ]);

    const dailyMap = new Map();
    if (Array.isArray(candles)) {
      for (const r of candles) {
        if (Array.isArray(r) && r[0] + 86400 <= nowSec && +r[4] > 0) {
          dailyMap.set(new Date(r[0] * 1000).toISOString().slice(0, 10), +r[4]);
        }
      }
    }
    const cbLivePx = cbTick?.price && +cbTick.price > 0 ? +cbTick.price : null;
    const liveUsd = (cbLivePx != null && offshorePx != null) ? +(cbLivePx - offshorePx).toFixed(1) : null;
    const liveBps = (cbLivePx != null && offshorePx != null && offshorePx > 0) ? +(((cbLivePx / offshorePx) - 1) * 10000).toFixed(1) : null;
    return { ok: dailyMap.size > 0 || liveBps != null, dailyMap, cbLivePx, offshorePx, liveUsd, liveBps };
  } catch {
    return { ok: false, dailyMap: new Map(), cbLivePx: null, offshorePx: null, liveUsd: null, liveBps: null };
  }
}

async function fetchBitboEtfFlows() {
  try {
    const html = await (await fetchSafe('https://bitbo.io/treasuries/etf-flows/', { headers: { 'User-Agent': 'btc-master-engine/2.5.0' } }, 10000)).text();
    const trs = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map(m => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => c[1].replace(/<[^>]+>/g, '').trim()));
    const hdr = trs.find(r => r[0] === 'Date') || [];
    const ibitIdx = hdr.indexOf('IBIT');
    const totIdx = hdr.indexOf('Totals') >= 0 ? hdr.indexOf('Totals') : (hdr.length - 1);
    const parsed = [];
    for (const r of trs) {
      if (!r.length || !/^[A-Z][a-z]{2}\s+\d{1,2},\s+\d{4}$/.test(r[0])) continue;
      const tot = Number(String(r[totIdx] ?? '').replace(/[,$]/g, ''));
      const ibit = ibitIdx >= 0 ? Number(String(r[ibitIdx] ?? '').replace(/[,$]/g, '')) : null;
      const dtObj = new Date(r[0] + ' UTC');
      if (Number.isFinite(tot) && !isNaN(dtObj.getTime())) {
        parsed.push({ dt: dtObj.toISOString().slice(0, 10), total_m: +tot.toFixed(1), ibit_m: Number.isFinite(ibit) ? +ibit.toFixed(1) : null });
      }
    }
    if (!parsed.length) return { ok: false };
    parsed.sort((a, b) => a.dt.localeCompare(b.dt));
    const latest = parsed[parsed.length - 1];
    const sum5 = parsed.slice(-5).reduce((s, x) => s + x.total_m, 0);
    const sum10 = parsed.slice(-10).reduce((s, x) => s + x.total_m, 0);
    let streak = 0;
    const sgn = latest.total_m >= 0 ? 1 : -1;
    for (let i = parsed.length - 1; i >= 0; i--) {
      if ((parsed[i].total_m >= 0 ? 1 : -1) === sgn) streak += sgn;
      else break;
    }
    return {
      ok: true,
      latest_date: latest.dt,
      latest_total_m: latest.total_m,
      latest_ibit_m: latest.ibit_m,
      sum_5d_m: +sum5.toFixed(1),
      sum_10d_m: +sum10.toFixed(1),
      streak_days: streak,
      days_available: parsed.length,
    };
  } catch {
    return { ok: false };
  }
}

async function fetchOkxFlowData() {
  try {
    const [oiJ, spJ] = await Promise.all([
      fetchSafe('https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-volume?ccy=BTC&period=1D', {}, 8000).then(r => r.json()).catch(() => null),
      fetchSafe('https://www.okx.com/api/v5/rubik/stat/taker-volume?ccy=BTC&instType=SPOT&period=1D', {}, 8000).then(r => r.json()).catch(() => null),
    ]);
    const oiArr = Array.isArray(oiJ?.data) ? oiJ.data : [];
    const spArr = Array.isArray(spJ?.data) ? spJ.data : [];
    const oi0 = oiArr[0] ? +oiArr[0][1] : null;
    const oi1 = oiArr[1] ? +oiArr[1][1] : null;
    const oi3 = oiArr[3] ? +oiArr[3][1] : null;
    // OKX v5 taker-volume: [ts, sellVol, buyVol]
    const spSell = spArr[0] ? +spArr[0][1] : null;
    const spBuy  = spArr[0] ? +spArr[0][2] : null;
    const asOfMs = oiArr[0]?.[0] ?? spArr[0]?.[0] ?? null;
    return {
      ok: oi0 != null || spBuy != null,
      as_of: asOfMs != null ? new Date(+asOfMs).toISOString().slice(0, 10) : null,
      oi_usd_b: oi0 != null ? +(oi0 / 1e9).toFixed(2) : null,
      oi_1d_pct: (oi0 != null && oi1 > 0) ? +(((oi0 / oi1) - 1) * 100).toFixed(2) : null,
      oi_3d_pct: (oi0 != null && oi3 > 0) ? +(((oi0 / oi3) - 1) * 100).toFixed(2) : null,
      spot_buy_btc: spBuy != null ? Math.round(spBuy) : null,
      spot_sell_btc: spSell != null ? Math.round(spSell) : null,
      spot_net_btc: (spBuy != null && spSell != null) ? Math.round(spBuy - spSell) : null,
    };
  } catch {
    return { ok: false, as_of: null, oi_usd_b: null, oi_1d_pct: null, oi_3d_pct: null, spot_buy_btc: null, spot_sell_btc: null, spot_net_btc: null };
  }
}

// ---------- Empty Placeholders for Live-Only Non-Historical Endpoints ----------
const EMPTY_LIVE = {
  deriv:    { ok: false, gross_14d_ann_pct: null, net_14d_cap_pct: null, latest_8h_funding_pct: null, latest_8h_ann_pct: null, carry_gate_ok: false, retail_ls_ratio: null, retail_ls_180d_pct: null },
  deribit:  { ok: false, dvol_iv_pct: null, put_call_oi_ratio: null, otm_put_iv_pct: null, otm_call_iv_pct: null, put_minus_call_skew_pts: null, skew_regime: 'HISTORICAL_N/A' },
  paxg:     { ok: false, as_of_1d: null, price_usd: null, sma50_usd: null, sma200_usd: null, uptrend: false },
  fng:      { ok: false, value: null, prev_value: null, classification: 'HISTORICAL_N/A' },
  supplyPL: { ok: false, as_of: null, supply_profit_btc: null, supply_in_profit_pct: null, supply_in_loss_pct: null },
  cbSpot:   { ok: false, dailyMap: new Map(), cbLivePx: null, offshorePx: null, liveUsd: null, liveBps: null },
  etfRaw:   { ok: false },
  okxFlow:  { ok: false, as_of: null, oi_usd_b: null, oi_1d_pct: null, oi_3d_pct: null, spot_buy_btc: null, spot_sell_btc: null, spot_net_btc: null },
};

// ---------- Fetch All Feeds (Live OR Strictly Capped Historical --as-of) ----------
export async function fetchAllFeeds(opts = {}) {
  const syms = opts.syms || CLI_SYMS;
  const asOfRaw = opts.asOf || null;
  if (!asOfRaw) {
    const [bars4hEntries, bin1dMap, cmRaw, stableMap, walcl, tga, rrp, dgs2, ecbMap, bojMap, dxyMap, eurusdMap, usdjpyMap, deriv, deribit, paxg, fng, supplyPL, cbSpot, hygMap, iefMap, vixMap, ndxMap, hyOasMap, etfRaw, okxFlow, tnxMap, mstrMap, cpiAllMap, cpiCoreMap] = await Promise.all([
      Promise.all(syms.map(async s => [s, await fetchClosed4H(s, 1200)])),
      fetchClosed1D_Binance(),
      fetchCoinMetrics(),
      fetchStablecoins(),
      fetchFredCsv('WALCL'),
      fetchFredCsv('WTREGEN'),
      fetchFredCsv('RRPONTSYD'),
      fetchFredCsv('DGS2'),
      fetchFredCsv('ECBASSETSW'),
      fetchFredCsv('JPNASSETS'),
      fetchYahooDaily('DX-Y.NYB'),
      fetchYahooDaily('EURUSD=X'),
      fetchYahooDaily('JPY=X'),
      fetchOkxDerivatives(),
      fetchDeribitOptionsRadar(),
      fetchClosed1D_PAXG(),
      fetchFearAndGreed(),
      fetchSupplyProfitLoss(),
      fetchCoinbaseSpotData(),
      fetchYahooDaily('HYG'),
      fetchYahooDaily('IEF'),
      fetchYahooDaily('^VIX'),
      fetchYahooDaily('^NDX'),
      fetchFredCsv('BAMLH0A0HYM2'),
      fetchBitboEtfFlows(),
      fetchOkxFlowData(),
      fetchYahooDaily('^TNX'),
      fetchYahooDaily('MSTR'),
      fetchFredCsv('CPIAUCSL'),
      fetchFredCsv('CPILFESL'),
    ]);
    const [dexuseuMap, dexjpusMap] = await Promise.all([
      eurusdMap.size < 200 ? fetchFredCsv('DEXUSEU') : Promise.resolve(new Map()),
      usdjpyMap.size < 200 ? fetchFredCsv('DEXJPUS') : Promise.resolve(new Map()),
    ]);
    return { bars4hBySym: Object.fromEntries(bars4hEntries), bin1dMap, cmRaw, stableMap, walcl, tga, rrp, dgs2, ecbMap, bojMap, dxyMap, eurusdMap, usdjpyMap, dexuseuMap, dexjpusMap, deriv, deribit, paxg, fng, supplyPL, cbSpot, hygMap, iefMap, vixMap, ndxMap, hyOasMap, etfRaw, okxFlow, tnxMap, mstrMap, cpiAllMap, cpiCoreMap };
  }

  // Strictly capped historical fetch (API-level ceiling <= asOfMs so post-cutoff bars are never even downloaded)
  const asOfDate = asOfRaw.slice(0, 10);
  const asOfMs = asOfRaw.includes('T') ? Date.parse(asOfRaw) : Date.parse(asOfDate + 'T23:59:59.999Z');
  const start4hMs = asOfMs - 1250 * 4 * 3600000;
  const start1dMs = asOfMs - 1850 * 86400000;
  const startCmDt = new Date(start1dMs - 60 * 86400000).toISOString().slice(0, 10);

  async function fetchBinCap(sym, iv, startMs) {
    const mp = new Map();
    let cur = Math.max(Date.UTC(2017, 7, 17), startMs);
    const step = iv === '1d' ? 86400000 : 14400000;
    while (cur < asOfMs) {
      const rows = await (await fetchSafe(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}USDT&interval=${iv}&startTime=${cur}&endTime=${asOfMs}&limit=1000`, {}, 15000)).json();
      if (!Array.isArray(rows) || !rows.length) break;
      for (const k of rows) {
        if (+k[6] <= asOfMs) {
          const dt = new Date(+k[0]).toISOString().slice(0, 10);
          const key = iv === '1d' ? dt : +k[0];
          if (iv !== '1d' || dt <= asOfDate) {
            mp.set(key, { t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], tbv: k[9] != null ? +k[9] : null });
          }
        }
      }
      cur = +rows[rows.length - 1][0] + step;
      if (rows.length < 1000) break;
    }
    return iv === '1d' ? mp : { bars: [...mp.values()].sort((a, b) => a.t - b.t), src: `Binance ${sym}USDT (hist)` };
  }

  async function fetchCMCap() {
    const out = [];
    let url = `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,CapMVRVCur,SplyExNtv,SplyCur,AdrActCnt&frequency=1d&start_time=${startCmDt}&end_time=${asOfDate}&page_size=10000`;
    while (url) { const j = await (await fetchSafe(url, {}, 18000)).json(); if (j.data) out.push(...j.data); url = j.next_page_url || null; }
    return out.filter(r => r.PriceUSD && r.CapMVRVCur && r.time.slice(0, 10) <= asOfDate);
  }

  async function fetchYahooCap(sym) {
    try {
      const p1 = Math.floor((start1dMs - 60 * 86400000) / 1000);
      const p2 = Math.floor(asOfMs / 1000) + 86400;
      const j = await (await fetchSafe(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p1}&period2=${p2}&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 15000)).json();
      const r = j.chart?.result?.[0], ts = r?.timestamp || [], cl = r?.indicators?.quote?.[0]?.close || [], mp = new Map();
      for (let i = 0; i < ts.length; i++) {
        const dt = new Date(ts[i] * 1000).toISOString().slice(0, 10);
        if (cl[i] != null && dt <= asOfDate) mp.set(dt, +cl[i]);
      }
      return mp;
    } catch { return new Map(); }
  }

  async function fetchStablesCap() {
    try {
      const j = await (await fetchSafe('https://stablecoins.llama.fi/stablecoincharts/all', {}, 15000)).json();
      const mp = new Map();
      for (const r of j) { const dt = new Date(+r.date * 1000).toISOString().slice(0, 10); if (dt <= asOfDate) mp.set(dt, +(r.totalCirculatingUSD?.peggedUSD || 0)); }
      return mp;
    } catch { return new Map(); }
  }

  const [bars4hEntries, bin1dMap, cmRaw, stableMap, walcl, tga, rrp, dgs2, ecbMap, bojMap, dxyMap, eurusdMap, usdjpyMap, hygMap, iefMap, vixMap, ndxMap, hyOasMap, tnxMap, mstrMap, cpiAllMap, cpiCoreMap] = await Promise.all([
    Promise.all(syms.map(async s => [s, await fetchBinCap(s, '4h', start4hMs)])),
    fetchBinCap('BTC', '1d', start1dMs),
    fetchCMCap(),
    fetchStablesCap(),
    fetchFredCsv('WALCL'),
    fetchFredCsv('WTREGEN'),
    fetchFredCsv('RRPONTSYD'),
    fetchFredCsv('DGS2'),
    fetchFredCsv('ECBASSETSW'),
    fetchFredCsv('JPNASSETS'),
    fetchYahooCap('DX-Y.NYB'),
    fetchYahooCap('EURUSD=X'),
    fetchYahooCap('JPY=X'),
    fetchYahooCap('HYG'),
    fetchYahooCap('IEF'),
    fetchYahooCap('^VIX'),
    fetchYahooCap('^NDX'),
    fetchFredCsv('BAMLH0A0HYM2'),
    fetchYahooCap('^TNX'),
    fetchYahooCap('MSTR'),
    fetchFredCsv('CPIAUCSL'),
    fetchFredCsv('CPILFESL'),
  ]);
  const [dexuseuMap, dexjpusMap] = await Promise.all([
    eurusdMap.size < 200 ? fetchFredCsv('DEXUSEU') : Promise.resolve(new Map()),
    usdjpyMap.size < 200 ? fetchFredCsv('DEXJPUS') : Promise.resolve(new Map()),
  ]);
  return {
    bars4hBySym: Object.fromEntries(bars4hEntries),
    bin1dMap, cmRaw, stableMap, walcl, tga, rrp, dgs2, ecbMap, bojMap, dxyMap, eurusdMap, usdjpyMap, dexuseuMap, dexjpusMap, hygMap, iefMap, vixMap, ndxMap, hyOasMap, tnxMap, mstrMap, cpiAllMap, cpiCoreMap,
    ...EMPTY_LIVE,
  };
}

// ============================================================================
// CORE ENGINE EVALUATOR (Live OR Strict Zero-Lookahead --as-of Time-Machine)
// ============================================================================
export function evaluateMasterEngine(rawFeeds, opts = {}) {
  const CAPITAL      = Math.max(100, Number(opts.capital ?? CLI_CAPITAL) || 10000);
  const INVEST_SHARE = opts.investShare ?? CLI_INVEST_SHARE;
  const TRADE_SHARE  = opts.tradeShare  ?? CLI_TRADE_SHARE;
  const TRADE_MODE   = (opts.tradeMode ?? CLI_TRADE_MODE).toLowerCase() === 'multi' ? 'multi' : 'btc';
  const BEAR_GOLD    = opts.bearGold ?? CLI_BEAR_GOLD;
  const LOG_PAPER    = opts.logPaper !== undefined ? opts.logPaper : CLI_LOG_PAPER;
  const SYMS         = TRADE_MODE === 'multi' ? ['BTC', 'ETH', 'SOL', 'BNB'] : ['BTC'];

  // HARD CAUSAL FIREWALL: When asOf is set, every single series is hard-truncated <= asOf
  // BEFORE a single indicator, rolling rank, or state machine runs; live-only endpoints are zeroed.
  const asOfRaw = opts.asOf ?? null;
  const asOfDate = asOfRaw ? asOfRaw.slice(0, 10) : null;
  const asOfMs = asOfRaw ? (asOfRaw.includes('T') ? Date.parse(asOfRaw) : Date.parse(asOfDate + 'T23:59:59.999Z')) : null;
  const sliceDateMap = mp => {
    if (!asOfDate || !mp) return mp || new Map();
    const out = new Map();
    for (const [k, v] of mp.entries()) if (k <= asOfDate) out.set(k, v);
    return out;
  };

  const bars4hBySym = asOfMs
    ? Object.fromEntries(Object.entries(rawFeeds.bars4hBySym).map(([s, obj]) => [
        s, { ...obj, bars: obj.bars.filter(b => b.t + 14400000 - 1 <= asOfMs) },
      ]))
    : rawFeeds.bars4hBySym;
  const bin1dMap   = sliceDateMap(rawFeeds.bin1dMap);
  const cmRaw      = asOfDate ? rawFeeds.cmRaw.filter(r => r.time.slice(0, 10) <= asOfDate) : rawFeeds.cmRaw;
  const stableMap  = sliceDateMap(rawFeeds.stableMap);
  const walcl      = sliceDateMap(rawFeeds.walcl);
  const tga        = sliceDateMap(rawFeeds.tga);
  const rrp        = sliceDateMap(rawFeeds.rrp);
  const dgs2       = sliceDateMap(rawFeeds.dgs2);
  const ecbMap     = sliceDateMap(rawFeeds.ecbMap);
  const bojMap     = sliceDateMap(rawFeeds.bojMap);
  const dxyMap     = sliceDateMap(rawFeeds.dxyMap);
  const eurusdMap  = sliceDateMap(rawFeeds.eurusdMap);
  const usdjpyMap  = sliceDateMap(rawFeeds.usdjpyMap);
  const dexuseuMap = sliceDateMap(rawFeeds.dexuseuMap);
  const dexjpusMap = sliceDateMap(rawFeeds.dexjpusMap);
  const hygMap     = sliceDateMap(rawFeeds.hygMap);
  const iefMap     = sliceDateMap(rawFeeds.iefMap);
  const vixMap     = sliceDateMap(rawFeeds.vixMap);
  const ndxMap     = sliceDateMap(rawFeeds.ndxMap);
  const hyOasMap   = sliceDateMap(rawFeeds.hyOasMap);
  const tnxMap     = sliceDateMap(rawFeeds.tnxMap);
  const mstrMap    = sliceDateMap(rawFeeds.mstrMap);
  const cpiAllMap  = sliceDateMap(rawFeeds.cpiAllMap);
  const cpiCoreMap = sliceDateMap(rawFeeds.cpiCoreMap);

  const deriv    = asOfDate ? EMPTY_LIVE.deriv    : rawFeeds.deriv;
  const deribit  = asOfDate ? EMPTY_LIVE.deribit  : rawFeeds.deribit;
  const paxg     = asOfDate ? EMPTY_LIVE.paxg     : rawFeeds.paxg;
  const fng      = asOfDate ? EMPTY_LIVE.fng      : rawFeeds.fng;
  const supplyPL = asOfDate ? EMPTY_LIVE.supplyPL : rawFeeds.supplyPL;
  const cbSpot   = asOfDate ? EMPTY_LIVE.cbSpot   : rawFeeds.cbSpot;
  const etfRaw   = asOfDate ? EMPTY_LIVE.etfRaw   : rawFeeds.etfRaw;
  const okxFlow  = asOfDate ? EMPTY_LIVE.okxFlow  : rawFeeds.okxFlow;

  const btc4h = bars4hBySym.BTC.bars;
  const iso = t => new Date(t).toISOString().replace('T', ' ').slice(0, 16) + 'Z';

// ============================================================================
// 1. DAILY PANEL: BOOK 1 (INVEST v2.2), MACRO LIQUIDITY TRINITY & SMART MONEY
// ============================================================================
const dRowsMap = new Map();
for (const r of cmRaw) {
  const dt = r.time.slice(0, 10), b = bin1dMap.get(dt);
  if (!b) continue;
  const w  = ffill(walcl, dt, 2), t = ffill(tga, dt, 2), rr = ffill(rrp, dt, 1, 7);
  // Strict zero-lookahead G3 Central Bank publication lags:
  // Fed +2d (Wed->Thu), ECB +5d (Fri->Tue), BOJ +40d (FRED YYYY-MM-01 represents month-end, published early next month),
  // Yahoo FX +1d (fallback FRED H.10 FX +8d).
  const ec = ffill(ecbMap, dt, 5, 14);
  const bj = ffill(bojMap, dt, 40, 45);
  const eu = ffill(eurusdMap, dt, 1, 7) ?? ffill(dexuseuMap, dt, 8, 14);
  const jp = ffill(usdjpyMap, dt, 1, 7) ?? ffill(dexjpusMap, dt, 8, 14);
  const netLiqB = (w != null && t != null && rr != null) ? ((w - t) / 1000 - rr) : null;
  const ecbUsdB = (ec != null && eu != null) ? (ec * eu / 1000) : null;
  const bojUsdB = (bj != null && jp != null) ? ((bj * 100 / jp) / 1000) : null;
  const g3UsdB  = (netLiqB != null && ecbUsdB != null && bojUsdB != null) ? (netLiqB + ecbUsdB + bojUsdB) : null;
  dRowsMap.set(dt, {
    dt, px: b.c, c: b.c, h: b.h, l: b.l, v: b.v,
    mvrv: +r.CapMVRVCur, realPx: +r.PriceUSD / +r.CapMVRVCur,
    splyCur: +(r.SplyCur || 0), cexSply: +(r.SplyExNtv || 0), stableUsd: stableMap.get(dt) || null,
    netLiqB, ecbUsdB, bojUsdB, g3UsdB,
    dgs2: ffill(dgs2, dt, 1, 7),
    dxy: ffill(dxyMap, dt, 1, 7),
  });
}
const dRows = [...dRowsMap.values()].sort((a, b) => a.dt.localeCompare(b.dt));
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

// G3 Global CB Liquidity Pipeline (FedNet + ECB USD + BOJ USD, 72D ROC smoothed EMA12)
// - oscG3_72[k]       : current impulse -> forward 45-60D macro liquidity season (OOS 90D p=0.001)
// - g3Lead45Arr[k]    : strictly causal lag-45d impulse arriving in BTC today (Book 2 v2.7 Price-Confirmed 15% Leg)
const fG3_72 = dRows.map((r, k) => (k >= 72 && r.g3UsdB && dRows[k - 72].g3UsdB) ? (r.g3UsdB / dRows[k - 72].g3UsdB - 1) : null);
const oscG3_72 = emaSafe(fG3_72, 12);
const g3Lead45Arr = dRows.map((_, k) => (k >= 45 ? oscG3_72[k - 45] : null));
const g3Lead45ByDate = new Map(dRows.map((r, k) => [r.dt, g3Lead45Arr[k]]));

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
if (smScore >= 68) smPhase = 'ACTIVE_ACCUMULATION';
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
// 1B. TOP / DISTRIBUTION RADAR v2.9 (Full Regime-Split BEAR-LOCKED + BULL-UPGRADED)
// ============================================================================
// Strictly causal on closed 1D Binance Spot OHLCV + DXY + MVRV + CMF 30D + Yahoo HYG/IEF/VIX.
// Active ONLY when BTC is near highs (>= 88% of 60D High) to avoid overlap with Bear Radar.
const smaSafe = (arr, p) => {
  const o = Array(arr.length).fill(null);
  let s = 0, cnt = 0;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] != null) { s += arr[i]; cnt++; }
    if (i >= p && arr[i - p] != null) { s -= arr[i - p]; cnt--; }
    if (i >= p - 1 && cnt >= p * 0.75) o[i] = s / cnt;
  }
  return o;
};

const topBars = [...bin1dMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, b]) => ({ dt, ...b }));
const invHotByDate = new Map(dRows.map((r, k) => [r.dt, invHotArr[k]]));
const cmMvrvMap = new Map();
const cmAdrMap = new Map();
for (const r of cmRaw) {
  const dt = r.time.slice(0, 10);
  if (r.CapMVRVCur != null) cmMvrvMap.set(dt, +r.CapMVRVCur);
  if (r.AdrActCnt != null) cmAdrMap.set(dt, +r.AdrActCnt);
}

const tC = topBars.map(b => b.c), tV = topBars.map(b => b.v);
const tRsi = rsi(tC, 14);
const tDxy = topBars.map(b => ffill(dxyMap, b.dt, 1, 7));
const ppSma50 = smaSafe(tC, 50);
const ppSma200 = smaSafe(tC, 200);
const tSma200 = ppSma200;
const ppMvrv = topBars.map(b => ffill(cmMvrvMap, b.dt, 1, 5));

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

// Causal HYG/IEF Credit Crack array & map (VIX < 28 early-crack regime)
const tHygIef = topBars.map(b => {
  const h = ffill(hygMap, b.dt, 1, 7), i = ffill(iefMap, b.dt, 1, 7);
  return (h != null && i != null && i > 0) ? (h / i) : null;
});
const tRawCrack = Array(topBars.length).fill(false);
const creditCrackByDate = new Map();
for (let k = 0; k < topBars.length; k++) {
  const dt = topBars[k].dt;
  let crk = false;
  if (k >= 49 && tHygIef[k] != null) {
    let s = 0, cnt = 0;
    for (let j = k - 49; j <= k; j++) if (tHygIef[j] != null) { s += tHygIef[j]; cnt++; }
    const m50 = cnt >= 40 ? (s / cnt) : null;
    const vix = ffill(vixMap, dt, 1, 7);
    crk = m50 != null && tHygIef[k] < m50 && (vix == null || vix < 28);
  }
  tRawCrack[k] = crk;
  creditCrackByDate.set(dt, crk);
}

const tRawLowVol = Array(topBars.length).fill(false);
const tRawFailBrk = Array(topBars.length).fill(false);
const tRawDxyHead = Array(topBars.length).fill(false);
const tRawRsiDiv = Array(topBars.length).fill(false);
const tRawCrkStall = Array(topBars.length).fill(false);
for (let k = 65; k < topBars.length; k++) {
  let hi60 = 0, hi45 = 0, hi30 = 0, lo15 = Infinity, maxRsi25 = 0, vol14s = 0, vol60s = 0;
  for (let j = k - 59; j <= k; j++) { if (tC[j] > hi60) hi60 = tC[j]; vol60s += tV[j]; }
  for (let j = k - 44; j <= k; j++) if (tC[j] > hi45) hi45 = tC[j];
  for (let j = k - 30; j <= k; j++) if (tC[j] > hi30) hi30 = tC[j];
  for (let j = k - 15; j < k; j++) if (tC[j] < lo15) lo15 = tC[j];
  for (let j = k - 24; j <= k; j++) if (tRsi[j] != null && tRsi[j] > maxRsi25) maxRsi25 = tRsi[j];
  for (let j = k - 13; j <= k; j++) vol14s += tV[j];
  const vol14 = vol14s / 14, vol60 = vol60s / 60;
  const stall10 = (tC[k] / tC[k - 10] - 1) < 0.02;
  tRawLowVol[k] = (tC[k] / tC[k - 30] - 1 >= 0.12) && (vol60 > 0 && vol14 < vol60 * 0.75);
  tRawFailBrk[k] = (hi30 >= hi60 * 0.99) && (tC[k] < lo15);
  tRawDxyHead[k] = (tDxy[k] != null && tDxy[k - 25] != null) && (tDxy[k] / tDxy[k - 25] - 1 >= 0.025) && stall10;
  tRawRsiDiv[k] = tRsi[k] != null && (tC[k] >= hi45 * 0.94) && (maxRsi25 >= 68) && (tRsi[k] <= maxRsi25 - 8);
  tRawCrkStall[k] = tRawCrack[k] && stall10;
}

function evalTopScore(k) {
  const isBearRegime = tSma200[k] != null && tC[k] < tSma200[k];
  const regime = isBearRegime ? 'BEAR' : 'BULL';
  const redThreshold = isBearRegime ? '40+FailBrk' : '55';
  if (k < 75) {
    return {
      score: 0, baseScore: 0, inTopZone: false, isRed: false, isBearRegime, regime, redThreshold,
      hi60: null, distPct: null, volRatio: null, dxy25Pct: null,
      lowVol: false, failBrk: false, dxyHead: false, rsiDiv: false, heatOrDist: false,
      bullHotFail: false, bullMacroDist: false,
    };
  }
  let hi60 = 0, vol14s = 0, vol60s = 0;
  for (let j = k - 59; j <= k; j++) { if (tC[j] > hi60) hi60 = tC[j]; vol60s += tV[j]; }
  for (let j = k - 13; j <= k; j++) vol14s += tV[j];
  const distPct = +((tC[k] / hi60 - 1) * 100).toFixed(1);
  const volRatio = vol60s > 0 ? +((vol14s / 14) / (vol60s / 60)).toFixed(2) : null;
  const dxy25Pct = (tDxy[k] != null && tDxy[k - 25] != null) ? +((tDxy[k] / tDxy[k - 25] - 1) * 100).toFixed(2) : null;
  const inTopZone = tC[k] >= hi60 * 0.88;
  if (!inTopZone) {
    return {
      score: 0, baseScore: 0, inTopZone: false, isRed: false, isBearRegime, regime, redThreshold,
      hi60: +hi60.toFixed(0), distPct, volRatio, dxy25Pct,
      lowVol: false, failBrk: false, dxyHead: false, rsiDiv: false, heatOrDist: false,
      bullHotFail: false, bullMacroDist: false,
    };
  }
  const anyK = (arr, w) => { for (let j = Math.max(0, k - w + 1); j <= k; j++) if (arr[j]) return true; return false; };
  const lowVol = anyK(tRawLowVol, 7);
  const failBrk = anyK(tRawFailBrk, 5);
  const dxyHead = anyK(tRawDxyHead, 7);
  const rsiDiv = anyK(tRawRsiDiv, 5);
  const mvrvHot = !!ffill(invHotByDate, topBars[k].dt, 0, 5);
  const heatOrDist = !!mvrvHot || (tCmf30[k] != null && tCmf30[k] < -0.05);
  const baseScore = (lowVol ? 25 : 0) + (failBrk ? 25 : 0) + (dxyHead ? 20 : 0) + (rsiDiv ? 15 : 0) + (heatOrDist ? 15 : 0);

  // BEAR-TOP (<1D SMA200): 100% LOCKED TO v2.8 (score >= 40 + FailBrk; 4/4 = 100% bear relief tops)
  // BULL-TOP (>=1D SMA200): UPGRADED v2.9 (+15 Cycle-Hot FailBrk | +30 High-MVRV>=2.2 Macro Credit & <SMA50 Crack; MC p=0.0003, OOS p=0.0041)
  const bullHotFail = !isBearRegime && !!mvrvHot && failBrk;
  const bullMacroDist = !isBearRegime && (ppMvrv[k] != null && ppMvrv[k] >= 2.2) && failBrk && anyK(tRawCrkStall, 5) && (ppSma50[k] != null && tC[k] < ppSma50[k]);
  const score = isBearRegime ? baseScore : Math.min(100, baseScore + (bullHotFail ? 15 : 0) + (bullMacroDist ? 30 : 0));
  const isRed = isBearRegime ? (baseScore >= 40 && failBrk) : (score >= 55);

  return {
    score, baseScore, inTopZone: true, isRed, isBearRegime, regime, redThreshold,
    hi60: +hi60.toFixed(0), distPct, volRatio, dxy25Pct,
    lowVol, failBrk, dxyHead, rsiDiv, heatOrDist, bullHotFail, bullMacroDist,
  };
}

function classifyTopLight(res) {
  if (!res.inTopZone) return { light: 'AMAN', emoji: '🟢', status: 'OFF_BELOW_HIGH', brief: `OFF (${res.distPct}% dr 60D High — di Luar Zona Puncak, Mode ${res.regime}-TOP, Pantau Bear Radar)` };
  if (res.isRed) {
    if (res.isBearRegime) {
      return { light: 'MERAH', emoji: '🔴', status: 'BEAR_RELIEF_TOP_WARNING', brief: 'BEAR-TOP MERAH (Relief Rally Patah >=40+FailBrk) — Jangan FOMO / Kunci Profit Pantulan!' };
    }
    const bullReason = res.bullMacroDist
      ? 'MVRV>=2.2 + FailBrk + Credit Crack + <SMA50'
      : res.bullHotFail
        ? 'Cycle-Hot MVRV + FailBrk (Parabolic Exhaustion)'
        : 'Distribusi Puncak Kuat >=55';
    return { light: 'MERAH', emoji: '🔴', status: 'BULL_TOP_DISTRIBUTION_WARNING', brief: `BULL-TOP MERAH (${bullReason}) — Stop FOMO/Leverage, Siap Kunci Profit Sebagian!` };
  }
  if (res.score >= 30) return { light: 'KUNING', emoji: '🟡', status: 'ELEVATED_TOP_RISK', brief: `WASPADA PUNCAK (${res.regime}-TOP, butuh >=${res.redThreshold} utk MERAH) — Jangan FOMO Tambah Posisi Baru` };
  return { light: 'AMAN', emoji: '🟢', status: 'CLEAR', brief: `AMAN (${res.regime}-TOP) — Dekat 60D High, Tidak Ada Sinyal Distribusi Puncak` };
}

// Causal daily maps for v2.9 No-FOMO Re-Entry Guard & Bull Pre-Pump Anti-Conflict Gate
const topEvalArr = topBars.map((_, k) => evalTopScore(k));
const topScoreByDate = new Map();
const topRed10ByDate = new Map();
for (let k = 0; k < topBars.length; k++) {
  const dt = topBars[k].dt;
  topScoreByDate.set(dt, topEvalArr[k].score);
  let red10 = false;
  for (let j = Math.max(0, k - 9); j <= k; j++) if (topEvalArr[j].isRed) { red10 = true; break; }
  topRed10ByDate.set(dt, red10);
}

const ti = topBars.length - 1;
const trNow = topEvalArr[ti];
const trPrev = topEvalArr[ti - 1];
const trLightNow = classifyTopLight(trNow);
const trLightPrev = classifyTopLight(trPrev);
const topRadarChanged = trLightNow.light !== trLightPrev.light;

const topDistributionRadar = {
  as_of_closed_1d: topBars[ti]?.dt ?? null,
  regime: trNow.regime,
  red_threshold: trNow.redThreshold,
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
    sma50_1d_usd: ppSma50[ti] != null ? +ppSma50[ti].toFixed(0) : null,
    sma200_1d_usd: tSma200[ti] != null ? +tSma200[ti].toFixed(0) : null,
    mvrv_lag1d: ppMvrv[ti] != null ? +ppMvrv[ti].toFixed(3) : null,
    vol_14d_vs_60d_ratio: trNow.volRatio,
    dxy_25d_chg_pct: trNow.dxy25Pct,
    rsi_1d: tRsi[ti] != null ? +tRsi[ti].toFixed(1) : null,
    cmf_30d: tCmf30[ti] != null ? +tCmf30[ti].toFixed(3) : null,
  },
  components: {
    low_vol_rally_25pts: trNow.lowVol,
    failed_breakout_double_top_25pts: trNow.failBrk,
    dxy_macro_headwind_20pts: trNow.dxyHead,
    rsi_1d_bearish_div_15pts: trNow.rsiDiv,
    mvrv_heat_or_cmf_dist_15pts: trNow.heatOrDist,
    bull_cycle_hot_fail_brk_15pts: trNow.bullHotFail,
    bull_macro_credit_sma50_crack_30pts: trNow.bullMacroDist,
  },
};

// ============================================================================
// 1C. PRE-PUMP IGNITION RADAR v2.9 (Full Regime-Split BEAR-M1 + BULL-LAUNCHPAD)
// ============================================================================
// Strictly causal closed 1D:
//   - BEAR (<1D SMA200): 100% LOCKED v2.7 M1 Exhaustion Coil (VolDry + BBW-Sqz + Reset).
//   - BULL (>=1D SMA200): Classic M1 OR Post-Shakeout Calm Launchpad (20d minRSI<=45 + Reclaim >SMA50 & RSI rising
//     + Calm BBW<=p45 + !MVRVHot + !TopRed10 + !CreditCrack + Ret7<=+8% + Tkr14>=p25).
//   - Full Audit (2018-2026): N=16 HIJAU, 88% >=+10% (OOS 88% 7/8, 0% crash, U/D 14.9x, MC p=0.0001; Bull-Only p=0.031).
// Passive early-warning HUD & Telegram flip alert — does NOT override Book 1/2 rules.
const ppBbw20 = topBars.map((_, k) => {
  if (k < 19) return null;
  let s = 0; for (let j = k - 19; j <= k; j++) s += tC[j];
  const m = s / 20;
  let sq = 0; for (let j = k - 19; j <= k; j++) sq += (tC[j] - m) ** 2;
  return m > 0 ? (2 * Math.sqrt(sq / 20)) / m : null;
});
const ppBbwRk180 = rollingRank(ppBbw20, 180);
const ppMvrvRk365 = rollingRank(ppMvrv, 365);
const ppMayer = topBars.map((b, k) => ppSma200[k] ? (b.c / ppSma200[k]) : null);
const ppMayerRk365 = rollingRank(ppMayer, 365);
const ppAdr = topBars.map(b => ffill(cmAdrMap, b.dt, 1, 5));
const ppAdr14 = smaSafe(ppAdr, 14);
const ppAdr60 = smaSafe(ppAdr, 60);
const ppTkrRaw = topBars.map(b => (b.tbv != null && b.v > 0) ? (b.tbv / b.v) : null);
const ppTkr14 = smaSafe(ppTkrRaw, 14);
const ppTkr14Rk180 = rollingRank(ppTkr14, 180);
const ppNdx = topBars.map(b => ffill(ndxMap, b.dt, 1, 7));
const ppNdx50 = smaSafe(ppNdx, 50);
const ppVolR = Array(topBars.length).fill(null);
for (let k = 60; k < topBars.length; k++) {
  let v14 = 0, v60 = 0;
  for (let j = k - 13; j <= k; j++) v14 += tV[j];
  for (let j = k - 59; j <= k; j++) v60 += tV[j];
  ppVolR[k] = v60 > 0 ? (v14 / 14) / (v60 / 60) : null;
}

function evalPrePumpScore(k) {
  const isBearRegime = tSma200[k] != null && tC[k] < tSma200[k];
  const regime = isBearRegime ? 'BEAR' : 'BULL';
  if (k < 210) {
    return {
      score: 0, rawScore: 0, regime, isBearRegime, activePath: 'NONE',
      inResetZone: false, inBase: false, notChasing: true, spotDump: false,
      volDry: false, squeeze: false, spotAbsorb: false, macroOk: false, deepVal: false,
      bullFlush: false, bullReclaim: false, bullCalmBase: false, bullNotChase7: true,
      bullSpotOk: true, bullTopClear: true, bullNotHot: true, minRsi20: null, rsiRising5: false, ret7Pct: null,
      valRank: null, mvrv: null, volRatio: null, bbwRk180: null, tkrRk180: null, vsSma50Pct: null, ret14Pct: null, sma50Usd: null, adrRatio: null, missing: [],
    };
  }

  // ---- Shared primitives ----
  const valRank = ppMvrvRk365[k] ?? ppMayerRk365[k];
  const inResetZone = valRank != null && valRank <= 0.60;
  const vsSma50 = ppSma50[k] ? (tC[k] / ppSma50[k] - 1) : null;
  const inBase = vsSma50 == null || vsSma50 >= -0.10;
  const ret14 = k >= 14 ? (tC[k] / tC[k - 14] - 1) : null;
  const ret7 = k >= 7 ? (tC[k] / tC[k - 7] - 1) : null;
  const notChasing = ret14 == null || ret14 <= 0.08;
  const volDry = ppVolR[k] != null && ppVolR[k] < 0.75;
  const squeeze = ppBbwRk180[k] != null && ppBbwRk180[k] <= 0.25;
  const tkrRk = ppTkr14Rk180[k];
  const spotDump = tkrRk != null && tkrRk < 0.15;
  const spotAbsorb = !spotDump && ((tkrRk != null && tkrRk >= 0.45) || (tCmf30[k] != null && tCmf30[k] >= 0.03));
  const creditCrack = creditCrackByDate.get(topBars[k].dt) ?? false;
  const ndxOk = ppNdx[k] != null && ppNdx50[k] != null && ppNdx[k] >= ppNdx50[k];
  const dxyDown = tDxy[k] != null && tDxy[k - 25] != null && (tDxy[k] / tDxy[k - 25] - 1 <= -0.015);
  const macroOk = !creditCrack && (ndxOk || dxyDown);
  const adrRatio = (ppAdr14[k] && ppAdr60[k]) ? (ppAdr14[k] / ppAdr60[k]) : null;
  const deepVal = (valRank != null && valRank <= 0.25) || (ppMvrv[k] != null && ppMvrv[k] < 1.25) || (adrRatio != null && adrRatio > 1.03);

  // ---- BEAR-MODE M1 (100% LOCKED TO v2.7!) ----
  const bearRawScore = (volDry ? 25 : 0) + (squeeze ? 25 : 0) + (spotAbsorb ? 20 : 0) + (macroOk ? 15 : 0) + (inBase ? (deepVal ? 15 : 5) : 0);
  const bearGreenEligible = inResetZone && inBase && notChasing && volDry && squeeze && !spotDump;
  const bearScore = bearGreenEligible ? bearRawScore : Math.min(bearRawScore, (inResetZone && inBase && !spotDump) ? 55 : 35);

  // ---- BULL-MODE Launchpad Primitives (Post-Shakeout Calm Base) ----
  let minRsi20 = 100;
  for (let j = Math.max(0, k - 19); j <= k; j++) if (tRsi[j] != null && tRsi[j] < minRsi20) minRsi20 = tRsi[j];
  if (minRsi20 === 100) minRsi20 = null;
  const rsiRising5 = tRsi[k] != null && tRsi[k - 5] != null && tRsi[k] > tRsi[k - 5];
  const mvrvHot = !!ffill(invHotByDate, topBars[k].dt, 0, 5);
  const bullTopClear = !(topRed10ByDate.get(topBars[k].dt) ?? false);
  const bullNotHot = !mvrvHot;
  const bullNotChase7 = ret7 == null || ret7 <= 0.08;
  const bullSpotOk = tkrRk == null || tkrRk >= 0.25;
  const bullFlush = minRsi20 != null && minRsi20 <= 45;
  const bullReclaim = ppSma50[k] != null && tC[k] > ppSma50[k] && rsiRising5;
  const bullCalmBase = ppBbwRk180[k] != null && ppBbwRk180[k] <= 0.45;
  const bullSafetyOk = bullNotHot && bullTopClear && !creditCrack && bullNotChase7 && bullSpotOk;
  const bullM1Hit = !isBearRegime && bearGreenEligible && bearRawScore >= 70 && bullTopClear && bullNotHot;
  const bullLaunchpadRaw = (bullFlush ? 25 : 0) + (bullReclaim ? 25 : 0) + (bullCalmBase ? 20 : 0) + (spotAbsorb ? 15 : 0) + (macroOk ? 15 : 0);
  const bullLaunchpadElig = !isBearRegime && bullSafetyOk && bullFlush && bullReclaim && bullCalmBase;
  const bullLaunchpadScore = bullLaunchpadElig
    ? Math.max(70, bullLaunchpadRaw)
    : Math.min(bullLaunchpadRaw, (bullSafetyOk && (bullFlush || bullCalmBase)) ? 55 : 35);

  let score, rawScore, activePath;
  const missing = [];
  if (isBearRegime) {
    score = bearScore;
    rawScore = bearRawScore;
    activePath = score >= 70 ? 'BEAR-M1' : score >= 40 ? 'BEAR-WATCH' : 'NONE';
    if (!inResetZone) missing.push('MVRV_Reset<=p60');
    if (!inBase) missing.push('Base>=-10%_SMA50');
    if (!notChasing) missing.push('NoChase_14D<=+8%');
    if (spotDump) missing.push('NoSpotDump>=p15');
    if (!volDry) missing.push('VolDry<0.75x');
    if (!squeeze) missing.push('BBW_Sqz<=p25');
    if (bearGreenEligible && score < 70) missing.push('SpotAbsorb/Macro/DeepVal');
  } else {
    score = bullM1Hit ? Math.max(bearScore, bullLaunchpadScore) : Math.max(bullLaunchpadScore, Math.min(bearScore, 55));
    rawScore = Math.max(bullLaunchpadRaw, bearRawScore);
    activePath = bullM1Hit ? 'BULL-M1' : bullLaunchpadElig ? 'BULL-LAUNCHPAD' : score >= 40 ? 'BULL-WATCH' : 'NONE';
    if (score < 70) {
      if (!bullNotHot) missing.push('NotMVRVHot');
      if (!bullTopClear) missing.push('NoTopRed10d');
      if (creditCrack) missing.push('NoCreditCrack');
      if (!bullNotChase7) missing.push('NoChase_7D<=+8%');
      if (!bullSpotOk) missing.push('SpotTkr>=p25');
      if (!bullFlush) missing.push('Shakeout_RSI20<=45');
      if (!bullReclaim) missing.push('Reclaim>SMA50&RSIup');
      if (!bullCalmBase) missing.push('CalmBase_BBW<=p45');
    }
  }

  return {
    score, rawScore, regime, isBearRegime, activePath,
    inResetZone, inBase, notChasing, spotDump,
    volDry, squeeze, spotAbsorb, macroOk, deepVal,
    bullFlush, bullReclaim, bullCalmBase, bullNotChase7, bullSpotOk, bullTopClear, bullNotHot,
    minRsi20: minRsi20 != null ? +minRsi20.toFixed(1) : null,
    rsiRising5,
    ret7Pct: ret7 != null ? +(ret7 * 100).toFixed(1) : null,
    valRank: valRank != null ? +(valRank * 100).toFixed(1) : null,
    mvrv: ppMvrv[k] != null ? +ppMvrv[k].toFixed(3) : null,
    volRatio: ppVolR[k] != null ? +ppVolR[k].toFixed(2) : null,
    bbwRk180: ppBbwRk180[k] != null ? +(ppBbwRk180[k] * 100).toFixed(1) : null,
    tkrRk180: tkrRk != null ? +(tkrRk * 100).toFixed(1) : null,
    vsSma50Pct: vsSma50 != null ? +(vsSma50 * 100).toFixed(1) : null,
    ret14Pct: ret14 != null ? +(ret14 * 100).toFixed(1) : null,
    sma50Usd: ppSma50[k] != null ? +ppSma50[k].toFixed(0) : null,
    adrRatio: adrRatio != null ? +adrRatio.toFixed(2) : null,
    missing,
  };
}

function classifyPrePumpLight(res) {
  if (res.score >= 70) {
    if (res.isBearRegime) {
      return { light: 'HIJAU', emoji: '🟢', status: 'BEAR_PRE_PUMP_IGNITION', brief: 'BEAR COIL PRA-PUMP KONFIRMASI (M1) — VolDry + BBW Squeeze + Reset Lengkap, Siaga Ekspansi!' };
    }
    const lbl = res.activePath === 'BULL-M1' ? 'BULL-M1 COIL' : 'BULL-LAUNCHPAD (Post-Shakeout Calm Base)';
    return { light: 'HIJAU', emoji: '🟢', status: 'BULL_PRE_PUMP_IGNITION', brief: `${lbl} KONFIRMASI — Shakeout + Reclaim >SMA50 + Base Tenang, Siaga Lanjut Pump!` };
  }
  if (res.score >= 40) {
    return res.isBearRegime
      ? { light: 'KUNING', emoji: '🟡', status: 'BEAR_COIL_WATCH', brief: 'SIAGA COIL (BEAR-M1) — Reset & Base Terbentuk, Tunggu VolDry + BBW Squeeze Lengkap' }
      : { light: 'KUNING', emoji: '🟡', status: 'BULL_LAUNCHPAD_WATCH', brief: 'SIAGA LAUNCHPAD (BULL) — Shakeout/Base Terpantau, Tunggu Konfirmasi Lengkap' };
  }
  return { light: 'OFF', emoji: '⚪', status: 'OFF_NOT_READY', brief: `BELUM SIAP (${res.regime} Mode) — Kurang: ${res.missing.slice(0, 3).join(', ') || 'Syarat'}` };
}

const ppNow = evalPrePumpScore(ti);
const ppPrev = evalPrePumpScore(ti - 1);
const ppLightNow = classifyPrePumpLight(ppNow);
const ppLightPrev = classifyPrePumpLight(ppPrev);
const ppRadarChanged = ppLightNow.light !== ppLightPrev.light;

const prePumpIgnitionRadar = {
  as_of_closed_1d: topBars[ti]?.dt ?? null,
  regime: ppNow.regime,
  active_path: ppNow.activePath,
  score_0_100: ppNow.score,
  prev_1d_score: ppPrev.score,
  light: ppLightNow.light,
  emoji: ppLightNow.emoji,
  status: ppLightNow.status,
  summary: ppLightNow.brief,
  changed: ppRadarChanged,
  hijau_flip: ppRadarChanged && (ppLightNow.light === 'HIJAU' || ppLightPrev.light === 'HIJAU'),
  prev_light: ppLightPrev.light,
  gates: {
    reset_zone_mvrv_rk60: ppNow.inResetZone,
    base_stabilized_vs_sma50: ppNow.inBase,
    not_chasing_14d_le_8pct: ppNow.notChasing,
    anti_spot_dump_ok: !ppNow.spotDump,
  },
  bull_launchpad: {
    min_rsi_20d: ppNow.minRsi20,
    rsi_rising_5d: ppNow.rsiRising5,
    ret_7d_pct: ppNow.ret7Pct,
    top_red_10d_clear: ppNow.bullTopClear,
    mvrv_hot_clear: ppNow.bullNotHot,
    spot_taker_ge_p25: ppNow.bullSpotOk,
    shakeout_flush_25pts: ppNow.bullFlush,
    reclaim_sma50_25pts: ppNow.bullReclaim,
    calm_base_bbw45_20pts: ppNow.bullCalmBase,
  },
  context: {
    mvrv_lag1d: ppNow.mvrv,
    mvrv_365d_pct: ppNow.valRank,
    vs_sma50_pct: ppNow.vsSma50Pct,
    sma50_1d_usd: ppNow.sma50Usd,
    ret_7d_pct: ppNow.ret7Pct,
    ret_14d_pct: ppNow.ret14Pct,
    vol_14d_vs_60d_ratio: ppNow.volRatio,
    bbw_180d_pct: ppNow.bbwRk180,
    spot_taker_14d_180d_pct: ppNow.tkrRk180,
    adr_14d_vs_60d_ratio: ppNow.adrRatio,
  },
  components: {
    vol_dry_up_25pts: ppNow.volDry,
    bbw_squeeze_25pts: ppNow.squeeze,
    spot_taker_cmf_absorb_20pts: ppNow.spotAbsorb,
    macro_tailwind_no_crack_15pts: ppNow.macroOk,
    deep_value_or_adr_15pts: ppNow.deepVal && ppNow.inBase,
  },
  missing_for_hijau: ppNow.missing,
};

// ============================================================================
// 2. COMPUTE BOOK 2: TRADE BOOK v2.6 (60% E1B + No-FOMO Gate + 40% TV-1 | 15% Band)
// ============================================================================
const REBAL_BAND = 0.15;
const tradeAlloc = { BTC: 0, ETH: 0, SOL: 0, BNB: 0 };
let tradeChanged = false, tradeSummary = '', btc4hSnap = null, e1bNowOn = false, e1bPrevOn = false;
const yest = ts => new Date(ts - 86400000).toISOString().slice(0, 10);

{
  const cl = btc4h.map(b => b.c), e50 = ema(cl, 50), e200 = ema(cl, 200), st = supertrend(btc4h, 10, 3), er = ker(cl, 24), a20 = atr(btc4h, 20);
  const state = Array(btc4h.length).fill(0), wE1B = Array(btc4h.length).fill(0);
  let pos = 0, curW = 0, lastNoFomoBlocked = false, lastNoFomoReason = 'NONE';
  for (let k = 0; k < btc4h.length; k++) {
    if (e200[k] == null || er[k] == null || a20[k] == null) { pos = 0; curW = 0; continue; }
    // Strictly causal No-FOMO Re-Entry Guard (yesterday's closed 1D Top Radar v2.8 [Bull>=55 | Bear>=40+FailBrk] + Credit Crack)
    const dKey = yest(btc4h[k].t);
    const topSc = topScoreByDate.get(dKey) ?? 0;
    const blkRed10 = topRed10ByDate.get(dKey) ?? false;
    const crack = creditCrackByDate.get(dKey) ?? false;
    const blkYelCrack = topSc >= 35 && crack;
    const noFomoBlock = blkRed10 || blkYelCrack;
    if (k === btc4h.length - 1) {
      lastNoFomoBlocked = noFomoBlock;
      lastNoFomoReason = (blkRed10 && blkYelCrack) ? 'TOP_RED_10D+CREDIT_CRACK' : blkRed10 ? 'TOP_RED_10D' : blkYelCrack ? 'TOP_YEL_PLUS_CREDIT_CRACK' : 'NONE';
    }
    if (!(e50[k] > e200[k]) || st.dir[k] <= 0) { pos = 0; curW = 0; }
    else if (pos === 0 && er[k] >= 0.22 && !noFomoBlock) { pos = 1; curW = Math.min(1, 0.020 / Math.max(a20[k] / cl[k], 0.005)); }
    state[k] = pos; wE1B[k] = pos === 1 ? curW : 0;
  }

  // TV-1 Multi-Horizon TSMOM {120, 240, 480} 4H bars (= 20d/40d/80d) + G3 Global CB Liquidity Leg (Price-Confirmed)
  // Rebalances ONCE DAILY at 00:00 UTC (20:00Z bar close)
  let heldTv = { raw: 0, h20: false, h40: false, h80: false, mult: 1.0, reclaim: { d20: null, d40: null, d80: null }, updatedAt: null };
  let heldG3 = { ok: false, active: false, lead45Osc: null, priceConfirmed: false };
  const tvEffArr = Array(btc4h.length).fill(0);
  const g3LegArr = Array(btc4h.length).fill(0);
  const g3OkArr  = Array(btc4h.length).fill(false);
  for (let k = 0; k < btc4h.length; k++) {
    const hr = new Date(btc4h[k].t).getUTCHours();
    if (k >= 480 && hr === 20) {
      const barDt = new Date(btc4h[k].t).toISOString().slice(0, 10);
      const h20 = cl[k] > cl[k - 120], h40 = cl[k] > cl[k - 240], h80 = cl[k] > cl[k - 480];
      const raw = ((h20 ? 1 : 0) + (h40 ? 1 : 0) + (h80 ? 1 : 0)) / 3;
      const tr = ffill(trinityByDate, barDt, 1, 7);
      const mult = (tr != null && tr < 0.35) ? 0.40 : 1.00;
      const g3Lead = ffill(g3Lead45ByDate, barDt, 1, 7);
      const g3Ok = g3Lead != null;
      const g3PriceConfirmed = raw > 0;
      const g3Active = g3Ok && g3Lead > 0 && g3PriceConfirmed;
      heldTv = {
        raw, h20, h40, h80, mult,
        reclaim: { d20: +cl[k - 120].toFixed(0), d40: +cl[k - 240].toFixed(0), d80: +cl[k - 480].toFixed(0) },
        updatedAt: iso(btc4h[k].t + 14400000),
      };
      heldG3 = { ok: g3Ok, active: g3Active, lead45Osc: g3Lead, priceConfirmed: g3PriceConfirmed };
    }
    tvEffArr[k] = heldTv.raw * heldTv.mult;
    g3LegArr[k] = heldG3.active ? 1 : 0;
    g3OkArr[k]  = heldG3.ok;
  }

  // Stateful 15% Rebalance Band across 4H bars (eliminates noisy small sub-15% clicks while always allowing clean 0% exits)
  // Book 2 v2.7 Blend: 52.5% E1B + 32.5% TV-1*Trinity + 15.0% Price-Confirmed G3_Lead45 (auto-fallback to 60/40 if G3 offline)
  const blendRawWeight = k => g3OkArr[k]
    ? Math.min(1.0, 0.525 * wE1B[k] + 0.325 * tvEffArr[k] + 0.150 * g3LegArr[k])
    : Math.min(1.0, 0.600 * wE1B[k] + 0.400 * tvEffArr[k]);
  let heldW = 0, prevHeldW = 0;
  for (let k = 0; k < btc4h.length; k++) {
    if (k === btc4h.length - 1) prevHeldW = heldW;
    const rawW = blendRawWeight(k);
    if (Math.abs(rawW - heldW) >= REBAL_BAND || (rawW === 0 && heldW > 0)) {
      heldW = rawW;
    }
  }

  const i = btc4h.length - 1;
  e1bNowOn = wE1B[i] > 0;
  e1bPrevOn = wE1B[i - 1] > 0;
  const rawNow = blendRawWeight(i);
  const wNow = heldW;
  const wPrev = prevHeldW;

  btc4hSnap = {
    bar_close_utc: iso(btc4h[i].t + 14400000),
    price: cl[i],
    ema50: +e50[i].toFixed(1),
    ema200: +e200[i].toFixed(1),
    regime_4h: e50[i] > e200[i] ? 'BULL' : 'BEAR',
    supertrend_dir: st.dir[i] > 0 ? 'UP' : 'DOWN',
    supertrend_line: +st.line[i].toFixed(1),
    ker24: +er[i].toFixed(3),
    atr20_pct: +((a20[i] / cl[i]) * 100).toFixed(2),
    leg_e1b_pct: +(wE1B[i] * 100).toFixed(1),
    e1b_nofomo_blocked: lastNoFomoBlocked,
    e1b_nofomo_reason: lastNoFomoReason,
    leg_tv1_cadence: 'DAILY_00Z',
    leg_tv1_last_update_utc: heldTv.updatedAt,
    leg_tv1_horizons: { d20: heldTv.h20 ? 'UP' : 'DOWN', d40: heldTv.h40 ? 'UP' : 'DOWN', d80: heldTv.h80 ? 'UP' : 'DOWN' },
    leg_tv1_raw_pct: +(heldTv.raw * 100).toFixed(1),
    leg_tv1_macro_mult: heldTv.mult,
    tv1_reclaim_prices: heldTv.reclaim,
    leg_g3_available: heldG3.ok,
    leg_g3_active: heldG3.active,
    leg_g3_pct: heldG3.active ? 15.0 : 0.0,
    leg_g3_lead45_osc_pct: heldG3.lead45Osc != null ? +(heldG3.lead45Osc * 100).toFixed(2) : null,
    leg_g3_price_confirmed: heldG3.priceConfirmed,
    rebalance_band_pct: 15,
    raw_target_weight_pct: +(rawNow * 100).toFixed(1),
    blended_v2_weight_pct: +(wNow * 100).toFixed(1),
  };

  if (TRADE_MODE === 'btc') {
    tradeAlloc.BTC = wNow;
    tradeChanged = Math.abs(wNow - wPrev) > 1e-6;
    if (wNow === 0 && wPrev === 0) {
      tradeSummary = rawNow > 0
        ? `FLAT_HOLD_BAND (Raw ${(rawNow * 100).toFixed(1)}% < 15% Band)`
        : 'FLAT_NO_TRADE (E1B=0% | TV1=0% | G3=0%)';
    } else if (wNow > wPrev + 1e-6) {
      tradeSummary = `INCREASE_BTC_LONG (${(wPrev * 100).toFixed(0)}% -> ${(wNow * 100).toFixed(1)}%)`;
    } else if (wNow < wPrev - 1e-6) {
      tradeSummary = wNow === 0 ? 'EXIT_FULL_TO_CASH/CARRY' : `REDUCE_BTC_LONG (${(wPrev * 100).toFixed(0)}% -> ${(wNow * 100).toFixed(1)}%)`;
    } else {
      tradeSummary = `HOLD_BTC_LONG (${(wNow * 100).toFixed(1)}%)`;
    }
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

// (Section 2B-2 Top Distribution Radar computed earlier in Section 1B to feed Book 2 v2.6 No-FOMO Gate)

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
// 3B. CONFLUENCE INTELLIGENCE v2.4.2 (Supply P/L + F&G + Funding + Whale Flow)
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
const compositeSentiment = +((0.45 * (fngVal ?? 50)) + (0.30 * skewNorm) + (0.25 * smScore)).toFixed(1);
const squeezeRisk = (deriv.gross_14d_ann_pct != null && deriv.gross_14d_ann_pct <= 0 && (supplyPL.supply_in_loss_pct ?? 0) >= 50 && (fngVal ?? 100) <= 25)
  ? 'HIGH (Negative Funding + Deep Network Loss + Extreme Fear)'
  : (((deriv.gross_14d_ann_pct != null && deriv.gross_14d_ann_pct <= 2) || (supplyPL.supply_in_loss_pct ?? 0) >= 45) && (fngVal ?? 100) <= 30)
    ? 'ELEVATED (Compressed Funding / Network Loss + Fear)'
    : 'LOW';

// Passive Whale Flow Monitor (Non-Intrusive HUD — Zero Effect on Book 1/2 Execution)
// Cross-cycle audit (2014-2026): Exchange Reserve Inflow Surge + Coinbase Discount = active falling-knife phase;
// flip to 14D Net Drain (<-5k BTC) + stabilized Coinbase Premium inside MVRV<1.00 = bottom accumulation context.
let exIdx = di;
while (exIdx >= 30 && !(dRows[exIdx].cexSply > 0) && di - exIdx < 4) exIdx--;
const exCur = dRows[exIdx]?.cexSply > 0 ? dRows[exIdx].cexSply : null;
const exChg7  = (exCur != null && exIdx >= 7  && dRows[exIdx - 7].cexSply  > 0) ? Math.round(exCur - dRows[exIdx - 7].cexSply)  : null;
const exChg14 = (exCur != null && exIdx >= 14 && dRows[exIdx - 14].cexSply > 0) ? Math.round(exCur - dRows[exIdx - 14].cexSply) : null;
const exChg30 = (exCur != null && exIdx >= 30 && dRows[exIdx - 30].cexSply > 0) ? Math.round(exCur - dRows[exIdx - 30].cexSply) : null;

const cbPairs = [...cbSpot.dailyMap.entries()]
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([dt, cbC]) => {
    const b = bin1dMap.get(dt);
    return (b && b.c > 0) ? { dt, usd: +(cbC - b.c).toFixed(1), bps: +(((cbC / b.c) - 1) * 10000).toFixed(1) } : null;
  })
  .filter(Boolean);
const cbLast = cbPairs.length ? cbPairs[cbPairs.length - 1] : null;
const cbLast7 = cbPairs.slice(-7);
const cbPrem7dBps = cbLast7.length >= 5
  ? +(cbLast7.reduce((s, x) => s + x.bps, 0) / cbLast7.length).toFixed(1)
  : null;

let wfStatus = 'NEUTRAL_MIXED', wfEmoji = '⚪', wfLabel = 'NEUTRAL / MIXED';
if (exChg7 != null && exChg7 > 15000 && cbPrem7dBps != null && cbPrem7dBps < -10) {
  wfStatus = 'DOUBLE_DUMP_INFLOW'; wfEmoji = '⚠️'; wfLabel = 'DOUBLE-DUMP INFLOW (Pisau Jatuh Aktif)';
} else if (exChg7 != null && exChg7 > 15000) {
  wfStatus = 'INFLOW_SURGE'; wfEmoji = '🟠'; wfLabel = 'INFLOW SURGE (Deposit Bursa Tinggi)';
} else if (cbPrem7dBps != null && cbPrem7dBps < -10) {
  wfStatus = 'US_SPOT_DISCOUNT'; wfEmoji = '🟡'; wfLabel = 'US SPOT DISCOUNT (Coinbase Jualan)';
} else if (exChg14 != null && exChg14 < -5000 && (cbPrem7dBps == null || cbPrem7dBps >= -5) && dCur.mvrv < 1.00) {
  wfStatus = 'NET_DRAIN_ACCUM'; wfEmoji = '🟢'; wfLabel = 'NET DRAIN ACCUM (Penarikan Bursa + Value)';
} else if (exChg14 != null && exChg14 < -5000 && (cbPrem7dBps == null || cbPrem7dBps >= -5)) {
  wfStatus = 'NET_DRAIN_NON_VALUE'; wfEmoji = '🔵'; wfLabel = 'NET DRAIN (Penarikan Bursa, MVRV>=1.0)';
}
const fmtK = v => v == null ? 'n/a' : `${v >= 0 ? '+' : ''}${(v / 1000).toFixed(1)}k`;
const fmtBps = v => v == null ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}bps`;
const fmtLiveUsd = v => v == null ? 'n/a' : `${v >= 0 ? '+' : '-'}$${Math.abs(v).toFixed(0)}`;
const whaleFlowMonitor = {
  ok: exCur != null || cbSpot.ok,
  status: wfStatus,
  emoji: wfEmoji,
  label: wfLabel,
  ex_as_of_1d: exCur != null ? dRows[exIdx].dt : null,
  exchange_reserve_btc: exCur != null ? Math.round(exCur) : null,
  ex_chg_7d_btc: exChg7,
  ex_chg_14d_btc: exChg14,
  ex_chg_30d_btc: exChg30,
  cb_as_of_1d: cbLast?.dt ?? null,
  cb_prem_1d_bps: cbLast?.bps ?? null,
  cb_prem_1d_usd: cbLast?.usd ?? null,
  cb_prem_7d_bps: cbPrem7dBps,
  cb_prem_live_usd: cbSpot.liveUsd,
  cb_prem_live_bps: cbSpot.liveBps,
  summary: `Ex7D ${fmtK(exChg7)} | Ex14D ${fmtK(exChg14)} | CB7D ${fmtBps(cbPrem7dBps)} (Live ${fmtLiveUsd(cbSpot.liveUsd)} / ${fmtBps(cbSpot.liveBps)})`,
};

// 3B-2. Chasing vs Technical Bounce Detector (4-Pillar Cross-Cycle 2015-2026 + OKX OI/Spot Taker)
// Audit (142 bear bounces 2015-2026): 0-2/4 = 56-57% break low again; 4/4 = +20% 90D med (71% WR, 29% break low).
const evalChasing = (k) => {
  if (k < 200) return { score: 0, p1: false, p2: false, p3: false, p4: false, hi60: null, sma200: null };
  let hi60 = 0, s200 = 0;
  for (let j = k - 60; j < k; j++) if (dRows[j].px > hi60) hi60 = dRows[j].px;
  for (let j = k - 199; j <= k; j++) s200 += dRows[j].px;
  const m200 = s200 / 200;
  const p1 = dRows[k].px >= hi60;
  const p2 = dRows[k].mvrv >= 1.00;
  const p3 = dRows[k].px > m200;
  const p4 = st1d.dir[k] > 0;
  return { score: (p1 ? 1 : 0) + (p2 ? 1 : 0) + (p3 ? 1 : 0) + (p4 ? 1 : 0), p1, p2, p3, p4, hi60, sma200: m200 };
};
const chNow = evalChasing(di);
const chPrev = evalChasing(di - 1);
const vol20Avg = di >= 20 ? dRows.slice(di - 19, di + 1).reduce((s, r) => s + r.v, 0) / 20 : null;
const volRatio20d = (vol20Avg && vol20Avg > 0) ? +(dRows[di].v / vol20Avg).toFixed(2) : null;
const liveCbBps = cbSpot.liveBps ?? cbLast?.bps ?? null;
const isBouncing4h = btc4hSnap.price > dCur.px * 1.015;
let chStatus = 'BEAR_NO_CHASING', chEmoji = '🔻', chLabel = `BEAR TREND / NO CHASING (${chNow.score}/4)`;
if (chNow.score === 4) {
  chStatus = 'REAL_CHASING_BREAKOUT'; chEmoji = '🚀'; chLabel = 'REAL CHASING BREAKOUT (4/4 — Bull Transition!)';
} else if (chNow.score === 3) {
  chStatus = 'TRANSITIONING'; chEmoji = '🟡'; chLabel = 'TRANSITIONING (3/4 — 1 Syarat Lagi)';
} else if (chNow.score === 2) {
  chStatus = 'BEAR_TRAP_ZONE'; chEmoji = '⚠️'; chLabel = 'BEAR-TRAP ZONE (2/4 — 57% Historis Jebol Low)';
} else if (isBouncing4h || (okxFlow.oi_1d_pct != null && okxFlow.oi_1d_pct < -1.0) || (liveCbBps != null && liveCbBps < -5)) {
  chStatus = 'TECH_BOUNCE_SHORT_COVERING'; chEmoji = '🩹'; chLabel = `TECH BOUNCE / SHORT COVERING (${chNow.score}/4)`;
}
const fmtPct1 = v => {
  if (v == null) return 'n/a';
  const z = Math.abs(v) < 0.05 ? 0 : v;
  return `${z >= 0 ? '+' : ''}${z.toFixed(1)}%`;
};
const chasingBounceMonitor = {
  ok: chNow.hi60 != null,
  as_of_1d: dCur.dt,
  score_0_4: chNow.score,
  prev_score_0_4: chPrev.score,
  just_triggered_4of4: chNow.score === 4 && chPrev.score < 4,
  status: chStatus,
  emoji: chEmoji,
  label: chLabel,
  pillars: {
    high_60d_break: chNow.p1,
    mvrv_ge_1_00: chNow.p2,
    above_1d_sma200: chNow.p3,
    supertrend_1d_up: chNow.p4,
  },
  trigger_levels_usd: {
    high_60d: chNow.hi60 != null ? Math.round(chNow.hi60) : null,
    realized_price: Math.round(dCur.realPx),
    sma200_1d: Math.round(lastSma200),
    supertrend_1d: bearMarketRadar.key_levels_usd.supertrend_1d_line,
  },
  microstructure: {
    vol_ratio_20d: volRatio20d,
    okx_as_of: okxFlow.as_of,
    okx_oi_usd_b: okxFlow.oi_usd_b,
    okx_oi_1d_pct: okxFlow.oi_1d_pct,
    okx_oi_3d_pct: okxFlow.oi_3d_pct,
    okx_spot_net_btc: okxFlow.spot_net_btc,
    cb_prem_live_bps: liveCbBps,
  },
  summary: `Skor ${chNow.score}/4 | OI ${okxFlow.oi_usd_b != null ? `$${okxFlow.oi_usd_b}B (${fmtPct1(okxFlow.oi_1d_pct)} 1D)` : 'n/a'} | OKX SpotNet ${okxFlow.spot_net_btc != null ? `${okxFlow.spot_net_btc >= 0 ? '+' : ''}${okxFlow.spot_net_btc} BTC` : 'n/a'} | CB ${fmtBps(liveCbBps)}`,
};

// 3B-3. Macro Credit Stress HUD (Yahoo HYG/IEF + ^VIX + ^NDX + FRED HY OAS — Strictly Passive)
// Audit (2015-2026): Early Credit Crack (HYG/IEF<50D while VIX<28) = worst 30D DD (-8.6%); VIX>=28 = climax/rebound watch.
const hygIefPts = [...hygMap.entries()].filter(([dt]) => iefMap.has(dt)).sort((a, b) => a[0].localeCompare(b[0]))
  .map(([dt, h]) => ({ dt, v: h / iefMap.get(dt) }));
const ndxPts = [...ndxMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, v]) => ({ dt, v }));
const vixPts = [...vixMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, v]) => ({ dt, v }));
const oasPts = [...hyOasMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, v]) => ({ dt, v }));

const hiLast = hygIefPts.length ? hygIefPts[hygIefPts.length - 1] : null;
const hiSma50 = hygIefPts.length >= 50 ? hygIefPts.slice(-50).reduce((s, x) => s + x.v, 0) / 50 : null;
const hi20Pct = hygIefPts.length >= 21 ? +(((hiLast.v / hygIefPts[hygIefPts.length - 21].v) - 1) * 100).toFixed(2) : null;
const hiBelow50 = (hiLast != null && hiSma50 != null) ? hiLast.v < hiSma50 : null;

const ndxLast = ndxPts.length ? ndxPts[ndxPts.length - 1] : null;
const ndxSma50 = ndxPts.length >= 50 ? ndxPts.slice(-50).reduce((s, x) => s + x.v, 0) / 50 : null;
const ndxSma200 = ndxPts.length >= 200 ? ndxPts.slice(-200).reduce((s, x) => s + x.v, 0) / 200 : null;
const ndxBelow50 = (ndxLast != null && ndxSma50 != null) ? ndxLast.v < ndxSma50 : null;
const ndxBelow200 = (ndxLast != null && ndxSma200 != null) ? ndxLast.v < ndxSma200 : null;

const vixLast = vixPts.length ? vixPts[vixPts.length - 1] : null;
const vix20Pct = vixPts.length >= 21 ? +(((vixLast.v / vixPts[vixPts.length - 21].v) - 1) * 100).toFixed(1) : null;
const oasLast = oasPts.length ? oasPts[oasPts.length - 1] : null;
const oas20Bps = oasPts.length >= 21 ? Math.round((oasLast.v - oasPts[oasPts.length - 21].v) * 100) : null;

let mcStatus = 'UNAVAILABLE', mcEmoji = '⚪', mcLabel = 'UNAVAILABLE';
if (hiLast != null && vixLast != null && ndxLast != null) {
  if (vixLast.v >= 28) {
    mcStatus = 'PEAK_VIX_CLIMAX'; mcEmoji = '⚡'; mcLabel = 'PEAK VIX CLIMAX (Shock 7H — Pantau Rebound 30H)';
  } else if (hiBelow50) {
    mcStatus = 'EARLY_CREDIT_CRACK'; mcEmoji = '🟠';
    mcLabel = ndxBelow50 ? 'EARLY CREDIT+TECH CRACK (Zona Drawdown Rawan)' : 'EARLY CREDIT CRACK (Spread Kredit Retak)';
  } else if (ndxBelow50 || vixLast.v >= 22) {
    mcStatus = 'EQUITY_CAUTION'; mcEmoji = '🟡'; mcLabel = 'EQUITY CAUTION (Nasdaq/VIX Waspada)';
  } else {
    mcStatus = 'RISK_ON_CALM'; mcEmoji = '🟢'; mcLabel = 'RISK-ON CALM (Kredit & Saham Sehat)';
  }
}
const macroCreditStress = {
  ok: mcStatus !== 'UNAVAILABLE',
  as_of: hiLast?.dt ?? vixLast?.dt ?? null,
  status: mcStatus,
  emoji: mcEmoji,
  label: mcLabel,
  hyg_ief_below_sma50: hiBelow50,
  hyg_ief_20d_pct: hi20Pct,
  vix: vixLast ? +vixLast.v.toFixed(2) : null,
  vix_20d_pct: vix20Pct,
  ndx_below_sma50: ndxBelow50,
  ndx_below_sma200: ndxBelow200,
  hy_oas_pct: oasLast ? +oasLast.v.toFixed(2) : null,
  hy_oas_20d_bps: oas20Bps,
  summary: `VIX ${vixLast ? vixLast.v.toFixed(1) : 'n/a'} | HYG/IEF<50D:${hiBelow50 == null ? 'n/a' : (hiBelow50 ? 'YA' : 'tdk')} (${fmtPct1(hi20Pct)}) | NDX<50D:${ndxBelow50 == null ? 'n/a' : (ndxBelow50 ? 'YA' : 'tdk')} | HY-OAS ${oasLast ? `${oasLast.v.toFixed(2)}%` : 'n/a'}`,
};

// 3B-4. US Spot BTC ETF Daily Flow HUD (Bitbo Official Daily $M Table — Strictly Passive, n=1 Cycle)
const fmtM = v => v == null ? 'n/a' : `${v >= 0 ? '+' : '-'}$${Math.abs(v).toFixed(0)}M`;
let etfStatus = 'UNAVAILABLE', etfEmoji = '⚪', etfLabel = 'UNAVAILABLE';
if (etfRaw.ok) {
  if (etfRaw.sum_5d_m <= -500 || etfRaw.streak_days <= -4) {
    etfStatus = 'HEAVY_OUTFLOW'; etfEmoji = '🔴'; etfLabel = 'HEAVY ETF OUTFLOW (Distribusi Institusi)';
  } else if (etfRaw.sum_5d_m < -100) {
    etfStatus = 'MILD_OUTFLOW'; etfEmoji = '🟠'; etfLabel = 'MILD ETF OUTFLOW';
  } else if (etfRaw.sum_5d_m >= 500 || etfRaw.streak_days >= 4) {
    etfStatus = 'STRONG_INFLOW'; etfEmoji = '🟢'; etfLabel = 'STRONG ETF INFLOW (Akumulasi Institusi)';
  } else if (etfRaw.sum_5d_m >= 100 || (etfRaw.sum_5d_m < 0 && etfRaw.latest_total_m >= 100)) {
    etfStatus = 'STABILIZING_INFLOW'; etfEmoji = '🟡'; etfLabel = 'ETF STABILIZING / INFLOW';
  } else {
    etfStatus = 'NEUTRAL'; etfEmoji = '⚪'; etfLabel = 'ETF NEUTRAL';
  }
}
const usSpotEtfFlow = {
  ok: !!etfRaw.ok,
  as_of: etfRaw.latest_date ?? null,
  status: etfStatus,
  emoji: etfEmoji,
  label: etfLabel,
  latest_total_m: etfRaw.latest_total_m ?? null,
  latest_ibit_m: etfRaw.latest_ibit_m ?? null,
  sum_5d_m: etfRaw.sum_5d_m ?? null,
  sum_10d_m: etfRaw.sum_10d_m ?? null,
  streak_days: etfRaw.streak_days ?? null,
  summary: etfRaw.ok
    ? `1D ${fmtM(etfRaw.latest_total_m)} (IBIT ${fmtM(etfRaw.latest_ibit_m)}) | 5D ${fmtM(etfRaw.sum_5d_m)} | Streak ${etfRaw.streak_days >= 0 ? `+${etfRaw.streak_days}d` : `${etfRaw.streak_days}d`} (${etfRaw.latest_date})`
    : 'UNAVAILABLE',
};

// 3B-5. Dynamic Cross-Cycle Lower-Low 5-Pillar Risk Monitor (Scale-Invariant, Strictly Passive Daily Watch)
const tnxPts = [...tnxMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, v]) => ({ dt, v }));
const mstrPts = [...mstrMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, v]) => ({ dt, v }));
const cpiAllPts = [...cpiAllMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, v]) => ({ dt, v }));
const cpiCorePts = [...cpiCoreMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, v]) => ({ dt, v }));

const tnxLast = tnxPts.length ? tnxPts[tnxPts.length - 1] : null;
const mstrLast = mstrPts.length ? mstrPts[mstrPts.length - 1] : null;
const mstrSma200 = mstrPts.length >= 200 ? mstrPts.slice(-200).reduce((s, x) => s + x.v, 0) / 200 : null;
const mstr5dPct = mstrPts.length >= 6 ? +(((mstrLast.v / mstrPts[mstrPts.length - 6].v) - 1) * 100).toFixed(1) : null;
const cpiMoM = pts => pts.length >= 2 ? +(((pts[pts.length - 1].v / pts[pts.length - 2].v) - 1) * 100).toFixed(2) : null;
const cpiAllMoM = cpiMoM(cpiAllPts);
const cpiCoreMoM = cpiMoM(cpiCorePts);
const cpiMonthDt = cpiCorePts.length ? cpiCorePts[cpiCorePts.length - 1].dt : (cpiAllPts.length ? cpiAllPts[cpiAllPts.length - 1].dt : null);
const idMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const cpiMonthLbl = cpiMonthDt ? idMonths[Math.max(0, Math.min(11, parseInt(cpiMonthDt.slice(5, 7), 10) - 1))] : null;

// Pillar 1: CPI + US 10Y Yield + DXY
const p1Hot = (cpiCoreMoM != null && cpiCoreMoM >= 0.25) || (tnxLast != null && tnxLast.v >= 5.0) || (dCur.dxy != null && dCur.dxy >= 105.0);
const p1Warn = !p1Hot && ((tnxLast != null && tnxLast.v >= 4.75) || (dCur.dxy != null && dCur.dxy >= 103.5) || (cpiCoreMoM != null && cpiCoreMoM >= 0.20));
const p1Status = p1Hot ? 'MERAH' : p1Warn ? 'KUNING' : 'HIJAU';

// Pillar 2: Scale-Invariant Price Structure (Realized Price / Dynamic 60D Low Shelf)
const livePxNow = btc4hSnap.price;
const lo60d = dRows.slice(Math.max(0, di - 59), di + 1).reduce((mn, r) => Math.min(mn, r.l > 0 ? r.l : r.px), dCur.px);
const structShelfUsd = Math.round(Math.min(dCur.realPx * 0.95, lo60d * 1.12));
const cycleLow60dUsd = Math.round(lo60d);
const p2Hot = livePxNow < structShelfUsd || dCur.px < structShelfUsd;
const p2Warn = !p2Hot && (livePxNow < dCur.realPx || dCur.px < dCur.realPx);
const p2Status = p2Hot ? 'MERAH' : p2Warn ? 'KUNING' : 'HIJAU';

// Pillar 3: Capital Flows (ETF + Coinbase + Whale Inflow + Stablecoin 30D)
const cbRefBps = cbSpot.liveBps ?? cbPrem7dBps;
const p3Flags = [
  etfRaw.ok && (etfRaw.latest_total_m < 0 || etfRaw.sum_5d_m <= -500),
  cbRefBps != null && cbRefBps <= -5,
  exChg7 != null && exChg7 >= 10000,
  stG30[di] != null && stG30[di] <= -0.01,
].filter(Boolean).length;
const p3Hot = p3Flags >= 2;
const p3Warn = p3Flags === 1;
const p3Status = p3Hot ? 'MERAH' : p3Warn ? 'KUNING' : 'HIJAU';

// Pillar 4: Credit Stress & Corporate Treasury (Scale-Invariant MSTR vs 200D SMA)
const mstrDeepBear = mstrLast != null && mstrSma200 != null && mstrLast.v < mstrSma200 * 0.70;
const mstrBelowTrend = mstrLast != null && mstrSma200 != null && mstrLast.v < mstrSma200 * 0.85;
const p4Hot = (oasLast != null && oasLast.v >= 4.0) || (vixLast != null && vixLast.v >= 25) || (ndxBelow200 === true && mstrDeepBear);
const p4Warn = !p4Hot && (hiBelow50 === true || ndxBelow200 === true || mstrBelowTrend);
const p4Status = p4Hot ? 'MERAH' : p4Warn ? 'KUNING' : 'HIJAU';

// Pillar 5: Event Risk & Bear Base Regime
const curBarDate = btc4hSnap.bar_close_utc.slice(0, 10);
const refDateMs = Date.parse(curBarDate + 'T00:00:00Z');
const daysTo = targetDt => Math.ceil((Date.parse(targetDt + 'T00:00:00Z') - refDateMs) / 86400000);
let nextEventLabel = 'Regime Bear / Base Watch';
if (curBarDate <= '2027-01-27' && curBarDate >= '2026-12-11') {
  const hFomc = daysTo('2027-01-27');
  nextEventLabel = hFomc > 0 ? `FOMC 27 Jan (H-${hFomc})` : 'HARI FOMC 27 Jan';
}
const p5Hot = bearMarketRadar.light === 'MERAH' && prePumpIgnitionRadar.light === 'OFF';
const p5Warn = !p5Hot && (bearMarketRadar.light !== 'HIJAU' && prePumpIgnitionRadar.light !== 'HIJAU');
const p5Status = p5Hot ? 'MERAH' : p5Warn ? 'KUNING' : 'HIJAU';

const llScore = [p1Hot, p2Hot, p3Hot, p4Hot, p5Hot].filter(Boolean).length;
const llLevel = llScore >= 4 ? 'TINGGI' : llScore >= 2 ? 'WASPADA' : 'RENDAH';
const llEmoji = llScore >= 4 ? '🔴' : llScore >= 2 ? '🟠' : '🟢';
const llProbTxt = llScore >= 4 ? '75–85%' : llScore >= 2 ? '50–65%' : '<30%';

const lowerLowRiskMonitor = {
  active_bear_context: bearMarketRadar.light !== 'HIJAU' || livePxNow < lastSma200,
  score_0_5: llScore,
  level: llLevel,
  emoji: llEmoji,
  prob_band: llProbTxt,
  high_risk_flip: false,
  prev_score: null,
  pillars: {
    cpi_yield: {
      status: p1Status, active: p1Hot,
      core_cpi_mom_pct: cpiCoreMoM, headline_cpi_mom_pct: cpiAllMoM, cpi_month: cpiMonthLbl,
      us_10y_pct: tnxLast ? +tnxLast.v.toFixed(2) : null,
      dxy: dCur.dxy != null ? +dCur.dxy.toFixed(1) : null,
    },
    structure: {
      status: p2Status, active: p2Hot,
      price_usd: Math.round(livePxNow),
      realized_price_usd: Math.round(dCur.realPx),
      support_shelf_usd: structShelfUsd,
      cycle_low_60d_usd: cycleLow60dUsd,
      support_46k_broken: p2Hot,
      bottom_dec5_usd: cycleLow60dUsd,
    },
    flows: {
      status: p3Status, active: p3Hot, bearish_flags_0_4: p3Flags,
      etf_1d_m: etfRaw.ok ? etfRaw.latest_total_m : null,
      etf_5d_m: etfRaw.ok ? etfRaw.sum_5d_m : null,
      cb_bps: cbRefBps != null ? +cbRefBps.toFixed(1) : null,
      ex_7d_btc: exChg7,
      stable_30d_pct: stG30[di] != null ? +(stG30[di] * 100).toFixed(1) : null,
    },
    credit_mstr: {
      status: p4Status, active: p4Hot,
      hy_oas_pct: oasLast ? +oasLast.v.toFixed(2) : null,
      vix: vixLast ? +vixLast.v.toFixed(1) : null,
      ndx_below_sma200: ndxBelow200,
      mstr_usd: mstrLast ? +mstrLast.v.toFixed(1) : null,
      mstr_sma200_usd: mstrSma200 ? +mstrSma200.toFixed(1) : null,
      mstr_5d_pct: mstr5dPct,
    },
    event_regime: {
      status: p5Status, active: p5Hot,
      next_event: nextEventLabel,
      bear_light: bearMarketRadar.light,
      prepump_light: prePumpIgnitionRadar.light,
    },
  },
};

const confluenceIntel = {
  onchain_supply_pl: supplyPL,
  fear_and_greed: fng,
  composite_sentiment_0_100: compositeSentiment,
  short_squeeze_risk: squeezeRisk,
  whale_flow_monitor: whaleFlowMonitor,
  chasing_bounce_monitor: chasingBounceMonitor,
  macro_credit_stress: macroCreditStress,
  us_spot_etf_flow: usSpotEtfFlow,
  lower_low_risk_monitor: lowerLowRiskMonitor,
};

// Stateful CSV diff (eliminates 6x/day duplicate daily-flip spam & guarantees 1x delay-proof Daily Brief)
function parseCsvLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function readPrevCsvState(csvPath, curBarCloseUtc) {
  if (!csvPath || !existsSync(csvPath)) return { alreadyLogged: false, prev: null };
  const lines = readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length < 2) return { alreadyLogged: false, prev: null };
  const hdr = parseCsvLine(lines[0]);
  const toObj = l => {
    const vals = parseCsvLine(l);
    const o = {};
    hdr.forEach((k, idx) => { o[k] = vals[idx] ?? ''; });
    return o;
  };
  const rows = lines.slice(1).map(toObj);
  const idxCur = rows.findIndex(r => r.bar_close_utc === curBarCloseUtc);
  if (idxCur >= 0) return { alreadyLogged: true, prev: idxCur > 0 ? rows[idxCur - 1] : null };
  return { alreadyLogged: false, prev: rows[rows.length - 1] };
}

const csvState = readPrevCsvState(LOG_PAPER, btc4hSnap.bar_close_utc);
const prevCsv = csvState.prev;
const invTargetPct1 = +(invTargetBtc * 100).toFixed(1);
const effInvPrevPct = (prevCsv && prevCsv.invest_btc_pct !== '' && !isNaN(+prevCsv.invest_btc_pct))
  ? +prevCsv.invest_btc_pct
  : +(invPrevBtc * 100).toFixed(1);
const effInvChanged = Math.abs(invTargetPct1 - effInvPrevPct) > 1e-6;
const effInvAction = invTargetPct1 > effInvPrevPct ? `BUY_SPOT_TO_${(invTargetBtc * 100).toFixed(0)}PCT`
  : invTargetPct1 < effInvPrevPct ? `TRIM_SPOT_TO_${(invTargetBtc * 100).toFixed(0)}PCT`
    : (invTargetBtc === 0 ? 'STAY_100PCT_CASH_BEAR_SHIELD' : `HOLD_${(invTargetBtc * 100).toFixed(0)}PCT_SPOT`);

const effBearPrevLight = (prevCsv && prevCsv.bear_light) ? prevCsv.bear_light : brLightPrev.light;
const effBearChanged = brLightNow.light !== effBearPrevLight;
bearMarketRadar.changed = effBearChanged;
bearMarketRadar.prev_light = effBearPrevLight;

const effTopPrevLight = (prevCsv && prevCsv.top_light) ? prevCsv.top_light : trLightPrev.light;
const effTopChanged = trLightNow.light !== effTopPrevLight;
topDistributionRadar.changed = effTopChanged;
topDistributionRadar.prev_light = effTopPrevLight;

const effPrePumpPrevLight = (prevCsv && prevCsv.prepump_light) ? prevCsv.prepump_light : ppLightPrev.light;
const effPrePumpChanged = ppLightNow.light !== effPrePumpPrevLight;
prePumpIgnitionRadar.changed = effPrePumpChanged;
prePumpIgnitionRadar.hijau_flip = effPrePumpChanged && (ppLightNow.light === 'HIJAU' || effPrePumpPrevLight === 'HIJAU');
prePumpIgnitionRadar.prev_light = effPrePumpPrevLight;

const effPrevLlScore = (prevCsv && prevCsv.ll_risk_score !== undefined && prevCsv.ll_risk_score !== '' && !isNaN(+prevCsv.ll_risk_score))
  ? +prevCsv.ll_risk_score
  : null;
lowerLowRiskMonitor.prev_score = effPrevLlScore;
lowerLowRiskMonitor.high_risk_flip = (effPrevLlScore != null && effPrevLlScore < 4 && llScore >= 4);

const prevCsvDate = (prevCsv && prevCsv.bar_close_utc) ? prevCsv.bar_close_utc.slice(0, 10) : null;
const dailyBriefDue = prevCsvDate
  ? (curBarDate !== prevCsvDate)
  : (btc4hSnap.bar_close_utc.slice(11, 13) === '00');

const g3OscNow = oscG3_72[di];
const g3Lead45Now = g3Lead45Arr[di];
const g3ForwardSeason = g3OscNow == null ? 'UNAVAILABLE' : (g3OscNow > 0 ? 'EXPANSION (45-60D Tailwind)' : 'CONTRACTION (45-60D Headwind)');
const g3Lead45Regime = g3Lead45Now == null ? 'UNAVAILABLE' : (g3Lead45Now > 0 ? 'TAILWIND_BULL' : 'HEADWIND_BEAR');

const output = {
  version: '2.10.0',
  engine: 'BTC Master Command Engine v2.10.0 (Trade v2.7 +G3 CB Liquidity + Invest + Full Regime-Split Radars)',
  generated_at_utc: asOfMs ? new Date(asOfMs).toISOString().slice(0, 19) + 'Z' : new Date().toISOString().slice(0, 19) + 'Z',
  as_of_mode: asOfDate ? `HISTORICAL_CAUSAL (${asOfDate})` : 'LIVE',
  capital_usd: CAPITAL,
  split_pct: { invest: +(INVEST_SHARE * 100).toFixed(1), trade: +(TRADE_SHARE * 100).toFixed(1) },
  trade_mode: TRADE_MODE === 'multi'
    ? 'Engine 3B (Multi-Asset Top-2 Vol-Scaled)'
    : (btc4hSnap.leg_g3_available
      ? 'v2.7 CTA+G3 Ensemble (52.5% E1B+NoFOMO + 32.5% TV-1*Macro + 15% G3-Lead45 PriceConf | 15% Band)'
      : 'v2.6 Fallback CTA Ensemble (60% E1B+NoFOMO + 40% TV-1 Daily 00Z * Macro | 15% Band)'),
  bear_gold_mode: BEAR_GOLD ? 'ACTIVE (50% Idle -> PAXG when Uptrend & RateGuard OK)' : 'MONITOR_ONLY (pass --bear-gold to enable)',
  master_verdict: masterHeadline,
  signal_change: effInvChanged || tradeChanged,
  daily_brief_due: dailyBriefDue,
  new_bar_logged: !csvState.alreadyLogged,
  bear_market_radar: bearMarketRadar,
  top_distribution_radar: topDistributionRadar,
  pre_pump_ignition_radar: prePumpIgnitionRadar,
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
    action: effInvAction,
    changed: effInvChanged,
    target_btc_spot_pct: invTargetPct1,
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
    g3_global_cb_liquidity: {
      g3_total_usd_b: dCur.g3UsdB != null ? +dCur.g3UsdB.toFixed(1) : null,
      ecb_usd_b: dCur.ecbUsdB != null ? +dCur.ecbUsdB.toFixed(1) : null,
      boj_usd_b: dCur.bojUsdB != null ? +dCur.bojUsdB.toFixed(1) : null,
      g3_72d_osc_now_pct: g3OscNow != null ? +(g3OscNow * 100).toFixed(2) : null,
      g3_forward_season_45_60d: g3ForwardSeason,
      g3_lead45_active_osc_pct: g3Lead45Now != null ? +(g3Lead45Now * 100).toFixed(2) : null,
      g3_lead45_active_regime: g3Lead45Regime,
      strict_pub_lags_days: { fed: 2, ecb: 5, boj: 40, fx: 1 },
    },
  },
  options_and_smart_money_radar: {
    deribit_dvol_iv_pct: deribit.dvol_iv_pct,
    btc_rv30_pct: rv30Pct,
    iv_minus_rv_fear_pts: ivRvPremium,
    deribit_put_call_oi: deribit.put_call_oi_ratio,
    deribit_otm_put_minus_call_skew_pts: deribit.put_minus_call_skew_pts,
    deribit_skew_regime: deribit.skew_regime,
    deribit_major_expiry: deribit.major_expiry_pin ?? null,
    smart_money_phase: smPhase,
    smart_money_score_0_100: smScore,
    pure_absorption_div_pct: rkDiv[di] != null ? +(rkDiv[di] * 100).toFixed(1) : null,
    stablecoin_30d_growth_pct: stG30[di] != null ? +(stG30[di] * 100).toFixed(2) : null,
    stablecoin_30d_pct: rkStab[di] != null ? +(rkStab[di] * 100).toFixed(1) : null,
    okx_funding_14d_gross_pct: deriv.gross_14d_ann_pct,
    okx_funding_latest_8h_pct: deriv.latest_8h_funding_pct,
    okx_funding_latest_8h_ann_pct: deriv.latest_8h_ann_pct,
    okx_retail_ls_ratio: deriv.retail_ls_ratio,
    okx_retail_ls_180d_pct: deriv.retail_ls_180d_pct,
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
output.telegram_html = formatTelegramHtml(output);

// Optional L9 Forward-Paper CSV Auto-Journal (idempotent by 4H bar_close_utc)
if (LOG_PAPER && !asOfDate) {
  const header = 'bar_close_utc,btc_price,signal_change,bear_score,bear_light,invest_regime,invest_btc_pct,trade_action,trade_btc_pct,trade_carry_pct,macro_trinity,dvol_iv,put_call_skew,sm_phase,mvrv,okx_ls_pct,fng,supply_profit_pct,top_score,top_light,prepump_score,prepump_light,ll_risk_score';
  const row = [
    btc4hSnap.bar_close_utc, btc4hSnap.price, output.signal_change,
    bearMarketRadar.score_0_100, bearMarketRadar.light,
    invRegimes[di], invTargetPct1,
    `"${tradeSummary}"`, +(tradeAlloc.BTC * 100).toFixed(1), +(tradeCarryPct * 100).toFixed(1),
    output.macro_liquidity_trinity.trinity_score_0_100 ?? '',
    deribit.dvol_iv_pct ?? '', deribit.put_minus_call_skew_pts ?? '',
    smPhase, dCur.mvrv.toFixed(3), deriv.retail_ls_180d_pct ?? '',
    fngVal ?? '', supplyPL.supply_in_profit_pct ?? '',
    topDistributionRadar.score_0_100, topDistributionRadar.light,
    prePumpIgnitionRadar.score_0_100, prePumpIgnitionRadar.light,
    lowerLowRiskMonitor.score_0_5,
  ].join(',');
  if (!existsSync(LOG_PAPER)) {
    writeFileSync(LOG_PAPER, header + '\n' + row + '\n');
    output.new_bar_logged = true;
  } else {
    // Seamless schema migration: upgrade legacy CSV headers if newer columns are missing
    let existingLines = readFileSync(LOG_PAPER, 'utf8').split(/\r?\n/).filter(l => l.trim().length > 0);
    let migrated = false;
    if (existingLines.length > 0 && !existingLines[0].includes('prepump_score')) {
      existingLines = [existingLines[0] + ',prepump_score,prepump_light', ...existingLines.slice(1).map(l => l + ',,')];
      migrated = true;
    }
    if (existingLines.length > 0 && !existingLines[0].includes('ll_risk_score')) {
      existingLines = [existingLines[0] + ',ll_risk_score', ...existingLines.slice(1).map(l => l + ',')];
      migrated = true;
    }
    if (migrated) writeFileSync(LOG_PAPER, existingLines.join('\n') + '\n');
    if (!csvState.alreadyLogged) {
      appendFileSync(LOG_PAPER, row + '\n');
      output.new_bar_logged = true;
    } else {
      output.new_bar_logged = false;
    }
  }
}

if (!opts.silent) {
  const jsonMode = opts.json ?? CLI_JSON_ONLY;
  if (jsonMode) {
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
    const pp = output.pre_pump_ignition_radar;
    const pc = pp.components;
    const pbl = pp.bull_launchpad;
    const pctx = pp.context;
    const mark = b => b ? 'AKTIF' : 'aman';
    const markOn = b => b ? 'AKTIF' : 'belum';
    console.log('\n================================================================================');
    console.log(`             BTC MASTER COMMAND ENGINE v2.10.0 — ${asOfDate ? `AS-OF ${asOfDate} REPLAY` : 'FINAL DECISION BRIEF'}           `);
    console.log('================================================================================');
    console.log(`Waktu Data  : 4H Close ${btc4hSnap.bar_close_utc} | 1D Close ${dCur.dt} | BTC ${fmtUsd(btc4hSnap.price)}`);
    console.log(`Modal Total : ${fmtUsd(CAPITAL)}  (Buku Invest ${(INVEST_SHARE*100).toFixed(0)}% = ${fmtUsd(investCap)} | Buku Trade ${(TRADE_SHARE*100).toFixed(0)}% = ${fmtUsd(tradeCap)})`);
    console.log(`VERDICT     : >>> ${masterHeadline} <<<`);
    console.log(`Signal Flip : ${output.signal_change ? 'YA — EKSEKUSI PERUBAHAN POSISI SEKARANG' : 'TIDAK — TAHAN POSISI SAAT INI'}${br.changed ? `  |  BEAR RADAR FLIP: ${br.prev_light} -> ${br.light}` : ''}${tr.changed ? `  |  ${tr.regime}-TOP RADAR FLIP: ${tr.prev_light} -> ${tr.light}` : ''}${pp.hijau_flip ? `  |  🟢 ${pp.regime}-PRE-PUMP FLIP: ${pp.prev_light} -> ${pp.light}` : ''}${chasingBounceMonitor.just_triggered_4of4 ? '  |  🚀 CHASING BREAKOUT 4/4!' : ''}`);
    console.log('--------------------------------------------------------------------------------');
    console.log(`[0] BEAR MARKET RADAR (Deteksi Dini 3-Lapis — Audit 5/5 Bear 2018-2026)`);
    console.log(`    Lampu   : ${br.emoji} ${br.light} (${br.score_0_100}/100)  ->  ${br.summary}`);
    console.log(`    Rincian : 1D-ST:${mark(c.supertrend_1d_down_25pts)}(25) | TV1-0/3:${mark(c.tv1_daily_0of3_25pts)}(25) | MVRV<90d:${mark(c.mvrv_below_90d_and_ema50_20pts)}(20) | SMA200:${mark(c.sma200_bear_shield_20pts)}(20) | Liq:${mark(c.liquidity_or_stable_stress_10pts)}(10)`);
    console.log(`    PAXG Au : ${paxg.ok ? `${fmtUsd(paxg.price_usd)} (Trend ${paxg.uptrend ? 'UP' : 'DOWN'} | RateGuard ${rateGuardOk ? 'OK' : 'TIGHT'}) -> ${paxgEligible ? (BEAR_GOLD ? 'AKTIF 50% IDLE' : 'ELIGIBLE [--bear-gold]') : 'OFF (USDT)'}` : 'N/A'}`);
    console.log(`[0B] TOP / DISTRIBUTION RADAR v2.9 [Mode ${tr.regime}-TOP, RED>=${tr.red_threshold} | 1D ${tr.as_of_closed_1d}]`);
    console.log(`    Lampu   : ${tr.emoji} ${tr.light} (${tr.score_0_100}/100)  ->  ${tr.summary}`);
    console.log(`    Rincian : LowVol:${mark(tc.low_vol_rally_25pts)}(25) | FailBrk:${mark(tc.failed_breakout_double_top_25pts)}(25) | DXY:${mark(tc.dxy_macro_headwind_20pts)}(20) | RSIDiv:${mark(tc.rsi_1d_bearish_div_15pts)}(15) | Heat/CMF:${mark(tc.mvrv_heat_or_cmf_dist_15pts)}(15)${tr.regime === 'BULL' ? ` | HotBrk:${mark(tc.bull_cycle_hot_fail_brk_15pts)}(15) | Crk<50:${mark(tc.bull_macro_credit_sma50_crack_30pts)}(30)` : ''}`);
    console.log(`    Konteks : 60D High ${fmtUsd(tctx.high_60d_usd)} (${tctx.dist_from_60d_high_pct}%) | Vol14/60 ${tctx.vol_14d_vs_60d_ratio ?? 'n/a'}x | DXY25D ${tctx.dxy_25d_chg_pct != null ? `${tctx.dxy_25d_chg_pct >= 0 ? '+' : ''}${tctx.dxy_25d_chg_pct}%` : 'n/a'} | 1D RSI ${tctx.rsi_1d ?? 'n/a'}`);
    console.log(`[0C] PRE-PUMP IGNITION RADAR v2.9 [Mode ${pp.regime}-PRE-PUMP (${pp.active_path}) | 1D ${pp.as_of_closed_1d}]`);
    console.log(`    Lampu   : ${pp.emoji} ${pp.light} (${pp.score_0_100}/100)  ->  ${pp.summary}`);
    if (pp.regime === 'BEAR') {
      console.log(`    Rincian : VolDry:${markOn(pc.vol_dry_up_25pts)}(25) | BBW-Sqz:${markOn(pc.bbw_squeeze_25pts)}(25) | SpotAbs:${markOn(pc.spot_taker_cmf_absorb_20pts)}(20) | MacroOK:${markOn(pc.macro_tailwind_no_crack_15pts)}(15) | DeepVal:${markOn(pc.deep_value_or_adr_15pts)}(15)`);
    } else {
      console.log(`    Rincian : Shakeout(RSI<=45):${markOn(pbl.shakeout_flush_25pts)}(25) | Reclaim>50:${markOn(pbl.reclaim_sma50_25pts)}(25) | CalmBBW<=p45:${markOn(pbl.calm_base_bbw45_20pts)}(20) | SpotAbs:${markOn(pc.spot_taker_cmf_absorb_20pts)}(15) | MacroOK:${markOn(pc.macro_tailwind_no_crack_15pts)}(15)`);
    }
    console.log(`    Konteks : MVRV-Rk365 p${pctx.mvrv_365d_pct ?? 'n/a'} | vsSMA50 ${pctx.vs_sma50_pct != null ? `${pctx.vs_sma50_pct >= 0 ? '+' : ''}${pctx.vs_sma50_pct}%` : 'n/a'} | Vol14/60 ${pctx.vol_14d_vs_60d_ratio ?? 'n/a'}x | BBW-Rk180 p${pctx.bbw_180d_pct ?? 'n/a'} | Tkr14-Rk p${pctx.spot_taker_14d_180d_pct ?? 'n/a'}${pp.regime === 'BULL' ? ` | 20dMinRSI ${pbl.min_rsi_20d ?? 'n/a'}` : ''}`);
    console.log('--------------------------------------------------------------------------------');
    console.log('[1] BUKU INVEST v2.4 (1D SMA200 ±3% + Adaptive 4Y MVRV Top Lock, MaxDD <=29%)');
    console.log(`    Rezim   : ${invRegimes[di]}  |  Aksi: ${effInvAction}`);
    console.log(`    Target  : ${(invTargetBtc*100).toFixed(0)}% Spot BTC (${fmtUsd(totalUsd.btc_spot_invest)})${investPaxgPct > 0 ? `  |  ${(investPaxgPct*100).toFixed(0)}% PAXG (${fmtUsd(totalUsd.paxg_spot_invest)})` : ''}  |  ${(investSafeCashPct*100).toFixed(0)}% Safe Cash (${fmtUsd(totalUsd.safe_cash_invest)})`);
    console.log(`    On-Chain: MVRV ${dCur.mvrv.toFixed(3)} (4Y-p${output.book_1_invest_v2.mvrv_4y_percentile} | 90D-SMA ${br.key_levels_usd.mvrv_90d_sma}) | Realized ${fmtUsd(dCur.realPx)} | 1D SMA200 ${fmtUsd(lastSma200)}`);
    console.log('--------------------------------------------------------------------------------');
    const g3m = m.g3_global_cb_liquidity;
    console.log(`[2] BUKU TRADE v2.7 (${output.trade_mode})`);
    console.log(`    Status  : ${tradeSummary}  |  No-FOMO Gate: ${btc4hSnap.e1b_nofomo_blocked ? `🛑 BLOCKED (${btc4hSnap.e1b_nofomo_reason})` : 'CLEAR'}`);
    console.log(`    Leg 52.5: 4H Engine 1B = ${btc4hSnap.leg_e1b_pct}% (Regime ${btc4hSnap.regime_4h} | ST ${btc4hSnap.supertrend_dir} | KER ${btc4hSnap.ker24})`);
    console.log(`    Leg 32.5: TV-1 Daily 00Z = ${btc4hSnap.leg_tv1_raw_pct}% (20D:${btc4hSnap.leg_tv1_horizons.d20} 40D:${btc4hSnap.leg_tv1_horizons.d40} 80D:${btc4hSnap.leg_tv1_horizons.d80}) x Macro ${btc4hSnap.leg_tv1_macro_mult}x [upd ${btc4hSnap.leg_tv1_last_update_utc}]`);
    console.log(`    Leg 15% : G3 CB Lead-45d = ${btc4hSnap.leg_g3_active ? 'AKTIF (15%)' : 'OFF (0%)'} (Lead45 Osc ${btc4hSnap.leg_g3_lead45_osc_pct != null ? `${btc4hSnap.leg_g3_lead45_osc_pct >= 0 ? '+' : ''}${btc4hSnap.leg_g3_lead45_osc_pct}%` : 'n/a'} | PriceConf ${btc4hSnap.leg_g3_price_confirmed ? 'OK' : 'NO'})`);
    console.log(`    IdleCash: ${idleRouterStatus}`);
    console.log(`    Alokasi : Crypto ${fmtUsd(totalUsd.btc_spot_trade + totalUsd.eth_spot_trade + totalUsd.sol_spot_trade + totalUsd.bnb_spot_trade)}${totalUsd.paxg_spot_trade > 0 ? ` | PAXG ${fmtUsd(totalUsd.paxg_spot_trade)}` : ''} | Carry ${fmtUsd(totalUsd.carry_sleeve_trade)} | Pure USDT ${fmtUsd(totalUsd.pure_cash_trade)}`);
    console.log('--------------------------------------------------------------------------------');
    console.log('[3] MACRO LIQUIDITY TRINITY & G3 GLOBAL CB PIPELINE (FRED + Yahoo)');
    console.log(`    Trinity : ${m.trinity_score_0_100 ?? 'n/a'}/100  ->  ${m.regime}`);
    console.log(`    Detail  : Fed NetLiq $${m.fed_net_liquidity_usd_b ?? 'n/a'}B (${m.fed_net_liquidity_60d_pct >= 0 ? '+' : ''}${m.fed_net_liquidity_60d_pct ?? 'n/a'}% 60D) | US 2Y ${m.us_2y_yield_pct ?? 'n/a'}% (${m.us_2y_60d_chg_bps >= 0 ? '+' : ''}${m.us_2y_60d_chg_bps ?? 'n/a'}bps) | DXY ${m.dxy_level ?? 'n/a'} (${m.dxy_60d_pct >= 0 ? '+' : ''}${m.dxy_60d_pct ?? 'n/a'}%)`);
    console.log(`    G3 CB   : $${g3m.g3_total_usd_b != null ? (g3m.g3_total_usd_b / 1000).toFixed(2) : 'n/a'}T (Fed $${m.fed_net_liquidity_usd_b != null ? (m.fed_net_liquidity_usd_b / 1000).toFixed(2) : 'n/a'}T + ECB $${g3m.ecb_usd_b != null ? (g3m.ecb_usd_b / 1000).toFixed(2) : 'n/a'}T + BOJ $${g3m.boj_usd_b != null ? (g3m.boj_usd_b / 1000).toFixed(2) : 'n/a'}T) | 72D-Osc Now ${g3m.g3_72d_osc_now_pct != null ? `${g3m.g3_72d_osc_now_pct >= 0 ? '+' : ''}${g3m.g3_72d_osc_now_pct}%` : 'n/a'} -> ${g3m.g3_forward_season_45_60d}`);
    console.log(`    Credit  : ${macroCreditStress.emoji} ${macroCreditStress.label} | ${macroCreditStress.summary}`);
    console.log('--------------------------------------------------------------------------------');
    console.log('[4] DERIBIT OPTIONS & SMART MONEY RADAR');
    console.log(`    Options : DVOL ${r.deribit_dvol_iv_pct ?? 'n/a'}% vs RV30 ${r.btc_rv30_pct}% (IV-RV ${r.iv_minus_rv_fear_pts >= 0 ? '+' : ''}${r.iv_minus_rv_fear_pts ?? 'n/a'}pts) | P/C OI ${r.deribit_put_call_oi ?? 'n/a'}`);
    console.log(`    IV Skew : 15-45D OTM Put-Call Skew ${r.deribit_otm_put_minus_call_skew_pts != null ? `${r.deribit_otm_put_minus_call_skew_pts >= 0 ? '+' : ''}${r.deribit_otm_put_minus_call_skew_pts}` : 'n/a'} IV pts -> ${r.deribit_skew_regime}`);
    if (r.deribit_major_expiry) {
      const me = r.deribit_major_expiry;
      console.log(`    MaxPain : ${me.expiry_code} (${me.tier}, ${me.hours_to_expiry}h) OI ${me.total_oi_btc.toLocaleString('en-US')} BTC | Active MaxPain ${fmtUsd(me.active_band_max_pain_usd)} (Full ${fmtUsd(me.full_max_pain_usd)}) | PutWall ${fmtUsd(me.put_wall_below_usd)} - CallWall ${fmtUsd(me.call_wall_above_usd)}${me.pin_window_36h_active ? ' [📌 GAMMA-PIN 36H AKTIF]' : ''}`);
    }
    console.log(`    Wyckoff : ${r.smart_money_phase} (Skor ${r.smart_money_score_0_100}/100 | Div p${r.pure_absorption_div_pct} | Stable30D ${r.stablecoin_30d_growth_pct}% p${r.stablecoin_30d_pct})`);
    console.log(`    OKX Fund: 14D ${r.okx_funding_14d_gross_pct ?? 'n/a'}% ann | Live8H ${r.okx_funding_latest_8h_pct ?? 'n/a'}% (${r.okx_funding_latest_8h_ann_pct ?? 'n/a'}% ann) | Retail L/S ${r.okx_retail_ls_ratio ?? 'n/a'} (p${r.okx_retail_ls_180d_pct ?? 'n/a'})`);
    console.log('--------------------------------------------------------------------------------');
    console.log('[5] CONFLUENCE INTELLIGENCE v2.5.0 (Passive HUD — Supply P/L + Flow + ETF + Chasing)');
    console.log(`    SupplyPL: ${supplyPL.ok ? `In Profit ${supplyPL.supply_in_profit_pct}% | In Loss ${supplyPL.supply_in_loss_pct}% (${supplyPL.as_of})` : 'UNAVAILABLE'}`);
    console.log(`    Sentimen: Fear & Greed ${fngVal ?? 'n/a'}/100 (${fng.classification}) | Composite Gauge ${compositeSentiment}/100`);
    console.log(`    Squeeze : ${squeezeRisk}`);
    console.log(`    WhaleFlw: ${whaleFlowMonitor.emoji} ${whaleFlowMonitor.label} | ${whaleFlowMonitor.summary}`);
    console.log(`    ETF Flow: ${usSpotEtfFlow.emoji} ${usSpotEtfFlow.label} | ${usSpotEtfFlow.summary}`);
    console.log(`    Chasing : ${chasingBounceMonitor.emoji} ${chasingBounceMonitor.label} | ${chasingBounceMonitor.summary}`);
    console.log('--------------------------------------------------------------------------------');
    console.log('[6] LEVEL PEMICU AKSI BERIKUTNYA');
    console.log(`    • BEAR RADAR Turun dr Merah (1D ST UP)    : 1D Close > ${fmtUsd(triggers.bear_radar_1d_supertrend_flip_usd)} (1D EMA50 ${fmtUsd(br.key_levels_usd.ema50_1d)})`);
    console.log(`    • INVEST Beli Siklus 45% (MVRV < 1.00)    : BTC <= ${fmtUsd(triggers.invest_deep_value_buy_45pct_usd)}`);
    console.log(`    • INVEST Beli Ekstrem 60% (MVRV < 0.85)   : BTC <= ${fmtUsd(triggers.invest_extreme_value_buy_60pct_usd)}`);
    console.log(`    • INVEST Reclaim Bull 50% (1D SMA200+3%)  : 1D Close >= ${fmtUsd(triggers.invest_bull_reclaim_50pct_usd)}`);
    console.log(`    • INVEST Kunci Puncak 15% (Adaptive p90)  : MVRV >= ${output.book_1_invest_v2.adaptive_top_mvrv_cutoff} (~${fmtUsd(triggers.invest_adaptive_top_lock_15pct_usd)})`);
    console.log(`    • TRADE Leg TV-1 Mulai Masuk (20D Break)  : 1D Close (00:00Z) > ${fmtUsd(triggers.trade_tv1_first_step_20d_usd)}`);
    console.log(`    • TRADE Leg E1B Penuh (4H Bull+KER>=0.22) : 4H EMA50 > EMA200 (kini ${fmtUsd(triggers.trade_4h_ema200_regime_usd)}) + ST UP`);
    console.log(`    • REAL CHASING BREAKOUT (4/4 Syarat)      : 60D Hi ${fmtUsd(chasingBounceMonitor.trigger_levels_usd.high_60d)} + RP ${fmtUsd(chasingBounceMonitor.trigger_levels_usd.realized_price)} + SMA200 ${fmtUsd(chasingBounceMonitor.trigger_levels_usd.sma200_1d)} + 1D-ST ${fmtUsd(chasingBounceMonitor.trigger_levels_usd.supertrend_1d)}`);
    console.log('================================================================================');
    console.log('(Riset sistematis & forward-paper L9 — bukan nasihat finansial.)\n');
  }
}

  return output;
}

export function formatTelegramHtml(o) {
  const esc = s => String(s ?? 'n/a').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const usd = x => (x == null || Number.isNaN(+x)) ? 'n/a' : '$' + Math.round(+x).toLocaleString('en-US');
  const mUsd = x => (x == null || Number.isNaN(+x)) ? 'n/a' : `${+x >= 0 ? '+' : '-'}$${Math.round(Math.abs(+x)).toLocaleString('en-US')} Juta`;
  const kBtc = x => (x == null || Number.isNaN(+x)) ? 'n/a' : `${+x >= 0 ? '+' : ''}${(+x / 1000).toFixed(1)} ribu`;

  const toWib4h = raw => {
    if (!raw) return 'n/a';
    const norm = String(raw).trim().replace(' ', 'T');
    const ms = Date.parse(norm);
    if (!Number.isFinite(ms)) return String(raw);
    const d = new Date(ms + 7 * 3600 * 1000);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const dd = d.getUTCDate();
    const mm = months[d.getUTCMonth()];
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mi = String(d.getUTCMinutes()).padStart(2, '0');
    return `${dd} ${mm}, ${hh}:${mi} WIB`;
  };

  const br = o.bear_market_radar;
  const tr = o.top_distribution_radar;
  const pp = o.pre_pump_ignition_radar;
  const b1 = o.book_1_invest_v2;
  const b2 = o.book_2_trade_v2;
  const mac = o.macro_liquidity_trinity;
  const opt = o.options_and_smart_money_radar;
  const ci = o.confluence_intelligence;
  const alloc = o.combined_allocation_usd;
  const trg = o.next_action_triggers_usd;
  const paxg = o.paxg_safe_haven;
  const ll = ci.lower_low_risk_monitor;

  // 1. Judul Utama (langsung kebayang apa yang sedang terjadi)
  let header = `📊 <b>LAPORAN HARIAN BTC (GAMBAR BESAR) — ${usd(b2.price)}</b>`;
  if (o.signal_change) {
    header = `🚨 <b>WAKTUNYA UBAH ISI DOMPET BTC! — ${usd(b2.price)}</b>`;
  } else if (pp.hijau_flip) {
    header = `🟢 <b>SINYAL SIAP MELEDAK NAIK (${pp.regime === 'BEAR' ? 'Pantulan Musim Turun' : 'Musim Naik'}) — ${usd(b2.price)}</b>`;
  } else if (ci.chasing_bounce_monitor?.just_triggered_4of4) {
    header = `🚀 <b>KENAIKAN ASLI TERKONFIRMASI (4/4 Syarat Lulus!) — ${usd(b2.price)}</b>`;
  } else if (tr.changed) {
    header = `⚠️ <b>ALARM WASPADA PUCUK BERUBAH (${esc(tr.prev_light)} → ${esc(tr.light)}) — ${usd(b2.price)}</b>`;
  } else if (br.changed) {
    header = `📡 <b>CUACA MUSIM TURUN BERUBAH (${esc(br.prev_light)} → ${esc(br.light)}) — ${usd(b2.price)}</b>`;
  } else if (ll?.high_risk_flip) {
    header = `🔻 <b>AWAS BAHAYA JEBOL LANTAI BAWAH NAIK (${ll.score_0_5}/5!) — ${usd(b2.price)}</b>`;
  }

  // Kamus bahasa sehari-hari (tanpa singkatan rumit)
  const invMap = {
    DEEP_VALUE_EXTREME: 'Harga Diskon Super Murah (Waktunya Nabung Agresif)',
    DEEP_VALUE_ACCUM: 'Zona Cicil Murah Jangka Panjang',
    ADAPTIVE_CYCLE_TOP_LOCK: 'Harga Sudah di Pucuk Siklus (Amankan Sebagian Besar Untung!)',
    BULL_EXPANSION: 'Ikut Tren Musim Naik',
    BEAR_SHIELD: 'Berlindung di Uang Tunai (Musim Turun Belum Murah)',
  };
  const bearMap = {
    CONFIRMED_BEAR: 'Resmi Musim Turun (Bear Market)',
    EARLY_BEAR_WARNING: 'Mulai Muncul Tanda Awal Musim Turun',
    TOP_HEAT_WARNING: 'Pasar Mulai Kepanasan di Atas',
    CAUTION_PULLBACK: 'Hati-Hati Rawan Koreksi Turun',
    BULL_CLEAR: 'Musim Naik Sehat (Bull Market)',
  };
  const topMap = {
    OFF_BELOW_HIGH: 'Aman — harga masih di bawah, bukan di area pucuk',
    BEAR_RELIEF_TOP_WARNING: 'Awas! Pantulan musim turun sudah mentok atap, rawan dibanting balik',
    BULL_TOP_DISTRIBUTION_WARNING: 'Bahaya! Pemain besar mulai jualan di pucuk musim naik',
    ELEVATED_TOP_RISK: 'Waspada — harga mulai mendekati atap rawan koreksi',
    CLEAR: 'Aman — dekat puncak tapi belum ada tanda bandar buang barang',
  };
  const ppMap = {
    BEAR_PRE_PUMP_IGNITION: 'SIAP MELONJAK! Penjual sudah kering & harga siap memantul besar',
    BULL_PRE_PUMP_IGNITION: 'SIAP TERBANG! Istirahat selesai, siap lanjut naik',
    BEAR_COIL_WATCH: 'Mulai ngumpulin tenaga — pantau ketat',
    BULL_LAUNCHPAD_WATCH: 'Mulai bersiap lanjut naik — pantau ketat',
    OFF_NOT_READY: 'Belum siap terbang jauh',
  };
  const wyckMap = {
    ACTIVE_ACCUMULATION: 'Bandar Lagi Aktif Borong',
    STEALTH_ABSORPTION: 'Bandar Diam-Diam Menadah di Bawah',
    STEALTH_DISTRIBUTION: 'Bandar Diam-Diam Jualan Cicil',
    NET_DISTRIBUTION: 'Bandar Masih Lebih Banyak Jualan',
    NEUTRAL: 'Netral / Seimbang',
  };
  const crMap = {
    PEAK_VIX_CLIMAX: 'Kepanikan pasar saham AS sudah memuncak',
    EARLY_CREDIT_CRACK: ci.macro_credit_stress?.ndx_below_sma50
      ? 'Pasar utang & saham teknologi AS mulai retak (hati-hati)'
      : 'Pasar utang perusahaan AS mulai agak tegang',
    EQUITY_CAUTION: 'Pasar saham AS lagi goyang',
    RISK_ON_CALM: 'Tenang & kondusif buat aset berisiko',
    UNAVAILABLE: 'belum terbaca',
  };
  const wfMap = {
    DOUBLE_DUMP_INFLOW: 'Bahaya! Paus kirim banyak BTC ke bursa + Amerika jualan',
    INFLOW_SURGE: 'Waspada, banyak BTC dikirim masuk ke bursa (siap dijual)',
    US_SPOT_DISCOUNT: 'Investor besar Amerika lagi aktif jualan',
    NET_DRAIN_ACCUM: 'Bagus! Banyak BTC ditarik keluar bursa buat disimpan',
    NET_DRAIN_NON_VALUE: 'Banyak BTC ditarik dari bursa, tapi Amerika belum ikut beli',
    NEUTRAL_MIXED: 'Campuran (belum kompak)',
  };
  const etfMap = {
    HEAVY_OUTFLOW: 'Uang Keluar Deras (Investor AS Jualan Besar)',
    MILD_OUTFLOW: 'Uang Keluar Tipis',
    STRONG_INFLOW: 'Uang Masuk Deras (Investor AS Borong!)',
    STABILIZING_INFLOW: 'Mulai Ada Uang Masuk Lagi',
    NEUTRAL: 'Sepi / Netral',
    UNAVAILABLE: 'belum terbaca',
  };
  const chMap = {
    REAL_CHASING_BREAKOUT: 'Kenaikan Asli Didukung Uang Besar!',
    TRANSITIONING: 'Mulai Berusaha Balik Arah Naik',
    BEAR_TRAP_ZONE: 'Awas Zona Jebakan Naik Palsu',
    TECH_BOUNCE_SHORT_COVERING: 'Cuma Pantulan Sementara / Tutup Short (Bukan Beli Asli)',
    BEAR_NO_CHASING: 'Masih Tren Turun (Jangan Kejar Beli)',
  };

  const ppMissMap = {
    'MVRV_Reset<=p60': 'harga belum cukup murah',
    'Base>=-10%_SMA50': 'harga masih jatuh terlalu jauh di bawah tren 50 hari',
    'NoChase_14D<=+8%': 'harga baru saja naik lumayan tinggi 2 minggu terakhir',
    'NoSpotDump>=p15': 'penjual tunai masih terlalu galak',
    'VolDry<0.75x': 'aksi jual-beli belum benar-benar sepi/tenang',
    'BBW_Sqz<=p25': 'gerak harga masih liar, belum mengerucut tenang',
    'SpotAbsorb/Macro/DeepVal': 'belum ada tanda borongan pembeli tunai',
    'NotMVRVHot': 'harga sudah terlalu panas',
    'NoTopRed10d': 'baru saja muncul sinyal bahaya pucuk',
    'NoCreditCrack': 'kondisi pasar utang Amerika lagi tegang',
    'NoChase_7D<=+8%': 'harga baru saja loncat tinggi seminggu ini',
    'SpotTkr>=p25': 'pembeli uang tunai belum masuk',
    'Shakeout_RSI20<=45': 'belum ada pembersihan penumpang panik',
    'Reclaim>SMA50&RSIup': 'harga belum naik kembali ke atas garis tren 50 hari',
    'CalmBase_BBW<=p45': 'gerak harga masih terlalu goyang',
  };

  // Ringkasan pembagian total modal (selalu pas 100%)
  const cap = o.capital_usd || 10000;
  const carryPct = +(((alloc.carry_sleeve_trade || 0) / cap) * 100).toFixed(1);
  const expParts = [`${alloc.total_directional_crypto_pct}% Bitcoin`];
  if (carryPct > 0) expParts.push(`${carryPct}% Parkir Bunga Aman`);
  if (alloc.total_paxg_gold_pct > 0) expParts.push(`${alloc.total_paxg_gold_pct}% Emas (PAXG)`);
  if (alloc.total_cash_pct > 0 || expParts.length === 1) expParts.push(`${alloc.total_cash_pct}% Uang Tunai`);

  // 2. Baris Pembagian Uang (Investasi Jangka Panjang vs Trading Menengah)
  const invLbl = invMap[b1.regime] || b1.regime;
  const invLine = b1.target_btc_spot_pct > 0
    ? `<b>Pegang ${b1.target_btc_spot_pct}% di Bitcoin (${usd(alloc.btc_spot_invest)})</b> — ${esc(invLbl)}`
    : `<b>0% Bitcoin (Simpan Tunai ${usd(alloc.safe_cash_invest)})</b> — ${esc(invLbl)}`;
  const invTag = b1.changed ? ' ⚡ <b>WAJIB UBAH SEKARANG!</b>' : '';
  const valExplain = b1.mvrv != null
    ? (b1.mvrv < 0.85
        ? 'jauh di bawah modal rata-rata pasar, diskon super murah'
        : b1.mvrv <= 1.05
          ? 'dekat modal rata-rata semua pemilik BTC di dunia, mulai murah buat dicicil'
          : b1.mvrv >= 2.2
            ? 'sudah jauh di atas modal rata-rata pasar, mulai mahal/panas'
            : 'di tengah-tengah, belum diskon murah')
    : '';

  const trdWt = b2.blended_v2_weight_pct ?? 0;
  const trdNoFomo = b2.e1b_nofomo_blocked ? ' (Rem Anti-FOMO aktif mencegah beli di pucuk)' : '';
  const trdLine = trdWt > 0
    ? `<b>Masuk Beli ${trdWt}% (${usd(alloc.btc_spot_trade)})</b> — arus tren menengah sedang mendukung naik.${esc(trdNoFomo)}`
    : `<b>0% (Diam Dulu / Pegang Tunai)</b> — tren menengah belum aman buat trading.${esc(trdNoFomo)}`;
  const trdTag = b2.changed ? ' ⚡ <b>WAJIB UBAH SEKARANG!</b>' : '';

  let idlePlain = 'Disimpan utuh di uang tunai (USDT).';
  if ((b2.idle_router || '').includes('FULLY_DEPLOYED')) {
    idlePlain = 'Semua uang trading sedang terpakai di Bitcoin.';
  } else if ((b2.idle_router || '').includes('HYBRID_PAXG')) {
    idlePlain = `Separuh diamankan ke Emas Digital PAXG (${usd(paxg?.price_usd)}), sisanya uang tunai/parkir bunga.`;
  } else if ((b2.idle_router || '').includes('CARRY')) {
    idlePlain = `Diparkir cari bunga aman (Funding Carry) sambil sabar nunggu sinyal beli${paxg?.ok ? ` · Emas PAXG ${usd(paxg.price_usd)} (${paxg.eligible ? 'Aktif' : 'Belum dipakai'})` : ''}.`;
  }

  // 3. Baris 3 Radar Cuaca Pasar
  const bearNote = bearMap[br.status] || br.status;
  const topNote = topMap[tr.status] || tr.status;
  const ppNote = ppMap[pp.status] || pp.status;
  const ppMissReadable = Array.isArray(pp.missing_for_hijau)
    ? pp.missing_for_hijau.slice(0, 3).map(k => ppMissMap[k] || k)
    : [];
  const ppMiss = (pp.light !== 'HIJAU' && ppMissReadable.length)
    ? `\n   <i>Kenapa belum siap: ${esc(ppMissReadable.join(', '))}.</i>`
    : '';

  // 4. Baris 5 Tanda Bahaya Jebol Lantai Bawah (Lower-Low Risk)
  const llDot = st => st === 'MERAH' ? '🔴' : st === 'KUNING' ? '🟡' : '🟢';
  const llBlock = [];
  if (ll?.active_bear_context && ll.pillars) {
    const p1 = ll.pillars.cpi_yield;
    const p2 = ll.pillars.structure;
    const p3 = ll.pillars.flows;
    const p4 = ll.pillars.credit_mstr;
    const p5 = ll.pillars.event_regime;
    const shelfLbl = usd(p2.support_shelf_usd ?? 46000);
    const low60Lbl = usd(p2.cycle_low_60d_usd ?? p2.bottom_dec5_usd);

    const p1Plain = `${p1.status === 'MERAH' ? 'Memberatkan Bitcoin' : p1.status === 'KUNING' ? 'Agak menekan' : 'Mendukung naik'} (bunga AS ${p1.us_10y_pct != null ? `${p1.us_10y_pct}%` : 'n/a'}, kekuatan dolar ${p1.dxy ?? 'n/a'})`;
    const p2Plain = p2.support_46k_broken
      ? `BAHAYA! Lantai ${shelfLbl} sudah jebol, harga (${usd(p2.price_usd)}) rawan menguji dasar ${low60Lbl}`
      : (p2.status === 'KUNING'
          ? `Harga (${usd(p2.price_usd)}) masih di bawah modal rata-rata pasar (${usd(p2.realized_price_usd)}), wajib jaga lantai ${shelfLbl}`
          : `Masih aman di atas modal rata-rata pasar (${usd(p2.realized_price_usd)})`);
    const usBuyerWord = p3.cb_bps == null ? 'belum terbaca' : p3.cb_bps <= -2 ? 'masih jualan' : p3.cb_bps >= 1 ? 'mulai beli' : 'netral';
    const p3Plain = `${p3.status === 'MERAH' ? 'Uang keluar deras' : p3.status === 'KUNING' ? 'Masih lesu' : 'Uang masuk sehat'} (ETF 5 hari ${mUsd(p3.etf_5d_m)}, investor AS ${usBuyerWord})`;
    const p4Plain = `${p4.status === 'MERAH' ? 'Lagi tegang / rawan goyang' : p4.status === 'KUNING' ? 'Perlu waspada' : 'Tenang & aman'}${p4.mstr_usd != null ? ` (saham MicroStrategy $${p4.mstr_usd})` : ''}`;
    const p5Plain = `Jadwal The Fed berikutnya: ${p5.next_event} · Tanda siap terbang: ${p5.prepump_light === 'HIJAU' ? 'SUDAH ADA' : 'BELUM ADA'}`;

    llBlock.push(
      '',
      `<b>━━━ 🔻 BAHAYA JEBOL KE BAWAH ${low60Lbl}: ${ll.emoji} ${ll.score_0_5}/5 Tanda Bahaya (Peluang ${esc(ll.prob_band)}) ━━━</b>`,
      `1. ${llDot(p1.status)} <b>Bunga &amp; Dolar AS:</b> <i>${esc(p1Plain)}</i>`,
      `2. ${llDot(p2.status)} <b>Lantai Penahan Grafik:</b> <i>${esc(p2Plain)}</i>`,
      `3. ${llDot(p3.status)} <b>Aliran Uang Besar AS:</b> <i>${esc(p3Plain)}</i>`,
      `4. ${llDot(p4.status)} <b>Kesehatan Pasar Saham/Utang AS:</b> <i>${esc(p4Plain)}</i>`,
      `5. ${llDot(p5.status)} <b>Jadwal Berita &amp; Pondasi:</b> <i>${esc(p5Plain)}</i>`,
    );
  }

  // 5. Siapa yang Lagi Beli & Jual + Suasana Ekonomi
  const ch = ci.chasing_bounce_monitor;
  const wf = ci.whale_flow_monitor;
  const etf = ci.us_spot_etf_flow;
  const cr = ci.macro_credit_stress;
  const fngVal = ci.fear_and_greed?.value;
  const fngWord = fngVal == null ? '' : fngVal <= 24 ? ' (Sangat Ketakutan)' : fngVal <= 44 ? ' (Takut)' : fngVal <= 55 ? ' (Biasa Saja)' : fngVal <= 75 ? ' (Mulai Serakah)' : ' (Sangat Serakah)';
  const profPct = ci.onchain_supply_pl?.supply_in_profit_pct;
  const sqzShort = (ci.short_squeeze_risk || '').startsWith('HIGH')
    ? 'TINGGI (banyak shorter bisa kesapu naik)'
    : (ci.short_squeeze_risk || '').startsWith('ELEVATED')
      ? 'MENINGKAT (lumayan banyak yang pasang Short)'
      : 'Rendah';

  const spotNet = ch?.microstructure?.okx_spot_net_btc;
  const spotNetTxt = spotNet != null
    ? `${spotNet >= 0 ? 'beli bersih +' : 'jual bersih -'}${Math.round(Math.abs(spotNet)).toLocaleString('en-US')} BTC`
    : 'n/a';
  const wfExtra = wf?.ex_chg_7d_btc != null
    ? ` (${wf.ex_chg_7d_btc < 0 ? `${kBtc(Math.abs(wf.ex_chg_7d_btc)).replace('+', '')} BTC keluar bursa 7 hari ini` : `${kBtc(wf.ex_chg_7d_btc)} BTC masuk bursa 7 hari ini`}${wf.cb_prem_7d_bps != null && wf.cb_prem_7d_bps < -2 ? ', tapi investor AS masih jualan' : ''})`
    : '';
  const etfDetail = etf?.ok
    ? `hari terakhir ${mUsd(etf.latest_total_m)} · total 5 hari ${mUsd(etf.sum_5d_m)}`
    : 'belum terbaca';

  const macScore = mac.trinity_score_0_100;
  const macPlain = macScore == null ? 'belum terbaca'
    : macScore >= 60 ? `${macScore}/100 (Uang beredar mendukung naik)`
    : macScore <= 40 ? `${macScore}/100 (Uang ketat, menekan harga)`
    : `${macScore}/100 (Netral / biasa saja)`;

  // 6. Patokan Harga Penting (Kapan Mesin Akan Bertindak?)
  let invTriggerLine;
  if (b1.regime === 'DEEP_VALUE_EXTREME') {
    invTriggerLine = `• <b>Tabungan BTC 60% (Diskon Super Murah):</b> <b>✅ SUDAH AKTIF</b> <i>(area &lt;= ${usd(trg.invest_extreme_value_buy_60pct_usd)})</i>`;
  } else if (b1.regime === 'DEEP_VALUE_ACCUM') {
    invTriggerLine = `• <b>Tambah Tabungan BTC dari 45% → 60% (Diskon Super Murah):</b> kalau harga turun ke <code>&lt;= ${usd(trg.invest_extreme_value_buy_60pct_usd)}</code>`;
  } else if (b1.regime === 'BULL_EXPANSION') {
    invTriggerLine = `• <b>Jual Sebagian Tabungan di Pucuk (Sisakan 15%):</b> kalau harga melonjak ke <code>&gt;= ${usd(trg.invest_adaptive_top_lock_15pct_usd)}</code>`;
  } else {
    invTriggerLine = `• <b>Mulai Cicil Tabungan BTC 45% (Harga Murah):</b> kalau harga turun ke <code>&lt;= ${usd(trg.invest_deep_value_buy_45pct_usd)}</code>`;
  }

  const bearStLine = br.components?.supertrend_1d_down_25pts
    ? `• <b>Tanda Awal Musim Turun Mulai Reda:</b> kalau harga harian sanggup tutup di atas <code>&gt; ${usd(trg.bear_radar_1d_supertrend_flip_usd)}</code>`
    : `• <b>Batas Bahaya Tren Harian Patah Turun:</b> hati-hati kalau jatuh ke bawah <code>&lt; ${usd(trg.bear_radar_1d_supertrend_flip_usd)}</code>`;

  // Pilih patokan masuk Buku Trade yang benar-benar berada di atas harga saat ini bila sedang 0% FLAT
  const cand20 = trg.trade_tv1_first_step_20d_usd;
  const cand40 = b2.tv1_reclaim_prices?.d40;
  const candEma200 = trg.trade_4h_ema200_regime_usd;
  let tradeTriggerLine;
  if (trdWt > 0) {
    tradeTriggerLine = `• <b>Batas Pengaman Uang Trading (Keluar ke Tunai):</b> kalau harga jatuh mematahkan garis pengaman <code>&lt; ${usd(b2.supertrend_line || candEma200)}</code>`;
  } else {
    const aboveCands = [cand20, cand40, candEma200].filter(v => v != null && Number.isFinite(+v) && +v > (b2.price || 0));
    const nextHurdle = aboveCands.length ? Math.min(...aboveCands) : (candEma200 || cand20);
    tradeTriggerLine = `• <b>Uang Trading Mulai Ikut Beli:</b> baru aktif kalau harga berbalik naik menembus <code>&gt; ${usd(nextHurdle)}</code>`;
  }

  const sma200Line = b1.regime === 'BULL_EXPANSION'
    ? `• <b>Batas Darurat Masuk Musim Turun:</b> kalau harga harian jebol ke <code>&lt;= ${usd(b1.sma200_1d_usd ? b1.sma200_1d_usd * 0.97 : null)}</code>`
    : `• <b>Resmi Kembali ke Musim Naik Besar (Bull Market):</b> kalau harga harian tembus <code>&gt;= ${usd(trg.invest_bull_reclaim_50pct_usd)}</code>`;

  const lines = [
    header,
    `🕒 Update 4 Jam: <code>${esc(toWib4h(b2.bar_close_utc))}</code>`,
    `🎯 <b>Isi Dompet yang Disarankan: ${esc(expParts.join(' · '))}</b>`,
    '',
    '<b>━━━ 📌 PEMBAGIAN UANGMU SEKARANG ━━━</b>',
    `• <b>Tabungan Jangka Panjang:</b> ${invLine}${invTag}`,
    `   <i>(Modal rata-rata pemilik BTC dunia: ${usd(b1.realized_price_usd)} · Batas musim naik: ${usd(b1.sma200_1d_usd)}${valExplain ? ` — harga sekarang ${esc(valExplain)}` : ''})</i>`,
    `• <b>Uang Trading Menengah:</b> ${trdLine}${trdTag}`,
    `• <b>Uang Tunai Nganggur:</b> ${esc(idlePlain)}`,
    '',
    '<b>━━━ 📡 3 RADAR CUACA PASAR BESAR ━━━</b>',
    `• <b>Cuaca Tren Besar:</b> ${br.emoji} <b>${esc(bearNote)}</b> <i>(skor bahaya ${br.score_0_100}/100)</i>`,
    `• <b>Radar Bahaya Pucuk:</b> ${tr.emoji} <b>${esc(topNote)}</b>`,
    `• <b>Radar Siap Meledak Naik:</b> ${pp.emoji} <b>${esc(ppNote)}</b> <i>(${pp.score_0_100}/100)</i>${ppMiss}`,
    ...llBlock,
    '',
    '<b>━━━ 🌊 SIAPA YANG LAGI BELI &amp; JUAL? ━━━</b>',
    `• <b>Sifat Gerakan Harga:</b> ${ch?.emoji ?? '⚪'} <b>${esc(chMap[ch?.status] || ch?.status)}</b> <i>(baru ${ch?.score_0_4 ?? 0}/4 syarat tren naik asli; Spot ${esc(spotNetTxt)})</i>`,
    `• <b>Gerak-Gerik Paus Besar:</b> ${wf?.emoji ?? '⚪'} <b>${esc(wfMap[wf?.status] || wf?.status)}</b><i>${esc(wfExtra)}</i>`,
    `• <b>Reksa Dana BTC Amerika (ETF):</b> ${etf?.emoji ?? '⚪'} <b>${esc(etfMap[etf?.status] || etf?.status)}</b> <i>(${esc(etfDetail)})</i>`,
    `• <b>Perasaan Pasar &amp; Bandar:</b> Indeks Takut/Serakah <b>${fngVal ?? 'n/a'}/100${esc(fngWord)}</b> · Pemilik BTC yang masih untung <b>${profPct ?? 'n/a'}%</b> · Bandar: <b>${esc(wyckMap[opt.smart_money_phase] || opt.smart_money_phase)}</b>`,
    `• <b>Risiko Shorter Kesapu Naik (Squeeze):</b> <b>${esc(sqzShort)}</b>`,
    ...(opt.deribit_major_expiry?.pin_window_36h_active
      ? [`• <b>📌 Jatuh Tempo Opsi Besar (${opt.deribit_major_expiry.hours_to_expiry} Jam Lagi):</b> Harga cenderung ditahan di sekitar magnet <b>${usd(opt.deribit_major_expiry.active_band_max_pain_usd)}</b> (lantai <b>${usd(opt.deribit_major_expiry.put_wall_below_usd)}</b> – atap <b>${usd(opt.deribit_major_expiry.call_wall_above_usd)}</b>)`]
      : []),
    `• <b>Kondisi Ekonomi Amerika &amp; Dunia:</b> Uang beredar <b>${esc(macPlain)}</b> · Pasar saham/utang AS: ${cr?.emoji ?? '⚪'} <b>${esc(crMap[cr?.status] || cr?.status)}</b>`,
    '',
    '<b>━━━ 🎯 PATOKAN HARGA (KAPAN MESIN BERTINDAK?) ━━━</b>',
    invTriggerLine,
    bearStLine,
    tradeTriggerLine,
    sma200Line,
    '',
    `<i>Laporan Otomatis BTC Master v${esc(o.version)} · Edukasi, bukan nasihat keuangan.</i>`,
  ];
  return lines.join('\n');
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const feeds = await fetchAllFeeds({ syms: CLI_SYMS, asOf: CLI_AS_OF });
  evaluateMasterEngine(feeds, { asOf: CLI_AS_OF });
}
