// App state and the read models the screens draw from.
import { EXCHANGES, totals } from './derivs_core.js';

export const state = {
  route: 'ringkasan',
  snap: null,            // data/snapshot.json
  snapStatus: 'loading', // loading | ok | error
  snapError: null,
  ltfLive: null,         // { out, sigma, hourly, stats, source, at } computed in the browser
  ltfLiveStatus: 'idle', // idle | loading | ok | error
  ltfLiveError: null,
  engine: null,          // LTF engine functions once imported in the browser
  ticker: null,          // { price, change_pct, high, low, src, ts } from the live price feed
  tickerStatus: 'off',   // off | connecting | live | polling | down
  calc: { up: '', dn: '' },
  // Derivatives fetched by this device: cur[id] = { ok, data | error }, hist[id] = { t0, r }
  derivs: { cur: null, hist: {}, options: null, status: 'idle' },
  fundingDays: 30,
  fundingTableOpen: false,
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

export function htfModel() {
  const blk = state.snap?.htf;
  return blk?.data ? { data: blk.data, fresh: blk.fresh !== false, error: blk.error } : null;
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
