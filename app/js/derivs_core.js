// Derivatives data: parsing and maths only. No network and no DOM here, so the browser, the
// snapshot builder and the tests all compute the same numbers (see derivs_fetch.js for the requests).
//
// Scope: the main BTC perpetual of each exchange. An exchange's total BTC open interest is larger,
// because it also lists coin-margined and dated contracts.

export const HOUR_MS = 3600000;
export const BUCKET_MS = 8 * HOUR_MS; // funding is compared per 8 hours, settling 00/08/16 UTC

export const EXCHANGES = [
  { id: 'binance', name: 'Binance', contract: 'BTCUSDT' },
  { id: 'okx', name: 'OKX', contract: 'BTC-USDT-SWAP' },
  { id: 'bybit', name: 'Bybit', contract: 'BTCUSDT' },
  { id: 'deribit', name: 'Deribit', contract: 'BTC-PERPETUAL' },
  { id: 'bitget', name: 'Bitget', contract: 'BTCUSDT' },
  { id: 'hyperliquid', name: 'Hyperliquid', contract: 'BTC' },
];

const n = v => { const x = Number(v); return v == null || v === '' || !isFinite(x) ? null : x; };
const pos = v => { const x = n(v); return x != null && x > 0 ? x : null; };
const round = (x, d) => (x == null ? null : +x.toFixed(d));

// One normalised row. `rate` is the native funding rate (a fraction) for `intervalH` hours.
function row({ rate, intervalH, next, price, oiBtc, oiUsd, vol, oiHist, ls, at }) {
  const r = n(rate), px = pos(price);
  let btc = pos(oiBtc), usd = pos(oiUsd);
  if (btc == null && usd != null && px) btc = usd / px;
  if (usd == null && btc != null && px) usd = btc * px;
  if (r == null || usd == null) throw new Error('respons tidak lengkap');
  const hours = intervalH > 0 ? intervalH : 8;
  return {
    funding_8h_pct: round(r * 100 * (8 / hours), 5),
    funding_interval_h: intervalH > 0 ? intervalH : null, // null: continuous funding
    next_funding_ms: pos(next),
    price_usd: px,
    oi_usd: Math.round(usd),
    oi_btc: round(btc, 2),
    oi_24h_chg_pct: change24h(btc, oiHist, at),
    ls_ratio: round(pos(ls), 3),
    vol_24h_usd: pos(vol) != null ? Math.round(pos(vol)) : null,
    at_ms: at,
  };
}

// Change against the history point closest to 24 hours ago (in BTC, so price moves do not count).
export function change24h(nowBtc, hist, atMs) {
  if (!(nowBtc > 0) || !Array.isArray(hist) || !hist.length) return null;
  const target = atMs - 24 * HOUR_MS;
  let best = null;
  for (const p of hist) {
    if (!(p.v > 0) || !isFinite(p.t)) continue;
    if (!best || Math.abs(p.t - target) < Math.abs(best.t - target)) best = p;
  }
  if (!best || Math.abs(best.t - target) > 1.5 * HOUR_MS) return null;
  return round(((nowBtc / best.v) - 1) * 100, 2);
}

// ---------- Current state, one parser per exchange ----------
// Each takes the raw JSON bodies; optional ones may be null when that request failed.
export const parseCurrent = {
  binance({ premium, oi, ticker, oiHist, ls }, at) {
    const price = pos(premium?.markPrice);
    return row({
      rate: premium?.lastFundingRate, intervalH: 8, next: premium?.nextFundingTime, price,
      oiBtc: oi?.openInterest, vol: ticker?.quoteVolume,
      oiHist: Array.isArray(oiHist) ? oiHist.map(x => ({ t: n(x.timestamp), v: n(x.sumOpenInterest) })) : null,
      ls: Array.isArray(ls) && ls.length ? ls[ls.length - 1].longShortRatio : null, at,
    });
  },
  okx({ funding, oi, ticker, oiHist, ls }, at) {
    const f = funding?.data?.[0], o = oi?.data?.[0], t = ticker?.data?.[0];
    const settle = n(f?.fundingTime), after = n(f?.nextFundingTime);
    const last = pos(t?.last);
    return row({
      rate: f?.fundingRate, intervalH: settle && after > settle ? (after - settle) / HOUR_MS : 8, next: settle,
      price: last ?? (pos(o?.oiUsd) && pos(o?.oiCcy) ? o.oiUsd / o.oiCcy : null),
      oiBtc: o?.oiCcy, oiUsd: o?.oiUsd, vol: last && pos(t?.volCcy24h) ? last * t.volCcy24h : null,
      oiHist: Array.isArray(oiHist?.data) ? oiHist.data.map(x => ({ t: n(x[0]), v: n(x[2]) })) : null,
      ls: ls?.data?.[0]?.[1], at,
    });
  },
  bybit({ ticker, oiHist, ls }, at) {
    const t = ticker?.result?.list?.[0], l = ls?.result?.list?.[0];
    const buy = pos(l?.buyRatio), sell = pos(l?.sellRatio);
    return row({
      rate: t?.fundingRate, intervalH: pos(t?.fundingIntervalHour) ?? 8, next: t?.nextFundingTime, price: t?.markPrice,
      oiBtc: t?.openInterest, oiUsd: t?.openInterestValue, vol: t?.turnover24h,
      oiHist: Array.isArray(oiHist?.result?.list) ? oiHist.result.list.map(x => ({ t: n(x.timestamp), v: n(x.openInterest) })) : null,
      ls: buy && sell ? buy / sell : null, at,
    });
  },
  deribit({ perp }, at) {
    const r = perp?.result;
    return row({ rate: r?.funding_8h, intervalH: 0, next: null, price: r?.mark_price, oiUsd: r?.open_interest, vol: r?.stats?.volume_usd, at });
  },
  bitget({ ticker, fund, ls }, at) {
    const t = ticker?.data?.[0], f = fund?.data?.[0];
    let newest = null;
    for (const x of Array.isArray(ls?.data) ? ls.data : []) if (!newest || n(x.ts) > n(newest.ts)) newest = x;
    return row({
      rate: f?.fundingRate ?? t?.fundingRate, intervalH: pos(f?.fundingRateInterval) ?? 8, next: f?.nextUpdate, price: t?.markPrice ?? t?.lastPr,
      oiBtc: t?.holdingAmount, vol: t?.usdtVolume ?? t?.quoteVolume, ls: newest?.longShortAccountRatio, at,
    });
  },
  hyperliquid({ ctx }, at) {
    const i = Array.isArray(ctx?.[0]?.universe) ? ctx[0].universe.findIndex(u => u.name === 'BTC') : -1;
    const c = i >= 0 ? ctx[1]?.[i] : null;
    return row({
      rate: c?.funding, intervalH: 1, next: (Math.floor(at / HOUR_MS) + 1) * HOUR_MS, price: c?.markPx ?? c?.oraclePx,
      oiBtc: c?.openInterest, vol: c?.dayNtlVlm, at,
    });
  },
};

// ---------- Totals across the exchanges that answered ----------
export function totals(rows) {
  const ok = rows.filter(r => r && r.oi_usd > 0);
  if (!ok.length) return null;
  const sum = f => ok.reduce((s, r) => s + (f(r) ?? 0), 0);
  const weighted = key => {
    const part = ok.filter(r => r[key] != null);
    const w = part.reduce((s, r) => s + r.oi_usd, 0);
    return w > 0 ? part.reduce((s, r) => s + r[key] * r.oi_usd, 0) / w : null;
  };
  // Open-interest change over the exchanges that publish history: (sum now) / (sum 24h ago) - 1.
  const withHist = ok.filter(r => r.oi_24h_chg_pct != null && r.oi_btc > 0);
  const nowBtc = withHist.reduce((s, r) => s + r.oi_btc, 0);
  const thenBtc = withHist.reduce((s, r) => s + r.oi_btc / (1 + r.oi_24h_chg_pct / 100), 0);
  return {
    count: ok.length,
    funding_8h_pct: round(weighted('funding_8h_pct'), 5),
    oi_usd: sum(r => r.oi_usd),
    oi_24h_chg_pct: thenBtc > 0 ? round(((nowBtc / thenBtc) - 1) * 100, 2) : null,
    oi_24h_count: withHist.length,
    ls_ratio: round(weighted('ls_ratio'), 3),
    ls_count: ok.filter(r => r.ls_ratio != null).length,
    vol_24h_usd: sum(r => r.vol_24h_usd),
  };
}

// ---------- Funding history ----------
// Raw history -> [{ t, r }] with r the native rate (a fraction) paid at time t.
export const parseFundingHistory = {
  binance: body => (Array.isArray(body) ? body : []).map(x => ({ t: n(x.fundingTime), r: n(x.fundingRate) })),
  okx: body => (body?.data ?? []).map(x => ({ t: n(x.fundingTime), r: n(x.realizedRate ?? x.fundingRate) })),
  bybit: body => (body?.result?.list ?? []).map(x => ({ t: n(x.fundingRateTimestamp), r: n(x.fundingRate) })),
  deribit: body => (body?.result ?? []).map(x => ({ t: n(x.timestamp), r: n(x.interest_1h) })),
  bitget: body => (body?.data ?? []).map(x => ({ t: n(x.fundingTime), r: n(x.fundingRate) })),
  hyperliquid: body => (Array.isArray(body) ? body : []).map(x => ({ t: n(x.time), r: n(x.fundingRate) })),
};

// How many native payments make up one 8-hour bucket.
export const PAYMENTS_PER_BUCKET = { binance: 1, okx: 1, bybit: 1, bitget: 1, deribit: 8, hyperliquid: 8 };

// Sums native payments into 8-hour buckets (% per 8h), keyed by the bucket's end time.
// A bucket with missing payments is left out rather than shown too small.
export function bucketFunding(points, perBucket) {
  const acc = new Map();
  for (const p of points) {
    if (p.t == null || p.r == null) continue;
    const t = Math.round(p.t / 60000) * 60000; // exchanges stamp a few ms late
    const end = Math.ceil(t / BUCKET_MS) * BUCKET_MS;
    const slot = perBucket === 1 ? 0 : Math.round((t - (end - BUCKET_MS)) / (BUCKET_MS / perBucket));
    const cur = acc.get(end) ?? new Map();
    cur.set(slot, p.r);
    acc.set(end, cur);
  }
  const out = new Map();
  for (const [end, slots] of acc) {
    if (slots.size !== perBucket) continue;
    let sum = 0;
    for (const r of slots.values()) sum += r;
    out.set(end, round(sum * 100, 5));
  }
  return out;
}

// Map -> compact { t0, r: [...] } on the 8-hour grid (null where a bucket is missing), last `maxBuckets`.
export function packSeries(map, maxBuckets = 270) {
  const keys = [...map.keys()].sort((a, b) => a - b);
  if (!keys.length) return null;
  const end = keys[keys.length - 1];
  const start = Math.max(keys[0], end - (maxBuckets - 1) * BUCKET_MS);
  const r = [];
  for (let t = start; t <= end; t += BUCKET_MS) r.push(map.get(t) ?? null);
  return { t0: start, r };
}

// Average of the exchanges present in each bucket, weighted by their current open interest.
export function weightedFunding(seriesById, weightById) {
  const ids = Object.keys(seriesById).filter(id => seriesById[id]?.r?.length && weightById[id] > 0);
  if (!ids.length) return null;
  const start = Math.min(...ids.map(id => seriesById[id].t0));
  const end = Math.max(...ids.map(id => seriesById[id].t0 + (seriesById[id].r.length - 1) * BUCKET_MS));
  const t = [], v = [], count = [];
  for (let ts = start; ts <= end; ts += BUCKET_MS) {
    let w = 0, s = 0, c = 0;
    for (const id of ids) {
      const ser = seriesById[id], i = (ts - ser.t0) / BUCKET_MS;
      const val = i >= 0 && i < ser.r.length ? ser.r[i] : null;
      if (val == null) continue;
      w += weightById[id]; s += val * weightById[id]; c++;
    }
    if (c) { t.push(ts); v.push(round(s / w, 5)); count.push(c); }
  }
  return t.length ? { t, v, count, ids } : null;
}

// ---------- Options (Deribit) ----------
const MONTHS = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

// "BTC-18DEC26-50000-C" -> { code, expiry_ms (08:00 UTC), strike, call }
export function parseInstrument(name) {
  const m = /^BTC-(\d{1,2})([A-Z]{3})(\d{2})-(\d+)-([CP])$/.exec(String(name || ''));
  if (!m || !(m[2] in MONTHS)) return null;
  return { code: `${m[1]}${m[2]}${m[3]}`, expiry_ms: Date.UTC(2000 + +m[3], MONTHS[m[2]], +m[1], 8), strike: +m[4], call: m[5] === 'C' };
}

// Strike at which option holders collect the least if price settles there.
export function maxPain(strikes) {
  let best = null, bestPay = Infinity;
  for (const s of strikes) {
    let pay = 0;
    for (const k of strikes) pay += k.call * Math.max(0, s.strike - k.strike) + k.put * Math.max(0, k.strike - s.strike);
    if (pay < bestPay) { bestPay = pay; best = s.strike; }
  }
  return best;
}

export function optionsSummary(book, nowMs, { maxExpiries = 6, minShare = 0.02 } = {}) {
  const list = Array.isArray(book?.result) ? book.result : [];
  const byExp = new Map();
  for (const o of list) {
    const ins = parseInstrument(o.instrument_name);
    if (!ins || ins.expiry_ms <= nowMs) continue;
    const e = byExp.get(ins.code) ?? { code: ins.code, expiry_ms: ins.expiry_ms, strikes: new Map(), underlying: null };
    const s = e.strikes.get(ins.strike) ?? { strike: ins.strike, call: 0, put: 0, callIv: null, putIv: null };
    const oi = pos(o.open_interest) ?? 0;
    if (ins.call) { s.call += oi; s.callIv = pos(o.mark_iv); } else { s.put += oi; s.putIv = pos(o.mark_iv); }
    e.strikes.set(ins.strike, s);
    if (pos(o.underlying_price)) e.underlying = o.underlying_price;
    byExp.set(ins.code, e);
  }
  const all = [...byExp.values()].map(e => {
    const strikes = [...e.strikes.values()].sort((a, b) => a.strike - b.strike);
    const call = strikes.reduce((s, k) => s + k.call, 0), put = strikes.reduce((s, k) => s + k.put, 0);
    let atm = null;
    if (e.underlying) for (const k of strikes) {
      if ((k.callIv ?? k.putIv) == null) continue;
      if (!atm || Math.abs(k.strike - e.underlying) < Math.abs(atm.strike - e.underlying)) atm = k;
    }
    const ivs = atm ? [atm.callIv, atm.putIv].filter(x => x != null) : [];
    return {
      code: e.code, expiry_ms: e.expiry_ms,
      oi_btc: round(call + put, 1),
      max_pain_usd: call + put > 0 ? maxPain(strikes) : null,
      put_call_oi: call > 0 ? round(put / call, 2) : null,
      atm_iv_pct: ivs.length ? round(ivs.reduce((s, x) => s + x, 0) / ivs.length, 1) : null,
      underlying_usd: e.underlying ? round(e.underlying, 1) : null,
    };
  }).sort((a, b) => a.expiry_ms - b.expiry_ms);
  const total = all.reduce((s, e) => s + e.oi_btc, 0);
  if (!(total > 0)) return null;
  return {
    at_ms: nowMs,
    total_oi_btc: round(total, 1),
    expiry_count: all.length,
    expiries: all.filter(e => e.oi_btc / total >= minShare).slice(0, maxExpiries),
  };
}
