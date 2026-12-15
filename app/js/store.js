// App state and the read models the screens draw from.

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
