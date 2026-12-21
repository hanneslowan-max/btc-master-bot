#!/usr/bin/env node
// ============================================================================
// BTC 1H LTF HOURLY ALERT ENGINE v1.0.0
// (Companion to btc_ltf_engine.mjs v1.1.0 — Event-Driven Zero-Spam Telegram HUD)
// ============================================================================
// Monitors closed 1H candles + live microstructure every hour and ONLY emits a
// Telegram alert when a real structural trigger fires (or when --force is set):
//   1. 1H Supertrend(10,3) Flip (UP <-> DOWN)
//   2. 4H Supertrend(10,3) Flip (on 4H boundary)
//   3. 1H Impulse / Volatility Spike (|ret| >= 2.0% or |body| >= 2.0x 1H ATR)
//   4. 24H Donchian Breakout / Breakdown (closed 1H vs prior 24 closed 1H bars)
//   5. Key Tactical Watchlist Level Cross / Wick Touch (configurable via env/CLI)
//   6. Microstructure Regime Shift (Coinbase Premium flip >= +5 bps, OKX Funding
//      extreme <= -0.01% or >= +0.03%, or Deribit OTM Skew panic/unwind)
//
// Anti-Spam:
//   - Deduplicates per closed 1H bar timestamp.
//   - Enforces a configurable cooldown (default 6h) per trigger key via state file.
//
// Usage:
//   node btc_ltf_alert.mjs --json
//   node btc_ltf_alert.mjs --force --json --state-file=ltf_alert_state.json
//   node btc_ltf_alert.mjs --target-up=50000 --target-dn=44000
//
// Zero dependencies. Zero API keys. Strict closed-bar causality. Not financial advice.
// ============================================================================

import dns from 'node:dns';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadLtfFeeds, evaluateLtfEngine } from './btc_ltf_engine.mjs';

dns.setDefaultResultOrder('ipv4first');

export const LTF_ALERT_VERSION = '1.12.0';

const DEFAULT_WATCH_LEVELS = [
  { price: 40000, id: 'BENTENG_40K',    label: 'Benteng Monster CB ($40,0k)',        wickAlert: true,  side: 'DN' },
  { price: 40800, id: 'BOTTOM_DEC5',    label: 'Bottom 5 Des ($40,8k)',              wickAlert: true,  side: 'DN' },
  { price: 42000, id: 'JARING_42K',     label: 'Jaring Besar #1 CB ($42,0k)',        wickAlert: true,  side: 'DN' },
  { price: 42500, id: 'JARING_425K',    label: 'Batas Atas Jaring #1 ($42,5k)',      wickAlert: true,  side: 'DN' },
  { price: 43000, id: 'PUT_WALL_2',     label: 'Put Wall 18DEC ($43,0k)',            wickAlert: true,  side: 'DN' },
  { price: 44000, id: 'JARING_44K',     label: 'Jaring Depan CB + Put ($44,0k)',     wickAlert: true,  side: 'DN' },
  { price: 45000, id: 'PUT_WALL_1',     label: 'Put Wall #1 ($45,0k)',               wickAlert: true,  side: 'DN' },
  { price: 45800, id: 'FORMER_4H_ST',   label: 'Bekas 4H ST / Resisten ($45,8k)',    wickAlert: false, side: 'UP' },
  { price: 48000, id: 'RESIST_48K',     label: 'Resisten 4H EMA50 ($48,0k)',         wickAlert: false, side: 'UP' },
  { price: 50000, id: 'STRIKE_50K',     label: 'Tembok Opsi $50k',                   wickAlert: true,  side: 'UP' },
];

function parseCliArgs(argv) {
  return Object.fromEntries(
    argv.filter(a => a.startsWith('--')).map(a => {
      const idx = a.indexOf('=');
      if (idx === -1) return [a.slice(2), 'true'];
      return [a.slice(2, idx), a.slice(idx + 1)];
    })
  );
}

function parseWatchLevels(raw) {
  if (!raw || !String(raw).trim()) return DEFAULT_WATCH_LEVELS;
  const out = [];
  for (const part of String(raw).split(',')) {
    const [pxStr, labelRaw, sideRaw] = part.split(':').map(s => s?.trim());
    const price = Number(pxStr);
    if (!isFinite(price) || price <= 0) continue;
    const id = (labelRaw || `LVL_${Math.round(price)}`).toUpperCase().replace(/[^A-Z0-9_]+/g, '_');
    out.push({
      price,
      id,
      label: labelRaw || `$${Math.round(price).toLocaleString('en-US')}`,
      wickAlert: sideRaw?.toUpperCase() === 'WICK',
      side: sideRaw?.toUpperCase() === 'UP' ? 'UP' : sideRaw?.toUpperCase() === 'DN' ? 'DN' : 'BOTH',
    });
  }
  return out.length ? out : DEFAULT_WATCH_LEVELS;
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fmtUsd(n, dec = 0) {
  if (n == null || !isFinite(n)) return 'n/a';
  return '$' + Number(n).toLocaleString('en-US', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

function fmtSigned(n, suffix = '', dec = 2) {
  if (n == null || !isFinite(n)) return 'n/a';
  const sign = n > 0 ? '+' : '';
  return `${sign}${Number(n).toFixed(dec)}${suffix}`;
}

function toWibLabel(isoOrMs) {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!isFinite(ms)) return String(isoOrMs);
  return new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' WIB';
}

async function safeJson(url, timeoutMs = 8000, fetchOpts = {}) {
  try {
    const headers = { 'User-Agent': 'btc-ltf-alert/1.3', ...(fetchOpts.headers || {}) };
    const r = await fetch(url, {
      ...fetchOpts,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function fetchMicrostructure(spotRef) {
  const nowFetchMs = Date.now();
  const cbStartIso = new Date(nowFetchMs - 40 * 3600000).toISOString();
  const cbEndIso = new Date(nowFetchMs).toISOString();

  const [
    okx1h, okxFund, okxLs, okxTopPos, okxTk, okxOi,
    cbSpot, binSpot, bin1h, derOpts,
    gateStats, hlMeta, bgTick,
    cbBook, binBook,
    bin4h, cb1hHist, hlFundHist,
  ] = await Promise.all([
    safeJson('https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=1H&limit=30'),
    safeJson('https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=BTC&period=1H'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/contracts/long-short-position-ratio-contract-top-trader?instId=BTC-USDT-SWAP&period=1H'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/taker-volume?ccy=BTC&instType=CONTRACTS&period=1H'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-volume?ccy=BTC&period=1H'),
    safeJson('https://api.exchange.coinbase.com/products/BTC-USD/ticker'),
    safeJson('https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT'),
    safeJson('https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=40'),
    safeJson('https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option'),
    safeJson('https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract=BTC_USDT&interval=1h&limit=12'),
    safeJson('https://api.hyperliquid.xyz/info', 8000, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
    }),
    safeJson('https://api.bitget.com/api/v2/mix/market/ticker?symbol=BTCUSDT&productType=USDT-FUTURES'),
    safeJson('https://api.exchange.coinbase.com/products/BTC-USD/book?level=2', 9000),
    safeJson('https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=5000', 9000),
    safeJson('https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=4h&limit=12'),
    safeJson(`https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=3600&start=${encodeURIComponent(cbStartIso)}&end=${encodeURIComponent(cbEndIso)}`),
    safeJson('https://api.hyperliquid.xyz/info', 8000, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'fundingHistory', coin: 'BTC', startTime: nowFetchMs - 30 * 3600000 }),
    }),
  ]);

  // Parse closed 1H candles from OKX (confirm === '1')
  const raw1h = Array.isArray(okx1h?.data) ? okx1h.data : [];
  const closed1h = raw1h
    .filter(x => x[8] === '1')
    .map(x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] }))
    .sort((a, b) => a.t - b.t);
  const live1hRow = raw1h.find(x => x[8] === '0');
  const live1hBar = live1hRow
    ? { t: +live1hRow[0], o: +live1hRow[1], h: +live1hRow[2], l: +live1hRow[3], c: +live1hRow[4], v: +live1hRow[5] }
    : null;
  const liveSpot = live1hBar ? live1hBar.c : (binSpot?.price ? +binSpot.price : spotRef);

  const cbPx = cbSpot?.price ? +cbSpot.price : null;
  const binPx = binSpot?.price ? +binSpot.price : null;
  const cbPremUsd = (cbPx && binPx) ? +(cbPx - binPx).toFixed(1) : null;
  const cbPremBps = (cbPx && binPx) ? +((cbPx / binPx - 1) * 10000).toFixed(1) : null;

  const fundingPct = okxFund?.data?.[0]?.fundingRate != null
    ? +(+okxFund.data[0].fundingRate * 100).toFixed(5)
    : null;
  const lsRatio = okxLs?.data?.[0]?.[1] != null ? +(+okxLs.data[0][1]).toFixed(2) : null;
  const topPosLs = okxTopPos?.data?.[0]?.[1] != null ? +(+okxTopPos.data[0][1]).toFixed(3) : null;
  const tkSellM = okxTk?.data?.[0]?.[1] != null ? +(+okxTk.data[0][1] / 1e6).toFixed(1) : null;
  const tkBuyM  = okxTk?.data?.[0]?.[2] != null ? +(+okxTk.data[0][2] / 1e6).toFixed(1) : null;

  // OKX Open Interest & 24H % Change (detects leveraged long flush)
  const oiRows = Array.isArray(okxOi?.data) ? okxOi.data : [];
  const okxOiNowUsd = oiRows[0]?.[1] != null ? +oiRows[0][1] : null;
  const oiRefIdx = Math.min(24, oiRows.length - 1);
  const okxOi24hUsd = oiRefIdx >= 6 && oiRows[oiRefIdx]?.[1] != null ? +oiRows[oiRefIdx][1] : null;
  const okxOiUsdB = okxOiNowUsd != null ? +(okxOiNowUsd / 1e9).toFixed(3) : null;
  const okxOi24hChgPct = (okxOiNowUsd && okxOi24hUsd)
    ? +(((okxOiNowUsd / okxOi24hUsd) - 1) * 100).toFixed(2)
    : null;

  // Gate.io Futures (Account L/S, Top Position L/S, 12H cumulative Long & Short Liquidations)
  let gateAccLs = null, gateTopPosLs = null, gateLongLiq12hM = null, gateShortLiq12hM = null;
  if (Array.isArray(gateStats) && gateStats.length > 0) {
    const latestGate = gateStats[gateStats.length - 1];
    if (latestGate.lsr_account != null) gateAccLs = +Number(latestGate.lsr_account).toFixed(2);
    if (latestGate.top_lsr_size != null) gateTopPosLs = +Number(latestGate.top_lsr_size).toFixed(3);
    const sumLongLiq = gateStats.reduce((acc, g) => acc + (Number(g.long_liq_usd) || 0), 0);
    const sumShortLiq = gateStats.reduce((acc, g) => acc + (Number(g.short_liq_usd) || 0), 0);
    gateLongLiq12hM = +(sumLongLiq / 1e6).toFixed(2);
    gateShortLiq12hM = +(sumShortLiq / 1e6).toFixed(2);
  }

  // Hyperliquid Perp (8H equivalent funding, basis, premium bps, 12H avg funding, OI BTC)
  let hlFunding8hPct = null, hlBasisUsd = null, hlPremBps = null, hlOiBtc = null;
  if (Array.isArray(hlMeta) && hlMeta[0]?.universe && Array.isArray(hlMeta[1])) {
    const idx = hlMeta[0].universe.findIndex(u => u.name === 'BTC');
    if (idx >= 0 && hlMeta[1][idx]) {
      const ctx = hlMeta[1][idx];
      if (ctx.funding != null) hlFunding8hPct = +(+ctx.funding * 8 * 100).toFixed(5);
      if (ctx.markPx != null && ctx.oraclePx != null) {
        hlBasisUsd = +(+ctx.markPx - +ctx.oraclePx).toFixed(1);
        if (+ctx.oraclePx > 0) hlPremBps = +(((+ctx.markPx / +ctx.oraclePx) - 1) * 10000).toFixed(2);
      }
      if (ctx.openInterest != null) hlOiBtc = Math.round(+ctx.openInterest);
    }
  }
  let hlFunding12hAvg8hPct = null;
  if (Array.isArray(hlFundHist) && hlFundHist.length >= 3) {
    const recent12 = hlFundHist.slice(-12);
    const avgHr = recent12.reduce((s, r) => s + (+r.fundingRate || 0), 0) / recent12.length;
    hlFunding12hAvg8hPct = +(avgHr * 8 * 100).toFixed(5);
    const latestHl = hlFundHist[hlFundHist.length - 1];
    if (latestHl?.premium != null && isFinite(+latestHl.premium)) {
      hlPremBps = +(+latestHl.premium * 10000).toFixed(2);
    }
  }

  // Bitget Futures (8H funding, basis)
  let bgFunding8hPct = null, bgBasisUsd = null;
  const bgRow = bgTick?.data?.[0];
  if (bgRow) {
    if (bgRow.fundingRate != null) bgFunding8hPct = +(+bgRow.fundingRate * 100).toFixed(5);
    if (bgRow.lastPr != null && bgRow.indexPrice != null) bgBasisUsd = +(+bgRow.lastPr - +bgRow.indexPrice).toFixed(1);
  }

  // Latest closed + live running Binance 1H Spot Taker Delta + 24H Coinbase Premium Min/Max/Recovery/Rollover
  let binSpotDelta1h = null;
  let binSpotDeltaLive1h = null;
  let cbPremMin24hBps = null;
  let cbPremMax24hBps = null;
  let cbPremImprove24hBps = null;
  let cbPremDrop24hBps = null;
  const hlCbSpreadBps = (hlPremBps != null && cbPremBps != null) ? +(hlPremBps - cbPremBps).toFixed(1) : null;
  if (Array.isArray(bin1h) && bin1h.length >= 2) {
    const nowT = Date.now();
    const closedBin = bin1h.filter(k => nowT > k[6]);
    const openBin = bin1h.find(k => nowT <= k[6]);
    const bLast = closedBin.length ? closedBin[closedBin.length - 1] : bin1h[bin1h.length - 2];
    if (bLast) binSpotDelta1h = +(2 * +bLast[9] - +bLast[5]).toFixed(0);
    if (openBin) binSpotDeltaLive1h = +(2 * +openBin[9] - +openBin[5]).toFixed(0);

    // Align 24H Coinbase 1H closes against Binance 1H closes to track US selling trough & peak rollover
    if (Array.isArray(cb1hHist) && cb1hHist.length >= 6) {
      const bin1hMap = new Map(bin1h.map(k => [+k[0], +k[4]]));
      const premSamples = [];
      for (const r of cb1hHist) {
        const tMs = r[0] * 1000;
        const bC = bin1hMap.get(tMs);
        if (bC && bC > 0 && +r[4] > 0 && (nowT - tMs) <= 25 * 3600000) {
          premSamples.push(((+r[4] / bC) - 1) * 10000);
        }
      }
      if (cbPremBps != null) premSamples.push(cbPremBps);
      if (premSamples.length >= 4) {
        cbPremMin24hBps = +Math.min(...premSamples).toFixed(1);
        cbPremMax24hBps = +Math.max(...premSamples).toFixed(1);
        if (cbPremBps != null) {
          cbPremImprove24hBps = +(cbPremBps - cbPremMin24hBps).toFixed(1);
          cbPremDrop24hBps = +(cbPremBps - cbPremMax24hBps).toFixed(1);
        }
      }
    }
  }

  // Binance 4H Spot Taker Delta history (48h) for Panic Flush Exhaustion bottoming & 8H/12H aggregation
  let binSpotDelta4hLatest = null;
  let binSpotDelta4hLive = null;
  let binSpotDelta4hMin16h = null;
  let bin4hLatestBar = null;
  let closed4hParsed = [];
  if (Array.isArray(bin4h) && bin4h.length >= 2) {
    const nowT = Date.now();
    const parse4h = (k) => ({
      t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4],
      delta: +(2 * +k[9] - +k[5]).toFixed(0),
    });
    closed4hParsed = bin4h.filter(k => nowT > k[6]).map(parse4h);
    const open4h = bin4h.find(k => nowT <= k[6]);
    const live4hObj = open4h ? parse4h(open4h) : null;
    if (closed4hParsed.length) {
      bin4hLatestBar = closed4hParsed[closed4hParsed.length - 1];
      binSpotDelta4hLatest = bin4hLatestBar.delta;
      const last4Deltas = closed4hParsed.slice(-4).map(b => b.delta);
      if (live4hObj) last4Deltas.push(live4hObj.delta);
      binSpotDelta4hMin16h = Math.min(...last4Deltas);
    }
    if (live4hObj) binSpotDelta4hLive = live4hObj.delta;
  }

  // Multi-year validated closed-candle snapshots (Option 2: 8H Close for Clue Bottom, 12H Close for Clue Top)
  const buildClosedTfMicro = (tfHrs) => {
    if (!Array.isArray(bin1h) || bin1h.length < tfHrs || !closed4hParsed.length) return null;
    const nowT = Date.now();
    const periodMs = tfHrs * 3600000;
    const closedBin1h = bin1h
      .filter(k => nowT > +k[6])
      .map(k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], delta: +(2 * +k[9] - +k[5]).toFixed(1) }));
    const bin1hByT = new Map(closedBin1h.map(b => [b.t, b]));
    let closeMs = Math.floor(nowT / periodMs) * periodMs;
    if (!bin1hByT.has(closeMs - 3600000)) closeMs -= periodMs;
    const closeBar1h = bin1hByT.get(closeMs - 3600000);
    if (!closeBar1h) return null;
    const startMs = closeMs - periodMs;

    const cb1hByT = new Map(Array.isArray(cb1hHist) ? cb1hHist.map(r => [r[0] * 1000, +r[4]]) : []);
    const hlByHr = new Map(Array.isArray(hlFundHist)
      ? hlFundHist.map(r => [Math.floor(+r.time / 3600000) * 3600000, { f: +r.fundingRate, p: +r.premium * 10000 }])
      : []);

    const cbTfSamples = [];
    const cbWin24 = [];
    const winCbHrs = Math.max(24, tfHrs * 2);
    for (let h = winCbHrs; h >= 1; h--) {
      const hrT = closeMs - h * 3600000;
      const b = bin1hByT.get(hrT);
      const cbC = cb1hByT.get(hrT);
      if (b && b.c > 0 && cbC && cbC > 0) {
        const prem = ((cbC / b.c) - 1) * 10000;
        cbWin24.push(prem);
        if (hrT >= startMs) cbTfSamples.push(prem);
      }
    }
    const cbTfPrem = cbTfSamples.length >= Math.min(2, tfHrs)
      ? +(cbTfSamples.reduce((a, b) => a + b, 0) / cbTfSamples.length).toFixed(2)
      : null;
    const cbMin24 = cbWin24.length >= 4 ? +Math.min(...cbWin24).toFixed(1) : null;
    const cbMax24 = cbWin24.length >= 4 ? +Math.max(...cbWin24).toFixed(1) : null;

    const hlF = [], hlP = [], hlF12 = [];
    for (let h = 1; h <= Math.max(12, tfHrs); h++) {
      const hrT = closeMs - h * 3600000;
      const r = hlByHr.get(hrT);
      if (!r) continue;
      if (h <= 12) hlF12.push(r.f);
      if (h <= tfHrs) {
        hlF.push(r.f);
        if (isFinite(r.p)) hlP.push(r.p);
      }
    }
    const hlFundTf8h = hlF.length >= 2 ? +((hlF.reduce((a, b) => a + b, 0) / hlF.length) * 8 * 100).toFixed(5) : null;
    const hlFund12Avg = hlF12.length >= 3 ? +((hlF12.reduce((a, b) => a + b, 0) / hlF12.length) * 8 * 100).toFixed(5) : null;
    const hlPremTf = hlP.length >= 2 ? +(hlP.reduce((a, b) => a + b, 0) / hlP.length).toFixed(2) : null;

    // Aggregate closed 4H bars into closed tfHrs bar(s)
    const aggWindow = (wStart, wEnd) => {
      const slice = closed4hParsed.filter(b => b.t >= wStart && b.t < wEnd);
      if (slice.length < tfHrs / 4) return null;
      return {
        t: wStart,
        o: slice[0].o,
        h: Math.max(...slice.map(b => b.h)),
        l: Math.min(...slice.map(b => b.l)),
        c: slice[slice.length - 1].c,
        delta: +slice.reduce((s, b) => s + b.delta, 0).toFixed(0),
      };
    };
    const tfBar = aggWindow(startMs, closeMs);
    if (!tfBar) return null;
    const prevTfBar = aggWindow(startMs - periodMs, startMs);
    const deltaScale = Math.sqrt(tfHrs / 4);
    const spotLatestScaled = +(tfBar.delta / deltaScale).toFixed(0);
    const lookBars = Math.max(1, Math.round(16 / tfHrs));
    const minDeltas = [tfBar.delta];
    if (lookBars >= 2 && prevTfBar) minDeltas.push(prevTfBar.delta);
    const spotMin16Scaled = +(Math.min(...minDeltas) / deltaScale).toFixed(0);

    return {
      timeframe: `${tfHrs}H`,
      close_ms: closeMs,
      close_utc: new Date(closeMs).toISOString(),
      next_close_ms: closeMs + periodMs,
      next_close_utc: new Date(closeMs + periodMs).toISOString(),
      age_min: Math.max(0, Math.round((nowT - closeMs) / 60000)),
      live_spot_usd: closeBar1h.c,
      cb_prem_bps: cbTfPrem,
      cb_prem_min24h_bps: cbMin24,
      cb_prem_max24h_bps: cbMax24,
      cb_prem_improve24h_bps: (cbTfPrem != null && cbMin24 != null) ? +(cbTfPrem - cbMin24).toFixed(1) : null,
      cb_prem_drop24h_bps: (cbTfPrem != null && cbMax24 != null) ? +(cbTfPrem - cbMax24).toFixed(1) : null,
      hl_cb_spread_bps: (hlPremTf != null && cbTfPrem != null) ? +(hlPremTf - cbTfPrem).toFixed(1) : null,
      okx_funding_8h_pct: (nowT - closeMs) <= 2 * 3600000 ? fundingPct : null,
      hl_funding_8h_pct: hlFundTf8h,
      hl_funding_12h_avg_8h_pct: hlFund12Avg,
      hl_prem_bps: hlPremTf,
      binance_spot_delta_1h_btc: null,
      bin_spot_delta_4h_latest_btc: spotLatestScaled,
      bin_spot_delta_4h_live_btc: spotLatestScaled,
      bin_spot_delta_4h_min16h_btc: spotMin16Scaled,
      bin_4h_latest_bar: tfBar,
      raw_tf_spot_delta_btc: tfBar.delta,
    };
  };

  const tfBottom8h = buildClosedTfMicro(8);
  const tfTop12h = buildClosedTfMicro(12);

  // Match btc_master_engine.mjs Deribit 14-45 DTE OTM Put-Call Skew & ATM IV exactly
  const opts = Array.isArray(derOpts?.result) ? derOpts.result : [];
  let atmSum = 0, atmN = 0, pSum = 0, pN = 0, cSum = 0, cN = 0;
  const nowMs = Date.now();
  for (const o of opts) {
    if (!o.underlying_price || !o.open_interest || o.open_interest <= 10) continue;
    const parts = o.instrument_name?.split('-');
    if (!parts || parts.length !== 4 || !(o.mark_iv > 10 && o.mark_iv < 250)) continue;
    const expMs = Date.parse(parts[1].replace(/(\d+)([A-Z]{3})(\d+)/, '$1 $2 20$3 UTC'));
    const dte = (expMs - nowMs) / 86400000;
    if (!(dte >= 14 && dte <= 45)) continue;
    const k = +parts[2], typ = parts[3];
    const mny = k / o.underlying_price;
    if (mny >= 0.96 && mny <= 1.04) { atmSum += o.mark_iv; atmN++; }
    if (typ === 'P' && mny >= 0.82 && mny <= 0.93) { pSum += o.mark_iv; pN++; }
    if (typ === 'C' && mny >= 1.07 && mny <= 1.18) { cSum += o.mark_iv; cN++; }
  }
  const deribitAtmIv = atmN ? +(atmSum / atmN).toFixed(1) : null;
  const deribitSkewPts = (pN && cN) ? +((pSum / pN) - (cSum / cN)).toFixed(2) : null;

  // Compact live Spot Orderbook Walls (Coinbase + Binance Spot) within ±15% of live price
  const bidWalls = [];
  const askWalls = [];
  if (liveSpot && isFinite(liveSpot) && (cbBook || binBook)) {
    const step = liveSpot >= 80000 ? 1000 : 500;
    const minPx = liveSpot * 0.85;
    const maxPx = liveSpot * 1.15;
    const bidMap = new Map();
    const askMap = new Map();
    const addLevels = (rows, map, side) => {
      if (!Array.isArray(rows)) return;
      for (const r of rows) {
        const px = Number(r[0]), sz = Number(r[1]);
        if (!isFinite(px) || !isFinite(sz) || sz <= 0) continue;
        if (side === 'bid' && (px < minPx || px > liveSpot)) continue;
        if (side === 'ask' && (px < liveSpot || px > maxPx)) continue;
        const lo = Math.floor(px / step) * step;
        map.set(lo, (map.get(lo) || 0) + sz);
      }
    };
    addLevels(cbBook?.bids, bidMap, 'bid');
    addLevels(binBook?.bids, bidMap, 'bid');
    addLevels(cbBook?.asks, askMap, 'ask');
    addLevels(binBook?.asks, askMap, 'ask');

    for (const [lo, btc] of bidMap.entries()) {
      if (btc >= 60) bidWalls.push({ lo, hi: lo + step, btc: +btc.toFixed(1) });
    }
    for (const [lo, btc] of askMap.entries()) {
      if (btc >= 40) askWalls.push({ lo, hi: lo + step, btc: +btc.toFixed(1) });
    }
    bidWalls.sort((a, b) => b.lo - a.lo);
    askWalls.sort((a, b) => a.lo - b.lo);
  }

  return {
    live_spot_usd: liveSpot,
    live_1h_bar: live1hBar,
    closed_1h_bars: closed1h,
    cb_prem_usd: cbPremUsd,
    cb_prem_bps: cbPremBps,
    cb_prem_min24h_bps: cbPremMin24hBps,
    cb_prem_max24h_bps: cbPremMax24hBps,
    cb_prem_improve24h_bps: cbPremImprove24hBps,
    cb_prem_drop24h_bps: cbPremDrop24hBps,
    hl_cb_spread_bps: hlCbSpreadBps,
    okx_funding_8h_pct: fundingPct,
    okx_ls_1h: lsRatio,
    okx_top_pos_ls_1h: topPosLs,
    okx_taker_1h_sell_m: tkSellM,
    okx_taker_1h_buy_m: tkBuyM,
    okx_oi_usd_b: okxOiUsdB,
    okx_oi_24h_chg_pct: okxOi24hChgPct,
    gate_acc_ls_1h: gateAccLs,
    gate_top_pos_ls_1h: gateTopPosLs,
    gate_long_liq_12h_usd_m: gateLongLiq12hM,
    gate_short_liq_12h_usd_m: gateShortLiq12hM,
    hl_funding_8h_pct: hlFunding8hPct,
    hl_funding_12h_avg_8h_pct: hlFunding12hAvg8hPct,
    hl_basis_usd: hlBasisUsd,
    hl_prem_bps: hlPremBps,
    hl_oi_btc: hlOiBtc,
    bitget_funding_8h_pct: bgFunding8hPct,
    bitget_basis_usd: bgBasisUsd,
    binance_spot_delta_1h_btc: binSpotDelta1h,
    binance_spot_delta_live_1h_btc: binSpotDeltaLive1h,
    bin_spot_delta_4h_latest_btc: binSpotDelta4hLatest,
    bin_spot_delta_4h_live_btc: binSpotDelta4hLive,
    bin_spot_delta_4h_min16h_btc: binSpotDelta4hMin16h,
    bin_4h_latest_bar: bin4hLatestBar,
    tf_bottom_8h: tfBottom8h,
    tf_top_12h: tfTop12h,
    deribit_atm_iv_pct: deribitAtmIv,
    deribit_otm_skew_pts: deribitSkewPts,
    bid_walls: bidWalls.slice(0, 12),
    ask_walls: askWalls.slice(0, 12),
  };
}

function loadState(statePath) {
  const empty = {
    last_bar_utc: null,
    last_price_usd: null,
    last_1h_st_dir: null,
    last_4h_st_dir: null,
    last_e1b_status: null,
    last_cb_prem_bps: null,
    last_skew_pts: null,
    last_top_pos_ls: null,
    last_bottom_8h_bar_utc: null,
    last_top_12h_bar_utc: null,
    last_fired_ms: {},
  };
  if (!statePath || !existsSync(statePath)) return empty;
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf8'));
    return {
      last_bar_utc: parsed.last_bar_utc ?? null,
      last_price_usd: parsed.last_price_usd ?? null,
      last_1h_st_dir: parsed.last_1h_st_dir ?? null,
      last_4h_st_dir: parsed.last_4h_st_dir ?? null,
      last_e1b_status: parsed.last_e1b_status ?? null,
      last_cb_prem_bps: parsed.last_cb_prem_bps ?? null,
      last_skew_pts: parsed.last_skew_pts ?? null,
      last_top_pos_ls: parsed.last_top_pos_ls ?? null,
      last_bottom_8h_bar_utc: parsed.last_bottom_8h_bar_utc ?? null,
      last_top_12h_bar_utc: parsed.last_top_12h_bar_utc ?? null,
      last_fired_ms: parsed.last_fired_ms && typeof parsed.last_fired_ms === 'object' ? parsed.last_fired_ms : {},
    };
  } catch {
    return empty;
  }
}

export function evaluateHourlyAlerts({ eng, prev4hEng, micro, state, watchLevels, cooldownHours = 6, nowMs = Date.now(), bars4h = null }) {
  const h1 = eng.ltf_1h_hud;
  const m30 = eng.ltf_30m_hud;
  const h4 = eng.htf_4h_anchor;
  const barTs = eng.decision_timestamp_utc;
  const cooldownMs = cooldownHours * 3600 * 1000;

  const canFire = (key) => {
    const last = state.last_fired_ms?.[key];
    return !last || (nowMs - last) >= cooldownMs;
  };

  const alerts = [];
  const pushAlert = (key, severity, title, detail) => {
    if (!canFire(key)) return;
    alerts.push({ key, severity, title, detail });
  };

  const bars1h = micro.closed_1h_bars || [];
  const curr1h = bars1h.length >= 1 ? bars1h[bars1h.length - 1] : null;
  const prev1h = bars1h.length >= 2 ? bars1h[bars1h.length - 2] : null;

  // Delay-proof window: scan all closed 1H bars since last processed run (max 12h lookback)
  const lastBarMs = state.last_bar_utc ? Date.parse(state.last_bar_utc) : NaN;
  let windowBars = curr1h ? [curr1h] : [];
  if (isFinite(lastBarMs) && bars1h.length) {
    // OKX bar open timestamp t; close timestamp is t + 3600_000
    const missed = bars1h.filter(b => (b.t + 3600 * 1000) > lastBarMs);
    if (missed.length) windowBars = missed.slice(-12);
  }
  const refClose = state.last_price_usd ?? prev1h?.c ?? null;
  const liveSpot = micro.live_spot_usd ?? curr1h?.c ?? null;

  // 1. 1H Supertrend(10,3) Flip (delay-proof: catches flips even if GitHub cron skipped hours)
  const h1FlippedByState = Boolean(state.last_1h_st_dir && state.last_1h_st_dir !== h1.supertrend_10_3_dir);
  if (h1.supertrend_flipped_this_bar || h1FlippedByState) {
    const dirLabel = h1.supertrend_10_3_dir === 'DOWN'
      ? '🔴 1H ST FLIP DOWN (Selaras 4H BEAR!)'
      : '🟢 1H ST FLIP UP (Relief Bounce Aktif)';
    pushAlert(
      `H1_ST_FLIP_${h1.supertrend_10_3_dir}`,
      'HIGH',
      dirLabel,
      `Close 1H ${fmtUsd(h1.close_usd)} | Garis 1H ST: ${fmtUsd(h1.supertrend_line_usd)}`
    );
  }

  // 2. 4H Supertrend(10,3) Flip (delay-proof: stateless 4H boundary + persisted state check)
  const prev4hDir = prev4hEng?.htf_4h_anchor?.supertrend_dir ?? state.last_4h_st_dir;
  const is4hBoundary = new Date(barTs).getUTCHours() % 4 === 0;
  const h4FlippedByState = Boolean(state.last_4h_st_dir && state.last_4h_st_dir !== h4.supertrend_dir);
  if ((prev4hDir && prev4hDir !== h4.supertrend_dir && is4hBoundary) || h4FlippedByState) {
    const dirLabel = h4.supertrend_dir === 'UP'
      ? '🚀 4H ST FLIP UP (Sinyal Tren Besar Berbalik!)'
      : '🔻 4H ST FLIP DOWN (Tren 4H Kembali Bear)';
    pushAlert(
      `H4_ST_FLIP_${h4.supertrend_dir}`,
      'CRITICAL',
      dirLabel,
      `Close 4H ${fmtUsd(h4.close_usd)} | Garis 4H ST: ${fmtUsd(h4.supertrend_line_usd)} | E1B: ${h4.e1b_long_only_status}`
    );
  }

  // 3. 1H Impulse / Volatility Spike (delay-proof across missed window bars)
  if (windowBars.length) {
    let worstBar = null, maxAbsRet = 0;
    for (const b of windowBars) {
      const retPct = ((b.c - b.o) / b.o) * 100;
      const bodyUsd = Math.abs(b.c - b.o);
      const isBig = Math.abs(retPct) >= 2.0 || (h1.atr20_usd > 0 && bodyUsd >= 2.0 * h1.atr20_usd);
      if (isBig && Math.abs(retPct) > maxAbsRet) {
        maxAbsRet = Math.abs(retPct);
        worstBar = { b, retPct };
      }
    }
    if (worstBar) {
      const { b, retPct } = worstBar;
      const tag = retPct < 0 ? 'BEAR_FLUSH' : 'BULL_IMPULSE';
      const icon = retPct < 0 ? '💥' : '⚡';
      pushAlert(
        `H1_SPIKE_${tag}`,
        'HIGH',
        `${icon} Candle 1H Ekstrem (${fmtSigned(retPct, '%')})`,
        `O ${fmtUsd(b.o)} → C ${fmtUsd(b.c)} (H ${fmtUsd(b.h)} / L ${fmtUsd(b.l)})`
      );
    }
  }

  // 4. 24H Donchian Breakout / Breakdown (closed 1H vs previous 24 closed 1H bars)
  if (bars1h.length >= 25 && curr1h) {
    const prior24 = bars1h.slice(-25, -1);
    const hi24 = Math.max(...prior24.map(b => b.h));
    const lo24 = Math.min(...prior24.map(b => b.l));
    if (curr1h.c < lo24) {
      pushAlert(
        'DONCHIAN_24H_BREAKDOWN',
        'HIGH',
        `📉 Jebol 24H Low (${fmtUsd(lo24)})`,
        `Close 1H ${fmtUsd(curr1h.c)} tembus bawah rentang 24 jam`
      );
    } else if (curr1h.c > hi24) {
      pushAlert(
        'DONCHIAN_24H_BREAKOUT',
        'HIGH',
        `📈 Tembus 24H High (${fmtUsd(hi24)})`,
        `Close 1H ${fmtUsd(curr1h.c)} tembus atas rentang 24 jam`
      );
    }
  }

  // 5. Key Tactical Watchlist Levels (delay-proof across missed bars + live spot check)
  if (curr1h && refClose != null) {
    const winHigh = Math.max(...windowBars.map(b => b.h), liveSpot ?? -Infinity);
    const winLow  = Math.min(...windowBars.map(b => b.l), liveSpot ?? Infinity);
    const curRef  = liveSpot ?? curr1h.c;
    for (const lv of watchLevels) {
      const crossedDn = refClose >= lv.price && (curr1h.c < lv.price || curRef < lv.price);
      const crossedUp = refClose <= lv.price && (curr1h.c > lv.price || curRef > lv.price);
      const wickedDn  = lv.wickAlert && lv.side === 'DN' && refClose > lv.price && winLow <= lv.price;
      const wickedUp  = lv.wickAlert && lv.side === 'UP' && refClose < lv.price && winHigh >= lv.price;

      if (crossedDn) {
        pushAlert(`LVL_DN_${lv.id}`, 'HIGH', `🔻 Jebol Bawah: ${lv.label}`, `Close 1H ${fmtUsd(curr1h.c)} | Live ${fmtUsd(curRef)} (Low ${fmtUsd(winLow)})`);
      } else if (crossedUp) {
        pushAlert(`LVL_UP_${lv.id}`, 'HIGH', `🔺 Tembus Atas: ${lv.label}`, `Close 1H ${fmtUsd(curr1h.c)} | Live ${fmtUsd(curRef)} (High ${fmtUsd(winHigh)})`);
      } else if (wickedDn) {
        pushAlert(`WICK_DN_${lv.id}`, 'MEDIUM', `🎯 Wick Sentuh: ${lv.label}`, `Low ${fmtUsd(winLow)} → Live ${fmtUsd(curRef)}`);
      } else if (wickedUp) {
        pushAlert(`WICK_UP_${lv.id}`, 'MEDIUM', `🎯 Wick Sentuh: ${lv.label}`, `High ${fmtUsd(winHigh)} → Live ${fmtUsd(curRef)}`);
      }
    }
  }

  // 6. Microstructure Regime Shifts
  if (micro.cb_prem_bps != null && micro.cb_prem_bps >= 5.0 && (state.last_cb_prem_bps == null || state.last_cb_prem_bps < 5.0)) {
    pushAlert(
      'MICRO_CB_PREM_GREEN',
      'MEDIUM',
      `🟢 Coinbase Premium Hijau (${fmtSigned(micro.cb_prem_bps, ' bps', 1)})`,
      `Spot AS mulai beli di premium (${fmtSigned(micro.cb_prem_usd, ' USD', 1)})`
    );
  }
  if (micro.okx_funding_8h_pct != null) {
    if (micro.okx_funding_8h_pct <= -0.01) {
      pushAlert(
        'MICRO_FUNDING_NEG_EXTREME',
        'MEDIUM',
        `🔥 Funding Negatif Ekstrem (${fmtSigned(micro.okx_funding_8h_pct, '%', 4)})`,
        `Short terlalu padat — rawan short squeeze mendadak`
      );
    } else if (micro.okx_funding_8h_pct >= 0.03) {
      pushAlert(
        'MICRO_FUNDING_POS_EXTREME',
        'MEDIUM',
        `⚠️ Funding Positif Panas (${fmtSigned(micro.okx_funding_8h_pct, '%', 4)})`,
        `Long leverage menumpuk — rawan long flush`
      );
    }
  }
  if (micro.deribit_otm_skew_pts != null) {
    if (micro.deribit_otm_skew_pts >= 25) {
      pushAlert(
        'MICRO_DERIBIT_SKEW_PANIC',
        'MEDIUM',
        `🛡️ Deribit Put Skew Melonjak (${micro.deribit_otm_skew_pts} pts)`,
        `ATM IV ${micro.deribit_atm_iv_pct ?? 'n/a'}% — hedging crash institusi makin ekstrem`
      );
    } else if (micro.deribit_otm_skew_pts <= 10 && state.last_skew_pts != null && state.last_skew_pts >= 15) {
      pushAlert(
        'MICRO_DERIBIT_SKEW_UNWIND',
        'MEDIUM',
        `🌤️ Deribit Put Skew Mereda (${state.last_skew_pts} → ${micro.deribit_otm_skew_pts} pts)`,
        `Kepanikan hedging opsi mulai reda`
      );
    }
  }

  if (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h >= 1.0 && state.last_top_pos_ls != null && state.last_top_pos_ls < 1.0) {
    pushAlert(
      'MICRO_WHALE_FLIP_LONG',
      'HIGH',
      `🐋 Smart Money Futures Balik NET LONG (TopPos ${micro.okx_top_pos_ls_1h})`,
      `OKX Top Trader Position L/S berbalik dari ${state.last_top_pos_ls} → ${micro.okx_top_pos_ls_1h}`
    );
  }

  // 7. Dedicated Bounce / Absorption Detector at Support Zone ($44.8k - $46.2k around 4H ST $45.5k)
  if (curr1h) {
    const winLow = Math.min(...windowBars.map(b => b.l), liveSpot ?? Infinity);
    const inSupportZone = (winLow <= 46200 && winLow >= 44500) || (liveSpot != null && liveSpot <= 46200 && liveSpot >= 44500);
    if (inSupportZone) {
      const clues = [];
      const rng = Math.max(1, curr1h.h - curr1h.l);
      const lowerWickRatio = (Math.min(curr1h.o, curr1h.c) - curr1h.l) / rng;
      if ((lowerWickRatio >= 0.45 && curr1h.c >= curr1h.l * 1.004) || (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc > 0)) {
        clues.push(`Serapan 1H (wick ${(lowerWickRatio * 100).toFixed(0)}% / SpotDelta ${fmtSigned(micro.binance_spot_delta_1h_btc, ' BTC', 0)})`);
      }
      if (micro.cb_prem_bps != null && micro.cb_prem_bps >= -1.0) {
        clues.push(`CB Prem membaik (${fmtSigned(micro.cb_prem_bps, ' bps', 1)})`);
      }
      if (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h >= 1.0) {
        clues.push(`Whale TopPos NET LONG (${micro.okx_top_pos_ls_1h})`);
      }
      if (micro.okx_funding_8h_pct != null && micro.okx_funding_8h_pct <= -0.003) {
        clues.push(`Funding negatif (${fmtSigned(micro.okx_funding_8h_pct, '%', 4)})`);
      }
      if (micro.okx_ls_1h != null && micro.okx_ls_1h <= 1.65) {
        clues.push(`Ritel L/S tercuci (${micro.okx_ls_1h})`);
      }
      if (clues.length >= 2) {
        pushAlert(
          'SUPPORT_455K_BOUNCE_SIGNAL',
          'CRITICAL',
          `🟢 TANDA BOUNCE DI SUPPORT $45,5k (${clues.length}/5 Konfirmasi Jeroan!)`,
          clues.join(' | ')
        );
      }
    }
  }

  // 8. Multi-Exchange Long Washout Complete Detector ("Bahan Bakar Cuci Long Selesai")
  // Active in 4H BEAR regime; requires core retail/funding flush so positive-funding dip buying never false-triggers.
  if (h4.regime_4h === 'BEAR') {
    const wash = evaluateLongWashout(micro);
    if (wash.status === 'COMPLETE') {
      pushAlert(
        'LONG_WASHOUT_COMPLETE',
        'CRITICAL',
        `✅ BAHAN BAKAR CUCI LONG SELESAI (${wash.score}/6 Multi-Bursa!)`,
        `${wash.passed.join(' | ')} — Tekanan cuci long sudah jauh berkurang, pantau reaksi support!`
      );
    } else if (wash.status === 'EARLY') {
      pushAlert(
        'LONG_WASHOUT_EARLY',
        'HIGH',
        `🟡 CUCI LONG MULAI BERSIH (${wash.score}/6 Multi-Bursa)`,
        `${wash.passed.join(' | ')} — Baru tahap awal bersih (sisa belum lolos: ${wash.pending.slice(0, 3).join(', ')})`
      );
    }
  }

  // 9. Multi-Exchange Short Washout & Short Squeeze Detector ("Cuci Short")
  const shortWash = evaluateShortWashout(micro, eng);
  if (shortWash.status === 'COMPLETE') {
    pushAlert(
      'SHORT_WASHOUT_COMPLETE',
      'CRITICAL',
      `✅ BAHAN BAKAR CUCI SHORT SELESAI (${shortWash.score}/6 Multi-Bursa!)`,
      `${shortWash.passed.join(' | ')} — Pantulan sudah menghabiskan short, rawan mentok / balik turun!`
    );
  } else if (shortWash.status === 'EARLY') {
    pushAlert(
      'SHORT_WASHOUT_EARLY',
      'HIGH',
      `🟡 CUCI SHORT MULAI HABIS (${shortWash.score}/6 Multi-Bursa)`,
      `${shortWash.passed.join(' | ')} — Sebagian short sudah tercuci, waspada atap sementara!`
    );
  } else if (shortWash.status === 'SQUEEZE_RISK') {
    pushAlert(
      'SHORT_SQUEEZE_BUILDING',
      'HIGH',
      `🔥 RAWAN CUCI SHORT (Short Terlalu Padat!)`,
      `${shortWash.squeeze_clues.join(' | ')} — Hati-hati nge-short di bawah, rawan tarikan naik cepat!`
    );
  }

  // 10. Validated 4H E1B Long-Only Core Signal Change (delay-proof)
  const e1bChangedByState = Boolean(state.last_e1b_status && state.last_e1b_status !== h4.e1b_long_only_status);
  const e1bChanged = Boolean((h4.e1b_changed && is4hBoundary) || e1bChangedByState);
  if (e1bChanged) {
    if (h4.e1b_long_only_status === 'ACTIVE_LONG') {
      const wt = h4.e1b_long_only_weight_pct != null ? Math.round(h4.e1b_long_only_weight_pct) : null;
      pushAlert(
        'E1B_4H_ENTRY_LONG',
        'CRITICAL',
        `🚀 Sinyal Utama Tren Besar 4H Aktif${wt ? ` (~${wt}%)` : ''}`,
        `Strategi tren besar 4H resmi menyala hijau pada close ${fmtUsd(h4.close_usd)}`
      );
    } else {
      pushAlert(
        'E1B_4H_EXIT_CASH',
        'CRITICAL',
        `🛑 Sinyal Utama Tren Besar 4H Keluar ke Cash`,
        `Struktur naik 4H patah pada close ${fmtUsd(h4.close_usd)} — kembali defensif ke cash`
      );
    }
  }

  // 11. Validated F4A Passive Risk Shield Warning (only while 4H E1B position is ACTIVE_LONG)
  if (h4.e1b_long_only_status === 'ACTIVE_LONG') {
    const shield1h = h1.f4a_passive_shield_status === 'SHIELD_TRIPPED_EARLY_EXIT_WARNING';
    const shield30m = m30?.f4a_passive_shield_status === 'SHIELD_TRIPPED_EARLY_EXIT_WARNING';
    if (shield1h || shield30m) {
      pushAlert(
        'RISK_SHIELD_WARNING',
        'HIGH',
        `🛡️ Peringatan Dini Pelindung Risiko`,
        `Tren besar 4H masih hijau, tetapi pergerakan ${shield1h ? '1 jam' : '30 menit'} mulai patah duluan`
      );
    }
  }

  // 12. Extreme Volatility Compression Coil ("Pasar Sangat Tenang, Siap Meledak 1-3 Jam")
  const rk1h = h1.bbw_360_percentile;
  const rk30m = m30?.bbw_360_percentile;
  const extremeCoil = (rk1h != null && rk30m != null) && (
    (rk1h <= 30 && rk30m <= 5) || (rk1h <= 10 && rk30m <= 15)
  );
  if (extremeCoil) {
    pushAlert(
      'EXTREME_SQUEEZE_COIL',
      'MEDIUM',
      `💣 Pasar Sangat Sempit — Siap Meledak!`,
      `Volatilitas sangat terkompresi — rawan gerak tajam dalam 1-3 jam ke depan`
    );
  }

  // 13. Validated U1A 48H Overextended Stretch (OOS 14/14 Reflection Cone p75)
  const d48 = h1.donchian_48h;
  const h48 = eng.calibrated_probability_hud?.horizons?.h48;
  const curPx = liveSpot ?? h1.close_usd;
  if (d48?.hi && d48?.lo && curPx && h48?.pullback_quantiles_pct?.p75 != null && h48?.upside_quantiles_pct?.p75 != null) {
    const dd48Pct = ((curPx / d48.hi) - 1) * 100;
    const up48Pct = ((curPx / d48.lo) - 1) * 100;
    const p75DnThresh = h48.pullback_quantiles_pct.p75 * 1.15; // e.g. -6.1% when p75 is -5.3%
    const p75UpThresh = h48.upside_quantiles_pct.p75 * 1.15;
    const near48Lo = d48.posInRangePct == null || d48.posInRangePct <= 15;
    const near48Hi = d48.posInRangePct == null || d48.posInRangePct >= 85;
    if (dd48Pct <= p75DnThresh && near48Lo) {
      pushAlert(
        'OVEREXTENDED_48H_DROP',
        'MEDIUM',
        `📏 Penurunan 2 Hari Sudah Terlalu Melar (${dd48Pct.toFixed(1)}%)`,
        `Harga sudah turun jauh melewati batas wajar 48 jam — rawan pantulan sesaat`
      );
    } else if (up48Pct >= p75UpThresh && near48Hi) {
      pushAlert(
        'OVEREXTENDED_48H_PUMP',
        'MEDIUM',
        `📏 Kenaikan 2 Hari Sudah Terlalu Melar (+${up48Pct.toFixed(1)}%)`,
        `Harga sudah naik terlalu cepat dalam 48 jam — rawan koreksi sehat dulu`
      );
    }
  }

  // 14. Sudden Multi-Exchange Pump Detector ("Tiba-Tiba Ada Tanda Pump")
  const pump = evaluatePumpSignal(micro, eng);
  if (pump.status === 'CONFIRMED') {
    pushAlert(
      'PUMP_SIGNAL_CONFIRMED',
      'CRITICAL',
      `🚀 TANDA PUMP KUAT (${pump.score}/6 Lintas Bursa!)`,
      `${pump.passed.join(' | ')} — Dorongan naik kuat disertai pembeli besar!`
    );
  } else if (pump.status === 'EARLY') {
    pushAlert(
      'PUMP_SIGNAL_EARLY',
      'HIGH',
      `⚡ TANDA AWAL PUMP (${pump.score}/6 Lintas Bursa)`,
      `${pump.passed.join(' | ')} — Mulai ada lonjakan beli, pantau dukungan pembeli AS & whale`
    );
  }

  // 15. Validated Dual-Path Bottoming Process Detector — 8H Close Confirmation (3.6Y 2023-2026: PF 5.86, +2.22% 48H, p=0.0029; Bull +1.04%, Bear +5.76% 5/5)
  const bottom = evaluateBottomingProcess(micro, eng, bars4h);
  const bottomFresh = !bottom.confirmed_bar_utc || (
    state.last_bottom_8h_bar_utc !== bottom.confirmed_bar_utc &&
    (bottom.age_min == null || bottom.age_min <= 180)
  );
  if (bottomFresh && bottom.stage === 'CONFIRMED_INSTITUTIONAL') {
    pushAlert(
      'BOTTOM_INSTITUTIONAL_CONFIRMED',
      'CRITICAL',
      `🟢 CLUE BOTTOM 8H AKUMULASI INSTITUSI (Siap Pantul!)`,
      `Close 8H ${bottom.confirmed_bar_utc ? toWibLabel(bottom.confirmed_bar_utc) : ''} | ${bottom.passed.join(' | ')} — Leverage dingin + jualan AS berhenti di lantai lokal 7 hari!`
    );
  } else if (bottomFresh && bottom.stage === 'CONFIRMED_PANIC_BOUNCE') {
    pushAlert(
      'BOTTOM_PANIC_EXHAUSTED',
      'CRITICAL',
      `🟢 CLUE BOTTOM 8H KAPITULASI PANIK (Siap Pantul Tajam!)`,
      `Close 8H ${bottom.confirmed_bar_utc ? toWibLabel(bottom.confirmed_bar_utc) : ''} | ${bottom.passed.join(' | ')} — Buangan panik spot masif + jualan AS mereda + serapan beli muncul!`
    );
  }

  // 16. Validated Dual-Path Topping Process Detector — 12H Close + 3-Layer HTF 60D Zone Synergy
  // Layer 1 (HTF_TOP_ZONE: >=88% of 60D High): Early Top Warning 5-17d ahead of HTF Top Radar RED
  // Separate Layer (LOCAL_BEAR_RALLY: <88% of 60D High): Local 2-14D bounce ceiling (NOT cycle top)
  const top = evaluateToppingProcess(micro, eng, bars4h);
  const topFresh = !top.confirmed_bar_utc || (
    state.last_top_12h_bar_utc !== top.confirmed_bar_utc &&
    (top.age_min == null || top.age_min <= 180)
  );
  const isLocalRallyTop = top.htf_top_context === 'LOCAL_BEAR_RALLY';
  const topSev = isLocalRallyTop ? 'HIGH' : 'CRITICAL';
  const htfCtxTag = top.htf_60d_high_usd
    ? (isLocalRallyTop
        ? `Di bawah Zona Puncak HTF (${fmtSigned(top.htf_dist_60d_high_pct, '%', 1)} dr 60D High ${fmtUsd(top.htf_60d_high_usd)})`
        : `Zona Puncak HTF (${fmtSigned(top.htf_dist_60d_high_pct, '%', 1)} dr 60D High ${fmtUsd(top.htf_60d_high_usd)})`)
    : '';
  if (topFresh && top.stage === 'CONFIRMED_PERP_US_DIV') {
    pushAlert(
      'TOP_PERP_US_DIV_CONFIRMED',
      topSev,
      isLocalRallyTop
        ? `⚠️ WASPADA ATAP PANTULAN LOKAL 12H (Bukan Puncak Siklus)`
        : `🟡 WASPADA PUNCAK DINI 12H — DIVERGENSI FUTURES vs AS (Zona Puncak HTF!)`,
      `Close 12H ${top.confirmed_bar_utc ? toWibLabel(top.confirmed_bar_utc) : ''}${htfCtxTag ? ` | ${htfCtxTag}` : ''} | ${top.passed.join(' | ')}`
    );
  } else if (topFresh && top.stage === 'CONFIRMED_SPOT_DUMP') {
    pushAlert(
      'TOP_SPOT_DUMP_CONFIRMED',
      topSev,
      isLocalRallyTop
        ? `⚠️ WASPADA ATAP PANTULAN LOKAL 12H — DISTRIBUSI SPOT`
        : `🔴 WASPADA PUNCAK DINI 12H — DISTRIBUSI SPOT MASIF (Zona Puncak HTF!)`,
      `Close 12H ${top.confirmed_bar_utc ? toWibLabel(top.confirmed_bar_utc) : ''}${htfCtxTag ? ` | ${htfCtxTag}` : ''} | ${top.passed.join(' | ')}`
    );
  }

  return alerts;
}

export function evaluateBottomingProcess(micro, eng = null, bars4h = null) {
  const tf8 = micro?.tf_bottom_8h || null;
  const src = tf8 || micro;
  const h1 = eng?.ltf_1h_hud || {};
  const livePx = src?.live_spot_usd ?? h1.close_usd ?? eng?.price_usd ?? null;

  // Causal 4H bars aligned up to closed 8H boundary when tf_bottom_8h is present
  const ref4h = (Array.isArray(bars4h) && tf8?.close_ms != null)
    ? bars4h.filter(b => (b.t + 4 * 3600000) <= tf8.close_ms)
    : bars4h;

  // Compute exact 7D (42 x 4H) and 14D (84 x 4H) range causally from ref4h (or fallback to micro.range_7d / donchian_48h)
  let hi7d = null, lo7d = null, hi14d = null;
  if (Array.isArray(ref4h) && ref4h.length >= 42) {
    const last42 = ref4h.slice(-42);
    hi7d = Math.max(...last42.map(b => b.h), livePx ?? -Infinity);
    lo7d = Math.min(...last42.map(b => b.l), livePx ?? Infinity);
    const last84 = ref4h.slice(-84);
    hi14d = Math.max(...last84.map(b => b.h), livePx ?? -Infinity);
  } else if (src?.range_7d?.hi && src?.range_7d?.lo) {
    hi7d = src.range_7d.hi;
    lo7d = src.range_7d.lo;
    hi14d = src.range_14d?.hi ?? hi7d;
  } else if (h1.donchian_48h?.hi && h1.donchian_48h?.lo) {
    hi7d = h1.donchian_48h.hi;
    lo7d = h1.donchian_48h.lo;
    hi14d = hi7d;
  }

  const dd7Pct = (livePx && hi7d) ? +(((livePx / hi7d) - 1) * 100).toFixed(2) : null;
  const dd14Pct = (livePx && hi14d) ? +(((livePx / hi14d) - 1) * 100).toFixed(2) : null;
  const pos7dPct = (livePx && hi7d && lo7d && hi7d > lo7d)
    ? +(((livePx - lo7d) / (hi7d - lo7d)) * 100).toFixed(1)
    : null;

  const inDrawdown = (dd7Pct != null && dd7Pct <= -6.0) || (dd14Pct != null && dd14Pct <= -9.0);
  const inDeepCrash = (dd7Pct != null && dd7Pct <= -9.0) || (dd14Pct != null && dd14Pct <= -12.0);
  const atLocalFloor = Boolean(inDrawdown && pos7dPct != null && pos7dPct <= 45.0);
  const atDeepFloor = Boolean(inDeepCrash && pos7dPct != null && pos7dPct <= 45.0);

  // Path A: Institutional Base Bottom (Perp Capitulation + Coinbase US Exhaustion/Buying)
  const perpFlush =
    (src?.hl_funding_8h_pct != null && src.hl_funding_8h_pct <= 0.0) ||
    (src?.hl_funding_12h_avg_8h_pct != null && src.hl_funding_12h_avg_8h_pct <= 0.001) ||
    (src?.hl_prem_bps != null && src.hl_prem_bps <= -5.0) ||
    (src?.okx_funding_8h_pct != null && src.okx_funding_8h_pct <= 0.0);

  const cbOk =
    (src?.cb_prem_bps != null && src.cb_prem_bps >= 1.0) ||
    (src?.cb_prem_min24h_bps != null && src?.cb_prem_bps != null && src.cb_prem_min24h_bps <= -4.0 && src.cb_prem_bps >= -1.0);

  const pathA = atLocalFloor && perpFlush && cbOk;

  // Path B: Panic Flush Exhaustion Bottom (Massive Spot Panic Dump + CB Relief >= +5 bps + Absorption Turn)
  const minSpot4h16h = Math.min(
    src?.bin_spot_delta_4h_min16h_btc ?? Infinity,
    src?.bin_spot_delta_4h_live_btc ?? Infinity
  );
  const hadPanicFlush = isFinite(minSpot4h16h) && minSpot4h16h <= -1500;

  const cbImproved =
    (src?.cb_prem_bps != null && src.cb_prem_bps >= 0.0) ||
    (src?.cb_prem_improve24h_bps != null && src.cb_prem_improve24h_bps >= 5.0);

  const b4 = src?.bin_4h_latest_bar;
  const bar4hGreenStrong = Boolean(
    b4 && b4.c > b4.o && (b4.h > b4.l) && ((b4.c - b4.l) / (b4.h - b4.l) >= 0.55)
  );
  const absorbTurn =
    (src?.bin_spot_delta_4h_latest_btc != null && src.bin_spot_delta_4h_latest_btc >= 100) ||
    (src?.bin_spot_delta_4h_live_btc != null && src.bin_spot_delta_4h_live_btc >= 100) ||
    (src?.binance_spot_delta_1h_btc != null && src.binance_spot_delta_1h_btc >= 150) ||
    bar4hGreenStrong;

  const pathB = atDeepFloor && hadPanicFlush && cbImproved && absorbTurn;

  const passed = [];
  const missing = [];
  if (atLocalFloor) passed.push(`Di lantai 7H (posisi ${pos7dPct}%, DD7 ${dd7Pct}%)`);
  else missing.push('Harga belum di lantai lokal 7H (<= 45%)');

  if (perpFlush) passed.push(`Leverage perp dingin (HL ${fmtSigned(src?.hl_funding_8h_pct, '%', 4)} / OKX ${fmtSigned(src?.okx_funding_8h_pct, '%', 4)} / HL Prem ${fmtSigned(src?.hl_prem_bps, ' bps', 1)})`);
  else missing.push('Funding perp belum dingin (<= 0%) & HL Prem > -5 bps');

  if (cbOk) passed.push(`Jualan AS selesai/hijau (CB ${fmtSigned(src?.cb_prem_bps, ' bps', 1)})`);
  else if (cbImproved) passed.push(`Jualan AS mereda (${fmtSigned(src?.cb_prem_improve24h_bps, ' bps', 1)} dari titik terendah 24H)`);
  else missing.push(`AS (Coinbase) masih jualan deras (${fmtSigned(src?.cb_prem_bps, ' bps', 1)})`);

  if (hadPanicFlush) passed.push(`Ada kapitulasi panik spot (${Math.round(minSpot4h16h)} BTC eq)`);
  if (absorbTurn) passed.push('Ada serapan/stabilisasi spot');

  let stage = 'IDLE_NOT_AT_FLOOR';
  if (pathA) stage = 'CONFIRMED_INSTITUTIONAL';
  else if (pathB) stage = 'CONFIRMED_PANIC_BOUNCE';
  else if (atLocalFloor && (perpFlush || cbOk || cbImproved || hadPanicFlush)) stage = 'STAGE_2_BUILDING';
  else if (atLocalFloor) stage = 'STAGE_1_FALLING_KNIFE';

  return {
    timeframe: tf8 ? '8H' : '4H',
    confirmed_bar_utc: tf8?.close_utc ?? null,
    next_close_utc: tf8?.next_close_utc ?? null,
    age_min: tf8?.age_min ?? null,
    eval_price_usd: livePx,
    stage,
    path_a_institutional: pathA,
    path_b_panic_exhausted: pathB,
    at_local_floor: atLocalFloor,
    dd7_pct: dd7Pct,
    dd14_pct: dd14Pct,
    pos7d_pct: pos7dPct,
    checks: {
      at_local_floor: atLocalFloor,
      at_deep_floor: atDeepFloor,
      perp_flush: perpFlush,
      cb_ok: cbOk,
      had_panic_flush: hadPanicFlush,
      cb_improved: cbImproved,
      absorb_turn: absorbTurn,
    },
    passed,
    missing,
  };
}

export function evaluateToppingProcess(micro, eng = null, bars4h = null) {
  const tf12 = micro?.tf_top_12h || null;
  const src = tf12 || micro;
  const h1 = eng?.ltf_1h_hud || {};
  const livePx = src?.live_spot_usd ?? h1.close_usd ?? eng?.price_usd ?? null;

  // Causal 4H bars aligned up to closed 12H boundary when tf_top_12h is present
  const ref4h = (Array.isArray(bars4h) && tf12?.close_ms != null)
    ? bars4h.filter(b => (b.t + 4 * 3600000) <= tf12.close_ms)
    : bars4h;

  // Compute exact 7D (42 x 4H), 14D (84 x 4H), and HTF 60D High Zone (>=88% of 60D daily close high, matching btc_master_engine.mjs)
  let hi7d = null, lo7d = null, lo14d = null, hi60d = null;
  if (Array.isArray(ref4h) && ref4h.length >= 42) {
    const last42 = ref4h.slice(-42);
    hi7d = Math.max(...last42.map(b => b.h), livePx ?? -Infinity);
    lo7d = Math.min(...last42.map(b => b.l), livePx ?? Infinity);
    const last84 = ref4h.slice(-84);
    lo14d = Math.min(...last84.map(b => b.l), livePx ?? Infinity);
    // Exact daily 00:00Z closes over past 60 days (parity with btc_master_engine.mjs top_distribution_radar)
    const dailyCloses = ref4h
      .filter(b => ((b.t + 4 * 3600000) % 86400000) === 0)
      .slice(-60)
      .map(b => b.c);
    if (dailyCloses.length >= 20) {
      hi60d = Math.max(...dailyCloses, livePx ?? -Infinity);
    } else {
      const last360 = ref4h.slice(-360);
      hi60d = Math.max(...last360.map(b => b.c), livePx ?? -Infinity);
    }
  } else if (src?.range_7d?.hi && src?.range_7d?.lo) {
    hi7d = src.range_7d.hi;
    lo7d = src.range_7d.lo;
    lo14d = src.range_14d?.lo ?? lo7d;
  } else if (h1.donchian_48h?.hi && h1.donchian_48h?.lo) {
    hi7d = h1.donchian_48h.hi;
    lo7d = h1.donchian_48h.lo;
    lo14d = lo7d;
  }

  const htfDist60dPct = (livePx && hi60d && hi60d > 0) ? +(((livePx / hi60d) - 1) * 100).toFixed(1) : null;
  const htfInTopZone = Boolean(livePx && hi60d && hi60d > 0 && livePx >= hi60d * 0.88);
  const htfTopContext = hi60d == null ? 'UNKNOWN' : (htfInTopZone ? 'HTF_TOP_ZONE' : 'LOCAL_BEAR_RALLY');

  const run7Pct = (livePx && lo7d) ? +(((livePx / lo7d) - 1) * 100).toFixed(2) : null;
  const run14Pct = (livePx && lo14d) ? +(((livePx / lo14d) - 1) * 100).toFixed(2) : null;
  const pos7dPct = (livePx && hi7d && lo7d && hi7d > lo7d)
    ? +(((livePx - lo7d) / (hi7d - lo7d)) * 100).toFixed(1)
    : null;

  // Strict Local Ceiling Gates (symmetric to atLocalFloor <= 45%: prevents firing at crash floors!)
  const inRally = (run7Pct != null && run7Pct >= 4.0) || (run14Pct != null && run14Pct >= 6.0);
  const inStrongRally = (run7Pct != null && run7Pct >= 6.0) || (run14Pct != null && run14Pct >= 9.0);
  const atLocalCeiling = Boolean(inRally && pos7dPct != null && pos7dPct >= 55.0);
  const atStrongCeiling = Boolean(inStrongRally && pos7dPct != null && pos7dPct >= 55.0);

  // Path A: Perp-vs-US Divergence Top (Hot Funding + Coinbase <= 0 + HL Prem - CB Prem >= +9.0 bps at Ceiling)
  const fundingHot =
    (src?.hl_funding_8h_pct != null && src.hl_funding_8h_pct >= 0.009) ||
    (src?.okx_funding_8h_pct != null && src.okx_funding_8h_pct >= 0.009);
  const cbNotChasing = src?.cb_prem_bps != null && src.cb_prem_bps <= 0.0;
  const spreadBps = src?.hl_cb_spread_bps ?? (
    (src?.hl_prem_bps != null && src?.cb_prem_bps != null)
      ? +(src.hl_prem_bps - src.cb_prem_bps).toFixed(1)
      : null
  );
  const spreadExtreme = spreadBps != null && spreadBps >= 9.0;
  const pathA = atLocalCeiling && fundingHot && cbNotChasing && spreadExtreme;

  // Path B: Heavy Spot Distribution Dump at Ceiling (scaled 12H Spot Delta <= -850 BTC eq + CB <= 0 or CB 24H drop <= -5 bps)
  const minSpot4hNow = Math.min(
    src?.bin_spot_delta_4h_latest_btc ?? Infinity,
    src?.bin_spot_delta_4h_live_btc ?? Infinity
  );
  const spotDumpHeavy = isFinite(minSpot4hNow) && minSpot4hNow <= -850;
  const cbWeakOrRollover =
    (src?.cb_prem_bps != null && src.cb_prem_bps <= 0.0) ||
    (src?.cb_prem_drop24h_bps != null && src.cb_prem_drop24h_bps <= -5.0);
  const pathB = atStrongCeiling && spotDumpHeavy && cbWeakOrRollover;

  const passed = [];
  const missing = [];
  if (atLocalCeiling) passed.push(`Di atap 7H (posisi ${pos7dPct}%, naik ${run7Pct}%)`);
  else missing.push('Harga belum di atap lokal 7H (>= 55%)');

  if (fundingHot) passed.push(`Funding futures panas (HL ${fmtSigned(src?.hl_funding_8h_pct, '%', 4)} / OKX ${fmtSigned(src?.okx_funding_8h_pct, '%', 4)})`);
  else missing.push('Funding futures belum panas (>= +0.009%)');

  if (spreadExtreme && cbNotChasing) passed.push(`Divergensi futures vs AS melebar (+${spreadBps} bps, CB ${fmtSigned(src?.cb_prem_bps, ' bps', 1)})`);
  else if (cbWeakOrRollover) passed.push(`Dukungan AS melemah (CB ${fmtSigned(src?.cb_prem_bps, ' bps', 1)}, drop 24H ${fmtSigned(src?.cb_prem_drop24h_bps, ' bps', 1)})`);
  else missing.push(`Belum ada divergensi jualan AS (spread ${spreadBps != null ? fmtSigned(spreadBps, ' bps', 1) : 'n/a'})`);

  if (spotDumpHeavy) passed.push(`Distribusi spot 12H masif (${Math.round(minSpot4hNow)} BTC eq)`);

  let stage = 'IDLE_NOT_AT_CEILING';
  if (pathA) stage = 'CONFIRMED_PERP_US_DIV';
  else if (pathB) stage = 'CONFIRMED_SPOT_DUMP';
  else if (atLocalCeiling && (spreadExtreme || spotDumpHeavy || (fundingHot && cbNotChasing))) stage = 'STAGE_2_BUILDING';
  else if (atLocalCeiling) stage = 'STAGE_1_RALLY_HEALTHY';

  return {
    timeframe: tf12 ? '12H' : '4H',
    confirmed_bar_utc: tf12?.close_utc ?? null,
    next_close_utc: tf12?.next_close_utc ?? null,
    age_min: tf12?.age_min ?? null,
    eval_price_usd: livePx,
    htf_60d_high_usd: hi60d != null ? Math.round(hi60d) : null,
    htf_dist_60d_high_pct: htfDist60dPct,
    htf_in_top_zone: htfInTopZone,
    htf_top_context: htfTopContext,
    stage,
    path_a_perp_us_div: pathA,
    path_b_spot_dump: pathB,
    at_local_ceiling: atLocalCeiling,
    run7_pct: run7Pct,
    run14_pct: run14Pct,
    pos7d_pct: pos7dPct,
    hl_cb_spread_bps: spreadBps,
    checks: {
      at_local_ceiling: atLocalCeiling,
      at_strong_ceiling: atStrongCeiling,
      htf_in_top_zone: htfInTopZone,
      funding_hot: fundingHot,
      cb_not_chasing: cbNotChasing,
      spread_extreme: spreadExtreme,
      spot_dump_heavy: spotDumpHeavy,
      cb_weak_or_rollover: cbWeakOrRollover,
    },
    passed,
    missing,
  };
}

export function evaluatePumpSignal(micro, eng = null) {
  const passed = [];
  const pending = [];
  const h1 = eng?.ltf_1h_hud || {};
  const m30 = eng?.ltf_30m_hud || {};
  const bars1h = Array.isArray(micro?.closed_1h_bars) ? micro.closed_1h_bars : [];
  const curr1h = bars1h.length >= 1 ? bars1h[bars1h.length - 1] : null;
  const live1h = micro?.live_1h_bar || null;
  const livePx = micro?.live_spot_usd ?? live1h?.c ?? curr1h?.c ?? h1.close_usd ?? null;

  // #1 Mandatory Fresh Price Surge / Breakout (prevents false alarms during slow sideways chop)
  const closedRetPct = (curr1h?.o && curr1h?.c) ? ((curr1h.c - curr1h.o) / curr1h.o) * 100 : null;
  const liveRetPct = (live1h?.o && livePx) ? ((livePx - live1h.o) / live1h.o) * 100 : null;
  const jumpVsPrevPct = (curr1h?.c && livePx) ? ((livePx - curr1h.c) / curr1h.c) * 100 : null;
  const broke30mSt = Boolean(
    (m30.supertrend_10_3_dir === 'DOWN' && m30.supertrend_line_usd != null && livePx != null && livePx > m30.supertrend_line_usd) ||
    (m30.supertrend_flipped_this_bar && m30.supertrend_10_3_dir === 'UP')
  );
  const flipped1hUp = Boolean(h1.supertrend_flipped_this_bar && h1.supertrend_10_3_dir === 'UP');
  const priceSurge =
    (closedRetPct != null && closedRetPct >= 1.1) ||
    (liveRetPct != null && liveRetPct >= 1.1) ||
    (jumpVsPrevPct != null && jumpVsPrevPct >= 1.3) ||
    broke30mSt ||
    flipped1hUp;
  if (priceSurge) {
    const bestPct = Math.max(closedRetPct ?? -99, liveRetPct ?? -99, jumpVsPrevPct ?? -99);
    passed.push(`Harga melonjak/breakout (${bestPct > 0 ? `+${bestPct.toFixed(1)}%` : 'tembus batas jangka pendek'})`);
  } else {
    pending.push('Lonjakan >= +1.1% atau tembus batas 30m/1H');
  }

  // #2 Real Spot Buying Surge on Binance (closed or live 1H)
  const bestSpotDelta = Math.max(
    micro?.binance_spot_delta_1h_btc ?? -Infinity,
    micro?.binance_spot_delta_live_1h_btc ?? -Infinity
  );
  const spotBuying = isFinite(bestSpotDelta) && bestSpotDelta >= 180;
  if (spotBuying) {
    passed.push(`Spot Binance beli deras (+${Math.round(bestSpotDelta)} BTC)`);
  } else {
    pending.push('Spot Binance >= +180 BTC');
  }

  // #3 Futures Taker Buy Dominance on OKX (>= 1.25x sells)
  const futuresTakerBuy =
    micro?.okx_taker_1h_buy_m != null &&
    micro?.okx_taker_1h_sell_m != null &&
    micro.okx_taker_1h_sell_m > 0 &&
    micro.okx_taker_1h_buy_m >= micro.okx_taker_1h_sell_m * 1.25;
  if (futuresTakerBuy) {
    passed.push(`Taker beli futures agresif (${micro.okx_taker_1h_buy_m}M vs ${micro.okx_taker_1h_sell_m}M)`);
  } else {
    pending.push('Taker beli OKX >= 1.25x jual');
  }

  // #4 US Spot Buyer Support (Coinbase Premium neutral/green >= 0 bps)
  const usBuyerIn = micro?.cb_prem_bps != null && micro.cb_prem_bps >= 0.0;
  if (usBuyerIn) {
    passed.push(`Pembeli AS (Coinbase) hijau (${fmtSigned(micro.cb_prem_bps, ' bps', 1)})`);
  } else {
    pending.push(`CB Prem >= 0 bps (kini ${fmtSigned(micro?.cb_prem_bps, ' bps', 1)})`);
  }

  // #5 Whale Support Across Exchanges (OKX or Gate.io net long)
  const whaleBuying =
    (micro?.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h >= 0.99) ||
    (micro?.gate_top_pos_ls_1h != null && micro.gate_top_pos_ls_1h >= 1.03 && (micro?.okx_top_pos_ls_1h == null || micro.okx_top_pos_ls_1h >= 0.95));
  if (whaleBuying) {
    passed.push(`Whale ikut beli (OKX ${micro?.okx_top_pos_ls_1h ?? 'n/a'} / Gate ${micro?.gate_top_pos_ls_1h ?? 'n/a'})`);
  } else {
    pending.push('Whale berbalik net long');
  }

  // #6 Short Squeeze Fuel (Short liquidations swept or negative funding)
  const squeezeFuel =
    (micro?.gate_short_liq_12h_usd_m != null && micro.gate_short_liq_12h_usd_m >= 1.5) ||
    (micro?.hl_funding_8h_pct != null && micro.hl_funding_8h_pct <= -0.005) ||
    (micro?.okx_funding_8h_pct != null && micro.okx_funding_8h_pct <= 0);
  if (squeezeFuel) {
    passed.push('Ada dorongan short squeeze');
  } else {
    pending.push('Likuidasi short / funding negatif');
  }

  const score = passed.length;
  const bigMoneyIn = usBuyerIn || whaleBuying;
  const flowBuying = spotBuying || futuresTakerBuy;
  const status = (priceSurge && bigMoneyIn && score >= 4)
    ? 'CONFIRMED'
    : (priceSurge && flowBuying && score >= 3)
      ? 'EARLY'
      : 'NOT_YET';

  return {
    status,
    score,
    max_score: 6,
    big_money_in: bigMoneyIn,
    checks: {
      price_surge: priceSurge,
      spot_buying: spotBuying,
      futures_taker_buy: futuresTakerBuy,
      us_buyer_in: usBuyerIn,
      whale_buying: whaleBuying,
      squeeze_fuel: squeezeFuel,
    },
    passed,
    pending,
  };
}

export function evaluateLongWashout(micro) {
  const passed = [];
  const pending = [];

  // #1 Retail Capitulation (OKX + Gate.io cross-check)
  const retailClean =
    (micro.okx_ls_1h != null && micro.okx_ls_1h <= 1.75) ||
    (micro.gate_acc_ls_1h != null && micro.gate_acc_ls_1h <= 1.35 && micro.okx_ls_1h != null && micro.okx_ls_1h <= 1.90);
  if (retailClean) {
    passed.push(`Ritel bersih (OKX ${micro.okx_ls_1h ?? 'n/a'}${micro.gate_acc_ls_1h != null ? ` / Gate ${micro.gate_acc_ls_1h}` : ''})`);
  } else {
    pending.push(`OKX L/S <= 1.75 (kini ${micro.okx_ls_1h ?? 'n/a'})`);
  }

  // #2 Global Funding Flushed (OKX <= 0 AND at least one of Hyperliquid/Bitget <= 0)
  const okxFundNeg = micro.okx_funding_8h_pct != null && micro.okx_funding_8h_pct <= 0;
  const peerFundNeg =
    (micro.hl_funding_8h_pct != null && micro.hl_funding_8h_pct <= 0) ||
    (micro.bitget_funding_8h_pct != null && micro.bitget_funding_8h_pct <= 0) ||
    (micro.hl_funding_8h_pct == null && micro.bitget_funding_8h_pct == null);
  const fundingClean = okxFundNeg && peerFundNeg;
  if (fundingClean) {
    passed.push(`Funding dingin (OKX ${fmtSigned(micro.okx_funding_8h_pct, '%', 4)} / HL ${fmtSigned(micro.hl_funding_8h_pct, '%', 4)})`);
  } else {
    pending.push(`Funding <= 0% (OKX ${fmtSigned(micro.okx_funding_8h_pct, '%', 4)})`);
  }

  // #3 Leveraged OI Flush / Liquidation Sweep
  const oiFlushed =
    (micro.okx_oi_24h_chg_pct != null && micro.okx_oi_24h_chg_pct <= -5.0) ||
    (micro.gate_long_liq_12h_usd_m != null && micro.gate_long_liq_12h_usd_m >= 10.0);
  if (oiFlushed) {
    passed.push(`Cuci leverage (OI 24H ${fmtSigned(micro.okx_oi_24h_chg_pct, '%', 1)} / Gate Liq $${micro.gate_long_liq_12h_usd_m ?? 'n/a'}M)`);
  } else {
    pending.push(`OI flush <= -5% / Liq >= $10M`);
  }

  // #4 Whale Stop Shorting / Flip Long (OKX + Gate.io Top Trader Positions)
  const whaleReady =
    (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h >= 0.98) ||
    (micro.gate_top_pos_ls_1h != null && micro.gate_top_pos_ls_1h >= 1.03 && (micro.okx_top_pos_ls_1h == null || micro.okx_top_pos_ls_1h >= 0.95));
  if (whaleReady) {
    passed.push(`Whale mereda/long (OKX ${micro.okx_top_pos_ls_1h ?? 'n/a'} / Gate ${micro.gate_top_pos_ls_1h ?? 'n/a'})`);
  } else {
    pending.push(`Whale TopPos >= 0.98 (OKX ${micro.okx_top_pos_ls_1h ?? 'n/a'})`);
  }

  // #5 US Spot Selling Exhausted (Coinbase Premium >= -1 bps)
  const cbReady = micro.cb_prem_bps != null && micro.cb_prem_bps >= -1.0;
  if (cbReady) {
    passed.push(`CB Prem netral/hijau (${fmtSigned(micro.cb_prem_bps, ' bps', 1)})`);
  } else {
    pending.push(`CB Prem >= -1 bps (kini ${fmtSigned(micro.cb_prem_bps, ' bps', 1)})`);
  }

  // #6 Spot Absorption or Options Skew Calm
  const spotOrSkewReady =
    (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc >= 150) ||
    (micro.deribit_otm_skew_pts != null && micro.deribit_otm_skew_pts <= 15.0);
  if (spotOrSkewReady) {
    passed.push(`Serapan/Opsi reda (SpotΔ ${fmtSigned(micro.binance_spot_delta_1h_btc, ' BTC', 0)} / Skew ${micro.deribit_otm_skew_pts ?? 'n/a'})`);
  } else {
    pending.push(`SpotΔ >= +150 / Skew <= 15`);
  }

  const score = passed.length;
  const coreClean = retailClean || fundingClean;
  const status = (score >= 4 && coreClean)
    ? 'COMPLETE'
    : (score === 3 && coreClean)
      ? 'EARLY'
      : 'NOT_YET';

  return {
    score,
    max_score: 6,
    core_clean: coreClean,
    status,
    checks: {
      retail_clean: retailClean,
      funding_clean: fundingClean,
      oi_flushed: oiFlushed,
      whale_ready: whaleReady,
      cb_ready: cbReady,
      spot_or_skew_ready: spotOrSkewReady,
    },
    passed,
    pending,
  };
}

export function evaluateShortWashout(micro, eng = null) {
  const passed = [];
  const pending = [];

  // Mandatory upward bounce / squeeze context gate so downtrend crashes NEVER false-trigger "Cuci Short Selesai"
  const h1Dir = eng?.ltf_1h_hud?.supertrend_10_3_dir ?? null;
  const m30Dir = eng?.ltf_30m_hud?.supertrend_10_3_dir ?? null;
  const rangePos24h = eng?.ltf_1h_hud?.donchian_24h?.posInRangePct ?? eng?.microstructure_range?.range_24h_pos_pct ?? null;
  const upContext = h1Dir === 'UP' || m30Dir === 'UP' || (rangePos24h != null && rangePos24h >= 55);
  const shortLiqSwept = micro.gate_short_liq_12h_usd_m != null && micro.gate_short_liq_12h_usd_m >= 1.5;
  const hadShortFlushMove = upContext && shortLiqSwept;

  // #1 Shorts washed / crowd back FOMO long
  const crowdBackLong =
    (micro.okx_ls_1h != null && micro.okx_ls_1h >= 2.00) ||
    (micro.gate_acc_ls_1h != null && micro.gate_acc_ls_1h >= 1.50 && micro.okx_ls_1h != null && micro.okx_ls_1h >= 1.85);
  if (crowdBackLong) {
    passed.push(`Ritel balik penuh long (OKX ${micro.okx_ls_1h ?? 'n/a'})`);
  } else {
    pending.push(`OKX L/S >= 2.00 (kini ${micro.okx_ls_1h ?? 'n/a'})`);
  }

  // #2 Global funding flipped positive (short-squeeze fuel gone)
  const okxFundPos = micro.okx_funding_8h_pct != null && micro.okx_funding_8h_pct >= 0.002;
  const peerFundPos =
    (micro.hl_funding_8h_pct != null && micro.hl_funding_8h_pct >= 0.002) ||
    (micro.bitget_funding_8h_pct != null && micro.bitget_funding_8h_pct >= 0.002) ||
    (micro.hl_funding_8h_pct == null && micro.bitget_funding_8h_pct == null);
  const fundingFlippedPos = okxFundPos && peerFundPos;
  if (fundingFlippedPos) {
    passed.push(`Funding balik positif (OKX ${fmtSigned(micro.okx_funding_8h_pct, '%', 4)})`);
  } else {
    pending.push(`Funding >= +0.002%`);
  }

  // #3 Real short liquidations swept on Gate.io (>= $1.5M in 12H)
  if (shortLiqSwept) {
    passed.push(`Likuidasi short 12H $${micro.gate_short_liq_12h_usd_m}M`);
  } else {
    pending.push(`Short Liq 12H >= $1.5M (kini $${micro.gate_short_liq_12h_usd_m ?? 'n/a'}M)`);
  }

  // #4 Whales capping the bounce (staying/reloading net short)
  const whaleCapping =
    (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h <= 0.94) ||
    (micro.gate_top_pos_ls_1h != null && micro.gate_top_pos_ls_1h <= 0.96);
  if (whaleCapping) {
    passed.push(`Whale tetap net short (OKX ${micro.okx_top_pos_ls_1h ?? 'n/a'} / Gate ${micro.gate_top_pos_ls_1h ?? 'n/a'})`);
  } else {
    pending.push(`Whale net short di atap`);
  }

  // #5 US spot not chasing the bounce (Coinbase Premium remains red)
  const cbNotChasing = micro.cb_prem_bps != null && micro.cb_prem_bps <= -2.0;
  if (cbNotChasing) {
    passed.push(`AS tidak mengejar (CB Prem ${fmtSigned(micro.cb_prem_bps, ' bps', 1)})`);
  } else {
    pending.push(`CB Prem <= -2 bps`);
  }

  // #6 Spot distribution into bounce or elevated options put skew
  const spotDistOrSkew =
    (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc <= -100) ||
    (micro.deribit_otm_skew_pts != null && micro.deribit_otm_skew_pts >= 18.0);
  if (spotDistOrSkew) {
    passed.push(`Distribusi spot/opsi tinggi (SpotΔ ${fmtSigned(micro.binance_spot_delta_1h_btc, ' BTC', 0)} / Skew ${micro.deribit_otm_skew_pts ?? 'n/a'})`);
  } else {
    pending.push(`Spot jual / Skew >= 18`);
  }

  // Early "Short Squeeze Building" detection (crowded shorting + bottom absorption)
  const squeezeClues = [];
  const globalNegFund =
    (micro.okx_funding_8h_pct != null && micro.okx_funding_8h_pct <= -0.005) &&
    ((micro.hl_funding_8h_pct != null && micro.hl_funding_8h_pct <= -0.005) ||
     (micro.bitget_funding_8h_pct != null && micro.bitget_funding_8h_pct <= -0.003));
  const crowdedShorts =
    (micro.okx_ls_1h != null && micro.okx_ls_1h <= 1.60) ||
    (micro.gate_acc_ls_1h != null && micro.gate_acc_ls_1h <= 1.25) ||
    (micro.hl_basis_usd != null && micro.hl_basis_usd <= -35);
  const bounceTrigger =
    (micro.cb_prem_bps != null && micro.cb_prem_bps >= -1.0) ||
    (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc >= 150) ||
    (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h >= 0.98) ||
    (micro.gate_top_pos_ls_1h != null && micro.gate_top_pos_ls_1h >= 1.03);
  if (globalNegFund) squeezeClues.push(`Funding negatif serempak`);
  if (crowdedShorts) squeezeClues.push(`Short padat`);
  if (bounceTrigger) squeezeClues.push(`Mulai ada serapan beli`);
  const squeezeRisk = globalNegFund && crowdedShorts && bounceTrigger;

  const score = passed.length;
  const coreClean = crowdBackLong || fundingFlippedPos;
  const status = (hadShortFlushMove && coreClean && score >= 4)
    ? 'COMPLETE'
    : (hadShortFlushMove && coreClean && score === 3)
      ? 'EARLY'
      : squeezeRisk
        ? 'SQUEEZE_RISK'
        : 'NOT_YET';

  return {
    score,
    max_score: 6,
    up_context: upContext,
    had_short_flush_move: hadShortFlushMove,
    squeeze_risk: squeezeRisk,
    status,
    checks: {
      crowd_back_long: crowdBackLong,
      funding_flipped_pos: fundingFlippedPos,
      short_liq_swept: shortLiqSwept,
      whale_capping: whaleCapping,
      cb_not_chasing: cbNotChasing,
      spot_dist_or_skew: spotDistOrSkew,
    },
    passed,
    pending,
    squeeze_clues: squeezeClues,
  };
}

function toWibShort(isoOrMs) {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!isFinite(ms)) return String(isoOrMs);
  const d = new Date(ms + 7 * 3600 * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const day = d.getUTCDate();
  const mon = months[d.getUTCMonth()];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${day} ${mon}, ${hh}:${mm} WIB`;
}

function fmtK(px) {
  if (px == null || !isFinite(px)) return 'n/a';
  return '$' + (Math.round(px / 100) / 10).toFixed(1).replace('.', ',') + 'k';
}

export function computeSupportResistance({ eng, micro }) {
  const h1 = eng.ltf_1h_hud || {};
  const m30 = eng.ltf_30m_hud || {};
  const h4 = eng.htf_4h_anchor || {};
  const h48 = eng.calibrated_probability_hud?.horizons?.h48 || {};
  const livePx = micro?.live_spot_usd ?? eng.price_usd ?? h1.close_usd;
  if (!livePx || !isFinite(livePx)) {
    return { s1_label: 'area support bawah', s2_label: null, r1_label: 'area resisten atas', r2_label: null, support_line: 'area support bawah', resistance_line: 'area resisten atas' };
  }

  const step = livePx >= 80000 ? 1000 : 500;
  const bidWalls = Array.isArray(micro?.bid_walls) ? micro.bid_walls : [];
  const askWalls = Array.isArray(micro?.ask_walls) ? micro.ask_walls : [];
  const fmtWall = (w) => `${fmtK(w.lo)}–${fmtK(w.hi)}`;

  // Structural candidates (strictly numeric, finite)
  const structSupports = [
    h1.supertrend_10_3_dir === 'UP' ? h1.supertrend_line_usd : null,
    h4.supertrend_dir === 'UP' ? h4.supertrend_line_usd : null,
    h1.ema50_usd,
    h1.ema200_usd,
    h4.ema50_usd,
    h1.donchian_24h?.lo,
    h1.donchian_48h?.lo,
    h48.cone_1sd_usd?.low,
    h48.pullback_quantiles_usd?.p75,
  ].filter(v => v != null && isFinite(v));

  const structResists = [
    h1.supertrend_10_3_dir === 'DOWN' ? h1.supertrend_line_usd : null,
    m30.supertrend_10_3_dir === 'DOWN' ? m30.supertrend_line_usd : null,
    h4.supertrend_dir === 'DOWN' ? h4.supertrend_line_usd : null,
    h1.ema50_usd,
    h1.ema200_usd,
    h4.ema50_usd,
    h1.donchian_24h?.lo, // broken 24H low flips into resistance
    h1.donchian_24h?.hi,
    h1.donchian_48h?.hi,
    h48.cone_1sd_usd?.high,
    h48.upside_quantiles_usd?.p75,
  ].filter(v => v != null && isFinite(v));

  // ---- SUPPORT S1 (nearest: 0.3% - 4.0% below livePx) ----
  let s1Label = null, s1Lo = null;
  const nearBidWalls = bidWalls.filter(w => w.hi <= livePx * 0.998 && w.lo >= livePx * 0.960 && w.btc >= 120);
  if (nearBidWalls.length) {
    const best = nearBidWalls.reduce((a, b) => (b.btc > a.btc ? b : a));
    s1Label = fmtWall(best);
    s1Lo = best.lo;
  } else {
    const cands = structSupports.filter(v => v <= livePx * 0.994 && v >= livePx * 0.955).sort((a, b) => b - a);
    if (cands.length) {
      s1Lo = cands[0];
      s1Label = fmtK(s1Lo);
    } else {
      s1Lo = Math.floor((livePx * 0.985) / step) * step;
      s1Label = fmtK(s1Lo);
    }
  }

  // ---- SUPPORT S2 (major floor below S1: 2% - 12% below S1) ----
  let s2Label = null, s2Lo = null;
  const midBidWalls = bidWalls.filter(w => w.hi <= s1Lo * 0.980 && w.lo >= s1Lo * 0.925 && w.btc >= 180);
  const deepBidWalls = bidWalls.filter(w => w.hi <= s1Lo * 0.980 && w.lo >= livePx * 0.85 && w.btc >= 120);
  if (midBidWalls.length) {
    const best = midBidWalls.reduce((a, b) => (b.btc > a.btc ? b : a));
    s2Label = fmtWall(best);
    s2Lo = best.lo;
  } else if (deepBidWalls.length) {
    const best = deepBidWalls.reduce((a, b) => (b.btc > a.btc ? b : a));
    s2Label = fmtWall(best);
    s2Lo = best.lo;
  } else {
    const cands = structSupports.filter(v => v <= s1Lo * 0.978 && v >= livePx * 0.86).sort((a, b) => b - a);
    if (cands.length) {
      s2Lo = cands[0];
      s2Label = fmtK(s2Lo);
    } else {
      s2Lo = Math.floor((s1Lo * 0.955) / step) * step;
      s2Label = fmtK(s2Lo);
    }
  }

  // ---- RESISTANCE R1 (nearest: 0.6% - 4.0% above livePx) ----
  let r1Label = null, r1Hi = null;
  const nearAskWalls = askWalls.filter(w => w.lo >= livePx * 1.003 && w.lo <= livePx * 1.038 && w.btc >= 120);
  if (nearAskWalls.length) {
    const best = nearAskWalls.reduce((a, b) => (b.btc > a.btc ? b : a));
    r1Label = fmtWall(best);
    r1Hi = best.hi;
  } else {
    const cands = structResists.filter(v => v >= livePx * 1.006 && v <= livePx * 1.045).sort((a, b) => a - b);
    if (cands.length) {
      r1Hi = cands[0];
      r1Label = fmtK(r1Hi);
    } else {
      r1Hi = Math.ceil((livePx * 1.020) / step) * step;
      r1Label = fmtK(r1Hi);
    }
  }

  // ---- RESISTANCE R2 (major ceiling above R1: >= 2% above R1, within +12%) ----
  let r2Label = null, r2Hi = null;
  // Prefer major trend barriers (4H ST/EMA50, 1H ST/EMA200, 48H high) if available cleanly above R1, else ask walls
  const majorStructAbove = [
    h4.supertrend_dir === 'DOWN' ? h4.supertrend_line_usd : null,
    h4.ema50_usd,
    h1.supertrend_10_3_dir === 'DOWN' ? h1.supertrend_line_usd : null,
    h1.donchian_48h?.hi,
    h48.upside_quantiles_usd?.p75,
  ].filter(v => v != null && isFinite(v) && v >= r1Hi * 1.018 && v <= livePx * 1.12).sort((a, b) => a - b);

  const farAskWalls = askWalls.filter(w => w.lo >= r1Hi * 1.018 && w.hi <= livePx * 1.12 && w.btc >= 80);
  if (majorStructAbove.length) {
    r2Hi = majorStructAbove[0];
    r2Label = fmtK(r2Hi);
  } else if (farAskWalls.length) {
    const best = farAskWalls.reduce((a, b) => (b.btc > a.btc ? b : a));
    r2Label = fmtWall(best);
    r2Hi = best.hi;
  } else {
    r2Hi = Math.ceil((r1Hi * 1.040) / step) * step;
    r2Label = fmtK(r2Hi);
  }

  return {
    s1_usd: s1Lo,
    s2_usd: s2Lo,
    r1_usd: r1Hi,
    r2_usd: r2Hi,
    s1_label: s1Label,
    s2_label: s2Label,
    r1_label: r1Label,
    r2_label: r2Label,
    support_hint: s2Label ? `${s1Label} lalu ${s2Label}` : s1Label,
    support_line: s2Label ? `<b>${s1Label}</b> • Kuat: <b>${s2Label}</b>` : `<b>${s1Label}</b>`,
    resistance_line: r2Label ? `<b>${r1Label}</b> • Kuat: <b>${r2Label}</b>` : `<b>${r1Label}</b>`,
  };
}

function nearestSupportHint(px, h1StLine = null) {
  if (px == null || !isFinite(px)) return 'area support di bawahnya';
  if (px > 51500) {
    return (h1StLine != null && h1StLine < px)
      ? `sekitar ${fmtUsd(h1StLine)} lalu area $50,0k`
      : 'area psikologis $50,0k';
  }
  if (px > 48500) return '$48,0k lalu $46,0k';
  if (px > 46000) return '$45,8k lalu $45,0k';
  if (px > 44300) return '$44,0k lalu jaring besar $42,0k–$42,5k';
  if (px > 42600) return 'jaring besar $42,0k–$42,5k lalu benteng $40,0k–$40,8k';
  if (px > 41000) return 'area bottom $40,8k dan benteng kuat $40,0k';
  return 'benteng utama $40,0k (rawan jika jebol di bawahnya)';
}

function summarizeEventsPlain(alerts, top = null) {
  if (!alerts.length) {
    return 'Belum ada perubahan besar atau pemicu baru pada penutupan jam ini.';
  }
  const sentences = [];
  const keys = new Set(alerts.map(a => a.key));

  // 1. Validated 4H Main Core Signal (Highest Priority)
  if (keys.has('E1B_4H_ENTRY_LONG')) {
    sentences.push('Sinyal utama tren besar 4H resmi menyala HIJAU — tren naik sudah terkonfirmasi rapi.');
  } else if (keys.has('E1B_4H_EXIT_CASH')) {
    sentences.push('Sinyal utama tren besar 4H resmi keluar balik ke CASH — struktur naik sudah patah.');
  }

  // 2. Early Risk Protection Warning while 4H Core is active
  if (keys.has('RISK_SHIELD_WARNING')) {
    sentences.push('Peringatan dini pelindung risiko menyala — tren besar 4H masih hijau, tetapi gerak jangka pendek mulai patah lebih dulu.');
  }

  // 2a. Validated Dual-Path Bottoming & Topping Process Signals (Highest Reversal Priority)
  if (keys.has('BOTTOM_INSTITUTIONAL_CONFIRMED')) {
    sentences.push('Clue proses bottoming 8H AKUMULASI INSTITUSI terkonfirmasi di lantai 7 hari — leverage sudah dingin dan jualan AS (Coinbase) berhenti atau balik masuk.');
  } else if (keys.has('BOTTOM_PANIC_EXHAUSTED')) {
    sentences.push('Clue proses bottoming 8H KAPITULASI PANIK terkonfirmasi — baru terjadi buangan panik spot masif, jualan AS mulai mereda tajam, dan muncul serapan beli penahan.');
  }
  const isLocalTop = top?.htf_top_context === 'LOCAL_BEAR_RALLY';
  if (keys.has('TOP_PERP_US_DIV_CONFIRMED')) {
    sentences.push(isLocalTop
      ? 'Peringatan ATAP PANTULAN LOKAL 12H (bukan puncak siklus — masih di bawah zona puncak 60 hari HTF): futures mulai panas sementara pembeli AS (Coinbase) tidak ikut mengejar.'
      : 'Peringatan DINI PUNCAK 12H di Zona Puncak 60 Hari HTF — trader futures panas mengejar naik, sementara pembeli AS (Coinbase) tidak ikut / mulai buang barang (lebih awal sebelum HTF Top Radar MERAH).');
  } else if (keys.has('TOP_SPOT_DUMP_CONFIRMED')) {
    sentences.push(isLocalTop
      ? 'Peringatan ATAP PANTULAN LOKAL 12H (bukan puncak siklus — masih di bawah zona puncak 60 hari HTF): muncul distribusi spot besar disertai pelemahan AS.'
      : 'Peringatan DINI PUNCAK 12H (DISTRIBUSI SPOT MASIF) di Zona Puncak 60 Hari HTF — muncul jualan spot besar disertai pelemahan AS (lebih awal sebelum HTF Top Radar MERAH).');
  }

  // 2b. Sudden Multi-Exchange Pump Detection
  if (keys.has('PUMP_SIGNAL_CONFIRMED')) {
    sentences.push('Tiba-tiba muncul tanda PUMP KUAT lintas bursa — lonjakan harga didukung arus beli nyata dan pembeli besar mulai ikut masuk.');
  } else if (keys.has('PUMP_SIGNAL_EARLY')) {
    sentences.push('Tiba-tiba muncul tanda awal pump — harga mulai melonjak disertai lonjakan beli, tetapi dukungan pembeli besar belum lengkap.');
  }

  // 3. Multi-Exchange Long & Short Washout
  if (keys.has('LONG_WASHOUT_COMPLETE')) {
    const a = alerts.find(x => x.key === 'LONG_WASHOUT_COMPLETE');
    const m = a.title.match(/\((\d+\/\d+)/);
    sentences.push(`Bahan bakar cuci long sudah SELESAI${m ? ` (${m[1]} tanda lintas bursa terpenuhi)` : ''}.`);
  } else if (keys.has('LONG_WASHOUT_EARLY')) {
    sentences.push('Cuci long mulai memasuki tahap awal bersih (3/6 tanda), tapi belum penuh.');
  }

  if (keys.has('SHORT_WASHOUT_COMPLETE')) {
    const a = alerts.find(x => x.key === 'SHORT_WASHOUT_COMPLETE');
    const m = a.title.match(/\((\d+\/\d+)/);
    sentences.push(`Bahan bakar cuci short sudah SELESAI${m ? ` (${m[1]} tanda lintas bursa terpenuhi)` : ''} — pantulan naik sudah menghabiskan posisi short.`);
  } else if (keys.has('SHORT_WASHOUT_EARLY')) {
    sentences.push('Cuci short mulai mendekati habis (3/6 tanda) — pantulan mulai kehilangan tenaga.');
  } else if (keys.has('SHORT_SQUEEZE_BUILDING')) {
    sentences.push('Posisi short lintas bursa mulai terlalu padat dan mulai terlihat serapan beli — rawan cuci short (pantulan naik cepat).');
  }

  // 4. Volatility Squeeze Coil & 48H Overextended Stretch
  if (keys.has('EXTREME_SQUEEZE_COIL')) {
    sentences.push('Pergerakan harga sedang sangat sempit dan tenang — biasanya tanda akan ada ledakan gerak tajam dalam 1–3 jam ke depan.');
  }
  if (keys.has('OVEREXTENDED_48H_DROP')) {
    sentences.push('Penurunan dalam 2 hari terakhir sudah terlalu melar melewati batas wajar.');
  } else if (keys.has('OVEREXTENDED_48H_PUMP')) {
    sentences.push('Kenaikan dalam 2 hari terakhir sudah terlalu melar dan panas melewati batas wajar.');
  }

  // 5. Trend Flips (avoid repeating when main 4H core signal already stated it)
  if (keys.has('H4_ST_FLIP_DOWN') && !keys.has('E1B_4H_EXIT_CASH')) {
    sentences.push('Tren besar 4H resmi berbalik turun.');
  } else if (keys.has('H4_ST_FLIP_UP') && !keys.has('E1B_4H_ENTRY_LONG')) {
    sentences.push('Tren besar 4H resmi berbalik naik.');
  } else if (keys.has('H1_ST_FLIP_DOWN') && !keys.has('RISK_SHIELD_WARNING')) {
    sentences.push('Arah jangka pendek 1H kembali patah ke bawah.');
  } else if (keys.has('H1_ST_FLIP_UP')) {
    sentences.push('Arah jangka pendek 1H mulai mencoba memantul naik.');
  }

  if (keys.has('SUPPORT_455K_BOUNCE_SIGNAL') && !keys.has('PUMP_SIGNAL_CONFIRMED') && !keys.has('PUMP_SIGNAL_EARLY')) {
    sentences.push('Muncul tanda serapan atau pantulan di area support $45,5k.');
  }
  if (keys.has('H1_SPIKE_BEAR_FLUSH')) {
    sentences.push('Barusan terjadi bantingan turun yang cukup tajam dalam 1 jam terakhir.');
  } else if (keys.has('H1_SPIKE_BULL_IMPULSE')) {
    sentences.push('Barusan ada tarikan naik yang cepat dalam 1 jam terakhir.');
  }

  // Collapse level breaks/wicks into at most 1 concise sentence (most extreme level)
  const dnBreaks = alerts.filter(a => a.key.startsWith('LVL_DN_'));
  const upBreaks = alerts.filter(a => a.key.startsWith('LVL_UP_'));
  const wicks = alerts.filter(a => a.key.startsWith('WICK_'));
  const pickLevelName = (a) => {
    const m = a.title.match(/\(\$[^)]+\)/);
    return m ? m[0].slice(1, -1) : a.title.replace(/^[^\s]+\s+[^:]+:\s*/, '');
  };
  if (dnBreaks.length) {
    sentences.push(`Harga baru saja jebol ke bawah ${pickLevelName(dnBreaks[0])}.`);
  } else if (upBreaks.length) {
    sentences.push(`Harga berhasil tembus ke atas ${pickLevelName(upBreaks[upBreaks.length - 1])}.`);
  } else if (wicks.length) {
    sentences.push(`Harga sempat menyentuh area penting ${pickLevelName(wicks[0])}.`);
  }

  if (keys.has('DONCHIAN_24H_BREAKDOWN') && !dnBreaks.length) {
    sentences.push('Harga mencetak titik terendah baru dalam 24 jam terakhir.');
  } else if (keys.has('DONCHIAN_24H_BREAKOUT') && !upBreaks.length) {
    sentences.push('Harga menembus titik tertinggi 24 jam terakhir.');
  }

  if (keys.has('MICRO_WHALE_FLIP_LONG')) {
    sentences.push('Whale futures mulai berbalik dari posisi short ke net long.');
  }
  if (keys.has('MICRO_CB_PREM_GREEN')) {
    sentences.push('Pembeli spot dari AS (Coinbase) mulai berbalik aktif membeli.');
  }
  if (keys.has('MICRO_FUNDING_NEG_EXTREME') && !keys.has('SHORT_SQUEEZE_BUILDING')) {
    sentences.push('Posisi short mulai terlalu padat, rawan pantulan tiba-tiba.');
  } else if (keys.has('MICRO_FUNDING_POS_EXTREME')) {
    sentences.push('Posisi long leverage terlalu panas, rawan dibanting lagi.');
  }
  if (keys.has('MICRO_DERIBIT_SKEW_PANIC')) {
    sentences.push('Institusi di pasar opsi makin panik membeli proteksi turun.');
  } else if (keys.has('MICRO_DERIBIT_SKEW_UNWIND')) {
    sentences.push('Kepanikan proteksi turun di pasar opsi mulai mereda.');
  }

  return sentences.slice(0, 3).join(' ');
}

export function interpretAlertNarrative({ eng, micro, alerts, wash, shortWash = null, bottom = null, top = null }) {
  const h1 = eng.ltf_1h_hud;
  const m30 = eng.ltf_30m_hud;
  const h4 = eng.htf_4h_anchor;
  const livePx = micro.live_spot_usd ?? eng.price_usd;
  const keys = new Set(alerts.map(a => a.key));
  const sw = shortWash ?? evaluateShortWashout(micro, eng);
  const bt = bottom ?? evaluateBottomingProcess(micro, eng);
  const tp = top ?? evaluateToppingProcess(micro, eng);
  const isLocalTop = tp?.htf_top_context === 'LOCAL_BEAR_RALLY';

  // 1. Headline tone (priority-ordered)
  let badge = '📋 CEK KONDISI BTC';
  if (keys.has('E1B_4H_ENTRY_LONG')) {
    badge = '🚀 LAMPU HIJAU TREN BESAR BTC';
  } else if (keys.has('E1B_4H_EXIT_CASH')) {
    badge = '🛑 KELUAR KE CASH BTC';
  } else if (keys.has('RISK_SHIELD_WARNING')) {
    badge = '🛡️ PERINGATAN PROTEKSI BTC';
  } else if (keys.has('BOTTOM_INSTITUTIONAL_CONFIRMED')) {
    badge = '🟢 CLUE BOTTOM 8H INSTITUSI BTC';
  } else if (keys.has('BOTTOM_PANIC_EXHAUSTED')) {
    badge = '🟢 CLUE BOTTOM 8H PANIK — SIAP PANTUL BTC';
  } else if (keys.has('TOP_PERP_US_DIV_CONFIRMED')) {
    badge = isLocalTop ? '⚠️ ATAP PANTULAN LOKAL 12H BTC' : '🟡 WASPADA PUNCAK DINI 12H BTC';
  } else if (keys.has('TOP_SPOT_DUMP_CONFIRMED')) {
    badge = isLocalTop ? '⚠️ ATAP PANTULAN LOKAL 12H (SPOT) BTC' : '🔴 WASPADA PUNCAK DINI 12H (SPOT) BTC';
  } else if (keys.has('PUMP_SIGNAL_CONFIRMED')) {
    badge = '🚀 TANDA PUMP KUAT BTC';
  } else if (keys.has('LONG_WASHOUT_COMPLETE') || keys.has('H4_ST_FLIP_UP') || keys.has('SUPPORT_455K_BOUNCE_SIGNAL')) {
    badge = '✅ SINYAL PENTING BTC';
  } else if (keys.has('SHORT_WASHOUT_COMPLETE')) {
    badge = '⚠️ WASPADA ATAP BTC';
  } else if (keys.has('SHORT_SQUEEZE_BUILDING')) {
    badge = '🔥 WASPADA CUCI SHORT BTC';
  } else if (keys.has('PUMP_SIGNAL_EARLY')) {
    badge = '⚡ TANDA AWAL PUMP BTC';
  } else if (keys.has('LONG_WASHOUT_EARLY') || keys.has('SHORT_WASHOUT_EARLY') || keys.has('MICRO_WHALE_FLIP_LONG') || keys.has('MICRO_CB_PREM_GREEN')) {
    badge = '🟡 PANTAU KETAT BTC';
  } else if (keys.has('EXTREME_SQUEEZE_COIL')) {
    badge = '💣 PASAR SIAP MELEDAK BTC';
  } else if (keys.has('OVEREXTENDED_48H_PUMP')) {
    badge = '📏 KENAIKAN TERLALU MELAR BTC';
  } else if (keys.has('OVEREXTENDED_48H_DROP')) {
    badge = '📏 PENURUNAN TERLALU MELAR BTC';
  } else if (alerts.length > 0) {
    badge = '🚨 UPDATE BTC';
  }

  // 2. What happened
  const happened = summarizeEventsPlain(alerts, tp);

  // 3. Plain-language microstructure bullets (3 short points, zero jargon overload)
  const reads = [];

  // Point A: Washout / Retail vs Whale
  const retailHeavy = micro.okx_ls_1h != null && micro.okx_ls_1h > 1.85;
  const whaleShort = (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h < 0.96)
    || (micro.gate_top_pos_ls_1h != null && micro.gate_top_pos_ls_1h < 0.97);
  const whaleLong = (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h >= 1.0)
    && (micro.gate_top_pos_ls_1h == null || micro.gate_top_pos_ls_1h >= 1.0);
  const washRelevant = h4.regime_4h === 'BEAR' || keys.has('LONG_WASHOUT_COMPLETE') || keys.has('LONG_WASHOUT_EARLY');

  const htfTopZoneDesc = tp?.htf_60d_high_usd
    ? ` (${fmtSigned(tp.htf_dist_60d_high_pct, '%', 1)} dari puncak 60 hari ${fmtUsd(tp.htf_60d_high_usd)})`
    : '';
  if (keys.has('BOTTOM_INSTITUTIONAL_CONFIRMED')) {
    reads.push(`Proses bottoming <b>Jalur Akumulasi Institusi TERKONFIRMASI (close 8H)</b> — harga berada di lantai 7 hari, tekanan leverage futures sudah dingin, dan jualan AS sudah berhenti.`);
  } else if (keys.has('BOTTOM_PANIC_EXHAUSTED')) {
    reads.push(`Proses bottoming <b>Jalur Kapitulasi Panik TERKONFIRMASI (close 8H)</b> — baru terjadi buangan panik spot besar di lantai bawah, tekanan jual AS mereda, dan serapan beli mulai menahan.`);
  } else if (keys.has('TOP_PERP_US_DIV_CONFIRMED')) {
    reads.push(isLocalTop
      ? `<b>Atap Pantulan Lokal 12H (bukan puncak siklus besar)</b>${htfTopZoneDesc} — futures mulai panas mengejar naik sementara pembeli AS (Coinbase) tidak ikut.`
      : `<b>Lapis 1: Waspada Puncak Dini 12H di Zona Puncak HTF</b>${htfTopZoneDesc} — futures memanas mengejar naik sementara pembeli AS (Coinbase) tidak ikut / mulai melepas barang.`);
  } else if (keys.has('TOP_SPOT_DUMP_CONFIRMED')) {
    reads.push(isLocalTop
      ? `<b>Atap Pantulan Lokal 12H — Distribusi Spot (bukan puncak siklus besar)</b>${htfTopZoneDesc} — muncul jualan spot besar disertai pelemahan AS.`
      : `<b>Lapis 1: Waspada Puncak Dini 12H — Distribusi Spot Masif di Zona Puncak HTF</b>${htfTopZoneDesc} — muncul jualan spot besar disertai pelemahan pembeli AS.`);
  } else if (sw.status === 'COMPLETE' || keys.has('SHORT_WASHOUT_COMPLETE')) {
    reads.push(`Cuci short sudah <b>SELESAI (${sw.score}/6 tanda)</b> — posisi short sudah banyak terlikuidasi, ritel balik FOMO long, sementara whale tetap menahan di posisi short.`);
  } else if (sw.status === 'SQUEEZE_RISK' || keys.has('SHORT_SQUEEZE_BUILDING')) {
    reads.push(`Posisi short terlalu padat lintas bursa (funding negatif serempak) dan mulai terlihat serapan beli — <b>rawan tarikan cuci short mendadak</b>.`);
  } else if (washRelevant && wash.status === 'COMPLETE') {
    reads.push(`Cuci long sudah <b>SELESAI (${wash.score}/6 tanda)</b> — posisi long ritel sudah banyak tercuci dan tekanan paksa jual jauh berkurang.`);
  } else if (washRelevant && wash.status === 'EARLY') {
    reads.push(`Cuci long <b>mulai bersih tahap awal (${wash.score}/6 tanda)</b> — sebagian leverage sudah terbuang, tapi belum bersih total.`);
  } else if (sw.status === 'EARLY') {
    reads.push(`Cuci short <b>mulai mendekati habis (${sw.score}/6 tanda)</b> — tenaga pantulan mulai berkurang dan rawan tertahan di resisten.`);
  } else if (!washRelevant) {
    if (whaleLong) {
      reads.push(`Posisi pasar mendukung tren naik — whale berada di sisi beli dan posisi ritel masih cukup sehat.`);
    } else if (whaleShort) {
      reads.push(`Perlu hati-hati — di tengah tren naik, whale besar mulai banyak berjaga di posisi short.`);
    } else if (retailHeavy) {
      reads.push(`Ritel mulai ramai masuk long, sementara whale cenderung berhati-hati dan belum ikut mengejar.`);
    } else {
      reads.push(`Posisi ritel dan whale terlihat relatif seimbang — belum ada kepanikan jual berlebih.`);
    }
  } else {
    const ritelTxt = retailHeavy ? 'ritel masih banyak yang ngeyel serok long' : 'posisi ritel mulai berkurang tapi funding belum dingin';
    const whaleTxt = whaleShort
      ? 'whale besar masih dominan pegang short'
      : whaleLong
        ? 'whale mulai balik beli'
        : 'whale masih cenderung berhati-hati';
    reads.push(`Cuci long <b>BELUM selesai (${wash.score}/6 tanda)</b> — ${ritelTxt}, sementara ${whaleTxt}.`);
  }

  // Point B: US Spot + Taker/Options
  let usTxt = 'Arus beli/jual dari AS cenderung netral';
  if (micro.cb_prem_bps != null) {
    if (micro.cb_prem_bps <= -4.0) usTxt = 'Pembeli AS (Coinbase) masih jualan deras';
    else if (micro.cb_prem_bps < -1.0) usTxt = 'Pembeli AS masih sedikit jualan (belum balik masuk)';
    else if (micro.cb_prem_bps >= 2.0) usTxt = 'Pembeli spot dari AS mulai aktif masuk beli';
    else usTxt = 'Jualan dari AS (Coinbase) mulai mereda';
  }
  const sellHeavy = (micro.okx_taker_1h_sell_m != null && micro.okx_taker_1h_buy_m != null && micro.okx_taker_1h_sell_m > micro.okx_taker_1h_buy_m * 1.15)
    || (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc < -100);
  const buyStrong = (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc >= 150)
    || (micro.binance_spot_delta_live_1h_btc != null && micro.binance_spot_delta_live_1h_btc >= 150)
    || (micro.okx_taker_1h_buy_m != null && micro.okx_taker_1h_sell_m != null && micro.okx_taker_1h_buy_m > micro.okx_taker_1h_sell_m * 1.2);
  const flowTxt = sellHeavy
    ? 'dan tekanan jual 1 jam terakhir masih dominan'
    : buyStrong
      ? 'dan mulai terlihat serapan beli yang nyata'
      : (micro.deribit_otm_skew_pts != null && micro.deribit_otm_skew_pts >= 18)
        ? 'serta pasar opsi masih siaga proteksi turun'
        : 'dengan aliran transaksi yang relatif seimbang';
  reads.push(`${usTxt}, ${flowTxt}.`);

  // Point C: Trend structure & bottoming stage (synced with dynamic S/R)
  const allDown = h4.supertrend_dir === 'DOWN' && h1.supertrend_10_3_dir === 'DOWN' && m30.supertrend_10_3_dir === 'DOWN';
  const allUp = h4.supertrend_dir === 'UP' && h1.supertrend_10_3_dir === 'UP';
  const sr = computeSupportResistance({ eng, micro });
  const supHint = sr.support_hint || nearestSupportHint(livePx, h1.supertrend_line_usd);
  if (keys.has('BOTTOM_INSTITUTIONAL_CONFIRMED') || keys.has('BOTTOM_PANIC_EXHAUSTED')) {
    reads.push(`Peluang pantulan 48 jam–7 hari meningkat tajam; jaga lantai penahan terdekat di <b>${sr.s1_label}</b> dengan target uji awal ke <b>${sr.r1_label}</b>.`);
  } else if (keys.has('TOP_PERP_US_DIV_CONFIRMED') || keys.has('TOP_SPOT_DUMP_CONFIRMED')) {
    reads.push(isLocalTop
      ? `Ini <b>peringatan jangka pendek (2–14 hari)</b> di luar zona puncak 60 hari; waspadai tertahan di <b>${sr.r1_label}</b> menuju <b>${sr.s1_label}</b> (untuk puncak siklus besar tetap pantau HTF Top Radar MERAH).`
      : `Ini <b>peringatan dini (5–17 hari lebih awal sebelum HTF Top Radar MERAH)</b> di zona puncak 60 hari; waspadai tertahan di <b>${sr.r1_label}</b> dengan ruang koreksi menuju <b>${sr.s1_label}</b>.`);
  } else if (keys.has('RISK_SHIELD_WARNING')) {
    reads.push(`Tren besar 4H masih hijau, tetapi pijakan jangka pendek mulai retak — area penahan terdekat ada di <b>${supHint}</b>.`);
  } else if (keys.has('PUMP_SIGNAL_CONFIRMED')) {
    reads.push(`Dorongan naik baru saja pecah disertai aliran beli nyata — target uji terdekat di sekitar <b>${sr.r1_label}</b> lalu <b>${sr.r2_label}</b>.`);
  } else if (keys.has('PUMP_SIGNAL_EARLY')) {
    reads.push(`Muncul lonjakan beli jangka pendek menguji <b>${sr.r1_label}</b>, sementara tren besar 4H masih ${h4.regime_4h === 'BEAR' ? 'turun' : 'naik'}.`);
  } else if (keys.has('EXTREME_SQUEEZE_COIL')) {
    reads.push(`Ruang gerak harga sedang sangat menyempit di dalam tren besar ${h4.regime_4h === 'BEAR' ? 'turun' : 'naik'} — waspadai ledakan arah di sekitar <b>${supHint}</b>.`);
  } else if (keys.has('OVEREXTENDED_48H_DROP')) {
    reads.push(`Harga sudah turun terlalu jauh dalam 2 hari terakhir (rawan pantulan teknikal sesaat), dengan jaring penahan di <b>${supHint}</b>.`);
  } else if (keys.has('OVEREXTENDED_48H_PUMP')) {
    reads.push(`Harga sudah naik terlalu cepat dalam 2 hari terakhir dan mulai menjauh dari pijakan — rawan tarik napas dulu ke area support terdekat.`);
  } else if (allDown) {
    const btmNote = bt.stage === 'STAGE_2_BUILDING'
      ? ' (proses bottoming mulai terlihat tahap awal, belum lengkap)'
      : bt.stage === 'STAGE_1_FALLING_KNIFE'
        ? ' (belum ada tanda bottom — masih rawan pisau jatuh)'
        : '';
    reads.push(`Seluruh arah (30m, 1H, 4H) kompak turun${btmNote}; jaring penahan terdekat ada di <b>${supHint}</b>.`);
  } else if (h4.regime_4h === 'BEAR' && h1.supertrend_10_3_dir === 'UP') {
    reads.push(`Jangka pendek 1H sedang memantul naik, tapi tren besar 4H masih turun — tetap waspada pantulan sementara.`);
  } else if (allUp) {
    const topNote = tp.stage === 'STAGE_2_BUILDING'
      ? ' — mulai ada tanda awal distribusi di atap, tetap waspada'
      : '';
    reads.push(`Struktur 4H dan 1H kompak mengarah naik${topNote} (support terdekat di sekitar <b>${sr.s1_label}</b>).`);
  } else {
    reads.push(`Arah jangka pendek masih tarik-menarik di dalam tren besar ${h4.regime_4h === 'BEAR' ? 'turun' : 'naik'}; pantau area ${supHint}.`);
  }

  // 4. Clear Actionable Verdict (priority-ordered, plain Indonesian)
  let action = '';
  if (keys.has('E1B_4H_ENTRY_LONG')) {
    action = `<b>Sudah waktunya mulai eksekusi rencana beli bertahap sesuai strategi utama!</b> Tren besar 4H resmi menyala hijau. Jangan panik kalau ada koreksi tipis, biarkan posisi berjalan selama lampu hijau ini masih aktif dan tetap jaga batas aman.`;
  } else if (keys.has('E1B_4H_EXIT_CASH')) {
    action = `<b>Amankan modal dan kembali defensif ke cash!</b> Struktur tren besar 4H sudah resmi patah. Jangan memaksa menahan posisi swing beli saat sinyal utama sudah dimatikan.`;
  } else if (keys.has('RISK_SHIELD_WARNING')) {
    action = `<b>Waspada lebih awal jika sedang pegang posisi beli!</b> Tren besar memang belum keluar, tetapi gerak jangka pendek mulai patah duluan. Mulai rapikan batas aman (stop-loss) atau pertimbangkan amankan sebagian profit sebelum tren besar ikut rusak.`;
  } else if (keys.has('BOTTOM_INSTITUTIONAL_CONFIRMED')) {
    action = `<b>Clue kuat area bottom sudah terbentuk dan berpeluang segera memantul!</b> Leverage sudah dingin sekaligus jualan pembeli AS berhenti di lantai lokal. Boleh mulai pertimbangkan cicil bertahap sesuai rencana — tetap jangan all-in sekaligus dan pasang batas aman ketat bila jebol di bawah <b>${sr.s1_label}</b>.`;
  } else if (keys.has('BOTTOM_PANIC_EXHAUSTED')) {
    action = `<b>Clue kuat kapitulasi panik mulai habis — berpeluang memantul tajam dalam 48 jam!</b> Boleh pertimbangkan cicil bertahap untuk pantulan (ambil untung bertahap di sekitar <b>${sr.r1_label}</b> sampai <b>${sr.r2_label}</b>), tetap pasang batas risiko ketat bila jebol di bawah <b>${sr.s1_label}</b>.`;
  } else if (keys.has('TOP_PERP_US_DIV_CONFIRMED')) {
    action = isLocalTop
      ? `<b>Waspada atap pantulan lokal (bukan puncak siklus besar) — JANGAN FOMO kejar beli di ujung pantulan ini!</b> Jika pegang posisi swing pendek dari bawah, boleh amankan sebagian profit menuju <b>${sr.s1_label}</b>. Untuk puncak besar bulanan, tetap ikuti konfirmasi HTF Top Radar MERAH.`
      : `<b>Lapis 1: Waspada Puncak Dini di Zona Puncak HTF — STOP FOMO beli baru di sini!</b> Futures terlalu panas sementara pembeli AS tidak ikut mengejar. Mulai rapikan batas aman (trailing stop) dan boleh cicil amankan profit ringan (20%–30%) di sekitar <b>${sr.r1_label}</b> sambil memantau konfirmasi penuh dari <b>HTF Top Radar MERAH</b>.`;
  } else if (keys.has('TOP_SPOT_DUMP_CONFIRMED')) {
    action = isLocalTop
      ? `<b>Waspada distribusi spot di atap pantulan lokal (bukan puncak siklus besar) — JANGAN FOMO kejar beli!</b> Harga rawan koreksi jangka pendek menuju <b>${sr.s1_label}</b>; rapikan batas aman jika pegang posisi pendek, dan tetap pantau HTF Top Radar MERAH untuk puncak besar.`
      : `<b>Lapis 1: Waspada Puncak Dini (Distribusi Spot Masif) di Zona Puncak HTF — STOP FOMO beli baru!</b> Terjadi jualan spot besar di dekat puncak 60 hari disertai pelemahan AS. Rapikan batas aman (trailing stop) dan pertimbangkan cicil kunci profit (20%–30%) sambil menunggu konfirmasi <b>HTF Top Radar MERAH</b>.`;
  } else if (sw.status === 'COMPLETE' || keys.has('SHORT_WASHOUT_COMPLETE')) {
    action = `<b>Waspada atap sementara — JANGAN FOMO kejar beli di sini!</b> Bahan bakar cuci short sudah habis. Jika sedang pegang posisi long dari bawah, area ini rawan jadi tempat ambil untung atau naikkan batas aman karena harga rawan dibanting balik.`;
  } else if (keys.has('PUMP_SIGNAL_CONFIRMED')) {
    action = `<b>Tanda pump serius mulai terlihat!</b> Pembeli besar dan aliran beli nyata mulai mendorong harga. Kalau mau ikut masuk, hindari mengejar pucuk candle panjang — tunggu koreksi tipis di atas <b>${sr.s1_label}</b> dan tetap jaga batas aman. Jika sedang pegang short, segera amankan risiko.`;
  } else if ((washRelevant && wash.status === 'COMPLETE' || keys.has('LONG_WASHOUT_COMPLETE')) && (sw.status === 'SQUEEZE_RISK' || keys.has('SHORT_SQUEEZE_BUILDING'))) {
    action = `<b>Sinyal kuat di bawah — cuci long selesai sekaligus short terlalu padat!</b> Jangan FOMO nge-short di sini (rawan disapu naik mendadak). Sudah masuk zona pantau cicil bertahap saat candle 1H mulai menahan, tetap pasang batas risiko ketat bila jebol di bawah ${supHint}.`;
  } else if (sw.status === 'SQUEEZE_RISK' || keys.has('SHORT_SQUEEZE_BUILDING')) {
    action = `<b>Jangan FOMO ikut nge-short di bawah!</b> Posisi short terlalu menumpuk dan mulai ada serapan — rawan disapu naik mendadak. Jika sedang pegang short, amankan profit atau pasang batas risiko ketat.`;
  } else if ((washRelevant && wash.status === 'COMPLETE') || keys.has('LONG_WASHOUT_COMPLETE')) {
    action = `<b>Sudah masuk zona pantau serok / cicil bertahap!</b> Bahan bakar cuci long sudah jauh berkurang. Tetap jangan all-in sekaligus — tunggu candle 1H mulai menahan/hijau dan jaga batas risiko ketat bila jebol di bawah ${supHint}.`;
  } else if (keys.has('PUMP_SIGNAL_EARLY')) {
    action = (h4.regime_4h === 'BEAR' && (whaleShort || (micro.cb_prem_bps != null && micro.cb_prem_bps < 0)))
      ? `<b>Waspada — mulai ada percobaan pump awal, tapi pembeli AS atau whale belum sepenuhnya ikut!</b> Jangan FOMO langsung masuk penuh karena masih rawan jadi jebakan (bull trap) di sekitar <b>${sr.r1_label}</b>. Jika pegang short, rapikan batas aman; jika mau beli, tunggu konfirmasi tembus kuat di atas resisten.`
      : `<b>Mulai terlihat dorongan pump awal!</b> Pantau apakah harga sanggup menembus dan bertahan di atas <b>${sr.r1_label}</b> — siapkan rencana masuk bertahap bila dorongan beli berlanjut.`;
  } else if ((washRelevant && wash.status === 'EARLY') || keys.has('LONG_WASHOUT_EARLY')) {
    action = `<b>Siapkan rencana saja dulu, belum perlu buru-buru masuk penuh.</b> Tunggu notif "Clue Bottom" atau "Cuci Long Selesai" sebelum ambil posisi.`;
  } else if (sw.status === 'EARLY' || keys.has('SHORT_WASHOUT_EARLY')) {
    action = `<b>Waspada pantulan mulai kehabisan tenaga.</b> Hindari mengejar beli di atas; kalau pegang long pendek, mulai siap-siap amankan sebagian profit.`;
  } else if (keys.has('EXTREME_SQUEEZE_COIL')) {
    action = h4.regime_4h === 'BEAR'
      ? `<b>Siaga penuh — jangan tebak arah duluan!</b> Harga sedang menumpuk tenaga untuk gerak tajam dalam 1–3 jam ke depan, sementara tren besar masih turun. Tunggu arah pecahnya jelas dulu (dan tunggu clue bottom / cuci long selesai kalau mau beli); kalau punya posisi aktif, pastikan batas aman sudah rapi.`
      : `<b>Siaga penuh — jangan lengah atau masuk sembarangan!</b> Harga sedang menumpuk tenaga dan rawan loncat tajam dalam 1–3 jam ke depan. Tunggu arah pecahnya jelas dulu, dan kalau punya posisi aktif pastikan batas aman sudah rapi.`;
  } else if (keys.has('OVEREXTENDED_48H_PUMP')) {
    action = `<b>Jangan FOMO kejar beli di atas!</b> Kenaikan 2 hari terakhir sudah terlalu melar dan rawan koreksi sehat dulu. Kalau sedang pegang posisi beli dari bawah, boleh mulai pertimbangkan amankan sebagian profit atau naikkan batas aman.`;
  } else if (keys.has('OVEREXTENDED_48H_DROP')) {
    action = `<b>Jangan panik ikut jual atau nge-short di bawah!</b> Penurunan 2 hari terakhir sudah terlalu melar dan rawan memantul sesaat. Meski begitu, <b>tetap jangan serok penuh</b> sebelum masuk notif "Clue Bottom" atau "Cuci Long Selesai" — pantau reaksi aman di sekitar <b>${supHint}</b>.`;
  } else if (keys.has('H4_ST_FLIP_UP') || (allUp && !whaleShort && (micro.cb_prem_bps == null || micro.cb_prem_bps >= 0))) {
    action = `<b>Tren besar membaik.</b> Boleh mulai pertimbangkan masuk bertahap sesuai rencana, hindari mengejar jika harga sudah terlalu jauh naik dari support.`;
  } else if (h4.regime_4h === 'BEAR' && h1.supertrend_10_3_dir === 'UP' && (whaleShort || (micro.cb_prem_bps != null && micro.cb_prem_bps < -1))) {
    action = `<b>Jangan FOMO kejar kenaikan ini.</b> Tanpa dukungan whale dan pembeli AS, pantulan seperti ini rawan jadi jebakan (bull trap) lalu dibanting balik. Lebih aman tetap sabar menunggu di pinggir.`;
  } else if (h4.regime_4h === 'BEAR') {
    action = `<b>Tahan dulu — JANGAN buru-buru serok atau tangkap pisau di sini.</b> Harga masih rawan meluncur mencari jaring bawah di <b>${supHint}</b>. Tunggu sampai masuk notif "Clue Bottom" atau "Cuci Long Selesai" baru lirik masuk.`;
  } else {
    action = `<b>Santai dulu di pinggir (tunggu arah).</b> Belum ada sinyal bersih yang kuat; tunggu konfirmasi jelas sebelum ambil keputusan.`;
  }

  return { badge, livePx, happened, sr, reads, action };
}

export function buildTelegramHtml({ eng, micro, alerts, isManualForce = false, bars4h = null }) {
  const wash = evaluateLongWashout(micro);
  const shortWash = evaluateShortWashout(micro, eng);
  const bottom = evaluateBottomingProcess(micro, eng, bars4h);
  const top = evaluateToppingProcess(micro, eng, bars4h);
  const nar = interpretAlertNarrative({ eng, micro, alerts, wash, shortWash, bottom, top });

  const header = isManualForce && alerts.length === 0
    ? `📋 <b>CEK KONDISI BTC — ${fmtUsd(nar.livePx)}</b>`
    : `<b>${escHtml(nar.badge)} — ${fmtUsd(nar.livePx)}</b>`;

  const c4 = eng.chop_diagnostic_hud?.htf_4h_7d_range;
  const c1 = eng.chop_diagnostic_hud?.ltf_1h_48h_range;
  const chopLines = [];
  if (c4) {
    const c4Probe = c4.c2_probe_active
      ? `probe ${c4.c2_probe_state.replace(/_/g, ' ').toLowerCase()} (risiko fakeout <b>${c4.c2_live_fakeout_prob_pct}%</b>)`
      : `risiko fakeout jika wick di tepi ${c4.nearest_boundary === 'HIGH' ? 'atas' : 'bawah'} <b>${c4.c2_cond_fakeout_if_wick_pct}%</b>`;
    chopLines.push(`• Range 4H (7D): <b>${fmtUsd(c4.range_low_usd)}–${fmtUsd(c4.range_high_usd)}</b> (48H: Naik <b>${c4.d1_prob_break_up_pct}%</b> | Turun <b>${c4.d1_prob_break_dn_pct}%</b> | Bertahan <b>${c4.d1_prob_stay_inside_pct}%</b>; ${c4Probe}).`);
  }
  if (c1) {
    chopLines.push(`• Range 1H (48H): <b>${fmtUsd(c1.range_low_usd)}–${fmtUsd(c1.range_high_usd)}</b> (24H: Naik <b>${c1.d1_prob_break_up_pct}%</b> | Turun <b>${c1.d1_prob_break_dn_pct}%</b> | Bertahan <b>${c1.d1_prob_stay_inside_pct}%</b>).`);
  }

  const lines = [
    header,
    `🕒 <code>${escHtml(toWibShort(eng.decision_timestamp_utc))}</code>`,
    '',
    `<b>📌 Yang baru terjadi:</b>`,
    escHtml(nar.happened),
    '',
    `<b>📍 Support &amp; Resistance:</b>`,
    `• Support: ${nar.sr.support_line}`,
    `• Resistance: ${nar.sr.resistance_line}`,
    '',
    `<b>🧠 Bacaan jeroan saat ini:</b>`,
    ...nar.reads.map(r => `• ${r}`),
    ...chopLines,
    '',
    `<b>🎯 Sikap / Action:</b>`,
    nar.action,
    '',
    `<i>Pemantauan otomatis v${LTF_ALERT_VERSION} • LTF Engine v${eng.version} • Edukasi, bukan nasihat keuangan.</i>`,
  ];

  return lines.join('\n');
}

// ---------- Main CLI ----------
const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  const force = cli.force === 'true' || process.env.FORCE_NOTIFY === 'true';
  const asJson = cli.json === 'true';
  const dryRun = cli['dry-run'] === 'true';
  const statePath = cli['state-file'] || process.env.LTF_ALERT_STATE_FILE || null;
  const cooldownHours = Number(cli['cooldown-hours'] || process.env.LTF_COOLDOWN_HOURS || 6);
  const targetUp = Number(cli['target-up'] || process.env.LTF_TARGET_UP || 50000);
  const targetDn = Number(cli['target-dn'] || process.env.LTF_TARGET_DN || 44000);
  const watchLevels = parseWatchLevels(cli.levels || process.env.LTF_WATCH_LEVELS || '');

  const feeds = await loadLtfFeeds({ sym: 'BTC', offline: false });
  const eng = evaluateLtfEngine(feeds, { targetUp, targetDn });

  // Build previous 4H snapshot for stateless 4H ST flip check
  let prev4hEng = null;
  if (feeds.bars4h?.length > 250) {
    try {
      prev4hEng = evaluateLtfEngine({ ...feeds, bars4h: feeds.bars4h.slice(0, -1) }, { targetUp, targetDn });
    } catch {
      prev4hEng = null;
    }
  }

  const micro = await fetchMicrostructure(eng.price_usd);
  const state = loadState(statePath);
  const alreadyProcessedBar = state.last_bar_utc === eng.decision_timestamp_utc;

  const nowMs = Date.now();
  const alerts = alreadyProcessedBar && !force
    ? []
    : evaluateHourlyAlerts({ eng, prev4hEng, micro, state, watchLevels, cooldownHours, nowMs, bars4h: feeds.bars4h });

  const shouldAlert = force || alerts.length > 0;
  const telegramHtml = buildTelegramHtml({ eng, micro, alerts, isManualForce: force && alerts.length === 0, bars4h: feeds.bars4h });
  const longWashout = evaluateLongWashout(micro);
  const shortWashout = evaluateShortWashout(micro, eng);
  const pumpSignal = evaluatePumpSignal(micro, eng);
  const bottomingProcess = evaluateBottomingProcess(micro, eng, feeds.bars4h);
  const toppingProcess = evaluateToppingProcess(micro, eng, feeds.bars4h);
  const supportResistance = computeSupportResistance({ eng, micro });

  // Persist updated cooldown state (skip if --dry-run)
  let stateSaved = false;
  if (statePath && !dryRun) {
    const firedKeys = new Set(alerts.map(a => a.key));
    const nextState = {
      last_bar_utc: eng.decision_timestamp_utc,
      last_price_usd: micro.live_spot_usd ?? eng.price_usd,
      last_1h_st_dir: eng.ltf_1h_hud.supertrend_10_3_dir,
      last_4h_st_dir: eng.htf_4h_anchor.supertrend_dir,
      last_e1b_status: eng.htf_4h_anchor.e1b_long_only_status,
      last_cb_prem_bps: micro.cb_prem_bps,
      last_skew_pts: micro.deribit_otm_skew_pts,
      last_top_pos_ls: micro.okx_top_pos_ls_1h,
      last_bottom_8h_bar_utc: (firedKeys.has('BOTTOM_INSTITUTIONAL_CONFIRMED') || firedKeys.has('BOTTOM_PANIC_EXHAUSTED'))
        ? (bottomingProcess.confirmed_bar_utc ?? state.last_bottom_8h_bar_utc)
        : state.last_bottom_8h_bar_utc,
      last_top_12h_bar_utc: (firedKeys.has('TOP_PERP_US_DIV_CONFIRMED') || firedKeys.has('TOP_SPOT_DUMP_CONFIRMED'))
        ? (toppingProcess.confirmed_bar_utc ?? state.last_top_12h_bar_utc)
        : state.last_top_12h_bar_utc,
      last_fired_ms: { ...state.last_fired_ms },
    };
    for (const a of alerts) nextState.last_fired_ms[a.key] = nowMs;
    // Prune stale keys older than 7 days
    for (const [k, ts] of Object.entries(nextState.last_fired_ms)) {
      if (nowMs - ts > 7 * 24 * 3600 * 1000) delete nextState.last_fired_ms[k];
    }
    writeFileSync(statePath, JSON.stringify(nextState, null, 2) + '\n');
    stateSaved = true;
  }

  const payload = {
    version: LTF_ALERT_VERSION,
    decision_timestamp_utc: eng.decision_timestamp_utc,
    decision_timestamp_wib: toWibLabel(eng.decision_timestamp_utc),
    live_spot_usd: micro.live_spot_usd,
    closed_1h_usd: eng.price_usd,
    already_processed_bar: alreadyProcessedBar,
    should_alert: shouldAlert,
    alert_count: alerts.length,
    alerts,
    support_resistance: {
      s1: supportResistance.s1_label,
      s2: supportResistance.s2_label,
      r1: supportResistance.r1_label,
      r2: supportResistance.r2_label,
    },
    long_washout: longWashout,
    short_washout: shortWashout,
    pump_signal: pumpSignal,
    bottoming_process: bottomingProcess,
    topping_process: toppingProcess,
    h1_st: { dir: eng.ltf_1h_hud.supertrend_10_3_dir, line: eng.ltf_1h_hud.supertrend_line_usd, flipped: eng.ltf_1h_hud.supertrend_flipped_this_bar },
    h4_st: { dir: eng.htf_4h_anchor.supertrend_dir, line: eng.htf_4h_anchor.supertrend_line_usd, e1b: eng.htf_4h_anchor.e1b_long_only_status, e1b_changed: eng.htf_4h_anchor.e1b_changed },
    ltf_engine_signals: {
      f4a_shield_1h: eng.ltf_1h_hud.f4a_passive_shield_status,
      f4a_shield_30m: eng.ltf_30m_hud?.f4a_passive_shield_status ?? null,
      bbw_pct_1h: eng.ltf_1h_hud.bbw_360_percentile,
      bbw_pct_30m: eng.ltf_30m_hud?.bbw_360_percentile ?? null,
      donchian_48h: eng.ltf_1h_hud.donchian_48h,
      h48_p75_dn_pct: eng.calibrated_probability_hud?.horizons?.h48?.pullback_quantiles_pct?.p75 ?? null,
      h48_p75_up_pct: eng.calibrated_probability_hud?.horizons?.h48?.upside_quantiles_pct?.p75 ?? null,
      chop_diagnostic_hud: eng.chop_diagnostic_hud ?? null,
    },
    microstructure: {
      cb_prem_usd: micro.cb_prem_usd,
      cb_prem_bps: micro.cb_prem_bps,
      cb_prem_min24h_bps: micro.cb_prem_min24h_bps,
      cb_prem_max24h_bps: micro.cb_prem_max24h_bps,
      cb_prem_improve24h_bps: micro.cb_prem_improve24h_bps,
      cb_prem_drop24h_bps: micro.cb_prem_drop24h_bps,
      hl_cb_spread_bps: micro.hl_cb_spread_bps,
      binance_spot_delta_1h_btc: micro.binance_spot_delta_1h_btc,
      binance_spot_delta_live_1h_btc: micro.binance_spot_delta_live_1h_btc,
      bin_spot_delta_4h_latest_btc: micro.bin_spot_delta_4h_latest_btc,
      bin_spot_delta_4h_live_btc: micro.bin_spot_delta_4h_live_btc,
      bin_spot_delta_4h_min16h_btc: micro.bin_spot_delta_4h_min16h_btc,
      okx_funding_8h_pct: micro.okx_funding_8h_pct,
      okx_ls_1h: micro.okx_ls_1h,
      okx_top_pos_ls_1h: micro.okx_top_pos_ls_1h,
      okx_taker_1h_sell_m: micro.okx_taker_1h_sell_m,
      okx_taker_1h_buy_m: micro.okx_taker_1h_buy_m,
      okx_oi_usd_b: micro.okx_oi_usd_b,
      okx_oi_24h_chg_pct: micro.okx_oi_24h_chg_pct,
      gate_acc_ls_1h: micro.gate_acc_ls_1h,
      gate_top_pos_ls_1h: micro.gate_top_pos_ls_1h,
      gate_long_liq_12h_usd_m: micro.gate_long_liq_12h_usd_m,
      gate_short_liq_12h_usd_m: micro.gate_short_liq_12h_usd_m,
      hl_funding_8h_pct: micro.hl_funding_8h_pct,
      hl_funding_12h_avg_8h_pct: micro.hl_funding_12h_avg_8h_pct,
      hl_prem_bps: micro.hl_prem_bps,
      hl_basis_usd: micro.hl_basis_usd,
      hl_oi_btc: micro.hl_oi_btc,
      bitget_funding_8h_pct: micro.bitget_funding_8h_pct,
      bitget_basis_usd: micro.bitget_basis_usd,
      deribit_atm_iv_pct: micro.deribit_atm_iv_pct,
      deribit_otm_skew_pts: micro.deribit_otm_skew_pts,
    },
    state_saved: stateSaved,
    telegram_html: telegramHtml,
  };

  if (asJson) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(telegramHtml.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  }
}
