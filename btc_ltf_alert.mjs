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

export const LTF_ALERT_VERSION = '1.2.0';

const DEFAULT_WATCH_LEVELS = [
  { price: 40800, id: 'BOTTOM_DEC5',    label: 'Bottom 5 Des ($40,8k)',              wickAlert: true,  side: 'DN' },
  { price: 43000, id: 'PUT_WALL_2',     label: 'Put Wall #2 ($43,0k)',               wickAlert: true,  side: 'DN' },
  { price: 43800, id: 'BID_ZONE_LO',    label: 'Batas Bawah Zona Bid ($43,8k)',      wickAlert: true,  side: 'DN' },
  { price: 44500, id: 'BID_ZONE_HI',    label: 'Batas Atas Zona Bid ($44,5k)',       wickAlert: true,  side: 'DN' },
  { price: 45000, id: 'PUT_WALL_1',     label: 'Put Wall #1 + Bid CB ($45,0k)',      wickAlert: true,  side: 'DN' },
  { price: 45500, id: 'SUPPORT_4H_ST',  label: 'Support 4H ST ($45,5k)',             wickAlert: true,  side: 'DN' },
  { price: 48272, id: 'LH_1H_BREAK',    label: 'Lower High 1H ($48,27k)',            wickAlert: false, side: 'UP' },
  { price: 48764, id: 'RANGE_24H_HI',   label: 'Puncak Range ($48,76k)',             wickAlert: false, side: 'UP' },
  { price: 50000, id: 'STRIKE_50K',     label: 'Tembok Opsi $50k',                   wickAlert: true,  side: 'UP' },
  { price: 50488, id: 'H4_ST_WALL',     label: 'Garis 4H ST ($50,49k)',              wickAlert: true,  side: 'UP' },
  { price: 51760, id: 'REALIZED_PRICE', label: 'Realized Price ($51,76k)',           wickAlert: true,  side: 'UP' },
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

async function safeJson(url, timeoutMs = 8000) {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': 'btc-ltf-alert/1.0' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function fetchMicrostructure(spotRef) {
  const [okx1h, okxFund, okxLs, okxTopPos, okxTk, cbSpot, binSpot, bin1h, derOpts] = await Promise.all([
    safeJson('https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=1H&limit=30'),
    safeJson('https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=BTC&period=1H'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/contracts/long-short-position-ratio-contract-top-trader?instId=BTC-USDT-SWAP&period=1H'),
    safeJson('https://www.okx.com/api/v5/rubik/stat/taker-volume?ccy=BTC&instType=CONTRACTS&period=1H'),
    safeJson('https://api.exchange.coinbase.com/products/BTC-USD/ticker'),
    safeJson('https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT'),
    safeJson('https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=3'),
    safeJson('https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option'),
  ]);

  // Parse closed 1H candles from OKX (confirm === '1')
  const raw1h = Array.isArray(okx1h?.data) ? okx1h.data : [];
  const closed1h = raw1h
    .filter(x => x[8] === '1')
    .map(x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] }))
    .sort((a, b) => a.t - b.t);
  const live1hRow = raw1h.find(x => x[8] === '0');
  const liveSpot = live1hRow ? +live1hRow[4] : (binSpot?.price ? +binSpot.price : spotRef);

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

  // Latest closed Binance 1H Spot Taker Delta (buyVol - sellVol in BTC)
  let binSpotDelta1h = null;
  if (Array.isArray(bin1h) && bin1h.length >= 2) {
    const nowT = Date.now();
    const closedBin = bin1h.filter(k => nowT > k[6]);
    const bLast = closedBin.length ? closedBin[closedBin.length - 1] : bin1h[bin1h.length - 2];
    if (bLast) binSpotDelta1h = +(2 * +bLast[9] - +bLast[5]).toFixed(0);
  }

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

  return {
    live_spot_usd: liveSpot,
    closed_1h_bars: closed1h,
    cb_prem_usd: cbPremUsd,
    cb_prem_bps: cbPremBps,
    okx_funding_8h_pct: fundingPct,
    okx_ls_1h: lsRatio,
    okx_top_pos_ls_1h: topPosLs,
    okx_taker_1h_sell_m: tkSellM,
    okx_taker_1h_buy_m: tkBuyM,
    binance_spot_delta_1h_btc: binSpotDelta1h,
    deribit_atm_iv_pct: deribitAtmIv,
    deribit_otm_skew_pts: deribitSkewPts,
  };
}

function loadState(statePath) {
  const empty = {
    last_bar_utc: null,
    last_price_usd: null,
    last_1h_st_dir: null,
    last_4h_st_dir: null,
    last_cb_prem_bps: null,
    last_skew_pts: null,
    last_top_pos_ls: null,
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
      last_cb_prem_bps: parsed.last_cb_prem_bps ?? null,
      last_skew_pts: parsed.last_skew_pts ?? null,
      last_top_pos_ls: parsed.last_top_pos_ls ?? null,
      last_fired_ms: parsed.last_fired_ms && typeof parsed.last_fired_ms === 'object' ? parsed.last_fired_ms : {},
    };
  } catch {
    return empty;
  }
}

export function evaluateHourlyAlerts({ eng, prev4hEng, micro, state, watchLevels, cooldownHours = 6, nowMs = Date.now() }) {
  const h1 = eng.ltf_1h_hud;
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

  return alerts;
}

export function buildTelegramHtml({ eng, micro, alerts, isManualForce = false }) {
  const h1 = eng.ltf_1h_hud;
  const m30 = eng.ltf_30m_hud;
  const h4 = eng.htf_4h_anchor;
  const cp = eng.calibrated_probability_hud;
  const h48 = cp?.horizons?.h48;
  const race = cp?.custom_barrier_race;
  const bars1h = micro.closed_1h_bars || [];
  const curr1h = bars1h.length ? bars1h[bars1h.length - 1] : null;
  const chg1h = curr1h ? ((curr1h.c - curr1h.o) / curr1h.o) * 100 : null;

  const header = alerts.length > 0
    ? `🚨 <b>BTC 1H LTF ALERT (${alerts.length} Pemicu)</b>`
    : (isManualForce ? `📊 <b>BTC 1H LTF CHECK (Manual)</b>` : `📊 <b>BTC 1H LTF HUD</b>`);

  const lines = [
    header,
    `🕒 <code>${escHtml(toWibLabel(eng.decision_timestamp_utc))}</code> | Live: <b>${fmtUsd(micro.live_spot_usd)}</b>`,
    '',
  ];

  if (alerts.length > 0) {
    lines.push('<b>Pemicu Aktif:</b>');
    for (const a of alerts) {
      lines.push(`• <b>${escHtml(a.title)}</b>`);
      lines.push(`  ${escHtml(a.detail)}`);
    }
    lines.push('');
  } else {
    lines.push('• <i>Tidak ada pemicu baru yang pecah pada close 1H ini.</i>', '');
  }

  if (curr1h) {
    lines.push(
      `<b>Candle 1H Terakhir:</b>`,
      `O ${fmtUsd(curr1h.o)} | H ${fmtUsd(curr1h.h)} | L ${fmtUsd(curr1h.l)} | C <b>${fmtUsd(curr1h.c)}</b> (${fmtSigned(chg1h, '%')})`,
      ''
    );
  }

  lines.push(
    `<b>Struktur Multi-TF:</b>`,
    `• 4H Anchor: <b>${h4.regime_4h}</b> | ST ${h4.supertrend_dir} @ ${fmtUsd(h4.supertrend_line_usd)} | E1B: <code>${h4.e1b_long_only_status}</code>`,
    `• 1H Shield: ST <b>${h1.supertrend_10_3_dir}</b> @ ${fmtUsd(h1.supertrend_line_usd)} (${fmtSigned(h1.supertrend_dist_pct, '%', 2)}) | EMA50 ${fmtUsd(h1.ema50_usd)}`,
    `• 30m State: ST <b>${m30.supertrend_10_3_dir}</b> @ ${fmtUsd(m30.supertrend_line_usd)} | <code>${m30.squeeze_state}</code>`,
    ''
  );

  const tkStr = (micro.okx_taker_1h_sell_m != null && micro.okx_taker_1h_buy_m != null)
    ? `Sell $${micro.okx_taker_1h_sell_m}M vs Buy $${micro.okx_taker_1h_buy_m}M`
    : 'n/a';
  lines.push(
    `<b>Jeroan Live:</b>`,
    `• CB Prem: <b>${fmtSigned(micro.cb_prem_bps, ' bps', 1)}</b> (${fmtSigned(micro.cb_prem_usd, ' USD', 1)}) | Bin SpotΔ: <b>${fmtSigned(micro.binance_spot_delta_1h_btc, ' BTC', 0)}</b>`,
    `• OKX Fund: <b>${fmtSigned(micro.okx_funding_8h_pct, '%', 4)}</b> | Ret L/S: ${micro.okx_ls_1h ?? 'n/a'} | Whale TopPos: <b>${micro.okx_top_pos_ls_1h ?? 'n/a'}</b>`,
    `• Taker 1H: ${tkStr}`,
    `• Deribit IV: ${micro.deribit_atm_iv_pct ?? 'n/a'}% | OTM Skew: ${micro.deribit_otm_skew_pts ?? 'n/a'} pts`,
    ''
  );

  if (h48) {
    lines.push(
      `<b>Kalibrasi v1.1.0 (Vol ${cp.implied_annual_vol_pct}%):</b>`,
      `• 48H Pullback: p50 ${fmtUsd(h48.pullback_quantiles_usd.median_p50)} | p75 ${fmtUsd(h48.pullback_quantiles_usd.p75)}`
    );
    if (race) {
      lines.push(
        `• Lomba ${fmtUsd(race.target_up_usd)} vs ${fmtUsd(race.target_dn_usd)}: <b>${race.prob_hit_up_first_pct}% vs ${race.prob_hit_dn_first_pct}%</b> (Touch48H: ${race.touch_up_48h_pct}% / ${race.touch_dn_48h_pct}%)`
      );
    }
    lines.push('');
  }

  lines.push(`<i>${escHtml(eng.tactical_hud_note)}</i>`);
  lines.push(`<i>BTC LTF Alert v${LTF_ALERT_VERSION} • Bukan nasihat keuangan.</i>`);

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
    : evaluateHourlyAlerts({ eng, prev4hEng, micro, state, watchLevels, cooldownHours, nowMs });

  const shouldAlert = force || alerts.length > 0;
  const telegramHtml = buildTelegramHtml({ eng, micro, alerts, isManualForce: force && alerts.length === 0 });

  // Persist updated cooldown state (skip if --dry-run)
  let stateSaved = false;
  if (statePath && !dryRun) {
    const nextState = {
      last_bar_utc: eng.decision_timestamp_utc,
      last_price_usd: micro.live_spot_usd ?? eng.price_usd,
      last_1h_st_dir: eng.ltf_1h_hud.supertrend_10_3_dir,
      last_4h_st_dir: eng.htf_4h_anchor.supertrend_dir,
      last_cb_prem_bps: micro.cb_prem_bps,
      last_skew_pts: micro.deribit_otm_skew_pts,
      last_top_pos_ls: micro.okx_top_pos_ls_1h,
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
    h1_st: { dir: eng.ltf_1h_hud.supertrend_10_3_dir, line: eng.ltf_1h_hud.supertrend_line_usd, flipped: eng.ltf_1h_hud.supertrend_flipped_this_bar },
    h4_st: { dir: eng.htf_4h_anchor.supertrend_dir, line: eng.htf_4h_anchor.supertrend_line_usd, e1b: eng.htf_4h_anchor.e1b_long_only_status },
    microstructure: {
      cb_prem_usd: micro.cb_prem_usd,
      cb_prem_bps: micro.cb_prem_bps,
      binance_spot_delta_1h_btc: micro.binance_spot_delta_1h_btc,
      okx_funding_8h_pct: micro.okx_funding_8h_pct,
      okx_ls_1h: micro.okx_ls_1h,
      okx_top_pos_ls_1h: micro.okx_top_pos_ls_1h,
      okx_taker_1h_sell_m: micro.okx_taker_1h_sell_m,
      okx_taker_1h_buy_m: micro.okx_taker_1h_buy_m,
      deribit_atm_iv_pct: micro.deribit_atm_iv_pct,
      deribit_otm_skew_pts: micro.deribit_otm_skew_pts,
    },
    state_saved: stateSaved,
    telegram_html: telegramHtml,
  };

  if (asJson) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(telegramHtml.replace(/<[^>]+>/g, ''));
  }
}
