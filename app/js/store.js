// App state and the read models the screens draw from.
import { EXCHANGES, totals } from './derivs_core.js';
import { buildFacts } from './brief_core.js';
import { mergePositioningLs } from './micro_core.js';

export const state = {
  route: 'ringkasan',
  snap: null,            // data/snapshot.json
  snapStatus: 'loading', // loading | ok | error
  snapError: null,
  ltfLive: null,         // { out, sigma, hourly, stats, source, at } computed in the browser
  ltfLiveStatus: 'idle', // idle | loading | ok | error
  ltfLiveError: null,
  scalpLive: null,         // { out, source, at } computed in the browser every 15m
  scalpLiveStatus: 'idle', // idle | loading | ok | error
  scalpLiveError: null,
  microLive: null,         // { at_ms, at_utc, cb, microPatch, intraday_flow, orderbook_walls, positioning_ls } every 2m in browser
  microLiveStatus: 'idle', // idle | loading | ok | error
  microLiveError: null,
  engine: null,          // LTF engine functions once imported in the browser
  ticker: null,          // { price, change_pct, high, low, src, ts } from the live price feed
  tickerStatus: 'off',   // off | connecting | live | polling | down
  calc: { up: '', dn: '' },
  // Derivatives fetched by this device: cur[id] = { ok, data | error }, hist[id] = { t0, r }
  derivs: { cur: null, hist: {}, options: null, status: 'idle' },
  fundingDays: 30,
  fundingTableOpen: false,
  // Notifikasi screen: history file, hand-edited calendar, and this device's Coinbase premium reading
  notif: { briefs: null, briefsError: null, calendar: null, calendarError: null, cb: null, status: 'idle' },
  notifTab: 'ltf',
  notifOpen: {},         // which <details> are open, so a data refresh does not close them
};

// LTF read model: the browser's own engine run when it is at least as new as the snapshot.
export function ltfModel() {
  const blk = state.snap?.ltf, live = state.ltfLive;
  const snapT = blk?.data ? Date.parse(blk.data.decision_timestamp_utc) : -Infinity;
  if (live && Date.parse(live.out.decision_timestamp_utc) >= snapT) {
    return { data: live.out, sigma: live.sigma?.sigma ?? null, sigmaExact: !!live.sigma?.exact, hourly: live.hourly, stats: live.stats, origin: 'live', source: live.source, fresh: true };
  }
  if (blk?.data) {
    const price = state.snap.price || {};
    return { data: blk.data, sigma: blk.sigma_4h_bar ?? null, sigmaExact: !!blk.sigma_exact, hourly: price.hourly, stats: price.stats_24h, origin: 'snapshot', source: price.source, fresh: blk.fresh !== false };
  }
  return null;
}

// 15m Scalp read model: prefers browser's live evaluation when >= server snapshot timestamp.
export function scalpModel() {
  const blk = state.snap?.scalp, live = state.scalpLive;
  const snapT = blk?.data ? Date.parse(blk.data.decision_timestamp_utc) : -Infinity;
  if (live && Date.parse(live.out.decision_timestamp_utc) >= snapT) {
    return { data: live.out, origin: 'live', source: live.source, fresh: true };
  }
  if (blk?.data) {
    return { data: blk.data, origin: 'snapshot', source: blk.source ?? null, fresh: blk.fresh !== false };
  }
  return null;
}

export function htfModel() {
  const blk = state.snap?.htf;
  return blk?.data ? { data: blk.data, fresh: blk.fresh !== false, error: blk.error } : null;
}

export function radarsModel() {
  const blk = state.snap?.radars, live = state.microLive;
  if (!blk?.data && !live) return null;
  const snapAtUtc = blk?.at_utc ?? blk?.data?.at_utc ?? null;
  const snapMs = snapAtUtc ? Date.parse(snapAtUtc) : -Infinity;
  const useLive = Boolean(live && live.at_ms >= snapMs);
  const baseData = blk?.data || {};
  const mergedLs = mergePositioningLs(baseData.positioning_ls, useLive ? live.positioning_ls : null, state.derivs?.cur)
    || baseData.positioning_ls
    || null;
  const data = useLive ? {
    ...baseData,
    intraday_flow: { ...(baseData.intraday_flow || {}), ...(live.intraday_flow || {}) },
    orderbook_walls: live.orderbook_walls || baseData.orderbook_walls || null,
    positioning_ls: mergedLs,
  } : (mergedLs !== baseData.positioning_ls ? { ...baseData, positioning_ls: mergedLs } : baseData);
  return {
    data,
    at_utc: snapAtUtc ?? live?.at_utc ?? null,
    live_at_ms: useLive ? live.at_ms : null,
    live_at_utc: useLive ? live.at_utc : null,
    origin: useLive ? 'live' : 'snapshot',
    fresh: useLive || blk?.fresh !== false,
    error: blk?.error ?? null,
  };
}

export function microModel() {
  const blk = state.snap?.micro, live = state.microLive;
  if (!blk?.data && !live?.microPatch) return null;
  const snapAtUtc = blk?.at_utc ?? null;
  const snapMs = snapAtUtc ? Date.parse(snapAtUtc) : -Infinity;
  const useLive = Boolean(live?.microPatch && live.at_ms >= snapMs);
  return {
    data: useLive ? { ...(blk?.data || {}), ...live.microPatch } : (blk?.data || {}),
    at_utc: snapAtUtc ?? live?.at_utc ?? null,
    live_at_ms: useLive ? live.at_ms : null,
    live_at_utc: useLive ? live.at_utc : null,
    origin: useLive ? 'live' : 'snapshot',
    fresh: useLive || blk?.fresh !== false,
    error: blk?.error ?? null,
  };
}

// Best available price: live ticker, else the last closed 15m bar, else the last closed 1H bar.
export function priceNow() {
  if (state.ticker?.price > 0) return { price: state.ticker.price, kind: 'live' };
  const ltf = ltfModel();
  if (ltf?.stats?.last_usd > 0) return { price: ltf.stats.last_usd, kind: 'close15m', at: ltf.stats.as_of_ms };
  if (ltf?.data?.price_usd > 0) return { price: ltf.data.price_usd, kind: 'close1h', at: Date.parse(ltf.data.decision_timestamp_utc) };
  const htf = htfModel();
  if (htf?.data?.book_2_trade_v2?.price > 0) return { price: htf.data.book_2_trade_v2.price, kind: 'close4h' };
  return null;
}

const FILL_MAX_AGE_MS = 6 * 3600000;

// Derivatives read model. Per exchange: this device's own reading first, then the server snapshot.
export function derivsModel() {
  const snap = state.snap?.derivs, live = state.derivs;
  const rows = EXCHANGES.map(ex => {
    const mine = live.cur?.[ex.id], srv = snap?.exchanges?.[ex.id];
    if (mine?.ok) {
      // Some statistics endpoints (OKX open-interest history and long/short) cannot be read from
      // a browser. A recent server reading fills just those fields.
      const data = { ...mine.data }, filled = [];
      if (srv?.ok && data.at_ms - srv.data.at_ms < FILL_MAX_AGE_MS) {
        for (const key of ['oi_24h_chg_pct', 'ls_ratio']) if (data[key] == null && srv.data[key] != null) { data[key] = srv.data[key]; filled.push(key); }
      }
      return { ...ex, origin: 'live', data, filled, filledAt: filled.length ? srv.data.at_ms : null };
    }
    if (srv?.ok) return { ...ex, origin: 'snapshot', data: srv.data };
    return { ...ex, origin: 'none', data: null, error: mine?.error ?? srv?.error ?? null };
  });
  const srvOpt = snap?.options ?? null, myOpt = live.options;
  return {
    rows,
    totals: totals(rows.map(r => r.data)),
    hist: { ...(snap?.funding_hist || {}), ...live.hist },
    options: myOpt && (!srvOpt || myOpt.at_ms >= srvOpt.at_ms) ? myOpt : srvOpt,
    loading: live.status === 'loading' && !live.cur && !snap?.exchanges,
  };
}

const HOURLY_MAX_AGE_MS = 90 * 60000; // "last hour" readings older than this are not used
const CB_LIVE_MAX_AGE_MS = 5 * 60000;

// Everything the template brief is written from, as this device sees it right now.
export function factsNow(nowMs = Date.now()) {
  const ltf = ltfModel();
  if (!ltf) return null;
  const m = derivsModel(), px = priceNow(), t = state.ticker;
  const mic = microModel(), micAt = mic?.live_at_ms ?? (mic?.at_utc ? Date.parse(mic.at_utc) : null);
  const hourlyFresh = !!mic?.data && micAt != null && nowMs - micAt < HOURLY_MAX_AGE_MS;
  const cbRaw = state.notif.cb || state.microLive?.cb || null;
  const cb = cbRaw && nowMs - cbRaw.at_ms < CB_LIVE_MAX_AGE_MS ? cbRaw : null;
  const facts = buildFacts({
    now: nowMs,
    price: px?.price ?? null,
    stats: ltf.stats ? { ...ltf.stats, change_pct: t?.change_pct ?? ltf.stats.change_pct } : null,
    ltf: ltf.data, sigma: ltf.sigma, prob: state.engine?.computeCalibratedProbabilities ?? null,
    htf: htfModel()?.data ?? null,
    derivs: { rows: m.rows, totals: m.totals, hist: m.hist, options: m.options },
    micro: hourlyFresh || cb ? { at_ms: micAt, data: hourlyFresh ? mic.data : {}, live: cb } : null,
  });
  if (facts) facts.meta = { ltfOrigin: ltf.origin, priceKind: px?.kind ?? null, hourlyFresh, microAt: micAt, cbLive: !!cb, derivsLive: m.rows.some(r => r.origin === 'live') };
  return facts;
}
