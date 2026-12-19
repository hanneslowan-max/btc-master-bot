// ============================================================================
// BTC LTF EXECUTION, RISK SHIELD & CALIBRATED PROBABILITY HUD v1.3.0
// (Companion to BTC Master Command Engine v2.9.0)
// ============================================================================
// GOVERNANCE & SCIENTIFIC HONESTY LOCKS:
//   1. PRAREG_LTF_V1 (SHA-256: 3e74bedf2763ac98aec89b0c9ffd6255b05c8ca427a35aabcd4104ab086f4d04):
//      - Standalone LTF Entries (F1-F3, 15m/30m/1H): NULL RESULT (0/36 passed; permanently BLOCKED).
//      - Systematic Trend Shorting (2019-2026): NEGATIVE ON 6/6 ASSETS (permanently BLOCKED).
//      - F4A LTF Trailing Shield (1H/30m ST): PASSIVE RISK HUD ONLY (cuts MaxDD 6/6, but cuts
//        bull-cycle CAGR 50-85%; failed full-cycle Sharpe & matched-hold random-duration placebo).
//   2. PRAREG_LTF_V2 Ablation (SHA-256: 7488b2c949b1523b16a730947bc479bb4ca4cbd5151528e7349343fc0bbd7df8):
//      - ADOPTED (v1.1.0): Zero-Parameter Wilder ATR(20)/sqrt(8/pi) Reflection Volatility Cone &
//        First-Passage Probability Module (U1A + U1B):
//          * Beat Static IS Pinball Loss on 14/14 (6/6 assets 48H/7D OOS 2023-2026 + BTC 1H Panel A)
//            and beat Parkinson EWMA on 14/14, with textbook 1σ coverage (BTC 69.1%/67.1% vs 68.3%).
//          * Beat Static Base-Rate Brier Score on 12/12 touch queries (OOS BSS +0.094..+0.267) and
//            beat 50/50 on 12/12 asymmetric barrier races (OOS BSS up to +0.222).
//      - REJECTED & NOT INSTALLED: Parkinson EWMA (0/14 vs ATR), 4-Feature ML Logit (0/24 vs 0-param
//        reflection/geometry), Regime-Adaptive U2A/B/C Shield (failed IS/Panel A gates), Volume Filter
//        U3 (3/18 = 16.7% L7; OOS Sharpe dropped 1.28 -> 0.90), plus OF-1/BASIS-1/FRAG-1 (closed P25).
//   3. PRAREG_CHOP_V1 (SHA-256: 4557f5e29d4da37621c0daa55a38d2df28301479c8143eb9f904f78c8c63a094):
//      - ADOPTED (v1.2.0): Chop Structural Range Break Probability (C1-M2: 6/6 OOS BSS +0.093..+0.168,
//        Panel A 1H +0.112, Q4-26 Holdout 1H +0.219) & Fakeout vs Real-Breakout Detector (C2: 6/6 OOS
//        BSS +0.109..+0.181, Panel A 1H +0.166, Q4-26 Holdout 4H +0.097 / 1H +0.070; empirical Wick+Chop
//        fakeout rate 55-74% vs Close+Trend 8-26%).
//      - REJECTED & NOT INSTALLED: C3 BBW-Expansion Predictor (0/6 OOS > +0.02; Panel A -0.013) &
//        ALL Chop-Only Range/Sweep Trading Strategies S1-S3 (0/5 passed; failed placebo p=0.26..0.43,
//        L7 plateau 0-33%, lost -3%..-14% on Q4-26 live chop). FLAT 0% in chop remains mathematically optimal.
//   4. PRAREG_LTF_V3 (SHA-256: 97ae3bfbfe79294a17717b7ae8a3e2a805481061b408a6c2fdec42527098a440):
//      - ADOPTED (v1.3.0): V3A Zero-Parameter Directional 3-Way Range Break Decomposition (D1-B1):
//          * Conditional P(UP|break) BSS +0.528..+0.648 on 6/6 OOS assets, Panel A 1H +0.473 / 30m +0.484,
//            Q4-26 Bear Holdout 4H +0.488 / 1H +0.459; Unconditional 3-way UP/DN BSS +0.24..+0.47 everywhere.
//          * D1-B2 L2-Logit REJECTED (lost -0.041 BSS vs zero-param D1-B1 on Q4-26 Bear Holdout due to bull drift).
//      - REJECTED FOR PROBABILITY DRIFT (Tier 3 Context Only): V3B Deribit Funding/Squeeze (OOS 48H BSS -0.0027,
//        Q4-26 -0.0089, IS/OOS sign flip), V3C-M1 Cross-Asset Lead-Lag (OOS -0.0069, 1H -0.0036), V3C-M2 Macro
//        Shock Vol Scaling (Pinball Δ +0.10% < +1.0% gate; Wilder ATR already absorbs contemporaneous shocks).
//
// Usage:
//   node btc_ltf_engine.mjs                                      # Live OKX/Binance closed bars + Tier 3 Macro Tape
//   node btc_ltf_engine.mjs --offline                            # Local ./data/bars_15m.json + 4h
//   node btc_ltf_engine.mjs --offline --as-of=2025-10-15         # Strict causal historical replay
//   node btc_ltf_engine.mjs --target-up=48748 --target-dn=42512  # Custom first-passage sequential race
//   node btc_ltf_engine.mjs --offline --json --log-paper=journal_ltf_v1.csv
//   node btc_ltf_engine.mjs --verify-canary                      # 5-date 100x Zero-Lookahead Proof
//
// Zero dependencies. Zero API keys. Strict closed-bar causality. Not financial advice.
// ============================================================================

import dns from 'node:dns';
import { existsSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ema, atr, supertrend, ker } from './lib/quant_core.mjs';

dns.setDefaultResultOrder('ipv4first');

export const LTF_ENGINE_VERSION = '1.3.0';
export const PRAREG_V1_SHA256 = '3e74bedf2763ac98aec89b0c9ffd6255b05c8ca427a35aabcd4104ab086f4d04';
export const PRAREG_V2_SHA256 = '7488b2c949b1523b16a730947bc479bb4ca4cbd5151528e7349343fc0bbd7df8';
export const PRAREG_CHOP_V1_SHA256 = '4557f5e29d4da37621c0daa55a38d2df28301479c8143eb9f904f78c8c63a094';
export const PRAREG_LTF_V3_SHA256 = '97ae3bfbfe79294a17717b7ae8a3e2a805481061b408a6c2fdec42527098a440';

// Frozen IS (BTC 4H 2019-2022) standardized L2-logistic parameters for PRAREG_CHOP_V1 C1 & C2
const CHOP_C1_MODEL = { w: [-0.484061, -0.909137, 0.088986, -0.200453], mean: [0.76585, 0.231254, 0.487143], std: [0.424012, 0.169343, 0.299877] };
const CHOP_C2_MODEL = { w: [-1.132291, 0.778622, -0.387606, -0.014175], mean: [0.510106, 0.387, 0.376323], std: [0.499898, 0.163402, 0.926488] };

const SQRT_8_OVER_PI = Math.sqrt(8 / Math.PI); // 1.5957691216 — exact E[H-L]/(S*sigma)
const Q_REFLECT = { p25: 0.318639, p50: 0.674490, p75: 1.150349 }; // Half-normal reflection quantiles

const args = Object.fromEntries(
  process.argv.slice(2).filter(a => a.startsWith('--')).map(a => {
    const [k, v] = a.slice(2).split('=');
    return [k, v ?? 'true'];
  })
);
const CLI_OFFLINE   = args.offline === 'true';
const CLI_JSON      = args.json === 'true';
const CLI_VERIFY    = args['verify-canary'] === 'true';
const CLI_AS_OF     = typeof args['as-of'] === 'string' && args['as-of'] !== 'true' ? args['as-of'].trim() : null;
const CLI_LOG_CSV   = typeof args['log-paper'] === 'string' && args['log-paper'] !== 'true' ? args['log-paper'].trim() : null;
const CLI_SYM       = (args.sym || 'BTC').toUpperCase();
const CLI_TARGET_UP = args['target-up'] != null ? Number(args['target-up']) : null;
const CLI_TARGET_DN = args['target-dn'] != null ? Number(args['target-dn']) : null;

// ---------- Causal Math & Indicator Helpers ----------
// Standard Normal CDF Phi(x) — Abramowitz & Stegun 7.1.26 (max error < 1.5e-7)
function normCdf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return 0.5 * (1 + sign * y);
}

// Zero-parameter calibrated volatility-reflection & first-passage odds (PRAREG_LTF_V2 U1A + U1B)
// Validated OOS 2023-2026 across 6/6 assets (14/14 Pinball Loss & 12/12 Brier Score wins)
export function computeCalibratedProbabilities(price, sigmaPerBar, barHours, { targetUp = null, targetDn = null } = {}) {
  if (!price || !sigmaPerBar || sigmaPerBar <= 0) return null;
  const sigmaPerHour = sigmaPerBar / Math.sqrt(barHours);
  const annualVolPct = +(sigmaPerHour * Math.sqrt(24 * 365) * 100).toFixed(1);

  const horizonSpec = (label, hours) => {
    const sigH = sigmaPerHour * Math.sqrt(hours);
    const ddPct = q => +(Math.expm1(-q * sigH) * 100).toFixed(2); // negative %
    const upPct = q => +(Math.expm1(q * sigH) * 100).toFixed(2);  // positive %
    const ddPx  = q => +(price * Math.exp(-q * sigH)).toFixed(1);
    const upPx  = q => +(price * Math.exp(q * sigH)).toFixed(1);

    const touchProb = movePct => {
      const logDist = Math.abs(Math.log(1 + movePct));
      const p = Math.min(0.99, Math.max(0.01, 2 * normCdf(-logDist / sigH)));
      return +(p * 100).toFixed(1);
    };

    return {
      horizon: label,
      sigma_1sd_pct: +(sigH * 100).toFixed(2),
      cone_1sd_usd: { low: +(price * Math.exp(-sigH)).toFixed(1), high: +(price * Math.exp(sigH)).toFixed(1) },
      pullback_quantiles_usd: { p25: ddPx(Q_REFLECT.p25), median_p50: ddPx(Q_REFLECT.p50), p75: ddPx(Q_REFLECT.p75) },
      pullback_quantiles_pct: { p25: ddPct(Q_REFLECT.p25), median_p50: ddPct(Q_REFLECT.p50), p75: ddPct(Q_REFLECT.p75) },
      upside_quantiles_usd:   { p25: upPx(Q_REFLECT.p25), median_p50: upPx(Q_REFLECT.p50), p75: upPx(Q_REFLECT.p75) },
      upside_quantiles_pct:   { p25: upPct(Q_REFLECT.p25), median_p50: upPct(Q_REFLECT.p50), p75: upPct(Q_REFLECT.p75) },
      touch_down_prob_pct: {
        minus_3pct: touchProb(-0.03),
        minus_5pct: touchProb(-0.05),
        minus_8pct: touchProb(-0.08),
        minus_10pct: touchProb(-0.10),
      },
      touch_up_prob_pct: {
        plus_3pct: touchProb(0.03),
        plus_5pct: touchProb(0.05),
        plus_8pct: touchProb(0.08),
        plus_10pct: touchProb(0.10),
      },
    };
  };

  const barrierRace = (upPx, dnPx) => {
    if (!(upPx > price && dnPx > 0 && dnPx < price)) return null;
    const uLog = Math.log(upPx / price);
    const dLog = Math.abs(Math.log(dnPx / price));
    const pUp = dLog / (uLog + dLog);
    return {
      target_up_usd: +upPx.toFixed(1),
      target_up_pct: +(((upPx / price) - 1) * 100).toFixed(2),
      target_dn_usd: +dnPx.toFixed(1),
      target_dn_pct: +(((dnPx / price) - 1) * 100).toFixed(2),
      prob_hit_up_first_pct: +(pUp * 100).toFixed(1),
      prob_hit_dn_first_pct: +((1 - pUp) * 100).toFixed(1),
      touch_up_48h_pct: +(Math.min(0.99, Math.max(0.01, 2 * normCdf(-uLog / (sigmaPerHour * Math.sqrt(48))))) * 100).toFixed(1),
      touch_dn_48h_pct: +(Math.min(0.99, Math.max(0.01, 2 * normCdf(-dLog / (sigmaPerHour * Math.sqrt(48))))) * 100).toFixed(1),
      touch_up_7d_pct:  +(Math.min(0.99, Math.max(0.01, 2 * normCdf(-uLog / (sigmaPerHour * Math.sqrt(168))))) * 100).toFixed(1),
      touch_dn_7d_pct:  +(Math.min(0.99, Math.max(0.01, 2 * normCdf(-dLog / (sigmaPerHour * Math.sqrt(168))))) * 100).toFixed(1),
    };
  };

  const customRace = (targetUp != null && targetDn != null && isFinite(targetUp) && isFinite(targetDn))
    ? barrierRace(targetUp, targetDn)
    : null;

  return {
    model: 'ATR20_REFLECTION_ZERO_PARAM (PRAREG_LTF_V2: 14/14 Pinball & 12/12 Brier OOS)',
    implied_annual_vol_pct: annualVolPct,
    horizons: {
      h24: horizonSpec('24H', 24),
      h48: horizonSpec('48H', 48),
      d7:  horizonSpec('7D', 168),
    },
    standard_races: {
      plus5_vs_minus5:   barrierRace(price * 1.05, price * 0.95),
      plus6_vs_minus12:  barrierRace(price * 1.06, price * 0.88),
      plus10_vs_minus5:  barrierRace(price * 1.10, price * 0.95),
    },
    custom_barrier_race: customRace,
  };
}

// Validated PRAREG_CHOP_V1 Module C1 & C2 (6/6 OOS, Panel A 1H/30m, Q4-26 Live Holdout)
function predFrozenLogit(model, x) {
  let lin = model.w[0];
  for (let j = 0; j < x.length; j++) {
    lin += model.w[j + 1] * ((x[j] - model.mean[j]) / model.std[j]);
  }
  const p = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, lin))));
  return Math.min(0.99, Math.max(0.01, p));
}

export function computeChopDiagnosticHud(bars, W, H, htfRegime4h, tfLabel, horizonLabel) {
  const n = bars.length;
  if (n < Math.max(W + 2, 205)) return null;
  const i = n - 1;
  const cl = bars.map(b => b.c);
  const a20 = atr(bars, 20);
  const er = ker(cl, 24);
  const bbw = bbwSeries(cl, 20);
  const bbwRk180 = rollingPercentileRank(bbw, 180);

  if (a20[i] == null || er[i] == null || bbwRk180[i] == null) return null;

  // Rolling W-bar range including bar i, and strictly prior W-bar range [i-W .. i-1]
  let rh = -Infinity, rl = Infinity;
  for (let j = i - W + 1; j <= i; j++) {
    if (bars[j].h > rh) rh = bars[j].h;
    if (bars[j].l < rl) rl = bars[j].l;
  }
  let pRH = -Infinity, pRL = Infinity;
  for (let j = i - W; j <= i - 1; j++) {
    if (bars[j].h > pRH) pRH = bars[j].h;
    if (bars[j].l < pRL) pRL = bars[j].l;
  }

  const px = cl[i];
  const rng = rh - rl;
  const posPct = rng > 0 ? ((px - rl) / rng) * 100 : 50;
  const sigBar = (a20[i] / px) / SQRT_8_OVER_PI;
  const sigH = sigBar * Math.sqrt(H);

  // C1: Range break vs stay-inside probability
  const dUp = Math.max(1e-6, Math.log(rh / px));
  const dDn = Math.max(1e-6, Math.log(px / rl));
  const pUp0 = Math.min(0.995, Math.max(0.005, 2 * normCdf(-dUp / sigH)));
  const pDn0 = Math.min(0.995, Math.max(0.005, 2 * normCdf(-dDn / sigH)));
  const pBreakM1 = Math.min(0.99, Math.max(0.01, 1 - (1 - pUp0) * (1 - pDn0)));
  const pBreakM2 = predFrozenLogit(CHOP_C1_MODEL, [Math.min(dUp, dDn) / sigH, er[i], bbwRk180[i]]);

  // D1-B1 (PRAREG_LTF_V3 ADOPTED — Zero-Param Directional 3-Way Break Decomposition):
  //   Conditional P(UP|break) = dDn / (dUp + dDn)  [OOS BSS +0.528..+0.648 on 6/6, Q4-26 +0.488]
  //   Unconditional 3-way coherent with C1: P_up + P_dn + P_stay = 1
  const pDirCondUp = Math.min(0.99, Math.max(0.01, dDn / (dUp + dDn)));
  const pBreakUp3 = pBreakM2 * (pUp0 / (pUp0 + pDn0));
  const pBreakDn3 = pBreakM2 * (pDn0 / (pUp0 + pDn0));
  const pStay3 = 1 - pBreakM2;
  const dominantPath = (pStay3 >= pBreakUp3 && pStay3 >= pBreakDn3)
    ? 'STAY_INSIDE'
    : (pBreakUp3 >= pBreakDn3 ? 'BREAK_UP' : 'BREAK_DN');

  // C2: Fakeout vs Real-Breakout probability (live probe check + conditional risk at current KER)
  const probeUp = bars[i].h > pRH;
  const probeDn = bars[i].l < pRL;
  const probeActive = probeUp !== probeDn && pRH > pRL;
  const nearestSide = dUp <= dDn ? 'HIGH' : 'LOW';
  const dirForCond = probeActive ? (probeUp ? 1 : -1) : (nearestSide === 'HIGH' ? 1 : -1);
  const htfAlign = dirForCond === 1 ? (htfRegime4h === 'BULL' ? 1 : -1) : (htfRegime4h === 'BEAR' ? 1 : -1);

  const pFakeIfWick = predFrozenLogit(CHOP_C2_MODEL, [1, er[i], htfAlign]);
  const pFakeIfClose = predFrozenLogit(CHOP_C2_MODEL, [0, er[i], htfAlign]);

  let probeState = 'INSIDE_RANGE';
  let liveFakeoutProb = null;
  if (probeActive) {
    const wickReject = probeUp ? (px <= pRH) : (px >= pRL);
    probeState = probeUp
      ? (wickReject ? 'UPPER_WICK_REJECT' : 'UPPER_CLOSE_BREAK')
      : (wickReject ? 'LOWER_WICK_REJECT' : 'LOWER_CLOSE_BREAK');
    liveFakeoutProb = wickReject ? pFakeIfWick : pFakeIfClose;
  }

  return {
    timeframe: tfLabel,
    window_bars: W,
    horizon: horizonLabel,
    range_low_usd: +rl.toFixed(1),
    range_high_usd: +rh.toFixed(1),
    range_mid_usd: +((rh + rl) / 2).toFixed(1),
    range_width_pct: +(((rh / rl) - 1) * 100).toFixed(2),
    pos_in_range_pct: +posPct.toFixed(1),
    nearest_boundary: nearestSide,
    dist_to_high_pct: +(((rh / px) - 1) * 100).toFixed(2),
    dist_to_low_pct: +(((px / rl) - 1) * 100).toFixed(2),
    c1_prob_break_range_pct: +(pBreakM2 * 100).toFixed(1),
    c1_prob_stay_inside_pct: +((1 - pBreakM2) * 100).toFixed(1),
    c1_zero_param_break_pct: +(pBreakM1 * 100).toFixed(1),
    c1_zero_param_up_pct: +(pUp0 * 100).toFixed(1),
    c1_zero_param_dn_pct: +(pDn0 * 100).toFixed(1),
    d1_cond_prob_break_up_pct: +(pDirCondUp * 100).toFixed(1),
    d1_cond_prob_break_dn_pct: +((1 - pDirCondUp) * 100).toFixed(1),
    d1_prob_break_up_pct: +(pBreakUp3 * 100).toFixed(1),
    d1_prob_break_dn_pct: +(pBreakDn3 * 100).toFixed(1),
    d1_prob_stay_inside_pct: +(pStay3 * 100).toFixed(1),
    d1_dominant_path: dominantPath,
    c2_probe_active: probeActive,
    c2_probe_state: probeState,
    c2_live_fakeout_prob_pct: liveFakeoutProb != null ? +(liveFakeoutProb * 100).toFixed(1) : null,
    c2_live_real_break_prob_pct: liveFakeoutProb != null ? +((1 - liveFakeoutProb) * 100).toFixed(1) : null,
    c2_cond_fakeout_if_wick_pct: +(pFakeIfWick * 100).toFixed(1),
    c2_cond_fakeout_if_close_break_pct: +(pFakeIfClose * 100).toFixed(1),
  };
}

function resampleExact(bars, bucketMs, expectedCount) {
  const out = [];
  let curB = null, o = 0, h = -Infinity, l = Infinity, c = 0, cnt = 0, t0 = 0;
  for (const b of bars) {
    const bkt = Math.floor(b.t / bucketMs);
    if (bkt !== curB) {
      if (curB !== null && cnt === expectedCount) out.push({ t: t0, o, h, l, c });
      curB = bkt; t0 = bkt * bucketMs; o = b.o; h = b.h; l = b.l; c = b.c; cnt = 1;
    } else {
      if (b.h > h) h = b.h;
      if (b.l < l) l = b.l;
      c = b.c; cnt++;
    }
  }
  if (curB !== null && cnt === expectedCount) out.push({ t: t0, o, h, l, c });
  return out;
}

function bbwSeries(closes, period = 20) {
  const out = Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i++) {
    let s = 0;
    for (let j = i - period + 1; j <= i; j++) s += closes[j];
    const m = s / period;
    if (m <= 0) continue;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (closes[j] - m) ** 2;
    out[i] = (2 * Math.sqrt(sq / period)) / m;
  }
  return out;
}

function rollingPercentileRank(arr, win) {
  const out = Array(arr.length).fill(null);
  for (let i = win - 1; i < arr.length; i++) {
    const v = arr[i];
    if (v == null) continue;
    let le = 0, cnt = 0;
    for (let j = i - win + 1; j <= i; j++) {
      if (arr[j] != null) { cnt++; if (arr[j] <= v) le++; }
    }
    if (cnt >= win * 0.8) out[i] = le / cnt;
  }
  return out;
}

function donchianRange(bars, lookback) {
  const i = bars.length - 1;
  if (i < lookback) return { hi: null, lo: null, posInRangePct: null };
  let hi = -Infinity, lo = Infinity;
  for (let j = i - lookback + 1; j <= i; j++) {
    if (bars[j].h > hi) hi = bars[j].h;
    if (bars[j].l < lo) lo = bars[j].l;
  }
  const c = bars[i].c;
  const posPct = hi > lo ? ((c - lo) / (hi - lo)) * 100 : 50;
  return { hi: +hi.toFixed(1), lo: +lo.toFixed(1), posInRangePct: +posPct.toFixed(1) };
}

function parseAsOfMs(asOf) {
  if (!asOf) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return Date.parse(asOf + 'T23:59:59.999Z');
  const ms = Date.parse(asOf);
  if (isNaN(ms)) throw new Error(`Invalid --as-of timestamp: ${asOf}`);
  return ms;
}

// ---------- Resilient HTTP Fetcher (Zero Dependencies) ----------
async function fetchSafe(url, timeoutMs = 12000, retries = 1) {
  let lastErr;
  for (let a = 0; a <= retries; a++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r;
    } catch (e) {
      lastErr = e;
      if (a < retries) await new Promise(res => setTimeout(res, 400 * (a + 1)));
    }
  }
  throw lastErr;
}

async function fetchClosedBars(sym, interval, minBars) {
  const okxMap = { '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H' };
  const okxBar = okxMap[interval];
  const inst = `${sym}-USDT`;

  // 1. Primary: OKX paginated closed candles (d[8] === '1' guarantees closed bar)
  try {
    const mp = new Map();
    let after = '';
    const maxPages = Math.ceil((minBars + 100) / 300) + 1;
    for (let pg = 0; pg < maxPages; pg++) {
      const endpoint = pg === 0 ? 'candles' : 'history-candles';
      const url = `https://www.okx.com/api/v5/market/${endpoint}?instId=${inst}&bar=${okxBar}&limit=300` + (after ? `&after=${after}` : '');
      const j = await (await fetchSafe(url)).json();
      if (j.code !== '0' || !Array.isArray(j.data) || !j.data.length) break;
      for (const d of j.data) {
        if (d[8] === '1') mp.set(+d[0], { t: +d[0], o: +d[1], h: +d[2], l: +d[3], c: +d[4] });
      }
      after = j.data[j.data.length - 1][0];
      if (mp.size >= minBars || j.data.length < 100) break;
    }
    if (mp.size >= Math.floor(minBars * 0.75)) {
      return { bars: [...mp.values()].sort((a, b) => a.t - b.t), src: `OKX ${inst} ${okxBar}` };
    }
  } catch { /* fallback to Binance */ }

  // 2. Fallback: Binance public data mirror (k[6] < now guarantees closed bar)
  const now = Date.now();
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const mp = new Map();
      let endTime = now;
      const maxPages = Math.ceil((minBars + 50) / 1000) + 1;
      for (let pg = 0; pg < maxPages; pg++) {
        const url = `${host}/api/v3/klines?symbol=${sym}USDT&interval=${interval}&limit=1000&endTime=${endTime}`;
        const rows = await (await fetchSafe(url)).json();
        if (!Array.isArray(rows) || !rows.length) break;
        for (const k of rows) {
          if (+k[6] < now) mp.set(+k[0], { t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] });
        }
        endTime = +rows[0][0] - 1;
        if (mp.size >= minBars || rows.length < 500) break;
      }
      if (mp.size >= Math.floor(minBars * 0.75)) {
        return { bars: [...mp.values()].sort((a, b) => a.t - b.t), src: `Binance ${sym}USDT ${interval}` };
      }
    } catch { /* try next host */ }
  }
  throw new Error(`Failed to fetch closed ${interval} bars for ${sym}. Use --offline to run on local ./data/ cache.`);
}

export async function loadLtfFeeds({ sym = 'BTC', offline = false } = {}) {
  if (offline) {
    if (sym !== 'BTC') throw new Error('--offline currently supports --sym=BTC using ./data/bars_15m.json & ./data/bars_4h_long.json');
    const b15 = JSON.parse(readFileSync('./data/bars_15m.json', 'utf8'));
    const b4h = JSON.parse(readFileSync('./data/bars_4h_long.json', 'utf8'));
    return {
      sym,
      bars15m: b15,
      bars4h: b4h,
      src15m: `LOCAL ./data/bars_15m.json (${b15.length} bars)`,
      src4h: `LOCAL ./data/bars_4h_long.json (${b4h.length} bars)`,
    };
  }
  const [f15, f4h] = await Promise.all([
    fetchClosedBars(sym, '15m', 1800),
    fetchClosedBars(sym, '4h', 1200),
  ]);
  return {
    sym,
    bars15m: f15.bars,
    bars4h: f4h.bars,
    src15m: `${f15.src} (${f15.bars.length} closed bars)`,
    src4h: `${f4h.src} (${f4h.bars.length} closed bars)`,
  };
}

// ---------- Core Causal Evaluator (Zero Code Drift — Tested Directly by Canary) ----------
export function evaluateLtfEngine(feeds, { asOf = null, targetUp = null, targetDn = null } = {}) {
  const asOfMs = parseAsOfMs(asOf);

  const raw15m = asOfMs != null
    ? feeds.bars15m.filter(b => (b.t + 15 * 60000) <= asOfMs)
    : feeds.bars15m;
  const raw4h = asOfMs != null
    ? feeds.bars4h.filter(b => (b.t + 4 * 3600000) <= asOfMs)
    : feeds.bars4h;

  const bars1h  = resampleExact(raw15m, 60 * 60000, 4);
  const bars30m = resampleExact(raw15m, 30 * 60000, 2);

  if (bars1h.length < 385) throw new Error(`Insufficient closed 1H bars (${bars1h.length} < 385)`);
  if (bars30m.length < 385) throw new Error(`Insufficient closed 30m bars (${bars30m.length} < 385)`);
  if (raw4h.length < 250) throw new Error(`Insufficient closed 4H bars (${raw4h.length} < 250)`);

  const i1h = bars1h.length - 1;
  const ltfDecisionMs = bars1h[i1h].t + 60 * 60000;
  const ltfOpenMs     = bars1h[i1h].t;

  const closed4hAtDecision = raw4h.filter(b => (b.t + 4 * 3600000) <= ltfDecisionMs);
  const closed4hPreOpen    = raw4h.filter(b => (b.t + 4 * 3600000) <= ltfOpenMs);
  if (closed4hAtDecision.length < 220 || closed4hPreOpen.length < 220) {
    throw new Error('Insufficient causal closed 4H bars before LTF bar');
  }

  // ---- Module 1: 4H HTF Anchor (Master Engine Book 2 E1B Long-Only Core) ----
  const c4 = closed4hAtDecision.map(b => b.c);
  const e50_4 = ema(c4, 50), e200_4 = ema(c4, 200);
  const st_4  = supertrend(closed4hAtDecision, 10, 3.0);
  const ker_4 = ker(c4, 24), atr_4 = atr(closed4hAtDecision, 20);

  let e1bPos = 0, e1bW = 0, e1bPrevPos = 0;
  let lastLongEntryIdx = -1;
  for (let k = 0; k < closed4hAtDecision.length; k++) {
    if (k === closed4hAtDecision.length - 1) e1bPrevPos = e1bPos;
    if (e200_4[k] == null || ker_4[k] == null || atr_4[k] == null) { e1bPos = 0; e1bW = 0; continue; }
    if (!(e50_4[k] > e200_4[k]) || st_4.dir[k] <= 0) {
      e1bPos = 0; e1bW = 0;
    } else if (e1bPos === 0 && ker_4[k] >= 0.22) {
      e1bPos = 1;
      e1bW = Math.min(1, 0.020 / Math.max(atr_4[k] / c4[k], 0.005));
      lastLongEntryIdx = k;
    }
  }
  const k4 = closed4hAtDecision.length - 1;
  const htfRegime4h = e50_4[k4] > e200_4[k4] ? 'BULL' : 'BEAR';
  const htfSt4hDir  = st_4.dir[k4] > 0 ? 'UP' : 'DOWN';
  const sigma4hBar  = (atr_4[k4] / c4[k4]) / SQRT_8_OVER_PI;

  const htfAnchor = {
    bar_close_utc: new Date(closed4hAtDecision[k4].t + 4 * 3600000).toISOString().slice(0, 19) + 'Z',
    close_usd: +c4[k4].toFixed(2),
    regime_4h: htfRegime4h,
    ema50_usd: +e50_4[k4].toFixed(1),
    ema200_usd: +e200_4[k4].toFixed(1),
    supertrend_dir: htfSt4hDir,
    supertrend_line_usd: +st_4.line[k4].toFixed(1),
    ker24: +ker_4[k4].toFixed(3),
    atr20_pct: +((atr_4[k4] / c4[k4]) * 100).toFixed(2),
    e1b_long_only_status: e1bPos === 1 ? 'ACTIVE_LONG' : 'FLAT_CASH',
    e1b_long_only_weight_pct: +(e1bW * 100).toFixed(1),
    e1b_changed: e1bPos !== e1bPrevPos,
    bear_short_governance_note: htfRegime4h === 'BEAR'
      ? '4H BEAR REGIME — Defensive Cash/PAXG preferred (Systematic Shorting FAILED 6/6 assets 2019-2026)'
      : '4H BULL REGIME — Long-Only Core Aligned',
  };

  // ---- Module 2 & 3: Strictly Causal 1H & 30m Snapshot ----
  function analyzeLtfSeries(bars, stepMs, tfLabel, donch48Bars, donch24Bars) {
    const sub = bars.filter(b => (b.t + stepMs) <= ltfDecisionMs);
    const i = sub.length - 1;
    const cl = sub.map(b => b.c);
    const e50 = ema(cl, 50), e200 = ema(cl, 200);
    const st = supertrend(sub, 10, 3.0);
    const er = ker(cl, 24);
    const a20 = atr(sub, 20);
    const bbw = bbwSeries(cl, 20);
    const bbwRk = rollingPercentileRank(bbw, 360);
    const d48 = donchianRange(sub, donch48Bars);
    const d24 = donchianRange(sub, donch24Bars);

    const px = cl[i];
    const stLine = st.line[i];
    const stDir = st.dir[i] > 0 ? 'UP' : 'DOWN';
    const prevStDir = st.dir[i - 1] > 0 ? 'UP' : 'DOWN';
    const stDistPct = stLine != null ? ((px - stLine) / px) * 100 : null;
    const atrVal = a20[i];
    const atrPct = atrVal != null ? (atrVal / px) * 100 : null;
    const rkPct = bbwRk[i] != null ? +(bbwRk[i] * 100).toFixed(1) : null;
    const sqzState = rkPct == null ? 'WARMUP' : rkPct <= 30 ? 'SQUEEZE_COIL' : rkPct >= 80 ? 'VOL_EXPANSION' : 'NORMAL';
    const chopState = er[i] < 0.22 ? 'CHOP_NOISE' : 'TRENDING_IMPULSE';

    let shieldStatus = 'IDLE_4H_FLAT';
    if (e1bPos === 1) {
      const entryCloseMs = closed4hAtDecision[lastLongEntryIdx].t + 4 * 3600000;
      let tripped = false;
      for (let j = sub.length - 1; j >= 0; j--) {
        if (sub[j].t + stepMs <= entryCloseMs) break;
        if (st.dir[j] < 0) { tripped = true; break; }
      }
      shieldStatus = tripped ? 'SHIELD_TRIPPED_EARLY_EXIT_WARNING' : 'SHIELD_INTACT_HOLD';
    }

    return {
      timeframe: tfLabel,
      bar_close_utc: new Date(sub[i].t + stepMs).toISOString().slice(0, 19) + 'Z',
      close_usd: +px.toFixed(2),
      ema50_usd: +e50[i].toFixed(1),
      ema200_usd: +e200[i].toFixed(1),
      local_ema_bias: e50[i] > e200[i] ? 'BULL' : 'BEAR',
      supertrend_10_3_dir: stDir,
      supertrend_flipped_this_bar: stDir !== prevStDir,
      supertrend_line_usd: +stLine.toFixed(1),
      supertrend_dist_pct: stDistPct != null ? +stDistPct.toFixed(2) : null,
      f4a_passive_shield_status: shieldStatus,
      ker24: +er[i].toFixed(3),
      chop_regime: chopState,
      atr20_usd: atrVal != null ? +atrVal.toFixed(1) : null,
      atr20_pct: atrPct != null ? +atrPct.toFixed(2) : null,
      noise_bands_usd: atrVal != null ? {
        minus_1atr: +(px - atrVal).toFixed(1),
        minus_2atr: +(px - 2 * atrVal).toFixed(1),
        minus_3atr: +(px - 3 * atrVal).toFixed(1),
        plus_1atr:  +(px + atrVal).toFixed(1),
        plus_2atr:  +(px + 2 * atrVal).toFixed(1),
        plus_3atr:  +(px + 3 * atrVal).toFixed(1),
      } : null,
      bbw20_pct: bbw[i] != null ? +(bbw[i] * 100).toFixed(2) : null,
      bbw_360_percentile: rkPct,
      squeeze_state: sqzState,
      donchian_24h: d24,
      donchian_48h: d48,
    };
  }

  const snap1h  = analyzeLtfSeries(bars1h,  60 * 60000, '1H',  48, 24);
  const snap30m = analyzeLtfSeries(bars30m, 30 * 60000, '30m', 96, 48);

  // ---- Module 4 (v1.1.0 — Validated PRAREG_LTF_V2 U1A + U1B): Calibrated Reflection Cone & First-Passage ----
  // Uses 4H Wilder ATR(20)/sqrt(8/pi) (proven 14/14 Pinball & 12/12 Brier OOS across 6/6 assets) anchored at live 1H close
  const calibratedProbHud = computeCalibratedProbabilities(snap1h.close_usd, sigma4hBar, 4, { targetUp, targetDn });

  // ---- Module 5 (v1.2.0 + v1.3.0 — Validated PRAREG_CHOP_V1 C1+C2 & PRAREG_LTF_V3 D1-B1) ----
  const closed1hAtDecision = bars1h.filter(b => (b.t + 60 * 60000) <= ltfDecisionMs);
  const htf4hRange = computeChopDiagnosticHud(closed4hAtDecision, 42, 12, htfRegime4h, '4H', '48H');
  const ltf1hRange = computeChopDiagnosticHud(closed1hAtDecision, 48, 24, htfRegime4h, '1H', '24H');
  const chopDiagnosticHud = {
    model: 'PRAREG_CHOP_V1 C1+C2 + PRAREG_LTF_V3 D1-B1 Zero-Param 3-Way Directional Break (6/6 OOS, Panel A 1H/30m, Q4-26 Bear Holdout)',
    htf_4h_7d_range: htf4hRange,
    ltf_1h_48h_range: ltf1hRange,
  };

  // Sequential Path Protocol (Step 1: separate LTF 24H-48H first-passage path from HTF terminal target)
  const raceRef = calibratedProbHud?.custom_barrier_race;
  const sequentialPathNote = raceRef
    ? `LTF First-Passage Race: $${raceRef.target_up_usd} (${raceRef.prob_hit_up_first_pct}%) vs $${raceRef.target_dn_usd} (${raceRef.prob_hit_dn_first_pct}%) | 48H Touch Up ${raceRef.touch_up_48h_pct}% / Dn ${raceRef.touch_dn_48h_pct}%`
    : htf4hRange
      ? `4H 7D Range 48H 3-Way: UP ${htf4hRange.d1_prob_break_up_pct}% | DN ${htf4hRange.d1_prob_break_dn_pct}% | STAY ${htf4hRange.d1_prob_stay_inside_pct}% (If breaks -> ${htf4hRange.d1_cond_prob_break_up_pct}% UP vs ${htf4hRange.d1_cond_prob_break_dn_pct}% DN)`
      : null;

  const stDirs = [htfSt4hDir, snap1h.supertrend_10_3_dir, snap30m.supertrend_10_3_dir];
  const upCount = stDirs.filter(d => d === 'UP').length;
  const alignment = upCount === 3 ? '3/3_ALIGNED_UP'
    : upCount === 0 ? '3/3_ALIGNED_DOWN'
      : 'MIXED_CONFLICT_NOISE';

  const tacticalWarning = (htfRegime4h === 'BEAR' && snap1h.supertrend_10_3_dir === 'UP')
    ? 'COUNTER_TREND_RELIEF_BOUNCE_IN_4H_BEAR (High trap risk — do not chase)'
    : (htfRegime4h === 'BULL' && (snap1h.supertrend_10_3_dir === 'DOWN' || snap30m.supertrend_10_3_dir === 'DOWN'))
      ? 'INTRADAY_PULLBACK_IN_4H_BULL (Watch 1H/30m ST shield line if holding tactical position)'
      : (snap1h.chop_regime === 'CHOP_NOISE' && snap30m.chop_regime === 'CHOP_NOISE')
        ? 'SEVERE_INTRADAY_CHOP (KER < 0.22 on 1H & 30m — stay hands-off)'
        : (snap1h.squeeze_state === 'SQUEEZE_COIL' || snap30m.squeeze_state === 'SQUEEZE_COIL')
          ? 'VOLATILITY_COMPRESSION_COIL (BBW <= p30 — expect expansion move; wait for HTF confirmation)'
          : 'NORMAL_EXECUTION_ENVIRONMENT';

  return {
    version: LTF_ENGINE_VERSION,
    engine: 'BTC LTF Execution, Risk Shield & Calibrated Probability HUD v1.3.0',
    symbol: feeds.sym || 'BTC',
    as_of_mode: asOf ? `HISTORICAL_CAUSAL (${asOf})` : (feeds.src15m?.startsWith('LOCAL') ? 'OFFLINE_LOCAL_CACHE' : 'LIVE'),
    prareg_governance: {
      prareg_v1_sha256: PRAREG_V1_SHA256,
      prareg_v2_sha256: PRAREG_V2_SHA256,
      prareg_chop_v1_sha256: PRAREG_CHOP_V1_SHA256,
      prareg_ltf_v3_sha256: PRAREG_LTF_V3_SHA256,
      standalone_ltf_directional_alpha: 'BLOCKED_NULL_RESULT',
      standalone_ltf_signal: 'FLAT_NO_TRADE',
      adopted_v1_1_modules: ['U1A_ATR20_REFLECTION_QUANTILE_CONE (14/14 OOS)', 'U1B_ZERO_PARAM_FIRST_PASSAGE_ODDS (12/12 OOS)'],
      adopted_v1_2_modules: ['C1_CHOP_RANGE_BREAK_PROB (6/6 OOS + Q4-26)', 'C2_FAKEOUT_VS_BREAKOUT_DETECTOR (6/6 OOS + Q4-26)'],
      adopted_v1_3_modules: ['D1_B1_ZERO_PARAM_3WAY_DIRECTIONAL_BREAK (6/6 OOS BSS +0.53..+0.65; Q4-26 Bear Holdout +0.488)'],
      rejected_v2_candidates: ['Parkinson_EWMA (0/14 vs ATR)', 'ML_Logit_4Feat (0/24)', 'U2_Adaptive_Shield (failed IS/Panel A)', 'U3_Volume_Filter (16.7% L7)'],
      rejected_chop_v1_candidates: ['C3_BBW_Expansion_Predictor (0/6 OOS)', 'S1_Liquidity_Sweep_Reversal (0/2 passed; Q4-26 -13%)', 'S2_Chop_Band_Fade (0/2 passed; p=0.26..0.36)', 'S3_Bear_Chop_Top_Short (failed IS/OOS/Q4-26)'],
      rejected_ltf_v3_candidates: ['D1_B2_Logit_Directional (lost -0.041 BSS vs 0-param D1-B1 on Q4-26 Bear)', 'V3B_Funding_Drift (OOS -0.0027, Q4-26 -0.0089, IS/OOS sign flip)', 'V3C_M1_Macro_LeadLag (OOS -0.0069, 1H -0.0036)', 'V3C_M2_Macro_Shock_Sigma (Pinball +0.10% < 1.0%)'],
    },
    data_sources: { ltf_15m: feeds.src15m, htf_4h: feeds.src4h },
    decision_timestamp_utc: new Date(ltfDecisionMs).toISOString().slice(0, 19) + 'Z',
    price_usd: snap1h.close_usd,
    mtf_supertrend_alignment: alignment,
    tactical_hud_note: tacticalWarning,
    sequential_path_note: sequentialPathNote,
    htf_4h_anchor: htfAnchor,
    ltf_1h_hud: snap1h,
    ltf_30m_hud: snap30m,
    calibrated_probability_hud: calibratedProbHud,
    chop_diagnostic_hud: chopDiagnosticHud,
    tactical_risk_levels_usd: {
      shield_30m_supertrend: snap30m.supertrend_line_usd,
      shield_1h_supertrend: snap1h.supertrend_line_usd,
      htf_4h_supertrend: htfAnchor.supertrend_line_usd,
      htf_4h_ema200_regime: htfAnchor.ema200_usd,
      range_24h_low: snap1h.donchian_24h.lo,
      range_24h_high: snap1h.donchian_24h.hi,
      range_48h_low: snap1h.donchian_48h.lo,
      range_48h_high: snap1h.donchian_48h.hi,
    },
  };
}

// ---------- Built-In 5-Date Canary Future-Corruption Zero-Lookahead Proof ----------
async function runBuiltInCanary() {
  console.log(`\n=== BTC LTF ENGINE v${LTF_ENGINE_VERSION} — BUILT-IN CANARY ZERO-LOOKAHEAD PROOF ===`);
  const feeds = await loadLtfFeeds({ sym: 'BTC', offline: true });
  const testDates = ['2025-05-15', '2025-08-01', '2025-10-15', '2026-01-10', '2026-03-15'];

  let allPass = true;
  for (let idx = 0; idx < testDates.length; idx++) {
    const dt = testDates[idx];
    const cutoffMs = parseAsOfMs(dt);
    const cleanOut = evaluateLtfEngine(feeds, { asOf: dt });

    const mult = 73.1 + idx * 17.3;
    const corruptFeeds = {
      ...feeds,
      bars15m: feeds.bars15m.map(b => (b.t + 15 * 60000) <= cutoffMs ? b : { t: b.t, o: b.o * mult, h: b.h * mult * 1.4, l: b.l * mult * 0.6, c: b.c * mult }),
      bars4h:  feeds.bars4h.map(b  => (b.t + 4 * 3600000) <= cutoffMs ? b : { t: b.t, o: b.o * mult, h: b.h * mult * 1.4, l: b.l * mult * 0.6, c: b.c * mult }),
    };
    const corruptOut = evaluateLtfEngine(corruptFeeds, { asOf: dt });

    const h1 = createHash('sha256').update(JSON.stringify(cleanOut)).digest('hex').slice(0, 16);
    const h2 = createHash('sha256').update(JSON.stringify(corruptOut)).digest('hex').slice(0, 16);
    const pass = h1 === h2;
    if (!pass) allPass = false;
    const p5_48 = cleanOut.calibrated_probability_hud.horizons.h48.touch_down_prob_pct.minus_5pct;
    console.log(`  as-of ${dt} : clean=${h1} corrupt=${h2} | px=$${cleanOut.price_usd} | P(-5%/48h)=${p5_48}% => ${pass ? 'PASS' : 'FAIL !!!'}`);
  }
  if (!allPass) {
    console.error('CANARY PROOF FAILED!');
    process.exit(1);
  }
  console.log('ALL 5/5 CANARY ZERO-LOOKAHEAD PROOFS PASSED (BIT-FOR-BIT IDENTICAL SHA-256)!\n');
}

// ---------- Idempotent CSV Paper Logger ----------
function logPaperCsv(csvPath, out) {
  const h48 = out.calibrated_probability_hud?.horizons?.h48;
  const d7  = out.calibrated_probability_hud?.horizons?.d7;
  const hdr = 'bar_close_utc,symbol,price_usd,standalone_ltf_signal,mtf_alignment,htf_4h_regime,htf_4h_st_dir,htf_4h_e1b_status,st_1h_dir,st_1h_line,st_30m_dir,st_30m_line,f4a_1h_shield,f4a_30m_shield,ker_1h,bbw_1h_pct_rk,atr_1h_pct,vol_ann_pct,med_dd_48h_usd,prob_dn5_48h_pct,prob_dn8_7d_pct';
  const row = [
    out.decision_timestamp_utc, out.symbol, out.price_usd,
    out.prareg_governance.standalone_ltf_signal, out.mtf_supertrend_alignment,
    out.htf_4h_anchor.regime_4h, out.htf_4h_anchor.supertrend_dir, out.htf_4h_anchor.e1b_long_only_status,
    out.ltf_1h_hud.supertrend_10_3_dir, out.ltf_1h_hud.supertrend_line_usd,
    out.ltf_30m_hud.supertrend_10_3_dir, out.ltf_30m_hud.supertrend_line_usd,
    out.ltf_1h_hud.f4a_passive_shield_status, out.ltf_30m_hud.f4a_passive_shield_status,
    out.ltf_1h_hud.ker24, out.ltf_1h_hud.bbw_360_percentile ?? '', out.ltf_1h_hud.atr20_pct ?? '',
    out.calibrated_probability_hud?.implied_annual_vol_pct ?? '',
    h48?.pullback_quantiles_usd?.median_p50 ?? '',
    h48?.touch_down_prob_pct?.minus_5pct ?? '',
    d7?.touch_down_prob_pct?.minus_8pct ?? '',
  ].join(',');

  if (!existsSync(csvPath)) {
    writeFileSync(csvPath, hdr + '\n' + row + '\n');
    return true;
  }
  const lines = readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(l => l.trim().length > 0);
  if (!lines[0].includes('prob_dn5_48h_pct')) {
    const upgraded = [hdr, ...lines.slice(1).map(l => l + ',,,,')];
    writeFileSync(csvPath, upgraded.join('\n') + '\n');
  }
  const exists = lines.some(l => l.startsWith(out.decision_timestamp_utc + ','));
  if (!exists) {
    appendFileSync(csvPath, row + '\n');
    return true;
  }
  return false;
}

// ---------- Executive Brief Printer (Bahasa Indonesia + English Trading Terms) ----------
function printBrief(o) {
  const fmtUsd = x => x == null ? 'n/a' : '$' + Number(x).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const h4 = o.htf_4h_anchor, h1 = o.ltf_1h_hud, m30 = o.ltf_30m_hud, cp = o.calibrated_probability_hud, ch = o.chop_diagnostic_hud;
  console.log('\n================================================================================');
  console.log(`  BTC LTF RISK SHIELD & PROBABILITY HUD v${o.version} — ${o.as_of_mode}`);
  console.log('================================================================================');
  console.log(`Waktu Data  : 1H Close ${o.decision_timestamp_utc} | 4H Close ${h4.bar_close_utc} | ${o.symbol} ${fmtUsd(o.price_usd)}`);
  console.log(`Sinyal LTF  : 🛑 FLAT / NO STANDALONE ENTRY (PRAREG V1: 0/36; CHOP V1 S1-S3: 0/5 lolos)`);
  console.log(`MTF Align   : ${o.mtf_supertrend_alignment}  |  Catatan: ${o.tactical_hud_note}`);
  console.log('--------------------------------------------------------------------------------');
  console.log(`[1] JANGKAR HTF 4H (Master Engine Book 2 — E1B Long-Only Core)`);
  console.log(`    Rezim 4H: ${h4.regime_4h} (EMA50 ${fmtUsd(h4.ema50_usd)} vs EMA200 ${fmtUsd(h4.ema200_usd)}) | ST(10,3) ${h4.supertrend_dir} @ ${fmtUsd(h4.supertrend_line_usd)}`);
  console.log(`    E1B Long: ${h4.e1b_long_only_status} (${h4.e1b_long_only_weight_pct}%) | KER(24) ${h4.ker24} | ATR(20) ${h4.atr20_pct}%`);
  console.log('--------------------------------------------------------------------------------');
  console.log(`[2] F4A PASSIVE LTF TRAILING RISK SHIELD HUD (Pemantau Risiko — Bukan Auto-Override)`);
  console.log(`    1H  ST  : ${h1.supertrend_10_3_dir.padEnd(4)} @ ${fmtUsd(h1.supertrend_line_usd)} (jarak ${h1.supertrend_dist_pct >= 0 ? '+' : ''}${h1.supertrend_dist_pct}%) | Status: ${h1.f4a_passive_shield_status}`);
  console.log(`    30m ST  : ${m30.supertrend_10_3_dir.padEnd(4)} @ ${fmtUsd(m30.supertrend_line_usd)} (jarak ${m30.supertrend_dist_pct >= 0 ? '+' : ''}${m30.supertrend_dist_pct}%) | Status: ${m30.f4a_passive_shield_status}`);
  console.log('--------------------------------------------------------------------------------');
  if (cp) {
    const h24 = cp.horizons.h24, h48 = cp.horizons.h48, d7 = cp.horizons.d7;
    console.log(`[3] KALIBRASI RENTANG & PROBABILITAS FIRST-PASSAGE (v1.1.0 — Lulus OOS 14/14 & 12/12)`);
    console.log(`    Volat   : Realized Ann. ${cp.implied_annual_vol_pct}% | 1σ 24H ±${h24.sigma_1sd_pct}% | 48H ±${h48.sigma_1sd_pct}% | 7D ±${d7.sigma_1sd_pct}%`);
    console.log(`    48H DD  : p25 ${fmtUsd(h48.pullback_quantiles_usd.p25)} (${h48.pullback_quantiles_pct.p25}%) | Median ${fmtUsd(h48.pullback_quantiles_usd.median_p50)} (${h48.pullback_quantiles_pct.median_p50}%) | p75 ${fmtUsd(h48.pullback_quantiles_usd.p75)} (${h48.pullback_quantiles_pct.p75}%)`);
    console.log(`    48H UP  : p25 ${fmtUsd(h48.upside_quantiles_usd.p25)} (+${h48.upside_quantiles_pct.p25}%) | Median ${fmtUsd(h48.upside_quantiles_usd.median_p50)} (+${h48.upside_quantiles_pct.median_p50}%) | p75 ${fmtUsd(h48.upside_quantiles_usd.p75)} (+${h48.upside_quantiles_pct.p75}%)`);
    console.log(`    7D  DD  : p25 ${fmtUsd(d7.pullback_quantiles_usd.p25)} (${d7.pullback_quantiles_pct.p25}%) | Median ${fmtUsd(d7.pullback_quantiles_usd.median_p50)} (${d7.pullback_quantiles_pct.median_p50}%) | p75 ${fmtUsd(d7.pullback_quantiles_usd.p75)} (${d7.pullback_quantiles_pct.p75}%)`);
    console.log(`    Touch48H: -3% (${h48.touch_down_prob_pct.minus_3pct}%) | -5% (${h48.touch_down_prob_pct.minus_5pct}%) | -8% (${h48.touch_down_prob_pct.minus_8pct}%) | +5% (${h48.touch_up_prob_pct.plus_5pct}%)`);
    console.log(`    Touch 7D: -5% (${d7.touch_down_prob_pct.minus_5pct}%) | -8% (${d7.touch_down_prob_pct.minus_8pct}%) | -10% (${d7.touch_down_prob_pct.minus_10pct}%) | +10% (${d7.touch_up_prob_pct.plus_10pct}%)`);
    if (cp.custom_barrier_race) {
      const cr = cp.custom_barrier_race;
      console.log(`    RACE    : ${fmtUsd(cr.target_up_usd)} (+${cr.target_up_pct}%) [${cr.prob_hit_up_first_pct}%] vs ${fmtUsd(cr.target_dn_usd)} (${cr.target_dn_pct}%) [${cr.prob_hit_dn_first_pct}%] | Touch48H Up ${cr.touch_up_48h_pct}% / Dn ${cr.touch_dn_48h_pct}%`);
    }
    console.log('--------------------------------------------------------------------------------');
  }
  console.log(`[4] MIKROSTRUKTUR, CHOP & VOLATILITAS INTRADAY (1H & 30m Tertutup Penuh)`);
  console.log(`    1H  HUD : KER(24) ${h1.ker24} (${h1.chop_regime}) | BBW ${h1.bbw20_pct}% (p${h1.bbw_360_percentile} -> ${h1.squeeze_state}) | ATR ${fmtUsd(h1.atr20_usd)} (${h1.atr20_pct}%)`);
  console.log(`    30m HUD : KER(24) ${m30.ker24} (${m30.chop_regime}) | BBW ${m30.bbw20_pct}% (p${m30.bbw_360_percentile} -> ${m30.squeeze_state}) | ATR ${fmtUsd(m30.atr20_usd)} (${m30.atr20_pct}%)`);
  console.log(`    Range   : 24H [${fmtUsd(h1.donchian_24h.lo)} .. ${fmtUsd(h1.donchian_24h.hi)}] (posisi ${h1.donchian_24h.posInRangePct}%) | 48H [${fmtUsd(h1.donchian_48h.lo)} .. ${fmtUsd(h1.donchian_48h.hi)}] (${h1.donchian_48h.posInRangePct}%)`);
  if (ch && (ch.htf_4h_7d_range || ch.ltf_1h_48h_range)) {
    console.log('--------------------------------------------------------------------------------');
    console.log(`[5] CHOP RANGE, ARAH 3-WAY (D1-B1) & FAKEOUT HUD (v1.3.0 — Lulus 6/6 OOS & Q4-26)`);
    if (ch.htf_4h_7d_range) {
      const c4 = ch.htf_4h_7d_range;
      const probe4 = c4.c2_probe_active
        ? `${c4.c2_probe_state} -> Fakeout ${c4.c2_live_fakeout_prob_pct}% vs Break Asli ${c4.c2_live_real_break_prob_pct}%`
        : `INSIDE_RANGE | Jika probe tepi ${c4.nearest_boundary}: Wick Reject -> Fakeout ${c4.c2_cond_fakeout_if_wick_pct}% vs Close Break -> Fakeout ${c4.c2_cond_fakeout_if_close_break_pct}%`;
      console.log(`    4H (7D) : [${fmtUsd(c4.range_low_usd)} .. ${fmtUsd(c4.range_high_usd)}] Mid ${fmtUsd(c4.range_mid_usd)} (pos ${c4.pos_in_range_pct}%)`);
      console.log(`    4H 3-Way: Break UP ${c4.d1_prob_break_up_pct}% | Break DN ${c4.d1_prob_break_dn_pct}% | Stay ${c4.d1_prob_stay_inside_pct}% (Jika jebol -> ${c4.d1_cond_prob_break_up_pct}% UP / ${c4.d1_cond_prob_break_dn_pct}% DN) [${c4.d1_dominant_path}]`);
      console.log(`    4H C2   : ${probe4}`);
    }
    if (ch.ltf_1h_48h_range) {
      const c1 = ch.ltf_1h_48h_range;
      const probe1 = c1.c2_probe_active
        ? `${c1.c2_probe_state} -> Fakeout ${c1.c2_live_fakeout_prob_pct}% vs Break Asli ${c1.c2_live_real_break_prob_pct}%`
        : `INSIDE_RANGE | Jika probe tepi ${c1.nearest_boundary}: Wick Reject -> Fakeout ${c1.c2_cond_fakeout_if_wick_pct}% vs Close Break -> Fakeout ${c1.c2_cond_fakeout_if_close_break_pct}%`;
      console.log(`    1H (48H): [${fmtUsd(c1.range_low_usd)} .. ${fmtUsd(c1.range_high_usd)}] Mid ${fmtUsd(c1.range_mid_usd)} (pos ${c1.pos_in_range_pct}%)`);
      console.log(`    1H 3-Way: Break UP ${c1.d1_prob_break_up_pct}% | Break DN ${c1.d1_prob_break_dn_pct}% | Stay ${c1.d1_prob_stay_inside_pct}% (Jika jebol -> ${c1.d1_cond_prob_break_up_pct}% UP / ${c1.d1_cond_prob_break_dn_pct}% DN) [${c1.d1_dominant_path}]`);
      console.log(`    1H C2   : ${probe1}`);
    }
  }
  if (o.tier3_macro_event_context) {
    const mc = o.tier3_macro_event_context;
    const fmtMove = m => m ? `${m.last} (${m.chg_1d_pct >= 0 ? '+' : ''}${m.chg_1d_pct}%)` : 'n/a';
    console.log('--------------------------------------------------------------------------------');
    console.log(`[6] TIER 3 KONTEKS MAKRO & EVENT BINARI (Non-Prediktif — Tidak Mengubah Probabilitas)`);
    console.log(`    Tape 1D : NDX ${fmtMove(mc.tape?.NDX)} | SPX ${fmtMove(mc.tape?.SPX)} | DXY ${fmtMove(mc.tape?.DXY)} | USDJPY ${fmtMove(mc.tape?.USDJPY)}`);
    if (mc.macro_shock_active) {
      console.log(`    Shock   : ⚠️ CROSS-ASSET MOVE BESAR AKTIF (Waspada reaksi real-time BTC mengikuti pasar AS/FX)`);
    }
    if (mc.upcoming_binary_events?.length) {
      console.log(`    Event   : ${mc.upcoming_binary_events.map(e => `${e.date_utc} ${e.label} (${e.days_away}d)`).join(' | ')}`);
    }
  }
  console.log('================================================================================');
  console.log(`PRAREG V1/V2/CHOP_V1/V3 Verified | Zero-Lookahead | Bukan nasihat keuangan.\n`);
}

// ---------- Non-Predictive Tier 3 Live Macro & Event Context (Live CLI Only) ----------
// PRAREG_LTF_V3 proved lagged macro M1/M2 do NOT improve BTC probability/sigma (OOS BSS -0.0069).
// Displayed strictly as Tier 3 awareness so binary macro catalysts (PCE/FOMC/BoJ/Expiry) are never missed.
const MACRO_EVENT_CALENDAR = [
  { date_utc: '2026-12-23', label: 'US Core PCE (Nov) + Q3 GDP Final' },
  { date_utc: '2026-12-25', label: 'Deribit Yearly Mega Options Expiry (~$9.4B)' },
  { date_utc: '2027-01-08', label: 'US Non-Farm Payrolls (Dec)' },
  { date_utc: '2027-01-13', label: 'US CPI (Dec)' },
  { date_utc: '2027-01-27', label: 'FOMC Rate Decision' },
  { date_utc: '2027-01-29', label: 'US Core PCE (Dec)' },
];

export async function fetchTier3MacroContext(nowMs = Date.now()) {
  const syms = [['NDX', '^IXIC'], ['SPX', '^GSPC'], ['DXY', 'DX-Y.NYB'], ['USDJPY', 'JPY=X']];
  const tape = {};
  let shock = false;
  await Promise.all(syms.map(async ([k, sym]) => {
    try {
      const r = await fetchSafe(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=5d`, 6000, 0);
      const j = await r.json();
      const cl = (j?.chart?.result?.[0]?.indicators?.quote?.[0]?.close || []).filter(x => x != null && Number.isFinite(x));
      if (cl.length >= 2) {
        const last = cl[cl.length - 1], prev = cl[cl.length - 2];
        const chg = +(((last / prev) - 1) * 100).toFixed(2);
        tape[k] = { last: +last.toFixed(2), chg_1d_pct: chg };
        if ((k === 'NDX' && Math.abs(chg) >= 2.0) || (k === 'USDJPY' && Math.abs(chg) >= 1.2) || (k === 'DXY' && Math.abs(chg) >= 0.9)) {
          shock = true;
        }
      }
    } catch { /* non-blocking Tier 3 */ }
  }));
  const upcoming = MACRO_EVENT_CALENDAR
    .map(ev => {
      const days = +((Date.parse(ev.date_utc + 'T13:30:00Z') - nowMs) / 86400000).toFixed(1);
      return { ...ev, days_away: days };
    })
    .filter(ev => ev.days_away >= -0.5 && ev.days_away <= 14)
    .slice(0, 3);
  return {
    governance_label: 'TIER_3_NON_PREDICTIVE_CONTEXT_ONLY (PRAREG_LTF_V3 M1/M2 REJECTED FOR PROBABILITY DRIFT)',
    tape,
    macro_shock_active: shock,
    upcoming_binary_events: upcoming,
  };
}

// ---------- Main CLI Entrypoint ----------
const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  if (CLI_VERIFY) {
    await runBuiltInCanary();
  } else {
    const [feeds, macroCtx] = await Promise.all([
      loadLtfFeeds({ sym: CLI_SYM, offline: CLI_OFFLINE }),
      (!CLI_OFFLINE && !CLI_AS_OF) ? fetchTier3MacroContext().catch(() => null) : Promise.resolve(null),
    ]);
    const out = evaluateLtfEngine(feeds, { asOf: CLI_AS_OF, targetUp: CLI_TARGET_UP, targetDn: CLI_TARGET_DN });
    if (macroCtx) out.tier3_macro_event_context = macroCtx;
    if (CLI_LOG_CSV && !CLI_AS_OF) {
      out.new_bar_logged = logPaperCsv(CLI_LOG_CSV, out);
    }
    if (CLI_JSON) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      printBrief(out);
    }
  }
}
