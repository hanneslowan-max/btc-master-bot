// ============================================================================
// BTC Terminal — static site builder
// ============================================================================
// Assembles the dashboard into an output folder that GitHub Pages can serve:
//   1. copies the app shell (app/**) and the LTF engine files the browser runs,
//   2. runs both engines read-only, collects public derivatives data, and writes data/snapshot.json,
//   3. checks the Telegram alert's own trigger rules on each new closed 1H bar and, when one fires,
//      stores a template-written brief in data/briefs.json (the app's notification history).
//
// Read-only by design: it never writes the paper journal, never sends Telegram,
// and never publishes capital amounts (the site is public).
//
// Usage:
//   node tools/build_dashboard.mjs --out=_site
//   node tools/build_dashboard.mjs --out=_site --prev-url=https://<user>.github.io/<repo>/data/snapshot.json
//   node tools/build_dashboard.mjs --out=_site --skip-htf            # LTF only (local testing)
//   node tools/build_dashboard.mjs --out=_site --ltf-local           # LTF from ./data/*.json instead of the network
//
// Flag names deliberately avoid the engines' own CLI flags (--json, --offline, --capital, ...),
// because importing an engine makes it read this process's arguments.
// ============================================================================

import { createHash } from 'node:crypto';
import { cpSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { atr } from '../lib/quant_core.mjs';
import { computeCalibratedProbabilities, evaluateLtfEngine, loadLtfFeeds } from '../btc_ltf_engine.mjs';
import { evaluateScalpSetup, loadScalpFeeds } from '../btc_scalp_engine.mjs';
import { hourlyCloses, sigma4hBar, sigmaFromHud, stats24h } from '../app/js/ltf_core.js';
import {
  computeSupportResistance,
  evaluateBearMTopRollover,
  evaluateBearPumpBartWatch,
  evaluateBearRangeHighPurge,
  evaluateBottomingProcess,
  evaluateFailedBreakdownSqueeze,
  evaluateHighBounceRocketRadar,
  evaluateHourlyAlerts,
  evaluateIntraRangeW2Sweep,
  evaluateLongWashout,
  evaluateMultiVenueFundingBreadth,
  evaluateOptionsExpiryPin,
  evaluatePumpSignal,
  evaluateRetailShortCapitulation,
  evaluateShortReloadGuard,
  evaluateShortWashout,
  evaluateSpotBuyingReturn,
  evaluateSwingMicroscope,
  evaluateToppingProcess,
  evaluateTrappedLateLongs,
  evaluateTrappedLateShorts,
  evaluateWeeklyOpenFakeout,
  fetchMicrostructure,
} from '../btc_ltf_alert.mjs';
import { EXCHANGES, totals } from '../app/js/derivs_core.js';
import { fetchAllCurrent, fetchFundingHistory, fetchOptions } from '../app/js/derivs_fetch.js';
import { buildFacts, cleanTitle, ltfBrief } from '../app/js/brief_core.js';
import { idText } from '../app/js/format.js';
import { summarizePositioningLs } from '../app/js/micro_core.js';

export const SNAPSHOT_SCHEMA = 1;
export const BRIEFS_SCHEMA = 1;
const BRIEFS_KEEP = 30;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const JOURNAL = join(ROOT, 'journal_master_v2.csv');
const JOURNAL_ROWS = 30;

const args = Object.fromEntries(
  process.argv.slice(2).filter(a => a.startsWith('--')).map(a => {
    const i = a.indexOf('=');
    return i < 0 ? [a.slice(2), 'true'] : [a.slice(2, i), a.slice(i + 1)];
  })
);

const iso = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';
const errText = e => String(e?.message || e).slice(0, 300);

// ---------- Paper journal (already public in this repo) ----------
function parseCsvLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (const ch of line) {
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export function readJournal(csvPath, maxRows = JOURNAL_ROWS) {
  if (!existsSync(csvPath)) return [];
  const lines = readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const hdr = parseCsvLine(lines[0]);
  const keepText = new Set(['bar_close_utc', 'bear_light', 'invest_regime', 'trade_action', 'sm_phase', 'top_light', 'prepump_light']);
  return lines.slice(1).slice(-maxRows).map(l => {
    const vals = parseCsvLine(l);
    const row = {};
    hdr.forEach((k, i) => {
      const v = vals[i] ?? '';
      if (keepText.has(k)) row[k] = v;
      else if (k === 'signal_change') row[k] = v === 'true';
      else row[k] = v === '' || isNaN(+v) ? null : +v;
    });
    return row;
  });
}

// ---------- Engines ----------
async function buildLtf() {
  const feeds = await loadLtfFeeds({ sym: 'BTC', offline: args['ltf-local'] === 'true' });
  const out = evaluateLtfEngine(feeds);
  const sig = sigma4hBar(feeds, out, { atr, computeCalibratedProbabilities }) || sigmaFromHud(out.calibrated_probability_hud);
  return {
    ltf: { ok: true, fresh: true, error: null, sigma_4h_bar: sig?.sigma ?? null, sigma_exact: !!sig?.exact, data: out },
    price: { source: feeds.src15m, hourly: hourlyCloses(feeds.bars15m), stats_24h: stats24h(feeds.bars15m) },
    feeds,
  };
}

// Removes everything that depends on the account size; percentages stay.
export function publicHtf(out) {
  const { telegram_html, capital_usd, combined_allocation_usd, ...rest } = out;
  const pctOnly = {};
  for (const [k, v] of Object.entries(combined_allocation_usd || {})) if (k.endsWith('_pct')) pctOnly[k] = v;
  return { ...rest, combined_allocation_pct: pctOnly };
}

async function buildHtf() {
  const master = await import('../btc_master_engine.mjs');
  const feeds = await master.fetchAllFeeds({});
  // The engine diffs against the journal to decide what counts as a change. Give it a throwaway
  // copy so the dashboard reports the same flips as Telegram without ever touching the real file.
  const tmp = mkdtempSync(join(tmpdir(), 'btc-dash-'));
  try {
    let logPaper = null;
    if (existsSync(JOURNAL)) { logPaper = join(tmp, 'journal.csv'); copyFileSync(JOURNAL, logPaper); }
    const invest = Number(process.env.INVEST_PCT ?? 50), trade = Number(process.env.TRADE_PCT ?? 50);
    const sum = invest + trade > 0 ? invest + trade : 100;
    const out = master.evaluateMasterEngine(feeds, {
      silent: true,
      logPaper,
      capital: 10000, // placeholder: every dollar amount is dropped by publicHtf()
      investShare: invest / sum,
      tradeShare: trade / sum,
      bearGold: process.env.BEAR_GOLD === 'true',
    });
    return { ok: true, fresh: true, error: null, data: publicHtf(out) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// Funding, open interest, funding history and options from the exchanges' public APIs.
// Exchanges that refuse this machine (Binance futures and Bybit block US servers) are recorded
// as unavailable; the app then reads them from the user's own device.
async function buildDerivs(prev) {
  const ids = EXCHANGES.map(e => e.id);
  const exchanges = await fetchAllCurrent(ids);
  const funding_hist = {};
  await Promise.all(ids.map(async id => {
    try { funding_hist[id] = await fetchFundingHistory(id, 90); }
    catch { if (prev?.funding_hist?.[id]) funding_hist[id] = prev.funding_hist[id]; }
  }));
  let options = null;
  try { options = await fetchOptions(); } catch { options = prev?.options ?? null; }
  if (!ids.some(id => exchanges[id].ok) && !options) throw new Error('semua sumber derivatif gagal');
  return { ok: true, fresh: true, error: null, at_utc: iso(Date.now()), exchanges, funding_hist, options };
}

// Coinbase premium, taker flow and large-trader positioning: the reading the Telegram alert uses.
// Returns the public block for the snapshot plus the raw reading (with 1H bars) for the trigger rules.
async function buildMicro(priceRef) {
  const raw = await fetchMicrostructure(priceRef);
  const { closed_1h_bars, live_spot_usd, ...data } = raw;
  if (!Object.values(data).some(v => v != null)) throw new Error('semua sumber mikrostruktur gagal');
  return { raw, block: { ok: true, fresh: true, error: null, at_utc: iso(Date.now()), data } };
}

// ---------- Notification history (data/briefs.json) ----------
const EMPTY_ALERT_STATE = {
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

// Same text format as the alert's LTF_WATCH_LEVELS setting: "price:label:side,price:label:side".
// Without that setting no tactical levels are watched here (the alert's built-in list is private to it).
export function parseWatchLevels(raw) {
  const out = [];
  for (const part of String(raw || '').split(',')) {
    const [pxStr, labelRaw, sideRaw] = part.split(':').map(x => x?.trim());
    const price = Number(pxStr);
    if (!isFinite(price) || price <= 0) continue;
    const side = sideRaw?.toUpperCase();
    out.push({
      price,
      id: (labelRaw || `LVL_${Math.round(price)}`).toUpperCase().replace(/[^A-Z0-9_]+/g, '_'),
      label: labelRaw || `$${Math.round(price).toLocaleString('en-US')}`,
      wickAlert: side === 'WICK',
      side: side === 'UP' ? 'UP' : side === 'DN' ? 'DN' : 'BOTH',
    });
  }
  return out;
}

// One pass of the alert rules over the newest closed 1H bar. Pure: returns the next file content.
// The rules, cooldown and state fields are the Telegram alert's own (evaluateHourlyAlerts).
export function advanceBriefs({ prev, eng, prev4hEng = null, micro, facts, nowMs, watchLevels = [], cooldownHours = 6, bars4h = null, evaluate = evaluateHourlyAlerts }) {
  const base = prev && prev.schema === BRIEFS_SCHEMA ? prev : null;
  const state = { ...EMPTY_ALERT_STATE, ...(base?.state || {}) };
  // First run, with nothing published yet: only record the state, so that conditions which
  // have been true for days are not reported as news.
  const alerts = base && state.last_bar_utc !== eng.decision_timestamp_utc
    ? evaluate({ eng, prev4hEng, micro, state, watchLevels, cooldownHours, nowMs, bars4h })
    : [];
  const items = base?.items ? [...base.items] : [];
  if (alerts.length) {
    const triggers = alerts.map(a => ({ key: a.key, severity: a.severity, title: cleanTitle(a.title), detail: idText(a.detail) }));
    items.unshift({ id: eng.decision_timestamp_utc, at_ms: nowMs, bar_utc: eng.decision_timestamp_utc, triggers, brief: ltfBrief(facts, { triggers }) });
  }
  const firedKeys = new Set(alerts.map(a => a.key));
  const fired = { ...state.last_fired_ms };
  for (const a of alerts) fired[a.key] = nowMs;
  for (const [k, ts] of Object.entries(fired)) if (nowMs - ts > 7 * 24 * 3600000) delete fired[k];
  return {
    schema: BRIEFS_SCHEMA,
    updated_utc: iso(nowMs),
    new_count: alerts.length,
    state: {
      last_bar_utc: eng.decision_timestamp_utc,
      last_price_usd: micro.live_spot_usd ?? eng.price_usd,
      last_1h_st_dir: eng.ltf_1h_hud.supertrend_10_3_dir,
      last_4h_st_dir: eng.htf_4h_anchor.supertrend_dir,
      last_e1b_status: eng.htf_4h_anchor.e1b_long_only_status ?? null,
      last_cb_prem_bps: micro.cb_prem_bps ?? null,
      last_skew_pts: micro.deribit_otm_skew_pts ?? null,
      last_top_pos_ls: micro.okx_top_pos_ls_1h ?? null,
      last_bottom_8h_bar_utc: (firedKeys.has('BOTTOM_INSTITUTIONAL_CONFIRMED') || firedKeys.has('BOTTOM_PANIC_EXHAUSTED'))
        ? (micro.tf_bottom_8h?.close_utc ?? state.last_bottom_8h_bar_utc)
        : (base ? state.last_bottom_8h_bar_utc : (micro.tf_bottom_8h?.close_utc ?? null)),
      last_top_12h_bar_utc: firedKeys.has('TOP_PERP_US_DIV_CONFIRMED')
        ? (micro.tf_top_12h?.close_utc ?? state.last_top_12h_bar_utc)
        : (base ? state.last_top_12h_bar_utc : (micro.tf_top_12h?.close_utc ?? null)),
      last_fired_ms: fired,
    },
    items: items.slice(0, BRIEFS_KEEP),
  };
}

// The facts sheet as the server sees it at build time.
function serverFacts(snap, microRaw, nowMs) {
  const rows = EXCHANGES.map(ex => ({ ...ex, data: snap.derivs?.exchanges?.[ex.id]?.ok ? snap.derivs.exchanges[ex.id].data : null }));
  return buildFacts({
    now: nowMs,
    price: microRaw.live_spot_usd ?? snap.price?.stats_24h?.last_usd ?? null,
    stats: snap.price?.stats_24h ?? null,
    ltf: snap.ltf.data, sigma: snap.ltf.sigma_4h_bar, prob: computeCalibratedProbabilities,
    htf: snap.htf?.data ?? null,
    derivs: { rows, totals: totals(rows.map(r => r.data)), hist: snap.derivs?.funding_hist || {}, options: snap.derivs?.options ?? null },
    micro: { at_ms: nowMs, data: snap.micro.data },
  });
}

// Reads the previously published file. A missing file (first deploy) or an unreadable format
// returns null. A file that cannot be reached after retries also returns null, unless
// required is set: the notification history lives only in the published copy, so losing the
// connection must not be mistaken for "no history yet".
async function fetchPrev(url, schema, { required = false } = {}) {
  if (!url) return null;
  let why = 'tidak ada jawaban';
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise(res => setTimeout(res, 2000 * attempt));
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
      if (r.status === 404) return null;
      if (r.ok) {
        const body = await r.text();
        try { const j = JSON.parse(body); return j && j.schema === schema ? j : null; } catch { return null; }
      }
      why = `HTTP ${r.status}`;
    } catch (e) { why = errText(e); }
  }
  if (required) throw new Error(`${url}: ${why}`);
  return null;
}

// Keeps the last good block on screen (marked not fresh) when a data source is down.
function orPrevious(name, err, prevBlock) {
  console.error(`[dashboard] ${name} failed: ${errText(err)}`);
  if (prevBlock?.data) return { ...prevBlock, fresh: false, error: errText(err) };
  return { ok: false, fresh: false, error: errText(err), data: null };
}

async function buildScalp() {
  const feeds = await loadScalpFeeds({ offline: args['ltf-local'] === 'true' });
  const out = evaluateScalpSetup({
    bars15m: feeds.bars15m,
    bars4h: feeds.bars4h,
    micro: feeds.micro,
    liveSpotUsd: feeds.live_spot_usd,
  });
  return { ok: true, fresh: true, error: null, source: feeds.source, data: out };
}

// Summarizes 1H/4H Spot vs Perp Taker Delta, short-term Coin-OI regime (Short Covering vs New Longs/Shorts),
// and Spot Orderbook Bid/Ask Walls + Air Pockets (empty liquidity gaps >= 2 buckets / >= $1,000).
export function summarizeOrderflowAndWalls(micro, eng = null) {
  if (!micro) return { intraday_flow: null, orderbook_walls: null };
  const livePx = micro.live_spot_usd ?? eng?.price_usd ?? micro.bin_closed_1h_bar?.c ?? null;

  // 1) 1H & 4H Spot vs Perp Taker Delta + Coin-OI 1H/4H Regime
  const raw1h = Array.isArray(micro.bin_1h_bars) && micro.bin_1h_bars.length >= 5
    ? micro.bin_1h_bars
    : (Array.isArray(micro.closed_1h_bars) ? micro.closed_1h_bars : []);
  const perpMap = micro.perp_oi_1h_map instanceof Map ? micro.perp_oi_1h_map : null;

  let price1hPct = null, price4hPct = null;
  let spot1hBtc = micro.binance_spot_delta_1h_btc ?? null;
  let spot4hBtc = micro.bin_spot_delta_4h_latest_btc ?? null;
  let perp1hBtc = null, perp4hBtc = null;
  let oiLatestBtc = null, oi1hChgBtc = null, oi1hChgPct = null, oi4hChgBtc = null, oi4hChgPct = null;

  if (raw1h.length >= 2) {
    const cur = raw1h[raw1h.length - 1], prev1 = raw1h[raw1h.length - 2];
    if (cur?.c > 0 && prev1?.c > 0) price1hPct = +(((cur.c / prev1.c) - 1) * 100).toFixed(2);
    if (spot1hBtc == null && cur?.delta != null) spot1hBtc = Math.round(cur.delta);
    if (raw1h.length >= 5) {
      const prev4 = raw1h[raw1h.length - 5];
      if (cur?.c > 0 && prev4?.c > 0) price4hPct = +(((cur.c / prev4.c) - 1) * 100).toFixed(2);
      if (spot4hBtc == null) {
        const last4 = raw1h.slice(-4);
        if (last4.every(b => typeof b.delta === 'number')) {
          spot4hBtc = Math.round(last4.reduce((s, b) => s + b.delta, 0));
        }
      }
    }
    if (perpMap && perpMap.size > 0) {
      const pCur = perpMap.get(cur.t), pPrev1 = perpMap.get(prev1.t);
      if (pCur?.perp_delta_btc != null) perp1hBtc = Math.round(pCur.perp_delta_btc);
      const last4Perp = raw1h.slice(-4).map(b => perpMap.get(b.t)?.perp_delta_btc).filter(v => v != null && isFinite(v));
      if (last4Perp.length >= 3) perp4hBtc = Math.round(last4Perp.reduce((s, v) => s + v, 0));

      if (pCur?.oi_btc > 0) {
        oiLatestBtc = Math.round(pCur.oi_btc);
        if (pPrev1?.oi_btc > 0) {
          oi1hChgBtc = Math.round(pCur.oi_btc - pPrev1.oi_btc);
          oi1hChgPct = +(((pCur.oi_btc / pPrev1.oi_btc) - 1) * 100).toFixed(2);
        }
        if (raw1h.length >= 5) {
          const pPrev4 = perpMap.get(raw1h[raw1h.length - 5].t);
          if (pPrev4?.oi_btc > 0) {
            oi4hChgBtc = Math.round(pCur.oi_btc - pPrev4.oi_btc);
            oi4hChgPct = +(((pCur.oi_btc / pPrev4.oi_btc) - 1) * 100).toFixed(2);
          }
        }
      }
    }
  }

  const classifyOiMove = (pxPct, oiPct) => {
    if (pxPct == null || oiPct == null) return 'UNAVAILABLE';
    if (pxPct >= 0.12 && oiPct <= -0.06) return 'SHORT_COVERING';
    if (pxPct >= 0.12 && oiPct >= 0.06) return 'NEW_LONGS_ENTERING';
    if (pxPct <= -0.12 && oiPct >= 0.06) return 'NEW_SHORTS_ENTERING';
    if (pxPct <= -0.12 && oiPct <= -0.06) return 'LONG_LIQUIDATION_FLUSH';
    return 'FLAT_BALANCED';
  };

  let flowDriver1h = 'MIXED_NEUTRAL';
  if (perp1hBtc != null && perp1hBtc >= 150 && (spot1hBtc ?? 0) < perp1hBtc * 0.35) flowDriver1h = 'HOLLOW_PERP_LED';
  else if (spot1hBtc != null && spot1hBtc >= 120 && (perp1hBtc == null || spot1hBtc >= perp1hBtc * 0.5)) flowDriver1h = 'GENUINE_SPOT_LED';
  else if (spot1hBtc != null && spot1hBtc <= -120) flowDriver1h = 'SPOT_SELLING_PRESSURE';
  else if (perp1hBtc != null && perp1hBtc <= -150 && (spot1hBtc ?? 0) > -60) flowDriver1h = 'PERP_SHORT_PRESSURE';

  const intradayFlow = {
    price_1h_chg_pct: price1hPct,
    price_4h_chg_pct: price4hPct,
    spot_delta_1h_btc: spot1hBtc,
    spot_delta_live_1h_btc: micro.binance_spot_delta_live_1h_btc ?? null,
    spot_delta_4h_btc: spot4hBtc,
    spot_delta_4h_live_btc: micro.bin_spot_delta_4h_live_btc ?? null,
    perp_delta_1h_btc: perp1hBtc,
    perp_delta_4h_btc: perp4hBtc,
    perp_delta_source: micro.perp_delta_source ?? null,
    flow_driver_1h: flowDriver1h,
    oi_source: micro.perp_oi_source ?? null,
    oi_latest_btc: oiLatestBtc,
    oi_1h_chg_btc: oi1hChgBtc,
    oi_1h_chg_pct: oi1hChgPct,
    oi_4h_chg_btc: oi4hChgBtc,
    oi_4h_chg_pct: oi4hChgPct,
    oi_regime_1h: classifyOiMove(price1hPct, oi1hChgPct),
    oi_regime_4h: classifyOiMove(price4hPct, oi4hChgPct),
    okx_oi_6h_chg_pct: micro.okx_oi_6h_chg_pct ?? null,
    okx_oi_24h_chg_pct: micro.okx_oi_24h_chg_pct ?? null,
    okx_taker_buy_1h_m: micro.okx_taker_1h_buy_m ?? null,
    okx_taker_sell_1h_m: micro.okx_taker_1h_sell_m ?? null,
    okx_next_funding_8h_pct: micro.okx_next_funding_8h_pct ?? null,
    hl_oi_btc: micro.hl_oi_btc ?? null,
    hl_basis_usd: micro.hl_basis_usd ?? null,
    hl_prem_bps: micro.hl_prem_bps ?? null,
  };

  // 2) Orderbook Bid/Ask Walls (Coinbase + Binance Spot) + Air-Pocket Detector
  const bids = Array.isArray(micro.bid_walls) ? micro.bid_walls.slice(0, 8) : [];
  const asks = Array.isArray(micro.ask_walls) ? micro.ask_walls.slice(0, 8) : [];
  const step = livePx >= 80000 ? 1000 : 500;
  const minGap = step * 2; // >= $1,000 ($2,000 when >= $80k) with no >=60/40 BTC wall

  let downsideAirPocket = null;
  if (livePx > 0 && bids.length) {
    let prevFloor = Math.floor(livePx / step) * step;
    for (const w of bids) {
      const gap = prevFloor - w.hi;
      if (gap >= minGap) {
        downsideAirPocket = {
          from_usd: prevFloor,
          to_usd: w.hi,
          gap_usd: Math.round(gap),
          gap_pct: +((gap / livePx) * 100).toFixed(2),
          landing_wall_label: `$${w.lo.toLocaleString('en-US')}–$${w.hi.toLocaleString('en-US')} (${w.btc} BTC)`,
        };
        break;
      }
      prevFloor = w.lo;
    }
  }

  let upsideAirPocket = null;
  if (livePx > 0 && asks.length) {
    let prevCeil = Math.ceil(livePx / step) * step;
    for (const w of asks) {
      const gap = w.lo - prevCeil;
      if (gap >= minGap) {
        upsideAirPocket = {
          from_usd: prevCeil,
          to_usd: w.lo,
          gap_usd: Math.round(gap),
          gap_pct: +((gap / livePx) * 100).toFixed(2),
          ceiling_wall_label: `$${w.lo.toLocaleString('en-US')}–$${w.hi.toLocaleString('en-US')} (${w.btc} BTC)`,
        };
        break;
      }
      prevCeil = w.hi;
    }
  }

  const bidSum = +(bids.slice(0, 6).reduce((s, w) => s + (w.btc || 0), 0)).toFixed(1);
  const askSum = +(asks.slice(0, 6).reduce((s, w) => s + (w.btc || 0), 0)).toFixed(1);
  const orderbookWalls = (bids.length || asks.length) ? {
    ref_spot_usd: livePx ? Math.round(livePx) : null,
    bucket_step_usd: step,
    bid_top6_total_btc: bidSum,
    ask_top6_total_btc: askSum,
    bid_ask_ratio: askSum > 0 ? +(bidSum / askSum).toFixed(2) : null,
    bids: bids.map(w => ({
      ...w,
      dist_pct: livePx > 0 ? +((((w.hi + w.lo) * 0.5 / livePx) - 1) * 100).toFixed(2) : null,
    })),
    asks: asks.map(w => ({
      ...w,
      dist_pct: livePx > 0 ? +((((w.hi + w.lo) * 0.5 / livePx) - 1) * 100).toFixed(2) : null,
    })),
    downside_air_pocket: downsideAirPocket,
    upside_air_pocket: upsideAirPocket,
  } : null;

  return { intraday_flow: intradayFlow, orderbook_walls: orderbookWalls };
}

async function fetchServerPositioningExtras() {
  const getSoft = url => fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null);
  const [okxTopAcc, gateStats, htxPos, htxAcc, binTopPos, binTopAcc] = await Promise.all([
    getSoft('https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio-contract-top-trader?instId=BTC-USDT-SWAP&period=1H&limit=1'),
    getSoft('https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract=BTC_USDT&interval=1h&limit=1'),
    getSoft('https://api.hbdm.com/linear-swap-api/v1/swap_elite_position_ratio?contract_code=BTC-USDT&period=60min'),
    getSoft('https://api.hbdm.com/linear-swap-api/v1/swap_elite_account_ratio?contract_code=BTC-USDT&period=60min'),
    getSoft('https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=BTCUSDT&period=1h&limit=1'),
    getSoft('https://fapi.binance.com/futures/data/topLongShortAccountRatio?symbol=BTCUSDT&period=1h&limit=1'),
  ]);

  const okxWhaleAcc = +okxTopAcc?.data?.[0]?.[1];
  const gRow = Array.isArray(gateStats) && gateStats.length ? gateStats[gateStats.length - 1] : null;
  const hpList = htxPos?.data?.list, haList = htxAcc?.data?.list;
  const hp = Array.isArray(hpList) && hpList.length ? hpList[hpList.length - 1] : null;
  const ha = Array.isArray(haList) && haList.length ? haList[haList.length - 1] : null;
  const htxPosLs = (+hp?.buy_ratio > 0 && +hp?.sell_ratio > 0) ? (+hp.buy_ratio / +hp.sell_ratio) : null;
  const htxAccLs = (+ha?.buy_ratio > 0 && +ha?.sell_ratio > 0) ? (+ha.buy_ratio / +ha.sell_ratio) : null;
  const htxHedgedPct = (ha?.locked_ratio != null && isFinite(+ha.locked_ratio) && +ha.locked_ratio >= 0) ? (+ha.locked_ratio * 100) : null;
  const bP = Array.isArray(binTopPos) && binTopPos.length ? +binTopPos[binTopPos.length - 1]?.longShortRatio : null;
  const bA = Array.isArray(binTopAcc) && binTopAcc.length ? +binTopAcc[binTopAcc.length - 1]?.longShortRatio : null;

  return {
    okx_whale_acc_ls: okxWhaleAcc > 0 ? okxWhaleAcc : null,
    gate_whale_acc_ls: +gRow?.top_lsr_account > 0 ? +gRow.top_lsr_account : null,
    htx_whale_pos_ls: htxPosLs,
    htx_whale_acc_ls: htxAccLs,
    htx_whale_hedged_pct: htxHedgedPct,
    bin_whale_pos_ls: bP > 0 ? bP : null,
    bin_whale_acc_ls: bA > 0 ? bA : null,
  };
}

// Assembles all continuous 1H/4H/8H/12H tactical & microstructure radars from btc_ltf_alert.mjs (v1.25).
export function buildLtfRadars({ micro, eng = null, bars4h = null, derivs = null, lsExtras = null, nowMs = Date.now() } = {}) {
  if (!micro) return null;
  const { intraday_flow, orderbook_walls } = summarizeOrderflowAndWalls(micro, eng);
  const ex = derivs?.exchanges || {};
  const exLs = id => (ex[id]?.ok && ex[id].data?.ls_ratio > 0 ? ex[id].data.ls_ratio : null);
  const positioning_ls = summarizePositioningLs({
    binance: {
      origin: 'snapshot',
      retail_ls: exLs('binance'),
      whale_pos_ls: lsExtras?.bin_whale_pos_ls ?? null,
      whale_acc_ls: lsExtras?.bin_whale_acc_ls ?? null,
    },
    okx: {
      origin: 'snapshot',
      retail_ls: micro.okx_ls_1h ?? exLs('okx'),
      whale_pos_ls: micro.okx_top_pos_ls_1h ?? null,
      whale_acc_ls: lsExtras?.okx_whale_acc_ls ?? null,
    },
    bybit: {
      origin: 'snapshot',
      retail_ls: exLs('bybit'),
    },
    bitget: {
      origin: 'snapshot',
      retail_ls: exLs('bitget'),
    },
    gate: {
      origin: 'snapshot',
      retail_ls: micro.gate_acc_ls_1h ?? null,
      whale_pos_ls: micro.gate_top_pos_ls_1h ?? null,
      whale_acc_ls: lsExtras?.gate_whale_acc_ls ?? null,
    },
    htx: {
      origin: 'snapshot',
      whale_pos_ls: lsExtras?.htx_whale_pos_ls ?? null,
      whale_acc_ls: lsExtras?.htx_whale_acc_ls ?? null,
      whale_hedged_pct: lsExtras?.htx_whale_hedged_pct ?? null,
    },
  });
  return {
    at_utc: iso(nowMs),
    bar_utc: eng?.decision_timestamp_utc ?? null,
    intraday_flow,
    orderbook_walls,
    positioning_ls,
    support_resistance: eng ? computeSupportResistance({ eng, micro }) : null,
    long_washout: evaluateLongWashout(micro),
    short_washout: evaluateShortWashout(micro, eng),
    pump_signal: evaluatePumpSignal(micro, eng),
    bottoming_process: evaluateBottomingProcess(micro, eng, bars4h),
    topping_process: evaluateToppingProcess(micro, eng, bars4h),
    bear_pump_bart_watch: evaluateBearPumpBartWatch(micro, eng, bars4h),
    weekly_open_fakeout: evaluateWeeklyOpenFakeout(micro, eng, bars4h),
    intra_range_w2_sweep: evaluateIntraRangeW2Sweep(micro, eng, bars4h),
    spot_buying_return: evaluateSpotBuyingReturn(micro, eng, bars4h),
    short_reload_guard: evaluateShortReloadGuard(micro, eng, bars4h),
    options_expiry_pin: evaluateOptionsExpiryPin(micro, nowMs),
    trapped_late_shorts: evaluateTrappedLateShorts(micro, eng, bars4h),
    trapped_late_longs: evaluateTrappedLateLongs(micro, eng, bars4h),
    funding_breadth_radar: evaluateMultiVenueFundingBreadth(micro, eng, bars4h),
    bear_m_top_rollover: evaluateBearMTopRollover(micro, eng, bars4h),
    bear_range_high_purge: evaluateBearRangeHighPurge(micro, eng, bars4h),
    retail_short_capitulation: evaluateRetailShortCapitulation(micro),
    failed_breakdown_squeeze: evaluateFailedBreakdownSqueeze(micro, eng, bars4h),
    swing_microscope: evaluateSwingMicroscope(micro, eng, bars4h),
    high_bounce_rocket_radar: evaluateHighBounceRocketRadar(micro, eng, bars4h),
  };
}

// Returns { snap, briefs }: the two files under data/.
export async function buildSnapshot({ prev = null, prevBriefs = null, skipHtf = false, watchLevels = [], cooldownHours = 6 } = {}) {
  const snap = {
    schema: SNAPSHOT_SCHEMA,
    built_at_utc: iso(Date.now()),
    build: { commit: (process.env.GITHUB_SHA || '').slice(0, 7) || null, run_id: process.env.GITHUB_RUN_ID || null },
    htf: null, ltf: null, scalp: null, price: null, derivs: null, micro: null, radars: null,
    journal: readJournal(JOURNAL),
  };

  let feeds = null;
  try {
    const r = await buildLtf();
    snap.ltf = r.ltf; snap.price = r.price; feeds = r.feeds;
  } catch (e) {
    snap.ltf = orPrevious('LTF engine', e, prev?.ltf);
    snap.price = prev?.price ?? null;
  }

  try {
    snap.scalp = await buildScalp();
  } catch (e) {
    snap.scalp = orPrevious('Scalp engine', e, prev?.scalp);
  }

  try { snap.derivs = await buildDerivs(prev?.derivs); }
  catch (e) {
    console.error(`[dashboard] derivatives failed: ${errText(e)}`);
    snap.derivs = prev?.derivs?.exchanges
      ? { ...prev.derivs, fresh: false, error: errText(e) }
      : { ok: false, fresh: false, error: errText(e), at_utc: null, exchanges: {}, funding_hist: {}, options: null };
  }

  if (skipHtf) {
    snap.htf = prev?.htf ?? { ok: false, fresh: false, error: 'HTF dilewati pada build ini', data: null };
  } else {
    try { snap.htf = await buildHtf(); }
    catch (e) { snap.htf = orPrevious('HTF engine', e, prev?.htf); }
  }

  let microRaw = null;
  try {
    const m = await buildMicro(snap.ltf?.data?.price_usd ?? null);
    snap.micro = m.block; microRaw = m.raw;
  } catch (e) { snap.micro = orPrevious('microstructure', e, prev?.micro); }

  if (microRaw) {
    try {
      const lsExtras = await fetchServerPositioningExtras();
      const nowMs = Date.now();
      snap.radars = {
        ok: true,
        fresh: Boolean(snap.micro?.fresh && (!snap.ltf?.data || snap.ltf.fresh)),
        error: null,
        at_utc: iso(nowMs),
        data: buildLtfRadars({ micro: microRaw, eng: snap.ltf?.data ?? null, bars4h: feeds?.bars4h ?? null, derivs: snap.derivs, lsExtras, nowMs }),
      };
    } catch (e) { snap.radars = orPrevious('LTF tactical radars', e, prev?.radars); }
  } else {
    snap.radars = prev?.radars?.data
      ? { ...prev.radars, fresh: false, error: snap.micro?.error || 'mikrostruktur tidak tersedia' }
      : { ok: false, fresh: false, error: snap.micro?.error || 'mikrostruktur tidak tersedia', at_utc: null, data: null };
  }

  // Notification history. Without a fresh LTF run and a fresh microstructure reading the rules
  // cannot be checked, so the previous history is carried forward untouched.
  let briefs = prevBriefs && prevBriefs.schema === BRIEFS_SCHEMA ? { ...prevBriefs, new_count: 0 } : null;
  if (feeds && microRaw && snap.ltf.fresh) {
    try {
      const eng = snap.ltf.data, nowMs = Date.now();
      let prev4hEng = null;
      try { if (feeds.bars4h?.length > 250) prev4hEng = evaluateLtfEngine({ ...feeds, bars4h: feeds.bars4h.slice(0, -1) }); } catch { prev4hEng = null; }
      briefs = advanceBriefs({ prev: prevBriefs, eng, prev4hEng, micro: microRaw, facts: serverFacts(snap, microRaw, nowMs), nowMs, watchLevels, cooldownHours, bars4h: feeds.bars4h });
    } catch (e) { console.error(`[dashboard] briefs failed: ${errText(e)}`); }
  }
  briefs ??= { schema: BRIEFS_SCHEMA, updated_utc: iso(Date.now()), new_count: 0, state: null, items: [] };
  return { snap, briefs };
}

// ---------- Site assembly ----------
function listFiles(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p, base));
    else out.push(relative(base, p).split('\\').join('/'));
  }
  return out;
}

export function assembleSite(outDir) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(join(ROOT, 'app'), outDir, { recursive: true });
  rmSync(join(outDir, 'package.json'), { force: true }); // only tells Node that app/js is ESM; not part of the site

  // The browser runs these exact files (byte-identical) for the live LTF and Scalp panels.
  mkdirSync(join(outDir, 'engine', 'lib'), { recursive: true });
  copyFileSync(join(ROOT, 'btc_ltf_engine.mjs'), join(outDir, 'engine', 'btc_ltf_engine.mjs'));
  copyFileSync(join(ROOT, 'btc_scalp_engine.mjs'), join(outDir, 'engine', 'btc_scalp_engine.mjs'));
  copyFileSync(join(ROOT, 'lib', 'quant_core.mjs'), join(outDir, 'engine', 'lib', 'quant_core.mjs'));
  writeFileSync(join(outDir, '.nojekyll'), '');

  // Stamp the service worker with the shell's content hash, so phones refresh the cached
  // shell only when the app itself changes — not on every hourly data deploy.
  const shell = listFiles(outDir).filter(f => f !== 'sw.js' && !f.startsWith('data/') && !f.startsWith('.'));
  const hash = createHash('sha256');
  for (const f of shell) { hash.update(f); hash.update(readFileSync(join(outDir, f))); }
  const buildId = hash.digest('hex').slice(0, 12);
  const swPath = join(outDir, 'sw.js');
  const sw = readFileSync(swPath, 'utf8');
  if (!sw.includes('__BUILD_ID__') || !sw.includes('"__PRECACHE__"')) throw new Error('sw.js is missing its build placeholders');
  writeFileSync(swPath, sw.replace('__BUILD_ID__', buildId).replace('"__PRECACHE__"', JSON.stringify(['./', ...shell])));
  return { buildId, files: shell.length };
}

// ---------- CLI ----------
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const outDir = resolve(args.out && args.out !== 'true' ? args.out : '_site');
  const site = assembleSite(outDir);
  const prevUrl = args['prev-url'] && args['prev-url'] !== 'true' ? args['prev-url'] : null;
  const prev = await fetchPrev(prevUrl, SNAPSHOT_SCHEMA);
  let prevBriefs = null;
  try { prevBriefs = await fetchPrev(prevUrl ? prevUrl.replace(/snapshot\.json$/, 'briefs.json') : null, BRIEFS_SCHEMA, { required: true }); }
  catch (e) {
    // Publishing now would replace the stored history with an empty one. The site that is
    // already online stays as it is, and the next run tries again.
    console.error(`[dashboard] previous notification history unreachable, nothing published: ${errText(e)}`);
    process.exit(1);
  }
  const { snap, briefs } = await buildSnapshot({
    prev, prevBriefs, skipHtf: args['skip-htf'] === 'true',
    watchLevels: parseWatchLevels(process.env.LTF_WATCH_LEVELS),
    cooldownHours: Number(process.env.LTF_COOLDOWN_HOURS) > 0 ? Number(process.env.LTF_COOLDOWN_HOURS) : 6,
  });
  mkdirSync(join(outDir, 'data'), { recursive: true });
  const json = JSON.stringify(snap);
  writeFileSync(join(outDir, 'data', 'snapshot.json'), json);
  writeFileSync(join(outDir, 'data', 'briefs.json'), JSON.stringify(briefs));

  console.error(`[dashboard] shell ${site.buildId} (${site.files} files) -> ${outDir}`);
  console.error(`[dashboard] LTF ok=${snap.ltf.ok} fresh=${snap.ltf.fresh} sigma_exact=${snap.ltf.sigma_exact ?? 'n/a'} | HTF ok=${snap.htf.ok} fresh=${snap.htf.fresh} | snapshot ${(json.length / 1024).toFixed(1)} KB`);
  const dv = snap.derivs, exOk = Object.entries(dv.exchanges).filter(([, x]) => x.ok).map(([id]) => id);
  console.error(`[dashboard] derivatives fresh=${dv.fresh} exchanges=${exOk.join(',') || 'none'} funding_hist=${Object.keys(dv.funding_hist).join(',') || 'none'} options=${dv.options ? dv.options.expiries.length + ' expiries' : 'none'}`);
  console.error(`[dashboard] microstructure fresh=${snap.micro.fresh} | briefs stored=${briefs.items.length} new=${briefs.new_count}${briefs.new_count ? ' (' + briefs.items[0].triggers.map(t => t.key).join(',') + ')' : ''}${prevBriefs ? '' : ' (no previous history: state recorded only)'}`);
  // A build with no usable data at all is a failure; a partial one still ships.
  if (!snap.ltf.data && !snap.htf.data) process.exit(1);
}
