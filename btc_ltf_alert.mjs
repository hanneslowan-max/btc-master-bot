#!/usr/bin/env node
// ============================================================================
// BTC 1H LTF HOURLY ALERT ENGINE v1.29.0 (Simplified ELI15 Telegram Copy + 32-Trigger Multi-Venue Orderflow, Swing Microscope & 15m/30m High-Bounce Rocket Suite)
// (Companion to btc_ltf_engine.mjs v1.3.0 — Event-Driven Zero-Spam Telegram HUD)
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
//   node btc_ltf_alert.mjs --backtest-swing
//   node btc_ltf_alert.mjs --backtest-swing --years=2024,2025
//   node btc_ltf_alert.mjs --backtest-swing --mode=bear
//
// Zero dependencies. Zero API keys. Strict closed-bar causality. Not financial advice.
// ============================================================================

import dns from 'node:dns';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ema, atr, supertrend } from './lib/quant_core.mjs';
import { loadLtfFeeds, evaluateLtfEngine } from './btc_ltf_engine.mjs';

dns.setDefaultResultOrder('ipv4first');

export const LTF_ALERT_VERSION = '1.29.0';

const DEFAULT_WATCH_LEVELS = [
  { price: 40000, id: 'BENTENG_40K',    label: 'Benteng Monster CB ($40,0k)',        wickAlert: true,  side: 'DN' },
  { price: 40800, id: 'BOTTOM_DEC5',    label: 'Bottom 5 Des ($40,8k)',              wickAlert: true,  side: 'DN' },
  { price: 42000, id: 'JARING_42K',     label: 'Jaring Besar #1 CB ($42,0k)',        wickAlert: true,  side: 'DN' },
  { price: 42500, id: 'JARING_425K',    label: 'Batas Atas Jaring #1 ($42,5k)',      wickAlert: true,  side: 'DN' },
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
  const cbStartIso = new Date(nowFetchMs - 84 * 3600000).toISOString();
  const cbEndIso = new Date(nowFetchMs).toISOString();

  const [
    okx1h, okxFund, okxFundHist, okxLs, okxTopPos, okxTk, okxOi,
    cbSpot, binSpot, bin1h, derOpts,
    gateStats, hlMeta, bgTick,
    cbBook, binBook,
    bin4hP1, bin4hP2, bin4hP3, cb1hHist, hlFundHist,
    okxSwapOiHist, bybitOi1h, binPerp1h,
    gateContract, derPerpTick, htxFund, krkTick, binPerpPrem, bybTick,
    binGlobalLs1h, bybitLs1h, bin30m, bin15m,
  ] = await Promise.all([
    safeJson('https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=1H&limit=30'),
    safeJson('https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP'),
    safeJson('https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=16'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=BTC&period=1H'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/contracts/long-short-position-ratio-contract-top-trader?instId=BTC-USDT-SWAP&period=1H'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/taker-volume?ccy=BTC&instType=CONTRACTS&period=1H'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-volume?ccy=BTC&period=1H'),
    safeJson('https://api.exchange.coinbase.com/products/BTC-USD/ticker'),
    safeJson('https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT'),
    safeJson('https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=540'),
    safeJson('https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option'),
    safeJson('https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract=BTC_USDT&interval=1h&limit=48'),
    safeJson('https://api.hyperliquid.xyz/info', 8000, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
    }),
    safeJson('https://api.bitget.com/api/v2/mix/market/ticker?symbol=BTCUSDT&productType=USDT-FUTURES'),
    safeJson('https://api.exchange.coinbase.com/products/BTC-USD/book?level=2', 9000),
    safeJson('https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=5000', 9000),
    safeJson(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=4h&limit=1000&endTime=${nowFetchMs}`),
    safeJson(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=4h&limit=1000&endTime=${nowFetchMs - 1000 * 14400000}`),
    safeJson(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=4h&limit=1000&endTime=${nowFetchMs - 2000 * 14400000}`),
    safeJson(`https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=3600&start=${encodeURIComponent(cbStartIso)}&end=${encodeURIComponent(cbEndIso)}`),
    safeJson('https://api.hyperliquid.xyz/info', 8000, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'fundingHistory', coin: 'BTC', startTime: nowFetchMs - 48 * 3600000 }),
    }),
    safeJson('https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-history?instId=BTC-USDT-SWAP&period=1H&limit=72'),
    safeJson('https://api.bybit.com/v5/market/open-interest?category=linear&symbol=BTCUSDT&intervalTime=1h&limit=72', 5500),
    safeJson('https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=72', 5500),
    safeJson('https://api.gateio.ws/api/v4/futures/usdt/contracts/BTC_USDT', 5500),
    safeJson('https://www.deribit.com/api/v2/public/ticker?instrument_name=BTC-PERPETUAL', 5500),
    safeJson('https://api.hbdm.com/linear-swap-api/v1/swap_funding_rate?contract_code=BTC-USDT', 5500),
    safeJson('https://futures.kraken.com/derivatives/api/v3/tickers/PF_XBTUSD', 5500),
    safeJson('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT', 5000),
    safeJson('https://api.bybit.com/v5/market/tickers?category=linear&symbol=BTCUSDT', 5000),
    safeJson('https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=1h&limit=48', 4500),
    safeJson('https://api.bybit.com/v5/market/account-ratio?category=linear&symbol=BTCUSDT&period=1h&limit=48', 4500),
    safeJson('https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=30m&limit=200', 5500),
    safeJson('https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=320', 5500),
  ]);
  const bin4hMap = new Map();
  for (const pg of [bin4hP3, bin4hP2, bin4hP1]) {
    if (Array.isArray(pg)) for (const row of pg) if (Array.isArray(row)) bin4hMap.set(+row[0], row);
  }
  const bin4h = [...bin4hMap.entries()].sort((a, b) => a[0] - b[0]).map(([, row]) => row);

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

  const rawOkxFund = okxFund?.data?.[0]?.fundingRate;
  const fundingPct = (rawOkxFund != null && String(rawOkxFund).trim() !== '' && isFinite(Number(rawOkxFund)))
    ? +(Number(rawOkxFund) * 100).toFixed(5)
    : null;
  const rawOkxNextFund = okxFund?.data?.[0]?.nextFundingRate;
  const nextFundingPct = (rawOkxNextFund != null && String(rawOkxNextFund).trim() !== '' && isFinite(Number(rawOkxNextFund)))
    ? +(Number(rawOkxNextFund) * 100).toFixed(5)
    : null;
  const okxFundHistParsed = Array.isArray(okxFundHist?.data)
    ? okxFundHist.data
        .filter(r => r?.fundingTime != null && r?.fundingRate != null)
        .map(r => ({ t: +r.fundingTime, pct: +(+r.fundingRate * 100).toFixed(5) }))
        .sort((a, b) => b.t - a.t)
    : [];
  const okxPrevMax24hFundPct = okxFundHistParsed.length
    ? +Math.max(...okxFundHistParsed.slice(0, 3).map(r => r.pct)).toFixed(5)
    : null;
  const lsRatio = okxLs?.data?.[0]?.[1] != null ? +(+okxLs.data[0][1]).toFixed(2) : null;
  const topPosLs = okxTopPos?.data?.[0]?.[1] != null ? +(+okxTopPos.data[0][1]).toFixed(3) : null;
  const tkSellM = okxTk?.data?.[0]?.[1] != null ? +(+okxTk.data[0][1] / 1e6).toFixed(1) : null;
  const tkBuyM  = okxTk?.data?.[0]?.[2] != null ? +(+okxTk.data[0][2] / 1e6).toFixed(1) : null;

  // OKX Open Interest, 6H & 24H % Change (detects leveraged long flush vs active short-reloading OI expansion)
  const oiRows = Array.isArray(okxOi?.data) ? okxOi.data : [];
  const okxOiNowUsd = oiRows[0]?.[1] != null ? +oiRows[0][1] : null;
  const oiRef6Idx = Math.min(6, oiRows.length - 1);
  const okxOi6hUsd = oiRef6Idx >= 2 && oiRows[oiRef6Idx]?.[1] != null ? +oiRows[oiRef6Idx][1] : null;
  const okxOi6hChgPct = (okxOiNowUsd && okxOi6hUsd)
    ? +(((okxOiNowUsd / okxOi6hUsd) - 1) * 100).toFixed(2)
    : null;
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
    const gate12 = gateStats.slice(-12);
    const sumLongLiq = gate12.reduce((acc, g) => acc + (Number(g.long_liq_usd) || 0), 0);
    const sumShortLiq = gate12.reduce((acc, g) => acc + (Number(g.short_liq_usd) || 0), 0);
    gateLongLiq12hM = +(sumLongLiq / 1e6).toFixed(2);
    gateShortLiq12hM = +(sumShortLiq / 1e6).toFixed(2);
  }

  // Multi-venue 1H Retail Account L/S histories (oldest -> newest, up to 48 bars; OKX + Gate US-runner proof + Binance/Bybit when reachable)
  const okxLs1hSeries = Array.isArray(okxLs?.data)
    ? okxLs.data.slice(0, 48).map(r => ({ t: Number(r?.[0]), ls: Number(r?.[1]) })).filter(r => isFinite(r.t) && isFinite(r.ls) && r.ls > 0).sort((a, b) => a.t - b.t)
    : [];
  const gateLs1hSeries = Array.isArray(gateStats)
    ? gateStats.slice(-48).map(r => ({ t: Number(r?.time) * 1000, ls: Number(r?.lsr_account) })).filter(r => isFinite(r.t) && isFinite(r.ls) && r.ls > 0).sort((a, b) => a.t - b.t)
    : [];
  const binLs1hSeries = Array.isArray(binGlobalLs1h)
    ? binGlobalLs1h.slice(-48).map(r => ({ t: Number(r?.timestamp), ls: Number(r?.longShortRatio) })).filter(r => isFinite(r.t) && isFinite(r.ls) && r.ls > 0).sort((a, b) => a.t - b.t)
    : [];
  const bybitLs1hSeries = Array.isArray(bybitLs1h?.result?.list)
    ? bybitLs1h.result.list.slice(0, 48).map(r => ({ t: Number(r?.timestamp), ls: Number(r?.sellRatio) > 0 ? Number(r?.buyRatio) / Number(r?.sellRatio) : NaN })).filter(r => isFinite(r.t) && isFinite(r.ls) && r.ls > 0).sort((a, b) => a.t - b.t)
    : [];

  // Multi-venue 1H Coin-OI & Perp Taker Delta series (Bybit + Binance Perp primary; OKX Swap + Gate.io US-runner fallback)
  const bybitOiList = Array.isArray(bybitOi1h?.result?.list) ? bybitOi1h.result.list : [];
  const bybitOiMap = new Map();
  for (const row of bybitOiList) {
    const t = Number(row?.timestamp), oi = Number(row?.openInterest);
    if (isFinite(t) && isFinite(oi) && oi > 0) bybitOiMap.set(t, oi);
  }
  const okxSwapOiList = Array.isArray(okxSwapOiHist?.data) ? okxSwapOiHist.data : [];
  const okxCoinOiMap = new Map();
  for (const row of okxSwapOiList) {
    const t = Number(row?.[0]), oi = Number(row?.[2]);
    if (isFinite(t) && isFinite(oi) && oi > 0) okxCoinOiMap.set(t, oi);
  }
  const gateCoinOiMap = new Map();
  const gatePerpDeltaMap = new Map();
  if (Array.isArray(gateStats)) {
    for (const row of gateStats) {
      const t = Number(row?.time) * 1000;
      const oi = Number(row?.open_interest) * 0.0001;
      if (isFinite(t) && isFinite(oi) && oi > 0) gateCoinOiMap.set(t, oi);
      if (isFinite(t) && row?.long_taker_size != null && row?.short_taker_size != null) {
        gatePerpDeltaMap.set(t, (Number(row.long_taker_size) - Number(row.short_taker_size)) * 0.0001);
      }
    }
  }
  const binPerpDeltaMap = new Map();
  if (Array.isArray(binPerp1h)) {
    for (const k of binPerp1h) {
      if (Array.isArray(k) && k.length >= 10) {
        const t = Number(k[0]), v = Number(k[5]), tb = Number(k[9]);
        if (isFinite(t) && isFinite(v) && isFinite(tb)) binPerpDeltaMap.set(t, 2 * tb - v);
      }
    }
  }
  const okxPerpDeltaUsdMap = new Map();
  if (Array.isArray(okxTk?.data)) {
    for (const r of okxTk.data) {
      const t = Number(r?.[0]), sellUsd = Number(r?.[1]), buyUsd = Number(r?.[2]);
      if (isFinite(t) && isFinite(sellUsd) && isFinite(buyUsd)) okxPerpDeltaUsdMap.set(t, buyUsd - sellUsd);
    }
  }

  let perpOiSource = 'UNAVAILABLE';
  const coinOiMap = new Map();
  if (bybitOiMap.size >= 24) {
    perpOiSource = 'BYBIT_LINEAR_BTC';
    for (const [t, v] of bybitOiMap.entries()) coinOiMap.set(t, v);
  } else if (okxCoinOiMap.size >= 24 && gateCoinOiMap.size >= 24) {
    perpOiSource = 'OKX_GATE_BTC';
    for (const [t, ov] of okxCoinOiMap.entries()) {
      const gv = gateCoinOiMap.get(t);
      if (gv != null) coinOiMap.set(t, ov + gv);
    }
    if (coinOiMap.size < 20) {
      coinOiMap.clear();
      perpOiSource = 'OKX_SWAP_BTC';
      for (const [t, ov] of okxCoinOiMap.entries()) coinOiMap.set(t, ov);
    }
  } else if (okxCoinOiMap.size >= 24) {
    perpOiSource = 'OKX_SWAP_BTC';
    for (const [t, ov] of okxCoinOiMap.entries()) coinOiMap.set(t, ov);
  } else if (gateCoinOiMap.size >= 24) {
    perpOiSource = 'GATE_USDT_BTC';
    for (const [t, gv] of gateCoinOiMap.entries()) coinOiMap.set(t, gv);
  }

  const useBinPerpDelta = binPerpDeltaMap.size >= 24;
  const perpDeltaSource = useBinPerpDelta
    ? 'BINANCE_PERP_BTC'
    : (gatePerpDeltaMap.size >= 20 || okxPerpDeltaUsdMap.size >= 20 ? 'OKX_GATE_PERP_BTC' : 'UNAVAILABLE');
  const perpOi1hMap = new Map();
  const refPxForDelta = liveSpot || spotRef || 50000;
  const allPerpTs = new Set([...coinOiMap.keys(), ...binPerpDeltaMap.keys(), ...gatePerpDeltaMap.keys(), ...okxPerpDeltaUsdMap.keys()]);
  for (const t of allPerpTs) {
    const oiBtc = coinOiMap.get(t) ?? null;
    let pDelta = null;
    if (useBinPerpDelta) {
      pDelta = binPerpDeltaMap.get(t) ?? null;
    } else {
      const gd = gatePerpDeltaMap.get(t);
      const odUsd = okxPerpDeltaUsdMap.get(t);
      if (gd != null || odUsd != null) pDelta = (gd || 0) + (odUsd != null ? odUsd / refPxForDelta : 0);
    }
    if (oiBtc != null || pDelta != null) {
      perpOi1hMap.set(t, { oi_btc: oiBtc, perp_delta_btc: pDelta != null ? +pDelta.toFixed(2) : null });
    }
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

  // Additional Global & US-Runner Safe 8H Funding Venues (Gate, Deribit, HTX, Kraken, plus Binance & Bybit when reachable)
  const gateFunding8hPct = (gateContract?.funding_rate != null && isFinite(+gateContract.funding_rate))
    ? +(+gateContract.funding_rate * 100).toFixed(5)
    : null;
  const deribitFunding8hPct = (derPerpTick?.result?.funding_8h != null && isFinite(+derPerpTick.result.funding_8h))
    ? +(+derPerpTick.result.funding_8h * 100).toFixed(5)
    : null;
  const htxFunding8hPct = (htxFund?.data?.funding_rate != null && isFinite(+htxFund.data.funding_rate))
    ? +(+htxFund.data.funding_rate * 100).toFixed(5)
    : null;
  const krakenFunding8hPct = (
    krkTick?.ticker?.fundingRate != null &&
    krkTick?.ticker?.markPrice != null &&
    isFinite(+krkTick.ticker.fundingRate) &&
    +krkTick.ticker.markPrice > 0
  )
    ? +(((+krkTick.ticker.fundingRate / +krkTick.ticker.markPrice) * 8 * 100)).toFixed(5)
    : null;
  const binanceFunding8hPct = (binPerpPrem?.lastFundingRate != null && isFinite(+binPerpPrem.lastFundingRate))
    ? +(+binPerpPrem.lastFundingRate * 100).toFixed(5)
    : null;
  const bybitFunding8hPct = (bybTick?.result?.list?.[0]?.fundingRate != null && isFinite(+bybTick.result.list[0].fundingRate))
    ? +(+bybTick.result.list[0].fundingRate * 100).toFixed(5)
    : null;

  // Latest closed + live running Binance 1H Spot Taker Delta + 24H Volume Normalization + 24H Coinbase Premium
  let binSpotDelta1h = null;
  let binSpotDeltaLive1h = null;
  let binAvg1hVol24h = null;
  let binPrior24hHigh = null;
  let binSpotDelta1hVolRatio = null;
  let binClosed1hBar = null;
  let binRecentClosed1h = [];
  let cbPremClosed1hBps = null;
  let cbPremMin24hBps = null;
  let cbPremMin72hBps = null;
  let cbPremMax24hBps = null;
  let cbPremImprove24hBps = null;
  let cbPremImprove72hBps = null;
  let cbPremDrop24hBps = null;
  let closedBinParsed = [];
  const hlCbSpreadBps = (hlPremBps != null && cbPremBps != null) ? +(hlPremBps - cbPremBps).toFixed(1) : null;
  if (Array.isArray(bin1h) && bin1h.length >= 2) {
    const nowT = Date.now();
    const closedBin = bin1h.filter(k => nowT > k[6]);
    const openBin = bin1h.find(k => nowT <= k[6]);
    closedBinParsed = closedBin.map(k => ({
      t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5],
      delta: +(2 * +k[9] - +k[5]).toFixed(0),
    }));
    binRecentClosed1h = closedBinParsed.slice(-3);
    const bLast = closedBin.length ? closedBin[closedBin.length - 1] : bin1h[bin1h.length - 2];
    if (bLast) {
      binSpotDelta1h = +(2 * +bLast[9] - +bLast[5]).toFixed(0);
      const o = +bLast[1], h = +bLast[2], l = +bLast[3], c = +bLast[4], v = +bLast[5];
      binClosed1hBar = {
        t: +bLast[0], o, h, l, c, v,
        delta: binSpotDelta1h,
        close_pos_0_1: h > l ? +((c - l) / (h - l)).toFixed(3) : 0.5,
      };
      if (closedBin.length >= 25) {
        const prior24 = closedBin.slice(-25, -1);
        const sumV = prior24.reduce((s, k) => s + (+k[5] || 0), 0);
        binAvg1hVol24h = +(sumV / 24).toFixed(1);
        binPrior24hHigh = +Math.max(...prior24.map(k => +k[2])).toFixed(1);
        if (binAvg1hVol24h > 0) {
          binSpotDelta1hVolRatio = +(binSpotDelta1h / binAvg1hVol24h).toFixed(3);
        }
      }
    }
    if (openBin) binSpotDeltaLive1h = +(2 * +openBin[9] - +openBin[5]).toFixed(0);

    // Align 24H & 72H Coinbase 1H closes against Binance 1H closes to track US selling trough & peak rollover
    if (Array.isArray(cb1hHist) && cb1hHist.length >= 6) {
      const bin1hMap = new Map(bin1h.map(k => [+k[0], +k[4]]));
      const premSamples24 = [];
      const premSamples72 = [];
      for (const r of cb1hHist) {
        const tMs = r[0] * 1000;
        const bC = bin1hMap.get(tMs);
        if (bC && bC > 0 && +r[4] > 0) {
          const p = ((+r[4] / bC) - 1) * 10000;
          if (binClosed1hBar && tMs === binClosed1hBar.t) cbPremClosed1hBps = +p.toFixed(1);
          if ((nowT - tMs) <= 25 * 3600000) premSamples24.push(p);
          if ((nowT - tMs) <= 73 * 3600000) premSamples72.push(p);
        }
      }
      if (cbPremBps != null) {
        premSamples24.push(cbPremBps);
        premSamples72.push(cbPremBps);
      }
      if (premSamples24.length >= 4) {
        cbPremMin24hBps = +Math.min(...premSamples24).toFixed(1);
        cbPremMax24hBps = +Math.max(...premSamples24).toFixed(1);
        if (cbPremBps != null) {
          cbPremImprove24hBps = +(cbPremBps - cbPremMin24hBps).toFixed(1);
          cbPremDrop24hBps = +(cbPremBps - cbPremMax24hBps).toFixed(1);
        }
      }
      if (premSamples72.length >= 4) {
        cbPremMin72hBps = +Math.min(...premSamples72).toFixed(1);
        if (cbPremBps != null) cbPremImprove72hBps = +(cbPremBps - cbPremMin72hBps).toFixed(1);
      }
    }
  }

  // Binance 4H Spot Taker Delta & 500D OHLCV history (~3000 closed 4H bars) for 200D EMA, 4H RSI/Volume Climax, & 30D rolling z-score
  let binSpotDelta4hLatest = null;
  let binSpotDelta4hLive = null;
  let binSpotDelta4hMin16h = null;
  let binSpotDelta8hZLiveEst = null;
  let bin4hLatestBar = null;
  let closed4hParsed = [];
  if (Array.isArray(bin4h) && bin4h.length >= 2) {
    const nowT = Date.now();
    const parse4h = (k) => ({
      t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5],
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

    // Causal rolling 8H delta mean/std over up to 90 closed 8H bars (30D) for live intra-8H preview
    const closed8hHist = [];
    for (let i = 1; i < closed4hParsed.length; i++) {
      const b1 = closed4hParsed[i - 1], b2 = closed4hParsed[i];
      const cMs = b2.t + 14400000;
      if ((cMs % (8 * 3600000)) === 0 && b1.t === b2.t - 14400000) {
        closed8hHist.push({ closeMs: cMs, delta: b1.delta + b2.delta });
      }
    }
    if (closed8hHist.length >= 20) {
      const win8 = closed8hHist.slice(-90);
      const md = win8.reduce((s, x) => s + x.delta, 0) / win8.length;
      const std8 = Math.sqrt(win8.reduce((s, x) => s + (x.delta - md) ** 2, 0) / win8.length) || 1;
      const curEst8hDelta = live4hObj && bin4hLatestBar && ((bin4hLatestBar.t % (8 * 3600000)) === 0)
        ? (bin4hLatestBar.delta + live4hObj.delta)
        : (closed8hHist[closed8hHist.length - 1]?.delta ?? null);
      if (curEst8hDelta != null) {
        binSpotDelta8hZLiveEst = +((curEst8hDelta - md) / std8).toFixed(2);
      }
    }
  }

  // Multi-year validated closed-candle snapshots (8H Close for Swing Bottom, 12H Close for Clue Top)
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
    const cbWin72 = [];
    const winCbHrs = Math.max(72, tfHrs * 2);
    for (let h = winCbHrs; h >= 1; h--) {
      const hrT = closeMs - h * 3600000;
      const b = bin1hByT.get(hrT);
      const cbC = cb1hByT.get(hrT);
      if (b && b.c > 0 && cbC && cbC > 0) {
        const prem = ((cbC / b.c) - 1) * 10000;
        if (h <= 72) cbWin72.push(prem);
        if (h <= 24) cbWin24.push(prem);
        if (hrT >= startMs) cbTfSamples.push(prem);
      }
    }
    const cbTfPrem = cbTfSamples.length >= Math.min(2, tfHrs)
      ? +(cbTfSamples.reduce((a, b) => a + b, 0) / cbTfSamples.length).toFixed(2)
      : null;
    const cbMin24 = cbWin24.length >= 4 ? +Math.min(...cbWin24).toFixed(1) : null;
    const cbMax24 = cbWin24.length >= 4 ? +Math.max(...cbWin24).toFixed(1) : null;
    const cbMin72 = cbWin72.length >= 4 ? +Math.min(...cbWin72).toFixed(1) : cbMin24;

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

    // Settled OKX 8H funding aligned to closeMs + 32H (4 x 8H settlements) minimum funding across OKX & Hyperliquid
    const settledOkx = okxFundHistParsed.find(r => r.t <= closeMs + 5 * 60000 && r.t >= closeMs - 12 * 3600000);
    const okxFundAtClose = settledOkx
      ? settledOkx.pct
      : ((nowT - closeMs) <= 2 * 3600000 ? fundingPct : null);
    const fund32Samples = [];
    for (const r of okxFundHistParsed) {
      if (r.t <= closeMs + 5 * 60000 && r.t >= closeMs - 25 * 3600000) fund32Samples.push(r.pct);
    }
    for (let off = 0; off < 4; off++) {
      const bEnd = closeMs - off * 8 * 3600000;
      const bucket = [];
      for (let h = 1; h <= 8; h++) {
        const r = hlByHr.get(bEnd - h * 3600000);
        if (r) bucket.push(r.f);
      }
      if (bucket.length >= 4) fund32Samples.push(+((bucket.reduce((a, b) => a + b, 0) / bucket.length) * 8 * 100).toFixed(5));
    }
    if (okxFundAtClose != null) fund32Samples.push(okxFundAtClose);
    if (hlFundTf8h != null) fund32Samples.push(hlFundTf8h);
    const fundMin32 = fund32Samples.length ? +Math.min(...fund32Samples).toFixed(5) : null;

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
        sub4h: slice,
      };
    };
    const tfBar = aggWindow(startMs, closeMs);
    if (!tfBar) return null;
    const prevTfBar = aggWindow(startMs - periodMs, startMs);
    const prev2TfBar = aggWindow(startMs - 2 * periodMs, startMs - periodMs);
    const deltaScale = Math.sqrt(tfHrs / 4);
    const spotLatestScaled = +(tfBar.delta / deltaScale).toFixed(0);
    const lookBars = Math.max(1, Math.round(16 / tfHrs));
    const minDeltas = [tfBar.delta];
    if (lookBars >= 2 && prevTfBar) minDeltas.push(prevTfBar.delta);
    const spotMin16Scaled = +(Math.min(...minDeltas) / deltaScale).toFixed(0);

    // Constituent 4H Higher-Low & Final-4H Strong Green Confirmation
    const b1Sub = tfBar.sub4h?.[0] ?? null;
    const b2Sub = tfBar.sub4h?.[tfBar.sub4h.length - 1] ?? null;
    const higherLow4h = (b1Sub && b2Sub && prevTfBar)
      ? b2Sub.l > Math.min(prevTfBar.l, b1Sub.l)
      : null;
    const last4hGreenStrong = b2Sub
      ? Boolean(b2Sub.c > b2Sub.o && b2Sub.h > b2Sub.l && ((b2Sub.c - b2Sub.l) / (b2Sub.h - b2Sub.l) >= 0.55))
      : null;

    // Causal 30D (up to 90 closed tfHrs bars) rolling spot-delta z-score + 5D (15 x 8H bars) capitulation memory
    let zLatest = null, zPrev = null, zPrev2 = null, zMin16 = null, zMin24 = null, zMin5d = null;
    const histTf = [];
    for (let k = 89; k >= 0; k--) {
      const wEnd = closeMs - k * periodMs;
      const bAgg = aggWindow(wEnd - periodMs, wEnd);
      if (bAgg) histTf.push(bAgg);
    }
    if (histTf.length >= 20) {
      const md = histTf.reduce((s, x) => s + x.delta, 0) / histTf.length;
      const stdTf = Math.sqrt(histTf.reduce((s, x) => s + (x.delta - md) ** 2, 0) / histTf.length) || 1;
      zLatest = +((tfBar.delta - md) / stdTf).toFixed(2);
      if (prevTfBar) zPrev = +((prevTfBar.delta - md) / stdTf).toFixed(2);
      if (prev2TfBar) zPrev2 = +((prev2TfBar.delta - md) / stdTf).toFixed(2);
      zMin16 = zPrev != null ? +Math.min(zLatest, zPrev).toFixed(2) : zLatest;
      zMin24 = +Math.min(zLatest, zPrev ?? Infinity, zPrev2 ?? Infinity).toFixed(2);
      const recent15 = histTf.slice(-15);
      zMin5d = +Math.min(...recent15.map(x => (x.delta - md) / stdTf)).toFixed(2);
    }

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
      cb_prem_min72h_bps: cbMin72,
      cb_prem_max24h_bps: cbMax24,
      cb_prem_improve24h_bps: (cbTfPrem != null && cbMin24 != null) ? +(cbTfPrem - cbMin24).toFixed(1) : null,
      cb_prem_improve72h_bps: (cbTfPrem != null && cbMin72 != null) ? +(cbTfPrem - cbMin72).toFixed(1) : null,
      cb_prem_drop24h_bps: (cbTfPrem != null && cbMax24 != null) ? +(cbTfPrem - cbMax24).toFixed(1) : null,
      hl_cb_spread_bps: (hlPremTf != null && cbTfPrem != null) ? +(hlPremTf - cbTfPrem).toFixed(1) : null,
      okx_funding_8h_pct: okxFundAtClose,
      hl_funding_8h_pct: hlFundTf8h,
      hl_funding_12h_avg_8h_pct: hlFund12Avg,
      fund_min32h_8h_pct: fundMin32,
      hl_prem_bps: hlPremTf,
      binance_spot_delta_1h_btc: null,
      bin_spot_delta_4h_latest_btc: spotLatestScaled,
      bin_spot_delta_4h_live_btc: spotLatestScaled,
      bin_spot_delta_4h_min16h_btc: spotMin16Scaled,
      bin_spot_delta_8h_z_latest: zLatest,
      bin_spot_delta_8h_z_prev: zPrev,
      bin_spot_delta_8h_z_prev2: zPrev2,
      bin_spot_delta_8h_z_min16h: zMin16,
      bin_spot_delta_8h_z_min24h: zMin24,
      bin_spot_delta_8h_z_min5d: zMin5d,
      higher_low_4h: higherLow4h,
      last_4h_green_strong: last4hGreenStrong,
      bin_4h_latest_bar: { t: tfBar.t, o: tfBar.o, h: tfBar.h, l: tfBar.l, c: tfBar.c, delta: tfBar.delta },
      raw_tf_spot_delta_btc: tfBar.delta,
    };
  };

  const tfBottom8h = buildClosedTfMicro(8);
  const tfTop12h = buildClosedTfMicro(12);

  // Match btc_master_engine.mjs Deribit 14-45 DTE OTM Put-Call Skew & ATM IV + Major Expiry Pin Radar
  const opts = Array.isArray(derOpts?.result) ? derOpts.result : [];
  let atmSum = 0, atmN = 0, pSum = 0, pN = 0, cSum = 0, cN = 0;
  const nowMs = Date.now();
  for (const o of opts) {
    if (!o.underlying_price || !o.open_interest || o.open_interest <= 10) continue;
    const parts = o.instrument_name?.split('-');
    if (!parts || parts.length !== 4 || !(o.mark_iv > 10 && o.mark_iv < 250)) continue;
    const expMs = Date.parse(parts[1].replace(/(\d+)([A-Z]{3})(\d+)/, '$1 $2 20$3 08:00:00 UTC'));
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
  const deribitMajorExpiry = parseDeribitMajorExpiry(opts, liveSpot, nowMs);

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

  const microOut = {
    live_spot_usd: liveSpot,
    live_1h_bar: live1hBar,
    closed_1h_bars: closed1h,
    bin_recent_closed_1h: binRecentClosed1h,
    bin_closed_1h_bar: binClosed1hBar,
    bin_avg_1h_vol_24h_btc: binAvg1hVol24h,
    bin_prior_24h_high_usd: binPrior24hHigh,
    bin_spot_delta_1h_vol_ratio: binSpotDelta1hVolRatio,
    cb_prem_closed_1h_bps: cbPremClosed1hBps,
    cb_prem_usd: cbPremUsd,
    cb_prem_bps: cbPremBps,
    cb_prem_min24h_bps: cbPremMin24hBps,
    cb_prem_min72h_bps: cbPremMin72hBps,
    cb_prem_max24h_bps: cbPremMax24hBps,
    cb_prem_improve24h_bps: cbPremImprove24hBps,
    cb_prem_improve72h_bps: cbPremImprove72hBps,
    cb_prem_drop24h_bps: cbPremDrop24hBps,
    hl_cb_spread_bps: hlCbSpreadBps,
    okx_funding_8h_pct: fundingPct,
    okx_next_funding_8h_pct: nextFundingPct,
    okx_prev_max24h_funding_8h_pct: okxPrevMax24hFundPct,
    okx_ls_1h: lsRatio,
    okx_top_pos_ls_1h: topPosLs,
    okx_taker_1h_sell_m: tkSellM,
    okx_taker_1h_buy_m: tkBuyM,
    okx_oi_usd_b: okxOiUsdB,
    okx_oi_6h_chg_pct: okxOi6hChgPct,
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
    gate_funding_8h_pct: gateFunding8hPct,
    deribit_funding_8h_pct: deribitFunding8hPct,
    htx_funding_8h_pct: htxFunding8hPct,
    kraken_funding_8h_pct: krakenFunding8hPct,
    binance_funding_8h_pct: binanceFunding8hPct,
    bybit_funding_8h_pct: bybitFunding8hPct,
    binance_spot_delta_1h_btc: binSpotDelta1h,
    binance_spot_delta_live_1h_btc: binSpotDeltaLive1h,
    bin_spot_delta_4h_latest_btc: binSpotDelta4hLatest,
    bin_spot_delta_4h_live_btc: binSpotDelta4hLive,
    bin_spot_delta_4h_min16h_btc: binSpotDelta4hMin16h,
    bin_spot_delta_8h_z_live_est: binSpotDelta8hZLiveEst,
    bin_4h_latest_bar: bin4hLatestBar,
    tf_bottom_8h: tfBottom8h,
    tf_top_12h: tfTop12h,
    deribit_atm_iv_pct: deribitAtmIv,
    deribit_otm_skew_pts: deribitSkewPts,
    deribit_major_expiry: deribitMajorExpiry,
    perp_oi_source: perpOiSource,
    perp_delta_source: perpDeltaSource,
    bid_walls: bidWalls.slice(0, 12),
    ask_walls: askWalls.slice(0, 12),
  };
  const closed30mParsed = Array.isArray(bin30m)
    ? bin30m
        .filter(k => Array.isArray(k) && nowFetchMs > +k[6])
        .map(k => ({
          t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5],
          delta: +(2 * +k[9] - +k[5]).toFixed(0),
        }))
    : [];
  const closed15mParsed = Array.isArray(bin15m)
    ? bin15m
        .filter(k => Array.isArray(k) && nowFetchMs > +k[6])
        .map(k => ({
          t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5],
          delta: +(2 * +k[9] - +k[5]).toFixed(0),
        }))
    : [];
  microOut.funding_breadth = summarizeMultiVenueFunding(microOut);
  Object.defineProperty(microOut, 'bin_4h_bars', { value: closed4hParsed, enumerable: false });
  Object.defineProperty(microOut, 'retail_ls_1h_histories', {
    value: { okx: okxLs1hSeries, gate: gateLs1hSeries, binance: binLs1hSeries, bybit: bybitLs1hSeries },
    enumerable: false,
  });
  Object.defineProperty(microOut, 'bin_1h_bars', { value: closedBinParsed, enumerable: false });
  Object.defineProperty(microOut, 'bin_30m_bars', { value: closed30mParsed, enumerable: false });
  Object.defineProperty(microOut, 'bin_15m_bars', { value: closed15mParsed, enumerable: false });
  Object.defineProperty(microOut, 'perp_oi_1h_map', { value: perpOi1hMap, enumerable: false });
  return microOut;
}

// ============================================================================
// MULTI-VENUE 8H FUNDING BREADTH AGGREGATOR (v1.23.0 — Up to 9 Venues)
// Separates Split-Funding Minority Outliers (1–2 retail venues < 0% while
// majority >= 55% remain positive -> 72.5% downside first + 44.6% whipsaw)
// from True Broad Negative Contagion (>= 60% of venues < 0%, median <= -0.0010%).
// ============================================================================
export function summarizeMultiVenueFunding(micro = {}) {
  const rawEntries = [
    ['okx', micro?.okx_funding_8h_pct],
    ['hyperliquid', micro?.hl_funding_8h_pct],
    ['bitget', micro?.bitget_funding_8h_pct],
    ['gate', micro?.gate_funding_8h_pct],
    ['deribit', micro?.deribit_funding_8h_pct],
    ['htx', micro?.htx_funding_8h_pct],
    ['kraken', micro?.kraken_funding_8h_pct],
    ['binance', micro?.binance_funding_8h_pct],
    ['bybit', micro?.bybit_funding_8h_pct],
  ];
  if (micro?.funding_venues_8h_pct && typeof micro.funding_venues_8h_pct === 'object') {
    for (const [k, v] of Object.entries(micro.funding_venues_8h_pct)) {
      if (!rawEntries.some(([ek]) => ek === k)) rawEntries.push([k, v]);
    }
  }
  const venues = {};
  const negativeVenues = [];
  const positiveVenues = [];
  const vals = [];
  for (const [name, val] of rawEntries) {
    if (val != null && isFinite(Number(val))) {
      const num = +Number(val).toFixed(5);
      venues[name] = num;
      vals.push(num);
      if (num < 0) negativeVenues.push(name);
      else if (num > 0) positiveVenues.push(name);
    }
  }
  vals.sort((a, b) => a - b);
  const n = vals.length;
  if (n === 0) {
    return {
      venue_count: 0,
      venues: {},
      negative_venues: [],
      positive_venues: [],
      neg_count: 0,
      pos_count: 0,
      cool_count: 0,
      neg_share: 0,
      pos_share: 0,
      min_pct: null,
      second_min_pct: null,
      median_pct: null,
      max_pct: null,
      mean_pct: null,
      is_split_neg_minority: false,
      is_broad_neg_contagion: false,
    };
  }
  const negCount = negativeVenues.length;
  const posCount = positiveVenues.length;
  const coolCount = vals.filter(v => v <= 0.0030).length;
  const minPct = vals[0];
  const secondMinPct = vals[Math.min(1, n - 1)];
  const medianPct = +(n % 2 === 1 ? vals[(n - 1) / 2] : 0.5 * (vals[n / 2 - 1] + vals[n / 2])).toFixed(5);
  const maxPct = vals[n - 1];
  const meanPct = +(vals.reduce((s, v) => s + v, 0) / n).toFixed(5);
  const negShare = +(negCount / n).toFixed(3);
  const posShare = +(posCount / n).toFixed(3);

  const isSplitNegMinority = Boolean(
    n >= 4 &&
    negCount >= 1 &&
    negCount <= 2 &&
    negShare < 0.50 &&
    posShare >= 0.55 &&
    maxPct >= 0.0055
  );
  const reqNeg = n <= 3 ? 2 : Math.ceil(n * 0.60);
  const isBroadNegContagion = Boolean(
    n >= 3 &&
    negCount >= reqNeg &&
    medianPct <= -0.0010
  );

  return {
    venue_count: n,
    venues,
    negative_venues: negativeVenues,
    positive_venues: positiveVenues,
    neg_count: negCount,
    pos_count: posCount,
    cool_count: coolCount,
    neg_share: negShare,
    pos_share: posShare,
    min_pct: minPct,
    second_min_pct: secondMinPct,
    median_pct: medianPct,
    max_pct: maxPct,
    mean_pct: meanPct,
    is_split_neg_minority: isSplitNegMinority,
    is_broad_neg_contagion: isBroadNegContagion,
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

  // Closed-Bar 1H Anti-Falling-Knife Reversal Helper (prevents firing bounce/bottom alerts while price is still sweeping lows)
  const r1h = (Array.isArray(micro.bin_recent_closed_1h) && micro.bin_recent_closed_1h.length >= 3)
    ? micro.bin_recent_closed_1h
    : (bars1h.length >= 3 ? bars1h.slice(-3) : []);
  const has1hTriplet = r1h.length >= 3;
  const h1HigherLow = has1hTriplet ? r1h[2].l > Math.min(r1h[1].l, r1h[0].l) : false;
  const h1GreenStrong = has1hTriplet
    ? Boolean(r1h[2].c > r1h[2].o && r1h[2].h > r1h[2].l && ((r1h[2].c - r1h[2].l) / (r1h[2].h - r1h[2].l) >= 0.55))
    : Boolean(curr1h && curr1h.c > curr1h.o && curr1h.h > curr1h.l && ((curr1h.c - curr1h.l) / (curr1h.h - curr1h.l) >= 0.55));
  const h1ReclaimPrevHigh = has1hTriplet ? r1h[2].c > r1h[1].h : false;
  const h1SpotPos = (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc > 0)
    || (r1h[2]?.delta != null && r1h[2].delta > 0);
  const h1CbNonDump = micro.cb_prem_bps == null || micro.cb_prem_bps >= -1.0;

  // 7. Dedicated Bounce / Absorption Detector at Dynamic Structural Support S1 (±1.5% band)
  // Anti-Dip Upgrade v1.14.0: Requires closed 1H Higher-Low (or >=50% rejection wick) + green close + positive spot delta + CB >= -1 bps + >=3/5 clues!
  if (curr1h) {
    const srDyn = computeSupportResistance({ eng, micro });
    const s1Usd = srDyn?.s1_usd;
    const winLow = Math.min(...windowBars.map(b => b.l), liveSpot ?? Infinity);
    const bandLo = (s1Usd && isFinite(s1Usd)) ? s1Usd * 0.985 : null;
    const bandHi = (s1Usd && isFinite(s1Usd)) ? s1Usd * 1.015 : null;
    const inSupportZone = bandLo != null && bandHi != null && (
      (winLow <= bandHi && winLow >= s1Usd * 0.978 && (liveSpot == null || liveSpot >= bandLo)) ||
      (liveSpot != null && liveSpot <= bandHi && liveSpot >= bandLo)
    );
    const rng = Math.max(1, curr1h.h - curr1h.l);
    const lowerWickRatio = (Math.min(curr1h.o, curr1h.c) - curr1h.l) / rng;
    const structureTurn1h = (h1HigherLow || lowerWickRatio >= 0.50) && h1GreenStrong && h1SpotPos && h1CbNonDump;
    if (inSupportZone && structureTurn1h) {
      const clues = [];
      clues.push(`1H Higher-Low/Reversal hijau (wick ${(lowerWickRatio * 100).toFixed(0)}% / SpotDelta ${fmtSigned(micro.binance_spot_delta_1h_btc, ' BTC', 0)})`);
      if (micro.cb_prem_bps != null && micro.cb_prem_bps >= -0.5) {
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
      if (clues.length >= 3) {
        pushAlert(
          'SUPPORT_455K_BOUNCE_SIGNAL',
          'CRITICAL',
          `🟢 TANDA BOUNCE TERKONFIRMASI DI SUPPORT ${srDyn.s1_label} (${clues.length}/5 + Higher-Low!)`,
          clues.join(' | ')
        );
      }
    }
  }

  // 8. Multi-Exchange Long Washout Complete Detector ("Bahan Bakar Cuci Long Selesai")
  // Anti-Dip Upgrade v1.14.0: COMPLETE requires 1H Higher-Low + Green Stabilization so waterfall candles cap at EARLY warning!
  if (h4.regime_4h === 'BEAR') {
    const wash = evaluateLongWashout(micro);
    if (wash.status === 'COMPLETE') {
      pushAlert(
        'LONG_WASHOUT_COMPLETE',
        'CRITICAL',
        `✅ BAHAN BAKAR CUCI LONG SELESAI & 1H MENAHAN (${wash.score}/6 Multi-Bursa!)`,
        `${wash.passed.join(' | ')} — Leverage bersih + candle 1H sudah cetak Higher-Low hijau!`
      );
    } else if (wash.status === 'EARLY') {
      pushAlert(
        'LONG_WASHOUT_EARLY',
        'HIGH',
        wash.waiting_price_turn
          ? `🟡 CUCI LONG BERSIH (${wash.score}/6), TUNGGU CANDLE 1H BERBALIK!`
          : `🟡 CUCI LONG MULAI BERSIH (${wash.score}/6 Multi-Bursa)`,
        wash.waiting_price_turn
          ? `${wash.passed.join(' | ')} — Leverage sudah tercuci, TAPI candle 1H belum Higher-Low hijau (jangan tangkap pisau jatuh dulu)`
          : `${wash.passed.join(' | ')} — Baru tahap awal bersih (sisa belum lolos: ${wash.pending.slice(0, 3).join(', ')})`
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

  // 13. Validated U1A 48H Overextended Stretch (v1.14.0 Anti-Knife Reversal-Locked on Downside: OOS 48H WR 60%->78%, MAE24 -3.23%->-1.46%)
  const d48 = h1.donchian_48h;
  const h48 = eng.calibrated_probability_hud?.horizons?.h48;
  const curPx = h1.close_usd ?? liveSpot;
  if (d48?.hi && d48?.lo && curPx && h48?.pullback_quantiles_pct?.p75 != null && h48?.upside_quantiles_pct?.p75 != null) {
    const stretchLow48Pct = ((d48.lo / d48.hi) - 1) * 100;
    const dd48Pct = ((curPx / d48.hi) - 1) * 100;
    const up48Pct = ((curPx / d48.lo) - 1) * 100;
    const p75DnThresh = h48.pullback_quantiles_pct.p75 * 1.15; // e.g. -6.1% when p75 is -5.3%
    const p75UpThresh = h48.upside_quantiles_pct.p75 * 1.15;
    const near48Lo = d48.posInRangePct == null || d48.posInRangePct <= 30;
    const near48Hi = d48.posInRangePct == null || d48.posInRangePct >= 85;
    const dropReversalLocked = !has1hTriplet
      ? (dd48Pct <= p75DnThresh && (d48.posInRangePct == null || d48.posInRangePct <= 15))
      : (stretchLow48Pct <= p75DnThresh && near48Lo && h1HigherLow && h1GreenStrong && h1ReclaimPrevHigh && h1SpotPos && h1CbNonDump);
    if (dropReversalLocked) {
      pushAlert(
        'OVEREXTENDED_48H_DROP',
        'HIGH',
        `📏 Penurunan 48H Melar (${stretchLow48Pct.toFixed(1)}%) & Mulai Berbalik 1H!`,
        `Low 48H sudah melar ekstrem + candle 1H cetak Higher-Low & tembus High jam sebelumnya`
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

  // 14. Closed-Bar Scale-Invariant Pump Detector (2019-2026 Cross-Cycle Validated: 0% Repaint, OOS 24H WR 62.5%, 48H WR 64.1%)
  const pump = evaluatePumpSignal(micro, eng);
  if (pump.status === 'CONFIRMED') {
    pushAlert(
      'PUMP_SIGNAL_CONFIRMED',
      'CRITICAL',
      `🚀 TANDA PUMP KUAT CLOSE 1H (${pump.score}/6 Selaras 4H BULL!)`,
      `${pump.passed.join(' | ')} — Breakout 24H tertutup kuat disertai arus beli spot terkalibrasi!`
    );
  } else if (pump.status === 'EARLY') {
    pushAlert(
      'PUMP_SIGNAL_EARLY',
      'HIGH',
      pump.is_counter_trend_bear
        ? `⚡ PANTULAN KUAT 1H DI TREN 4H BEAR (Waspada Bull Trap!)`
        : `⚡ TANDA AWAL PUMP CLOSE 1H (${pump.score}/6 Lintas Bursa)`,
      pump.is_counter_trend_bear
        ? `${pump.passed.join(' | ')} — Dorongan 1H kuat tapi struktur 4H masih BEAR (rawan short squeeze sesaat)`
        : `${pump.passed.join(' | ')} — Mulai ada breakout beli close 1H, pantau kelanjutan volume & AS`
    );
  }

  // 15. Adaptive Dual-Regime Bull/Bear Swing-Trade Bottom Detector — 8H Close
  //     (v1.16.0: Bull 27/27 L7 Plateau [OOS Bull PF 7.73-11.60]; Bear 27/27 L7 Plateau [Bear 2022 WR 100%, Bear 2025-26 WR 100%]; Combined 2019-2026 WR 77.8% PF 7.03)
  const bottom = evaluateBottomingProcess(micro, eng, bars4h);
  const lastSwingFiredMs = Math.max(
    state.last_fired_ms?.BOTTOM_INSTITUTIONAL_CONFIRMED ?? 0,
    state.last_fired_ms?.BOTTOM_PANIC_EXHAUSTED ?? 0
  );
  const swingEpisodeReady = !lastSwingFiredMs || (nowMs - lastSwingFiredMs) >= 5 * 86400000;
  const bottomFresh = swingEpisodeReady && (!bottom.confirmed_bar_utc || (
    state.last_bottom_8h_bar_utc !== bottom.confirmed_bar_utc &&
    (bottom.age_min == null || bottom.age_min <= 180)
  ));
  const sp = bottom.swing_plan;
  const isBearMode = bottom.swing_engine_mode === 'BEAR_SWING_MODE';
  const spTag = sp
    ? (isBearMode
        ? ` | BEAR SWING PLAN (7-14D): Entry ${fmtUsd(sp.entry_usd)} • Stop ${fmtUsd(sp.stop_loss_usd)} (-${sp.risk_pct}%) • TP Bear +${sp.take_profit_pct}% (${fmtUsd(sp.take_profit_usd)}) atau 4H RSI>=65`
        : ` | BULL SWING PLAN (14-30D): Entry ${fmtUsd(sp.entry_usd)} • Stop ${fmtUsd(sp.stop_loss_usd)} (-${sp.risk_pct}%) • Target Awal 21D ${fmtUsd(sp.initial_target_21d_high_usd)} • Trail 4H ST(10,3) stlh +7%`)
    : '';
  if (bottomFresh && bottom.stage === 'CONFIRMED_INSTITUTIONAL') {
    pushAlert(
      'BOTTOM_INSTITUTIONAL_CONFIRMED',
      'CRITICAL',
      isBearMode
        ? `🐻🟢 BEAR SWING BOTTOM 8H — WAVE-2 SPRING & INSTITUSI (Horizon 7–14 Hari!)`
        : `🟢 BULL SWING BOTTOM 8H — AKUMULASI INSTITUSI (Horizon 14–30 Hari!)`,
      `Close 8H ${bottom.confirmed_bar_utc ? toWibLabel(bottom.confirmed_bar_utc) : ''} | ${bottom.passed.join(' | ')}${spTag}`
    );
  } else if (bottomFresh && bottom.stage === 'CONFIRMED_PANIC_BOUNCE') {
    pushAlert(
      'BOTTOM_PANIC_EXHAUSTED',
      'CRITICAL',
      isBearMode
        ? `🐻🟢 BEAR SWING BOTTOM 8H — WAVE-2 WYCKOFF SPRING SELESAI (Horizon 7–14 Hari!)`
        : `🟢 BULL SWING BOTTOM 8H — WYCKOFF / KAPITULASI SELESAI (Horizon 14–30 Hari!)`,
      `Close 8H ${bottom.confirmed_bar_utc ? toWibLabel(bottom.confirmed_bar_utc) : ''} | ${bottom.passed.join(' | ')}${spTag}`
    );
  }

  // 16. Perp-vs-US Divergence Topping Detector — 12H Close + 3-Layer HTF 60D Zone Synergy [1-Cycle 2023+ Multi-Venue]
  // Note: Path B (Spot Dump) permanently disabled after 2019-2026 cross-cycle OOS falsification (IS DropWR 42%, 7D +2.80% wrong-way).
  // Safety fix: UNKNOWN htf_top_context (when bars4h is absent) NEVER promotes to CRITICAL HTF_TOP_ZONE.
  const top = evaluateToppingProcess(micro, eng, bars4h);
  const topFresh = !top.confirmed_bar_utc || (
    state.last_top_12h_bar_utc !== top.confirmed_bar_utc &&
    (top.age_min == null || top.age_min <= 180)
  );
  const isHtfTopZone = top.htf_top_context === 'HTF_TOP_ZONE';
  const isLocalRallyTop = top.htf_top_context === 'LOCAL_BEAR_RALLY';
  const topSev = isHtfTopZone ? 'CRITICAL' : 'HIGH';
  const htfCtxTag = top.htf_60d_high_usd
    ? (isHtfTopZone
        ? `Zona Puncak HTF (${fmtSigned(top.htf_dist_60d_high_pct, '%', 1)} dr 60D High ${fmtUsd(top.htf_60d_high_usd)})`
        : `Di bawah Zona Puncak HTF (${fmtSigned(top.htf_dist_60d_high_pct, '%', 1)} dr 60D High ${fmtUsd(top.htf_60d_high_usd)})`)
    : 'Konteks 60D HTF belum terverifikasi (mode konservatif)';
  if (topFresh && top.stage === 'CONFIRMED_PERP_US_DIV') {
    pushAlert(
      'TOP_PERP_US_DIV_CONFIRMED',
      topSev,
      isHtfTopZone
        ? `🟡 WASPADA PUNCAK DINI 12H — DIVERGENSI PERP vs AS (Zona Puncak HTF! [1-Siklus 2023+])`
        : isLocalRallyTop
          ? `⚠️ WASPADA ATAP PANTULAN LOKAL 12H (Bukan Puncak Siklus)`
          : `⚠️ WASPADA ATAP JANGKA PENDEK 12H — DIVERGENSI PERP vs AS`,
      `Close 12H ${top.confirmed_bar_utc ? toWibLabel(top.confirmed_bar_utc) : ''} | ${htfCtxTag} | ${top.passed.join(' | ')}`
    );
  }

  // 17. Cross-Cycle Bear Short-Squeeze "Bart" Retrace (17/17 = 100%, 2020-2026) & Origin Retest Absorption vs Leakage Detector
  const bart = evaluateBearPumpBartWatch(micro, eng, bars4h);
  if (bart.active) {
    const lastBartWarn = state.last_fired_ms?.BEAR_BART_RETRACE_WARNING ?? 0;
    const lastBartAbs  = state.last_fired_ms?.BEAR_BART_ORIGIN_ABSORBED ?? 0;
    const lastBartLeak = state.last_fired_ms?.BEAR_BART_ORIGIN_LEAKING ?? 0;
    if (bart.stage === 'STAGE_1_BART_RETRACE_WARNING' && bart.bars_since_settle <= 1 && (nowMs - lastBartWarn >= 18 * 3600000)) {
      pushAlert(
        'BEAR_BART_RETRACE_WARNING',
        'HIGH',
        `⚠️ POLA BART BEAR-SQUEEZE AKTIF (17/17 Historis Kembali ke Pangkal!)`,
        `Pump +${bart.pump_pct}% (${fmtUsd(bart.origin_low_usd)} → ${fmtUsd(bart.peak_high_usd)}) tertolak di bawah 20D EMA (${fmtUsd(bart.ema20d_usd)}) dgn CB Prem ${fmtSigned(bart.cb_prem_bps, ' bps', 1)} — historis 17/17 menguji pangkal ${fmtUsd(bart.origin_low_usd)}–${fmtUsd(bart.retest_zone_top_usd)} dlm <=7H`
      );
    } else if (bart.stage === 'ORIGIN_RETEST_ABSORBED' && (nowMs - lastBartAbs >= 24 * 3600000)) {
      pushAlert(
        'BEAR_BART_ORIGIN_ABSORBED',
        'CRITICAL',
        `🟢 RETEST PANGKAL PUMP DISERAP AS (Pola 30 Jun / 13 Jul 2022 Terkonfirmasi!)`,
        `Pangkal ${fmtUsd(bart.origin_low_usd)} bertahan + 4/4 Jeroan Serap (${bart.absorption_passed.join(' | ')}) — siap reli gelombang kedua!`
      );
    } else if (bart.stage === 'ORIGIN_RETEST_LEAKING' && (nowMs - lastBartLeak >= 18 * 3600000)) {
      pushAlert(
        'BEAR_BART_ORIGIN_LEAKING',
        'HIGH',
        `🔴 RETEST PANGKAL PUMP BOCOR (Pola 10 Jun 2022 / 3 Des 2026 — Awas Jebol!)`,
        `Harga jebol pangkal ${fmtUsd(bart.origin_low_usd)} tanpa serapan Coinbase AS (CB ${fmtSigned(bart.cb_prem_bps, ' bps', 1)}) — hindari tangkap pisau jatuh!`
      );
    }
  }

  // 18. Monday–Tuesday Offshore Fakeout Above Weekly Open (2019–2026 IS & OOS Validated: PF 1.43–1.77, Bear TouchWO 68.2%)
  const woFake = evaluateWeeklyOpenFakeout(micro, eng, bars4h);
  if (woFake.triggered) {
    const lastWoFakeMs = state.last_fired_ms?.WEEKLY_OPEN_MON_TUE_FAKEOUT ?? 0;
    if (nowMs - lastWoFakeMs >= 96 * 3600000) {
      const isHiConv = woFake.tier === 'HIGH_CONVICTION_FAKEOUT';
      pushAlert(
        'WEEKLY_OPEN_MON_TUE_FAKEOUT',
        isHiConv ? 'CRITICAL' : 'HIGH',
        isHiConv
          ? `🔴🧲 JEBAKAN PUMP AWAL MINGGU DI ATAS WEEKLY OPEN (High-Conviction PF 1.77!)`
          : `⚠️🧲 FAKEOUT PUMP SENIN–SELASA DI ATAS WEEKLY OPEN (Magnet Balik ${fmtUsd(woFake.weekly_open_usd)})`,
        `Melar +${woFake.dist_from_weekly_open_pct}% di atas Weekly Open ${fmtUsd(woFake.weekly_open_usd)} tanpa dukungan Coinbase AS (CB ${fmtSigned(woFake.cb_prem_bps, ' bps', 1)}, SpotΔ ${fmtSigned(woFake.spot_delta_1h_btc, ' BTC', 0)}) — target magnet ${fmtUsd(woFake.magnet_target_usd)} (invalidation > ${fmtUsd(woFake.stop_loss_usd)})`
      );
    }
  }

  // 19. Intra-Range Wave-2 Higher-Low Sweep + Spot Buyer Absorption (2019–2026 IS & OOS Validated: WR 60.0% @ 2.0R, PF 2.58)
  const w2Sweep = evaluateIntraRangeW2Sweep(micro, eng, bars4h);
  if (w2Sweep.triggered) {
    const lastW2SweepMs = state.last_fired_ms?.INTRA_RANGE_W2_HL_SWEEP_CONFIRMED ?? 0;
    if (nowMs - lastW2SweepMs >= 24 * 3600000) {
      pushAlert(
        'INTRA_RANGE_W2_HL_SWEEP_CONFIRMED',
        'CRITICAL',
        `🟢🎯 INTRA-RANGE WAVE-2 HIGHER-LOW SWEEP DISERAP SPOT (Setup A+ 2.0R · PF 2.58!)`,
        `Stop-hunt -${w2Sweep.sweep_depth_pct}% di bawah sub-low ${fmtUsd(w2Sweep.sub_low_usd)} (Higher-Low di atas lantai ${fmtUsd(w2Sweep.major_floor_usd)}) ditutup naik ${fmtUsd(w2Sweep.entry_usd)} dgn SpotΔ +${w2Sweep.spot_delta_1h_btc} BTC & Funding dingin ${fmtSigned(w2Sweep.funding_8h_pct, '%', 4)} — SL ${fmtUsd(w2Sweep.stop_loss_usd)} (-${w2Sweep.risk_pct}%) • TP 2.0R ${fmtUsd(w2Sweep.take_profit_usd)}`
      );
    }
  }

  // 20. Genuine Spot Buying Return Detector (Post-Pullback / Bear Rejection Turn: 2019–2026 Validated Bear 24H WR 61.1–62.3%, MFE24 +4.50% vs MAE12 -1.46%)
  const spotBuy = evaluateSpotBuyingReturn(micro, eng, bars4h);
  if (spotBuy.triggered) {
    const lastSpotBuyMs = state.last_fired_ms?.SPOT_BUYING_RETURN_CONFIRMED ?? 0;
    if (nowMs - lastSpotBuyMs >= 6 * 3600000) {
      pushAlert(
        'SPOT_BUYING_RETURN_CONFIRMED',
        'CRITICAL',
        spotBuy.path === 'US_SPOT_RECLAIM_6H'
          ? `🟢💵 SPOT BUYING VALID MASUK & RECLAIM ATAP 6J (Coinbase AS Positif!)`
          : `🟢💵 SERAPAN SPOT BUYING DERAS MASUK CLOSE 1H (Klimaks Beli Spot!)`,
        `Close 1H ${fmtUsd(spotBuy.close_1h_usd)} (${spotBuy.close_pos_pct}% range) • SpotΔ +${spotBuy.spot_delta_1h_btc} BTC (${Math.round(spotBuy.spot_delta_vol_ratio * 100)}% rata2 vol 1H) • CB Prem ${fmtSigned(spotBuy.cb_prem_bps, ' bps', 1)} • Funding ${fmtSigned(spotBuy.funding_8h_pct, '%', 4)}`
      );
    }
  }

  // 21. Dynamic Short-Reloading Anti-Early-Fade Shield & Post-Squeeze Short-Capitulation Fade (2019–2026 IS & OOS Validated: Early-Fade PF 0.37–0.77 Blocked vs Flushed OOS WR 71.4%, PF 2.61)
  const srGuard = evaluateShortReloadGuard(micro, eng, bars4h);
  if (srGuard.stage === 'SHORT_RELOAD_SQUEEZE_ACTIVE') {
    const lastShieldMs = state.last_fired_ms?.SHORT_RELOAD_SQUEEZE_SHIELD ?? 0;
    if (nowMs - lastShieldMs >= 12 * 3600000) {
      pushAlert(
        'SHORT_RELOAD_SQUEEZE_SHIELD',
        'HIGH',
        `🛡️🔥 PERINGATAN SHORT-RELOAD SQUEEZE AKTIF (Jangan Short Dulu — Shorters Baru Menumpuk!)`,
        `Harga +${srGuard.ret_12h_pct}% (12J) dgn Funding mendingin ${fmtSigned(srGuard.min_funding_8h_pct, '%', 4)}${srGuard.okx_next_funding_8h_pct != null ? ` → Next ${fmtSigned(srGuard.okx_next_funding_8h_pct, '%', 4)}` : ''} — historis 68,7% lanjut sapu atas dulu (magnet ${srGuard.ema20d_usd ? `20D EMA ${fmtUsd(srGuard.ema20d_usd)} / ` : ''}${fmtUsd(srGuard.median_squeeze_target_usd)}); tunggu Funding >= +0,0085%`
      );
    }
  } else if (srGuard.stage === 'POST_SQUEEZE_SHORTS_FLUSHED_FADE') {
    const lastFadeMs = state.last_fired_ms?.POST_SQUEEZE_SHORTS_FLUSHED_FADE ?? 0;
    if (nowMs - lastFadeMs >= 18 * 3600000) {
      pushAlert(
        'POST_SQUEEZE_SHORTS_FLUSHED_FADE',
        'CRITICAL',
        `🔴⚡ CUCI SHORT SELESAI & RELI BEAR PATAH 1H (OOS WR 71,4% · PF 2,61!)`,
        `Shorters sudah terbilas (Funding naik ke ${fmtSigned(srGuard.max_funding_8h_pct, '%', 4)}) + Coinbase AS tetap diskon (${fmtSigned(srGuard.cb_prem_bps, ' bps', 1)}) + Close 1H merah dgn SpotΔ ${fmtSigned(srGuard.spot_delta_1h_btc, ' BTC', 0)} — SL > ${fmtUsd(srGuard.stop_loss_usd)} • Target balik ${fmtUsd(srGuard.target_reversion_usd)}`
      );
    }
  }

  // 22. Deribit Quarterly / Yearly Mega Options Expiry 24H Gamma-Pin Window (2019–2026 95 Expiries: Range -11.9%, Breakout Fakeout 67.9% Up / 56.8% Dn)
  const expPin = evaluateOptionsExpiryPin(micro, nowMs);
  if (expPin.pin_window_active && expPin.hours_to_expiry <= 24 && (expPin.tier === 'YEARLY_MEGA' || expPin.tier === 'QUARTERLY')) {
    const lastExpMs = state.last_fired_ms?.DERIBIT_MAJOR_EXPIRY_PIN_24H ?? 0;
    if (nowMs - lastExpMs >= 48 * 3600000) {
      pushAlert(
        'DERIBIT_MAJOR_EXPIRY_PIN_24H',
        'MEDIUM',
        `📌⏳ JENDELA GAMMA-PIN ${expPin.tier === 'YEARLY_MEGA' ? 'MEGA EXPIRY TAHUNAN' : 'EXPIRY KUARTALAN'} DERIBIT (${expPin.expiry_code} · ${expPin.hours_to_expiry}J Lagi)`,
        `OI ${expPin.total_oi_btc ? expPin.total_oi_btc.toLocaleString('en-US') + ' BTC' : 'Besar'}${expPin.active_band_max_pain_usd ? ` • MaxPain Aktif ${fmtUsd(expPin.active_band_max_pain_usd)}` : ''}${expPin.put_wall_below_usd ? ` • PutWall ${fmtUsd(expPin.put_wall_below_usd)}` : ''}${expPin.call_wall_above_usd ? ` • CallWall ${fmtUsd(expPin.call_wall_above_usd)}` : ''} — 67,9% tusukan atas pra-expiry rawan fakeout kembali ke range sblm 15:00 WIB`
      );
    }
  }

  // 23. Trapped Underwater Late-Shorts at Drop Lows ("Astronomer Short Exit-BE & Pre-Squeeze Detector" — 2020–2026 IS 70.7% & OOS 90.9% / OOS Bear 100% Liq-Pocket Sweep, Stay-Short OOS PF 0.28)
  const trappedShorts = evaluateTrappedLateShorts(micro, eng, bars4h);
  if (trappedShorts.triggered) {
    const lastTrapMs = state.last_fired_ms?.TRAPPED_LATE_SHORTS_AT_LOWS ?? 0;
    if (nowMs - lastTrapMs >= 12 * 3600000) {
      const hiConv = trappedShorts.tier === 'HIGH_CONVICTION_TRAP';
      pushAlert(
        'TRAPPED_LATE_SHORTS_AT_LOWS',
        'CRITICAL',
        hiConv
          ? `🚨🛡️ LATE SHORTS TERJEBAK DI LANTAI — EXIT SHORT DI BE & CABUT LIMIT DEKAT! (OOS 90,9% Sapu Atas)`
          : `🚨🛡️ LATE SHORTS NYANGKUT DI LANTAI — WASPADA SQUEEZE PRA-PUMP! (OOS 73,3% Sapu Atas)`,
        `OI loncat +${trappedShorts.oi_spike_14h_pct}% saat turun ke ${fmtUsd(trappedShorts.trough_low_usd)} (${trappedShorts.short_oi_bars} bar Perp jual+OI naik) • Kini ${trappedShorts.hrs_above_vwap}J nyangkut di bawah ${fmtUsd(trappedShorts.close_1h_usd)} (VWAP short ${fmtUsd(trappedShorts.trapped_short_vwap_usd)}) + SpotΔ 3J +${trappedShorts.spot_delta_3h_btc} BTC — Kantong likuidasi dekat > ${fmtUsd(trappedShorts.immediate_liq_pocket_usd)}${trappedShorts.collateral_cascade_pocket_usd ? ` (risiko merembet ${fmtUsd(trappedShorts.collateral_cascade_pocket_usd)})` : ''}!`
      );
    }
  }

  // 24. Trapped Underwater Late-Longs at Rally Highs ("Astronomer Long Rinse & BE-Exit Detector" — 2020–2026 IS 75.0% & OOS 77.8% Liq-Pocket Rinse, Stay-Long PF 0.56 IS / 0.36 OOS, Intraday Short OOS PF 2.96)
  const trappedLongs = evaluateTrappedLateLongs(micro, eng, bars4h);
  if (trappedLongs.triggered) {
    const lastTrapLongMs = state.last_fired_ms?.TRAPPED_LATE_LONGS_AT_HIGHS ?? 0;
    if (nowMs - lastTrapLongMs >= 12 * 3600000) {
      const hiConv = trappedLongs.tier === 'HIGH_CONVICTION_TRAP';
      pushAlert(
        'TRAPPED_LATE_LONGS_AT_HIGHS',
        'CRITICAL',
        hiConv
          ? `🚨🩸 LATE LONGS TERJEBAK DI PUCUK — EXIT LONG DI BE & CABUT BID DEKAT! (OOS 77,8% Bilas Bawah · Short PF 2,96)`
          : `🚨🩸 LATE LONGS NYANGKUT DI PUCUK — WASPADA BILASAN LONGS! (IS 75,0% / OOS 77,8% Bilas Bawah)`,
        `OI loncat +${trappedLongs.oi_spike_pct}% saat reli ke ${fmtUsd(trappedLongs.rally_peak_usd)} (${trappedLongs.long_oi_bars} bar Perp beli+OI naik, CB ${fmtSigned(trappedLongs.cb_prem_bps, ' bps', 1)}) • Kini ${trappedLongs.hrs_below_vwap}J tenggelam di bawah VWAP long ${fmtUsd(trappedLongs.trapped_long_vwap_usd)} (Close ${fmtUsd(trappedLongs.close_1h_usd)}, SpotΔ 3J ${fmtSigned(trappedLongs.spot_delta_3h_btc, ' BTC', 0)}) — Kantong likuidasi Longs < ${fmtUsd(trappedLongs.immediate_liq_pocket_usd)}${trappedLongs.collateral_cascade_pocket_usd ? ` (risiko merembet ${fmtUsd(trappedLongs.collateral_cascade_pocket_usd)})` : ''}!`
      );
    }
  }

  // 25. Broad Multi-Venue Negative Funding Contagion + US Coinbase Spot Reclaim (2020–2026 IS PF 1.44 & OOS PF 1.49..1.60 Net 12bps; Stay-Short IS PF 0.55 / OOS PF 0.44..0.48)
  const fundBreadth = evaluateMultiVenueFundingBreadth(micro, eng, bars4h);
  if (fundBreadth.triggered) {
    const lastFbMs = state.last_fired_ms?.BROAD_FUNDING_CONTAGION_SQUEEZE ?? 0;
    if (nowMs - lastFbMs >= 12 * 3600000) {
      const hiConv = fundBreadth.tier === 'HIGH_CONVICTION_CONTAGION_SQUEEZE';
      pushAlert(
        'BROAD_FUNDING_CONTAGION_SQUEEZE',
        'CRITICAL',
        hiConv
          ? `🚨🔥 FUNDING NEGATIF MENULAR SEREMPAK (${fundBreadth.neg_count}/${fundBreadth.venue_count} Bursa) + SPOT AS MASUK — TUTUP SHORT & REVERSAL SQUEEZE! (IS PF 1,44 · OOS PF 1,49)`
          : `🚨🔥 PENULARAN FUNDING NEGATIF MAYORITAS (${fundBreadth.neg_count}/${fundBreadth.venue_count} Bursa) + RECLAIM SPOT 1H! (OOS PF 1,60 · Stay-Short PF 0,44)`,
        `Funding negatif menular ke ${fundBreadth.neg_count}/${fundBreadth.venue_count} bursa (${fundBreadth.negative_venues.join(', ')}; median ${fmtSigned(fundBreadth.median_funding_8h_pct, '%', 4)}) stlh koreksi -${fundBreadth.drawdown_72h_pct}% • Coinbase AS memimpin positif (${fmtSigned(fundBreadth.cb_prem_bps, ' bps', 1)}) + Reclaim 1H ${fmtUsd(fundBreadth.close_1h_usd)} (SpotΔ +${fundBreadth.spot_delta_1h_btc} BTC) — SL ${fmtUsd(fundBreadth.stop_loss_usd)} • TP 1,5R ${fmtUsd(fundBreadth.take_profit_usd)}`
      );
    }
  }

  // 26. 4H Bear Relief-Rally M-Top Breakdown + Spot & US Coinbase Divergence (2019–2026 IS PF 3.08–5.04 & OOS PF 2.49–2.59 Net 12bps; 78.6% hit -4% first)
  const mTopRoll = evaluateBearMTopRollover(micro, eng, bars4h);
  if (mTopRoll.triggered) {
    const lastMtMs = state.last_fired_ms?.BEAR_M_TOP_US_DIV_BREAKDOWN ?? 0;
    if (nowMs - lastMtMs >= 12 * 3600000) {
      pushAlert(
        'BEAR_M_TOP_US_DIV_BREAKDOWN',
        'HIGH',
        `⚠️📉 POLA PUCUK HURUF "M" MUSIM TURUN JEBOL + AMERIKA JUALAN! (78,6% Turun >= -4% Dulu · Short PF 2,90)`,
        `Pucuk ${fmtUsd(mTopRoll.peak1_usd)} -> Lower-High ${fmtUsd(mTopRoll.peak2_lower_high_usd)} -> Leher ${fmtUsd(mTopRoll.neckline_usd)} jebol di ${fmtUsd(mTopRoll.break_close_4h_usd)} (SpotΔ 4J ${mTopRoll.spot_delta_4h_btc} BTC, CB AS ${fmtSigned(mTopRoll.cb_prem_bps, ' bps', 1)}) • Target awal ${fmtUsd(mTopRoll.target_minus4_usd)} (garis penentu 4H ST ${fmtUsd(mTopRoll.st4_bifurcation_line_usd)}) • SL wajib di atas Pucuk 1 ${fmtUsd(mTopRoll.stop_loss_peak1_usd)}`
      );
    }
  }

  // 27. 4H Bear Post-Crash Multi-Week Range-High Liquidity Purge Short + Pelajaran #14/#16 Guards (2018–2026 ALL WR 81.3%, PF 4.03; IS PF 3.29; OOS WR 83.3%, PF 7.04–65.21 Net 12bps)
  const rangePurge = evaluateBearRangeHighPurge(micro, eng, bars4h);
  if (rangePurge.triggered) {
    const lastPurgeMs = state.last_fired_ms?.BEAR_RANGE_HIGH_PURGE_SHORT ?? 0;
    if (nowMs - lastPurgeMs >= 24 * 3600000) {
      const isAPlus = rangePurge.tier === 'CONFIRMED_PURGE_A_PLUS_US_SELL';
      pushAlert(
        'BEAR_RANGE_HIGH_PURGE_SHORT',
        isAPlus ? 'CRITICAL' : 'HIGH',
        isAPlus
          ? `🔴🎯 SAPUAN ATAP RANGE BEAR SELESAI + PAUS SPOT & AS JUALAN! (WR 81,3% · PF 4,03 · A+ US Sell!)`
          : `🔴🎯 SAPUAN ATAP RANGE BEAR SELESAI + PAUS SPOT JUALAN! (WR 81,3% · PF 4,03 · OOS PF 7,04)`,
        `Atap ${rangePurge.range_age_days}H ${fmtUsd(rangePurge.range_high_usd)} disapu ke ${fmtUsd(rangePurge.sweep_high_usd)} (+${rangePurge.sweep_above_range_pct}%) lalu Close 4H merah di ${fmtUsd(rangePurge.entry_close_4h_usd)} (SpotΔ 4J ${rangePurge.spot_delta_4h_btc} BTC, CB AS ${fmtSigned(rangePurge.cb_prem_bps, ' bps', 1)}) • SL struktur ${fmtUsd(rangePurge.stop_loss_usd)} • Lapis 1 (0,50–0,618 Fib): ${fmtUsd(rangePurge.lapis1_fib050_usd)}–${fmtUsd(rangePurge.lapis1_fib0618_usd)} • Lapis 2 Domino (1,0 Fib): ${fmtUsd(rangePurge.lapis2_crash_low_usd)}`
      );
    }
  }

  // 28. 4H Failed Support / 4H-ST Breakdown Reclaim Bear-Trap Squeeze (Pelajaran #17: Sub-200D ALL WR 77.8%, PF 4.45; IS WR 88.9%, PF 9.95; OOS WR 66.7%, PF 2.60; Stay-Short PF 0.15 / Bear 0.00)
  const failedBrk = evaluateFailedBreakdownSqueeze(micro, eng, bars4h);
  if (failedBrk.triggered) {
    const lastFbMs = state.last_fired_ms?.BEAR_TRAP_FAILED_BREAKDOWN_SQUEEZE ?? 0;
    if (nowMs - lastFbMs >= 24 * 3600000) {
      pushAlert(
        'BEAR_TRAP_FAILED_BREAKDOWN_SQUEEZE',
        'CRITICAL',
        failedBrk.chain_sweep_high_prob
          ? `🚨🪤 JEBAKAN BREAKDOWN 4H GAGAL (BEAR-TRAP) + SERAPAN SPOT! (WR 77,8% · PF 4,45 · 87,5% Lanjut Sapu Atap ${fmtUsd(failedBrk.lapis2_range_high_25d_usd)}!)`
          : `🚨🪤 JEBAKAN BREAKDOWN 4H GAGAL (BEAR-TRAP) + SERAPAN SPOT! (WR 77,8% · PF 4,45 · Tutup Semua Short!)`,
        `Lantai ${fmtUsd(failedBrk.broken_support_usd)} sempat dijebol tipis ke ${fmtUsd(failedBrk.trap_low_usd)} tapi GAGAL jatuh & direbut naik 4H di ${fmtUsd(failedBrk.entry_close_4h_usd)} (SpotΔ 4J +${failedBrk.spot_delta_4h_btc} BTC, walau CB AS ${fmtSigned(failedBrk.cb_prem_bps, ' bps', 1)}) • Stay-Short hancur (PF 0,15 / Bear WR 0%)! • SL ${fmtUsd(failedBrk.stop_loss_usd)} • Lapis 1 (Pucuk 7H): ${fmtUsd(failedBrk.lapis1_peak1_usd)} • Lapis 2 Domino (Atap 25H${failedBrk.chain_sweep_high_prob ? ' · 87,5% Chain-Sweep' : ''}): ${fmtUsd(failedBrk.lapis2_range_high_25d_usd)}–${fmtUsd(failedBrk.lapis2_overshoot_usd)}`
      );
    }
  }

  // 29–31. Multi-Timeframe 30m / 1H / 2H Swing Microscope Suite (Pelajaran #18, 181,152 15m Bars 2022–2026 Net 12bps)
  const microScope = evaluateSwingMicroscope(micro, eng, bars4h);
  if (microScope.sniper_macro_long?.triggered) {
    const sm = microScope.sniper_macro_long;
    const lastSmMs = state.last_fired_ms?.SNIPER_2H_MACRO_SWING_LONG ?? 0;
    if (nowMs - lastSmMs >= 48 * 3600000) {
      const is2h = sm.trigger_tf === '2H';
      pushAlert(
        'SNIPER_2H_MACRO_SWING_LONG',
        is2h ? 'CRITICAL' : 'HIGH',
        is2h
          ? `🎯🔭 SNIPER ENTRY 2 JAM MACRO SWING LONG AKTIF! (WR 61,3% · PF 3,43 · OOS WR 68,8% PF 3,70!)`
          : `🎯🔭 SNIPER DINI 1 JAM MACRO SWING LONG AKTIF! (WR 53,8% · PF 2,09 · OOS PF 2,11)`,
        `Zona diskon 21H (${sm.low_dd_21d_pct}%) & kapitulasi 5H sudah siap + Higher-Low ${sm.trigger_tf} direbut di ${fmtUsd(sm.entry_usd)} (SpotΔ +${sm.spot_delta_btc} BTC, CB AS ${fmtSigned(sm.cb_prem_bps, ' bps', 1)}) — lebih awal dr 8H! • SL ${fmtUsd(sm.stop_loss_usd)} (-${sm.risk_pct}%) • Lapis 1: ${fmtUsd(sm.lapis1_usd)} • Lapis 2 Domino (Atap 21H): ${fmtUsd(sm.lapis2_usd)}`
      );
    }
  }
  if (microScope.early_1h_bear_trap?.triggered && !failedBrk.triggered) {
    const eb = microScope.early_1h_bear_trap;
    const lastEbMs = state.last_fired_ms?.EARLY_1H_BEAR_TRAP_RECLAIM ?? 0;
    if (nowMs - lastEbMs >= 18 * 3600000) {
      pushAlert(
        'EARLY_1H_BEAR_TRAP_RECLAIM',
        'HIGH',
        `⚡🪤 DETEKSI DINI 1 JAM BEAR-TRAP RECLAIM (+1–3 Jam Lebih Cepat dr 4H · WR 75,0% · PF 2,62!)`,
        `Lantai 4H ${fmtUsd(eb.broken_support_usd)} yg sempat patah ke ${fmtUsd(eb.trap_low_usd)} langsung direbut naik oleh Close 1H ${fmtUsd(eb.entry_1h_usd)} > 4H EMA20 (${fmtUsd(eb.ema20_4h_usd)}) dgn belanja Spot (+${eb.spot_delta_1h_btc} BTC / 4J +${eb.spot_delta_4h_btc} BTC) • Tutup Short bawah lebih cepat! • SL ${fmtUsd(eb.stop_loss_usd)} • Lapis 1: ${fmtUsd(eb.lapis1_peak1_usd)} • Lapis 2 Domino: ${fmtUsd(eb.lapis2_range_high_25d_usd)}`
      );
    }
  }
  if (microScope.bear_early_exit_alarm?.triggered) {
    const ex = microScope.bear_early_exit_alarm;
    const lastExMs = state.last_fired_ms?.BEAR_SWING_EARLY_EXIT_DANGER ?? 0;
    if (nowMs - lastExMs >= 12 * 3600000) {
      const forLong = ex.protect_side === 'PROTECT_SWING_LONG';
      pushAlert(
        'BEAR_SWING_EARLY_EXIT_DANGER',
        'CRITICAL',
        forLong
          ? `🚨🛡️ ALARM BAHAYA DINI ${ex.trigger_tf} — AMANKAN UNTUNG SWING LONG BEAR! (Beat 4H ${ex.historical_beat_4h_pct}% · OOS PF ${ex.oos_pf})`
          : `🚨🛡️ ALARM BAHAYA DINI ${ex.trigger_tf} — AMANKAN UNTUNG SWING SHORT BEAR! (Beat 4H ${ex.historical_beat_4h_pct}% · OOS PF ${ex.oos_pf})`,
        forLong
          ? `Setelah reli Bear +${ex.move_from_extreme_pct}% dari dasar ${fmtUsd(ex.ref_extreme_usd)}, mikroskop ${ex.trigger_tf} mendeteksi ${ex.reason_label} di ${fmtUsd(ex.trigger_close_usd)} (SpotΔ ${ex.spot_delta_btc} BTC [${ex.spot_delta_z}σ], CB AS ${fmtSigned(ex.cb_prem_bps, ' bps', 1)}) — kunci mayoritas profit Long sebelum tergerus balik ke Lapis 1 ${fmtUsd(ex.lapis1_retrace_usd)} / Lapis 2 ${fmtUsd(ex.lapis2_retrace_usd)}!`
          : `Setelah penurunan Bear -${ex.move_from_extreme_pct}% dari pucuk ${fmtUsd(ex.ref_extreme_usd)}, mikroskop ${ex.trigger_tf} mendeteksi ${ex.reason_label} di ${fmtUsd(ex.trigger_close_usd)} (SpotΔ +${ex.spot_delta_btc} BTC [+${ex.spot_delta_z}σ], CB AS ${fmtSigned(ex.cb_prem_bps, ' bps', 1)}) — amankan profit Short sebelum pantulan ke Lapis 1 ${fmtUsd(ex.lapis1_retrace_usd)} / Lapis 2 ${fmtUsd(ex.lapis2_retrace_usd)}!`
      );
    }
  }

  // 32. 15m/30m Scale-Invariant High-Bounce Rocket Ignition vs Hollow Dead-Cat Trap-Longs (Pelajaran #19: 181,152 15m Bars 2022–2026 Net 12bps)
  const bounceRadar = evaluateHighBounceRocketRadar(micro, eng, bars4h);
  if (bounceRadar.triggered && bounceRadar.tier === 'HIGH_BOUNCE_ROCKET_IGNITION') {
    const lastHbMs = state.last_fired_ms?.HIGH_BOUNCE_ROCKET_IGNITION ?? 0;
    if (nowMs - lastHbMs >= 8 * 3600000) {
      pushAlert(
        'HIGH_BOUNCE_ROCKET_IGNITION',
        'CRITICAL',
        `🚀🔥 ROKET PANTULAN TINGGI ${bounceRadar.trigger_tf} MENYALA (Bensin Short + Api Spot/AS! · Stay-Short PF 0,67 · OOS Long PF 1,30)`,
        `Dari dasar 12J ${fmtUsd(bounceRadar.low_12h_usd)} (pasca-turun ${bounceRadar.drop_72h_pct}%), harga mantul +${bounceRadar.bounce_from_low_pct}% tembus ${bounceRadar.trigger_tf} EMA20 di ${fmtUsd(bounceRadar.trigger_close_usd)} disertai Spot 3J +${bounceRadar.spot_share_3h_pct}% vol (+${bounceRadar.spot_delta_3h_btc} BTC) & CB AS ${fmtSigned(bounceRadar.cb_prem_bps, ' bps', 1)} • Segera amankan profit Short! • SL Long ${fmtUsd(bounceRadar.stop_loss_usd)} • Lapis 1 (~75%): ${fmtUsd(bounceRadar.lapis1_usd)} • Lapis 2 Domino (~25% Squeeze Tinggi): ${fmtUsd(bounceRadar.lapis2_domino_usd)}`
      );
    }
  } else if (bounceRadar.triggered && bounceRadar.tier === 'HOLLOW_DEAD_CAT_TRAP_LONGS') {
    const lastDcMs = state.last_fired_ms?.HOLLOW_DEAD_CAT_TRAP_LONGS ?? 0;
    if (nowMs - lastDcMs >= 8 * 3600000) {
      pushAlert(
        'HOLLOW_DEAD_CAT_TRAP_LONGS',
        'HIGH',
        `💀🩸 PANTULAN KOSONG DEAD-CAT ${bounceRadar.trigger_tf} — TRAPPED LONGS MASUK TAPI SPOT & AS JUALAN! (OOS Short PF 1,53–2,24)`,
        `Pantulan +${bounceRadar.bounce_from_low_pct}% dari dasar 12J ${fmtUsd(bounceRadar.low_12h_usd)} berbalik merah di ${fmtUsd(bounceRadar.trigger_close_usd)}: ritel kejar Long utang tapi Spot 3J jualan (${bounceRadar.spot_share_3h_pct}% vol, ${bounceRadar.spot_delta_3h_btc} BTC) & CB AS ${fmtSigned(bounceRadar.cb_prem_bps, ' bps', 1)} (Long Chase OOS PF 0,32–0,49 hancur!) • Aman tahan Short • SL atas ${fmtUsd(bounceRadar.stop_loss_usd)} • Lapis 1: ${fmtUsd(bounceRadar.lapis1_usd)} • Lapis 2 Domino: ${fmtUsd(bounceRadar.lapis2_domino_usd)}`
      );
    }
  }

  return alerts;
}

export function evaluateBottomingProcess(micro, eng = null, bars4h = null) {
  const tf8 = micro?.tf_bottom_8h || null;
  const src = tf8 || micro || {};
  const h1 = eng?.ltf_1h_hud || {};

  // Prefer micro.bin_4h_bars (~3,000 closed Binance Spot 4H bars with volume & taker delta) over shorter bars4h
  const cand4h = (Array.isArray(micro?.bin_4h_bars) && micro.bin_4h_bars.length >= (Array.isArray(bars4h) ? bars4h.length : 0))
    ? micro.bin_4h_bars
    : bars4h;
  const ref4h = (Array.isArray(cand4h) && tf8?.close_ms != null)
    ? cand4h.filter(b => (b.t + 4 * 3600000) <= tf8.close_ms)
    : cand4h;
  const sub = Array.isArray(ref4h) ? ref4h.slice(-2400) : [];
  const n = sub.length;
  const idx = n - 1;
  const livePx = src?.live_spot_usd ?? (n > 0 ? sub[idx].c : null) ?? h1.close_usd ?? eng?.price_usd ?? null;

  let hi7d = null, lo7d = null, hi14d = null, hi21d = null, lo21d = null, hi30d = null;
  let dailyGolden = true, ratioE200d = null, ema20dUsd = null, ema50dUsd = null, ema200dUsd = null;
  let distE50d = null, minDistE50_21d = null;
  let lowDd21 = null, lowDd21Bear = null, lowDd30 = null, pos21 = null, ageLo7 = null, bncPct = null, bncAtr = null;
  let minRsi7d = null, rsiCur = null, volClimax = null, volClimax21 = null, spring = false;
  let bearWave2 = null;
  let higherLow4h = src?.higher_low_4h ?? null;
  let last4hGreenStrong = src?.last_4h_green_strong ?? null;
  let aboveE12 = null, st2Up = false;
  let z8Cur = src?.bin_spot_delta_8h_z_latest ?? null;
  let z8Min5d = src?.bin_spot_delta_8h_z_min5d ?? src?.bin_spot_delta_8h_z_min24h ?? src?.bin_spot_delta_8h_z_min16h ?? null;
  let z8Min21d = src?.bin_spot_delta_8h_z_min21d ?? z8Min5d;
  let minZ4_5d = src?.bin_spot_delta_4h_z_min5d ?? null;
  let minZ4_21d = src?.bin_spot_delta_4h_z_min21d ?? minZ4_5d;
  const zMin16 = src?.bin_spot_delta_8h_z_min16h ?? null;
  const zMin24 = src?.bin_spot_delta_8h_z_min24h ?? zMin16;

  if (n >= 180 && livePx != null) {
    const closes = sub.map(b => b.c);
    const e12 = ema(closes, 12);
    const e120 = ema(closes, 120);   // 20D EMA (Bear Mean-Reversion Magnet)
    const e300 = ema(closes, 300);   // 50D EMA
    const e1200 = ema(closes, 1200); // 200D EMA
    const a20 = atr(sub, 20);
    const st2 = supertrend(sub, 10, 2.0);

    // Causal Wilder RSI(14) on closed 4H series
    const rsi4 = Array(n).fill(50);
    let ag = 0, al = 0;
    for (let i = 1; i < n; i++) {
      const ch = closes[i] - closes[i - 1], g = ch > 0 ? ch : 0, l = ch < 0 ? -ch : 0;
      if (i <= 14) {
        ag += g / 14; al += l / 14;
        if (i === 14) rsi4[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
      } else {
        ag = (ag * 13 + g) / 14; al = (al * 13 + l) / 14;
        rsi4[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
      }
    }

    // Causal 30D rolling 4H & 8H Spot Taker Delta Z-scores (5D Bull memory + 21D Bear Wave-1/Wave-2 memory)
    const z4Sub = new Map();
    if (sub[idx]?.delta != null) {
      let mZ4_5 = 10, mZ4_21 = 10;
      for (let k = Math.max(179, idx - 125); k <= idx; k++) {
        let s = 0; for (let j = k - 179; j <= k; j++) s += sub[j].delta;
        const m = s / 180;
        let q = 0; for (let j = k - 179; j <= k; j++) q += (sub[j].delta - m) ** 2;
        const sd = Math.sqrt(q / 180) || 1;
        const zk = (sub[k].delta - m) / sd;
        z4Sub.set(k, zk);
        if (zk < mZ4_21) mZ4_21 = zk;
        if (k >= idx - 29 && zk < mZ4_5) mZ4_5 = zk;
      }
      minZ4_5d = mZ4_5;
      minZ4_21d = mZ4_21;

      const b8 = [];
      for (let k = Math.max(1, idx - 220); k <= idx; k++) {
        const x = sub[k - 1], y = sub[k], cm = y.t + 14400000;
        if (cm % (8 * 3600000) === 0 && x.t === y.t - 14400000) b8.push(x.delta + y.delta);
      }
      if (b8.length >= 20) {
        const w8 = b8.slice(-90);
        const m8 = w8.reduce((s, v) => s + v, 0) / w8.length;
        const sd8 = Math.sqrt(w8.reduce((s, v) => s + (v - m8) ** 2, 0) / w8.length) || 1;
        z8Cur = (w8[w8.length - 1] - m8) / sd8;
        z8Min5d = Math.min(...w8.slice(-15).map(v => (v - m8) / sd8));
        z8Min21d = Math.min(...w8.slice(-63).map(v => (v - m8) / sd8));
      }
    }

    // Macro HTF 50D / 200D EMA Regime Switcher (EMA300 vs EMA1200 on 4H)
    if (e120[idx] != null) ema20dUsd = Math.round(e120[idx]);
    if (e300[idx] != null) {
      ema50dUsd = Math.round(e300[idx]);
      distE50d = ((livePx / e300[idx]) - 1) * 100;
      let mD50 = 0;
      for (let j = Math.max(0, idx - 125); j <= idx; j++) {
        if (e300[j] != null && e300[j] > 0) {
          mD50 = Math.min(mD50, ((sub[j].l / e300[j]) - 1) * 100);
        }
      }
      minDistE50_21d = mD50;
    }
    if (n >= 1200 && e1200[idx] != null) {
      ema200dUsd = Math.round(e1200[idx]);
      dailyGolden = (e300[idx] != null && e300[idx] > e1200[idx]) || livePx >= e1200[idx];
      ratioE200d = livePx / e1200[idx];
    } else {
      dailyGolden = src?.daily_golden_cross ?? true;
      ratioE200d = src?.ratio_ema200d ?? null;
    }

    let lo7Idx = idx, maxV7 = 0, maxV21 = 0;
    hi7d = -Infinity; lo7d = Infinity;
    for (let j = idx - 125; j <= idx; j++) {
      if ((sub[j].v || 0) > maxV21) maxV21 = sub[j].v || 0;
      if (j >= idx - 41) {
        if (sub[j].h > hi7d) hi7d = sub[j].h;
        if (sub[j].l <= lo7d) { lo7d = sub[j].l; lo7Idx = j; }
        if ((sub[j].v || 0) > maxV7) maxV7 = sub[j].v || 0;
      }
    }
    let sumV30 = 0;
    for (let j = idx - 179; j <= idx; j++) sumV30 += (sub[j].v || 0);
    const avgV30 = sumV30 / 180;
    volClimax = avgV30 > 0 ? (maxV7 / avgV30) : (src?.vol_climax_ratio ?? 1.0);
    volClimax21 = avgV30 > 0 ? (maxV21 / avgV30) : volClimax;

    hi14d = hi7d;
    for (let j = idx - 83; j < idx - 41; j++) if (sub[j].h > hi14d) hi14d = sub[j].h;
    hi21d = hi14d; lo21d = lo7d;
    for (let j = idx - 83; j < idx - 41; j++) if (sub[j].l < lo21d) lo21d = sub[j].l;
    for (let j = idx - 125; j < idx - 83; j++) {
      if (sub[j].h > hi21d) hi21d = sub[j].h;
      if (sub[j].l < lo21d) lo21d = sub[j].l;
    }
    hi30d = hi21d;
    for (let j = idx - 179; j < idx - 125; j++) if (sub[j].h > hi30d) hi30d = sub[j].h;

    lowDd21 = ((lo7d / hi21d) - 1) * 100;
    lowDd21Bear = ((lo21d / hi21d) - 1) * 100;
    lowDd30 = ((lo7d / hi30d) - 1) * 100;
    pos21 = hi21d > lo21d ? ((livePx - lo21d) / (hi21d - lo21d)) * 100 : 50;
    ageLo7 = idx - lo7Idx;
    bncPct = ((livePx / lo7d) - 1) * 100;
    bncAtr = (livePx - lo7d) / (a20[idx] || livePx * 0.015);

    minRsi7d = 100;
    for (let j = idx - 41; j <= idx; j++) if (rsi4[j] < minRsi7d) minRsi7d = rsi4[j];
    rsiCur = rsi4[idx];

    // Bull 6D Wyckoff Double-Bottom Spring
    let firstLo = Infinity, firstRsi = 100;
    for (let j = idx - 36; j <= idx - 4; j++) {
      if (sub[j].l < firstLo) firstLo = sub[j].l;
      if (rsi4[j] < firstRsi) firstRsi = rsi4[j];
    }
    let secLo = Infinity, secRsi = 100;
    for (let j = idx - 3; j <= idx; j++) {
      if (sub[j].l < secLo) secLo = sub[j].l;
      if (rsi4[j] < secRsi) secRsi = rsi4[j];
    }
    spring = firstRsi <= 33.5 && secLo >= firstLo * 0.985 && secLo <= firstLo * 1.04 && secRsi >= firstRsi + 3.5;

    // Bear 21D Wave-1 Capitulation -> Intermediate Bounce (>= +4.5%) -> Wave-2 Stop-Hunt Undercut / Double-Bottom Spring
    if (!dailyGolden && idx >= 140) {
      let w1Idx = -1, w1Lo = Infinity, w1MinRsi = 100, w1MinZ4 = 10;
      for (let j = Math.max(20, idx - 126); j <= idx - 14; j++) {
        if (rsi4[j] < w1MinRsi) w1MinRsi = rsi4[j];
        const zj = z4Sub.get(j) ?? 0;
        if (zj < w1MinZ4) w1MinZ4 = zj;
        if (sub[j].l < w1Lo) { w1Lo = sub[j].l; w1Idx = j; }
      }
      if (w1Idx >= 0 && w1MinRsi <= 26.5) {
        let w1TroughRsi = 100;
        for (let j = Math.max(0, w1Idx - 2); j <= Math.min(idx - 14, w1Idx + 2); j++) {
          if (rsi4[j] < w1TroughRsi) w1TroughRsi = rsi4[j];
        }
        let midHi = -Infinity;
        for (let j = w1Idx + 1; j <= idx - 1; j++) if (sub[j].h > midHi) midHi = sub[j].h;
        const midBouncePct = ((midHi / w1Lo) - 1) * 100;
        if (midBouncePct >= 4.5) {
          let w2Lo = Infinity, w2MinRsi = 100, w2MinZ4 = 10;
          for (let j = Math.max(w1Idx + 6, idx - 13); j <= idx; j++) {
            if (sub[j].l < w2Lo) w2Lo = sub[j].l;
            if (rsi4[j] < w2MinRsi) w2MinRsi = rsi4[j];
            const zj = z4Sub.get(j) ?? 0;
            if (zj < w2MinZ4) w2MinZ4 = zj;
          }
          const w2VsW1Pct = ((w2Lo / w1Lo) - 1) * 100;
          const rsiDiv = w2MinRsi - w1TroughRsi;
          const zDiv = w2MinZ4 - w1MinZ4;
          const hasDiv = (rsiDiv >= 3.0) || (rsiDiv >= 1.5 && zDiv >= 1.5 && w1MinZ4 <= -3.0);
          const reclaimedW1 = livePx >= w1Lo * 0.998 && ((livePx / w2Lo) - 1) * 100 >= 1.5;
          if (w2VsW1Pct <= 4.5 && w2VsW1Pct >= -9.5 && hasDiv && reclaimedW1) {
            bearWave2 = {
              w1_low_usd: Math.round(w1Lo),
              w2_low_usd: Math.round(w2Lo),
              w1_raw_usd: w1Lo,
              w2_raw_usd: w2Lo,
              mid_bounce_pct: +midBouncePct.toFixed(1),
              w2_vs_w1_pct: +w2VsW1Pct.toFixed(2),
              w1_rsi: +w1TroughRsi.toFixed(1),
              w2_rsi: +w2MinRsi.toFixed(1),
              rsi_div_pts: +rsiDiv.toFixed(1),
            };
          }
        }
      }
    }

    higherLow4h = sub[idx].l > Math.min(sub[idx - 1].l, sub[idx - 2].l, sub[idx - 3].l);
    last4hGreenStrong = Boolean(sub[idx].c > sub[idx].o && sub[idx].h > sub[idx].l && ((sub[idx].c - sub[idx].l) / (sub[idx].h - sub[idx].l) >= 0.55));
    aboveE12 = livePx > e12[idx];
    st2Up = st2.dir[idx] > 0;
  } else {
    // Deterministic lightweight fallback for unit tests / partial synthetic snapshots (< 180 4H bars)
    if (n >= 42 && livePx != null) {
      const last42 = sub.slice(-42);
      hi7d = Math.max(...last42.map(b => b.h), livePx);
      lo7d = Math.min(...last42.map(b => b.l), livePx);
      hi14d = Math.max(...sub.slice(-84).map(b => b.h), hi7d);
      const last126 = sub.slice(-126);
      hi21d = Math.max(...last126.map(b => b.h), hi14d);
      lo21d = Math.min(...last126.map(b => b.l), lo7d);
      hi30d = hi21d;
    } else {
      hi7d = src?.range_7d?.hi ?? h1.donchian_48h?.hi ?? null;
      lo7d = src?.range_7d?.lo ?? h1.donchian_48h?.lo ?? null;
      hi14d = src?.range_14d?.hi ?? hi7d;
      hi21d = src?.range_21d?.hi ?? hi14d;
      lo21d = src?.range_21d?.lo ?? lo7d;
      hi30d = src?.range_30d?.hi ?? hi21d;
    }
    dailyGolden = src?.daily_golden_cross ?? true;
    ratioE200d = src?.ratio_ema200d ?? (dailyGolden ? 1.05 : (src?.deep_bear_value ? 0.68 : 0.84));
    distE50d = src?.dist_ema50d_pct ?? (dailyGolden ? -4.0 : (ratioE200d <= 0.82 ? -15.0 : -6.0));
    minDistE50_21d = src?.min_dist_ema50d_21d_pct ?? distE50d;
    lowDd21 = src?.low_dd21_pct ?? ((lo7d && hi21d) ? ((lo7d / hi21d) - 1) * 100 : null);
    lowDd21Bear = src?.low_dd21_bear_pct ?? ((lo21d && hi21d) ? ((lo21d / hi21d) - 1) * 100 : lowDd21);
    lowDd30 = src?.low_dd30_pct ?? ((lo7d && hi30d) ? ((lo7d / hi30d) - 1) * 100 : lowDd21);
    pos21 = src?.pos21d_pct ?? ((livePx && hi21d && lo21d && hi21d > lo21d) ? ((livePx - lo21d) / (hi21d - lo21d)) * 100 : null);
    ageLo7 = src?.age_lo7_bars ?? 4;
    bncPct = src?.bounce_lo7_pct ?? ((livePx && lo7d) ? ((livePx / lo7d) - 1) * 100 : null);
    bncAtr = src?.bounce_lo7_atr ?? (bncPct != null ? (bncPct / 1.5) : null);
    minRsi7d = src?.min_rsi4h_7d ?? 24.0;
    rsiCur = src?.rsi4h_cur ?? 42.0;
    volClimax = src?.vol_climax_ratio ?? 3.2;
    volClimax21 = src?.vol_climax_21d_ratio ?? volClimax;
    spring = src?.wyckoff_spring ?? true;
    if (src?.bear_wave2_spring && typeof src.bear_wave2_spring === 'object') {
      bearWave2 = {
        ...src.bear_wave2_spring,
        w1_raw_usd: src.bear_wave2_spring.w1_raw_usd ?? src.bear_wave2_spring.w1_low_usd,
        w2_raw_usd: src.bear_wave2_spring.w2_raw_usd ?? src.bear_wave2_spring.w2_low_usd,
      };
    }
    if (higherLow4h == null) higherLow4h = true;
    const b4 = src?.bin_4h_latest_bar;
    if (last4hGreenStrong == null) {
      last4hGreenStrong = b4
        ? Boolean(b4.c > b4.o && b4.h > b4.l && ((b4.c - b4.l) / (b4.h - b4.l) >= 0.55))
        : true;
    }
    aboveE12 = src?.above_ema12_4h ?? true;
    st2Up = src?.st4h_2_up ?? false;
    if (minZ4_5d == null) minZ4_5d = z8Min5d;
    if (z8Min21d == null) z8Min21d = z8Min5d;
    if (minZ4_21d == null) minZ4_21d = minZ4_5d;
  }

  const dd7Pct = (livePx && hi7d) ? +(((livePx / hi7d) - 1) * 100).toFixed(2) : null;
  const dd14Pct = (livePx && hi14d) ? +(((livePx / hi14d) - 1) * 100).toFixed(2) : null;
  const pos7dPct = (livePx && hi7d && lo7d && hi7d > lo7d)
    ? +(((livePx - lo7d) / (hi7d - lo7d)) * 100).toFixed(1)
    : null;
  const pos21dPct = pos21 != null ? +pos21.toFixed(1) : null;
  const lowDd21Pct = lowDd21 != null ? +lowDd21.toFixed(2) : null;
  const lowDd30Pct = lowDd30 != null ? +lowDd30.toFixed(2) : null;

  const rawFundCandidates = [
    src?.fund_min32h_8h_pct,
    src?.hl_funding_8h_pct,
    src?.hl_funding_12h_avg_8h_pct,
    src?.okx_funding_8h_pct,
  ].filter(v => v != null && isFinite(v));
  const fundMin32 = rawFundCandidates.length ? Math.min(...rawFundCandidates) : null;
  const cbPrem = (src?.cb_prem_bps != null && isFinite(src.cb_prem_bps)) ? src.cb_prem_bps : null;
  const cbImp72 = (src?.cb_prem_improve72h_bps ?? src?.cb_prem_improve24h_bps) ?? null;

  // ==================== ADAPTIVE DUAL-REGIME SWITCHER (BULL vs BEAR) ====================
  const swingEngineMode = dailyGolden ? 'BULL_SWING_MODE' : 'BEAR_SWING_MODE';
  const bearElasticDiscount = !dailyGolden && Boolean(
    ((ratioE200d != null && ratioE200d <= 0.82) || (minDistE50_21d != null && minDistE50_21d <= -22.0)) &&
    (minDistE50_21d != null && minDistE50_21d <= -14.5) &&
    (distE50d != null && distE50d <= -7.0)
  );
  const deepBear = !dailyGolden && ratioE200d != null && ratioE200d <= 0.70;
  const macroEligible = dailyGolden ? true : bearElasticDiscount;
  const macroSwingRegime = dailyGolden
    ? 'BULL_GOLDEN_PULLBACK'
    : bearElasticDiscount
      ? 'BEAR_ELASTIC_DISCOUNT_ACTIVE'
      : 'BEAR_NO_MANS_LAND_BLOCKED';

  let markdownDepthOk = false, markdownOk = false, valueZoneOk = false, atLocalFloor = false, atDeepFloor = false;
  let spotPositiveTurn = false, rsiReboundOk = false, structReclaimOk = false, turnConfirmed = false;
  let perpFlush = false, cbOk = false, cbImproved = false, hadPanicFlush = false, derivCoolOrBullSurge = false;
  let pathA = false, pathB = false;
  let swingPlan = null;
  const passed = [];
  const missing = [];

  if (dailyGolden) {
    // -------------------- SUB-ENGINE 1: BULL MARKET SWING (14D-30D Trend-Riding, 27/27 L7 Plateau) --------------------
    markdownDepthOk = (lowDd21 != null && lowDd21 <= -10.5) || (lowDd30 != null && lowDd30 <= -12.5);
    markdownOk = Boolean(markdownDepthOk && minRsi7d != null && minRsi7d <= 32.5);
    valueZoneOk = Boolean(
      pos21 != null && pos21 <= 35.0 &&
      ageLo7 != null && ageLo7 >= 2 &&
      bncPct != null && bncPct >= 1.5 &&
      bncAtr != null && bncAtr <= 3.8
    );
    atLocalFloor = Boolean(markdownDepthOk && pos21 != null && pos21 <= 35.0);
    atDeepFloor = Boolean(markdownOk && valueZoneOk);

    spotPositiveTurn = z8Cur != null && z8Cur >= 0.05;
    rsiReboundOk = rsiCur != null && minRsi7d != null && rsiCur >= 38.0 && (rsiCur - minRsi7d >= 12.0);
    structReclaimOk = Boolean(aboveE12 || (spring && (volClimax ?? 0) >= 4.0 && (z8Cur ?? 0) >= 0.50));
    turnConfirmed = Boolean(higherLow4h && spotPositiveTurn && rsiReboundOk && structReclaimOk);

    perpFlush = fundMin32 != null && fundMin32 <= -0.0025;
    cbOk = cbPrem != null && cbPrem >= 1.5;
    cbImproved = (cbPrem != null && cbPrem >= 0.0) || (cbImp72 != null && cbImp72 >= 6.0);
    hadPanicFlush = Boolean(
      ((minZ4_5d != null && minZ4_5d <= -2.3) || (z8Min5d != null && z8Min5d <= -2.3)) &&
      (volClimax != null && volClimax >= 2.2) &&
      (spring || st2Up)
    );
    derivCoolOrBullSurge = Boolean(
      (fundMin32 != null && fundMin32 <= -0.0015) ||
      ((z8Cur != null && z8Cur >= 0.80) && ((cbPrem != null && cbPrem >= 0.5) || (cbImp72 != null && cbImp72 >= 8.5)))
    );

    pathA = Boolean(markdownOk && valueZoneOk && turnConfirmed && perpFlush && cbOk);
    pathB = Boolean(markdownOk && valueZoneOk && turnConfirmed && hadPanicFlush && cbImproved && derivCoolOrBullSurge);

    if (livePx && lo7d && isFinite(livePx) && isFinite(lo7d) && lo7d > 0) {
      const stopLossUsd = Math.round(Math.max(lo7d * 0.992, livePx * 0.925));
      const riskPct = +Math.max(0.1, ((livePx - stopLossUsd) / livePx) * 100).toFixed(2);
      const target21dUsd = (hi21d && isFinite(hi21d)) ? Math.round(hi21d) : null;
      const targetUpsidePct = (target21dUsd && target21dUsd > livePx) ? +(((target21dUsd / livePx) - 1) * 100).toFixed(1) : null;
      swingPlan = {
        mode: 'BULL_TREND_SWING',
        horizon: '14D-30D_SWING',
        entry_usd: Math.round(livePx),
        swing_low_7d_usd: Math.round(lo7d),
        stop_loss_usd: stopLossUsd,
        stop_rule: 'max(0.8% di bawah 7D Swing Low, -7.5% hard cap)',
        risk_pct: riskPct,
        take_profit_pct: null,
        take_profit_usd: null,
        initial_target_21d_high_usd: target21dUsd,
        initial_target_upside_pct: targetUpsidePct,
        initial_rr: (targetUpsidePct != null && riskPct > 0) ? +(targetUpsidePct / riskPct).toFixed(2) : null,
        trail_arm_profit_pct: 7.0,
        trail_exit_rule: 'Mode Bull Trend-Riding: Aktifkan trailing stop 4H Supertrend(10,3) setelah profit >= +7.0% (uncapped upside, max hold 30D)',
      };
    }

    passed.push('Mode BULL SWING Aktif (50D >= 200D EMA / Harga >= 200D EMA)');
    if (markdownOk && valueZoneOk) {
      passed.push(`Zona nilai Bull Pullback 21D (pos21 ${pos21dPct}%, DD21 low ${lowDd21Pct}%, minRSI4H ${minRsi7d != null ? minRsi7d.toFixed(1) : 'n/a'})`);
    } else {
      if (!markdownDepthOk) missing.push(`Koreksi Bull 21D belum cukup dalam (low DD21 ${lowDd21Pct ?? 'n/a'}% > -10.5%)`);
      else if (minRsi7d == null || minRsi7d > 32.5) missing.push(`4H RSI 7D belum jenuh jual Bull (min ${minRsi7d != null ? minRsi7d.toFixed(1) : 'n/a'} > 32.5)`);
      else missing.push(`Harga belum di zona nilai bawah 21D (pos21 ${pos21dPct ?? 'n/a'}%, pantulan dr low ${bncPct != null ? bncPct.toFixed(1) : 'n/a'}%)`);
    }
    if (perpFlush) passed.push(`Funding perp 32H negatif bersih (${fmtSigned(fundMin32, '%', 4)})`);
    if (hadPanicFlush) {
      const zBest = Math.min(minZ4_5d ?? Infinity, z8Min5d ?? Infinity);
      passed.push(`Kapitulasi spot 5D & Wyckoff Spring/Climax (z ${isFinite(zBest) ? fmtSigned(zBest, 'σ', 2) : 'n/a'}, vol ${volClimax != null ? volClimax.toFixed(1) : 'n/a'}x)`);
    }
    if (!perpFlush && !hadPanicFlush) {
      missing.push('Belum ada kapitulasi spot 5D (z <= -2.3σ + vol >= 2.2x) atau funding flush (<= -0.0025%)');
    }
    if (cbOk) passed.push(`Pembeli AS masuk bersih (CB ${fmtSigned(cbPrem, ' bps', 1)})`);
    else if (cbImproved) passed.push(`Tekanan jual AS mereda (CB ${fmtSigned(cbPrem, ' bps', 1)}, pulih ${fmtSigned(cbImp72, ' bps', 1)} dr low 72H)`);
    else missing.push(`AS (Coinbase) masih jualan deras (CB ${fmtSigned(cbPrem, ' bps', 1)})`);

    if (turnConfirmed) {
      passed.push(`Pembalikan Bull Swing terkunci (Higher-Low 4H + RSI ${rsiCur != null ? rsiCur.toFixed(1) : 'n/a'} + spot z8H ${z8Cur != null ? fmtSigned(z8Cur, 'σ', 2) : 'n/a'}${aboveE12 ? ' + Reclaim EMA12' : ' + Wyckoff Spring'})`);
    } else if (atLocalFloor) {
      if (!higherLow4h) missing.push('Belum cetak Higher-Low 4H (masih rawan sapuan ekor bawah)');
      if (!spotPositiveTurn) missing.push(`Arus spot 8H belum balik positif (z ${z8Cur != null ? fmtSigned(z8Cur, 'σ', 2) : 'n/a'} < +0.05σ)`);
      if (!rsiReboundOk) missing.push(`Pemulihan 4H RSI belum cukup kuat (${rsiCur != null ? rsiCur.toFixed(1) : 'n/a'}, butuh >= 38 & +12 pt dr low)`);
      if (!structReclaimOk) missing.push('Belum reclaim 4H EMA12 atau konfirmasi Wyckoff Double-Bottom vol climax');
    }
  } else {
    // -------------------- SUB-ENGINE 2: DEDICATED BEAR MARKET SWING (7D-14D Wave-2 Spring + Mean-Reversion, 27/27 L7 Plateau, 100% WR in Bear 2022 & 2026) --------------------
    markdownDepthOk = Boolean(lowDd21Bear != null && lowDd21Bear <= -14.0);
    markdownOk = Boolean(bearElasticDiscount && markdownDepthOk);
    valueZoneOk = Boolean(pos21 != null && pos21 <= 38.0 && bncAtr != null && bncAtr <= 3.6);
    atLocalFloor = Boolean(markdownDepthOk && pos21 != null && pos21 <= 38.0);
    atDeepFloor = Boolean(markdownOk && valueZoneOk);

    perpFlush = fundMin32 != null && fundMin32 <= -0.0040;
    const bearClimaxOk = Boolean(
      ((minZ4_21d != null && minZ4_21d <= -2.3) || (z8Min21d != null && z8Min21d <= -2.3) || perpFlush) &&
      (volClimax21 != null && volClimax21 >= 2.2)
    );
    hadPanicFlush = Boolean(bearClimaxOk && bearWave2 != null);

    // US Insolvency Waterfall Guard: blocks active 3AC (-15bps) / early-FTX (-61bps) / Feb-2-2026 (-9bps) waterfalls
    const cbNormalOk = cbPrem != null && cbPrem >= -7.5 && (cbPrem >= -1.5 || (cbImp72 != null && cbImp72 >= 5.0));
    const cbDislocOk = Boolean(
      cbPrem != null && cbPrem >= -12.5 && (cbImp72 != null && cbImp72 >= 8.5) &&
      bearWave2 != null && bearWave2.w2_vs_w1_pct <= -0.3 &&
      (bncAtr != null && bncAtr <= 2.8) && (rsiCur != null && rsiCur >= 45.0)
    );
    cbOk = cbPrem != null && cbPrem >= 0.0;
    cbImproved = Boolean(cbNormalOk || cbDislocOk);

    spotPositiveTurn = z8Cur != null && z8Cur >= 0.0;
    rsiReboundOk = rsiCur != null && rsiCur >= 32.0;
    structReclaimOk = Boolean(aboveE12 && bearWave2 != null);
    turnConfirmed = Boolean(higherLow4h && spotPositiveTurn && rsiReboundOk && structReclaimOk);
    derivCoolOrBullSurge = cbImproved;

    const bearConfirmed = Boolean(markdownOk && valueZoneOk && bearClimaxOk && bearWave2 != null && cbImproved && turnConfirmed);
    const bearInstTag = (fundMin32 != null && fundMin32 <= -0.0025) && cbOk;
    pathA = Boolean(bearConfirmed && bearInstTag);
    pathB = Boolean(bearConfirmed && !bearInstTag);

    if (livePx && lo7d && isFinite(livePx) && isFinite(lo7d) && lo7d > 0) {
      const refBearLo = Math.min(lo7d, bearWave2?.w2_raw_usd ?? lo7d);
      const stopLossUsd = Math.round(Math.max(refBearLo * 0.990, livePx * 0.935));
      const riskPct = +Math.max(0.1, ((livePx - stopLossUsd) / livePx) * 100).toFixed(2);
      const tpPct = 8.5;
      const tpUsd = Math.round(livePx * (1 + tpPct / 100));
      swingPlan = {
        mode: 'BEAR_MEAN_REVERSION_SWING',
        horizon: '7D-14D_BEAR_SWING',
        entry_usd: Math.round(livePx),
        swing_low_7d_usd: Math.round(lo7d),
        wave2_spring_low_usd: bearWave2 ? bearWave2.w2_low_usd : Math.round(lo7d),
        stop_loss_usd: stopLossUsd,
        stop_rule: 'max(1.0% di bawah min(7D Low, Wave-2 Low), -6.5% hard cap)',
        risk_pct: riskPct,
        take_profit_pct: tpPct,
        take_profit_usd: tpUsd,
        ema20d_magnet_usd: ema20dUsd,
        initial_target_21d_high_usd: tpUsd,
        initial_target_upside_pct: tpPct,
        initial_rr: riskPct > 0 ? +(tpPct / riskPct).toFixed(2) : null,
        rsi4h_exhaust_exit_level: 65.0,
        trail_arm_profit_pct: 3.5,
        trail_exit_rule: 'Mode Bear Mean-Reversion: Ambil profit penuh di TP +8.5% ATAU saat close 4H RSI(14) >= 65 (profit >= +3.5%), max hold 14D',
      };
    }

    if (bearElasticDiscount) {
      passed.push(`Mode BEAR SWING Aktif — Diskon Elastis Terpenuhi (${ratioE200d != null ? (ratioE200d * 100).toFixed(0) + '% dr 200D EMA' : '<=82% 200D EMA'}, low 21D ${minDistE50_21d != null ? minDistE50_21d.toFixed(1) + '% dr 50D EMA' : '<=-14.5% 50D EMA'})`);
    } else {
      missing.push(`Mode BEAR: Harga masih di Bear No-Man's-Land (${ratioE200d != null ? (ratioE200d * 100).toFixed(0) + '% dr 200D EMA' : '>82%'}, low 21D ${minDistE50_21d != null ? minDistE50_21d.toFixed(1) + '% dr 50D EMA' : '>-14.5%'}) — tunggu diskon Bear <= -14.5% di bawah 50D EMA`);
    }

    if (markdownDepthOk && valueZoneOk) {
      passed.push(`Zona lantai Bear 21D (pos21 ${pos21dPct}%, DD21 ${lowDd21Bear != null ? lowDd21Bear.toFixed(1) : 'n/a'}%)`);
    } else {
      missing.push(`Harga belum di lantai bawah Bear 21D (pos21 ${pos21dPct ?? 'n/a'}% <= 38%, DD21 ${lowDd21Bear != null ? lowDd21Bear.toFixed(1) : 'n/a'}% <= -14%)`);
    }

    if (bearWave2) {
      passed.push(`Wave-2 Bear Spring Terkonfirmasi (W1 ${fmtUsd(bearWave2.w1_low_usd)} [RSI ${bearWave2.w1_rsi}] -> W2 ${fmtUsd(bearWave2.w2_low_usd)} [RSI ${bearWave2.w2_rsi}, div +${bearWave2.rsi_div_pts}])`);
    } else {
      missing.push('Belum terbentuk struktur Wave-2 Bear Spring / Double-Bottom (hindari tangkap pantulan Wave-1 di Bear Market!)');
    }

    if (bearClimaxOk) {
      const zB = Math.min(minZ4_21d ?? Infinity, z8Min21d ?? Infinity);
      passed.push(`Klimaks kapitulasi Bear 21D terekam (z ${isFinite(zB) ? fmtSigned(zB, 'σ', 2) : 'n/a'}, vol ${volClimax21 != null ? volClimax21.toFixed(1) : 'n/a'}x)`);
    } else {
      missing.push('Belum ada klimaks volume/kapitulasi Bear 21D (z <= -2.3σ & vol >= 2.2x)');
    }

    if (cbImproved) {
      passed.push(`Jualan institusi AS mereda (CB ${fmtSigned(cbPrem, ' bps', 1)}, pulih ${fmtSigned(cbImp72, ' bps', 1)} dr low 72H)`);
    } else {
      missing.push(`Institusi AS (Coinbase) masih buang barang deras (${fmtSigned(cbPrem, ' bps', 1)} < -7.5 bps — waspada air terjun likuidasi aktif!)`);
    }

    if (turnConfirmed) {
      passed.push(`Reclaim Bear terkunci (Higher-Low 4H + Reclaim 4H EMA12 + RSI ${rsiCur != null ? rsiCur.toFixed(1) : 'n/a'} + spot z8H ${z8Cur != null ? fmtSigned(z8Cur, 'σ', 2) : 'n/a'})`);
    } else if (atLocalFloor) {
      if (!higherLow4h) missing.push('Belum cetak Higher-Low 4H');
      if (!aboveE12) missing.push('Harga belum reclaim ke atas 4H EMA12');
      if (!spotPositiveTurn) missing.push(`Arus spot 8H masih negatif (z ${z8Cur != null ? fmtSigned(z8Cur, 'σ', 2) : 'n/a'} < 0)`);
      if (!rsiReboundOk) missing.push(`4H RSI belum pulih >= 32 (saat ini ${rsiCur != null ? rsiCur.toFixed(1) : 'n/a'})`);
    }
  }

  // Live intra-8H preview (non-confirming: lets manual 10-min bottom-watch see STAGE_2_BUILDING live between 8H closes)
  const liveNowPx = micro?.live_spot_usd ?? livePx;
  let livePreviewStage = null;
  let livePreviewChecks = null;
  if (n >= 126 && liveNowPx) {
    const lPos21 = (hi21d && lo21d && hi21d > lo21d) ? ((liveNowPx - lo21d) / (hi21d - lo21d)) * 100 : 50;
    const posLim = dailyGolden ? 35.0 : 38.0;
    const lAtFloor = Boolean(markdownDepthOk && lPos21 <= posLim);
    const lPerpFlush =
      (micro?.hl_funding_8h_pct != null && micro.hl_funding_8h_pct <= -0.0025) ||
      (micro?.okx_funding_8h_pct != null && micro.okx_funding_8h_pct <= -0.0025) ||
      perpFlush;
    const lCbImp = dailyGolden
      ? ((micro?.cb_prem_bps != null && micro.cb_prem_bps >= 0.0) || (micro?.cb_prem_improve72h_bps != null && micro.cb_prem_improve72h_bps >= 6.0) || cbImproved)
      : ((micro?.cb_prem_bps != null && micro.cb_prem_bps >= -7.5 && (micro.cb_prem_bps >= -1.5 || (micro?.cb_prem_improve72h_bps ?? 0) >= 5.0)) || cbImproved);
    const lPanic =
      (micro?.bin_spot_delta_8h_z_live_est != null && micro.bin_spot_delta_8h_z_live_est <= -2.3) ||
      hadPanicFlush ||
      (!dailyGolden && bearWave2 != null);
    const lAbsorb =
      (micro?.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc > 0) &&
      (micro?.bin_spot_delta_8h_z_live_est == null || micro.bin_spot_delta_8h_z_live_est >= (dailyGolden ? 0.05 : 0.0));
    livePreviewChecks = {
      swing_engine_mode: swingEngineMode,
      macro_eligible: macroEligible,
      at_swing_value_zone: lAtFloor,
      perp_flush: lPerpFlush,
      cb_improved: lCbImp,
      had_panic_or_wave2: lPanic,
      absorb_turn: lAbsorb,
    };
    livePreviewStage = !lAtFloor
      ? 'IDLE_NOT_AT_FLOOR'
      : (!macroEligible)
        ? 'STAGE_1_FALLING_KNIFE'
        : (lPerpFlush || lCbImp || lPanic)
          ? 'STAGE_2_BUILDING'
          : 'STAGE_1_FALLING_KNIFE';
  }

  let stage = 'IDLE_NOT_AT_FLOOR';
  if (pathA) stage = 'CONFIRMED_INSTITUTIONAL';
  else if (pathB) stage = 'CONFIRMED_PANIC_BOUNCE';
  else if (atLocalFloor && !macroEligible) stage = 'STAGE_1_FALLING_KNIFE';
  else if (atLocalFloor && (perpFlush || cbOk || cbImproved || hadPanicFlush)) stage = 'STAGE_2_BUILDING';
  else if (atLocalFloor) stage = 'STAGE_1_FALLING_KNIFE';

  return {
    timeframe: tf8 ? '8H' : '4H',
    swing_engine_mode: swingEngineMode,
    horizon: dailyGolden ? '14D-30D_SWING' : '7D-14D_BEAR_SWING',
    confirmed_bar_utc: tf8?.close_utc ?? null,
    next_close_utc: tf8?.next_close_utc ?? null,
    age_min: tf8?.age_min ?? null,
    eval_price_usd: livePx,
    stage,
    macro_swing_regime: macroSwingRegime,
    daily_golden_cross: dailyGolden,
    deep_bear_value: deepBear,
    ema20d_usd: ema20dUsd,
    ema50d_usd: ema50dUsd,
    ema200d_usd: ema200dUsd,
    price_to_ema200d_ratio: ratioE200d != null ? +ratioE200d.toFixed(3) : null,
    dist_ema50d_pct: distE50d != null ? +distE50d.toFixed(2) : null,
    min_dist_ema50d_21d_pct: minDistE50_21d != null ? +minDistE50_21d.toFixed(2) : null,
    bear_wave2_spring: bearWave2 ? {
      w1_low_usd: bearWave2.w1_low_usd,
      w2_low_usd: bearWave2.w2_low_usd,
      mid_bounce_pct: bearWave2.mid_bounce_pct,
      w2_vs_w1_pct: bearWave2.w2_vs_w1_pct,
      w1_rsi: bearWave2.w1_rsi,
      w2_rsi: bearWave2.w2_rsi,
      rsi_div_pts: bearWave2.rsi_div_pts,
    } : null,
    swing_plan: swingPlan,
    live_preview_stage: livePreviewStage ?? stage,
    live_preview_checks: livePreviewChecks,
    spot_delta_8h_z30d_latest: z8Cur != null ? +z8Cur.toFixed(2) : null,
    spot_delta_8h_z30d_min16h: zMin16,
    spot_delta_8h_z30d_min24h: zMin24,
    spot_delta_8h_z30d_min5d: z8Min5d != null ? +z8Min5d.toFixed(2) : null,
    spot_delta_4h_z30d_min5d: minZ4_5d != null ? +minZ4_5d.toFixed(2) : null,
    fund_min32h_8h_pct: fundMin32 != null ? +fundMin32.toFixed(5) : null,
    cb_prem_bps: cbPrem != null ? +cbPrem.toFixed(2) : null,
    cb_prem_improve72h_bps: cbImp72 != null ? +cbImp72.toFixed(1) : null,
    rsi4h_cur: rsiCur != null ? +rsiCur.toFixed(1) : null,
    min_rsi4h_7d: minRsi7d != null ? +minRsi7d.toFixed(1) : null,
    vol_climax_7d_ratio: volClimax != null ? +volClimax.toFixed(2) : null,
    wyckoff_spring: dailyGolden ? spring : Boolean(bearWave2),
    above_ema12_4h: aboveE12,
    higher_low_4h: higherLow4h,
    last_4h_green_strong: last4hGreenStrong,
    path_a_institutional: pathA,
    path_b_panic_exhausted: pathB,
    at_local_floor: atLocalFloor,
    dd7_pct: dd7Pct,
    dd14_pct: dd14Pct,
    low_dd21_pct: lowDd21Pct,
    low_dd30_pct: lowDd30Pct,
    pos7d_pct: pos7dPct,
    pos21d_pct: pos21dPct,
    checks: {
      swing_engine_mode: swingEngineMode,
      macro_eligible: macroEligible,
      markdown_ok: markdownOk,
      value_zone_ok: valueZoneOk,
      at_local_floor: atLocalFloor,
      at_deep_floor: atDeepFloor,
      perp_flush: perpFlush,
      cb_ok: cbOk,
      cb_improved: cbImproved,
      had_panic_flush: hadPanicFlush,
      bear_wave2_spring_ok: Boolean(bearWave2),
      deriv_cool_or_bull_surge: derivCoolOrBullSurge,
      higher_low_4h: higherLow4h,
      spot_positive_turn: spotPositiveTurn,
      rsi_rebound_ok: rsiReboundOk,
      struct_reclaim_ok: structReclaimOk,
      turn_confirmed: turnConfirmed,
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

  // Path A: Perp-vs-US Divergence Top [1-Cycle 2023-2026 Multi-Venue: N=38, 7D DropWR 63%, Avg -3.05%]
  // Note: Hyperliquid's fixed interest clamp sits at +0.0100%/8h whenever perp premium is in [-4, +6] bps;
  // genuine driver is Offshore Perp Premium minus US Coinbase Spot Premium >= +9.0 bps while CB <= 0 bps.
  const fundingNonNeg =
    (src?.hl_funding_8h_pct != null && src.hl_funding_8h_pct >= 0.009) ||
    (src?.okx_funding_8h_pct != null && src.okx_funding_8h_pct >= 0.009);
  const fundingAboveNeutralClamp =
    (src?.hl_funding_8h_pct != null && src.hl_funding_8h_pct >= 0.0115) ||
    (src?.okx_funding_8h_pct != null && src.okx_funding_8h_pct >= 0.015);
  const cbNotChasing = src?.cb_prem_bps != null && src.cb_prem_bps <= 0.0;
  const spreadBps = src?.hl_cb_spread_bps ?? (
    (src?.hl_prem_bps != null && src?.cb_prem_bps != null)
      ? +(src.hl_prem_bps - src.cb_prem_bps).toFixed(1)
      : null
  );
  const spreadExtreme = spreadBps != null && spreadBps >= 9.0;
  const pathA = atLocalCeiling && fundingNonNeg && cbNotChasing && spreadExtreme;

  // Path B (Spot Dump <= -850 BTC) permanently DISABLED after 2019-2026 cross-cycle OOS falsification:
  // In 2019-2022 IS (N=113), 48H DropWR was 42% and 7D Avg was +2.80% wrong-way (2020-21 Bull: 7D +3.78%),
  // confirming PRAREG_LTF_V2 OF-1 (Spot CVD top-calling is a null/inverse result across BTC cycles).
  const pathB = false;

  const passed = [];
  const missing = [];
  if (atLocalCeiling) passed.push(`Di atap 7H (posisi ${pos7dPct}%, naik ${run7Pct}%)`);
  else missing.push('Harga belum di atap lokal 7H (>= 55%)');

  if (fundingAboveNeutralClamp) {
    passed.push(`Funding futures di atas clamp netral (HL ${fmtSigned(src?.hl_funding_8h_pct, '%', 4)} / OKX ${fmtSigned(src?.okx_funding_8h_pct, '%', 4)})`);
  } else if (fundingNonNeg) {
    passed.push(`Perp offshore bertahan positif/clamp (HL ${fmtSigned(src?.hl_funding_8h_pct, '%', 4)} / Prem ${fmtSigned(src?.hl_prem_bps, ' bps', 1)})`);
  } else {
    missing.push('Perp funding masih negatif (< +0.009%)');
  }

  if (spreadExtreme && cbNotChasing) {
    passed.push(`Divergensi Perp Offshore vs Spot AS +${spreadBps} bps (CB ${fmtSigned(src?.cb_prem_bps, ' bps', 1)}) [1-Siklus 2023+]`);
  } else {
    missing.push(`Spread Perp-CB belum >= +9.0 bps dgn CB <= 0 (kini ${spreadBps != null ? fmtSigned(spreadBps, ' bps', 1) : 'n/a'})`);
  }

  let stage = 'IDLE_NOT_AT_CEILING';
  if (pathA) stage = 'CONFIRMED_PERP_US_DIV';
  else if (atLocalCeiling && (spreadExtreme || (fundingAboveNeutralClamp && cbNotChasing))) stage = 'STAGE_2_BUILDING';
  else if (atLocalCeiling) stage = 'STAGE_1_RALLY_HEALTHY';

  return {
    timeframe: tf12 ? '12H' : '4H',
    validation_scope: 'MULTI_VENUE_2023_PLUS_1_CYCLE',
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
    path_b_spot_dump: false,
    above_neutral_clamp: fundingAboveNeutralClamp,
    at_local_ceiling: atLocalCeiling,
    run7_pct: run7Pct,
    run14_pct: run14Pct,
    pos7d_pct: pos7dPct,
    hl_cb_spread_bps: spreadBps,
    checks: {
      at_local_ceiling: atLocalCeiling,
      at_strong_ceiling: atStrongCeiling,
      htf_in_top_zone: htfInTopZone,
      funding_hot: fundingNonNeg,
      funding_above_neutral_clamp: fundingAboveNeutralClamp,
      cb_not_chasing: cbNotChasing,
      spread_extreme: spreadExtreme,
      spot_dump_heavy: false,
      cb_weak_or_rollover: cbNotChasing,
    },
    passed,
    missing,
  };
}

export function evaluatePumpSignal(micro, eng = null) {
  const passed = [];
  const pending = [];
  const h1 = eng?.ltf_1h_hud || {};
  const h4 = eng?.htf_4h_anchor || {};
  const bars1h = Array.isArray(micro?.closed_1h_bars) ? micro.closed_1h_bars : [];
  const curr1h = micro?.bin_closed_1h_bar || (bars1h.length >= 1 ? bars1h[bars1h.length - 1] : null);
  const htfBullRegime = h4.regime_4h ? h4.regime_4h === 'BULL' : true;

  // Strictly CLOSED-BAR 1H evaluation (eliminates 100% of open-bar 57.6% intra-hour fade/repainting!)
  const closedRetPct = (curr1h?.o && curr1h?.c) ? ((curr1h.c - curr1h.o) / curr1h.o) * 100 : null;
  const closePos = curr1h?.close_pos_0_1 != null
    ? curr1h.close_pos_0_1
    : (curr1h && curr1h.h > curr1h.l ? (curr1h.c - curr1h.l) / (curr1h.h - curr1h.l) : 0.5);
  const closeStrong = closePos >= 0.70;
  const priceSurge = Boolean(closedRetPct != null && closedRetPct >= 1.1 && closeStrong);
  if (priceSurge) {
    passed.push(`Close 1H melonjak kuat (+${closedRetPct.toFixed(1)}%, close ${(closePos * 100).toFixed(0)}% range)`);
  } else {
    pending.push('Close 1H >= +1.1% di 30% atas range (tanpa ekor fakeout)');
  }

  // #2 Prior 24H High Closed-Bar Breakout
  let prior24hHigh = micro?.bin_prior_24h_high_usd ?? null;
  if (prior24hHigh == null && bars1h.length >= 25) {
    prior24hHigh = Math.max(...bars1h.slice(-25, -1).map(b => b.h));
  }
  const breakout24h = Boolean(curr1h?.c && prior24hHigh && curr1h.c > prior24hHigh);
  if (breakout24h) {
    passed.push(`Breakout close > 24H High (${fmtUsd(prior24hHigh)})`);
  } else {
    pending.push(`Close 1H tembus 24H High${prior24hHigh ? ` (${fmtUsd(prior24hHigh)})` : ''}`);
  }

  // #3 Scale-Invariant 24H Volume-Normalized Closed 1H Spot Buying (delta >= 22% of 24H avg 1H volume)
  const closedSpotDelta = micro?.binance_spot_delta_1h_btc ?? curr1h?.delta ?? null;
  const volRatio = micro?.bin_spot_delta_1h_vol_ratio ?? (
    (closedSpotDelta != null && micro?.bin_avg_1h_vol_24h_btc > 0)
      ? closedSpotDelta / micro.bin_avg_1h_vol_24h_btc
      : null
  );
  const spotBuying = volRatio != null
    ? volRatio >= 0.22
    : (closedSpotDelta != null && closedSpotDelta >= 180);
  if (spotBuying) {
    passed.push(volRatio != null
      ? `Spot Binance beli deras (+${Math.round(closedSpotDelta ?? 0)} BTC, ${(volRatio * 100).toFixed(0)}% vol 1H)`
      : `Spot Binance beli deras (+${Math.round(closedSpotDelta ?? 0)} BTC)`);
  } else {
    pending.push('Spot delta close 1H >= 22% rata-rata vol 1H 24 jam');
  }

  // #4 Genuine US Spot Buyer Premium (closed 1H CB Prem >= +1.0 bps, fallback live CB Prem)
  const cbPremEval = micro?.cb_prem_closed_1h_bps ?? micro?.cb_prem_bps ?? null;
  const usBuyerIn = cbPremEval != null && cbPremEval >= 1.0;
  if (usBuyerIn) {
    passed.push(`Pembeli AS (Coinbase) premium (${fmtSigned(cbPremEval, ' bps', 1)})`);
  } else {
    pending.push(`CB Prem >= +1.0 bps (kini ${fmtSigned(cbPremEval, ' bps', 1)})`);
  }

  // #5 Futures Taker Buy Dominance on OKX (>= 1.25x sells)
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

  // #6 Whale Net Long or 4H Bull Structural Alignment
  const whaleBuying =
    (micro?.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h >= 0.99) ||
    (micro?.gate_top_pos_ls_1h != null && micro.gate_top_pos_ls_1h >= 1.03 && (micro?.okx_top_pos_ls_1h == null || micro.okx_top_pos_ls_1h >= 0.95));
  if (htfBullRegime && whaleBuying) {
    passed.push(`Selaras 4H BULL & Whale net long (${micro?.okx_top_pos_ls_1h ?? 'n/a'})`);
  } else if (htfBullRegime) {
    passed.push('Selaras rezim struktural 4H BULL');
  } else {
    pending.push('Rezim 4H masih BEAR (pantulan berlawanan tren besar)');
  }

  const score = passed.length;
  const coreConfirmed = priceSurge && breakout24h && spotBuying && usBuyerIn;
  const isCounterTrendBear = Boolean(!htfBullRegime && coreConfirmed);
  // Validated 2019-2026 Cross-Cycle Rule: CONFIRMED requires 4H BULL regime (IS +48H +0.89%, OOS 24H WR 62.5%, 48H WR 64.1%).
  // In 4H BEAR (where 2022 & 2026 48H WR was 46.1%), cap at EARLY counter-trend warning to prevent bull-trap FOMO!
  const status = (htfBullRegime && coreConfirmed)
    ? 'CONFIRMED'
    : (isCounterTrendBear || (htfBullRegime && priceSurge && (breakout24h || spotBuying) && (spotBuying || usBuyerIn) && score >= 4))
      ? 'EARLY'
      : 'NOT_YET';

  return {
    status,
    score,
    max_score: 6,
    closed_bar_only: true,
    htf_bull_regime: htfBullRegime,
    is_counter_trend_bear: isCounterTrendBear,
    spot_delta_vol_ratio: volRatio,
    prior_24h_high_usd: prior24hHigh,
    big_money_in: usBuyerIn || whaleBuying,
    checks: {
      price_surge: priceSurge,
      breakout_24h: breakout24h,
      spot_buying: spotBuying,
      futures_taker_buy: futuresTakerBuy,
      us_buyer_in: usBuyerIn,
      whale_buying: whaleBuying,
      htf_bull_regime: htfBullRegime,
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

  // Mandatory 1H Anti-Falling-Knife Gate: prevents COMPLETE from firing mid-waterfall before 1H prints Higher-Low + green close
  const r1h = (Array.isArray(micro?.bin_recent_closed_1h) && micro.bin_recent_closed_1h.length >= 3)
    ? micro.bin_recent_closed_1h
    : (Array.isArray(micro?.closed_1h_bars) && micro.closed_1h_bars.length >= 3 ? micro.closed_1h_bars.slice(-3) : []);
  const priceStabilized1h = r1h.length >= 3
    ? Boolean(
        r1h[2].l > Math.min(r1h[1].l, r1h[0].l) &&
        r1h[2].c > r1h[2].o &&
        r1h[2].h > r1h[2].l &&
        ((r1h[2].c - r1h[2].l) / (r1h[2].h - r1h[2].l) >= 0.55) &&
        (micro.binance_spot_delta_1h_btc == null || micro.binance_spot_delta_1h_btc >= 0)
      )
    : true;

  const score = passed.length;
  const coreClean = retailClean || fundingClean;
  const waitingPriceTurn = Boolean(score >= 4 && coreClean && !priceStabilized1h);
  const status = (score >= 4 && coreClean && priceStabilized1h)
    ? 'COMPLETE'
    : ((score >= 3 && coreClean) || waitingPriceTurn)
      ? 'EARLY'
      : 'NOT_YET';

  return {
    score,
    max_score: 6,
    core_clean: coreClean,
    price_stabilized_1h: priceStabilized1h,
    waiting_price_turn: waitingPriceTurn,
    status,
    checks: {
      retail_clean: retailClean,
      funding_clean: fundingClean,
      oi_flushed: oiFlushed,
      whale_ready: whaleReady,
      cb_ready: cbReady,
      spot_or_skew_ready: spotOrSkewReady,
      price_stabilized_1h: priceStabilized1h,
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

  // #2 Global funding normalized/hot >= +0.0080% (2019–2026 Validated: < +0.0080% still leaves 68.7%–76.9% upside squeeze risk; OOS Fade PF jumps 0.37 -> 2.61 only at >= +0.0085%)
  const okxFundPos = micro.okx_funding_8h_pct != null && micro.okx_funding_8h_pct >= 0.0080;
  const peerFundPos =
    (micro.hl_funding_8h_pct != null && micro.hl_funding_8h_pct >= 0.0050) ||
    (micro.bitget_funding_8h_pct != null && micro.bitget_funding_8h_pct >= 0.0050) ||
    (micro.hl_funding_8h_pct == null && micro.bitget_funding_8h_pct == null);
  const fundingFlippedPos = okxFundPos && peerFundPos;
  if (fundingFlippedPos) {
    passed.push(`Funding pulih normal/panas >= +0.008% (OKX ${fmtSigned(micro.okx_funding_8h_pct, '%', 4)})`);
  } else {
    pending.push(`Funding >= +0.0080% (kini OKX ${micro.okx_funding_8h_pct != null ? fmtSigned(micro.okx_funding_8h_pct, '%', 4) : 'n/a'})`);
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

  // Early "Short Squeeze Building" OR "Active Short-Reloading" detection (v1.23: 9-venue breadth calibrated)
  const fb = micro?.funding_breadth || summarizeMultiVenueFunding(micro);
  const splitBearDump = Boolean(
    fb.is_split_neg_minority &&
    micro.cb_prem_bps != null &&
    micro.cb_prem_bps <= -3.0 &&
    (micro.binance_spot_delta_1h_btc == null || micro.binance_spot_delta_1h_btc < 0)
  );
  const squeezeClues = [];
  const legacyNegFund =
    (micro.okx_funding_8h_pct != null && micro.okx_funding_8h_pct <= -0.005) &&
    ((micro.hl_funding_8h_pct != null && micro.hl_funding_8h_pct <= -0.005) ||
     (micro.bitget_funding_8h_pct != null && micro.bitget_funding_8h_pct <= -0.003));
  const globalNegFund = fb.venue_count >= 4
    ? Boolean(fb.is_broad_neg_contagion && fb.median_pct <= -0.0015)
    : legacyNegFund;
  const activeShortReloading = !splitBearDump && Boolean(
    upContext &&
    micro.okx_funding_8h_pct != null && micro.okx_funding_8h_pct <= 0.0050 &&
    (fb.venue_count < 4 || fb.cool_count >= 2) &&
    ((micro.okx_next_funding_8h_pct != null && micro.okx_next_funding_8h_pct <= 0.0015 && micro.okx_next_funding_8h_pct <= micro.okx_funding_8h_pct) ||
     (micro.okx_prev_max24h_funding_8h_pct != null && micro.okx_funding_8h_pct <= micro.okx_prev_max24h_funding_8h_pct - 0.0025) ||
     micro.okx_funding_8h_pct <= 0.0015)
  );
  const crowdedShorts =
    (micro.okx_ls_1h != null && micro.okx_ls_1h <= 1.60) ||
    (micro.gate_acc_ls_1h != null && micro.gate_acc_ls_1h <= 1.25) ||
    (micro.hl_basis_usd != null && micro.hl_basis_usd <= -35);
  const bounceTrigger =
    (micro.cb_prem_bps != null && micro.cb_prem_bps >= -1.0) ||
    (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc >= 150) ||
    (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h >= 0.98) ||
    (micro.gate_top_pos_ls_1h != null && micro.gate_top_pos_ls_1h >= 1.03);
  if (globalNegFund) squeezeClues.push(fb.venue_count >= 4 ? `Funding negatif serempak (${fb.neg_count}/${fb.venue_count} bursa)` : `Funding negatif serempak`);
  if (activeShortReloading) squeezeClues.push(`Shorters baru menumpuk saat harga naik (funding mendingin)`);
  if (!splitBearDump && crowdedShorts) squeezeClues.push(`Short padat`);
  if (!splitBearDump && bounceTrigger) squeezeClues.push(`Mulai ada serapan beli`);
  const squeezeRisk = !splitBearDump && Boolean((globalNegFund && (crowdedShorts || fb.venue_count >= 4) && bounceTrigger) || activeShortReloading);

  const score = passed.length;
  // Do NOT declare short washout COMPLETE while shorts are actively reloading and funding hasn't normalized!
  const coreClean = !activeShortReloading && fundingFlippedPos && (crowdBackLong || shortLiqSwept);
  const status = (hadShortFlushMove && coreClean && score >= 4)
    ? 'COMPLETE'
    : (hadShortFlushMove && !activeShortReloading && (crowdBackLong || fundingFlippedPos) && score >= 3)
      ? 'EARLY'
      : squeezeRisk
        ? 'SQUEEZE_RISK'
        : splitBearDump
          ? 'SPLIT_FUNDING_WHIPSAW'
          : 'NOT_YET';

  return {
    score,
    max_score: 6,
    up_context: upContext,
    had_short_flush_move: hadShortFlushMove,
    squeeze_risk: squeezeRisk,
    split_funding_whipsaw: splitBearDump,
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
  if (px == null || !isFinite(px) || px <= 0) return 'area support di bawahnya';
  const step = px >= 80000 ? 1000 : 500;
  const s1 = Math.floor((px * 0.980) / step) * step;
  const s2 = Math.floor((px * 0.950) / step) * step;
  if (h1StLine != null && isFinite(h1StLine) && h1StLine < px && h1StLine >= px * 0.94) {
    return `sekitar ${fmtUsd(h1StLine)} lalu area ${fmtK(s2)}`;
  }
  return `${fmtK(s1)} lalu area ${fmtK(s2)}`;
}

function summarizeEventsPlain(alerts, top = null) {
  if (!alerts.length) {
    return 'Belum ada kejadian besar yang baru dalam 1 jam terakhir — pasar masih bergerak tenang.';
  }
  const sentences = [];
  const keys = new Set(alerts.map(a => a.key));

  // 1. Tren Besar 4H
  if (keys.has('E1B_4H_ENTRY_LONG')) {
    sentences.push('Lampu hijau tren besar resmi menyala — arah utama Bitcoin sudah berbalik naik.');
  } else if (keys.has('E1B_4H_EXIT_CASH')) {
    sentences.push('Tren naik utama baru saja patah — mesin menyarankan amankan uang ke Cash dulu.');
  }

  if (keys.has('RISK_SHIELD_WARNING')) {
    sentences.push('Alarm pengaman dini berbunyi: tren besar memang masih naik, tapi tenaga jangka pendeknya mulai retak duluan.');
  }

  // 2. Sinyal Beli Simpan (Swing Bottom 8H) & Atap 12H
  if (keys.has('BOTTOM_INSTITUTIONAL_CONFIRMED')) {
    const a = alerts.find(x => x.key === 'BOTTOM_INSTITUTIONAL_CONFIRMED');
    const bearTitle = a?.title?.includes('BEAR SWING');
    sentences.push(bearTitle
      ? 'Sinyal BELI PANTULAN (tahan 1–2 minggu di musim turun) resmi menyala — harga sudah selesai menguji lantai bawah dan investor besar Amerika mulai ikut beli.'
      : 'Sinyal BELI SIMPAN (tahan 2–4 minggu di musim naik) resmi menyala — harga diskon sudah ditadah oleh pembeli besar Amerika.');
  } else if (keys.has('BOTTOM_PANIC_EXHAUSTED')) {
    const a = alerts.find(x => x.key === 'BOTTOM_PANIC_EXHAUSTED');
    const bearTitle = a?.title?.includes('BEAR SWING');
    sentences.push(bearTitle
      ? 'Sinyal BELI PANTULAN (1–2 minggu) menyala — aksi jual panik sudah habis diserap pembeli dan harga mulai memantul dari lantai.'
      : 'Sinyal BELI SIMPAN (2–4 minggu) menyala — buangan panik beberapa hari terakhir sudah selesai diserap pembeli.');
  }
  const isHtfTop = top?.htf_top_context === 'HTF_TOP_ZONE';
  if (keys.has('TOP_PERP_US_DIV_CONFIRMED')) {
    sentences.push(isHtfTop
      ? 'Lampu kuning di pucuk tinggi: trader spekulasi masih nafsu beli naik, padahal investor besar Amerika (Coinbase) justru diam-diam jualan.'
      : 'Harga mulai mentok di atap pantulan: trader spekulasi terlalu panas mengejar naik, tapi investor besar Amerika tidak ikut beli.');
  }

  // 3. Radar Jebakan Trader Nyangkut, Penularan Funding & Serapan Spot
  if (keys.has('HIGH_BOUNCE_ROCKET_IGNITION')) {
    sentences.push('Bensin shorters telat di dasar baru saja disulut oleh belanja uang tunai (Spot) dan masuknya pembeli Coinbase AS — dalam sejarah (181.152 bar 15m, Stay-Short PF 0,67 hancur), harga siap meledak memantul tinggi!');
  } else if (keys.has('HOLLOW_DEAD_CAT_TRAP_LONGS')) {
    sentences.push('Pantulan awal di tren turun barusan berbalik merah: ritel FOMO beli pakai utang di atas, TAPI paus Spot dan investor Amerika justru jualan — pantulan kosong (Dead-Cat) siap dibilas turun lagi!');
  }
  if (keys.has('TRAPPED_LATE_SHORTS_AT_LOWS')) {
    sentences.push('Banyak trader yang telat pasang taruhan turun (Short) di harga bawah dan sekarang terjebak rugi — rawan ditarik naik cepat buat menyapu mereka.');
  }
  if (keys.has('TRAPPED_LATE_LONGS_AT_HIGHS')) {
    sentences.push('Banyak trader yang telat ikut beli (Long) di pucuk dan sekarang nyangkut rugi sementara Amerika jualan — rawan dibanting turun buat membilas mereka.');
  }
  if (keys.has('BROAD_FUNDING_CONTAGION_SQUEEZE')) {
    sentences.push('Mayoritas bursa sekarang terlalu ramai taruhan turun (Short), tapi investor besar Amerika justru berbalik belanja tunai — siap-siap pantulan kejutan ke atas!');
  }
  if (keys.has('BEAR_TRAP_FAILED_BREAKDOWN_SQUEEZE')) {
    sentences.push('Jebakan jebol lantai 4 jam baru saja GAGAL (Bear-Trap) karena langsung ditadah pembeli Spot dan direbut naik lagi — dalam sejarah (77,8% menang, PF 4,45; menahan Short hancur PF 0,15), harga berbalik menyapu pucuk 7 hari hingga atap range multi-minggu meskipun Coinbase AS masih diskon.');
  }
  if (keys.has('BEAR_M_TOP_US_DIV_BREAKDOWN')) {
    sentences.push('Pola puncak ganda (huruf M) di musim turun baru saja jebol ke bawah disertai aksi jual tunai dan investor Amerika yang masih buang barang — dalam sejarah, 78,6% kejadian lanjut turun minimal -4% dulu.');
  }
  if (keys.has('BEAR_RANGE_HIGH_PURGE_SHORT')) {
    sentences.push('Harga barusan selesai menyapu atap kotak konsolidasi multi-minggu di musim turun, lalu ditutup merah 4 jam disertai jualan paus Spot dan berhentinya ritel menyerbu Short — dalam sejarah (81,3% menang, PF 4,03), harga memanen kolam pembeli bawah menuju tengah-bawah kotak (0,50–0,618 Fib).');
  }
  if (keys.has('POST_SQUEEZE_SHORTS_FLUSHED_FADE')) {
    sentences.push('Para pemasang taruhan turun (Short) sudah habis tersapu di atas, tapi investor Amerika tetap tidak mau beli dan harga mulai berbalik merah.');
  } else if (keys.has('SHORT_RELOAD_SQUEEZE_SHIELD')) {
    sentences.push('Harga sedang naik tapi justru makin banyak orang nekat pasang taruhan turun (Short) — biasanya bandar akan menarik harga naik lagi buat menyapu mereka dulu.');
  }
  if (keys.has('SPOT_BUYING_CONFIRMED_1H')) {
    sentences.push('Pembeli uang tunai beneran (Spot, bukan sekadar utang/leverage) baru saja masuk cukup besar dalam 1 jam terakhir.');
  }
  if (keys.has('INTRA_RANGE_W2_HL_SWEEP')) {
    sentences.push('Harga barusan menyapu batas rugi trader di bawah lalu langsung ditadah naik lagi oleh pembeli tunai.');
  }
  if (keys.has('WEEKLY_OPEN_FAKEOUT_SHORT')) {
    sentences.push('Lonjakan awal minggu di atas harga pembukaan Senin ditolak oleh jualan investor Amerika — rawan tertarik balik turun ke harga buka Senin.');
  }
  if (keys.has('BEAR_PUMP_BART_WARNING')) {
    sentences.push('Lonjakan tajam di musim turun barusan ditolak oleh investor Amerika — secara sejarah pola seperti ini selalu turun balik ke titik awal sebelum lonjakan.');
  }

  // 4. Pump & Cuci Posisi Utang (Leverage)
  if (keys.has('PUMP_SIGNAL_CONFIRMED')) {
    sentences.push('Harga baru saja menembus atap 24 jam dengan dorongan pembeli tunai besar dan dukungan investor Amerika.');
  } else if (keys.has('PUMP_SIGNAL_EARLY')) {
    const a = alerts.find(x => x.key === 'PUMP_SIGNAL_EARLY');
    const isBearBounce = a?.title?.includes('4H BEAR');
    sentences.push(isBearBounce
      ? 'Ada lonjakan beli 1 jam yang cukup kencang, tapi ingat tren besarnya masih musim turun (hati-hati pantulan jebakan).'
      : 'Mulai muncul dorongan beli kencang dalam 1 jam terakhir yang mencoba menembus atap terdekat.');
  }

  if (keys.has('LONG_WASHOUT_COMPLETE')) {
    sentences.push('Orang-orang yang beli pakai utang (leverage) sudah selesai tercuci bersih dan harga 1 jam terakhir mulai berhenti turun.');
  } else if (keys.has('LONG_WASHOUT_EARLY')) {
    const a = alerts.find(x => x.key === 'LONG_WASHOUT_EARLY');
    const waitTurn = a?.title?.includes('TUNGGU CANDLE 1H');
    sentences.push(waitTurn
      ? 'Posisi beli pakai utang sudah banyak terbuang, TAPI harga masih meluncur turun — tunggu sampai benar-benar berhenti turun dulu.'
      : 'Orang-orang yang beli pakai utang (leverage) baru bersih separuh (3 dari 6 tanda), belum bersih total.');
  }

  if (keys.has('SHORT_WASHOUT_COMPLETE')) {
    sentences.push('Orang-orang yang taruhan turun (Short) sudah habis tersapu — bensin pendorong kenaikan mulai habis.');
  } else if (keys.has('SHORT_WASHOUT_EARLY')) {
    sentences.push('Para pemasang Short sudah lumayan banyak yang tersapu — tenaga kenaikan mulai melemah.');
  } else if (keys.has('SHORT_SQUEEZE_BUILDING')) {
    sentences.push('Yang taruhan harga turun (Short) lagi kepenuhan di banyak bursa — hati-hati harga bisa ditarik naik mendadak.');
  }

  // 5. Gerak Menyempit & Terlalu Melar
  if (keys.has('EXTREME_SQUEEZE_COIL')) {
    sentences.push('Gerak harga lagi sempit banget kayak per yang ditekan — biasanya sebentar lagi bakal meledak kencang ke salah satu arah.');
  }
  if (keys.has('OVEREXTENDED_48H_DROP')) {
    sentences.push('Harga sudah jatuh terlalu dalam dalam 2 hari terakhir dan mulai mencoba menahan pijakan.');
  } else if (keys.has('OVEREXTENDED_48H_PUMP')) {
    sentences.push('Harga sudah naik terlalu kencang dalam 2 hari terakhir, rawan istirahat/turun sebentar.');
  }

  // 6. Perubahan Arah Tren & Sentuhan Level
  if (keys.has('H4_ST_FLIP_DOWN') && !keys.has('E1B_4H_EXIT_CASH')) {
    sentences.push('Arah tren menengah (4 jam) resmi patah dan berbalik turun.');
  } else if (keys.has('H4_ST_FLIP_UP') && !keys.has('E1B_4H_ENTRY_LONG')) {
    sentences.push('Arah tren menengah (4 jam) resmi berbalik naik.');
  } else if (keys.has('H1_ST_FLIP_DOWN') && !keys.has('RISK_SHIELD_WARNING')) {
    sentences.push('Garis penahan jangka pendek (1 jam) baru saja jebol ke bawah.');
  } else if (keys.has('H1_ST_FLIP_UP')) {
    sentences.push('Arah jangka pendek (1 jam) mulai mencoba memantul naik.');
  }

  if (keys.has('SUPPORT_455K_BOUNCE_SIGNAL') && !keys.has('PUMP_SIGNAL_CONFIRMED') && !keys.has('PUMP_SIGNAL_EARLY')) {
    sentences.push('Harga berhasil memantul dari lantai penahan terdekat disertai masuknya pembeli tunai.');
  }
  if (keys.has('H1_SPIKE_BEAR_FLUSH')) {
    sentences.push('Barusan terjadi bantingan turun yang tajam dalam 1 jam terakhir.');
  } else if (keys.has('H1_SPIKE_BULL_IMPULSE')) {
    sentences.push('Barusan terjadi tarikan naik yang cepat dalam 1 jam terakhir.');
  }

  const dnBreaks = alerts.filter(a => a.key.startsWith('LVL_DN_'));
  const upBreaks = alerts.filter(a => a.key.startsWith('LVL_UP_'));
  const wicks = alerts.filter(a => a.key.startsWith('WICK_'));
  const pickLevelName = (a) => {
    const m = a.title.match(/\(\$[^)]+\)/);
    return m ? m[0].slice(1, -1) : a.title.replace(/^[^\s]+\s+[^:]+:\s*/, '');
  };
  if (dnBreaks.length) {
    sentences.push(`Harga baru saja jebol ke bawah batas ${pickLevelName(dnBreaks[0])}.`);
  } else if (upBreaks.length) {
    sentences.push(`Harga berhasil menembus ke atas batas ${pickLevelName(upBreaks[upBreaks.length - 1])}.`);
  } else if (wicks.length) {
    sentences.push(`Harga barusan nyundul area keramat ${pickLevelName(wicks[0])}, tapi belum tembus penuh.`);
  }

  if (keys.has('DONCHIAN_24H_BREAKDOWN') && !dnBreaks.length) {
    sentences.push('Harga mencetak rekor terendah baru dalam 24 jam terakhir.');
  } else if (keys.has('DONCHIAN_24H_BREAKOUT') && !upBreaks.length) {
    sentences.push('Harga menembus rekor tertinggi 24 jam terakhir.');
  }

  if (keys.has('MICRO_WHALE_FLIP_LONG')) {
    sentences.push('Pemain bermodal besar (Whale) mulai pindah haluan dari taruhan turun ke posisi beli.');
  }
  if (keys.has('MICRO_CB_PREM_GREEN')) {
    sentences.push('Investor besar Amerika (Coinbase) mulai aktif belanja Bitcoin lagi.');
  }
  if (keys.has('MICRO_FUNDING_NEG_EXTREME') && !keys.has('SHORT_SQUEEZE_BUILDING')) {
    sentences.push('Terlalu banyak orang taruhan harga turun, hati-hati rawan ditarik memantul tiba-tiba.');
  } else if (keys.has('MICRO_FUNDING_POS_EXTREME')) {
    sentences.push('Terlalu banyak orang beli pakai utang dengan bunga mahal, rawan dibanting turun.');
  }
  if (keys.has('MICRO_DERIBIT_SKEW_PANIC')) {
    sentences.push('Pemain besar lagi ramai-ramai beli "asuransi" takut harga jatuh.');
  } else if (keys.has('MICRO_DERIBIT_SKEW_UNWIND')) {
    sentences.push('Ketakutan pemain besar akan kejatuhan harga mulai mereda.');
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
  const isHtfTop = tp?.htf_top_context === 'HTF_TOP_ZONE';
  const sp = bt?.swing_plan || null;
  const isBearSwing = bt?.swing_engine_mode === 'BEAR_SWING_MODE';

  // 1. Judul Utama (jelas & langsung kebayang)
  let badge = '📋 CEK KONDISI BTC';
  if (keys.has('E1B_4H_ENTRY_LONG')) {
    badge = '🚀 LAMPU HIJAU TREN NAIK BTC';
  } else if (keys.has('E1B_4H_EXIT_CASH')) {
    badge = '🛑 TREN PATAH — AMANKAN KE CASH';
  } else if (keys.has('RISK_SHIELD_WARNING')) {
    badge = '🛡️ ALARM PENGAMAN DINI BTC';
  } else if (keys.has('BOTTOM_INSTITUTIONAL_CONFIRMED') || keys.has('BOTTOM_PANIC_EXHAUSTED')) {
    badge = isBearSwing ? '🐻🟢 WAKTUNYA BELI PANTULAN 1–2 MINGGU' : '🟢 WAKTUNYA BELI SIMPAN 2–4 MINGGU';
  } else if (keys.has('TOP_PERP_US_DIV_CONFIRMED')) {
    badge = isHtfTop ? '🟡 AWAS HARGA MULAI DI PUCUK TINGGI' : '⚠️ AWAS MENTOK ATAP PANTULAN';
  } else if (keys.has('PUMP_SIGNAL_CONFIRMED')) {
    badge = '🚀 DORONGAN NAIK KUAT BTC';
  } else if (keys.has('BEAR_TRAP_FAILED_BREAKDOWN_SQUEEZE')) {
    badge = '🚨🪤 BREAKDOWN 4H GAGAL (BEAR-TRAP) — TUTUP SHORT, SAPU ATAS!';
  } else if (keys.has('HIGH_BOUNCE_ROCKET_IGNITION')) {
    badge = '🚀🔥 BENSIN SHORT + API TUNAI MENYALA — AWAS PANTULAN TINGGI!';
  } else if (keys.has('HOLLOW_DEAD_CAT_TRAP_LONGS')) {
    badge = '💀🩸 PANTULAN KOSONG DEAD-CAT — TRAPPED LONGS SIAP DIBILAS!';
  } else if (keys.has('BROAD_FUNDING_CONTAGION_SQUEEZE')) {
    badge = '🚨🔥 SHORT KEPENUHAN + AMERIKA BELI — TUTUP SHORT!';
  } else if (keys.has('TRAPPED_LATE_SHORTS_AT_LOWS')) {
    badge = '🚨🛡️ BANYAK SHORT NYANGKUT DI BAWAH — AMANKAN KE MODAL!';
  } else if (keys.has('TRAPPED_LATE_LONGS_AT_HIGHS')) {
    badge = '🚨🩸 BANYAK LONG NYANGKUT DI PUCUK — AWAS DIBILAS TURUN!';
  } else if (keys.has('BEAR_RANGE_HIGH_PURGE_SHORT')) {
    badge = '🔴🎯 SAPUAN ATAP RANGE BEAR SELESAI — PANEN KOLAM BAWAH!';
  } else if (keys.has('POST_SQUEEZE_SHORTS_FLUSHED_FADE') || keys.has('BEAR_M_TOP_US_DIV_BREAKDOWN')) {
    badge = '🔴📉 PUCUK PANTULAN PATAH — RAWAN LANJUT TURUN';
  } else if (keys.has('LONG_WASHOUT_COMPLETE') || keys.has('H4_ST_FLIP_UP') || keys.has('SUPPORT_455K_BOUNCE_SIGNAL') || keys.has('SPOT_BUYING_CONFIRMED_1H') || keys.has('INTRA_RANGE_W2_HL_SWEEP')) {
    badge = '✅ SINYAL PENTING PEMBELI MASUK';
  } else if (keys.has('SHORT_WASHOUT_COMPLETE') || keys.has('WEEKLY_OPEN_FAKEOUT_SHORT') || keys.has('BEAR_PUMP_BART_WARNING')) {
    badge = '⚠️ AWAS HARGA MENTOK ATAP';
  } else if (keys.has('SHORT_RELOAD_SQUEEZE_SHIELD') || keys.has('SHORT_SQUEEZE_BUILDING')) {
    badge = '🛡️🔥 JANGAN SHORT DULU — RAWAN DITARIK NAIK';
  } else if (keys.has('DERIBIT_MAJOR_EXPIRY_PIN_24H')) {
    badge = '📌⏳ HARI JATUH TEMPO TARUHAN OPSI BESAR';
  } else if (keys.has('PUMP_SIGNAL_EARLY')) {
    badge = h4.regime_4h === 'BEAR' ? '⚡ PANTULAN SEMENTARA DI MUSIM TURUN' : '⚡ TANDA AWAL HARGA MAU NAIK';
  } else if (keys.has('LONG_WASHOUT_EARLY') || keys.has('SHORT_WASHOUT_EARLY') || keys.has('MICRO_WHALE_FLIP_LONG') || keys.has('MICRO_CB_PREM_GREEN')) {
    badge = '🟡 PANTAU SANTAI BTC';
  } else if (keys.has('EXTREME_SQUEEZE_COIL')) {
    badge = '💣 HARGA SIAP MELEDAK ARAH';
  } else if (keys.has('OVEREXTENDED_48H_PUMP')) {
    badge = '📏 NAIK KECEPATAN — RAWAN TURUN NAPAS';
  } else if (keys.has('OVEREXTENDED_48H_DROP')) {
    badge = '📏 TURUN KEDALAMAN — RAWAN MEMANTUL';
  } else if (alerts.length > 0) {
    badge = '🚨 INFO HARGA BTC';
  }

  // 2. Apa yang barusan terjadi
  const happened = summarizeEventsPlain(alerts, tp);

  // 3. Isi perut pasar (3 kalimat super simpel, nol istilah membingungkan)
  const reads = [];
  const retailHeavy = micro.okx_ls_1h != null && micro.okx_ls_1h > 1.85;
  const whaleShort = (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h < 0.96)
    || (micro.gate_top_pos_ls_1h != null && micro.gate_top_pos_ls_1h < 0.97);
  const whaleLong = (micro.okx_top_pos_ls_1h != null && micro.okx_top_pos_ls_1h >= 1.0)
    && (micro.gate_top_pos_ls_1h == null || micro.gate_top_pos_ls_1h >= 1.0);
  const washRelevant = h4.regime_4h === 'BEAR' || keys.has('LONG_WASHOUT_COMPLETE') || keys.has('LONG_WASHOUT_EARLY');

  if (keys.has('BOTTOM_INSTITUTIONAL_CONFIRMED') || keys.has('BOTTOM_PANIC_EXHAUSTED')) {
    reads.push(isBearSwing
      ? `<b>Peluang pantulan di musim turun sudah matang</b> — penjual panik sudah habis dan pembeli besar Amerika mulai menadah di bawah.`
      : `<b>Peluang beli di musim naik sudah matang</b> — orang yang beli pakai utang sudah bersih dan investor Amerika mulai belanja lagi.`);
  } else if (keys.has('TOP_PERP_US_DIV_CONFIRMED')) {
    reads.push(`<b>Kenaikan mulai tidak sehat</b> — yang ngejar naik cuma spekulan utang, sedangkan investor besar Amerika tidak ikut beli.`);
  } else if (sw.status === 'COMPLETE' || keys.has('SHORT_WASHOUT_COMPLETE')) {
    reads.push(`Orang yang taruhan turun (Short) sudah <b>habis tersapu (${sw.score}/6 tanda)</b> — trader kecil mulai ikut-ikutan beli di pucuk, padahal bandar besar tetap pasang posisi turun.`);
  } else if (sw.status === 'SQUEEZE_RISK' || keys.has('SHORT_SQUEEZE_BUILDING')) {
    reads.push(`Terlalu banyak orang taruhan harga turun di berbagai bursa — <b>hati-hati bandar suka narik harga naik mendadak buat menyapu mereka</b>.`);
  } else if (washRelevant && wash.status === 'COMPLETE') {
    reads.push(`Orang yang beli pakai utang (leverage) sudah <b>bersih tercuci (${wash.score}/6 tanda)</b> dan harga 1 jam terakhir mulai kuat menahan di bawah.`);
  } else if (washRelevant && wash.status === 'EARLY') {
    reads.push(wash.waiting_price_turn
      ? `Posisi beli pakai utang sudah <b>banyak terbuang (${wash.score}/6 tanda)</b>, <b>TAPI harganya sendiri belum berhenti turun</b> — jangan buru-buru ditangkap.`
      : `Orang yang beli pakai utang <b>baru bersih separuh (${wash.score}/6 tanda)</b> — kalau harga goyang, sisa mereka masih bisa ikut keseret turun.`);
  } else if (sw.status === 'EARLY') {
    reads.push(`Bensin kenaikan dari tersapunya pemasang Short <b>mulai menipis (${sw.score}/6 tanda)</b> — harga rawan ketahan di atap.`);
  } else if (!washRelevant) {
    if (whaleLong) {
      reads.push(`Pemain bermodal besar (Whale) ada di kubu beli dan kondisi pasar masih sehat.`);
    } else if (whaleShort) {
      reads.push(`Hati-hati — walau tren kelihatan naik, pemain bermodal besar mulai pasang kuda-kuda taruhan turun.`);
    } else if (retailHeavy) {
      reads.push(`Trader kecil lagi ramai-ramai beli pakai utang, sedangkan pemain besar memilih diam belum ikut mengejar.`);
    } else {
      reads.push(`Posisi trader kecil dan pemain besar masih seimbang — belum ada kepanikan.`);
    }
  } else {
    const ritelTxt = retailHeavy ? 'masih terlalu banyak trader kecil yang nekat beli pakai utang' : 'jumlah pembeli utang mulai turun tapi belum tuntas';
    const whaleTxt = whaleShort ? 'pemain besar masih pegang taruhan turun' : whaleLong ? 'pemain besar mulai melirik beli' : 'pemain besar masih menunggu';
    reads.push(`Pembersihan posisi utang <b>belum selesai (${wash.score}/6 tanda)</b> — ${ritelTxt}, sementara ${whaleTxt}.`);
  }

  // Point B: Amerika (Coinbase) & Arus Tunai
  let usTxt = 'Investor besar Amerika (Coinbase) lagi netral/tenang';
  if (micro.cb_prem_bps != null) {
    if (micro.cb_prem_bps <= -4.0) usTxt = 'Investor besar Amerika (Coinbase) masih jualan deras';
    else if (micro.cb_prem_bps < -1.0) usTxt = 'Investor Amerika masih cenderung jualan tipis (belum mau beli)';
    else if (micro.cb_prem_bps >= 2.0) usTxt = 'Investor besar Amerika (Coinbase) mulai aktif belanja tunai';
    else usTxt = 'Tekanan jual dari investor Amerika mulai berhenti';
  }
  const sellHeavy = (micro.okx_taker_1h_sell_m != null && micro.okx_taker_1h_buy_m != null && micro.okx_taker_1h_sell_m > micro.okx_taker_1h_buy_m * 1.15)
    || (micro.bin_spot_delta_1h_vol_ratio != null ? micro.bin_spot_delta_1h_vol_ratio <= -0.15 : (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc < -100));
  const buyStrong = (micro.bin_spot_delta_1h_vol_ratio != null ? micro.bin_spot_delta_1h_vol_ratio >= 0.18 : (micro.binance_spot_delta_1h_btc != null && micro.binance_spot_delta_1h_btc >= 150))
    || (micro.okx_taker_1h_buy_m != null && micro.okx_taker_1h_sell_m != null && micro.okx_taker_1h_buy_m > micro.okx_taker_1h_sell_m * 1.2);
  const flowTxt = sellHeavy
    ? 'dan dalam 1 jam terakhir penjual masih lebih galak dari pembeli'
    : buyStrong
      ? 'dan pembeli uang tunai (Spot) terlihat ramai masuk di jam terakhir'
      : 'dan transaksi beli-jual di pasar global lagi cukup berimbang';
  reads.push(`${usTxt}, ${flowTxt}.`);

  // Point C: Arah Jangka Pendek vs Tren Besar
  const allDown = h4.supertrend_dir === 'DOWN' && h1.supertrend_10_3_dir === 'DOWN' && m30.supertrend_10_3_dir === 'DOWN';
  const allUp = h4.supertrend_dir === 'UP' && h1.supertrend_10_3_dir === 'UP';
  const sr = computeSupportResistance({ eng, micro });
  const supHint = sr.support_hint || nearestSupportHint(livePx, h1.supertrend_line_usd);
  if (allDown) {
    reads.push(`Arah pendek (1 jam) maupun tren besar (4 jam) sama-sama masih turun — lantai penahan terdekat ada di <b>${supHint}</b>.`);
  } else if (h4.regime_4h === 'BEAR' && h1.supertrend_10_3_dir === 'UP') {
    reads.push(`Jangka pendek (1 jam) memang lagi memantul naik, tapi ingat tren besarnya masih musim turun — jangan gampang ketipu pantulan sesaat.`);
  } else if (allUp) {
    reads.push(`Arah pendek (1 jam) dan menengah (4 jam) kompak mengarah naik, dengan lantai penahan terdekat di <b>${sr.s1_label}</b>.`);
  } else {
    reads.push(`Harga jangka pendek lagi tarik-tarikan di dalam tren besar yang ${h4.regime_4h === 'BEAR' ? 'masih turun' : 'masih naik'} — perhatikan lantai <b>${supHint}</b>.`);
  }

  // 4. Kesimpulan Harus Ngapain Sekarang (jelas, tegas, ramah anak 15 tahun)
  let action = '';
  if (keys.has('BEAR_TRAP_FAILED_BREAKDOWN_SQUEEZE')) {
    action = `<b>WAJIB TUTUP SEMUA POSISI SHORT BAWAH SEKARANG!</b> Penembusan lantai 4 jam terbukti gagal (Bear-Trap) dan sudah direbut naik oleh pembeli Spot (menahan Short di kondisi ini hancur: PF 0,15 / Bear WR 0%). Jangan tertipu diskon Coinbase AS — shorters yang terjebak di lantai bakal memicu roket sapu naik ke <b>Lapis 1 (pucuk 7 hari, WR 77,8% · PF 4,45)</b> hingga <b>Lapis 2 Domino (atap range 25 hari, 87,5% lanjut tersapu bila jaraknya rapat ≤ +2,5%)</b>!`;
  } else if (keys.has('HIGH_BOUNCE_ROCKET_IGNITION')) {
    action = `<b>SEGERA AMANKAN / KUNCI UNTUNG POSISI SHORT SEKARANG!</b> Bensin shorters telat di dasar baru saja disulut oleh belanja uang tunai (Spot) dan masuknya pembeli Coinbase AS (Hukum #19: ngotot tahan Short hancur dengan PF 0,67). Harga berpeluang memantul tinggi menuju <b>Lapis 1 (~75% bensin saat ini)</b> hingga <b>Lapis 2 Domino (~25% squeeze tinggi)</b>!`;
  } else if (keys.has('HOLLOW_DEAD_CAT_TRAP_LONGS')) {
    action = `<b>DILARANG KEJAR BELI (LONG) — AMAN TAHAN POSISI SHORT!</b> Pantulan ini terbukti cuma pantulan kosong (Dead-Cat): ritel FOMO beli pakai utang, tapi paus Spot dan investor Amerika justru jualan (Long Chase OOS PF 0,32–0,49 hancur, lanjut Short OOS PF 1,53–2,24).`;
  } else if (keys.has('BROAD_FUNDING_CONTAGION_SQUEEZE')) {
    action = `<b>Kalau pegang posisi turun (Short), segera tutup/amankan untung sekarang!</b> Mayoritas bursa sudah kepenuhan orang pasang Short dan Amerika barusan masuk beli — peluang harga memantul naik sangat kuat.`;
  } else if (keys.has('TRAPPED_LATE_SHORTS_AT_LOWS')) {
    action = `<b>Kalau kamu punya Short dari harga bawah, WAJIB geser batas rugi (Stop-Loss) ke harga modal/impas sekarang &amp; cabut antrean Short yang terlalu dekat!</b> Banyak shorters telat yang terjebak di bawah dan ` + `9 dari 10 kejadian seperti ini disapu naik dulu oleh bandar.`;
  } else if (keys.has('TRAPPED_LATE_LONGS_AT_HIGHS')) {
    action = `<b>Kalau kamu telat beli (Long) di atas, segera keluar saat harga balik modal (impas) &amp; jangan pasang antrean beli terlalu dekat!</b> Banyak pembeli pucuk yang nyangkut sementara Amerika jualan — harga rawan dibanting turun buat membilas mereka.`;
  } else if (keys.has('BEAR_RANGE_HIGH_PURGE_SHORT')) {
    action = `<b>Dilarang keras FOMO beli tembus atap (Breakout Long)!</b> Sapuan atap kotak multi-minggu di musim turun sudah ditutup merah 4 jam disertai jualan paus Spot (81,3% menang, PF 4,03). Kalau ambil posisi Short, pasang batas rugi struktur +3,2% di atas pucuk sapuan, <b>wajib kunci mayoritas untung di Lapis 1 (0,50–0,618 Fib, karena 75%–81% berhenti/mantul di sana)</b>, dan sisakan sedikit saja untuk Lapis 2 Domino (dasar lama 1,0 Fib) hanya jika nanti jeroan di lantai 0,618 Fib masih bocor merah.`;
  } else if (keys.has('BEAR_M_TOP_US_DIV_BREAKDOWN')) {
    action = `<b>Jangan buru-buru tangkap pisau beli dulu!</b> Pola puncak huruf M baru saja patah disertai jualan Amerika — harga biasanya turun menguji lantai penentu 4 jam dulu. Kalau mau Short, batas rugi wajib di atas pucuk utama (jangan terlalu mepet), dan jangan telat baru buka Short kalau harga sudah terlanjur jatuh dekat lantai bawah.`;
  } else if (keys.has('POST_SQUEEZE_SHORTS_FLUSHED_FADE') || keys.has('WEEKLY_OPEN_FAKEOUT_SHORT')) {
    action = `<b>Jangan ikut-ikutan beli di pucuk ini!</b> Bensin kenaikan sudah habis dan investor Amerika menolak harga atas ini — harga berpeluang besar berbalik turun.`;
  } else if (keys.has('SHORT_RELOAD_SQUEEZE_SHIELD')) {
    action = `<b>Tahan tangan: JANGAN nekat buka Short dulu, tapi jangan kejar Beli di pucuk juga!</b> Lagi banyak orang baru pasang Short saat harga naik — biarkan bandar menyapu mereka ke atas dulu sampai habis, baru cari peluang turun.`;
  } else if (keys.has('E1B_4H_ENTRY_LONG')) {
    action = `<b>Lampu hijau tren besar sudah nyala — boleh mulai cicil beli sesuai rencana!</b> Selama tren besar ini belum patah, jangan panik kalau ada goyangan kecil dan tetap pasang batas pengaman.`;
  } else if (keys.has('E1B_4H_EXIT_CASH')) {
    action = `<b>Amankan uang ke Cash dulu!</b> Tren naik utamanya sudah patah, jadi jangan memaksa menahan posisi beli.`;
  } else if (keys.has('RISK_SHIELD_WARNING')) {
    action = `<b>Kalau lagi pegang posisi beli, mulai amankan sebagian untung atau naikkan batas pengaman (Stop-Loss)!</b> Tenaga jangka pendeknya mulai melemah duluan.`;
  } else if (keys.has('BOTTOM_INSTITUTIONAL_CONFIRMED') || keys.has('BOTTOM_PANIC_EXHAUSTED')) {
    action = sp
      ? (isBearSwing
          ? `<b>Waktunya ambil peluang BELI PANTULAN (tahan maksimal 1–2 minggu)!</b> Masuk di sekitar <b>${fmtUsd(sp.entry_usd)}</b>, pasang batas rugi ketat di <b>${fmtUsd(sp.stop_loss_usd)} (-${sp.risk_pct}%)</b>, dan <b>langsung bungkus semua untung di ${fmtUsd(sp.take_profit_usd)} (+${sp.take_profit_pct}%)</b> karena ini masih musim turun!`
          : `<b>Waktunya BELI SIMPAN ikut tren naik (2–4 minggu)!</b> Masuk di sekitar <b>${fmtUsd(sp.entry_usd)}</b>, pasang batas rugi di <b>${fmtUsd(sp.stop_loss_usd)} (-${sp.risk_pct}%)</b>, target awal <b>${fmtUsd(sp.initial_target_21d_high_usd)}</b> (kalau sudah untung +7%, biarkan jalan sambil dikawal batas pengaman).`)
      : `<b>Sinyal beli bawah sudah menyala!</b> Boleh mulai cicil beli dengan batas pengaman ketat di bawah lantai <b>${sr.s1_label}</b>.`;
  } else if (keys.has('TOP_PERP_US_DIV_CONFIRMED') || sw.status === 'COMPLETE' || keys.has('SHORT_WASHOUT_COMPLETE')) {
    action = `<b>Jangan kejar beli di harga atas sekarang!</b> Kenaikan ini mulai kehabisan bensin dan tidak didukung investor Amerika. Kalau kamu sudah beli dari bawah, ini tempat yang bagus buat bungkus sebagian untung.`;
  } else if (keys.has('SPOT_BUYING_CONFIRMED_1H') || keys.has('INTRA_RANGE_W2_HL_SWEEP')) {
    action = `<b>Pembeli uang tunai (Spot) sudah mulai masuk menadah!</b> Kalau kamu punya Short, amankan untungmu; kalau mau ikut beli jangka pendek, pastikan pasang batas rugi ketat di bawah lantai terbaru.`;
  } else if (keys.has('PUMP_SIGNAL_CONFIRMED')) {
    action = `<b>Dorongan naik asli terkonfirmasi!</b> Kalau mau ikut beli, jangan kejar pas lagi melonjak tinggi — tunggu harga turun sedikit menguji lantai <b>${sr.s1_label}</b>. Kalau pegang Short, segera amankan risiko.`;
  } else if (sw.status === 'SQUEEZE_RISK' || keys.has('SHORT_SQUEEZE_BUILDING')) {
    action = `<b>Jangan ikut-ikutan buka Short di harga bawah sekarang!</b> Yang pasang Short lagi terlalu ramai, rawan disapu naik mendadak oleh bandar.`;
  } else if ((washRelevant && wash.status === 'COMPLETE') || keys.has('LONG_WASHOUT_COMPLETE')) {
    action = `<b>Sudah mulai aman buat melirik cicil beli bertahap!</b> Penjual panik pakai utang sudah bersih dan harga mulai berhenti turun. Jangan langsung masuk semua uang sekaligus, tetap pasang pengaman di bawah <b>${supHint}</b>.`;
  } else if ((washRelevant && wash.status === 'EARLY') || keys.has('LONG_WASHOUT_EARLY')) {
    action = wash.waiting_price_turn
      ? `<b>Sabar sebentar lagi — JANGAN tangkap pisau jatuh dulu!</b> Tunggu harganya benar-benar berhenti turun dan bot mengirim sinyal beli yang matang.`
      : `<b>Duduk manis saja dulu, belum waktunya masuk uang penuh.</b> Mau beli masih kemahalan/belum bersih, mau kejar di tengah jalan juga rawan kena gocek. Tunggu sinyal matang berikutnya dari bot.`;
  } else if (h4.regime_4h === 'BEAR' && h1.supertrend_10_3_dir === 'UP' && (whaleShort || (micro.cb_prem_bps != null && micro.cb_prem_bps < -1))) {
    action = `<b>Jangan ketipu ikut kejar kenaikan ini!</b> Investor Amerika belum ikut beli, jadi pantulan seperti ini sering cuma jebakan sebelum turun lagi. Lebih aman sabar menunggu di pinggir.`;
  } else if (h4.regime_4h === 'BEAR') {
    action = `<b>Tahan tangan dulu — jangan buru-buru serok beli di sini.</b> Harga masih rawan melorot mencari lantai bawah di <b>${supHint}</b>. Tunggu sampai bot memberi sinyal lantai sudah aman.`;
  } else {
    action = `<b>Santai dulu di pinggir lapangan.</b> Belum ada peluang yang benar-benar matang dan aman; biarkan bot terus memantau buat kamu.`;
  }

  return { badge, livePx, happened, sr, reads, action };
}

export function evaluateBearPumpBartWatch(micro, eng = null, bars4h = null) {
  // Cross-Cycle Empirical Lesson (2020–2026, 71 Bear-Regime 12H Pumps >= +6.5%):
  //   - Fase 1 (Bart Retrace Law): When BTC is in Bear Regime (< 200D EMA & 50D < 200D), surges >= +6.5%
  //     within 12H (3 x 4H bars), fails below 20D EMA (4H EMA120) with an upper-wick pullback <= -1.8%
  //     from peak, AND US Coinbase Spot is at discount (<= -3.0 bps), 17/17 (100.0%) historical cases
  //     retraced back to the Pre-Pump Origin Zone within <= 7 days (vs 5/6 = 83.3% breakout continuation
  //     when Coinbase Premium >= +1.0 bps & 4H closes > 20D EMA).
  //   - Fase 2 (Origin Retest Jeroan — 30 Jun / 13 Jul 2022 vs 10 Jun 2022 / 3 Dec 2026):
  //     Once price returns to the Pre-Pump Origin Zone (<= origin + 25% of pump amplitude) within <= 9 days:
  //       * ABSORBED (Wave-2 Rally Launch): Deep-Value Discount (<= 0.82x 200D EMA) + US Coinbase Absorbing
  //         (CB >= -7.5 bps & +3.5 bps recovery) + Cooled/Negative Perp Funding (<= +0.0005%) + Spring/Hold
  //         at Origin (>= 0.975x origin, close >= 0.995x origin) with Positive Spot Taker Delta.
  //       * LEAKING (Waterfall Continuation): Close < 0.985x origin with red candle, negative Spot Delta,
  //         and worsening Coinbase discount (<= -10.0 bps).
  if (!Array.isArray(bars4h) || bars4h.length < 320) {
    return { active: false, stage: 'INACTIVE', reason: 'INSUFFICIENT_4H_HISTORY' };
  }

  const N = bars4h.length;
  const lastIdx = N - 1;
  const closes = bars4h.map(b => b.c);
  const e120 = ema(closes, 120); // 20D EMA
  const eFast = N >= 1200 ? ema(closes, 300) : ema(closes, 50);   // 50D EMA (or 4H EMA50 fallback)
  const eSlow = N >= 1200 ? ema(closes, 1200) : ema(closes, 200); // 200D EMA (or 4H EMA200 fallback)

  if (!e120[lastIdx] || !eFast[lastIdx] || !eSlow[lastIdx]) {
    return { active: false, stage: 'INACTIVE', reason: 'EMA_WARMUP' };
  }

  // Scan backward up to 54 x 4H bars (9 days) for the most recent Bear-Squeeze Upper-Wick Rejection.
  // Checks both same-bar spike+wick (e.g. a 4H bar that spiked +11% and rejected -3.2% off its high)
  // and 1-bar settle after spike, newest first so a fresh spike always supersedes an older cycle.
  let found = null;
  const minScan = Math.max(4, lastIdx - 54);
  for (let sIdx = lastIdx; sIdx >= minScan; sIdx--) {
    for (const i of [sIdx, sIdx - 1]) {
      if (i < 3) continue;
      const preIdx = Math.max(0, i - 3);
      if (!(closes[preIdx] < eSlow[preIdx] && eFast[preIdx] < eSlow[preIdx])) continue;

      // Chronological causality: find lowest point first, then highest peak ON OR AFTER that low!
      const candLows = [
        { idx: preIdx, px: bars4h[preIdx].c },
        { idx: i - 2,  px: bars4h[i - 2].l },
        { idx: i - 1,  px: bars4h[i - 1].l },
        { idx: i,      px: bars4h[i].l },
      ];
      let originObj = candLows[0];
      for (const c of candLows) if (c.px < originObj.px) originObj = c;

      let peakIdx = -1, hi12 = -Infinity;
      for (let k = Math.max(i - 2, originObj.idx); k <= i; k++) {
        // If low and high are on the exact same 4H bar, only count as a pump if that bar rallied above prior close
        if (k === originObj.idx && originObj.idx > preIdx && bars4h[k].c < bars4h[k - 1].c) continue;
        if (bars4h[k].h > hi12) { hi12 = bars4h[k].h; peakIdx = k; }
      }
      if (peakIdx < 0 || !isFinite(hi12)) continue;

      const originLow = originObj.px;
      const pumpPct = originLow > 0 ? ((hi12 / originLow) - 1) * 100 : 0;
      if (pumpPct < 6.5) continue;

      // Settle bar sIdx must not have already crashed below the pump midpoint on a multi-bar dump;
      // if sIdx === peakIdx + 1 or sIdx === peakIdx, it marks the initial upper-wick rejection!
      if (sIdx > peakIdx + 1) continue;

      const peakHigh = Math.max(hi12, sIdx === peakIdx ? hi12 : bars4h[sIdx].h);
      const settleClose = bars4h[sIdx].c;
      const pullbackPct = peakHigh > 0 ? ((settleClose / peakHigh) - 1) * 100 : 0;
      if (pullbackPct > -1.8) continue;
      if (settleClose >= e120[sIdx]) continue; // held above 20D EMA -> not a failed bear squeeze

      found = {
        spikeIdx: peakIdx,
        settleIdx: sIdx,
        originLow,
        peakHigh,
        pumpPct: +(((peakHigh / originLow) - 1) * 100).toFixed(1),
        settlePullbackPct: +pullbackPct.toFixed(2),
      };
      break;
    }
    if (found) break;
  }

  if (!found) {
    return { active: false, stage: 'INACTIVE', reason: 'NO_RECENT_BEAR_SQUEEZE_SPIKE' };
  }

  const cbPrem = micro?.cb_prem_bps ?? micro?.cb_prem_closed_1h_bps ?? null;
  const cbImp = Math.max(micro?.cb_prem_improve24h_bps ?? 0, micro?.cb_prem_improve72h_bps ?? 0);
  const barsSinceSettle = lastIdx - found.settleIdx;

  // On a brand-new spike (barsSinceSettle <= 2), require Coinbase discount <= -3.0 bps (if CB data is present)
  // so genuine US-led breakouts (Contrast Group B: CB >= +1 bps) are never misclassified as Bart traps!
  if (barsSinceSettle <= 2 && cbPrem != null && cbPrem > -3.0) {
    return { active: false, stage: 'INACTIVE', reason: 'US_COINBASE_NOT_DISCOUNTED' };
  }

  // Check if invalidated upstairs by a clean 4H close above peakHigh * 1.005
  for (let j = found.settleIdx + 1; j <= lastIdx; j++) {
    if (bars4h[j].c >= found.peakHigh * 1.005) {
      return { active: false, stage: 'INVALIDATED_BULL_RECLAIM', reason: 'EXCEEDED_SPIKE_PEAK' };
    }
  }

  const curBar = bars4h[lastIdx];
  const livePx = micro?.live_spot_usd ?? eng?.price_usd ?? curBar.c;
  const pumpAmp = Math.max(1, found.peakHigh - found.originLow);
  const retestZoneTop = found.originLow + 0.25 * pumpAmp;
  const retraceDonePct = +(((found.peakHigh - livePx) / pumpAmp) * 100).toFixed(1);
  const ratio200d = +(curBar.c / eSlow[lastIdx]).toFixed(3);

  // Check if any bar after settleIdx (or current live price) has reached the Pre-Pump Origin Retest Zone (>= 75% retrace)
  let touchedOriginZone = livePx <= retestZoneTop;
  let minPostSpikeLow = livePx;
  for (let j = found.settleIdx + 1; j <= lastIdx; j++) {
    if (bars4h[j].l <= retestZoneTop) touchedOriginZone = true;
    if (bars4h[j].l < minPostSpikeLow) minPostSpikeLow = bars4h[j].l;
  }

  // Evaluate 4 Cross-Cycle Origin Absorption ("Jeroan") Pillars (30 Jun / 13 Jul 2022 vs 10 Jun 2022)
  const fundCandidates = [
    micro?.okx_funding_8h_pct,
    micro?.hl_funding_8h_pct,
    micro?.bitget_funding_8h_pct,
    micro?.tf_bottom_8h?.fund_min32h_8h_pct,
  ].filter(v => v != null && isFinite(v));
  const minFund = fundCandidates.length ? Math.min(...fundCandidates) : null;
  const spotDelta4h = micro?.bin_spot_delta_4h_latest_btc ?? null;
  const spotDelta1h = micro?.binance_spot_delta_1h_btc ?? null;

  const g1DeepValue = ratio200d <= 0.82;
  const g2CbAbsorb = cbPrem != null && cbPrem >= -7.5 && (cbPrem >= -2.0 || cbImp >= 3.5);
  const g3FundCool = minFund != null && minFund <= 0.0005;
  const g4SpringSpot = Boolean(
    minPostSpikeLow >= found.originLow * 0.975 &&
    curBar.c >= found.originLow * 0.995 &&
    (curBar.c > curBar.o || (eng?.ltf_1h_hud?.supertrend_10_3_dir === 'UP')) &&
    ((spotDelta4h != null && spotDelta4h >= 120) || (spotDelta1h != null && spotDelta1h >= 80))
  );

  const absorptionChecks = [
    { id: 'deep_value_discount', ok: g1DeepValue, label: `Diskon Bear <= 0.82x 200D EMA (${ratio200d.toFixed(2)}x)` },
    { id: 'us_coinbase_absorption', ok: g2CbAbsorb, label: `Coinbase AS menyerap >= -7.5 bps & pulih (kini ${cbPrem != null ? fmtSigned(cbPrem, ' bps', 1) : 'n/a'}, pulih +${cbImp.toFixed(1)} bps)` },
    { id: 'funding_washed_cool', ok: g3FundCool, label: `Funding perp dingin/negatif <= +0.0005% (${minFund != null ? fmtSigned(minFund, '%', 4) : 'n/a'})` },
    { id: 'spring_and_spot_turn', ok: g4SpringSpot, label: `Pangkal bertahan/Spring >= ${fmtUsd(Math.round(found.originLow * 0.975))} & SpotΔ hijau (${spotDelta1h != null ? fmtSigned(spotDelta1h, ' BTC', 0) : 'n/a'})` },
  ];
  const absorptionScore = absorptionChecks.filter(c => c.ok).length;
  const absorptionPassed = absorptionChecks.filter(c => c.ok).map(c => c.label);
  const absorptionMissing = absorptionChecks.filter(c => !c.ok).map(c => c.label);

  const isLeaking = touchedOriginZone && Boolean(
    curBar.c < found.originLow * 0.985 &&
    curBar.c < curBar.o &&
    ((cbPrem != null && cbPrem <= -10.0) || (spotDelta4h != null && spotDelta4h <= -200) || (spotDelta1h != null && spotDelta1h <= -120))
  );

  let stage = 'STAGE_1_BART_RETRACE_WARNING';
  if (touchedOriginZone) {
    if (absorptionScore === 4) stage = 'ORIGIN_RETEST_ABSORBED';
    else if (isLeaking) stage = 'ORIGIN_RETEST_LEAKING';
    else stage = 'STAGE_2_AT_ORIGIN_TESTING';
  }

  return {
    active: true,
    stage,
    spike_bar_utc: new Date(bars4h[found.spikeIdx].t + 14400000).toISOString(),
    settle_bar_utc: new Date(bars4h[found.settleIdx].t + 14400000).toISOString(),
    bars_since_settle: barsSinceSettle,
    origin_low_usd: Math.round(found.originLow),
    retest_zone_top_usd: Math.round(retestZoneTop),
    peak_high_usd: Math.round(found.peakHigh),
    ema20d_usd: Math.round(e120[lastIdx]),
    pump_pct: found.pumpPct,
    retrace_done_pct: retraceDonePct,
    ratio_ema200d: ratio200d,
    cb_prem_bps: cbPrem,
    cb_improve_bps: +cbImp.toFixed(1),
    min_funding_8h_pct: minFund,
    touched_origin_zone: touchedOriginZone,
    absorption_score: absorptionScore,
    absorption_max: 4,
    absorption_checks: absorptionChecks,
    absorption_passed: absorptionPassed,
    absorption_missing: absorptionMissing,
  };
}

export function formatBearBartTelegramLines(bw) {
  if (!bw || !bw.active) return [];
  const header = `<b>🧪 Radar Lonjakan Tajam Musim Turun (Pola Bart):</b>`;
  const mapLine = `• Jejak Lonjakan: Harga sempat loncat dari <b>${fmtUsd(bw.origin_low_usd)} → ${fmtUsd(bw.peak_high_usd)} (+${bw.pump_pct}%)</b> tapi ketahan di bawah atap <b>${fmtUsd(bw.ema20d_usd)}</b> (sudah turun balik <b>${bw.retrace_done_pct}%</b> menuju titik awal <b>${fmtUsd(bw.origin_low_usd)}–${fmtUsd(bw.retest_zone_top_usd)}</b>).`;

  let verdictLine = '';
  if (bw.stage === 'STAGE_1_BART_RETRACE_WARNING') {
    verdictLine = `• Artinya: ⚠️ <b>AWAS POLA BART (17 dari 17 Kejadian Turun Balik!)</b> — lonjakan tajam di musim turun yang tidak didukung pembeli Amerika dalam sejarahnya <b>100% selalu turun balik ke titik awal (${fmtUsd(bw.origin_low_usd)}–${fmtUsd(bw.retest_zone_top_usd)})</b> dalam seminggu. Jangan kejar beli di atas!`;
  } else if (bw.stage === 'ORIGIN_RETEST_ABSORBED') {
    verdictLine = `• Artinya: 🟢 <b>TITIK AWAL DITADAH PEMBELI AMERIKA (4/4 Tanda Aman!)</b> — harga sudah kembali ke titik awal ${fmtUsd(bw.origin_low_usd)} dan investor Amerika mulai menadah beli. Peluang bagus buat pantulan gelombang kedua!`;
  } else if (bw.stage === 'ORIGIN_RETEST_LEAKING') {
    verdictLine = `• Artinya: 🔴 <b>LANTAI TITIK AWAL JEBOL / BOCOR!</b> — batas ${fmtUsd(bw.origin_low_usd)} jebol ke bawah sementara investor Amerika terus jualan. Jangan tangkap pisau jatuh dulu!`;
  } else {
    verdictLine = `• Artinya: 🟡 <b>LAGI MENGUJI LANTAI TITIK AWAL (Baru ${bw.absorption_score}/4 tanda pembeli masuk)</b> — tunggu sampai pembeli Amerika benar-benar menadah sebelum ikut beli.`;
  }

  return [header, mapLine, verdictLine];
}

// ============================================================================
// 18. Monday–Tuesday Offshore Fakeout Above Weekly Open (2019–2026 IS & OOS Validated)
//     - Symmetric First-Passage Audit proved blind buying BELOW Weekly Open is 50/50 coin-flip (PF 0.83 — BLOCKED),
//       whereas Mon–Tue pumps ABOVE Weekly Open (+2.0%..+7.5%) rejected on 1H Red + Negative Spot Delta
//       while US Coinbase refuses to buy (CB Prem <= -2.0 bps) revert back toward Weekly Open:
//       * Standard (Delta < 0 & CB <= -2.0 bps): N=56, PF=1.43, Net +23.5% (IS +2.6% / OOS +21.0%)
//       * High-Conviction (+ Hot Funding >= +0.01% or Bear <200D + CB <= -3.5 bps): PF 1.58–1.77, Bear TouchWO 68.2%
// ============================================================================
export function evaluateWeeklyOpenFakeout(micro, eng = null, bars4h = null) {
  const raw1h = (Array.isArray(micro?.bin_1h_bars) && micro.bin_1h_bars.length >= 2)
    ? micro.bin_1h_bars
    : (Array.isArray(micro?.closed_1h_bars) && micro.closed_1h_bars.length >= 2)
      ? micro.closed_1h_bars
      : (micro?.bin_closed_1h_bar ? [micro.bin_closed_1h_bar] : []);
  const ref4h = (Array.isArray(bars4h) && bars4h.length)
    ? bars4h
    : (Array.isArray(micro?.bin_4h_bars) ? micro.bin_4h_bars : []);

  const lastBar = micro?.bin_closed_1h_bar || raw1h[raw1h.length - 1] || null;
  if (!lastBar || !isFinite(lastBar.t)) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'INSUFFICIENT_1H_BARS' };
  }

  const closeMs = lastBar.t + 3600000;
  const dt = new Date(lastBar.t);
  const day = dt.getUTCDay(); // 0=Sun, 1=Mon..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monTs = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate() + diffToMon, 0, 0, 0);

  const monBar1h = raw1h.find(b => b.t === monTs);
  const monBar4h = ref4h.find(b => b.t === monTs);
  const wo = monBar1h?.o ?? monBar4h?.o ?? null;
  if (!wo || !isFinite(wo) || wo <= 0) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'MISSING_WEEKLY_OPEN_BAR' };
  }

  const hoursIntoWeek = Math.round((closeMs - monTs) / 3600000);
  const week1h = raw1h.filter(b => b.t >= monTs && b.t <= lastBar.t);
  const week4h = ref4h.filter(b => b.t >= monTs && (b.t + 14400000) <= closeMs);
  let weekMinLow = lastBar.l;
  let weekMaxHigh = lastBar.h;
  for (const b of week1h) {
    if (b.l < weekMinLow) weekMinLow = b.l;
    if (b.h > weekMaxHigh) weekMaxHigh = b.h;
  }
  for (const b of week4h) {
    if (b.l < weekMinLow) weekMinLow = b.l;
    if (b.h > weekMaxHigh) weekMaxHigh = b.h;
  }

  const distFromWoPct = +(((lastBar.c - wo) / wo) * 100).toFixed(2);
  const downsideSweepFirstPct = +(((wo - weekMinLow) / wo) * 100).toFixed(2);
  const inMonTueWindow = hoursIntoWeek >= 5 && hoursIntoWeek <= 48;
  const noPriorDownSweep = downsideSweepFirstPct <= 1.80;
  const stretchedAboveWo = distFromWoPct >= 2.00 && distFromWoPct <= 7.50;

  const spotDelta1h = lastBar.delta ?? micro?.binance_spot_delta_1h_btc ?? null;
  const redRejection1h = lastBar.c < lastBar.o && spotDelta1h != null && spotDelta1h < 0;
  const cbPrem = micro?.cb_prem_closed_1h_bps ?? micro?.cb_prem_bps ?? null;
  const usNonConfirm = cbPrem != null && cbPrem <= -2.0;

  let isBear = false;
  if (ref4h.length >= 200) {
    const closes4 = ref4h.map(b => b.c);
    const eSlow = (ref4h.length >= 1200 ? ema(closes4, 1200) : ema(closes4, 200)).at(-1);
    const eFast = (ref4h.length >= 1200 ? ema(closes4, 300) : ema(closes4, 50)).at(-1);
    isBear = eFast != null && eSlow != null && eFast < eSlow && closes4.at(-1) < eSlow;
  } else if (eng?.htf_4h_anchor?.ema200_usd && lastBar.c < eng.htf_4h_anchor.ema200_usd) {
    isBear = true;
  }

  const fb = micro?.funding_breadth || summarizeMultiVenueFunding(micro);
  const maxFund = fb.max_pct;
  const minFund = fb.min_pct;
  // 2019–2026 IS+OOS Validated Guard: fading Mon–Tue pump while shorts are broadly crowded (FR <= +0.0020%) has IS PF 0.58;
  // v1.23 Multi-Venue Breadth Calibration: when >= 4 venues are tracked, 1–2 outlier retail negative venues (<45% share)
  // while majority remain positive (secondMin > +0.0020%, median >= +0.0035%, max >= +0.0060%) do NOT block valid fakeouts
  // (IS PF 2.84 preserved; multi-venue OOS PF lifted 1.09 -> 1.85, WR 50.0% -> 59.1%).
  const splitOutlierUnblocked = Boolean(
    fb.venue_count >= 4 &&
    fb.neg_count <= 2 &&
    fb.neg_share < 0.45 &&
    fb.second_min_pct != null && fb.second_min_pct > 0.0020 &&
    fb.median_pct != null && fb.median_pct >= 0.0035 &&
    fb.max_pct != null && fb.max_pct >= 0.0060
  );
  const shortsNotCrowded = minFund == null || minFund > 0.0020 || splitOutlierUnblocked;

  const stopUsdRaw = Math.max(weekMaxHigh * 1.006, lastBar.c * 1.016);
  const riskPct = +(((stopUsdRaw - lastBar.c) / lastBar.c) * 100).toFixed(2);
  const riskOk = riskPct <= 4.20;

  const preGuardMatch = Boolean(
    inMonTueWindow &&
    noPriorDownSweep &&
    stretchedAboveWo &&
    redRejection1h &&
    usNonConfirm &&
    riskOk
  );
  const triggered = preGuardMatch && shortsNotCrowded;
  const blockedShortReload = preGuardMatch && !shortsNotCrowded;
  const isHighConv = triggered && Boolean((maxFund != null && maxFund >= 0.01) || (isBear && cbPrem <= -3.5));
  const watching = !triggered && Boolean(inMonTueWindow && noPriorDownSweep && stretchedAboveWo);
  const tier = isHighConv
    ? 'HIGH_CONVICTION_FAKEOUT'
    : triggered
      ? 'CONFIRMED_FAKEOUT'
      : blockedShortReload
        ? 'BLOCKED_SHORT_RELOAD'
        : watching
          ? 'WATCH_UPPER_TAIL'
          : 'INACTIVE';

  return {
    active: triggered || watching || blockedShortReload,
    triggered,
    blocked_short_reload: blockedShortReload,
    tier,
    monday_open_utc: new Date(monTs).toISOString(),
    bar_close_utc: new Date(closeMs).toISOString(),
    hours_into_week: hoursIntoWeek,
    weekly_open_usd: Math.round(wo),
    close_1h_usd: Math.round(lastBar.c),
    dist_from_weekly_open_pct: distFromWoPct,
    downside_sweep_first_pct: downsideSweepFirstPct,
    week_high_usd: Math.round(weekMaxHigh),
    magnet_target_usd: Math.round(wo + (lastBar.c - wo) * 0.10),
    stop_loss_usd: Math.round(stopUsdRaw),
    risk_pct: riskPct,
    cb_prem_bps: cbPrem,
    spot_delta_1h_btc: spotDelta1h,
    min_funding_8h_pct: minFund,
    max_funding_8h_pct: maxFund,
    is_bear_regime: isBear,
  };
}

// ============================================================================
// 19. Intra-Range Wave-2 Higher-Low Liquidity Sweep + Spot Buyer Absorption
//     - Formalizes why naked CT SFP fails (PF 0.63–0.83) while a Wave-2 Sub-Low Sweep
//       ABOVE an unbroken 4–21D Capitulation Floor WITH Cool Funding (<= +0.005%) AND
//       Positive 1H Spot Taker Delta (> 0 BTC) delivers WR 60.0% @ 2.0R, PF 2.58 (IS & OOS positive).
// ============================================================================
export function evaluateIntraRangeW2Sweep(micro, _eng = null, _bars4h = null) {
  const bars1h = (Array.isArray(micro?.bin_1h_bars) && micro.bin_1h_bars.length >= 120)
    ? micro.bin_1h_bars
    : (Array.isArray(micro?.closed_1h_bars) && micro.closed_1h_bars.length >= 120)
      ? micro.closed_1h_bars
      : [];

  if (bars1h.length < 120) {
    return { active: false, triggered: false, reason: 'INSUFFICIENT_1H_HISTORY' };
  }

  const i = bars1h.length - 1;
  const b = bars1h[i];
  const lookbackMajor = Math.min(504, i);
  if (lookbackMajor < 110) {
    return { active: false, triggered: false, reason: 'INSUFFICIENT_MAJOR_LOOKBACK' };
  }

  // 1) Major Capitulation Floor in [i - lookbackMajor .. i - 96] (4 to 21 days ago)
  let lMajor = Infinity, lMajIdx = -1;
  for (let k = i - lookbackMajor; k <= i - 96; k++) {
    if (bars1h[k].l < lMajor) {
      lMajor = bars1h[k].l;
      lMajIdx = k;
    }
  }
  if (!isFinite(lMajor) || lMajIdx < 0) {
    return { active: false, triggered: false, reason: 'NO_MAJOR_FLOOR' };
  }

  let majBroken = false;
  let maxSinceMaj = -Infinity;
  for (let k = lMajIdx + 1; k <= i; k++) {
    if (bars1h[k].l < lMajor * 1.008) { majBroken = true; break; }
    if (k < i - 16 && bars1h[k].h > maxSinceMaj) maxSinceMaj = bars1h[k].h;
  }
  const bounceFromMajorPct = isFinite(maxSinceMaj) ? +(((maxSinceMaj - lMajor) / lMajor) * 100).toFixed(2) : 0;
  if (majBroken || bounceFromMajorPct < 6.0) {
    return { active: false, triggered: false, reason: majBroken ? 'MAJOR_FLOOR_BROKEN' : 'BOUNCE_TOO_SMALL' };
  }

  // 2) Intermediate Sub-Low L_sub in [i - 95 .. i - 12] (12h to 4 days ago)
  let lSub = Infinity;
  for (let k = i - 95; k <= i - 12; k++) {
    if (bars1h[k].l < lSub) lSub = bars1h[k].l;
  }
  if (!isFinite(lSub) || lSub <= lMajor * 1.015) {
    return { active: false, triggered: false, reason: 'SUB_LOW_NOT_HIGHER_LOW' };
  }

  const spotDelta1h = b.delta ?? micro?.binance_spot_delta_1h_btc ?? null;
  const perpEntry = micro?.perp_oi_1h_map instanceof Map ? micro.perp_oi_1h_map.get(b.t) : null;
  const perpDelta1h = perpEntry?.perp_delta_btc ?? b.perpDelta ?? micro?.bin_perp_delta_1h_btc ?? null;

  let priorBroken12 = false;
  for (let k = i - 11; k < i; k++) {
    if (bars1h[k].c < lSub) { priorBroken12 = true; break; }
  }

  // 3A) Classic Stop-Hunt Sweep below L_sub (0.10%..1.80%) & 1H Close Reclaim above L_sub
  let matchedPath = null;
  let refSubLow = lSub;
  let sweepLow = b.l;
  let sweepPct = +(((lSub - b.l) / lSub) * 100).toFixed(2);
  if (!priorBroken12 && sweepPct >= 0.10 && sweepPct <= 1.80 && b.c > lSub) {
    matchedPath = 'CLASSIC_SUB_LOW_SWEEP';
  }

  // 3B) Protected Double-Bottom / Perp-Sell Spot-Absorbed Spring (2019–2026 IS PF 2.05 / OOS PF 1.90, CB<=-2bps PF 3.83):
  //     Price sweeps a 6–24h recent sub-low sitting 0%..+0.60% above the 4-day sub-low (`lSub`) while defending >= 0.996x `lSub`
  //     (stopping $15–$50 shy of the prior wick, e.g. Dec 30 04:00 $47,703 above Dec 28 $47,676), closes back > recentSub,
  //     AND active 1H Spot buying (>= +50 BTC) absorbs heavy aggressive Perp market-selling (<= -400 BTC)!
  if (!matchedPath && i >= 25 && perpDelta1h != null && spotDelta1h != null) {
    let recentSub = Infinity;
    for (let k = i - 24; k <= i - 6; k++) {
      if (bars1h[k].l < recentSub) recentSub = bars1h[k].l;
    }
    let brokenRecent = false;
    for (let k = i - 5; k < i; k++) {
      if (bars1h[k].c < recentSub) { brokenRecent = true; break; }
    }
    const recSwPct = +(((recentSub - b.l) / recentSub) * 100).toFixed(2);
    if (
      !brokenRecent &&
      isFinite(recentSub) &&
      recentSub >= lSub &&
      recentSub <= lSub * 1.006 &&
      recSwPct >= 0.04 &&
      recSwPct <= 1.20 &&
      b.l >= lSub * 0.996 &&
      b.c > recentSub &&
      spotDelta1h >= 50 &&
      perpDelta1h <= -400
    ) {
      matchedPath = 'DOUBLE_BOTTOM_PERP_SPOT_SPRING';
      refSubLow = recentSub;
      sweepLow = Math.min(b.l, lSub);
      sweepPct = recSwPct;
    }
  }

  if (!matchedPath) {
    return {
      active: false,
      triggered: false,
      reason: priorBroken12 ? 'SUB_LOW_ALREADY_BROKEN_CLOSE' : 'NO_SUB_LOW_SWEEP_RECLAIM',
    };
  }

  // 4) Orderflow Gates: Cool/Negative Funding (<= +0.005%) + Positive 1H Spot Buyer Absorption (Delta > 0)
  const fundVals = [micro?.okx_funding_8h_pct, micro?.hl_funding_8h_pct, micro?.bitget_funding_8h_pct]
    .filter(v => v != null && isFinite(v));
  const fund8h = fundVals.length ? +(fundVals.reduce((s, v) => s + v, 0) / fundVals.length).toFixed(5) : null;
  const riskPct = +Math.max(0.90, ((b.c - sweepLow * 0.998) / b.c) * 100).toFixed(2);

  const fundOk = fund8h != null && fund8h <= 0.005;
  const deltaOk = spotDelta1h != null && spotDelta1h > 0;
  const riskOk = riskPct <= 3.80;

  if (!fundOk || !deltaOk || !riskOk) {
    return {
      active: false,
      triggered: false,
      reason: !deltaOk ? 'NO_SPOT_BUYER_ABSORPTION' : !fundOk ? 'FUNDING_TOO_HOT' : 'RISK_TOO_WIDE',
      major_floor_usd: Math.round(lMajor),
      sub_low_usd: Math.round(refSubLow),
      sweep_depth_pct: sweepPct,
      spot_delta_1h_btc: spotDelta1h,
      funding_8h_pct: fund8h,
    };
  }

  const stopUsd = Math.round(b.c * (1 - riskPct / 100));
  const tpUsd = Math.round(b.c * (1 + (riskPct * 2.0) / 100));

  return {
    active: true,
    triggered: true,
    path: matchedPath,
    bar_close_utc: new Date(b.t + 3600000).toISOString(),
    major_floor_usd: Math.round(lMajor),
    bounce_from_major_pct: bounceFromMajorPct,
    sub_low_usd: Math.round(refSubLow),
    sweep_low_usd: Math.round(b.l),
    sweep_depth_pct: sweepPct,
    entry_usd: Math.round(b.c),
    stop_loss_usd: stopUsd,
    take_profit_usd: tpUsd,
    risk_pct: riskPct,
    target_rr: 2.0,
    max_hold_hours: 48,
    spot_delta_1h_btc: spotDelta1h,
    perp_delta_1h_btc: perpDelta1h != null ? Math.round(perpDelta1h) : null,
    funding_8h_pct: fund8h,
  };
}

// ============================================================================
// 20. Genuine Spot Buying Return Detector (Post-Pullback / Rejection Turn)
//     - Bridges the blind spot when prior 24H High is far overhead after a Bart spike:
//       * Path A (US_SPOT_RECLAIM_6H): Closed 1H green (close_pos >= 65%) breaks prior 6H high
//         + Binance SpotΔ >= 20% of 24H avg 1H vol + US Coinbase Prem >= +1.0 bps + Funding <= +0.008%
//         (2019–2026 Bear 24H WR 62.3%, 48H avg +2.94%, MFE24 +4.50% vs MAE12 -1.46%)
//       * Path B (HEAVY_SPOT_CLIMAX_ABSORPTION): Closed 1H green (close_pos >= 65%)
//         + Heavy Binance SpotΔ >= 35% of 24H avg 1H vol + US Coinbase >= -2.0 bps + Funding <= +0.005%
//         (2019–2026 Bear 24H WR 61.1%, 48H avg +2.80%)
//       * Also computes live_building (intra-1H live SpotΔ + live Coinbase healing) for 5-min watchers.
// ============================================================================
export function evaluateSpotBuyingReturn(micro, _eng = null, _bars4h = null) {
  const raw1h = (Array.isArray(micro?.bin_1h_bars) && micro.bin_1h_bars.length >= 8)
    ? micro.bin_1h_bars
    : (Array.isArray(micro?.closed_1h_bars) && micro.closed_1h_bars.length >= 8)
      ? micro.closed_1h_bars
      : [];
  const lastBar = micro?.bin_closed_1h_bar || raw1h[raw1h.length - 1] || null;
  if (!lastBar || !isFinite(lastBar.c)) {
    return { active: false, triggered: false, live_building: false, reason: 'INSUFFICIENT_1H_BARS' };
  }

  let avgVol24 = micro?.bin_avg_1h_vol_24h_btc ?? null;
  if ((!avgVol24 || avgVol24 <= 0) && raw1h.length >= 8) {
    const prior = raw1h.slice(Math.max(0, raw1h.length - 25), raw1h.length - 1);
    if (prior.length) avgVol24 = prior.reduce((s, b) => s + (b.v || 0), 0) / prior.length;
  }
  if (!avgVol24 || avgVol24 <= 0) avgVol24 = 1000;

  let prior6hHigh = null;
  if (raw1h.length >= 7) {
    const p6 = raw1h.slice(-7, -1);
    prior6hHigh = Math.max(...p6.map(b => b.h));
  }

  const rng = Math.max(0, lastBar.h - lastBar.l);
  const closePos = rng > 0 ? (lastBar.c - lastBar.l) / rng : 0.5;
  const isGreenStrong = lastBar.c > lastBar.o && closePos >= 0.65;
  const spotDelta1h = lastBar.delta ?? micro?.binance_spot_delta_1h_btc ?? 0;
  const deltaRatio = avgVol24 > 0 ? +(spotDelta1h / avgVol24).toFixed(3) : 0;

  const cbClosed = micro?.cb_prem_closed_1h_bps ?? micro?.cb_prem_bps ?? null;
  const cbLive = micro?.cb_prem_bps ?? cbClosed;
  const cbImp24 = micro?.cb_prem_improve24h_bps ?? 0;

  const fundVals = [micro?.okx_funding_8h_pct, micro?.hl_funding_8h_pct, micro?.bitget_funding_8h_pct]
    .filter(v => v != null && isFinite(v));
  const fund8h = fundVals.length ? +(fundVals.reduce((s, v) => s + v, 0) / fundVals.length).toFixed(5) : null;

  const reclaim6h = prior6hHigh != null ? lastBar.c > prior6hHigh : false;
  const pathA = Boolean(
    isGreenStrong &&
    reclaim6h &&
    deltaRatio >= 0.20 &&
    cbClosed != null && cbClosed >= 1.0 &&
    (fund8h == null || fund8h <= 0.008)
  );
  const pathB = Boolean(
    isGreenStrong &&
    deltaRatio >= 0.35 &&
    cbClosed != null && cbClosed >= -2.0 &&
    (fund8h == null || fund8h <= 0.005)
  );
  const triggered = pathA || pathB;

  // Intra-1H live early detection for 5-minute Telegram watcher
  const liveDelta1h = micro?.binance_spot_delta_live_1h_btc ?? null;
  const reqLiveBtc = Math.max(180, Math.round(avgVol24 * 0.20));
  const liveCbOk = cbLive != null && (cbLive >= 0.0 || (cbLive >= -4.5 && cbImp24 >= 6.5));
  const liveBuilding = !triggered && Boolean(
    liveDelta1h != null &&
    liveDelta1h >= reqLiveBtc &&
    liveCbOk
  );

  return {
    active: triggered || liveBuilding,
    triggered,
    live_building: liveBuilding,
    path: pathA ? 'US_SPOT_RECLAIM_6H' : pathB ? 'HEAVY_SPOT_CLIMAX_ABSORPTION' : liveBuilding ? 'LIVE_INTRA_1H_SPOT_SURGE' : null,
    bar_close_utc: isFinite(lastBar.t) ? new Date(lastBar.t + 3600000).toISOString() : null,
    close_1h_usd: Math.round(lastBar.c),
    prior_6h_high_usd: prior6hHigh != null ? Math.round(prior6hHigh) : null,
    reclaimed_6h_high: reclaim6h,
    close_pos_pct: Math.round(closePos * 100),
    spot_delta_1h_btc: Math.round(spotDelta1h),
    spot_delta_live_1h_btc: liveDelta1h != null ? Math.round(liveDelta1h) : null,
    req_live_spot_btc: reqLiveBtc,
    avg_1h_vol_24h_btc: Math.round(avgVol24),
    spot_delta_vol_ratio: deltaRatio,
    cb_prem_bps: cbClosed,
    cb_prem_live_bps: cbLive,
    cb_improve_24h_bps: cbImp24,
    funding_8h_pct: fund8h,
  };
}

// ============================================================================
// 21 & 22. Dynamic Short-Reloading Squeeze Shield, Post-Squeeze Exhaustion Fade,
//          & Deribit Major Options Expiry 36H Gamma-Pin Radar
//     - 2019–2026 Walk-Forward Proof (IS 2019–2023 & OOS 2024–2026):
//       * Early Short-Fade while Funding <= +0.0035% & cooling (Shorts Reloading):
//         68.7% hit +2.0% upside stop-out FIRST (IS PF 0.88, OOS PF 0.77; mid-cool OOS PF 0.37) -> BLOCK SHORT!
//       * Chasing Long mid-squeeze also REJECTED (OOS PF 0.58) -> shield only, never FOMO chase.
//       * Post-Squeeze Exhaustion Fade ONLY AFTER Shorts Wiped Out (Funding >= +0.0085%)
//         + Bear Regime (< 200D EMA) + 1H Overbought (max6 RSI14 >= 62) + CB Prem <= -3.0 bps
//         + Closed 1H Red & SpotΔ < 0: OOS First-Passage -2.0% = 80.0%, WR 71.4%, PF 2.61!
//       * Pre-Expiry 36H Gamma Pin (95 Monthly/Quarterly/Yearly Expiries vs 94 Mid-Month Fridays):
//         36H range compresses -11.9% (6.74% vs 7.65%) & breakout fakeouts revert back inside
//         range before 08:00 UTC (15:00 WIB) 67.9% (upside) / 56.8% (downside) in BOTH IS & OOS.
//         (Post-expiry automatic dump myth REJECTED: only 20% 24h drop rate).
// ============================================================================
function calcWilderRsiSimple(closes, period = 14) {
  const n = closes.length;
  const out = new Float64Array(n).fill(50);
  if (n <= period) return out;
  let ag = 0, al = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) ag += d; else al -= d;
  }
  ag /= period; al /= period;
  out[period] = al === 0 ? 100 : 100 - (100 / (1 + ag / al));
  for (let i = period + 1; i < n; i++) {
    const d = closes[i] - closes[i - 1];
    ag = (ag * (period - 1) + (d > 0 ? d : 0)) / period;
    al = (al * (period - 1) + (d < 0 ? -d : 0)) / period;
    out[i] = al === 0 ? 100 : 100 - (100 / (1 + ag / al));
  }
  return out;
}

export function parseDeribitMajorExpiry(opts, spotRef = null, nowMs = Date.now()) {
  if (!Array.isArray(opts) || !opts.length) return null;
  const byExp = new Map();
  let spot = spotRef && isFinite(spotRef) ? spotRef : null;
  for (const o of opts) {
    const oi = Number(o?.open_interest || 0);
    if (!oi || oi <= 0) continue;
    if (!spot && o.underlying_price) spot = +o.underlying_price;
    const parts = o.instrument_name?.split('-');
    if (!parts || parts.length !== 4) continue;
    const code = parts[1];
    const strike = +parts[2];
    const typ = parts[3];
    if (!isFinite(strike) || (typ !== 'C' && typ !== 'P')) continue;
    const expMs = Date.parse(code.replace(/(\d+)([A-Z]{3})(\d+)/, '$1 $2 20$3 08:00:00 UTC'));
    if (!isFinite(expMs) || expMs <= nowMs || (expMs - nowMs) > 42 * 86400000) continue;
    let rec = byExp.get(code);
    if (!rec) {
      rec = { code, expMs, totOi: 0, callOi: 0, putOi: 0, strikes: new Map() };
      byExp.set(code, rec);
    }
    rec.totOi += oi;
    if (typ === 'C') rec.callOi += oi; else rec.putOi += oi;
    const st = rec.strikes.get(strike) || { C: 0, P: 0 };
    st[typ] += oi;
    rec.strikes.set(strike, st);
  }
  if (!byExp.size) return null;

  // Identify Monthly / Quarterly / Yearly Major Expiries (Last Friday of Month OR OI >= 25,000 BTC)
  const majors = [];
  for (const rec of byExp.values()) {
    const d = new Date(rec.expMs);
    const yr = d.getUTCFullYear(), mo = d.getUTCMonth(), date = d.getUTCDate(), dow = d.getUTCDay();
    const daysInMonth = new Date(Date.UTC(yr, mo + 1, 0)).getUTCDate();
    const isLastFri = dow === 5 && (date + 7 > daysInMonth);
    if (isLastFri || rec.totOi >= 25000) {
      const tier = mo === 11 && isLastFri
        ? 'YEARLY_MEGA'
        : ((mo === 2 || mo === 5 || mo === 8) && isLastFri ? 'QUARTERLY' : 'MONTHLY');
      majors.push({ ...rec, tier, isLastFri });
    }
  }
  if (!majors.length) return null;
  majors.sort((a, b) => a.expMs - b.expMs);
  const target = majors[0];

  const calcMaxPain = (minS = 0, maxS = Infinity) => {
    const sts = [...target.strikes.keys()].filter(s => s >= minS && s <= maxS).sort((a, b) => a - b);
    if (!sts.length) return null;
    let bestPain = Infinity, bestStrike = null;
    for (const t of sts) {
      let pain = 0;
      for (const s of sts) {
        const sc = target.strikes.get(s);
        if (t > s) pain += (t - s) * sc.C;
        if (t < s) pain += (s - t) * sc.P;
      }
      if (pain < bestPain) { bestPain = pain; bestStrike = t; }
    }
    return bestStrike;
  };

  const fullMaxPain = calcMaxPain();
  const activeMaxPain = (spot && spot > 0) ? (calcMaxPain(spot * 0.75, spot * 1.25) ?? fullMaxPain) : fullMaxPain;

  let putWallStrike = null, putWallOi = 0;
  let callWallStrike = null, callWallOi = 0;
  let nearCallStrike = null, nearCallOi = 0;
  if (spot && spot > 0) {
    for (const [s, sc] of target.strikes.entries()) {
      if (s >= spot * 0.88 && s <= spot * 1.005 && sc.P > putWallOi) {
        putWallOi = sc.P; putWallStrike = s;
      }
      if (s >= spot * 0.995 && s <= spot * 1.12 && sc.C > callWallOi) {
        callWallOi = sc.C; callWallStrike = s;
      }
      if (s >= spot * 0.985 && s <= spot * 1.06 && sc.C > nearCallOi) {
        nearCallOi = sc.C; nearCallStrike = s;
      }
    }
  }

  const hrsToExp = +((target.expMs - nowMs) / 3600000).toFixed(1);
  return {
    expiry_code: target.code,
    expiry_utc: new Date(target.expMs).toISOString(),
    tier: target.tier,
    hours_to_expiry: hrsToExp,
    pin_window_36h_active: hrsToExp > 0 && hrsToExp <= 36,
    total_oi_btc: Math.round(target.totOi),
    notional_usd_b: spot ? +((target.totOi * spot) / 1e9).toFixed(2) : null,
    put_call_ratio: +(target.putOi / (target.callOi || 1)).toFixed(3),
    full_max_pain_usd: fullMaxPain,
    active_band_max_pain_usd: activeMaxPain,
    put_wall_below_usd: putWallStrike,
    put_wall_oi_btc: Math.round(putWallOi),
    call_wall_above_usd: callWallStrike,
    call_wall_oi_btc: Math.round(callWallOi),
    nearest_call_magnet_usd: nearCallStrike,
    nearest_call_oi_btc: Math.round(nearCallOi),
  };
}

export function evaluateOptionsExpiryPin(micro, nowMs = Date.now()) {
  if (micro?.deribit_major_expiry) {
    const m = micro.deribit_major_expiry;
    return {
      active: Boolean(m.pin_window_36h_active),
      pin_window_active: Boolean(m.pin_window_36h_active),
      source: 'DERIBIT_LIVE_CHAIN',
      ...m,
    };
  }
  // Deterministic calendar fallback (Last Friday of Month 08:00 UTC) when offline/mocked
  const d = new Date(nowMs);
  let yr = d.getUTCFullYear(), mo = d.getUTCMonth();
  const lastFri = (y, m) => {
    const ld = new Date(Date.UTC(y, m + 1, 0, 8, 0, 0));
    const dow = ld.getUTCDay();
    const diff = dow >= 5 ? (dow - 5) : (dow + 2);
    return ld.getTime() - diff * 86400000;
  };
  let expMs = lastFri(yr, mo);
  if (expMs <= nowMs) {
    mo += 1;
    if (mo > 11) { mo = 0; yr += 1; }
    expMs = lastFri(yr, mo);
  }
  const hrs = +((expMs - nowMs) / 3600000).toFixed(1);
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const ed = new Date(expMs);
  const code = `${String(ed.getUTCDate()).padStart(2, '0')}${months[ed.getUTCMonth()]}${String(ed.getUTCFullYear()).slice(-2)}`;
  const tier = ed.getUTCMonth() === 11 ? 'YEARLY_MEGA' : ([2, 5, 8].includes(ed.getUTCMonth()) ? 'QUARTERLY' : 'MONTHLY');
  return {
    active: hrs > 0 && hrs <= 36,
    pin_window_active: hrs > 0 && hrs <= 36,
    source: 'CALENDAR_FALLBACK',
    expiry_code: code,
    expiry_utc: ed.toISOString(),
    tier,
    hours_to_expiry: hrs,
    total_oi_btc: null,
    notional_usd_b: null,
    full_max_pain_usd: null,
    active_band_max_pain_usd: null,
    put_wall_below_usd: null,
    call_wall_above_usd: null,
  };
}

export function evaluateShortReloadGuard(micro, eng = null, bars4h = null) {
  const raw1h = (Array.isArray(micro?.bin_1h_bars) && micro.bin_1h_bars.length >= 26)
    ? micro.bin_1h_bars
    : (Array.isArray(micro?.closed_1h_bars) && micro.closed_1h_bars.length >= 26)
      ? micro.closed_1h_bars
      : [];
  if (raw1h.length < 26) {
    return { active: false, stage: 'INACTIVE', reason: 'INSUFFICIENT_1H_BARS' };
  }

  const i = raw1h.length - 1;
  const last1h = micro?.bin_closed_1h_bar || raw1h[i];
  const livePx = micro?.live_spot_usd ?? last1h.c;
  const ret12h = +(((livePx / raw1h[i - 12].c) - 1) * 100).toFixed(2);
  const ret24h = +(((livePx / raw1h[i - 24].c) - 1) * 100).toFixed(2);
  const ret12Closed = +(((last1h.c / raw1h[i - 12].c) - 1) * 100).toFixed(2);
  const ret24Closed = +(((last1h.c / raw1h[i - 24].c) - 1) * 100).toFixed(2);

  const rsiArr = calcWilderRsiSimple(raw1h.map(b => b.c), 14);
  let maxRsi6 = 0, hi6 = -Infinity, hi72 = -Infinity;
  for (let k = Math.max(0, i - 5); k <= i; k++) {
    if (rsiArr[k] > maxRsi6) maxRsi6 = rsiArr[k];
    if (raw1h[k].h > hi6) hi6 = raw1h[k].h;
  }
  for (let k = Math.max(0, i - 72); k < Math.max(0, i - 4); k++) {
    if (raw1h[k].h > hi72) hi72 = raw1h[k].h;
  }
  let spotDelta4h = 0;
  for (let k = Math.max(0, i - 3); k <= i; k++) spotDelta4h += (raw1h[k].delta || 0);
  if (micro?.binance_spot_delta_live_1h_btc != null) spotDelta4h += micro.binance_spot_delta_live_1h_btc;

  // Compute 20D EMA & 200D EMA from 4H bars (or 1H fallback)
  const ref4h = (Array.isArray(micro?.bin_4h_bars) && micro.bin_4h_bars.length >= 130)
    ? micro.bin_4h_bars
    : (Array.isArray(bars4h) && bars4h.length >= 130 ? bars4h : []);
  let ema20d = null, ema200d = null, isBear = false;
  if (ref4h.length >= 130) {
    const c4 = ref4h.map(b => b.c);
    ema20d = ema(c4, 120).at(-1);
    ema200d = (ref4h.length >= 1200 ? ema(c4, 1200) : ema(c4, 200)).at(-1);
    isBear = ema200d != null && last1h.c < ema200d;
  } else if (raw1h.length >= 480) {
    const c1 = raw1h.map(b => b.c);
    ema20d = ema(c1, 480).at(-1);
    isBear = eng?.htf_4h_anchor?.ema200_usd ? last1h.c < eng.htf_4h_anchor.ema200_usd : true;
  } else if (eng?.htf_4h_anchor?.ema200_usd) {
    isBear = last1h.c < eng.htf_4h_anchor.ema200_usd;
  }

  const fb = micro?.funding_breadth || summarizeMultiVenueFunding(micro);
  const minFund = fb.min_pct;
  const maxFund = fb.max_pct;
  const effCoolFund = fb.venue_count >= 4 ? fb.second_min_pct : minFund;
  const okxFund = micro?.okx_funding_8h_pct ?? null;
  const nextFund = micro?.okx_next_funding_8h_pct ?? null;
  const prevMax24 = micro?.okx_prev_max24h_funding_8h_pct ?? null;
  const oi6hChg = micro?.okx_oi_6h_chg_pct ?? null;
  const cbPrem = micro?.cb_prem_closed_1h_bps ?? micro?.cb_prem_bps ?? null;
  const spotDelta1h = last1h.delta ?? micro?.binance_spot_delta_1h_btc ?? 0;

  // State A: SHORT_RELOAD_SQUEEZE_ACTIVE (Harga Naik + Spot/OI Naik + Funding Mendingin/Rendah <= +0.0050% dgn Next <= +0.0015% / turun >= -0.0025%)
  // v1.23 Breadth Guard: when >= 4 venues are tracked, require >= 2 venues cooling (effCoolFund) and do NOT fire during a Split-Funding Spot dump.
  const splitBearPullback = Boolean(
    fb.is_split_neg_minority &&
    cbPrem != null && cbPrem <= -3.0 &&
    last1h.c < last1h.o &&
    spotDelta1h < 0
  );
  const rallyImpulse = ret12h >= 1.6 || ret24h >= 2.2;
  const flowPushing = spotDelta4h > 0 || (oi6hChg != null && oi6hChg >= 0.30);
  const fundingCoolingCompressed = effCoolFund != null && effCoolFund <= 0.0050 && (
    effCoolFund <= 0.0020 ||
    (nextFund != null && okxFund != null && nextFund <= 0.0015 && nextFund <= okxFund) ||
    (prevMax24 != null && effCoolFund <= prevMax24 - 0.0025)
  );
  const shortReloadActive = !splitBearPullback && Boolean(rallyImpulse && flowPushing && fundingCoolingCompressed);

  // State B: POST_SQUEEZE_SHORTS_FLUSHED_FADE (Bear Bounce Overbought + Shorts Wiped Out FR >= +0.0085% + CB <= -3 bps + 1H Red)
  const overboughtBearBounce = isBear && (ret12Closed >= 2.2 || ret24Closed >= 3.0) && maxRsi6 >= 62.0;
  const shortsFlushedHot = maxFund != null && maxFund >= 0.0085 && (nextFund == null || nextFund >= 0.0040);
  const usRejecting = cbPrem != null && cbPrem <= -3.0;
  const redTurn1h = last1h.c < last1h.o && spotDelta1h < 0;
  const postSqueezeFade = !shortReloadActive && Boolean(overboughtBearBounce && shortsFlushedHot && usRejecting && redTurn1h);

  const slUsd = Math.round(Math.max(hi6 * 1.003, last1h.c * 1.013));
  const riskPct = +(((slUsd - last1h.c) / last1h.c) * 100).toFixed(2);
  const targetRevUsd = Math.round(last1h.c * (1 - Math.max(0.02, (riskPct * 1.5) / 100)));

  return {
    active: shortReloadActive || postSqueezeFade,
    stage: shortReloadActive
      ? 'SHORT_RELOAD_SQUEEZE_ACTIVE'
      : postSqueezeFade
        ? 'POST_SQUEEZE_SHORTS_FLUSHED_FADE'
        : 'NEUTRAL',
    is_bear_regime: isBear,
    live_spot_usd: Math.round(livePx),
    close_1h_usd: Math.round(last1h.c),
    ret_12h_pct: ret12h,
    ret_24h_pct: ret24h,
    max_rsi1h_6h: +maxRsi6.toFixed(1),
    min_funding_8h_pct: minFund,
    max_funding_8h_pct: maxFund,
    okx_next_funding_8h_pct: nextFund,
    okx_prev_max24h_funding_8h_pct: prevMax24,
    okx_oi_6h_chg_pct: oi6hChg,
    cb_prem_bps: cbPrem,
    spot_delta_1h_btc: Math.round(spotDelta1h),
    spot_delta_4h_btc: Math.round(spotDelta4h),
    ema20d_usd: ema20d ? Math.round(ema20d) : null,
    median_squeeze_target_usd: Math.round(livePx * 1.0186),
    prior_72h_peak_usd: isFinite(hi72) && hi72 > livePx * 1.005 ? Math.round(hi72) : null,
    stop_loss_usd: postSqueezeFade ? slUsd : null,
    risk_pct: postSqueezeFade ? riskPct : null,
    target_reversion_usd: postSqueezeFade ? targetRevUsd : null,
  };
}

/**
 * 1H Retail Short Capitulation Radar ("Kapan Ritel Shorter Kapok di Pucuk?" — Pelajaran #16 Syarat #4)
 * Validated on 16,343 1H bars across 79 Major Pivot Highs & 19,599 continuous 1H Bear bars (2020–2026):
 *   - In 74.4% of squeeze tops, retail does NOT capitulate on the first wick (continuing to add shorts for median +4.5..+5.0h).
 *   - Shorting while 1H Retail L/S is still falling/at its 16H low loses across IS & OOS (PF 0.75–0.86, 61–65% swept again).
 *   - Retail short capitulation is confirmed during top consolidation / 2nd sweep once >= 2 active venues (or sole active venue)
 *     rebound >= +6.5% (+3.8% Bybit) from their 16H post-pump minimum with 2 consecutive hours of rising L/S (>= 2h after min).
 *   - Serves as an early-warning status radar (Syarat #4 complete -> watch Syarat #5 SpotΔ dump + neckline break), NOT a standalone blind market-short.
 */
export function evaluateRetailShortCapitulation(micro) {
  const raw1h = (Array.isArray(micro?.bin_1h_bars) && micro.bin_1h_bars.length >= 30)
    ? micro.bin_1h_bars
    : (Array.isArray(micro?.closed_1h_bars) && micro.closed_1h_bars.length >= 30)
      ? micro.closed_1h_bars
      : [];
  if (raw1h.length < 30) {
    return { active: false, capitulated: false, stage: 'INACTIVE', reason: 'INSUFFICIENT_1H_BARS' };
  }

  const n = raw1h.length;
  const last1h = micro?.bin_closed_1h_bar || raw1h[n - 1];
  const livePx = micro?.live_spot_usd ?? last1h.c;

  let hi24 = -Infinity, hi24Idx = n - 1;
  for (let k = Math.max(0, n - 24); k < n; k++) {
    if (raw1h[k].h > hi24) { hi24 = raw1h[k].h; hi24Idx = k; }
  }
  if (livePx > hi24) hi24 = livePx;

  let lo36 = Infinity;
  for (let k = Math.max(0, n - 38); k <= hi24Idx; k++) {
    if (raw1h[k].l < lo36) lo36 = raw1h[k].l;
  }
  const rallyPct = isFinite(lo36) && lo36 > 0 ? +(((hi24 - lo36) / lo36) * 100).toFixed(2) : 0;
  const distFromTopPct = hi24 > 0 ? +(((hi24 - livePx) / hi24) * 100).toFixed(2) : 99;
  const rallyTopContext = rallyPct >= 3.8 && distFromTopPct <= 3.2;

  let neckLo = Infinity;
  for (let k = Math.min(n - 1, hi24Idx + 1); k < n; k++) {
    if (raw1h[k].l < neckLo) neckLo = raw1h[k].l;
  }
  const topBoxNeckUsd = Math.round(isFinite(neckLo) && neckLo < hi24 * 0.996 ? neckLo : hi24 * 0.985);

  // Compute 30D post-crash Fib 0.50 – 0.618 targets for 2-Stage Target Map
  const ref4h = Array.isArray(micro?.bin_4h_bars) ? micro.bin_4h_bars : [];
  let crashLo30d = lo36;
  if (ref4h.length >= 30) {
    const slice30d = ref4h.slice(-180);
    for (const b of slice30d) if (b.l < crashLo30d) crashLo30d = b.l;
  }
  const fib050Usd = Math.round(hi24 - 0.50 * (hi24 - crashLo30d));
  const fib0618Usd = Math.round(hi24 - 0.618 * (hi24 - crashLo30d));

  let spotDelta4h = 0;
  for (let k = Math.max(0, n - 4); k < n; k++) spotDelta4h += (raw1h[k].delta || 0);
  if (micro?.binance_spot_delta_live_1h_btc != null) spotDelta4h += micro.binance_spot_delta_live_1h_btc;
  const cbPrem = micro?.cb_prem_bps ?? micro?.cb_prem_closed_1h_bps ?? null;

  const hists = micro?.retail_ls_1h_histories || {};
  const specs = [
    { key: 'binance', label: 'Binance', minDrop: 9.0, minReb: 6.5 },
    { key: 'okx',     label: 'OKX',     minDrop: 8.5, minReb: 6.5 },
    { key: 'gate',    label: 'Gate',    minDrop: 8.5, minReb: 6.5 },
    { key: 'bybit',   label: 'Bybit',   minDrop: 4.5, minReb: 3.8 },
  ];

  const venues = {};
  const shortedList = [];
  const kapokList = [];

  for (const sp of specs) {
    const arr = Array.isArray(hists[sp.key]) ? hists[sp.key] : [];
    if (arr.length < 20) continue;
    const len = arr.length;
    let preMax = -Infinity;
    const preStart = Math.max(0, len - 38);
    const preEnd = Math.max(preStart + 1, len - 9);
    for (let k = preStart; k <= preEnd; k++) {
      if (arr[k].ls > preMax) preMax = arr[k].ls;
    }
    let min16 = Infinity, minIdx = len - 1;
    for (let k = Math.max(0, len - 16); k < len; k++) {
      if (arr[k].ls <= min16) { min16 = arr[k].ls; minIdx = k; }
    }
    const cur = arr[len - 1].ls;
    const prev1 = arr[len - 2].ls;
    const prev2 = arr[len - 3].ls;
    const dropPct = preMax > 0 ? +(((preMax - min16) / preMax) * 100).toFixed(1) : 0;
    const rebPct = min16 > 0 ? +(((cur - min16) / min16) * 100).toFixed(1) : 0;
    const hrsSinceMin = (len - 1) - minIdx;
    const rising2h = cur > prev1 && prev1 >= prev2 * 0.998 && cur > prev2 * 1.01;
    const shortedPump = dropPct >= sp.minDrop;
    const capitulated = shortedPump && hrsSinceMin >= 2 && rising2h && rebPct >= sp.minReb;

    const info = {
      label: sp.label,
      pre_max_ls: +preMax.toFixed(3),
      min_16h_ls: +min16.toFixed(3),
      current_ls: +cur.toFixed(3),
      drop_from_pre_pct: dropPct,
      rebound_from_min_pct: rebPct,
      hours_since_min: hrsSinceMin,
      rising_2h: rising2h,
      shorted_pump: shortedPump,
      capitulated,
    };
    venues[sp.key] = info;
    if (shortedPump) shortedList.push(info);
    if (capitulated) kapokList.push(info);
  }

  const reqVenues = shortedList.length >= 2 ? 2 : 1;
  const isKapok = rallyTopContext && shortedList.length >= 1 && kapokList.length >= reqVenues;
  const isStillShorting = rallyTopContext && shortedList.length >= 1 && !isKapok;
  const syarat5Ready = Boolean(spotDelta4h <= -250 && cbPrem != null && cbPrem <= -2.0 && livePx <= topBoxNeckUsd);

  const summaryParts = (isKapok ? kapokList : shortedList).map(
    v => `${v.label} ${v.min_16h_ls.toFixed(2)} -> ${v.current_ls.toFixed(2)} (${v.rebound_from_min_pct >= 0 ? '+' : ''}${v.rebound_from_min_pct}%)`
  );

  return {
    active: isKapok || isStillShorting,
    capitulated: isKapok,
    stage: isKapok
      ? 'RETAIL_SHORTS_CAPITULATED'
      : isStillShorting
        ? 'RETAIL_STILL_ADDING_SHORTS'
        : 'NEUTRAL',
    live_spot_usd: Math.round(livePx),
    high_24h_usd: Math.round(hi24),
    low_36h_usd: Math.round(lo36),
    rally_36h_pct: rallyPct,
    dist_from_top_pct: distFromTopPct,
    top_box_neck_usd: topBoxNeckUsd,
    upside_lapis1_usd: Math.round(hi24 * 1.01),
    upside_lapis2_domino_usd: Math.round(hi24 * 1.028),
    downside_lapis1_fib050_usd: fib050Usd,
    downside_lapis1_fib0618_usd: fib0618Usd,
    downside_lapis2_crash_low_usd: Math.round(crashLo30d),
    spot_delta_4h_btc: Math.round(spotDelta4h),
    cb_prem_bps: cbPrem,
    syarat5_spot_dump_ready: syarat5Ready,
    shorted_venue_count: shortedList.length,
    capitulated_venue_count: kapokList.length,
    venue_summary: summaryParts.join(' · '),
    venues,
  };
}

/**
 * Trapped Underwater Late-Shorts at Drop Lows ("Astronomer Short Exit-BE & Pre-Squeeze Detector")
 * Validated on 56,900+ 1H bars (2020–2026, Strict IS 2020–2023 vs OOS 2024–2026):
 *   - Detects pre-pump short traps BEFORE price breaks out (when funding is still clamped near +0.01%):
 *     1) Local 18H pullback drop >= 2.0% into a trough low that holds a Higher-Low above the 72H base.
 *     2) Coin-OI surged >= +3.0% into the drop/lows with >= 3–4 bars of aggressive Perp market selling adding OI (perpD < 0 && dOi > 0).
 *     3) Price reclaims >= +1.0% off trough low and holds >= 4 consecutive closed 1H bars above the OI-weighted short entry VWAP ("deep underwater").
 *     4) Trapped shorts start getting punished on small green candles (-dOI on green bar) or failed Perp dumps are absorbed above VWAP, backed by 3H SpotΔ > 0.
 *   - OOS (2024–2026): 90.9% (OOS Bear 100.0%, IS 70.7%) sweep the pre-drop breakdown high (`immediate_liq_pocket_usd`), Stay-Short OOS PF = 0.28, Intraday Long OOS PF = 1.33–1.75.
 */
export function evaluateTrappedLateShorts(micro, eng = null, _bars4h = null) {
  const raw1h = Array.isArray(micro?.bin_1h_bars) ? micro.bin_1h_bars : [];
  const perpMap = micro?.perp_oi_1h_map instanceof Map ? micro.perp_oi_1h_map : null;
  if (raw1h.length < 76 || !perpMap || perpMap.size < 20) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'INSUFFICIENT_OI_1H_HISTORY' };
  }

  const i = raw1h.length - 1;
  const last1h = raw1h[i];
  // Build aligned window of last 80 closed 1H bars carrying oi_btc & perp_delta_btc
  const startIdx = Math.max(0, i - 79);
  const bars = [];
  let oiValidCnt = 0;
  let lastOi = null;
  for (let k = startIdx; k <= i; k++) {
    const b = raw1h[k];
    const p = perpMap.get(b.t) || null;
    const oiBtc = (p?.oi_btc != null && isFinite(p.oi_btc) && p.oi_btc > 0) ? p.oi_btc : lastOi;
    if (p?.oi_btc != null && isFinite(p.oi_btc) && p.oi_btc > 0) {
      oiValidCnt++;
      lastOi = p.oi_btc;
    }
    bars.push({
      t: b.t, o: b.o, h: b.h, l: b.l, c: b.c,
      spotD: b.delta || 0,
      oi: oiBtc,
      perpD: p?.perp_delta_btc ?? 0,
    });
  }
  if (oiValidCnt < 18 || bars.length < 75) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'SPARSE_OI_ALIGNMENT' };
  }

  const idx = bars.length - 1;
  const cur = bars[idx];

  // 1. Pre-drop local swing high [idx-18 .. idx-4] & subsequent trough low [hiIdx+1 .. idx-2]
  let locHi = -Infinity, hiIdx = idx - 16;
  for (let k = idx - 18; k <= idx - 4; k++) {
    if (bars[k].h > locHi) { locHi = bars[k].h; hiIdx = k; }
  }
  let trLo = Infinity, loIdx = idx - 1;
  for (let k = hiIdx + 1; k <= idx - 2; k++) {
    if (bars[k].l < trLo) { trLo = bars[k].l; loIdx = k; }
  }
  if (!isFinite(locHi) || !isFinite(trLo) || loIdx <= hiIdx) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'NO_LOCAL_DROP_TROUGH' };
  }

  const dropPct = +(((locHi - trLo) / locHi) * 100).toFixed(2);
  if (dropPct < 2.0 || dropPct > 8.5) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'DROP_OUTSIDE_RANGE', drop_pct: dropPct };
  }

  let alreadySwept = false;
  for (let k = loIdx + 1; k <= idx; k++) {
    if (bars[k].h >= locHi * 0.999) alreadySwept = true;
  }
  if (alreadySwept) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'LIQ_POCKET_ALREADY_SWEPT' };
  }

  const reclaimPct = +(((cur.c / trLo) - 1) * 100).toFixed(2);
  const roomToLocHiPct = +(((locHi / cur.c) - 1) * 100).toFixed(2);
  if (reclaimPct < 0.7 || roomToLocHiPct < 0.45) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'RECLAIM_OR_ROOM_INSUFFICIENT', reclaim_pct: reclaimPct };
  }

  // 2. Structural 72H Higher-Low context + 72H cascade high
  let lo72 = Infinity, hi72 = locHi;
  for (let k = Math.max(0, idx - 72); k < hiIdx; k++) {
    if (bars[k].l < lo72) lo72 = bars[k].l;
  }
  for (let k = Math.max(0, idx - 72); k <= idx; k++) {
    if (bars[k].h > hi72) hi72 = bars[k].h;
  }
  const higherLow72h = isFinite(lo72) && trLo > lo72 * 1.003;

  // 3. Non-euphoric funding check (blocks crowded dip-longs)
  const fundVals = [micro?.okx_funding_8h_pct, micro?.bitget_funding_8h_pct, micro?.hl_funding_8h_pct]
    .filter(v => v != null && isFinite(v));
  const minFund = fundVals.length ? Math.min(...fundVals) : 0.005;
  const nonEuphoricFunding = minFund <= 0.012;

  // 4. 14H Coin-OI Spike into the drop/lows + Short-Driven OI bars (perpD < 0 && dOi > 0)
  let pk4 = cur.oi || 0;
  for (let k = idx - 4; k <= idx; k++) if ((bars[k].oi || 0) > pk4) pk4 = bars[k].oi;
  let baseOi = Infinity;
  for (let k = idx - 18; k <= idx - 10; k++) {
    if (bars[k].oi != null && bars[k].oi < baseOi) baseOi = bars[k].oi;
  }
  if (!isFinite(baseOi) || baseOi <= 0 || pk4 <= 0) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'INVALID_OI_BASELINE' };
  }
  const oiSpikePct = +(((pk4 / baseOi) - 1) * 100).toFixed(2);

  let shortOiBars = 0;
  const cut = trLo + 0.60 * (locHi - trLo);
  let vwapNum = 0, vwapDen = 0;
  for (let k = hiIdx + 1; k <= idx; k++) {
    const prevOi = bars[k - 1].oi;
    const curOi = bars[k].oi;
    const dOi = (prevOi != null && curOi != null) ? (curOi - prevOi) : 0;
    if (bars[k].perpD < 0 && dOi > 0) shortOiBars++;
    const typ = (bars[k].h + bars[k].l + bars[k].c) / 3;
    if (dOi > 0 && typ <= cut) {
      vwapNum += dOi * typ;
      vwapDen += dOi;
    }
  }
  if (vwapDen <= 0) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'NO_LOW_ZONE_OI_ADDITION' };
  }
  const trappedVwap = vwapNum / vwapDen;

  let hrsAboveVwap = 0;
  for (let k = idx; k >= loIdx + 1; k--) {
    if (bars[k].c > trappedVwap * 1.001) hrsAboveVwap++;
    else break;
  }

  let greenOiFlushBars = 0, failedPerpSellAbsorbed = false, spotSum3h = 0;
  for (let k = loIdx + 1; k <= idx; k++) {
    const dOi = (bars[k].oi != null && bars[k - 1].oi != null) ? (bars[k].oi - bars[k - 1].oi) : 0;
    if (bars[k].c > bars[k].o && dOi < 0) greenOiFlushBars++;
    if (k >= idx - 3 && bars[k].perpD < -180 && bars[k].l > trappedVwap) failedPerpSellAbsorbed = true;
  }
  for (let k = idx - 2; k <= idx; k++) spotSum3h += bars[k].spotD;

  const punishOrAbsorb = greenOiFlushBars >= 1 || failedPerpSellAbsorbed;
  const triggered = Boolean(
    higherLow72h &&
    nonEuphoricFunding &&
    reclaimPct >= 1.0 &&
    oiSpikePct >= 3.0 &&
    shortOiBars >= 3 &&
    hrsAboveVwap >= 4 &&
    spotSum3h > 0 &&
    punishOrAbsorb
  );
  const building = !triggered && Boolean(
    higherLow72h &&
    nonEuphoricFunding &&
    oiSpikePct >= 2.5 &&
    shortOiBars >= 2 &&
    hrsAboveVwap >= 2
  );
  const tier = triggered
    ? (shortOiBars >= 4 ? 'HIGH_CONVICTION_TRAP' : 'CONFIRMED_TRAP')
    : (building ? 'STAGE_1_BUILDING' : 'INACTIVE');

  const slLongUsd = Math.round(trLo * 0.999);
  const tp1Usd = Math.round(locHi * 1.0005);
  const tp2Usd = Math.round(Math.max(locHi * 1.002, cur.c * 1.022));

  return {
    active: triggered || building,
    triggered,
    building,
    tier,
    short_action: triggered ? 'EXIT_SHORT_AT_BE_AND_PULL_NEARBY_LIMITS' : (building ? 'TIGHTEN_SHORT_TO_BE' : 'NONE'),
    oi_source: micro?.perp_oi_source || 'MULTI_VENUE_BTC',
    perp_delta_source: micro?.perp_delta_source || 'MULTI_VENUE_BTC',
    bar_close_utc: new Date(last1h.t + 3600000).toISOString(),
    close_1h_usd: Math.round(cur.c),
    trough_low_usd: Math.round(trLo),
    trapped_short_vwap_usd: Math.round(trappedVwap),
    immediate_liq_pocket_usd: Math.round(locHi),
    collateral_cascade_pocket_usd: hi72 > locHi * 1.008 ? Math.round(hi72) : null,
    drop_pct: dropPct,
    reclaim_pct: reclaimPct,
    oi_spike_14h_pct: oiSpikePct,
    short_oi_bars: shortOiBars,
    hrs_above_vwap: hrsAboveVwap,
    green_oi_flush_bars: greenOiFlushBars,
    failed_perp_sell_absorbed: failedPerpSellAbsorbed,
    spot_delta_3h_btc: Math.round(spotSum3h),
    intraday_long_plan: triggered ? {
      entry_usd: Math.round(cur.c),
      stop_loss_usd: slLongUsd,
      risk_pct: +(((cur.c - slLongUsd) / cur.c) * 100).toFixed(2),
      tp1_liq_pocket_usd: tp1Usd,
      tp2_squeeze_usd: tp2Usd,
    } : null,
  };
}

/**
 * Trapped Underwater Late-Longs at Rally Highs ("Astronomer Long Rinse & BE-Exit Detector")
 * Empirical Validation (2020-07 – 2026-12, 56,013 aligned 1H Coin-OI + Perp Taker Delta + Spot + Coinbase bars):
 *   - Counterpart to evaluateTrappedLateShorts, accounting for BTC's structural Bull/Bear asymmetry:
 *     1) Price stages a 2.0%–8.5% bounce off a pre-rally swing low (`locLo`) that stalls at a 72H Lower High (`pkHi < hi72 * 0.997`).
 *     2) Hollow Perp-led chasing (`rallyPerpBuy > rallySpotBuy`) drives >= +2.8% Coin-OI expansion (`>= +1.8%` still unflushed!)
 *        with >= 3 aggressive `PerpΔ > 0 & ΔOI > 0` bars while US Institutional Coinbase rejects (`CB Prem <= -2.0 bps`) in sub-trend/bear regime.
 *     3) Price drops >= -0.85% off `pkHi` and closes >= 3 consecutive 1H bars BELOW the upper-60% OI-weighted long entry VWAP ("late longs underwater").
 *     4) Trapped longs begin getting punished (`-ΔOI` on red candle) or aggressive Perp buy rescues fail below VWAP, with 3H SpotΔ < 0.
 *   - IS (2020–2023): 75.0% rinse `immediate_liq_pocket_usd` (`locLo`) within 36H, Stay-Long PF = 0.56, Intraday Short PF = 1.16 (TP1) / 1.52 (TP2).
 *   - OOS (2024–2026): 77.8% rinse `immediate_liq_pocket_usd` (`locLo`) within 36H, Stay-Long PF = 0.36, Intraday Short PF = 2.96 (TP1) / 2.63 (TP2).
 *   - Replays Astronomer's Dec 15, 2026 "Late longs went in" @ $44,995 (`pkHi $46,185`, `VWAP $45,488`, `locLo $43,675`) -> rinsed -5.53% to $42,700.
 */
export function evaluateTrappedLateLongs(micro, eng = null, bars4h = null) {
  const raw1h = Array.isArray(micro?.bin_1h_bars) ? micro.bin_1h_bars : [];
  const perpMap = micro?.perp_oi_1h_map instanceof Map ? micro.perp_oi_1h_map : null;
  if (raw1h.length < 76 || !perpMap || perpMap.size < 20) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'INSUFFICIENT_OI_1H_HISTORY' };
  }

  const i = raw1h.length - 1;
  const last1h = raw1h[i];
  const startIdx = Math.max(0, i - 79);
  const bars = [];
  let oiValidCnt = 0;
  let lastOi = null;
  for (let k = startIdx; k <= i; k++) {
    const b = raw1h[k];
    const p = perpMap.get(b.t) || null;
    const oiBtc = (p?.oi_btc != null && isFinite(p.oi_btc) && p.oi_btc > 0) ? p.oi_btc : lastOi;
    if (p?.oi_btc != null && isFinite(p.oi_btc) && p.oi_btc > 0) {
      oiValidCnt++;
      lastOi = p.oi_btc;
    }
    bars.push({
      t: b.t, o: b.o, h: b.h, l: b.l, c: b.c,
      spotD: b.delta || 0,
      oi: oiBtc,
      perpD: p?.perp_delta_btc ?? 0,
    });
  }
  if (oiValidCnt < 18 || bars.length < 75) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'SPARSE_OI_ALIGNMENT' };
  }

  const idx = bars.length - 1;
  const cur = bars[idx];

  // 1. Pre-rally local swing low [idx-18 .. idx-4] & subsequent rally peak [loIdx+1 .. idx-2]
  let locLo = Infinity, loIdx = idx - 16;
  for (let k = idx - 18; k <= idx - 4; k++) {
    if (bars[k].l < locLo) { locLo = bars[k].l; loIdx = k; }
  }
  let pkHi = -Infinity, hiIdx = loIdx + 1;
  for (let k = loIdx + 1; k <= idx - 2; k++) {
    if (bars[k].h > pkHi) { pkHi = bars[k].h; hiIdx = k; }
  }
  if (!isFinite(locLo) || !isFinite(pkHi) || hiIdx <= loIdx) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'NO_LOCAL_RALLY_PEAK' };
  }

  const rallyPct = +(((pkHi - locLo) / locLo) * 100).toFixed(2);
  if (rallyPct < 2.0 || rallyPct > 8.5) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'RALLY_OUTSIDE_RANGE', rally_pct: rallyPct };
  }

  let alreadyRinsed = false;
  for (let k = hiIdx + 1; k <= idx; k++) {
    if (bars[k].l <= locLo * 1.001) alreadyRinsed = true;
  }
  if (alreadyRinsed) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'LIQ_POCKET_ALREADY_RINSED' };
  }

  const pullbackPct = +(((pkHi - cur.c) / pkHi) * 100).toFixed(2);
  const roomToLocLoPct = +(((cur.c - locLo) / cur.c) * 100).toFixed(2);
  if (pullbackPct < 0.60 || roomToLocLoPct < 0.50) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'PULLBACK_OR_ROOM_INSUFFICIENT', pullback_pct: pullbackPct };
  }

  // 2. Structural 72H Lower-High context + 72H downside cascade floor
  let hi72 = -Infinity, lo72 = locLo;
  for (let k = Math.max(0, idx - 72); k < loIdx; k++) {
    if (bars[k].h > hi72) hi72 = bars[k].h;
  }
  for (let k = Math.max(0, idx - 72); k <= idx; k++) {
    if (bars[k].l < lo72) lo72 = bars[k].l;
  }
  const lowerHigh72h = isFinite(hi72) && pkHi < hi72 * 0.997;

  // 3. Regime (< 20D EMA or < 200D EMA), US Coinbase Institutional Rejection (<= -2.0 bps), & Non-Squeeze Funding (>= -0.0025%)
  const ref4h = (Array.isArray(micro?.bin_4h_bars) && micro.bin_4h_bars.length >= 130)
    ? micro.bin_4h_bars
    : (Array.isArray(bars4h) && bars4h.length >= 130 ? bars4h : []);
  let ema20d = null, ema200d = null, isBear = false;
  if (ref4h.length >= 130) {
    const c4 = ref4h.map(b => b.c);
    ema20d = ema(c4, 120).at(-1);
    ema200d = (ref4h.length >= 1200 ? ema(c4, 1200) : ema(c4, 200)).at(-1);
    isBear = ema200d != null && cur.c < ema200d;
  } else if (raw1h.length >= 480) {
    const c1 = raw1h.map(b => b.c);
    ema20d = ema(c1, 480).at(-1);
    ema200d = raw1h.length >= 4800 ? ema(c1, 4800).at(-1) : (eng?.htf_4h_anchor?.ema200_usd ?? null);
    isBear = ema200d != null ? cur.c < ema200d : (eng?.htf_4h_anchor?.regime_4h === 'BEAR');
  } else if (eng?.htf_4h_anchor?.ema200_usd != null) {
    ema200d = eng.htf_4h_anchor.ema200_usd;
    isBear = cur.c < ema200d;
  } else if (eng?.htf_4h_anchor?.regime_4h) {
    isBear = eng.htf_4h_anchor.regime_4h === 'BEAR';
  } else if (typeof micro?.is_bear_regime === 'boolean') {
    isBear = micro.is_bear_regime;
  } else {
    isBear = true;
  }
  const subTrendOrBear = isBear || (ema20d != null && cur.c < ema20d);
  const cbPremBps = (micro?.cb_prem_bps != null && isFinite(micro.cb_prem_bps))
    ? +Number(micro.cb_prem_bps).toFixed(2)
    : null;
  const usSpotRejecting = cbPremBps != null ? cbPremBps <= -2.0 : isBear;

  const fundVals = [micro?.okx_funding_8h_pct, micro?.bitget_funding_8h_pct, micro?.hl_funding_8h_pct]
    .filter(v => v != null && isFinite(v));
  const maxFund = fundVals.length ? Math.max(...fundVals) : 0.005;
  const nonSqueezeFunding = maxFund >= -0.0025;

  // 4. Pre-rally Coin-OI baseline anchored around loIdx + Unflushed OI Retention + Hollow Perp-Led Rally
  let pk4 = cur.oi || 0;
  for (let k = idx - 4; k <= idx; k++) if ((bars[k].oi || 0) > pk4) pk4 = bars[k].oi;
  let baseOi = Infinity;
  for (let k = Math.max(0, loIdx - 4); k <= Math.max(idx - 18, loIdx); k++) {
    if (bars[k].oi != null && bars[k].oi < baseOi) baseOi = bars[k].oi;
  }
  if (!isFinite(baseOi) || baseOi <= 0 || pk4 <= 0 || !cur.oi) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'INVALID_OI_BASELINE' };
  }
  const oiSpikePct = +(((pk4 / baseOi) - 1) * 100).toFixed(2);
  const curOiAboveBasePct = +(((cur.oi / baseOi) - 1) * 100).toFixed(2);

  let longOiBars = 0, rallyPerpBuy = 0, rallySpotBuy = 0;
  const cut = locLo + 0.40 * (pkHi - locLo);
  let vwapNum = 0, vwapDen = 0;
  for (let k = loIdx + 1; k <= idx; k++) {
    const prevOi = bars[k - 1].oi;
    const curOi = bars[k].oi;
    const dOi = (prevOi != null && curOi != null) ? (curOi - prevOi) : 0;
    if (bars[k].perpD > 0 && dOi > 0) longOiBars++;
    if (k <= hiIdx) {
      rallyPerpBuy += bars[k].perpD;
      rallySpotBuy += bars[k].spotD;
    }
    const typ = (bars[k].h + bars[k].l + bars[k].c) / 3;
    if (dOi > 0 && typ >= cut) {
      vwapNum += dOi * typ;
      vwapDen += dOi;
    }
  }
  if (vwapDen <= 0) {
    return { active: false, triggered: false, building: false, tier: 'INACTIVE', reason: 'NO_HIGH_ZONE_OI_ADDITION' };
  }
  const trappedLongVwap = vwapNum / vwapDen;
  const hollowPerpRally = rallyPerpBuy > rallySpotBuy;

  let hrsBelowVwap = 0;
  for (let k = idx; k >= hiIdx + 1; k--) {
    if (bars[k].c < trappedLongVwap * 0.999) hrsBelowVwap++;
    else break;
  }

  let redOiFlushBars = 0, failedPerpBuyAbsorbed = false, spotSum3h = 0;
  for (let k = hiIdx + 1; k <= idx; k++) {
    const dOi = (bars[k].oi != null && bars[k - 1].oi != null) ? (bars[k].oi - bars[k - 1].oi) : 0;
    if (bars[k].c < bars[k].o && dOi < 0) redOiFlushBars++;
    if (k >= idx - 3 && bars[k].perpD > 180 && bars[k].h < trappedLongVwap) failedPerpBuyAbsorbed = true;
  }
  for (let k = idx - 2; k <= idx; k++) spotSum3h += bars[k].spotD;

  const punishOrAbsorb = redOiFlushBars >= 1 || failedPerpBuyAbsorbed;
  const microTrapReady = Boolean(
    lowerHigh72h &&
    nonSqueezeFunding &&
    pullbackPct >= 0.85 &&
    oiSpikePct >= 2.8 &&
    curOiAboveBasePct >= 1.8 &&
    longOiBars >= 3 &&
    hollowPerpRally &&
    hrsBelowVwap >= 3 &&
    spotSum3h < 0 &&
    punishOrAbsorb
  );

  const triggered = Boolean(microTrapReady && subTrendOrBear && usSpotRejecting);
  const bullSpotBlocked = Boolean(microTrapReady && !(subTrendOrBear && usSpotRejecting));
  const stage1Building = !triggered && !bullSpotBlocked && Boolean(
    subTrendOrBear &&
    usSpotRejecting &&
    lowerHigh72h &&
    nonSqueezeFunding &&
    oiSpikePct >= 2.3 &&
    curOiAboveBasePct >= 1.4 &&
    longOiBars >= 2 &&
    hrsBelowVwap >= 2
  );
  const building = bullSpotBlocked || stage1Building;

  const tier = triggered
    ? (longOiBars >= 4 ? 'HIGH_CONVICTION_TRAP' : 'CONFIRMED_TRAP')
    : bullSpotBlocked
      ? 'BULL_SPOT_SUPPORTED_NO_SHORT'
      : (stage1Building ? 'STAGE_1_BUILDING' : 'INACTIVE');

  const longAction = triggered
    ? 'EXIT_LONG_AT_BE_AND_PULL_NEARBY_BIDS'
    : bullSpotBlocked
      ? 'TIGHTEN_LONG_STOP_NO_NAKED_SHORT'
      : (stage1Building ? 'TIGHTEN_LONG_TO_BE' : 'NONE');

  const slShortUsd = Math.round(pkHi * 1.001);
  const tp1Usd = Math.round(locLo * 1.0005);
  const tp2Usd = Math.round(Math.min(locLo * 0.998, cur.c * 0.978));

  return {
    active: triggered || building,
    triggered,
    building,
    tier,
    long_action: longAction,
    sub_trend_or_bear: subTrendOrBear,
    us_spot_rejecting: usSpotRejecting,
    hollow_perp_rally: hollowPerpRally,
    cb_prem_bps: cbPremBps,
    oi_source: micro?.perp_oi_source || 'MULTI_VENUE_BTC',
    perp_delta_source: micro?.perp_delta_source || 'MULTI_VENUE_BTC',
    bar_close_utc: new Date(last1h.t + 3600000).toISOString(),
    close_1h_usd: Math.round(cur.c),
    rally_peak_usd: Math.round(pkHi),
    trapped_long_vwap_usd: Math.round(trappedLongVwap),
    immediate_liq_pocket_usd: Math.round(locLo),
    collateral_cascade_pocket_usd: lo72 < locLo * 0.992 ? Math.round(lo72) : null,
    rally_pct: rallyPct,
    pullback_pct: pullbackPct,
    oi_spike_pct: oiSpikePct,
    cur_oi_above_base_pct: curOiAboveBasePct,
    long_oi_bars: longOiBars,
    hrs_below_vwap: hrsBelowVwap,
    red_oi_flush_bars: redOiFlushBars,
    failed_perp_buy_absorbed: failedPerpBuyAbsorbed,
    spot_delta_3h_btc: Math.round(spotSum3h),
    intraday_short_plan: triggered ? {
      entry_usd: Math.round(cur.c),
      stop_loss_usd: slShortUsd,
      risk_pct: +(((slShortUsd - cur.c) / cur.c) * 100).toFixed(2),
      tp1_liq_pocket_usd: tp1Usd,
      tp2_rinse_usd: tp2Usd,
    } : null,
  };
}

// ============================================================================
// MULTI-VENUE FUNDING BREADTH & CONTAGION SQUEEZE DETECTOR (v1.23.0)
// Cross-Cycle Walk-Forward Validated (IS 2020–2023 vs OOS 2024–2026, Net 12bps):
//   1. SPLIT_FUNDING_BEAR_DOWNSIDE_WHIPSAW (Diagnostic Guard, NOT a chase trigger):
//      1–2 outlier retail venues < 0% (<50% share) while majority (>=55%) remain
//      positive (max >= +0.0055%) + Coinbase <= -3.0 bps -> Historically 72.5%–76.0%
//      hit -1.5% downside first (24H median -0.90%..-1.00%), with 40.0%–44.6%
//      intraday two-way whipsaw. Blocks false "Short Squeeze Building" alarms &
//      warns against both premature fake-squeeze Longs (IS PF 0.65 / OOS PF 0.75)
//      and late red-candle market-short chasing (OOS PF 0.46–0.52).
//   2. BROAD_FUNDING_CONTAGION_SQUEEZE (Trigger #25 — Actionable Reversal & Cover):
//      Negative funding spreads to >= 60% of active venues (median <= -0.0010%)
//      after a 2.5%–14.0% 72H drawdown, AND US Institutional Coinbase flips
//      supportive (CB >= 0.0 bps) with a 1H Bullish Spot Reclaim (c > o,
//      c > prev1h.h, SpotΔ > 0).
//      - Tier 1 (max <= +0.0065%, clamped majors off +0.01%): IS PF 1.44 (WR 52.4%),
//        OOS PF 1.49 (WR 53.3%), Stay-Short IS PF 0.55 / OOS PF 0.48.
//      - Tier 2 (max > +0.0065%, majority floating negative): IS PF 1.27,
//        OOS PF 1.60 (WR 54.8%), Stay-Short OOS PF 0.44.
// ============================================================================
export function evaluateMultiVenueFundingBreadth(micro, eng = null, bars4h = null) {
  const fb = micro?.funding_breadth || summarizeMultiVenueFunding(micro);
  const raw1h = Array.isArray(micro?.bin_1h_bars) && micro.bin_1h_bars.length >= 24
    ? micro.bin_1h_bars
    : (Array.isArray(micro?.closed_1h_bars) ? micro.closed_1h_bars : []);

  if (fb.venue_count < 3 || raw1h.length < 24) {
    return {
      active: false,
      triggered: false,
      tier: 'INACTIVE',
      regime: fb.venue_count >= 1 ? 'INSUFFICIENT_VENUES_OR_BARS' : 'NO_FUNDING_DATA',
      venue_count: fb.venue_count,
      neg_count: fb.neg_count,
      pos_count: fb.pos_count,
      negative_venues: fb.negative_venues,
      positive_venues: fb.positive_venues,
      min_funding_8h_pct: fb.min_pct,
      second_min_funding_8h_pct: fb.second_min_pct,
      median_funding_8h_pct: fb.median_pct,
      max_funding_8h_pct: fb.max_pct,
      venues_8h_pct: fb.venues,
    };
  }

  const cur = raw1h[raw1h.length - 1];
  const prev = raw1h[raw1h.length - 2];
  const look72 = Math.min(72, raw1h.length);
  const look12 = Math.min(12, raw1h.length);
  let hi72 = cur.h, lo12 = cur.l;
  for (let k = raw1h.length - look72; k < raw1h.length; k++) {
    if (raw1h[k].h > hi72) hi72 = raw1h[k].h;
  }
  for (let k = raw1h.length - look12; k < raw1h.length; k++) {
    if (raw1h[k].l < lo12) lo12 = raw1h[k].l;
  }
  const dd72Pct = +(((hi72 - lo12) / hi72) * 100).toFixed(2);
  const cbPrem = micro?.cb_prem_closed_1h_bps ?? micro?.cb_prem_bps ?? null;
  const spotDelta1h = cur.delta ?? micro?.binance_spot_delta_1h_btc ?? 0;

  const pullbackInZone = dd72Pct >= 2.50 && dd72Pct <= 14.00;
  const usSpotLeading = cbPrem != null && cbPrem >= 0.0;
  const greenSpotReclaim1h = Boolean(cur.c > cur.o && prev && cur.c > prev.h && spotDelta1h > 0);

  const slLongRaw = Math.min(lo12 * 0.997, cur.c * 0.986);
  const riskUsd = cur.c - slLongRaw;
  const riskPct = +((riskUsd / cur.c) * 100).toFixed(2);
  const riskOk = riskPct >= 0.80 && riskPct <= 4.20;
  const tpLongUsd = Math.round(cur.c + riskUsd * 1.5);
  const slLongUsd = Math.round(slLongRaw);

  const triggered = Boolean(
    fb.is_broad_neg_contagion &&
    pullbackInZone &&
    usSpotLeading &&
    greenSpotReclaim1h &&
    riskOk
  );
  const hiConv = triggered && fb.max_pct != null && fb.max_pct <= 0.0065;
  const contagionWaitingSpot = !triggered && Boolean(fb.is_broad_neg_contagion && dd72Pct >= 2.0);
  const splitBearDownside = !triggered && Boolean(
    fb.is_split_neg_minority &&
    cbPrem != null &&
    cbPrem <= -3.0
  );

  const tier = hiConv
    ? 'HIGH_CONVICTION_CONTAGION_SQUEEZE'
    : triggered
      ? 'CONFIRMED_CONTAGION_SQUEEZE'
      : contagionWaitingSpot
        ? 'CONTAGION_BUILDING_WAIT_SPOT'
        : splitBearDownside
          ? 'SPLIT_FUNDING_BEAR_DOWNSIDE_WHIPSAW'
          : 'NEUTRAL';

  const shortAction = triggered
    ? 'COVER_SHORT_IMMEDIATELY'
    : contagionWaitingSpot
      ? 'TIGHTEN_SHORT_STOP_WATCH_CB_TURN'
      : splitBearDownside
        ? 'HOLD_EXISTING_SHORT_NO_RED_CANDLE_CHASE'
        : 'NONE';

  const longAction = triggered
    ? 'TACTICAL_SQUEEZE_LONG_1_5R'
    : splitBearDownside
      ? 'DO_NOT_BUY_FAKE_SQUEEZE'
      : contagionWaitingSpot
        ? 'WAIT_CB_POSITIVE_AND_1H_RECLAIM'
        : 'NONE';

  return {
    active: triggered || contagionWaitingSpot || splitBearDownside,
    triggered,
    tier,
    short_action: shortAction,
    long_action: longAction,
    venue_count: fb.venue_count,
    neg_count: fb.neg_count,
    pos_count: fb.pos_count,
    neg_share: fb.neg_share,
    pos_share: fb.pos_share,
    negative_venues: fb.negative_venues,
    positive_venues: fb.positive_venues,
    venues_8h_pct: fb.venues,
    min_funding_8h_pct: fb.min_pct,
    second_min_funding_8h_pct: fb.second_min_pct,
    median_funding_8h_pct: fb.median_pct,
    max_funding_8h_pct: fb.max_pct,
    cb_prem_bps: cbPrem,
    spot_delta_1h_btc: Math.round(spotDelta1h),
    close_1h_usd: Math.round(cur.c),
    drawdown_72h_pct: dd72Pct,
    recent_12h_low_usd: Math.round(lo12),
    stop_loss_usd: triggered ? slLongUsd : null,
    risk_pct: triggered ? riskPct : null,
    take_profit_usd: triggered ? tpLongUsd : null,
    historical_downside_first_prob_pct: splitBearDownside ? 72.5 : null,
    historical_whipsaw_prob_pct: splitBearDownside ? 44.6 : null,
  };
}

// ============================================================================
// 4H BEAR RELIEF-RALLY M-TOP BREAKDOWN + US COINBASE DIVERGENCE & 4H ST BIFURCATION (v1.25.0)
// Cross-Cycle Walk-Forward Validated (2019–2026, 82.6% of Major Bear Rally Tops, Net 12bps):
//   - Causal 5-Gate Structure on Closed 4H Bars:
//     1) Macro Bear Regime (< 0.95x 200D EMA with 50D < 200D, or < 0.85x 200D EMA)
//     2) Prior 14D Relief Rally >= +10.0% into Peak 1 (local 4-day high)
//     3) Initial Pullback 1.8%–7.0% to Neckline + Failed Second Push (Lower-High Peak 2, 0.15%–4.0% < Peak 1)
//     4) 4H Close breaks below Neckline accompanied by Cash Spot Selling (4H SpotΔ < 0)
//     5) US Institutional Coinbase Selling (CB Prem <= -2.0 bps):
//        - All 2019–2026: 78.6% hit -4% downside first; 71.4% Peak 1 NEVER swept in 7D (Med 7D drop -7.19%)
//        - Short w/ SL > Peak 1 (+0.2%): 1.0R WR 78.6% (PF 3.83), 1.5R WR 71.4% (PF 2.90)
//        - Walk-Forward: IS (2019–2023) 1.0R WR 87.5% (PF 5.04) / 1.5R WR 75.0% (PF 3.08);
//                        OOS (2024–2026) 1.0R WR 66.7% (PF 2.49) / 1.5R WR 66.7% (PF 2.59)
//   - Falsification Control: Exact same 4H M-Top when US Coinbase is BUYING (CB >= +0.5 bps) ->
//     56.7% sweep Peak 1 (1.5R Short WR 40.0%, PF 0.89 — BLOCKED!).
//   - Critical 4H Supertrend Bifurcation & Astronomer Anti-Late-Short Guard:
//     83.3% dip deeper first toward the 4H Supertrend floor. If 4H Supertrend HOLDS on that dip,
//     historically 14/14 (100%) eventually bounce back to sweep Peak 1 ("Cheese 2.0"); once 4H
//     closes BELOW 4H Supertrend, 72.0% never sweep Peak 1 and cascade -8.72% median.
// ============================================================================
export function evaluateBearMTopRollover(micro, eng = null, bars4h = null) {
  const cand4h = (Array.isArray(micro?.bin_4h_bars) && micro.bin_4h_bars.length >= (Array.isArray(bars4h) ? bars4h.length : 0))
    ? micro.bin_4h_bars
    : bars4h;

  if (!Array.isArray(cand4h) || cand4h.length < 90) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'INSUFFICIENT_4H_BARS' };
  }

  const lastIdx = cand4h.length - 1;
  const closes = cand4h.map(b => b.c);
  const st4 = supertrend(cand4h, 10, 3);
  const st4DirNow = (st4.dir[lastIdx] ?? 1) > 0 ? 'UP' : 'DOWN';
  const st4LineUsd = st4.line[lastIdx] != null
    ? Math.round(st4.line[lastIdx])
    : (eng?.htf_4h_anchor?.supertrend_line_usd != null ? Math.round(eng.htf_4h_anchor.supertrend_line_usd) : null);

  let isBear = false;
  if (cand4h.length >= 1200) {
    const e200 = ema(closes, 1200);
    const e50 = ema(closes, 300);
    const curC = closes[lastIdx];
    isBear = Boolean(
      e200[lastIdx] != null &&
      curC < e200[lastIdx] * 0.95 &&
      ((e50[lastIdx] != null && e50[lastIdx] < e200[lastIdx]) || curC < e200[lastIdx] * 0.85)
    );
  } else {
    isBear = Boolean(
      micro?.is_bear_regime === true ||
      (eng?.htf_4h_anchor?.ema200_usd != null && closes[lastIdx] < eng.htf_4h_anchor.ema200_usd * 0.95) ||
      eng?.htf_4h_anchor?.regime_4h === 'BEAR'
    );
  }

  if (!isBear) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'NOT_BEAR_REGIME' };
  }

  const detectAt = idx => {
    if (idx < 85) return null;
    let pk1 = -Infinity, p1 = -1;
    for (let j = idx - 14; j <= idx - 2; j++) {
      if (cand4h[j].h > pk1) { pk1 = cand4h[j].h; p1 = j; }
    }
    if (p1 < 0) return null;
    for (let j = Math.max(0, p1 - 24); j < idx; j++) {
      if (j !== p1 && cand4h[j].h > pk1) return null;
    }

    let lo14 = Infinity;
    for (let j = Math.max(0, p1 - 84); j <= p1; j++) {
      if (cand4h[j].l < lo14) lo14 = cand4h[j].l;
    }
    const runPct = ((pk1 - lo14) / lo14) * 100;
    if (runPct < 10.0) return null;

    let best = null;
    for (let nIdx = p1; nIdx <= idx - 2; nIdx++) {
      if (nIdx === p1 && ((pk1 - cand4h[p1].c) / pk1) * 100 < 1.5) continue;
      const neck = cand4h[nIdx].l;
      if (nIdx === p1 && cand4h[p1].o < neck * 1.005) continue;
      const dipPct = ((pk1 - neck) / pk1) * 100;
      if (dipPct < 1.8 || dipPct > 7.0) continue;

      for (let p2 = nIdx + 1; p2 <= idx - 1; p2++) {
        if (cand4h[p2].c < neck) break;
        const bncPct = ((cand4h[p2].h - neck) / neck) * 100;
        const lhGapPct = ((pk1 - cand4h[p2].h) / pk1) * 100;
        if (bncPct >= 1.0 && lhGapPct >= 0.15 && lhGapPct <= 4.0) {
          if (!best || cand4h[p2].h > best.pk2) {
            best = { neck, nIdx, pk2: cand4h[p2].h, p2, dipPct, bncPct, lhGapPct };
          }
        }
      }
    }
    if (!best) return null;

    for (let u = best.p2 + 1; u < idx; u++) {
      if (cand4h[u].c < best.neck) return null;
    }
    const brkBar = cand4h[idx];
    if (brkBar.c >= best.neck || brkBar.c < best.neck * 0.965) return null;

    const spot4h = brkBar.delta != null
      ? brkBar.delta
      : (idx === lastIdx ? (micro?.bin_spot_delta_4h_latest_btc ?? micro?.binance_spot_delta_1h_btc ?? 0) : -1);
    if (spot4h >= 0) return null;

    return {
      brkIdx: idx,
      pk1,
      pk2: best.pk2,
      neck: best.neck,
      runPct: +runPct.toFixed(2),
      lhGapPct: +best.lhGapPct.toFixed(2),
      brkClose: brkBar.c,
      spot4h: Math.round(spot4h),
    };
  };

  let found = detectAt(lastIdx);
  let isFresh4hBreak = Boolean(found);
  if (!found) {
    for (let back = 1; back <= 8; back++) {
      const cand = detectAt(lastIdx - back);
      if (!cand) continue;
      let invalidated = false;
      for (let u = cand.brkIdx + 1; u <= lastIdx; u++) {
        if (cand4h[u].h > cand.pk1) { invalidated = true; break; }
      }
      if (!invalidated && cand4h[lastIdx].c <= cand.neck * 1.004) {
        found = cand;
        isFresh4hBreak = false;
        break;
      }
    }
  }

  if (!found) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'NO_M_TOP_BREAKDOWN' };
  }

  const cbPrem = micro?.cb_prem_closed_1h_bps ?? micro?.cb_prem_bps ?? null;
  const usCoinbaseSelling = cbPrem != null && cbPrem <= -2.0;
  const usCoinbaseBuyingBlocked = cbPrem != null && cbPrem >= 0.5;
  const curPx = micro?.live_spot_usd ?? cand4h[lastIdx].c;
  const fb = micro?.funding_breadth || summarizeMultiVenueFunding(micro);
  const crowdedFomoShorts = fb.venue_count >= 3 && fb.neg_share >= 0.50;

  // Trigger fires strictly once when a fresh 4H breakdown bar closes on a 4H boundary (or synthetic 4H eval)
  const closed1hBar = micro?.bin_closed_1h_bar || (Array.isArray(micro?.bin_1h_bars) ? micro.bin_1h_bars[micro.bin_1h_bars.length - 1] : null);
  const on4hBoundary = !closed1hBar || (((closed1hBar.t + 3600000) % (4 * 3600000)) === 0);
  const triggered = Boolean(isFresh4hBreak && on4hBoundary && usCoinbaseSelling);
  const active = Boolean(usCoinbaseSelling || (isFresh4hBreak && usCoinbaseBuyingBlocked));

  if (!active) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'CB_NEUTRAL_WAIT_CONFIRMATION', cb_prem_bps: cbPrem };
  }

  const slPeak1Usd = Math.round(found.pk1 * 1.002);
  const targetMinus4Usd = Math.round(found.brkClose * 0.960);
  const median7dTargetUsd = Math.round(found.brkClose * 0.928);
  const distToSt4Pct = (st4LineUsd != null && curPx > 0)
    ? +(((curPx - st4LineUsd) / curPx) * 100).toFixed(2)
    : null;
  const nearSt4Shelf = st4DirNow === 'UP' && distToSt4Pct != null && distToSt4Pct <= 1.8;

  const fbSq = evaluateFailedBreakdownSqueeze(micro, eng, cand4h);
  const bearTrapInvalidated = Boolean(
    fbSq?.active &&
    (fbSq.triggered || fbSq.tier === 'CONFIRMED_BEAR_TRAP_SQUEEZE' || fbSq.tier === 'CONFIRMED_BEAR_TRAP_CHAIN_SWEEP' || fbSq.tier === 'ACTIVE_BEAR_TRAP_SQUEEZE_IN_PLAY')
  );

  const tier = bearTrapInvalidated
    ? 'INVALIDATED_BY_BEAR_TRAP_RECLAIM'
    : usCoinbaseBuyingBlocked
      ? 'BLOCKED_US_COINBASE_BUYING'
      : st4DirNow === 'DOWN'
        ? 'CONFIRMED_CASCADE_4H_ST_BROKEN'
        : nearSt4Shelf
          ? 'AT_4H_ST_BIFURCATION_NO_LATE_SHORT'
          : triggered
            ? 'CONFIRMED_M_TOP_BREAKDOWN'
            : 'ACTIVE_M_TOP_TESTING_4H_ST';

  const shortAction = bearTrapInvalidated
    ? 'EXIT_SHORT_FAILED_BREAKDOWN_BEAR_TRAP'
    : usCoinbaseBuyingBlocked
      ? 'DO_NOT_SHORT_US_SPOT_BUYING'
      : nearSt4Shelf
        ? 'TAKE_PARTIAL_PROFIT_NO_NEW_LATE_SHORT_AT_4H_ST'
        : st4DirNow === 'DOWN'
          ? 'HOLD_SHORT_WITH_SL_ABOVE_PEAK1_CASCADE_ACTIVE'
          : 'SHORT_VALID_ONLY_WITH_SL_ABOVE_PEAK1_NO_BOTTOM_FOMO';

  return {
    active,
    triggered: bearTrapInvalidated ? false : triggered,
    is_fresh_4h_break: isFresh4hBreak,
    tier,
    short_action: shortAction,
    bar_close_utc: new Date(cand4h[found.brkIdx].t + 4 * 3600000).toISOString(),
    relief_rally_14d_pct: found.runPct,
    peak1_usd: Math.round(found.pk1),
    peak2_lower_high_usd: Math.round(found.pk2),
    lower_high_gap_pct: found.lhGapPct,
    neckline_usd: Math.round(found.neck),
    break_close_4h_usd: Math.round(found.brkClose),
    current_price_usd: Math.round(curPx),
    spot_delta_4h_btc: found.spot4h,
    cb_prem_bps: cbPrem,
    crowded_fomo_shorts: crowdedFomoShorts,
    neg_funding_venues_count: fb.neg_count,
    total_funding_venues_count: fb.venue_count,
    st4_dir: st4DirNow,
    st4_bifurcation_line_usd: st4LineUsd,
    dist_to_st4_pct: distToSt4Pct,
    stop_loss_peak1_usd: slPeak1Usd,
    risk_to_peak1_pct: +(((slPeak1Usd - curPx) / curPx) * 100).toFixed(2),
    target_minus4_usd: targetMinus4Usd,
    median_7d_drop_target_usd: median7dTargetUsd,
  };
}

// ============================================================================
// 4H BEAR POST-CRASH MULTI-WEEK RANGE-HIGH LIQUIDITY PURGE SHORT (Trigger #27 — v1.26.0)
// Combines Pelajaran #14 (True Bottom Shield) + Pelajaran #15 (2-Deck Multi-Week Long Pool)
// + Pelajaran #16 (Syarat #4 Babak-1 Shorter-Kapok Shield & Syarat #5 Active 4H SpotΔ < 0):
//   - Walk-Forward Causal Backtest (18,240+ Closed 4H Bars 2018–2026, Net 12bps Fee, SL +3.2% > Sweep, TP 0.55 Fib):
//     * Raw Chart Sweep WITHOUT 4H SpotΔ < 0 (SpotΔ >= 0 subset): WR 40.0%, PF 0.85 (NET LOSER — BLOCKED!)
//     * Validated w/ 4H SpotΔ < 0 + P14 Shield: ALL WR 81.3% (13/16), PF 4.03, MaxDD halved -19.75% -> -9.22%
//       (IS 2018–2023 WR 80.0%, PF 3.29 | OOS 2024–2026 WR 83.3%, PF 7.04; w/ CB <= -1.5 bps: WR 100% 4/4;
//        w/ Babak-1 Retail Still-Shorting Shield: OOS PF 65.21, MaxDD -0.18%).
//   - Built-in 2-Stage Target Map:
//     * Lapis 1 (75%–81% Primary Harvest — Multi-Week Lower-75% Long Pool): 0.500 – 0.618 Fib (lock majority here!)
//     * Lapis 2 (25%–33% Domino Extension ONLY if 0.618 Fib leaks w/ CB <= -10 bps & SpotΔ red): 1.0 Fib (crashLo)
// ============================================================================
export function evaluateBearRangeHighPurge(micro, eng = null, bars4h = null) {
  const cand4h = (Array.isArray(micro?.bin_4h_bars) && micro.bin_4h_bars.length >= (Array.isArray(bars4h) ? bars4h.length : 0))
    ? micro.bin_4h_bars
    : bars4h;

  if (!Array.isArray(cand4h) || cand4h.length < 150) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'INSUFFICIENT_4H_BARS' };
  }

  const lastIdx = cand4h.length - 1;
  const closes = cand4h.map(b => b.c);
  const bLast = cand4h[lastIdx];

  let isBear = false;
  if (cand4h.length >= 1200) {
    const e200 = ema(closes, 1200);
    const e50 = ema(closes, 300);
    isBear = Boolean(
      e200[lastIdx] != null &&
      bLast.c < e200[lastIdx] &&
      e50[lastIdx] != null &&
      e50[lastIdx] < e200[lastIdx]
    );
  } else {
    isBear = Boolean(
      micro?.is_bear_regime === true ||
      (eng?.htf_4h_anchor?.ema200_usd != null && bLast.c < eng.htf_4h_anchor.ema200_usd) ||
      eng?.htf_4h_anchor?.regime_4h === 'BEAR'
    );
  }
  if (!isBear) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'NOT_BEAR_REGIME' };
  }

  const minCrashSearch = Math.max(30, lastIdx - 270); // up to 45 days ago (270 x 4H)
  const maxCrashSearch = lastIdx - 84;                // at least 14 days ago (84 x 4H)
  if (maxCrashSearch < minCrashSearch) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'INSUFFICIENT_RANGE_WINDOW' };
  }

  let crashLo = Infinity, crashIdx = -1;
  for (let j = minCrashSearch; j <= maxCrashSearch; j++) {
    if (cand4h[j].l < crashLo) { crashLo = cand4h[j].l; crashIdx = j; }
  }
  if (crashIdx < 0 || !isFinite(crashLo) || crashLo <= 0) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'NO_CRASH_FLOOR' };
  }

  let preHi = -Infinity;
  for (let j = Math.max(0, crashIdx - 180); j <= crashIdx; j++) {
    if (cand4h[j].h > preHi) preHi = cand4h[j].h;
  }
  const priorCrashPct = isFinite(preHi) && preHi > 0 ? +(((preHi - crashLo) / preHi) * 100).toFixed(2) : 0;
  if (priorCrashPct < 15.0) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'NO_PRIOR_15PCT_CRASH', prior_crash_pct: priorCrashPct };
  }

  let rangeHi = -Infinity, minSince = Infinity;
  for (let j = crashIdx + 6; j <= lastIdx - 6; j++) {
    if (cand4h[j].h > rangeHi) rangeHi = cand4h[j].h;
    if (cand4h[j].l < minSince) minSince = cand4h[j].l;
  }
  if (!isFinite(rangeHi) || rangeHi <= crashLo || minSince < crashLo * 0.99) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'RANGE_FLOOR_BROKEN_OR_INVALID' };
  }

  const rangeWidthPct = +(((rangeHi - crashLo) / crashLo) * 100).toFixed(2);
  if (rangeWidthPct < 12.0 || rangeWidthPct > 45.0) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'RANGE_WIDTH_OUTSIDE_BOUNDS', range_width_pct: rangeWidthPct };
  }

  const livePx = micro?.live_spot_usd ?? bLast.c;
  const closedSweepHi3 = Math.max(bLast.h, cand4h[lastIdx - 1].h, cand4h[lastIdx - 2].h);
  let boxSweepHi = closedSweepHi3;
  for (let j = Math.max(crashIdx + 7, lastIdx - 6); j <= lastIdx; j++) {
    if (cand4h[j].h > boxSweepHi) boxSweepHi = cand4h[j].h;
  }
  if (livePx > boxSweepHi) boxSweepHi = livePx;

  const closedSwept = closedSweepHi3 >= rangeHi * 1.001 && closedSweepHi3 <= rangeHi * 1.045;
  const boxSwept = boxSweepHi >= rangeHi * 1.001 && boxSweepHi <= rangeHi * 1.045;
  const approachingCeiling = !boxSwept && livePx >= rangeHi * 0.990 && livePx <= rangeHi * 1.001;

  if (!boxSwept && !approachingCeiling) {
    return {
      active: false,
      triggered: false,
      tier: 'INACTIVE',
      reason: boxSweepHi > rangeHi * 1.045 ? 'EXCEEDED_MAX_SWEEP_4_5PCT' : 'BELOW_RANGE_HIGH_CEILING',
      crash_low_usd: Math.round(crashLo),
      range_high_usd: Math.round(rangeHi),
    };
  }
  if (!closedSwept && boxSwept && livePx < rangeHi * 0.965) {
    return {
      active: false,
      triggered: false,
      tier: 'INACTIVE',
      reason: 'ALREADY_REJECTED_FROM_CEILING',
      crash_low_usd: Math.round(crashLo),
      range_high_usd: Math.round(rangeHi),
    };
  }

  const refSweepHi = closedSwept ? closedSweepHi3 : (boxSwept ? boxSweepHi : rangeHi);
  const sweepAboveRangePct = +(((refSweepHi - rangeHi) / rangeHi) * 100).toFixed(2);
  const rangeAgeDays = Math.round(((lastIdx - crashIdx) * 4) / 24);

  // Guard 1 — Pelajaran #14 True Cycle Bottom Shield (retail capitulated <= 1.18 + US Coinbase sustaining green)
  const cbPrem = micro?.cb_prem_closed_1h_bps ?? micro?.cb_prem_bps ?? null;
  const cbMin72 = micro?.cb_prem_min72h_bps ?? null;
  const retailLs = micro?.okx_ls_1h ?? micro?.gate_acc_ls_1h ?? null;
  const trueBottomBlocked = Boolean(
    retailLs != null && retailLs <= 1.18 &&
    cbPrem != null && cbPrem >= 0.0 &&
    (cbMin72 == null || cbMin72 >= -2.5)
  );

  // Guard 2 — Pelajaran #16 Syarat #5 Active 4H Spot Whale Selling (`4H SpotΔ < 0`)
  const spot4hRaw = bLast.delta != null
    ? bLast.delta
    : (micro?.bin_spot_delta_4h_latest_btc ?? micro?.binance_spot_delta_1h_btc ?? null);
  const spot4h = spot4hRaw != null ? Math.round(spot4hRaw) : null;
  const spot4hSelling = spot4h != null && spot4h < 0;

  // Guard 3 — Pelajaran #16 Syarat #4 Anti-Babak-1 Retail Still-Shorting & Anti-Negative-Funding Shield
  const shortCap = evaluateRetailShortCapitulation(micro);
  const fb = micro?.funding_breadth || summarizeMultiVenueFunding(micro);
  const negFundingBlocked = fb.median_pct != null && fb.median_pct < -0.0010;
  const retailStillShorting = shortCap.stage === 'RETAIL_STILL_ADDING_SHORTS';
  const babak1Blocked = Boolean(negFundingBlocked || retailStillShorting);

  const red4hReject = closedSwept && bLast.c < bLast.o && bLast.c <= rangeHi * 1.015;
  const closed1hBar = micro?.bin_closed_1h_bar || (Array.isArray(micro?.bin_1h_bars) ? micro.bin_1h_bars[micro.bin_1h_bars.length - 1] : null);
  const on4hBoundary = !closed1hBar || (((closed1hBar.t + 3600000) % (4 * 3600000)) === 0);

  const stopLossUsd = Math.round(refSweepHi * 1.032);
  const fib050Usd = Math.round(refSweepHi - 0.50 * (refSweepHi - crashLo));
  const fib055TpUsd = Math.round(refSweepHi - 0.55 * (refSweepHi - crashLo));
  const fib0618Usd = Math.round(refSweepHi - 0.618 * (refSweepHi - crashLo));
  const lapis2CrashLowUsd = Math.round(crashLo);

  const entryClose4h = bLast.c;
  const riskPct = +(((stopLossUsd - entryClose4h) / entryClose4h) * 100).toFixed(2);
  const rewPct = +(((entryClose4h - fib055TpUsd) / entryClose4h) * 100).toFixed(2);
  const rrLapis1 = riskPct > 0 ? +(rewPct / riskPct).toFixed(2) : null;

  const triggered = Boolean(
    red4hReject &&
    spot4hSelling &&
    !trueBottomBlocked &&
    !babak1Blocked &&
    on4hBoundary &&
    rewPct >= 3.5
  );
  const isAPlusUsSell = triggered && cbPrem != null && cbPrem <= -1.5;

  const tier = trueBottomBlocked
    ? 'BLOCKED_TRUE_CYCLE_BOTTOM'
    : isAPlusUsSell
      ? 'CONFIRMED_PURGE_A_PLUS_US_SELL'
      : triggered
        ? 'CONFIRMED_RANGE_HIGH_PURGE'
        : (red4hReject && spot4hSelling && babak1Blocked)
          ? 'BLOCKED_BABAK1_RETAIL_SHORTING'
          : boxSwept
            ? 'WATCH_RANGE_HIGH_SWEEP_WAIT_CONFIRM'
            : 'APPROACHING_RANGE_HIGH_CEILING';

  const shortAction = trueBottomBlocked
    ? 'DO_NOT_SHORT_TRUE_CYCLE_BOTTOM_ACTIVE'
    : triggered
      ? 'SHORT_TO_LAPIS1_FIB_050_0618_LOCK_MAJORITY'
      : tier === 'BLOCKED_BABAK1_RETAIL_SHORTING'
        ? 'HOLD_FIRE_WAIT_RETAIL_SHORTS_CAPITULATE'
        : boxSwept
          ? 'WAIT_4H_RED_CLOSE_AND_SPOT_SELL_NO_BREAKOUT_LONG'
          : 'DO_NOT_FOMO_LONG_WATCH_SWEEP_TRAP';

  return {
    active: true,
    triggered,
    tier,
    short_action: shortAction,
    bar_close_utc: isFinite(bLast.t) ? new Date(bLast.t + 4 * 3600000).toISOString() : null,
    range_age_days: rangeAgeDays,
    prior_crash_pct: priorCrashPct,
    range_width_pct: rangeWidthPct,
    crash_low_usd: Math.round(crashLo),
    range_high_usd: Math.round(rangeHi),
    sweep_high_usd: Math.round(refSweepHi),
    sweep_above_range_pct: sweepAboveRangePct,
    entry_close_4h_usd: Math.round(entryClose4h),
    current_price_usd: Math.round(livePx),
    red_4h_rejected: red4hReject,
    spot_delta_4h_btc: spot4h,
    spot_4h_selling: spot4hSelling,
    cb_prem_bps: cbPrem,
    median_funding_8h_pct: fb.median_pct,
    retail_short_stage: shortCap.stage,
    babak1_blocked: babak1Blocked,
    true_bottom_blocked: trueBottomBlocked,
    stop_loss_usd: stopLossUsd,
    risk_pct: riskPct,
    reward_lapis1_pct: rewPct,
    rr_lapis1: rrLapis1,
    lapis1_fib050_usd: fib050Usd,
    lapis1_fib055_tp_usd: fib055TpUsd,
    lapis1_fib0618_usd: fib0618Usd,
    lapis2_crash_low_usd: lapis2CrashLowUsd,
  };
}

// ============================================================================
// 4H FAILED SUPPORT / 4H-ST BREAKDOWN RECLAIM BEAR-TRAP SQUEEZE (Trigger #28 — v1.27.0)
// Implements Pelajaran #17 (Forensic Fix for Dec 29–31, 2026 $47.9k -> $47.7k -> $48.6k -> $51.69k):
//   - Walk-Forward Causal Backtest (18,254 Closed 4H Bars 2018–2026, f >= recIdx + 1, Net 12bps Fee):
//     * Falsification Control (4H Reclaim WITHOUT Spot Buying, 4H SpotΔ <= 0):
//       SUB-200D N=13 PF=0.91 (IS PF=0.60, Sum=-1.63%); ALL N=21 PF=0.92 -> NET LOSER (BLOCKED!)
//     * Validated (Sub-200D 4H Support Shelf / 4H-ST Break <= 2.0% + Reclaim > Broken*1.002 & > 4H EMA20
//       within <= 24h [<= 6 bars] before -2.6% cascade, w/ Active 4H SpotΔ > 0 & Cool Funding <= +0.008%):
//       - STAY-SHORT Expectancy: SUB-200D N=18 WR=16.7%, PF=0.15, Sum=-49.25% (IS PF=0.12 | OOS PF=0.18);
//         Strict Bear N=8 WR=0.0% (0/8!), PF=0.00 -> Mandatory EXIT_ALL_BREAKDOWN_SHORTS!
//       - CAUSAL LONG / SQUEEZE TO PEAK 1 (Lapis 1): SUB-200D WR=77.8% (14/18), PF=4.45, MaxDD=-4.35%
//         (IS 2019–2023 WR=88.9% 8/9, PF=9.95 | OOS 2024–2026 WR=66.7% 6/9, PF=2.60; Strict Bear WR=100% 8/8);
//         Even when US Coinbase is negative (CB <= -2.0 bps, e.g. Dec 30 -11.4 bps): WR=85.7% (6/7), PF=3.83!
//       - Multi-Week Range-High Chain-Sweep (Lapis 2): When 25–30D Range High sits <= +2.5% above 7D Peak 1,
//         87.5% (7/8) chain-sweep the 25–30D Range High + ~1.0% liquidity overshoot within 48h!
// ============================================================================
export function evaluateFailedBreakdownSqueeze(micro, eng = null, bars4h = null) {
  const cand4h = (Array.isArray(micro?.bin_4h_bars) && micro.bin_4h_bars.length >= (Array.isArray(bars4h) ? bars4h.length : 0))
    ? micro.bin_4h_bars
    : bars4h;

  if (!Array.isArray(cand4h) || cand4h.length < 60) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'INSUFFICIENT_4H_BARS' };
  }

  const lastIdx = cand4h.length - 1;
  const closes = cand4h.map(b => b.c);
  const e20 = ema(closes, 20);
  const st4 = supertrend(cand4h, 10, 3);

  let isSub200d = false;
  let isStrictBear = false;
  if (cand4h.length >= 1200) {
    const e200 = ema(closes, 1200);
    const e50 = ema(closes, 300);
    const curC = closes[lastIdx];
    isSub200d = Boolean(e200[lastIdx] != null && curC < e200[lastIdx]);
    isStrictBear = Boolean(
      e200[lastIdx] != null &&
      curC < e200[lastIdx] * 0.95 &&
      ((e50[lastIdx] != null && e50[lastIdx] < e200[lastIdx]) || curC < e200[lastIdx] * 0.85)
    );
  } else {
    isStrictBear = Boolean(
      micro?.is_bear_regime === true ||
      eng?.htf_4h_anchor?.regime_4h === 'BEAR' ||
      (eng?.htf_4h_anchor?.ema200_usd != null && closes[lastIdx] < eng.htf_4h_anchor.ema200_usd * 0.95)
    );
    isSub200d = Boolean(
      isStrictBear ||
      (eng?.htf_4h_anchor?.ema200_usd != null && closes[lastIdx] < eng.htf_4h_anchor.ema200_usd * 1.02)
    );
  }

  if (!isSub200d) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'NOT_SUB_200D_REGIME' };
  }

  const detectReclaimAt = recIdx => {
    if (recIdx < 46) return null;
    const recBar = cand4h[recIdx];
    const recE20 = e20[recIdx];
    if (recE20 != null && recBar.c <= recE20) return null;

    for (let k = 1; k <= 6; k++) {
      const bIdx = recIdx - k;
      if (bIdx < 42) break;

      const lb25 = Math.min(150, bIdx);
      let maj25 = Infinity, hi25d = -Infinity, pk7d = -Infinity, shelfClose = Infinity;
      for (let j = bIdx - lb25; j <= bIdx - 18; j++) {
        if (cand4h[j].l < maj25) maj25 = cand4h[j].l;
      }
      for (let j = bIdx - lb25; j < bIdx; j++) {
        if (cand4h[j].h > hi25d) hi25d = cand4h[j].h;
      }
      for (let j = Math.max(0, bIdx - 36); j <= bIdx - 3; j++) {
        if (cand4h[j].c < shelfClose) shelfClose = cand4h[j].c;
      }
      for (let j = Math.max(0, bIdx - 42); j < bIdx; j++) {
        if (cand4h[j].h > pk7d) pk7d = cand4h[j].h;
      }

      let brokenLevel = null;
      let brokenType = null;
      if (st4.dir[bIdx - 1] === 1 && st4.dir[bIdx] === -1 && st4.line[bIdx - 1] != null) {
        brokenLevel = st4.line[bIdx - 1];
        brokenType = '4H_SUPERTREND';
      } else if (isFinite(shelfClose) && isFinite(maj25) && shelfClose > maj25 * 1.015) {
        let priorBrk = false;
        for (let j = Math.max(0, bIdx - 2); j < bIdx; j++) {
          if (cand4h[j].c < shelfClose) { priorBrk = true; break; }
        }
        if (!priorBrk && cand4h[bIdx].c < shelfClose) {
          brokenLevel = shelfClose;
          brokenType = '4H_SUPPORT_SHELF';
        }
      }
      if (brokenLevel == null) continue;

      const brkDepth = +(((brokenLevel - cand4h[bIdx].c) / brokenLevel) * 100).toFixed(2);
      if (brkDepth < 0.03 || brkDepth > 2.00) continue;

      let trapLo = cand4h[bIdx].l;
      let cascaded = false;
      let earlierReclaimed = false;
      for (let u = bIdx; u <= recIdx; u++) {
        if (cand4h[u].l < trapLo) trapLo = cand4h[u].l;
        if (((brokenLevel - trapLo) / brokenLevel) * 100 > 2.60) { cascaded = true; break; }
        if (u > bIdx && u < recIdx && cand4h[u].c > brokenLevel * 1.002 && (e20[u] == null || cand4h[u].c > e20[u])) {
          earlierReclaimed = true;
          break;
        }
      }
      if (cascaded || earlierReclaimed) continue;
      if (recBar.c <= brokenLevel * 1.002) continue;

      const riskPct = +(((recBar.c - trapLo * 0.997) / recBar.c) * 100).toFixed(2);
      const rewardPct = +(((pk7d * 0.998 - recBar.c) / recBar.c) * 100).toFixed(2);
      if (riskPct < 0.60 || riskPct > 4.50 || rewardPct < 1.50) continue;

      const spotRaw = recBar.delta != null
        ? recBar.delta
        : (recIdx === lastIdx ? (micro?.bin_spot_delta_4h_latest_btc ?? micro?.binance_spot_delta_1h_btc ?? null) : null);
      const spot4h = spotRaw != null && isFinite(spotRaw) ? Math.round(spotRaw) : null;

      return {
        bIdx,
        recIdx,
        barsToReclaim: k,
        brokenType,
        brokenLevel,
        brkClose: cand4h[bIdx].c,
        brkDepth,
        trapLo,
        recClose: recBar.c,
        recE20: recE20 ?? recBar.c,
        spot4h,
        pk7d,
        hi25d: Math.max(hi25d, pk7d),
        maj25: isFinite(maj25) ? maj25 : trapLo,
        riskPct,
        rewardPct,
      };
    }
    return null;
  };

  const cbPrem = micro?.cb_prem_closed_1h_bps ?? micro?.cb_prem_bps ?? null;
  const fb = micro?.funding_breadth || summarizeMultiVenueFunding(micro);
  const fundVals = [micro?.okx_funding_8h_pct, micro?.hl_funding_8h_pct, micro?.bitget_funding_8h_pct]
    .filter(v => v != null && isFinite(v));
  const fund8h = fb.median_pct ?? (fundVals.length ? +(fundVals.reduce((s, v) => s + v, 0) / fundVals.length).toFixed(5) : null);
  const fundTooHot = fund8h != null && fund8h > 0.008;
  const livePx = micro?.live_spot_usd ?? cand4h[lastIdx].c;

  let found = detectReclaimAt(lastIdx);
  let isFreshReclaim = Boolean(found);

  if (!found) {
    for (let back = 1; back <= 8; back++) {
      const cand = detectReclaimAt(lastIdx - back);
      if (!cand) continue;
      if (cand.spot4h == null || cand.spot4h <= 0) continue;
      const stopUsd = cand.trapLo * 0.997;
      const lapis2Cap = cand.hi25d * 1.008;
      let stoppedOrDone = false;
      for (let u = cand.recIdx + 1; u <= lastIdx; u++) {
        if (cand4h[u].l <= stopUsd || cand4h[u].c < cand.brokenLevel) { stoppedOrDone = true; break; }
        if (cand4h[u].h >= lapis2Cap) { stoppedOrDone = true; break; }
      }
      if (!stoppedOrDone && livePx > cand.brokenLevel) {
        found = cand;
        isFreshReclaim = false;
        break;
      }
    }
  }

  if (!found) {
    return { active: false, triggered: false, tier: 'INACTIVE', reason: 'NO_FAILED_BREAKDOWN_RECLAIM' };
  }

  const spotPositive = found.spot4h != null && found.spot4h > 0;
  const closed1hBar = micro?.bin_closed_1h_bar || (Array.isArray(micro?.bin_1h_bars) ? micro.bin_1h_bars[micro.bin_1h_bars.length - 1] : null);
  const on4hBoundary = !closed1hBar || (((closed1hBar.t + 3600000) % (4 * 3600000)) === 0);

  const rangeGapAbovePk1Pct = +(((found.hi25d - found.pk7d) / found.pk7d) * 100).toFixed(2);
  const chainSweepHighProb = rangeGapAbovePk1Pct >= 0.15 && rangeGapAbovePk1Pct <= 2.50;
  const lapis1Peak1Usd = Math.round(found.pk7d);
  const lapis1TpUsd = Math.round(found.pk7d * 0.998);
  const lapis2RangeHigh25dUsd = Math.round(found.hi25d);
  const lapis2OvershootUsd = Math.round(found.hi25d * 1.010);
  const stopLossUsd = Math.round(found.trapLo * 0.997);

  const validConfirm = Boolean(spotPositive && !fundTooHot);
  const triggered = Boolean(isFreshReclaim && validConfirm && on4hBoundary);

  const tier = !spotPositive
    ? 'BLOCKED_HOLLOW_RECLAIM_NO_SPOT'
    : fundTooHot
      ? 'BLOCKED_FUNDING_TOO_HOT'
      : isFreshReclaim
        ? (chainSweepHighProb ? 'CONFIRMED_BEAR_TRAP_CHAIN_SWEEP' : 'CONFIRMED_BEAR_TRAP_SQUEEZE')
        : 'ACTIVE_BEAR_TRAP_SQUEEZE_IN_PLAY';

  const actionGuide = !spotPositive
    ? 'DO_NOT_CHASE_HOLLOW_PERP_RECLAIM_WAIT_SPOT'
    : fundTooHot
      ? 'EXIT_SHORT_ONLY_DO_NOT_LONG_HOT_FUNDING'
      : 'EXIT_ALL_BREAKDOWN_SHORTS_SQUEEZE_TO_PEAK1_AND_25D_HIGH';

  return {
    active: true,
    triggered,
    is_fresh_4h_reclaim: isFreshReclaim,
    is_strict_bear: isStrictBear,
    tier,
    action_guide: actionGuide,
    bar_close_utc: isFinite(cand4h[found.recIdx].t) ? new Date(cand4h[found.recIdx].t + 4 * 3600000).toISOString() : null,
    broken_type: found.brokenType,
    broken_support_usd: Math.round(found.brokenLevel),
    break_close_4h_usd: Math.round(found.brkClose),
    break_depth_pct: found.brkDepth,
    trap_low_usd: Math.round(found.trapLo),
    bars_to_reclaim_4h: found.barsToReclaim,
    entry_close_4h_usd: Math.round(found.recClose),
    ema20_4h_usd: Math.round(found.recE20),
    current_price_usd: Math.round(livePx),
    spot_delta_4h_btc: found.spot4h,
    spot_4h_buying: spotPositive,
    cb_prem_bps: cbPrem,
    offshore_led_despite_us_discount: Boolean(spotPositive && cbPrem != null && cbPrem <= -2.0),
    funding_8h_pct: fund8h,
    stop_loss_usd: stopLossUsd,
    risk_pct: found.riskPct,
    reward_lapis1_pct: found.rewardPct,
    lapis1_peak1_usd: lapis1Peak1Usd,
    lapis1_tp_usd: lapis1TpUsd,
    lapis2_range_high_25d_usd: lapis2RangeHigh25dUsd,
    lapis2_overshoot_usd: lapis2OvershootUsd,
    range_gap_above_peak1_pct: rangeGapAbovePk1Pct,
    chain_sweep_high_prob: chainSweepHighProb,
  };
}

// ============================================================================
// MULTI-TIMEFRAME 30m / 1H / 2H SWING MICROSCOPE SUITE (Pelajaran #18 — v1.28.0)
// Validated across 181,152 15m Spot+Perp bars (2022–2026, IS vs OOS, Net 12 bps):
//   1. Sniper Macro Swing Long (2H Primary: ALL WR 61.3%, PF 3.43, OOS WR 68.8% PF 3.70; 1H Runner-Up: PF 2.09 / OOS PF 2.11)
//   2. Early 1H Bear-Trap Reclaim (+1–3h ahead of 4H Close: ALL WR 75.0%, PF 2.62, IS PF 6.24, OOS PF 1.74)
//   3. Intra-4H Supertrend Pierce Anti-Fakeout Shield (36.2% snap back before 4H close, 49.4% bounce +2% first; 15m Short OOS PF 0.79)
//   4. Bear-Regime 30m/1H Orderflow Climax Shock & 2H Supertrend Early Danger Exit (Beat 4H 76.5%–84.2%, OOS PF 9.20–39.03; OFF in Bull!)
// ============================================================================
export function evaluateSwingMicroscope(micro, eng = null, bars4h = null) {
  const raw4h = (Array.isArray(micro?.bin_4h_bars) && micro.bin_4h_bars.length >= 45)
    ? micro.bin_4h_bars
    : (Array.isArray(bars4h) ? bars4h : []);
  const raw1h = (Array.isArray(micro?.bin_1h_bars) && micro.bin_1h_bars.length >= 6)
    ? micro.bin_1h_bars
    : (Array.isArray(micro?.closed_1h_bars) ? micro.closed_1h_bars : []);
  const raw30m = Array.isArray(micro?.bin_30m_bars) ? micro.bin_30m_bars : [];

  const inactive = {
    active: false,
    triggered: false,
    tier: 'INACTIVE',
    primary_timeframe: null,
    regime_mode: 'UNKNOWN',
    sniper_macro_long: { active: false, triggered: false, tier: 'INACTIVE' },
    early_1h_bear_trap: { active: false, triggered: false, tier: 'INACTIVE' },
    intra_4h_st_shield: { active: false, tier: 'INACTIVE' },
    bear_early_exit_alarm: { active: false, triggered: false, tier: 'INACTIVE' },
  };
  if (raw4h.length < 45) return inactive;

  const n4 = raw4h.length;
  const last4 = raw4h[n4 - 1];
  const last1 = raw1h.length ? raw1h[raw1h.length - 1] : (micro?.bin_closed_1h_bar || null);
  const last30 = raw30m.length ? raw30m[raw30m.length - 1] : null;
  const livePx = Number(micro?.live_spot_usd ?? last1?.c ?? eng?.price_usd ?? last4?.c ?? 0);
  if (!(livePx > 0)) return inactive;

  const cbPrem = micro?.cb_prem_closed_1h_bps ?? micro?.cb_prem_bps ?? null;
  const cbImp72 = micro?.cb_prem_improve72h_bps ?? micro?.cb_prem_improve24h_bps ?? 0;
  const fb = micro?.funding_breadth || summarizeMultiVenueFunding(micro || {});
  const fund8h = fb.median_pct ?? micro?.okx_funding_8h_pct ?? micro?.hl_funding_8h_pct ?? 0.005;
  const fundMin = fb.min_pct ?? micro?.tf_bottom_8h?.fund_min32h_8h_pct ?? fund8h;

  // 1. Causal 4H Indicators (EMA20, EMA50D=300, EMA200D=1200, Supertrend(10,3), RSI14, SpotDelta Z)
  const closes4 = raw4h.map(b => +b.c);
  const e20_4 = ema(closes4, 20);
  const e300_4 = n4 >= 310 ? ema(closes4, 300) : null;
  const e1200_4 = n4 >= 320 ? ema(closes4, Math.min(1200, n4)) : null;
  const ema200dUsd = Number(micro?.ema200d_usd ?? (e1200_4 ? e1200_4[n4 - 1] : 0));
  const ema50dUsd = Number(micro?.ema50d_usd ?? (e300_4 ? e300_4[n4 - 1] : 0));

  let isBullMacro = false;
  if (typeof micro?.is_bull_regime === 'boolean') isBullMacro = micro.is_bull_regime;
  else if (typeof micro?.is_bear_regime === 'boolean') isBullMacro = !micro.is_bear_regime;
  else if (ema200dUsd > 0) isBullMacro = (ema50dUsd > ema200dUsd) || (livePx >= ema200dUsd);
  else isBullMacro = eng?.htf_4h_anchor?.e1b_long_only_status === 'LONG_100';

  const isBearElastic = !isBullMacro && (
    micro?.is_bear_elastic === true ||
    (ema200dUsd > 0 && livePx <= ema200dUsd * 0.82)
  );

  const st4 = supertrend(raw4h, 10, 3.0);
  const rsi4 = Array(n4).fill(50);
  {
    let ag = 0, al = 0;
    for (let i = 1; i < n4; i++) {
      const ch = closes4[i] - closes4[i - 1], g = ch > 0 ? ch : 0, l = ch < 0 ? -ch : 0;
      if (i <= 14) {
        ag += g / 14; al += l / 14;
        if (i === 14) rsi4[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
      } else {
        ag = (ag * 13 + g) / 14; al = (al * 13 + l) / 14;
        rsi4[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
      }
    }
  }
  const zDelta4 = Array(n4).fill(0);
  for (let i = 18; i < n4; i++) {
    const w = Math.min(180, i);
    let s = 0, q = 0, cnt = 0;
    for (let j = i - w + 1; j <= i; j++) {
      const d = Number(raw4h[j].delta ?? 0);
      s += d; cnt++;
    }
    const m = cnt ? s / cnt : 0;
    for (let j = i - w + 1; j <= i; j++) {
      const d = Number(raw4h[j].delta ?? 0);
      q += (d - m) ** 2;
    }
    const sd = Math.sqrt(q / Math.max(1, cnt)) || 1;
    zDelta4[i] = ((Number(raw4h[i].delta ?? 0)) - m) / sd;
  }

  // Helper: aggregate exact closed 2H bars from closed 1H bars (even UTC 2-hour boundaries)
  const bars2h = [];
  if (raw1h.length >= 4) {
    const bMap = new Map();
    for (const b of raw1h) {
      if (!b || !isFinite(+b.t)) continue;
      const bTs = Math.floor(+b.t / 7200000) * 7200000;
      let g = bMap.get(bTs);
      if (!g) {
        g = { t: bTs, closeTs: bTs + 7200000, o: +b.o, h: +b.h, l: +b.l, c: +b.c, v: +(b.v ?? 0), delta: +(b.delta ?? 0), count: 1 };
        bMap.set(bTs, g);
      } else {
        if (+b.h > g.h) g.h = +b.h;
        if (+b.l < g.l) g.l = +b.l;
        g.c = +b.c;
        g.v += +(b.v ?? 0);
        g.delta += +(b.delta ?? 0);
        g.count++;
      }
    }
    for (const g of [...bMap.values()].sort((a, b) => a.t - b.t)) {
      if (g.count === 2) bars2h.push(g);
    }
  }

  const computeFlowStats = (arr, winBase) => {
    if (!arr.length) return null;
    const cArr = arr.map(x => +x.c);
    const e12 = ema(cArr, 12);
    const e20 = ema(cArr, 20);
    const st = arr.length >= 12 ? supertrend(arr, 10, 3.0) : null;
    const idx = arr.length - 1;
    const cur = arr[idx];
    const w = Math.min(idx, winBase * 3);
    let sdZ = 0, volRatio = 1;
    if (w >= Math.min(8, winBase)) {
      let sD = 0, sD2 = 0, sV = 0;
      for (let j = idx - w; j < idx; j++) {
        const d = +(arr[j].delta ?? 0), v = +(arr[j].v ?? 0);
        sD += d; sD2 += d * d; sV += v;
      }
      const mD = sD / w;
      const stdD = Math.sqrt(Math.max(1, sD2 / w - mD * mD));
      sdZ = (+(cur.delta ?? 0) - mD) / stdD;
      const avgV = sV / w;
      volRatio = avgV > 0 ? (+(cur.v ?? 0) / avgV) : 1;
    }
    return {
      cur,
      prev1: idx >= 1 ? arr[idx - 1] : null,
      prev2: idx >= 2 ? arr[idx - 2] : null,
      ema12: e12[idx],
      ema20: e20[idx],
      stDir: st ? (st.dir[idx] > 0 ? 'UP' : 'DOWN') : null,
      prevStDir: (st && idx >= 1) ? (st.dir[idx - 1] > 0 ? 'UP' : 'DOWN') : null,
      stLine: st ? st.line[idx] : null,
      sdZ: +sdZ.toFixed(2),
      volRatio: +volRatio.toFixed(2),
    };
  };

  const st30m = computeFlowStats(raw30m, 48);
  const st1h = computeFlowStats(raw1h, 24);
  const st2h = computeFlowStats(bars2h, 12);

  // --------------------------------------------------------------------------
  // MODULE 1: 2H / 1H SNIPER MACRO SWING LONG (Trigger #29)
  // --------------------------------------------------------------------------
  let sniperMacroLong = { active: false, triggered: false, tier: 'INACTIVE' };
  if (n4 >= 126 && (st2h || st1h)) {
    let hi21 = -Infinity, lo21 = Infinity, hi7 = -Infinity, lo7 = Infinity, lo7Idx = n4 - 1;
    for (let j = n4 - 126; j < n4; j++) {
      if (+raw4h[j].h > hi21) hi21 = +raw4h[j].h;
      if (+raw4h[j].l < lo21) lo21 = +raw4h[j].l;
      if (j >= n4 - 42) {
        if (+raw4h[j].h > hi7) hi7 = +raw4h[j].h;
        if (+raw4h[j].l <= lo7) { lo7 = +raw4h[j].l; lo7Idx = j; }
      }
    }
    const refPx = st1h?.cur?.c ?? livePx;
    const trueLo7 = Math.min(lo7, st1h?.prev1?.l ?? Infinity, st1h?.prev2?.l ?? Infinity);
    const lowDd21Pct = +(((trueLo7 / hi21) - 1) * 100).toFixed(2);
    const pos21Pct = hi21 > lo21 ? +(((refPx - lo21) / (hi21 - lo21)) * 100).toFixed(1) : 50;
    const bounceLo7Pct = +(((refPx / trueLo7) - 1) * 100).toFixed(2);
    const ageLo7Bars = (n4 - 1) - lo7Idx;

    let minZ4_5d = 10, minRsi4_5d = 100;
    for (let j = Math.max(0, n4 - 30); j < n4; j++) {
      if (zDelta4[j] < minZ4_5d) minZ4_5d = zDelta4[j];
      if (rsi4[j] < minRsi4_5d) minRsi4_5d = rsi4[j];
    }
    const hadCap = (minZ4_5d <= -2.0 && minRsi4_5d <= 29.0) || (fundMin != null && fundMin <= -0.0020);
    const inValue = lowDd21Pct <= -10.5 && pos21Pct <= 35 && ageLo7Bars >= 2 && bounceLo7Pct >= 1.0 && bounceLo7Pct <= 7.5;
    const regimeAllowed = isBullMacro || isBearElastic;

    if (inValue && hadCap) {
      if (!regimeAllowed) {
        sniperMacroLong = {
          active: true,
          triggered: false,
          tier: 'BLOCKED_BEAR_NO_MANS_LAND',
          low_dd_21d_pct: lowDd21Pct,
          pos_21d_pct: pos21Pct,
        };
      } else {
        const latest1hCloseMs = last1 ? (+last1.t + 3600000) : null;
        const is2hAligned = Boolean(st2h && (!latest1hCloseMs || st2h.cur.closeTs === latest1hCloseMs));
        const checkTfSniper = (tfStat, tfLbl) => {
          if (!tfStat || !tfStat.prev1 || !tfStat.prev2) return null;
          const b = tfStat.cur;
          const hlOk = +b.l > Math.min(+tfStat.prev1.l, +tfStat.prev2.l) && +b.l > trueLo7 * 1.002;
          const greenEma = +b.c > +b.o && +b.c > tfStat.ema12;
          const spotOk = +(b.delta ?? 0) > 0 && (+(b.delta ?? 0) + +(tfStat.prev1.delta ?? 0)) > 0;
          if (!(hlOk && greenEma && spotOk)) return null;
          return { tfLbl, entry: +b.c, spotBtc: Math.round(+(b.delta ?? 0)) };
        };
        const hit2h = is2hAligned ? checkTfSniper(st2h, '2H') : null;
        const hit1h = !hit2h ? checkTfSniper(st1h, '1H') : null;
        const hit = hit2h || hit1h;
        const cbOk = cbPrem == null || cbPrem >= -1.0 || cbImp72 >= 5.0;
        const fundOk = fund8h == null || fund8h <= 0.0045;

        if (hit && cbOk && fundOk) {
          const slUsd = Math.round(Math.max(trueLo7 * 0.992, hit.entry * 0.925));
          const riskPct = +(((hit.entry - slUsd) / hit.entry) * 100).toFixed(2);
          const lapis1Usd = Math.round(isBullMacro ? Math.max(hit.entry * 1.07, hi7) : hit.entry * 1.085);
          const lapis2Usd = Math.round(hi21);
          sniperMacroLong = {
            active: true,
            triggered: true,
            tier: hit.tfLbl === '2H' ? 'CONFIRMED_2H_SNIPER_SWING_LONG' : 'CONFIRMED_1H_EARLY_SWING_LONG',
            trigger_tf: hit.tfLbl,
            entry_usd: Math.round(hit.entry),
            stop_loss_usd: slUsd,
            risk_pct: riskPct,
            lapis1_usd: lapis1Usd,
            lapis2_usd: lapis2Usd,
            spot_delta_btc: hit.spotBtc,
            cb_prem_bps: cbPrem,
            low_dd_21d_pct: lowDd21Pct,
            pos_21d_pct: pos21Pct,
            swing_low_7d_usd: Math.round(trueLo7),
          };
        } else if (hit && !cbOk) {
          sniperMacroLong = {
            active: true,
            triggered: false,
            tier: 'BLOCKED_US_COINBASE_DUMPING',
            trigger_tf: hit.tfLbl,
            entry_usd: Math.round(hit.entry),
            cb_prem_bps: cbPrem,
            low_dd_21d_pct: lowDd21Pct,
          };
        } else {
          sniperMacroLong = {
            active: true,
            triggered: false,
            tier: 'WATCH_VALUE_ZONE_WAIT_2H_RECLAIM',
            low_dd_21d_pct: lowDd21Pct,
            pos_21d_pct: pos21Pct,
            swing_low_7d_usd: Math.round(trueLo7),
          };
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // MODULE 2: 1H EARLY BEAR-TRAP RECLAIM (Trigger #30 — +1–3h ahead of 4H Close)
  // --------------------------------------------------------------------------
  let early1hBearTrap = { active: false, triggered: false, tier: 'INACTIVE' };
  if (!isBullMacro && n4 >= 45 && last1) {
    const close1hMs = +last1.t + 3600000;
    const isExact4hBoundary = (close1hMs % (4 * 3600000)) === 0;
    // Scan last 6 closed 4H bars for a shallow (< 2.0%) support/4H-ST breakdown that hasn't already reclaimed on a closed 4H bar
    for (let bIdx = n4 - 1; bIdx >= Math.max(42, n4 - 6); bIdx--) {
      const brk4 = raw4h[bIdx], prev4 = raw4h[bIdx - 1];
      let brokenFloor = null, brokenType = null;
      if (st4.dir[bIdx - 1] > 0 && st4.dir[bIdx] < 0) {
        brokenFloor = st4.line[bIdx - 1];
        brokenType = '4H_SUPERTREND';
      } else {
        let minCl = Infinity, minLo25 = Infinity;
        for (let j = Math.max(0, bIdx - 150); j < bIdx; j++) if (+raw4h[j].l < minLo25) minLo25 = +raw4h[j].l;
        for (let j = Math.max(0, bIdx - 36); j <= bIdx - 3; j++) if (+raw4h[j].c < minCl) minCl = +raw4h[j].c;
        if (+prev4.c > minCl * 1.002 && +brk4.c < minCl && minCl > minLo25 * 1.015) {
          brokenFloor = minCl;
          brokenType = '4H_SUPPORT_SHELF';
        }
      }
      if (!brokenFloor) continue;
      const depthPct = ((brokenFloor - (+brk4.c)) / brokenFloor) * 100;
      if (depthPct < 0.03 || depthPct > 2.00) continue;

      let trapLow = +brk4.l, already4hReclaimed = false;
      for (let k = bIdx + 1; k < n4; k++) {
        if (+raw4h[k].l < trapLow) trapLow = +raw4h[k].l;
        if (+raw4h[k].c > brokenFloor * 1.002 && +raw4h[k].c > e20_4[k]) already4hReclaimed = true;
      }
      if (already4hReclaimed) break;
      // Include recent 1H lows after brk4 close
      const brkCloseMs = +brk4.t + 14400000;
      for (const hBar of raw1h.slice(-24)) {
        if (+hBar.t >= brkCloseMs && +hBar.l < trapLow) trapLow = +hBar.l;
      }
      if (((brokenFloor - trapLow) / brokenFloor) * 100 > 2.60) continue;

      const refEma4h = e20_4[n4 - 1];
      if (!isExact4hBoundary && +last1.t >= brkCloseMs && +last1.c > brokenFloor * 1.002 && +last1.c > refEma4h && +last1.c > +last1.o) {
        const last4h1Bars = raw1h.slice(-4);
        const spot4hRoll = last4h1Bars.length >= 2
          ? Math.round(last4h1Bars.reduce((s, x) => s + (+(x.delta ?? 0)), 0))
          : Math.round(+(micro?.bin_spot_delta_4h_live_btc ?? last1.delta ?? 0));
        const spot1hBtc = Math.round(+(last1.delta ?? 0));
        let peak1 = 0, hi25d = 0;
        for (let j = Math.max(0, bIdx - 42); j < bIdx; j++) if (+raw4h[j].h > peak1) peak1 = +raw4h[j].h;
        for (let j = Math.max(0, bIdx - 150); j < bIdx; j++) if (+raw4h[j].h > hi25d) hi25d = +raw4h[j].h;
        const slUsd = Math.round(trapLow * 0.997);
        if (spot1hBtc > 0 && spot4hRoll > 0 && (fund8h == null || fund8h <= 0.008)) {
          early1hBearTrap = {
            active: true,
            triggered: true,
            tier: 'CONFIRMED_EARLY_1H_BEAR_TRAP',
            broken_type: brokenType,
            broken_support_usd: Math.round(brokenFloor),
            trap_low_usd: Math.round(trapLow),
            entry_1h_usd: Math.round(+last1.c),
            ema20_4h_usd: Math.round(refEma4h),
            spot_delta_1h_btc: spot1hBtc,
            spot_delta_4h_btc: spot4hRoll,
            stop_loss_usd: slUsd,
            lapis1_peak1_usd: Math.round(peak1),
            lapis2_range_high_25d_usd: Math.round(Math.max(peak1, hi25d)),
          };
        } else if (spot1hBtc <= 0 || spot4hRoll <= 0) {
          early1hBearTrap = {
            active: true,
            triggered: false,
            tier: 'BLOCKED_HOLLOW_1H_NO_SPOT',
            broken_support_usd: Math.round(brokenFloor),
            entry_1h_usd: Math.round(+last1.c),
            spot_delta_1h_btc: spot1hBtc,
          };
        }
      }
      break;
    }
  }

  // --------------------------------------------------------------------------
  // MODULE 3: INTRA-4H SUPERTREND PIERCE ANTI-FAKEOUT SHIELD (Mitos #18)
  // --------------------------------------------------------------------------
  let intra4hStShield = { active: false, tier: 'INACTIVE' };
  {
    const st4Dir = eng?.htf_4h_anchor?.supertrend_dir ?? (st4.dir[n4 - 1] > 0 ? 'UP' : 'DOWN');
    const st4Line = Number(eng?.htf_4h_anchor?.supertrend_line_usd ?? st4.line[n4 - 1] ?? 0);
    const close1hMs = last1 ? (+last1.t + 3600000) : null;
    const isExact4hClose = close1hMs ? ((close1hMs % (4 * 3600000)) === 0) : false;
    const minProbePx = Math.min(
      livePx,
      last1?.c ?? Infinity,
      last30?.c ?? Infinity
    );
    if (st4Dir === 'UP' && st4Line > 0 && minProbePx < st4Line * 0.9995 && !isExact4hClose) {
      const piercePct = +(((st4Line - minProbePx) / st4Line) * 100).toFixed(2);
      const minsLeft = close1hMs
        ? Math.max(0, Math.round(((Math.ceil(close1hMs / (4 * 3600000)) * (4 * 3600000)) - close1hMs) / 60000))
        : null;
      intra4hStShield = {
        active: true,
        tier: 'INTRA_4H_ST_PIERCE_WAIT_4H_CLOSE',
        st4_line_usd: Math.round(st4Line),
        probe_price_usd: Math.round(minProbePx),
        pierce_pct: piercePct,
        mins_to_4h_close: minsLeft,
        historical_snapback_pct: 36.2,
        historical_bounce_2pct_first_pct: 49.4,
      };
    }
  }

  // --------------------------------------------------------------------------
  // MODULE 4: BEAR-REGIME 30m/1H ORDERFLOW SHOCK & 2H ST EARLY DANGER EXIT (Trigger #31)
  // --------------------------------------------------------------------------
  let bearEarlyExit = isBullMacro
    ? { active: false, triggered: false, tier: 'BULL_REGIME_HOLD_4H_ST' }
    : { active: false, triggered: false, tier: 'INACTIVE' };

  if (!isBullMacro && n4 >= 84 && (st30m || st1h || st2h)) {
    let hi7 = -Infinity, lo7 = Infinity, hi14 = -Infinity, lo14 = Infinity;
    for (let j = n4 - 84; j < n4; j++) {
      if (+raw4h[j].h > hi14) hi14 = +raw4h[j].h;
      if (+raw4h[j].l < lo14) lo14 = +raw4h[j].l;
      if (j >= n4 - 42) {
        if (+raw4h[j].h > hi7) hi7 = +raw4h[j].h;
        if (+raw4h[j].l < lo7) lo7 = +raw4h[j].l;
      }
    }
    for (const hb of raw1h.slice(-12)) {
      if (+hb.h > hi7) hi7 = +hb.h;
      if (+hb.l < lo7) lo7 = +hb.l;
      if (+hb.h > hi14) hi14 = +hb.h;
      if (+hb.l < lo14) lo14 = +hb.l;
    }
    const pos14Pct = hi14 > lo14 ? ((livePx - lo14) / (hi14 - lo14)) * 100 : 50;
    const rallyFromLo7Pct = lo7 > 0 ? +(((hi7 - lo7) / lo7) * 100).toFixed(2) : 0;
    const curAboveLo7Pct = lo7 > 0 ? +(((livePx - lo7) / lo7) * 100).toFixed(2) : 0;
    const curBelowHi7Pct = hi7 > 0 ? +(((hi7 - livePx) / hi7) * 100).toFixed(2) : 0;
    const latest1hCloseMs = last1 ? (+last1.t + 3600000) : null;
    const is2hAligned = Boolean(st2h && (!latest1hCloseMs || st2h.cur.closeTs === latest1hCloseMs));

    // Path A: Protect Open Bear Swing LONG (after >= +3.5% rally & still holding >= +2.0% above lo7)
    if (rallyFromLo7Pct >= 3.5 && curAboveLo7Pct >= 2.0 && pos14Pct >= 45) {
      const checkDumpShock = (sObj, tfLbl, beatPct, oosPf) => {
        if (!sObj) return null;
        const b = sObj.cur;
        if (+b.c < +b.o && +b.c < sObj.ema20 && sObj.sdZ <= -2.0 && sObj.volRatio >= 1.8 && cbPrem != null && cbPrem <= -2.0) {
          return {
            tfLbl,
            beatPct,
            oosPf,
            reason: `Ledakan Buangan Paus Spot ${tfLbl} (${sObj.sdZ}σ, Vol ${sObj.volRatio}x) + Patah EMA20`,
            closeUsd: Math.round(+b.c),
            spotBtc: Math.round(+(b.delta ?? 0)),
            sdZ: sObj.sdZ,
          };
        }
        return null;
      };
      const shock30 = checkDumpShock(st30m, '30m', 76.5, 9.20);
      const shock1h = !shock30 ? checkDumpShock(st1h, '1H', 83.3, 9.77) : null;
      const flip2h = (!shock30 && !shock1h && is2hAligned && curAboveLo7Pct >= 3.5 && st2h.prevStDir === 'UP' && st2h.stDir === 'DOWN' && (cbPrem == null || cbPrem <= -1.5))
        ? {
            tfLbl: '2H',
            beatPct: 84.2,
            oosPf: 39.03,
            reason: '2H Supertrend(10,3) Patah TURUN di Pucuk Pantulan Bear',
            closeUsd: Math.round(+st2h.cur.c),
            spotBtc: Math.round(+(st2h.cur.delta ?? 0)),
            sdZ: st2h.sdZ,
          }
        : null;
      const hit = shock1h || shock30 || flip2h;
      if (hit) {
        bearEarlyExit = {
          active: true,
          triggered: true,
          tier: 'DANGER_EXIT_BEAR_SWING_LONG',
          protect_side: 'PROTECT_SWING_LONG',
          trigger_tf: hit.tfLbl,
          reason_label: hit.reason,
          trigger_close_usd: hit.closeUsd,
          spot_delta_btc: hit.spotBtc,
          spot_delta_z: hit.sdZ,
          cb_prem_bps: cbPrem,
          ref_extreme_usd: Math.round(lo7),
          peak_extreme_usd: Math.round(hi7),
          move_from_extreme_pct: rallyFromLo7Pct,
          historical_beat_4h_pct: hit.beatPct,
          oos_pf: hit.oosPf,
          lapis1_retrace_usd: Math.round(hi7 - 0.50 * (hi7 - lo7)),
          lapis2_retrace_usd: Math.round(lo7),
        };
      }
    }

    // Path B: Protect Open Bear Swing SHORT (after >= -3.5% drop from hi7 & still >= -2.0% below hi7)
    if (!bearEarlyExit.triggered && curBelowHi7Pct >= 2.0 && ((hi7 - lo7) / hi7) * 100 >= 3.5 && pos14Pct <= 55) {
      const dropPct = +(((hi7 - lo7) / hi7) * 100).toFixed(2);
      const checkBuyShock = (sObj, tfLbl, beatPct, oosPf) => {
        if (!sObj) return null;
        const b = sObj.cur;
        if (+b.c > +b.o && +b.c > sObj.ema20 && sObj.sdZ >= 2.0 && sObj.volRatio >= 1.8 && cbPrem != null && cbPrem >= 0.0) {
          return {
            tfLbl,
            beatPct,
            oosPf,
            reason: `Ledakan Borongan Paus Spot ${tfLbl} (+${sObj.sdZ}σ, Vol ${sObj.volRatio}x) + Coinbase AS Hijau`,
            closeUsd: Math.round(+b.c),
            spotBtc: Math.round(+(b.delta ?? 0)),
            sdZ: sObj.sdZ,
          };
        }
        return null;
      };
      const shock30 = checkBuyShock(st30m, '30m', 76.5, 9.20);
      const shock1h = !shock30 ? checkBuyShock(st1h, '1H', 83.3, 9.77) : null;
      const flip2h = (!shock30 && !shock1h && is2hAligned && pos14Pct <= 32 && st2h.prevStDir === 'DOWN' && st2h.stDir === 'UP' && +(st2h.cur.delta ?? 0) > 0 && cbPrem != null && cbPrem >= 0.0)
        ? {
            tfLbl: '2H',
            beatPct: 84.2,
            oosPf: 39.03,
            reason: '2H Supertrend(10,3) Berbalik NAIK di Lantai Bawah + Spot & AS Beli',
            closeUsd: Math.round(+st2h.cur.c),
            spotBtc: Math.round(+(st2h.cur.delta ?? 0)),
            sdZ: st2h.sdZ,
          }
        : null;
      const hit = shock1h || shock30 || flip2h;
      if (hit) {
        bearEarlyExit = {
          active: true,
          triggered: true,
          tier: 'DANGER_EXIT_BEAR_SWING_SHORT',
          protect_side: 'PROTECT_SWING_SHORT',
          trigger_tf: hit.tfLbl,
          reason_label: hit.reason,
          trigger_close_usd: hit.closeUsd,
          spot_delta_btc: hit.spotBtc,
          spot_delta_z: hit.sdZ,
          cb_prem_bps: cbPrem,
          ref_extreme_usd: Math.round(hi7),
          trough_extreme_usd: Math.round(lo7),
          move_from_extreme_pct: dropPct,
          historical_beat_4h_pct: hit.beatPct,
          oos_pf: hit.oosPf,
          lapis1_retrace_usd: Math.round(lo7 + 0.50 * (hi7 - lo7)),
          lapis2_retrace_usd: Math.round(hi7),
        };
      }
    }
  }

  // Unified summary priority across the 4 Microscope modules
  let tier = 'INACTIVE';
  let active = false;
  let triggered = false;
  let primaryTf = null;

  if (bearEarlyExit.triggered) {
    active = true; triggered = true; tier = bearEarlyExit.tier; primaryTf = bearEarlyExit.trigger_tf;
  } else if (sniperMacroLong.triggered) {
    active = true; triggered = true; tier = sniperMacroLong.tier; primaryTf = sniperMacroLong.trigger_tf;
  } else if (early1hBearTrap.triggered) {
    active = true; triggered = true; tier = early1hBearTrap.tier; primaryTf = '1H';
  } else if (intra4hStShield.active) {
    active = true; triggered = false; tier = intra4hStShield.tier; primaryTf = '4H_GUARD';
  } else if (sniperMacroLong.active) {
    active = true; triggered = false; tier = sniperMacroLong.tier; primaryTf = '2H';
  } else if (early1hBearTrap.active) {
    active = true; triggered = false; tier = early1hBearTrap.tier; primaryTf = '1H';
  }

  return {
    active,
    triggered,
    tier,
    primary_timeframe: primaryTf,
    regime_mode: isBullMacro ? 'BULL_MACRO' : (isBearElastic ? 'BEAR_ELASTIC_DISCOUNT' : 'BEAR_SUB_200D'),
    latest_2h_st_dir: st2h?.stDir ?? null,
    latest_2h_st_line_usd: st2h?.stLine ? Math.round(st2h.stLine) : null,
    spot_delta_30m_z: st30m?.sdZ ?? null,
    spot_delta_1h_z: st1h?.sdZ ?? null,
    sniper_macro_long: sniperMacroLong,
    early_1h_bear_trap: early1hBearTrap,
    intra_4h_st_shield: intra4hStShield,
    bear_early_exit_alarm: bearEarlyExit,
  };
}

// ============================================================================
// PELAJARAN #19 — 15m/30m HIGH-BOUNCE ROCKET IGNITION vs HOLLOW DEAD-CAT RADAR
// (181,152 15m Bars 2022–2026 Causal Walk-Forward, Net 12 bps:
//  - HIGH_BOUNCE_ROCKET_IGNITION: 15m Stay-Short PF 0.67 [OOS 0.63], Long OOS PF 1.30;
//    30m Stay-Short PF 0.69 [OOS 0.62], Long OOS PF 1.30; 1H Dislocation OOS PF 1.84.
//  - HOLLOW_DEAD_CAT_TRAP_LONGS: Long Chase OOS PF 0.32–0.49; Short OOS PF 1.53–2.24.
//  - Bridges early Trapped Late-Shorts [Pelajaran #10] & Trapped Late-Longs [Pelajaran #11])
// ============================================================================
export function evaluateHighBounceRocketRadar(micro, eng = null, bars4h = null) {
  const raw4h = (Array.isArray(micro?.bin_4h_bars) && micro.bin_4h_bars.length >= (Array.isArray(bars4h) ? bars4h.length : 0))
    ? micro.bin_4h_bars
    : (Array.isArray(bars4h) ? bars4h : []);
  const raw1h = Array.isArray(micro?.bin_1h_bars) ? micro.bin_1h_bars : [];
  const raw30m = Array.isArray(micro?.bin_30m_bars) ? micro.bin_30m_bars : [];
  const raw15m = Array.isArray(micro?.bin_15m_bars) ? micro.bin_15m_bars : [];

  const n4 = raw4h.length, n1 = raw1h.length, n30 = raw30m.length, n15 = raw15m.length;
  const trappedShorts = evaluateTrappedLateShorts(micro, eng, bars4h);
  const trappedLongs = evaluateTrappedLateLongs(micro, eng, bars4h);

  const calcTfStat = (arr, winBase) => {
    if (!Array.isArray(arr) || arr.length < 5) return null;
    const cArr = arr.map(x => +x.c);
    const e20 = ema(cArr, 20);
    const idx = arr.length - 1;
    const cur = arr[idx];
    const calcZAt = (k) => {
      const w = Math.min(k, winBase * 3);
      if (w < Math.min(6, winBase)) return 0;
      let sD = 0, sD2 = 0;
      for (let j = k - w; j < k; j++) {
        const d = +(arr[j].delta ?? 0);
        sD += d; sD2 += d * d;
      }
      const mD = sD / w;
      const stdD = Math.sqrt(Math.max(1, sD2 / w - mD * mD));
      return (+(arr[k].delta ?? 0) - mD) / stdD;
    };
    return {
      cur,
      prev1: idx >= 1 ? arr[idx - 1] : null,
      ema20: e20[idx],
      sdZ: +calcZAt(idx).toFixed(2),
      prevSdZ: idx >= 1 ? +calcZAt(idx - 1).toFixed(2) : 0,
    };
  };

  const st30 = calcTfStat(raw30m, 48);
  const st15 = calcTfStat(raw15m, 96);

  let ema20_4h = null, ema50_4h = null, ema1200_4h = null;
  if (n4 >= 20) {
    const c4 = raw4h.map(x => +x.c);
    ema20_4h = ema(c4, 20)[n4 - 1];
    if (n4 >= 50) ema50_4h = ema(c4, 50)[n4 - 1];
    if (n4 >= 300) ema1200_4h = ema(c4, 1200)[n4 - 1];
  }

  const refClose = (n15 > 0 ? +raw15m[n15 - 1].c : null)
    ?? (n30 > 0 ? +raw30m[n30 - 1].c : null)
    ?? (n1 > 0 ? +raw1h[n1 - 1].c : null)
    ?? micro?.live_spot_usd
    ?? eng?.price_usd
    ?? (n4 > 0 ? +raw4h[n4 - 1].c : null);

  if (!refClose || !isFinite(refClose)) {
    return { active: false, triggered: false, tier: 'INACTIVE' };
  }

  const bearFromEng = Boolean(micro?.is_bear_regime)
    || eng?.htf_4h_anchor?.regime_4h === 'BEAR'
    || eng?.htf_4h_anchor?.supertrend_dir === 'DOWN';
  const last4c = n4 > 0 ? +raw4h[n4 - 1].c : refClose;
  const bearFrom4h = (ema1200_4h != null && last4c < ema1200_4h)
    || (ema50_4h != null && ema20_4h != null && last4c < ema50_4h && last4c < ema20_4h)
    || (ema20_4h != null && refClose < ema20_4h * 0.99);
  const inDowntrend = micro?.is_bull_regime === true ? false : Boolean(bearFromEng || bearFrom4h);

  // Compute 72H high, 12H low, 12H high, 6H bounce high, and prior 2–14D floor
  let hi72 = -Infinity, hi12 = -Infinity, lo12 = Infinity, hi6 = -Infinity, priorFloor2to14d = Infinity;
  for (const b of raw4h.slice(-18)) if (+b.h > hi72) hi72 = +b.h;
  for (const b of raw1h.slice(-72)) if (+b.h > hi72) hi72 = +b.h;
  for (const b of raw30m.slice(-144)) if (+b.h > hi72) hi72 = +b.h;
  for (const b of raw15m.slice(-288)) if (+b.h > hi72) hi72 = +b.h;

  if (n15 >= 8) {
    for (const b of raw15m.slice(-48)) {
      if (+b.l < lo12) lo12 = +b.l;
      if (+b.h > hi12) hi12 = +b.h;
    }
    for (const b of raw15m.slice(-24)) if (+b.h > hi6) hi6 = +b.h;
  }
  if (n30 >= 4) {
    for (const b of raw30m.slice(-24)) {
      if (+b.l < lo12) lo12 = +b.l;
      if (+b.h > hi12) hi12 = +b.h;
    }
    for (const b of raw30m.slice(-12)) if (+b.h > hi6) hi6 = +b.h;
  }
  if (!isFinite(lo12) && n1 >= 2) {
    for (const b of raw1h.slice(-12)) {
      if (+b.l < lo12) lo12 = +b.l;
      if (+b.h > hi12) hi12 = +b.h;
    }
    for (const b of raw1h.slice(-6)) if (+b.h > hi6) hi6 = +b.h;
  }
  if (!isFinite(lo12) && n4 >= 1) {
    for (const b of raw4h.slice(-3)) {
      if (+b.l < lo12) lo12 = +b.l;
      if (+b.h > hi12) hi12 = +b.h;
    }
    hi6 = hi12;
  }
  if (!isFinite(hi6)) hi6 = Math.max(refClose, isFinite(lo12) ? lo12 : refClose);
  if (!isFinite(hi72) || hi72 <= 0) hi72 = Math.max(hi12, refClose);
  if (n4 >= 15) {
    for (let j = Math.max(0, n4 - 84); j <= n4 - 12; j++) {
      if (+raw4h[j].l < priorFloor2to14d) priorFloor2to14d = +raw4h[j].l;
    }
  }

  // 3H scale-invariant Spot flow (Pelajaran #19: SpotΔ 3H / Vol 3H)
  let spotDelta3h = 0, vol3h = 0;
  if (n15 >= 12) {
    for (const b of raw15m.slice(-12)) { spotDelta3h += +(b.delta ?? 0); vol3h += +(b.v ?? 0); }
  } else if (n30 >= 6) {
    for (const b of raw30m.slice(-6)) { spotDelta3h += +(b.delta ?? 0); vol3h += +(b.v ?? 0); }
  } else if (n1 >= 3) {
    for (const b of raw1h.slice(-3)) { spotDelta3h += +(b.delta ?? 0); vol3h += +(b.v ?? 0); }
  }
  const spotDelta3hBtc = Math.round(spotDelta3h);
  const spotShare3hPct = vol3h > 0 ? +((spotDelta3h / vol3h) * 100).toFixed(2) : 0;

  const zCandidatesUp = [st30?.sdZ, st30?.prevSdZ, st15?.sdZ, st15?.prevSdZ].filter(x => x != null && isFinite(x));
  const maxSpotZ = zCandidatesUp.length ? Math.max(...zCandidatesUp) : 0;
  const minSpotZ = zCandidatesUp.length ? Math.min(...zCandidatesUp) : 0;

  const cbPrem = micro?.cb_prem_bps ?? micro?.cb_prem_closed_1h_bps ?? null;
  const cbImp24 = micro?.cb_prem_improve24h_bps ?? 0;
  const hlPremBps = micro?.hl_prem_bps ?? null;
  const funds = [
    micro?.deribit_funding_8h_pct,
    micro?.okx_funding_8h_pct,
    micro?.binance_funding_8h_pct,
    micro?.bybit_funding_8h_pct,
    micro?.hl_funding_8h_pct,
    micro?.funding_breadth?.median_funding_8h_pct,
    micro?.funding_breadth?.median_pct,
  ].filter(v => typeof v === 'number' && isFinite(v));
  const minFund = funds.length ? Math.min(...funds) : null;
  const maxFund = funds.length ? Math.max(...funds) : null;

  const drop72Pct = (isFinite(lo12) && hi72 > 0) ? +(((lo12 / hi72) - 1) * 100).toFixed(2) : 0;
  const drop12Pct = (isFinite(lo12) && hi12 > 0) ? +(((lo12 / hi12) - 1) * 100).toFixed(2) : 0;
  const bounceFromLowPct = (isFinite(lo12) && lo12 > 0) ? +(((refClose / lo12) - 1) * 100).toFixed(2) : 0;
  const maxBounce6hPct = (isFinite(lo12) && lo12 > 0) ? +(((hi6 / lo12) - 1) * 100).toFixed(2) : 0;
  const dist4hEma20Pct = (ema20_4h && ema20_4h > 0) ? +(((refClose / ema20_4h) - 1) * 100).toFixed(2) : 0;

  // 3 Fuels + 1 Cash Igniter (Pelajaran #19 Section 2 & 3)
  const fuel1LateShorts = Boolean(trappedShorts?.active)
    || (minFund != null && minFund <= 0.0015)
    || (hlPremBps != null && hlPremBps <= -2.5);
  const fuel2DislocationFlush = (drop12Pct <= -4.5)
    || (ema20_4h != null && (((lo12 / ema20_4h) - 1) * 100) <= -4.5)
    || (micro?.okx_oi_24h_chg_pct != null && micro.okx_oi_24h_chg_pct <= -2.5);
  const fuel3FloorSpring = isFinite(priorFloor2to14d) && isFinite(lo12) && lo12 < priorFloor2to14d && refClose > priorFloor2to14d;
  const fuelCount = [fuel1LateShorts, fuel2DislocationFlush, fuel3FloorSpring].filter(Boolean).length;

  const cashIgniterUp = (spotShare3hPct >= 6.0 || maxSpotZ >= 1.5)
    && (cbPrem != null && (cbPrem >= 0.0 || (cbPrem >= -2.5 && cbImp24 >= 3.5)));

  const hit30Up = Boolean(st30 && +st30.cur.c > +st30.cur.o && +st30.cur.c > st30.ema20 && +(st30.cur.delta ?? 0) > 0);
  const hit15Up = Boolean(st15 && +st15.cur.c > +st15.cur.o && +st15.cur.c > st15.ema20 && +(st15.cur.delta ?? 0) > 0);

  const inRocketWindow = inDowntrend
    && drop72Pct <= -4.0
    && refClose < hi72 * 0.99
    && (
      (bounceFromLowPct >= 1.5 && bounceFromLowPct <= 3.8)
      || (dist4hEma20Pct <= -3.5 && bounceFromLowPct >= 1.0 && bounceFromLowPct <= 3.8)
    );

  if (inRocketWindow && (hit30Up || hit15Up) && cashIgniterUp && (fuel1LateShorts || fuelCount >= 2)) {
    const trigTf = hit30Up ? '30m' : '15m';
    const trigBar = hit30Up ? st30.cur : st15.cur;
    const trigEma = Math.round(hit30Up ? st30.ema20 : st15.ema20);
    const slUsd = Math.round(lo12 * 0.996);
    const baseL1 = (ema20_4h && ema20_4h > +trigBar.c * 1.015) ? ema20_4h : (lo12 * 1.055);
    const lapis1Usd = Math.round(Math.max(+trigBar.c * 1.028, Math.min(hi72 * 0.995, baseL1)));
    const lapis2Usd = Math.round(Math.max(lapis1Usd * 1.022, Math.min(hi72 * 1.005, lo12 * 1.082)));
    return {
      active: true,
      triggered: true,
      tier: 'HIGH_BOUNCE_ROCKET_IGNITION',
      trigger_tf: trigTf,
      short_action: 'PROTECT_SHORT_LOCK_PROFIT_OR_TIGHTEN_SL',
      trigger_close_usd: Math.round(+trigBar.c),
      ema20_trigger_usd: trigEma,
      low_12h_usd: Math.round(lo12),
      high_72h_usd: Math.round(hi72),
      drop_72h_pct: drop72Pct,
      bounce_from_low_pct: bounceFromLowPct,
      spot_delta_3h_btc: spotDelta3hBtc,
      spot_share_3h_pct: spotShare3hPct,
      max_spot_z: maxSpotZ,
      cb_prem_bps: cbPrem,
      cb_improve_24h_bps: cbImp24,
      min_funding_8h_pct: minFund,
      fuel_count: fuelCount,
      fuels: {
        late_shorts: fuel1LateShorts,
        dislocation_flush: fuel2DislocationFlush,
        floor_spring: fuel3FloorSpring,
      },
      trapped_shorts_active: Boolean(trappedShorts?.active),
      stop_loss_usd: slUsd,
      lapis1_usd: lapis1Usd,
      lapis2_domino_usd: lapis2Usd,
    };
  }

  // Hollow Dead-Cat Bounce / Trap-Longs (Pelajaran #19 Section 3B-2)
  const hit30Dn = Boolean(st30 && +st30.cur.c < +st30.cur.o && +(st30.cur.delta ?? 0) < 0);
  const hit15Dn = Boolean(st15 && +st15.cur.c < +st15.cur.o && +(st15.cur.delta ?? 0) < 0);
  const spotSelling3h = spotShare3hPct <= -4.0 || minSpotZ <= -1.3;
  const usSelling = cbPrem != null && cbPrem <= -3.0 && cbImp24 <= 1.0;
  const longsCrowded = Boolean(trappedLongs?.active) || (maxFund != null && maxFund >= 0.0030);
  const inDeadCatWindow = inDowntrend
    && drop72Pct <= -4.0
    && refClose < hi72 * 0.99
    && maxBounce6hPct >= 1.5
    && maxBounce6hPct <= 4.5
    && bounceFromLowPct >= 0.8
    && bounceFromLowPct <= 3.8;

  if (inDeadCatWindow && (hit30Dn || hit15Dn) && spotSelling3h && usSelling && longsCrowded) {
    const trigTf = hit30Dn ? '30m' : '15m';
    const trigBar = hit30Dn ? st30.cur : st15.cur;
    const slUsd = Math.round(hi6 * 1.004);
    const lapis1Usd = Math.round(lo12 * 0.998);
    const lapis2Usd = Math.round(lo12 * 0.972);
    return {
      active: true,
      triggered: true,
      tier: 'HOLLOW_DEAD_CAT_TRAP_LONGS',
      trigger_tf: trigTf,
      short_action: 'HOLD_SHORT_DEAD_CAT_CONFIRMED',
      trigger_close_usd: Math.round(+trigBar.c),
      low_12h_usd: Math.round(lo12),
      high_72h_usd: Math.round(hi72),
      bounce_peak_6h_usd: Math.round(hi6),
      drop_72h_pct: drop72Pct,
      bounce_from_low_pct: bounceFromLowPct,
      spot_delta_3h_btc: spotDelta3hBtc,
      spot_share_3h_pct: spotShare3hPct,
      cb_prem_bps: cbPrem,
      max_funding_8h_pct: maxFund,
      trapped_longs_active: Boolean(trappedLongs?.active),
      stop_loss_usd: slUsd,
      lapis1_usd: lapis1Usd,
      lapis2_domino_usd: lapis2Usd,
    };
  }

  // Early Fuel-Building Watch States (Bridging 15m Live Trapped Shorts / Trapped Longs / Mid-Bounce Window)
  if (trappedShorts?.active) {
    const l1 = trappedShorts.immediate_liq_pocket_usd ?? Math.round(refClose * 1.02);
    const l2 = trappedShorts.collateral_cascade_pocket_usd ?? Math.round(l1 * 1.022);
    return {
      active: true,
      triggered: false,
      tier: 'TRAPPED_SHORTS_FUEL_BUILDING',
      trigger_tf: null,
      short_action: trappedShorts.triggered ? 'EXIT_SHORT_AT_BREAKEVEN' : 'TIGHTEN_SHORT_SL_WATCH_SPOT_IGNITION',
      low_12h_usd: isFinite(lo12) ? Math.round(lo12) : trappedShorts.trough_low_usd,
      bounce_from_low_pct: bounceFromLowPct,
      spot_delta_3h_btc: spotDelta3hBtc,
      spot_share_3h_pct: spotShare3hPct,
      cb_prem_bps: cbPrem,
      trapped_short_vwap_usd: trappedShorts.trapped_short_vwap_usd,
      oi_spike_pct: trappedShorts.oi_spike_14h_pct,
      hrs_underwater: trappedShorts.hrs_above_vwap,
      cash_igniter_ready: cashIgniterUp,
      lapis1_usd: l1,
      lapis2_domino_usd: l2,
    };
  }

  if (trappedLongs?.active && trappedLongs.tier !== 'BULL_SPOT_SUPPORTED_NO_SHORT') {
    const l1 = trappedLongs.immediate_liq_pocket_usd ?? Math.round(refClose * 0.98);
    const l2 = trappedLongs.collateral_cascade_pocket_usd ?? Math.round(l1 * 0.978);
    return {
      active: true,
      triggered: false,
      tier: 'TRAPPED_LONGS_FUEL_BUILDING',
      trigger_tf: null,
      short_action: 'HOLD_SHORT_TRAPPED_LONGS_ABOVE',
      low_12h_usd: isFinite(lo12) ? Math.round(lo12) : null,
      bounce_from_low_pct: bounceFromLowPct,
      spot_delta_3h_btc: spotDelta3hBtc,
      spot_share_3h_pct: spotShare3hPct,
      cb_prem_bps: cbPrem,
      trapped_long_vwap_usd: trappedLongs.trapped_long_vwap_usd,
      oi_spike_pct: trappedLongs.oi_spike_pct,
      hrs_underwater: trappedLongs.hrs_below_vwap,
      lapis1_usd: l1,
      lapis2_domino_usd: l2,
    };
  }

  if (inDowntrend && drop72Pct <= -4.0 && refClose < hi72 * 0.99 && bounceFromLowPct >= 1.2 && bounceFromLowPct <= 3.8) {
    const l1 = Math.round(Math.max(refClose * 1.025, lo12 * 1.055));
    const l2 = Math.round(Math.max(l1 * 1.02, Math.min(hi72, lo12 * 1.082)));
    return {
      active: true,
      triggered: false,
      tier: 'WATCH_BOUNCE_WINDOW_WAIT_CASH_IGNITION',
      trigger_tf: null,
      short_action: 'MONITOR_SPOT_AND_COINBASE_IGNITION',
      low_12h_usd: Math.round(lo12),
      high_72h_usd: Math.round(hi72),
      drop_72h_pct: drop72Pct,
      bounce_from_low_pct: bounceFromLowPct,
      spot_delta_3h_btc: spotDelta3hBtc,
      spot_share_3h_pct: spotShare3hPct,
      cb_prem_bps: cbPrem,
      fuel_count: fuelCount,
      cash_igniter_ready: cashIgniterUp,
      lapis1_usd: l1,
      lapis2_domino_usd: l2,
    };
  }

  return {
    active: false,
    triggered: false,
    tier: 'INACTIVE',
    low_12h_usd: isFinite(lo12) ? Math.round(lo12) : null,
    drop_72h_pct: drop72Pct,
    bounce_from_low_pct: bounceFromLowPct,
    spot_delta_3h_btc: spotDelta3hBtc,
    spot_share_3h_pct: spotShare3hPct,
    cb_prem_bps: cbPrem,
    fuel_count: fuelCount,
  };
}

export function formatLiquidityMicroRadarLines(woFake, w2Sweep, spotBuy = null, srGuard = null, expPin = null, trappedShorts = null, trappedLongs = null, fundBreadth = null, mTopRoll = null, rangePurge = null, shortCap = null, failedBrk = null, microScope = null, bounceRadar = null) {
  const out = [];
  if (bounceRadar?.triggered) {
    if (bounceRadar.tier === 'HIGH_BOUNCE_ROCKET_IGNITION') {
      out.push(
        `<b>🚀🔥 Alarm Pantulan Tinggi ${escHtml(bounceRadar.trigger_tf)} — Bensin Short + Api Tunai Menyala! (Hukum #19 · Stay-Short PF 0,67):</b>`,
        `• Dari dasar 12 jam <b>${fmtUsd(bounceRadar.low_12h_usd)}</b>, harga memantul <b>+${bounceRadar.bounce_from_low_pct}%</b> menembus <b>${escHtml(bounceRadar.trigger_tf)} EMA20</b> di <b>${fmtUsd(bounceRadar.trigger_close_usd)}</b> disertai <b>belanja Spot 3J +${bounceRadar.spot_share_3h_pct}% vol (+${bounceRadar.spot_delta_3h_btc} BTC)</b> &amp; <b>Coinbase AS ${fmtSigned(bounceRadar.cb_prem_bps, ' bps', 1)}</b>!`,
        `• <b>Tindakan &amp; Peta 2-Lapis (SL Long: ${fmtUsd(bounceRadar.stop_loss_usd)}):</b> Segera amankan/kunci profit Short! <b>Lapis 1 (~75% Bensin Saat Ini): ${fmtUsd(bounceRadar.lapis1_usd)}</b> • <b>Lapis 2 Domino (~25% Squeeze Tinggi): ${fmtUsd(bounceRadar.lapis2_domino_usd)}</b>.`
      );
    } else if (bounceRadar.tier === 'HOLLOW_DEAD_CAT_TRAP_LONGS') {
      out.push(
        `<b>💀🩸 Pantulan Kosong Dead-Cat ${escHtml(bounceRadar.trigger_tf)} — Trapped Longs Masuk tapi Spot &amp; AS Jualan! (OOS Short PF 1,53–2,24):</b>`,
        `• Pantulan <b>+${bounceRadar.bounce_from_low_pct}%</b> dari dasar <b>${fmtUsd(bounceRadar.low_12h_usd)}</b> berbalik merah di <b>${fmtUsd(bounceRadar.trigger_close_usd)}</b>: ritel FOMO beli utang tapi <b>Spot 3J jualan (${bounceRadar.spot_share_3h_pct}% vol)</b> &amp; <b>Coinbase AS ${fmtSigned(bounceRadar.cb_prem_bps, ' bps', 1)}</b> (Long Chase OOS PF 0,32–0,49 hancur).`,
        `• <b>Peta Bilasan Turun 2-Lapis (SL: ${fmtUsd(bounceRadar.stop_loss_usd)}):</b> Aman tahan Short menuju <b>Lapis 1: ${fmtUsd(bounceRadar.lapis1_usd)}</b> • <b>Lapis 2 Domino: ${fmtUsd(bounceRadar.lapis2_domino_usd)}</b>.`
      );
    }
  }
  if (microScope?.active) {
    if (microScope.bear_early_exit_alarm?.triggered) {
      const ex = microScope.bear_early_exit_alarm;
      const forLong = ex.protect_side === 'PROTECT_SWING_LONG';
      out.push(
        `<b>🚨🔭 Alarm Mikroskop Swing ${escHtml(ex.trigger_tf)} (${forLong ? 'Amankan Profit Swing Long!' : 'Amankan Profit Swing Short!'} · Beat 4H ${ex.historical_beat_4h_pct}%):</b>`,
        forLong
          ? `• Setelah reli Bear <b>+${ex.move_from_extreme_pct}%</b> dari dasar <b>${fmtUsd(ex.ref_extreme_usd)}</b>, terdeteksi <b>${escHtml(ex.reason_label)}</b> di <b>${fmtUsd(ex.trigger_close_usd)}</b> (SpotΔ <b>${ex.spot_delta_btc} BTC</b>, CB AS <b>${fmtSigned(ex.cb_prem_bps, ' bps', 1)}</b>) — kunci mayoritas untung Long sebelum tergerus ke <b>Lapis 1 ${fmtUsd(ex.lapis1_retrace_usd)}</b> / <b>Lapis 2 ${fmtUsd(ex.lapis2_retrace_usd)}</b>!`
          : `• Setelah penurunan Bear <b>-${ex.move_from_extreme_pct}%</b> dari pucuk <b>${fmtUsd(ex.ref_extreme_usd)}</b>, terdeteksi <b>${escHtml(ex.reason_label)}</b> di <b>${fmtUsd(ex.trigger_close_usd)}</b> (SpotΔ <b>+${ex.spot_delta_btc} BTC</b>, CB AS <b>${fmtSigned(ex.cb_prem_bps, ' bps', 1)}</b>) — amankan untung Short sebelum pantulan ke <b>Lapis 1 ${fmtUsd(ex.lapis1_retrace_usd)}</b> / <b>Lapis 2 ${fmtUsd(ex.lapis2_retrace_usd)}</b>!`
      );
    }
    if (microScope.sniper_macro_long?.triggered) {
      const sm = microScope.sniper_macro_long;
      out.push(
        `<b>🎯🔭 Sniper Entry ${escHtml(sm.trigger_tf)} Macro Swing Long Aktif! (${sm.trigger_tf === '2H' ? 'WR 61,3% · PF 3,43 · OOS PF 3,70' : 'WR 53,8% · PF 2,09 · OOS PF 2,11'}):</b>`,
        `• Zona diskon 21H (<b>${sm.low_dd_21d_pct}%</b>) &amp; kapitulasi 5H sudah siap + Higher-Low <b>${escHtml(sm.trigger_tf)}</b> direbut di <b>${fmtUsd(sm.entry_usd)}</b> (SpotΔ <b>+${sm.spot_delta_btc} BTC</b>) — masuk lebih cepat &amp; murah dr 8H!`,
        `• <b>Peta Target 2-Lapis (SL: ${fmtUsd(sm.stop_loss_usd)}):</b> <b>Lapis 1: ${fmtUsd(sm.lapis1_usd)}</b> • <b>Lapis 2 Domino (Atap 21H): ${fmtUsd(sm.lapis2_usd)}</b>.`
      );
    }
    if (microScope.early_1h_bear_trap?.triggered && !failedBrk?.triggered) {
      const eb = microScope.early_1h_bear_trap;
      out.push(
        `<b>⚡🪤 Deteksi Dini 1 Jam Bear-Trap Reclaim (+1–3 Jam Lebih Awal dr 4H · WR 75,0% · PF 2,62):</b>`,
        `• Lantai 4H <b>${fmtUsd(eb.broken_support_usd)}</b> yang sempat patah ke <b>${fmtUsd(eb.trap_low_usd)}</b> sudah direbut naik oleh Close 1H <b>${fmtUsd(eb.entry_1h_usd)}</b> disertai belanja Spot (<b>+${eb.spot_delta_1h_btc} BTC</b>) — tutup Short bawah! (SL <b>${fmtUsd(eb.stop_loss_usd)}</b> • Lapis 1 <b>${fmtUsd(eb.lapis1_peak1_usd)}</b> • Lapis 2 <b>${fmtUsd(eb.lapis2_range_high_25d_usd)}</b>).`
      );
    }
    if (microScope.intra_4h_st_shield?.active) {
      const sh = microScope.intra_4h_st_shield;
      out.push(
        `<b>🛡️🔭 Perisai Anti-Noise 15m/1H di Garis 4H Supertrend (${fmtUsd(sh.st4_line_usd)}):</b>`,
        `• Harga/candle kecil sedang menusuk tipis ke <b>${fmtUsd(sh.probe_price_usd)}</b> (-${sh.pierce_pct}% di bawah 4H ST), <b>TAPI candle 4 jam belum tutup</b>! Dalam sejarah, <b>36,2%</b> tusukan 15m batal sebelum 4H tutup &amp; <b>49,4%</b> mental +2% duluan (Short 15m OOS PF 0,79 rugi) — <b>wajib tunggu Close 4H resmi!</b>`
      );
    }
  }
  if (failedBrk?.active) {
    if (failedBrk.tier === 'BLOCKED_HOLLOW_RECLAIM_NO_SPOT') {
      out.push(
        `<b>⚠️ Harga Naik Kembali ke Atas Lantai ${fmtUsd(failedBrk.broken_support_usd)}, TAPI Tanpa Beli Spot (Hati-Hati Pantulan Kosong!):</b>`,
        `• Candle 4 jam memang naik ke atas bekas lantai <b>${fmtUsd(failedBrk.broken_support_usd)}</b>, tapi <b>Spot masih jualan (${failedBrk.spot_delta_4h_btc} BTC)</b> — dalam sejarah pantulan kosong tanpa Spot gagal (PF 0,91).`
      );
    } else if (failedBrk.spot_4h_buying) {
      out.push(
        `<b>🚨🪤 Jebakan Breakdown 4 Jam GAGAL (Bear-Trap) + Diserap Pembeli Spot! (WR 77,8% · PF 4,45 · Tutup Semua Short!):</b>`,
        `• Lantai <b>${fmtUsd(failedBrk.broken_support_usd)}</b> sempat dijebol tipis ke <b>${fmtUsd(failedBrk.trap_low_usd)}</b>, tapi <b>GAGAL lanjut turun dan langsung direbut naik ke ${fmtUsd(failedBrk.entry_close_4h_usd)}</b> dengan belanja Spot bersih (<b>+${failedBrk.spot_delta_4h_btc} BTC</b>)${failedBrk.offshore_led_despite_us_discount ? ` meskipun Coinbase AS masih diskon (<b>${fmtSigned(failedBrk.cb_prem_bps, ' bps', 1)}</b> — justru menjebak breakdown shorters!)` : ''}!`,
        `• <b>Peta Target Naik 2-Lapis (SL: ${fmtUsd(failedBrk.stop_loss_usd)} · Menahan Short Hancur PF 0,15 / Bear WR 0%!):</b> <b>Lapis 1 (Magnet Utama ~78%): ${fmtUsd(failedBrk.lapis1_peak1_usd)}</b> (pucuk 7 hari) • <b>Lapis 2 Domino (${failedBrk.chain_sweep_high_prob ? '87,5% Lanjut Chain-Sweep karena atap 25H rapat ≤ +2,5%!' : '~45%–62% Sapu Atap Multi-Minggu'}): ${fmtUsd(failedBrk.lapis2_range_high_25d_usd)} – ${fmtUsd(failedBrk.lapis2_overshoot_usd)}</b>.`
      );
    }
  }
  if (rangePurge?.active) {
    if (rangePurge.triggered) {
      out.push(
        `<b>🎯 Sapuan Atap Kotak Musim Turun Selesai + Paus Spot Jualan (81,3% Menang · PF 4,03!):</b>`,
        `• Setelah jatuh ke <b>${fmtUsd(rangePurge.crash_low_usd)}</b> dan menyamping <b>${rangePurge.range_age_days} hari</b> di bawah atap <b>${fmtUsd(rangePurge.range_high_usd)}</b>, harga menyapu tipis ke <b>${fmtUsd(rangePurge.sweep_high_usd)}</b> (+${rangePurge.sweep_above_range_pct}%) lalu <b>ditutup merah 4 jam di ${fmtUsd(rangePurge.entry_close_4h_usd)}</b> disertai buangan tunai (<b>${rangePurge.spot_delta_4h_btc} BTC</b>)!`,
        `• <b>Peta Target 2-Lapis (Batas Rugi SL Struktur: ${fmtUsd(rangePurge.stop_loss_usd)}):</b> <b>Lapis 1 (75%–81% berhenti/mantul di sini — wajib kunci mayoritas untung): ${fmtUsd(rangePurge.lapis1_fib050_usd)} – ${fmtUsd(rangePurge.lapis1_fib0618_usd)}</b> (kolam pembeli multi-minggu) • <b>Lapis 2 Domino (25%–33% lanjut jebol hanya jika lantai 0,618 Fib bocor merah): ${fmtUsd(rangePurge.lapis2_crash_low_usd)}</b>.`
      );
    } else if (rangePurge.tier === 'BLOCKED_BABAK1_RETAIL_SHORTING') {
      out.push(
        `<b>🛡️ Sapuan Atap ${fmtUsd(rangePurge.range_high_usd)} Sudah Tutup Merah, TAPI Ritel Masih Serbu Short (Tahan Dulu!):</b>`,
        `• Candle 4 jam memang tutup merah dengan jualan Spot, <b>TAPI radar 1 jam mendeteksi ritel masih nekat menambah Short / funding minus</b>. Tunggu ritel kapok dulu supaya tidak terkena jarum sapuan ke-2! (Target Lapis 1 nanti: <b>${fmtUsd(rangePurge.lapis1_fib050_usd)}–${fmtUsd(rangePurge.lapis1_fib0618_usd)}</b> • Lapis 2 Domino: <b>${fmtUsd(rangePurge.lapis2_crash_low_usd)}</b>).`
      );
    } else if (rangePurge.tier === 'BLOCKED_TRUE_CYCLE_BOTTOM') {
      out.push(
        `<b>🟢 Sapuan Atap ${fmtUsd(rangePurge.range_high_usd)}, TAPI Tanda Dasar Siklus Asli Aktif (Dilarang Short!):</b>`,
        `• Ritel sudah kapok buka Long dan investor Amerika sudah rutin belanja hijau — jangan di-Short karena ini ciri akumulasi keluar dari dasar siklus.`
      );
    } else if (rangePurge.tier === 'WATCH_RANGE_HIGH_SWEEP_WAIT_CONFIRM') {
      out.push(
        `<b>🪤 Harga Sedang Menyapu Atap ${rangePurge.range_age_days} Hari (${fmtUsd(rangePurge.range_high_usd)} → ${fmtUsd(rangePurge.sweep_high_usd)}) — Jangan FOMO Beli Pucuk!</b>`,
        `• Dalam sejarah musim turun, <b>84,8%</b> tabungan likuiditas Long sudah menumpuk di paruh bawah kotak, dan bandar biasa menggantung <b>20–60 jam</b> di pucuk buat memancing pembeli telat &amp; mengisi keranjang jual. <b>Tunggu candle 4 jam tutup merah + paus Spot jualan + ritel kapok nge-Short dulu</b> (Peta turun nanti — Lapis 1: <b>${fmtUsd(rangePurge.lapis1_fib050_usd)}–${fmtUsd(rangePurge.lapis1_fib0618_usd)}</b> • Lapis 2 Domino: <b>${fmtUsd(rangePurge.lapis2_crash_low_usd)}</b>).`
      );
    }
  }
  if (shortCap?.active) {
    if (shortCap.capitulated) {
      out.push(
        `<b>🔔 Status Shorter 1 Jam: RITEL SUDAH KAPOK NGE-SHORT! (${escHtml(shortCap.venue_summary)}):</b>`,
        `• Bensin pendorong naik dari ritel yang nekat lawan arus sudah berhenti (Syarat #4 selesai). Tinggal pantau pelatuk Syarat #5: paus Spot jualan + jebol leher kotak pucuk <b>${fmtUsd(shortCap.top_box_neck_usd)}</b>.`
      );
    } else if (shortCap.stage === 'RETAIL_STILL_ADDING_SHORTS') {
      out.push(
        `<b>⏳ Status Shorter 1 Jam: Ritel Masih Nambah Short di Pucuk (${escHtml(shortCap.venue_summary)}):</b>`,
        `• Dalam sejarah (<b>74,4%</b> kejadian), ritel belum kapok di jarum pertama sehingga harga rawan mengocok/menyapu tipis sekali lagi (Lapis 1 atas <b>~${fmtUsd(shortCap.upside_lapis1_usd)}</b>, Lapis 2 Domino <b>~${fmtUsd(shortCap.upside_lapis2_domino_usd)}</b>) sebelum benar-benar turun.`
      );
    }
  }
  if (mTopRoll?.active) {
    if (mTopRoll.tier === 'INVALIDATED_BY_BEAR_TRAP_RECLAIM') {
      out.push(
        `<b>🪤 Pola M-Top 4 Jam BATAL (Bear-Trap Reclaim!):</b>`,
        `• Lantai yang sempat jebol sudah direbut naik kembali oleh pembeli Spot — jangan tahan posisi Short karena rawan disapu balik ke atas pucuk <b>${fmtUsd(mTopRoll.peak1_usd)}</b>!`
      );
    } else if (mTopRoll.tier === 'BLOCKED_US_COINBASE_BUYING') {
      out.push(
        `<b>📐 Grafik Pucuk Huruf "M" Muncul, TAPI Amerika Masih Beli (Jangan Di-Short!):</b>`,
        `• Grafik memang bikin pucuk melemah (<b>${fmtUsd(mTopRoll.peak1_usd)}</b> → <b>${fmtUsd(mTopRoll.peak2_lower_high_usd)}</b>) dan turun di bawah <b>${fmtUsd(mTopRoll.neckline_usd)}</b>, <b>TAPI investor Amerika justru aktif beli</b>. Dalam sejarah, <b>57%</b> kasus seperti ini malah naik lagi menyapu pucuk <b>${fmtUsd(mTopRoll.peak1_usd)}</b>!`
      );
    } else if (mTopRoll.tier === 'CONFIRMED_CASCADE_4H_ST_BROKEN') {
      out.push(
        `<b>📉 Pola Pucuk Huruf "M" + Garis Penahan 4 Jam JEBOL (Sama Seperti 10 Desember!):</b>`,
        `• Setelah mentok di <b>${fmtUsd(mTopRoll.peak1_usd)}</b> dan gagal di <b>${fmtUsd(mTopRoll.peak2_lower_high_usd)}</b>, harga bukan cuma jebol leher <b>${fmtUsd(mTopRoll.neckline_usd)}</b>, tapi <b>lantai penentu 4 jam (${fmtUsd(mTopRoll.st4_bifurcation_line_usd)}) juga sudah PATAH</b> sementara Amerika terus jualan!`,
        `• <b>Artinya menurut sejarah:</b> <b>72%–80%</b> harga tidak balik ke <b>${fmtUsd(mTopRoll.peak1_usd)}</b> lagi dan rawan lanjut turun menuju sekitar <b>${fmtUsd(mTopRoll.median_7d_drop_target_usd)}</b> (batal hanya kalau tembus di atas <b>${fmtUsd(mTopRoll.stop_loss_peak1_usd)}</b>).`
      );
    } else if (mTopRoll.tier === 'AT_4H_ST_BIFURCATION_NO_LATE_SHORT') {
      out.push(
        `<b>⚠️ Turun dari Pucuk Huruf "M" Sudah Dekat Lantai Penentu (${fmtUsd(mTopRoll.st4_bifurcation_line_usd)}) — Jangan Telat Short!</b>`,
        `• Penurunan dari pucuk <b>${fmtUsd(mTopRoll.peak1_usd)}</b> sudah hampir menyentuh lantai penentu 4 jam di <b>${fmtUsd(mTopRoll.st4_bifurcation_line_usd)}</b>.`,
        `• <b>Aturan wajib:</b> <b>JANGAN telat baru buka Short di dasar sini!</b> Dalam sejarah, kalau lantai <b>${fmtUsd(mTopRoll.st4_bifurcation_line_usd)}</b> ini kuat bertahan, harga bisa memantul balik menyapu <b>${fmtUsd(mTopRoll.peak1_usd)}</b> (skenario Astronomer). Baru lanjut turun ke <b>${fmtUsd(mTopRoll.median_7d_drop_target_usd)}</b> kalau candle 4 jam resmi jebol di bawah <b>${fmtUsd(mTopRoll.st4_bifurcation_line_usd)}</b>.`
      );
    } else {
      out.push(
        `<b>📉 Pola Pucuk Huruf "M" Musim Turun Jebol + Amerika Jualan (Mirip 9–10 Desember!):</b>`,
        `• Harga gagal melewati pucuk <b>${fmtUsd(mTopRoll.peak1_usd)}</b> (pantulan kedua mentok di <b>${fmtUsd(mTopRoll.peak2_lower_high_usd)}</b>), lalu jebol lantai leher <b>${fmtUsd(mTopRoll.neckline_usd)}</b> disertai jualan Spot dan investor Amerika.`,
        `• <b>Peta sejarah (78,6% kejadian):</b> Harga biasanya turun menguji area <b>${fmtUsd(mTopRoll.target_minus4_usd)}</b> dan lantai penentu 4 jam <b>${fmtUsd(mTopRoll.st4_bifurcation_line_usd)}</b> lebih dulu. <i>(Catatan: kalau punya Short dari atas, batas rugi wajib di atas <b>${fmtUsd(mTopRoll.stop_loss_peak1_usd)}</b>; jangan telat baru FOMO-Short saat harga sudah dekat lantai <b>${fmtUsd(mTopRoll.st4_bifurcation_line_usd)}</b> karena kalau lantai itu bertahan harga bisa memantul lagi, tapi kalau jebol lanjut ke <b>${fmtUsd(mTopRoll.median_7d_drop_target_usd)}</b>).</i>`
      );
    }
  }
  if (woFake?.active) {
    if (woFake.triggered) {
      out.push(
        `<b>🧲 Jebakan Lonjakan Awal Minggu (Magnet Harga Buka Senin):</b>`,
        `• Harga sempat loncat <b>+${woFake.dist_from_weekly_open_pct}%</b> di atas harga pembukaan Senin (<b>${fmtUsd(woFake.weekly_open_usd)}</b>), tapi investor Amerika tidak ikut beli dan penjual mulai menekan balik.`,
        `• Artinya: Harga rawan tertarik turun kembali ke sekitar <b>${fmtUsd(woFake.magnet_target_usd)}</b> (skenario ini batal kalau harga tembus di atas <b>${fmtUsd(woFake.stop_loss_usd)}</b>).`
      );
    } else if (woFake.tier === 'BLOCKED_SHORT_RELOAD') {
      out.push(
        `<b>🧲 Lonjakan Awal Minggu (Tahan Dulu Jangan Short):</b>`,
        `• Harga memang sudah naik <b>+${woFake.dist_from_weekly_open_pct}%</b> dari harga buka Senin (<b>${fmtUsd(woFake.weekly_open_usd)}</b>), <b>TAPI jangan buka Short dulu</b> karena terlalu banyak orang sudah pasang Short duluan (rawan disapu naik dulu).`
      );
    } else if (woFake.tier === 'WATCH_UPPER_TAIL') {
      out.push(
        `<b>🧲 Pantauan Awal Minggu:</b>`,
        `• Harga lagi naik <b>+${woFake.dist_from_weekly_open_pct}%</b> di atas harga buka Senin (<b>${fmtUsd(woFake.weekly_open_usd)}</b>) — hati-hati kalau nanti ditolak penjual Amerika, harga suka ketarik balik ke harga buka Senin.`
      );
    }
  }
  if (w2Sweep?.triggered) {
    out.push(
      `<b>🎯 Sinyal Pantulan Setelah Sapu Bawah:</b>`,
      `• Bandar barusan menurunkan harga sedikit di bawah <b>${fmtUsd(w2Sweep.sub_low_usd)}</b> buat menyapu batas rugi orang, lalu langsung diborong naik ke <b>${fmtUsd(w2Sweep.entry_usd)}</b> oleh pembeli tunai (<b>+${w2Sweep.spot_delta_1h_btc} BTC</b>).`,
      `• Rencana Beli Pendek (maks 2 hari): Masuk ~<b>${fmtUsd(w2Sweep.entry_usd)}</b> • Batas Rugi (SL) <b>${fmtUsd(w2Sweep.stop_loss_usd)} (-${w2Sweep.risk_pct}%)</b> • Target Untung (TP) <b>${fmtUsd(w2Sweep.take_profit_usd)}</b>.`
    );
  }
  if (spotBuy?.triggered) {
    out.push(
      `<b>💵 Pembeli Uang Tunai (Spot) Mulai Masuk!</b>`,
      `• Bukan cuma spekulan utang — pembeli tunai beneran barusan belanja bersih <b>+${spotBuy.spot_delta_1h_btc} BTC</b> di harga <b>${fmtUsd(spotBuy.close_1h_usd)}</b>${spotBuy.path === 'US_SPOT_RECLAIM_6H' ? ' disertai masuknya pembeli Amerika dan tembus atap 6 jam terakhir' : ' dengan volume serapan yang sangat besar'}.`
    );
  }
  if (trappedShorts?.active) {
    out.push(`<b>🚨 Ada yang Lagi Terjebak di Bawah (Pemasang Short Telat):</b>`);
    if (trappedShorts.triggered) {
      const hitChance = trappedShorts.tier === 'HIGH_CONVICTION_TRAP' ? '9 dari 10 kejadian (91%)' : '7 dari 10 kejadian (73%)';
      out.push(
        `• Waktu harga turun ke <b>${fmtUsd(trappedShorts.trough_low_usd)}</b>, banyak trader telat ikut-ikutan pasang taruhan turun (Short) di sekitar modal <b>${fmtUsd(trappedShorts.trapped_short_vwap_usd)}</b>. Sekarang harga sudah <b>${trappedShorts.hrs_above_vwap} jam</b> di atas mereka (<b>${fmtUsd(trappedShorts.close_1h_usd)}</b>), jadi mereka lagi nyangkut rugi!`,
        `• <b>Harus ngapain:</b> Kalau punya Short dari bawah, <b>WAJIB keluar di harga modal/impas (BE) &amp; cabut antrean Short dekat!</b> Dalam sejarah (${hitChance}), bandar bakal menarik harga naik menyapu mereka ke <b>&gt; ${fmtUsd(trappedShorts.immediate_liq_pocket_usd)}</b>${trappedShorts.collateral_cascade_pocket_usd ? ` (bahkan bisa merembet ke <b>${fmtUsd(trappedShorts.collateral_cascade_pocket_usd)}</b>)` : ''}.`
      );
    } else {
      out.push(
        `• Waktu harga turun ke <b>${fmtUsd(trappedShorts.trough_low_usd)}</b>, lumayan banyak trader telat pasang Short di sekitar <b>${fmtUsd(trappedShorts.trapped_short_vwap_usd)}</b> dan sekarang mulai nyangkut rugi.`,
        `• <b>Peringatannya:</b> Kalau kamu punya posisi Short dari bawah, <b>geser pengaman (Stop-Loss) ke harga modal/impas</b>, karena bandar kadang suka narik harga ke <b>${fmtUsd(trappedShorts.immediate_liq_pocket_usd)}</b> dulu buat nyapu mereka.`
      );
    }
  }
  if (trappedLongs?.active) {
    out.push(`<b>🩸 Ada yang Lagi Nyangkut di Pucuk (Pembeli Telat):</b>`);
    if (trappedLongs.triggered) {
      out.push(
        `• Waktu harga naik ke <b>${fmtUsd(trappedLongs.rally_peak_usd)}</b>, banyak trader FOMO telat beli pakai utang di sekitar modal <b>${fmtUsd(trappedLongs.trapped_long_vwap_usd)}</b> padahal Amerika jualan. Sekarang harga sudah <b>${trappedLongs.hrs_below_vwap} jam</b> tenggelam di bawah modal mereka (<b>${fmtUsd(trappedLongs.close_1h_usd)}</b>)!`,
        `• <b>Harus ngapain:</b> Kalau terlanjur beli di atas, <b>keluar saat balik modal (impas) &amp; cabut antrean beli dekat!</b> Dalam sejarah (<b>78%</b> kejadian), harga bakal dibanting turun ke bawah <b>${fmtUsd(trappedLongs.immediate_liq_pocket_usd)}</b> buat membilas mereka${trappedLongs.intraday_short_plan ? ` (kalau mau Short pendek: batas rugi di atas <b>${fmtUsd(trappedLongs.intraday_short_plan.stop_loss_usd)}</b>, target <b>${fmtUsd(trappedLongs.intraday_short_plan.tp1_liq_pocket_usd)}–${fmtUsd(trappedLongs.intraday_short_plan.tp2_rinse_usd)}</b>)` : ''}.`
      );
    } else if (trappedLongs.tier === 'BULL_SPOT_SUPPORTED_NO_SHORT') {
      out.push(
        `• Ada pembeli pucuk di sekitar <b>${fmtUsd(trappedLongs.trapped_long_vwap_usd)}</b> yang lagi nyangkut sedikit, jadi rapikan pengaman posisi beli kamu — <b>tapi JANGAN nekat buka Short</b> karena tren besarnya naik dan investor Amerika masih menopang harga.`
      );
    } else {
      out.push(
        `• Mulai banyak pembeli telat di pucuk <b>${fmtUsd(trappedLongs.rally_peak_usd)}</b> (modal rata-rata <b>${fmtUsd(trappedLongs.trapped_long_vwap_usd)}</b>) yang lagi nyangkut rugi — jaga pengaman posisi beli ke harga modal, awas kalau dibilas ke <b>${fmtUsd(trappedLongs.immediate_liq_pocket_usd)}</b>.`
      );
    }
  }
  if (fundBreadth?.active) {
    if (fundBreadth.triggered) {
      out.push(
        `<b>🌐 Mayoritas Bursa Kompak Taruhan Turun, Tapi Amerika Beli!</b>`,
        `• Di <b>${fundBreadth.neg_count} dari ${fundBreadth.venue_count} bursa</b> (${escHtml(fundBreadth.negative_venues.join(', '))}) orang-orang sudah terlalu ramai taruhan turun, padahal <b>investor Amerika justru mulai belanja tunai</b> (+<b>${fundBreadth.spot_delta_1h_btc} BTC</b>) dan harga berbalik naik ke <b>${fmtUsd(fundBreadth.close_1h_usd)}</b>.`,
        `• <b>Harus ngapain:</b> <b>Segera tutup posisi Short!</b> Peluang pantulan balik ke <b>${fmtUsd(fundBreadth.take_profit_usd)}</b> (batas rugi kalau beli pendek: <b>${fmtUsd(fundBreadth.stop_loss_usd)}</b>).`
      );
    } else if (fundBreadth.tier === 'CONTAGION_BUILDING_WAIT_SPOT') {
      out.push(
        `<b>🌐 Yang Taruhan Turun Mulai Kepenuhan (${fundBreadth.neg_count}/${fundBreadth.venue_count} Bursa):</b>`,
        `• Sudah <b>${fundBreadth.neg_count} dari ${fundBreadth.venue_count} bursa</b> (${escHtml(fundBreadth.negative_venues.join(', '))}) ramai pasang Short. Kalau kamu pegang Short, mulai amankan untungmu; kalau mau Beli, tunggu sampai investor Amerika ikut belanja dulu.`
      );
    } else if (fundBreadth.tier === 'SPLIT_FUNDING_BEAR_DOWNSIDE_WHIPSAW') {
      out.push(
        `<b>🌐 Kenapa Bursa-Bursa Lagi Beda Suara? (${fundBreadth.venue_count} Bursa):</b>`,
        `• Baru <b>${fundBreadth.neg_count} bursa kecil</b> (${escHtml(fundBreadth.negative_venues.join(', '))}) yang ramai taruhan turun, sedangkan di <b>${fundBreadth.pos_count} bursa lainnya</b> orang masih taruhan naik sementara <b>investor besar Amerika masih jualan</b>.`,
        `• <b>Artinya menurut sejarah:</b> Kondisi belang begini <b>72,5% ujung-ujungnya tetap lanjut turun dulu</b>, TAPI <b>44,6% jalannya naik-turun tajam kayak gergaji</b>. Jangan ketipu mengira harga bakal terbang tinggi, dan jangan nekat baru buka Short pas harga lagi merah di dasar!`
      );
    }
  }
  if (srGuard?.active) {
    if (srGuard.stage === 'SHORT_RELOAD_SQUEEZE_ACTIVE') {
      out.push(
        `<b>🛡️ Awas, Jangan Buru-Buru Pasang Short!</b>`,
        `• Harga lagi naik <b>+${srGuard.ret_12h_pct}%</b>, tapi justru makin banyak orang nekat menumpuk taruhan turun (Short).`,
        `• <b>Artinya:</b> Dalam sejarah (<b>69%</b> kejadian), bandar bakal menarik harga naik dulu sampai sekitar <b>${fmtUsd(srGuard.median_squeeze_target_usd)}</b> buat menyapu mereka sampai habis. Sabar tunggu mereka habis dulu, jangan ikut Short kecepatan dan jangan juga FOMO beli di pucuk.`
      );
    } else if (srGuard.stage === 'POST_SQUEEZE_SHORTS_FLUSHED_FADE') {
      out.push(
        `<b>🔴 Para Pemasang Short Sudah Habis Tersapu &amp; Harga Mulai Patah:</b>`,
        `• Bensin pendorong naik sudah habis, investor Amerika tetap tidak mau beli, dan harga 1 jam terakhir mulai berbalik turun.`,
        `• <b>Artinya:</b> Harga rawan turun kembali menuju <b>${fmtUsd(srGuard.target_reversion_usd)}</b> (skenario turun ini batal kalau harga tembus di atas <b>${fmtUsd(srGuard.stop_loss_usd)}</b>).`
      );
    }
  }
  if (expPin?.pin_window_active) {
    const tierLbl = expPin.tier === 'YEARLY_MEGA' ? 'Tahunan Super Besar' : expPin.tier === 'QUARTERLY' ? '3-Bulanan Besar' : 'Bulanan';
    const mpTxt = expPin.active_band_max_pain_usd ? ` di sekitar magnet <b>${fmtUsd(expPin.active_band_max_pain_usd)}</b>` : '';
    const wallTxt = (expPin.put_wall_below_usd || expPin.call_wall_above_usd)
      ? ` (dikurung antara lantai <b>${fmtUsd(expPin.put_wall_below_usd)}</b> dan atap <b>${fmtUsd(expPin.call_wall_above_usd)}</b>)`
      : '';
    out.push(
      `<b>📌 Menjelang Jatuh Tempo Kontrak Taruhan Besar (${escHtml(tierLbl)} · ${expPin.hours_to_expiry} Jam Lagi):</b>`,
      `• Ada kontrak taruhan raksasa${expPin.notional_usd_b ? ` senilai <b>~$${expPin.notional_usd_b} Miliar</b>` : ''} yang mau habis masa berlakunya. Biasanya sebelum jam <b>15:00 WIB</b> hari jatuh tempo, bandar menahan harga${mpTxt}${wallTxt} dan <b>68%</b> lonjakan ke atas cuma tusukan jebakan palsu.`
    );
  }
  return out;
}

export function formatSwingRadarTelegramLines(bt) {
  if (!bt) return [];
  const isBear = bt.swing_engine_mode === 'BEAR_SWING_MODE';
  const sp = bt.swing_plan || null;

  const modeLine = isBear
    ? `• Musim Pasar: <b>🐻 Musim Turun (Bear Market)</b> — kalau beli hanya untuk cari pantulan singkat 1–2 minggu.`
    : `• Musim Pasar: <b>🐂 Musim Naik (Bull Market)</b> — bisa beli simpan ikut tren 2–4 minggu.`;

  const isConfirmed = bt.stage === 'CONFIRMED_INSTITUTIONAL' || bt.stage === 'CONFIRMED_PANIC_BOUNCE';
  const effStage = isConfirmed ? bt.stage : (bt.live_preview_stage === 'STAGE_2_BUILDING' ? 'STAGE_2_BUILDING' : bt.stage);

  let statusLine = '';
  let planLine = '';
  if (isConfirmed) {
    statusLine = `• Jawaban: 🟢 <b>YA, SUDAH MURAH &amp; PEMBELI MULAI MASUK!</b>`;
    if (sp) {
      planLine = isBear
        ? `• Rencana Beli Pantulan: Masuk ~<b>${fmtUsd(sp.entry_usd)}</b> • Batas Rugi (SL) <b>${fmtUsd(sp.stop_loss_usd)} (-${sp.risk_pct}%)</b> • <b>Wajib Bungkus Semua Untung di ${fmtUsd(sp.take_profit_usd)} (+${sp.take_profit_pct}%)</b> (tahan maksimal 14 hari).`
        : `• Rencana Beli Simpan: Masuk ~<b>${fmtUsd(sp.entry_usd)}</b> • Batas Rugi (SL) <b>${fmtUsd(sp.stop_loss_usd)} (-${sp.risk_pct}%)</b> • Target Awal <b>${fmtUsd(sp.initial_target_21d_high_usd)}</b> (kalau sudah untung +7%, biarkan jalan sambil dikawal pengaman).`;
    }
  } else if (isBear && bt.macro_swing_regime === 'BEAR_NO_MANS_LAND_BLOCKED') {
    statusLine = `• Jawaban: 🚫 <b>BELUM (Masih Kemahalan / Tanggung)</b> — rawan jebakan naik palsu, tunggu harga diskon lebih murah dulu.`;
  } else if (effStage === 'STAGE_2_BUILDING') {
    statusLine = `• Jawaban: 🟡 <b>HAMPIR MATANG</b> — harga sudah mulai murah, tinggal tunggu penjual benar-benar habis dan harga berbalik naik.`;
  } else if (effStage === 'STAGE_1_FALLING_KNIFE') {
    statusLine = `• Jawaban: 🔴 <b>JANGAN BELI DULU (Harga Masih Jatuh)</b> — belum ada tanda lantai menahan, jangan tangkap pisau jatuh.`;
  } else {
    statusLine = `• Jawaban: ⚪ <b>BELUM</b> — harga sekarang belum masuk zona diskon murah, jadi mesin masih pilih diam.`;
  }

  return [
    `<b>🧭 Apakah Sudah Murah Buat Beli Simpan 1–2 Minggu?</b>`,
    modeLine,
    statusLine,
    ...(planLine ? [planLine] : []),
  ];
}

export function buildTelegramHtml({ eng, micro, alerts, isManualForce = false, bars4h = null }) {
  const wash = evaluateLongWashout(micro);
  const shortWash = evaluateShortWashout(micro, eng);
  const bottom = evaluateBottomingProcess(micro, eng, bars4h);
  const top = evaluateToppingProcess(micro, eng, bars4h);
  const bartWatch = evaluateBearPumpBartWatch(micro, eng, bars4h);
  const woFake = evaluateWeeklyOpenFakeout(micro, eng, bars4h);
  const w2Sweep = evaluateIntraRangeW2Sweep(micro, eng, bars4h);
  const spotBuy = evaluateSpotBuyingReturn(micro, eng, bars4h);
  const srGuard = evaluateShortReloadGuard(micro, eng, bars4h);
  const expPin = evaluateOptionsExpiryPin(micro);
  const trappedShorts = evaluateTrappedLateShorts(micro, eng, bars4h);
  const trappedLongs = evaluateTrappedLateLongs(micro, eng, bars4h);
  const fundBreadth = evaluateMultiVenueFundingBreadth(micro, eng, bars4h);
  const mTopRoll = evaluateBearMTopRollover(micro, eng, bars4h);
  const rangePurge = evaluateBearRangeHighPurge(micro, eng, bars4h);
  const shortCap = evaluateRetailShortCapitulation(micro);
  const failedBrk = evaluateFailedBreakdownSqueeze(micro, eng, bars4h);
  const microScope = evaluateSwingMicroscope(micro, eng, bars4h);
  const bounceRadar = evaluateHighBounceRocketRadar(micro, eng, bars4h);
  const nar = interpretAlertNarrative({ eng, micro, alerts, wash, shortWash, bottom, top });

  const header = isManualForce && alerts.length === 0
    ? `📋 <b>CEK KONDISI BTC — ${fmtUsd(nar.livePx)}</b>`
    : `<b>${escHtml(nar.badge)} — ${fmtUsd(nar.livePx)}</b>`;

  const c4 = eng.chop_diagnostic_hud?.htf_4h_7d_range;
  const c1 = eng.chop_diagnostic_hud?.ltf_1h_48h_range;
  const chopLines = [];
  const boxSrc = c1 || c4;
  if (boxSrc) {
    const fakePct = c4
      ? (c4.c2_probe_active ? c4.c2_live_fakeout_prob_pct : c4.c2_cond_fakeout_if_wick_pct)
      : null;
    const edgeSide = c4?.nearest_boundary === 'HIGH' ? 'atap atas' : 'lantai bawah';
    const fakeTxt = fakePct != null
      ? `; hati-hati kalau nyundul ${edgeSide}, <b>${Math.round(fakePct)}%</b> sering cuma jebakan palsu lalu mental balik`
      : '';
    chopLines.push(
      `• Untuk 1–2 hari ini, harga kemungkinan besar <b>main ping-pong di dalam kotak ${fmtUsd(boxSrc.range_low_usd)}–${fmtUsd(boxSrc.range_high_usd)}</b> (peluang bertahan di kotak <b>${Math.round(boxSrc.d1_prob_stay_inside_pct)}%</b>, tembus naik <b>${Math.round(boxSrc.d1_prob_break_up_pct)}%</b>, jebol turun <b>${Math.round(boxSrc.d1_prob_break_dn_pct)}%</b>${fakeTxt}).`
    );
  }

  const swingRadarLines = formatSwingRadarTelegramLines(bottom);
  const bartRadarLines = formatBearBartTelegramLines(bartWatch);
  const liqMicroLines = formatLiquidityMicroRadarLines(woFake, w2Sweep, spotBuy, srGuard, expPin, trappedShorts, trappedLongs, fundBreadth, mTopRoll, rangePurge, shortCap, failedBrk, microScope, bounceRadar);

  const lines = [
    header,
    `🕒 <code>${escHtml(toWibShort(eng.decision_timestamp_utc))}</code>`,
    '',
    `<b>📌 Apa yang barusan terjadi?</b>`,
    escHtml(nar.happened),
    '',
    `<b>📍 Batas Lantai &amp; Atap Harga:</b>`,
    `• Lantai penahan (Support): ${nar.sr.support_line}`,
    `• Atap penghalang (Resistance): ${nar.sr.resistance_line}`,
    ...(swingRadarLines.length ? ['', ...swingRadarLines] : []),
    ...(bartRadarLines.length ? ['', ...bartRadarLines] : []),
    ...(liqMicroLines.length ? ['', ...liqMicroLines] : []),
    '',
    `<b>🧠 Isi perut pasar &amp; kotak gerak:</b>`,
    ...nar.reads.map(r => `• ${r}`),
    ...chopLines,
    '',
    `<b>🎯 Kesimpulan — Kamu harus ngapain sekarang?</b>`,
    nar.action,
    '',
    `<i>Bot Pantau Otomatis v${LTF_ALERT_VERSION} • Edukasi, bukan nasihat keuangan.</i>`,
  ];

  return lines.join('\n');
}

// ---------- Built-in Zero-Drift Adaptive Bull + Bear Swing-Trade Backtest Harness ----------
export async function runSwingBottomBacktest({
  years = null,
  mode = 'all',
  cachePath = '/tmp/btc_audit_cache_2019_2026.json',
  asJson = false,
} = {}) {
  const modeNorm = ['bull', 'bear'].includes(String(mode || 'all').toLowerCase())
    ? String(mode).toLowerCase()
    : 'all';
  const yearSet = Array.isArray(years) && years.length ? new Set(years.map(Number).filter(y => isFinite(y))) : null;
  const minYr = yearSet ? Math.min(...yearSet) : 2019;
  const maxYr = yearSet ? Math.max(...yearSet) : new Date().getUTCFullYear();
  const evalStartMs = Date.UTC(minYr, 0, 1);
  const evalEndMs = Date.UTC(maxYr + 1, 0, 1);

  let bars4h = [];
  let derMap = new Map();
  let binFundMap = new Map();
  let cb1hMap = new Map();
  let bin1hCloseMap = new Map();

  if (cachePath && existsSync(cachePath)) {
    const cached = JSON.parse(readFileSync(cachePath, 'utf8'));
    bars4h = cached.bars4h || [];
    derMap = new Map(cached.derFund || []);
    binFundMap = new Map(cached.binFund || []);
    cb1hMap = new Map(cached.cb1h || []);
    bin1hCloseMap = new Map((cached.bin1h || []).map(r => [r[0], +r[4]]));
  } else {
    // Standalone public zero-key fetch (works on any machine without local cache)
    const nowT = Date.now();
    const warmup4hStart = evalStartMs - 405 * 86400000; // ~2,430 x 4H bars for full 200D EMA warmup
    const fetchEndMs = Math.min(nowT, evalEndMs + 32 * 86400000);
    const microStartMs = evalStartMs - 5 * 86400000;

    if (!asJson) {
      console.error(`[backtest-swing] Mengunduh histori 4H Spot, 1H Coinbase/Binance, & 8H Funding (${minYr}–${maxYr})...`);
    }

    // 1. Binance Spot 4H OHLCV + Taker Buy Volume
    let cur4 = warmup4hStart;
    while (cur4 < fetchEndMs) {
      const rows = await safeJson(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=4h&startTime=${cur4}&limit=1000`, 15000);
      if (!Array.isArray(rows) || !rows.length) break;
      for (const k of rows) {
        if (+k[6] < nowT && +k[0] <= fetchEndMs) {
          bars4h.push({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], delta: 2 * +k[9] - +k[5] });
        }
      }
      cur4 = +rows[rows.length - 1][0] + 14400000;
      if (rows.length < 1000) break;
    }

    // 2. Deribit 8H + Binance Perp 8H Funding
    let curDer = microStartMs;
    while (curDer < Math.min(nowT, evalEndMs)) {
      const endChunk = Math.min(nowT, evalEndMs, curDer + 180 * 86400000);
      const j = await safeJson(`https://www.deribit.com/api/v2/public/get_funding_rate_history?instrument_name=BTC-PERPETUAL&start_timestamp=${curDer}&end_timestamp=${endChunk}`, 15000);
      for (const r of (j?.result || [])) {
        derMap.set(Math.round(+r.timestamp / 3600000) * 3600000, +r.interest_8h * 100);
      }
      curDer = endChunk + 1;
    }
    let curBf = microStartMs;
    while (curBf < Math.min(nowT, evalEndMs)) {
      const rows = await safeJson(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=BTCUSDT&startTime=${curBf}&limit=1000`, 10000);
      if (!Array.isArray(rows) || !rows.length) break;
      for (const r of rows) {
        const ts = Math.round(+r.fundingTime / (8 * 3600000)) * (8 * 3600000);
        binFundMap.set(ts, +r.fundingRate * 100);
      }
      curBf = +rows[rows.length - 1].fundingTime + 1000;
      if (rows.length < 1000) break;
    }

    // 3. Binance 1H & Coinbase 1H Closes for causal 8H/72H Coinbase Premium
    const bSpans = [];
    for (let t = microStartMs; t < Math.min(nowT, evalEndMs); t += 1000 * 3600000) bSpans.push(t);
    for (let i = 0; i < bSpans.length; i += 8) {
      await Promise.all(bSpans.slice(i, i + 8).map(async st => {
        const rows = await safeJson(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&startTime=${st}&limit=1000`, 15000);
        for (const k of (rows || [])) if (+k[6] < nowT) bin1hCloseMap.set(+k[0], +k[4]);
      }));
    }
    const cbSpans = [];
    const cbStepSec = 300 * 3600;
    for (let s = Math.floor(microStartMs / 1000), eMax = Math.floor(Math.min(nowT, evalEndMs) / 1000); s < eMax; s += cbStepSec) {
      cbSpans.push([s, Math.min(eMax, s + cbStepSec - 3600)]);
    }
    for (let i = 0; i < cbSpans.length; i += 10) {
      await Promise.all(cbSpans.slice(i, i + 10).map(async ([s, e]) => {
        const rows = await safeJson(`https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=3600&start=${encodeURIComponent(new Date(s * 1000).toISOString())}&end=${encodeURIComponent(new Date(e * 1000).toISOString())}`, 15000);
        for (const r of (rows || [])) cb1hMap.set(+r[0] * 1000, +r[4]);
      }));
    }
  }

  const cbPremAt1h = (tMs) => {
    const bC = bin1hCloseMap.get(tMs);
    const cC = cb1hMap.get(tMs);
    return (bC && cC && bC > 0 && cC > 0) ? ((cC / bC) - 1) * 10000 : null;
  };

  const st4All = supertrend(bars4h, 10, 3.0);
  const rsi4All = Array(bars4h.length).fill(50);
  {
    let ag = 0, al = 0;
    for (let i = 1; i < bars4h.length; i++) {
      const ch = bars4h[i].c - bars4h[i - 1].c;
      const g = ch > 0 ? ch : 0;
      const l = ch < 0 ? -ch : 0;
      if (i <= 14) {
        ag += g / 14;
        al += l / 14;
        if (i === 14) rsi4All[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
      } else {
        ag = (ag * 13 + g) / 14;
        al = (al * 13 + l) / 14;
        rsi4All[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
      }
    }
  }

  const trades = [];
  let lastConfirmedMs = -Infinity;

  for (let i = 200; i < bars4h.length; i++) {
    const x = bars4h[i - 1], y = bars4h[i];
    const closeMs = y.t + 14400000;
    if ((closeMs % (8 * 3600000)) !== 0 || x.t !== y.t - 14400000) continue;
    if (closeMs < Math.max(Date.UTC(2019, 1, 1), evalStartMs) || closeMs >= evalEndMs) continue;
    const yr = new Date(closeMs).getUTCFullYear();
    if (yearSet && !yearSet.has(yr)) continue;

    // 5D episode deduplication (matches evaluateHourlyAlerts 5D swingEpisodeReady cooldown)
    if ((closeMs - lastConfirmedMs) < 5 * 86400000) continue;

    const cb8 = [], cb72 = [];
    for (let h = 72; h >= 1; h--) {
      const p = cbPremAt1h(closeMs - h * 3600000);
      if (p != null) {
        cb72.push(p);
        if (h <= 8) cb8.push(p);
      }
    }
    if (cb8.length < 2) continue;
    const cbPrem = cb8.reduce((a, v) => a + v, 0) / cb8.length;
    const cbImp72 = cbPrem - Math.min(...cb72);

    const fVals = [];
    for (let off = 0; off <= 3; off++) {
      const t = closeMs - off * 8 * 3600000;
      const dF = derMap.get(t), bF = binFundMap.get(t);
      const fv = (dF != null && bF != null) ? Math.min(dF, bF) : (bF ?? dF ?? null);
      if (fv != null) fVals.push(fv);
    }
    const fundMin32 = fVals.length ? Math.min(...fVals) : null;

    // Invoke the EXACT production evaluateBottomingProcess function on trailing 2,400 closed 4H bars
    const slice4h = bars4h.slice(Math.max(0, i - 2399), i + 1);
    const mockMicro = {
      live_spot_usd: y.c,
      tf_bottom_8h: {
        close_ms: closeMs,
        close_utc: new Date(closeMs).toISOString(),
        live_spot_usd: y.c,
        cb_prem_bps: cbPrem,
        cb_prem_improve72h_bps: cbImp72,
        fund_min32h_8h_pct: fundMin32,
      },
    };
    Object.defineProperty(mockMicro, 'bin_4h_bars', { value: slice4h, enumerable: false });
    const res = evaluateBottomingProcess(mockMicro, null, null);
    if (res.stage !== 'CONFIRMED_INSTITUTIONAL' && res.stage !== 'CONFIRMED_PANIC_BOUNCE') continue;

    lastConfirmedMs = closeMs;
    const isBear = res.swing_engine_mode === 'BEAR_SWING_MODE';
    if ((modeNorm === 'bull' && isBear) || (modeNorm === 'bear' && !isBear)) continue;

    const px = y.c;
    const lo7 = res.swing_plan?.swing_low_7d_usd ?? px * 0.95;
    const ret7d = (i + 42 < bars4h.length) ? +(((bars4h[i + 42].c / px) - 1) * 100).toFixed(2) : null;
    const ret14d = (i + 84 < bars4h.length) ? +(((bars4h[i + 84].c / px) - 1) * 100).toFixed(2) : null;
    const ret21d = (i + 126 < bars4h.length) ? +(((bars4h[i + 126].c / px) - 1) * 100).toFixed(2) : null;
    const ret30d = (i + 180 < bars4h.length) ? +(((bars4h[i + 180].c / px) - 1) * 100).toFixed(2) : null;

    let stopPx, swingRet, exitReason;
    let mae7d = 0, mfe30d = 0, brokeLo7 = false;
    const maxFwd30 = Math.min(bars4h.length - 1, i + 180);

    if (isBear) {
      // SUB-ENGINE 2: BEAR MEAN-REVERSION EXIT (7D-14D Horizon, TP +8.5% OR Closed 4H RSI >= 65 at >= +3.5% profit)
      const refBearLo = Math.min(lo7, res.swing_plan?.wave2_spring_low_usd ?? lo7);
      stopPx = res.swing_plan?.stop_loss_usd ?? Math.max(refBearLo * 0.990, px * 0.935);
      const tpPct = res.swing_plan?.take_profit_pct ?? 8.5;
      const tpPx = px * (1 + tpPct / 100);
      const maxFwdBear = Math.min(bars4h.length - 1, i + 84);

      for (let j = i + 1; j <= maxFwd30; j++) {
        const dd = ((bars4h[j].l / px) - 1) * 100;
        const up = ((bars4h[j].h / px) - 1) * 100;
        if (j <= i + 42) {
          mae7d = Math.min(mae7d, dd);
          if (bars4h[j].c < refBearLo * 0.990) brokeLo7 = true;
        }
        if (j <= maxFwdBear) mfe30d = Math.max(mfe30d, up);
      }

      swingRet = ((bars4h[maxFwdBear].c / px) - 1) * 100;
      exitReason = maxFwdBear === i + 84 ? 'TIME_14D' : 'OPEN';
      for (let j = i + 1; j <= maxFwdBear; j++) {
        if (bars4h[j].l <= stopPx) {
          swingRet = ((stopPx / px) - 1) * 100;
          exitReason = 'STOP_LOSS';
          break;
        }
        if (bars4h[j].h >= tpPx) {
          swingRet = tpPct;
          exitReason = 'BEAR_TP_8.5%';
          break;
        }
        const cRet = ((bars4h[j].c / px) - 1) * 100;
        if (rsi4All[j] >= 65.0 && cRet >= 3.5) {
          swingRet = cRet;
          exitReason = 'BEAR_RSI65';
          break;
        }
      }
    } else {
      // SUB-ENGINE 1: BULL TREND-RIDING EXIT (14D-30D Horizon, Uncapped 4H Supertrend(10,3) armed at >= +7.0%)
      stopPx = Math.max(lo7 * 0.992, px * 0.925);
      for (let j = i + 1; j <= maxFwd30; j++) {
        const dd = ((bars4h[j].l / px) - 1) * 100;
        const up = ((bars4h[j].h / px) - 1) * 100;
        if (j <= i + 42) mae7d = Math.min(mae7d, dd);
        if (j <= i + 84 && bars4h[j].c < lo7 * 0.992) brokeLo7 = true;
        mfe30d = Math.max(mfe30d, up);
      }

      swingRet = ((bars4h[maxFwd30].c / px) - 1) * 100;
      exitReason = maxFwd30 === i + 180 ? 'TIME_30D' : 'OPEN';
      let armed = st4All.dir[i] > 0;
      for (let j = i + 1; j <= maxFwd30; j++) {
        if (bars4h[j].l <= stopPx && !armed) {
          swingRet = ((stopPx / px) - 1) * 100;
          exitReason = 'STOP_LOSS';
          break;
        }
        if (st4All.dir[j] > 0 && ((bars4h[j].h / px) - 1) * 100 >= 7.0) armed = true;
        if (armed) {
          if (bars4h[j].l <= stopPx) {
            swingRet = ((stopPx / px) - 1) * 100;
            exitReason = 'STOP_LOSS';
            break;
          }
          if (st4All.dir[j] < 0) {
            swingRet = ((bars4h[j].c / px) - 1) * 100;
            exitReason = 'TRAIL_4H_ST';
            break;
          }
        }
      }
    }

    trades.push({
      close_ms: closeMs,
      close_utc: new Date(closeMs).toISOString().slice(0, 16) + 'Z',
      year: yr,
      mode: isBear ? 'BEAR' : 'BULL',
      path: isBear
        ? 'BEAR_W2_SPRING'
        : (res.path_a_institutional ? 'PATH_A_INST' : 'PATH_B_CAP_SPRING'),
      macro_regime: res.macro_swing_regime,
      entry_usd: Math.round(px),
      swing_low_7d_usd: Math.round(lo7),
      wave2_low_usd: res.bear_wave2_spring?.w2_low_usd ?? null,
      stop_loss_usd: Math.round(stopPx),
      risk_pct: res.swing_plan?.risk_pct ?? +(((px - stopPx) / px) * 100).toFixed(2),
      ret_7d_pct: ret7d,
      ret_14d_pct: ret14d,
      ret_21d_pct: ret21d,
      ret_30d_pct: ret30d,
      mfe_30d_pct: +mfe30d.toFixed(2),
      mae_7d_pct: +mae7d.toFixed(2),
      held_swing_low_14d: !brokeLo7,
      swing_pnl_pct: +swingRet.toFixed(2),
      exit_reason: exitReason,
    });
  }

  const summarize = (subset) => {
    const closed = subset.filter(t => t.exit_reason !== 'OPEN');
    const n = closed.length;
    if (!n) return { trades: subset.length, win_rate_pct: 0, avg_swing_pnl_pct: 0, profit_factor: 0 };
    const wins = closed.filter(t => t.swing_pnl_pct > 0);
    const losses = closed.filter(t => t.swing_pnl_pct <= 0);
    const gp = wins.reduce((s, t) => s + t.swing_pnl_pct, 0);
    const gl = Math.abs(losses.reduce((s, t) => s + t.swing_pnl_pct, 0)) || 0.01;
    const avgOf = (arr, fn) => arr.length ? +(arr.reduce((s, x) => s + fn(x), 0) / arr.length).toFixed(2) : null;
    return {
      trades: n,
      win_rate_pct: +(wins.length / n * 100).toFixed(1),
      avg_swing_pnl_pct: avgOf(closed, t => t.swing_pnl_pct),
      profit_factor: +(gp / gl).toFixed(2),
      avg_14d_pct: avgOf(closed.filter(t => t.ret_14d_pct != null), t => t.ret_14d_pct),
      avg_21d_pct: avgOf(closed.filter(t => t.ret_21d_pct != null), t => t.ret_21d_pct),
      avg_30d_pct: avgOf(closed.filter(t => t.ret_30d_pct != null), t => t.ret_30d_pct),
      avg_mfe_30d_pct: avgOf(closed, t => t.mfe_30d_pct),
      avg_mae_7d_pct: avgOf(closed, t => t.mae_7d_pct),
      hold_swing_low_pct: +(closed.filter(t => t.held_swing_low_14d).length / n * 100).toFixed(1),
    };
  };

  let summary;
  if (yearSet) {
    summary = { [`years_${[...yearSet].join('_')}_${modeNorm}`]: summarize(trades) };
  } else if (modeNorm !== 'all') {
    summary = {
      [`is_2019_2022_${modeNorm}`]: summarize(trades.filter(t => t.year <= 2022)),
      ...(modeNorm === 'bear' ? { bear_2022: summarize(trades.filter(t => t.year === 2022)) } : {}),
      [`oos_2023_2026_${modeNorm}`]: summarize(trades.filter(t => t.year >= 2023)),
      ...(modeNorm === 'bear'
        ? { bear_2025_2026: summarize(trades.filter(t => t.year >= 2025)) }
        : { bull_2024_2025: summarize(trades.filter(t => t.year === 2024 || t.year === 2025)) }),
      [`all_${modeNorm}_2019_2026`]: summarize(trades),
    };
  } else {
    summary = {
      is_2019_2022: summarize(trades.filter(t => t.year <= 2022)),
      bear_2022: summarize(trades.filter(t => t.year === 2022)),
      oos_2023_2026: summarize(trades.filter(t => t.year >= 2023)),
      bull_2024_2025: summarize(trades.filter(t => t.mode === 'BULL' && (t.year === 2024 || t.year === 2025))),
      bear_2025_2026: summarize(trades.filter(t => t.mode === 'BEAR' && t.year >= 2025)),
      all_bull_mode: summarize(trades.filter(t => t.mode === 'BULL')),
      all_bear_mode: summarize(trades.filter(t => t.mode === 'BEAR')),
      full_2019_2026: summarize(trades),
    };
  }

  const out = { version: LTF_ALERT_VERSION, engine: 'ADAPTIVE_DUAL_REGIME_8H_SWING', mode: modeNorm, summary, trades };
  if (asJson) {
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.log(`=== BTC LTF ADAPTIVE BULL+BEAR SWING BACKTEST v${LTF_ALERT_VERSION} [mode=${modeNorm.toUpperCase()}] (Zero-Drift evaluateBottomingProcess) ===`);
    for (const [k, s] of Object.entries(summary)) {
      console.log(`${k.padEnd(20)} | N=${String(s.trades).padStart(2)} | WR=${String(s.win_rate_pct).padStart(5)}% | SwgAvg=${fmtSigned(s.avg_swing_pnl_pct, '%')} | PF=${String(s.profit_factor).padStart(6)} | 14D=${fmtSigned(s.avg_14d_pct, '%')} | 21D=${fmtSigned(s.avg_21d_pct, '%')} | 30D=${fmtSigned(s.avg_30d_pct, '%')} | MFE=${fmtSigned(s.avg_mfe_30d_pct, '%')} | MAE7=${fmtSigned(s.avg_mae_7d_pct, '%')} | HoldLow=${s.hold_swing_low_pct}%`);
    }
    console.log('\n--- SWING TRADE LEDGER (BULL = 14-30D ST(10,3) Trail | BEAR = 7-14D Wave-2 Spring -> TP +8.5% / 4H RSI>=65) ---');
    for (const t of trades) {
      console.log(`  ${t.close_utc} | [${t.mode}] ${t.path.padEnd(17)} | Entry ${fmtUsd(t.entry_usd).padStart(8)} (Low7D ${fmtUsd(t.swing_low_7d_usd)}, Stop ${fmtUsd(t.stop_loss_usd)}, Risk -${t.risk_pct}%) | 14D ${fmtSigned(t.ret_14d_pct, '%', 1).padStart(6)} | 21D ${fmtSigned(t.ret_21d_pct, '%', 1).padStart(6)} | MFE ${fmtSigned(t.mfe_30d_pct, '%', 1).padStart(6)} | MAE7 ${fmtSigned(t.mae_7d_pct, '%', 1).padStart(6)} | SwgPnL ${fmtSigned(t.swing_pnl_pct, '%', 1).padStart(6)} (${t.exit_reason})`);
    }
  }
  return out;
}

// ---------- Main CLI ----------
const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  const asJson = cli.json === 'true';
  if (cli['backtest-swing'] === 'true') {
    const years = cli.years
      ? String(cli.years).split(',').map(s => Number(s.trim())).filter(y => isFinite(y))
      : null;
    const mode = cli.mode || 'all';
    const cachePath = cli['cache-file'] || '/tmp/btc_audit_cache_2019_2026.json';
    await runSwingBottomBacktest({ years, mode, cachePath, asJson });
    process.exit(0);
  }
  const force = cli.force === 'true' || process.env.FORCE_NOTIFY === 'true';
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
  const bearPumpBartWatch = evaluateBearPumpBartWatch(micro, eng, feeds.bars4h);
  const weeklyOpenFakeout = evaluateWeeklyOpenFakeout(micro, eng, feeds.bars4h);
  const intraRangeW2Sweep = evaluateIntraRangeW2Sweep(micro, eng, feeds.bars4h);
  const spotBuyingReturn = evaluateSpotBuyingReturn(micro, eng, feeds.bars4h);
  const shortReloadGuard = evaluateShortReloadGuard(micro, eng, feeds.bars4h);
  const optionsExpiryPin = evaluateOptionsExpiryPin(micro, nowMs);
  const trappedLateShorts = evaluateTrappedLateShorts(micro, eng, feeds.bars4h);
  const trappedLateLongs = evaluateTrappedLateLongs(micro, eng, feeds.bars4h);
  const fundingBreadthRadar = evaluateMultiVenueFundingBreadth(micro, eng, feeds.bars4h);
  const bearMTopRollover = evaluateBearMTopRollover(micro, eng, feeds.bars4h);
  const bearRangeHighPurge = evaluateBearRangeHighPurge(micro, eng, feeds.bars4h);
  const retailShortCapitulation = evaluateRetailShortCapitulation(micro);
  const failedBreakdownSqueeze = evaluateFailedBreakdownSqueeze(micro, eng, feeds.bars4h);
  const swingMicroscope = evaluateSwingMicroscope(micro, eng, feeds.bars4h);
  const highBounceRocketRadar = evaluateHighBounceRocketRadar(micro, eng, feeds.bars4h);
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
      last_top_12h_bar_utc: firedKeys.has('TOP_PERP_US_DIV_CONFIRMED')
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
    bear_pump_bart_watch: bearPumpBartWatch,
    weekly_open_fakeout: weeklyOpenFakeout,
    intra_range_w2_sweep: intraRangeW2Sweep,
    spot_buying_return: spotBuyingReturn,
    short_reload_guard: shortReloadGuard,
    retail_short_capitulation: retailShortCapitulation,
    options_expiry_pin: optionsExpiryPin,
    trapped_late_shorts: trappedLateShorts,
    trapped_late_longs: trappedLateLongs,
    funding_breadth_radar: fundingBreadthRadar,
    bear_m_top_rollover: bearMTopRollover,
    bear_range_high_purge: bearRangeHighPurge,
    failed_breakdown_squeeze: failedBreakdownSqueeze,
    swing_microscope: swingMicroscope,
    high_bounce_rocket_radar: highBounceRocketRadar,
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
      cb_prem_closed_1h_bps: micro.cb_prem_closed_1h_bps,
      cb_prem_min24h_bps: micro.cb_prem_min24h_bps,
      cb_prem_min72h_bps: micro.cb_prem_min72h_bps,
      cb_prem_max24h_bps: micro.cb_prem_max24h_bps,
      cb_prem_improve24h_bps: micro.cb_prem_improve24h_bps,
      cb_prem_improve72h_bps: micro.cb_prem_improve72h_bps,
      cb_prem_drop24h_bps: micro.cb_prem_drop24h_bps,
      hl_cb_spread_bps: micro.hl_cb_spread_bps,
      binance_spot_delta_1h_btc: micro.binance_spot_delta_1h_btc,
      binance_spot_delta_live_1h_btc: micro.binance_spot_delta_live_1h_btc,
      bin_avg_1h_vol_24h_btc: micro.bin_avg_1h_vol_24h_btc,
      bin_spot_delta_1h_vol_ratio: micro.bin_spot_delta_1h_vol_ratio,
      bin_prior_24h_high_usd: micro.bin_prior_24h_high_usd,
      bin_spot_delta_4h_latest_btc: micro.bin_spot_delta_4h_latest_btc,
      bin_spot_delta_4h_live_btc: micro.bin_spot_delta_4h_live_btc,
      bin_spot_delta_4h_min16h_btc: micro.bin_spot_delta_4h_min16h_btc,
      bin_spot_delta_8h_z_live_est: micro.bin_spot_delta_8h_z_live_est,
      okx_funding_8h_pct: micro.okx_funding_8h_pct,
      okx_next_funding_8h_pct: micro.okx_next_funding_8h_pct,
      okx_prev_max24h_funding_8h_pct: micro.okx_prev_max24h_funding_8h_pct,
      okx_ls_1h: micro.okx_ls_1h,
      okx_top_pos_ls_1h: micro.okx_top_pos_ls_1h,
      okx_taker_1h_sell_m: micro.okx_taker_1h_sell_m,
      okx_taker_1h_buy_m: micro.okx_taker_1h_buy_m,
      okx_oi_usd_b: micro.okx_oi_usd_b,
      okx_oi_6h_chg_pct: micro.okx_oi_6h_chg_pct,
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
      gate_funding_8h_pct: micro.gate_funding_8h_pct,
      deribit_funding_8h_pct: micro.deribit_funding_8h_pct,
      htx_funding_8h_pct: micro.htx_funding_8h_pct,
      kraken_funding_8h_pct: micro.kraken_funding_8h_pct,
      binance_funding_8h_pct: micro.binance_funding_8h_pct,
      bybit_funding_8h_pct: micro.bybit_funding_8h_pct,
      funding_breadth: micro.funding_breadth,
      deribit_atm_iv_pct: micro.deribit_atm_iv_pct,
      deribit_otm_skew_pts: micro.deribit_otm_skew_pts,
      deribit_major_expiry: micro.deribit_major_expiry,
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
