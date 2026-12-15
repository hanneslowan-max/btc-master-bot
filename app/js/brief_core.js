// Facts sheet and rule-based ("template") writers for the LTF brief and the weekly map.
// Pure module: no network and no DOM, so the browser, the Node builder and the tests all
// write the same text from the same numbers. Nothing here is AI: every sentence comes from a
// rule in signals(), and every number comes from the facts sheet built by buildFacts().
// Sentences carry **bold** marks; the screen turns them into <strong>, plain text drops them.
import { usd, pct, signed, num, usdCompact, usdMillions, wibDateTime, wibTime, idText } from './format.js';
import { touchPct, raceFirst } from './ltf_core.js';
import { weightedFunding } from './derivs_core.js';
import * as L from './labels.js';

const H = 3600000, DAY = 24 * H, WIB = 7 * H;

// Thresholds of the template. Where the Telegram alert or an engine already has a threshold,
// the same number is used here.
export const T = {
  cbBps: 5,          // Coinbase premium, bps (Telegram alert: flip at +5 bps)
  fundHot: 0.03,     // % per 8h (Telegram alert: funding "panas")
  fundNeg: -0.01,    // % per 8h (Telegram alert: funding negatif ekstrem)
  fundLean: 0.005,   // % per 8h: clearly positive / cooling step
  oiMove: 2,         // % change of open interest in 24h
  pxMove: 1,         // % change of price in 24h
  lsCrowded: 2.0,    // long/short accounts: crowded long
  lsWashed: 1.0,     // long/short accounts: longs washed out
  lsPctHigh: 75,     // OKX long/short percentile over 180 days
  lsPctLow: 25,
  whaleLong: 1.0,    // OKX top-trader position ratio (Telegram alert: flip at 1.0)
  whaleShort: 0.95,
  takerSkew: 1.15,   // taker buy / taker sell on OKX contracts, last 1H
  spotDelta: 150,    // BTC, Binance spot taker buy minus sell, last closed 1H
  skewPanic: 25,     // Deribit put − call skew, points (Telegram alert: panic)
  skewHedge: 8,      // HTF engine: EXTREME_CRASH_HEDGING
  skewDefensive: 3,  // HTF engine: DEFENSIVE_PUT_DEMAND
  skewCall: -3,      // HTF engine: CALL_FOMO_EUPHORIA
  rangeLow: 20,      // position inside the 24h range, % from the low
  rangeHigh: 80,
  etfFlowM: 300,     // US spot ETF net flow over 5 days, $ million
};

const b = s => `**${s}**`;
const fin = x => typeof x === 'number' && isFinite(x);
const fund = x => signed(x, 4, '%');
const bps = x => signed(x, 1, ' bps');
const share = (x, d = 0) => pct(x, d, { sign: false });
const weight = x => share(x, Number.isInteger(x) ? 0 : 1); // book weights: 45% but 22,5%
const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length;
const dist = (level, px) => ((level / px) - 1) * 100;
const COUNT = ['Nol', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan'];
const countWord = n => COUNT[n] ?? String(n);
const join = names => (names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' dan ' + names[names.length - 1]);

// ---------------------------------------------------------------------------------------------
// Facts sheet
// ---------------------------------------------------------------------------------------------
// ltf: LTF engine output · sigma + prob: per-4H-bar sigma and the engine's probability function
// htf: public HTF engine output · derivs: { rows: [{ id, name, data }], totals, hist, options }
// micro: { at_ms, data: fetchMicrostructure() fields, live: { bps, usd, at_ms } | null }
export function buildFacts({ now = Date.now(), price = null, stats = null, ltf = null, sigma = null, prob = null, htf = null, derivs = null, micro = null } = {}) {
  if (!ltf) return null;
  const h1 = ltf.ltf_1h_hud || {}, m30 = ltf.ltf_30m_hud || {}, h4 = ltf.htf_4h_anchor || {};
  const hud = ltf.calibrated_probability_hud || {}, hz = hud.horizons || {};
  const px = price > 0 ? price : ltf.price_usd;
  const up = k => hz[k]?.upside_quantiles_usd || {}, dd = k => hz[k]?.pullback_quantiles_usd || {};
  const lo24 = stats?.low_usd ?? h1.donchian_24h?.lo ?? null, hi24 = stats?.high_usd ?? h1.donchian_24h?.hi ?? null;
  // Where the current price sits inside the 24h range (0 = at the low, 100 = at the high).
  const pos24 = hi24 > lo24 ? Math.max(0, Math.min(100, ((px - lo24) / (hi24 - lo24)) * 100)) : null;

  const rows = (derivs?.rows || []).filter(r => r.data);
  const tot = derivs?.totals || null;
  const wf = derivs?.hist && rows.length ? weightedFunding(derivs.hist, Object.fromEntries(rows.map(r => [r.id, r.data.oi_usd]))) : null;
  let fundYday = null;
  if (wf) {
    const xs = wf.v.filter((_, i) => wf.t[i] > now - 2 * DAY && wf.t[i] <= now - DAY);
    if (xs.length) fundYday = +mean(xs).toFixed(5);
  }

  const radar = htf?.options_and_smart_money_radar || {}, ci = htf?.confluence_intelligence || {};
  const whaleFlow = ci.whale_flow_monitor || {}, md = micro?.data || {};
  const htfAt = htf?.generated_at_utc ? Date.parse(htf.generated_at_utc) : null;
  let cb = null;
  if (fin(micro?.live?.bps)) cb = { bps: micro.live.bps, usd: micro.live.usd, at_ms: micro.live.at_ms, src: 'perangkat' };
  else if (fin(md.cb_prem_bps)) cb = { bps: md.cb_prem_bps, usd: md.cb_prem_usd, at_ms: micro.at_ms, src: 'snapshot' };
  else if (fin(whaleFlow.cb_prem_live_bps)) cb = { bps: whaleFlow.cb_prem_live_bps, usd: whaleFlow.cb_prem_live_usd, at_ms: htfAt, src: 'engine HTF' };
  if (cb) { cb.d1 = whaleFlow.cb_prem_1d_bps ?? null; cb.d7 = whaleFlow.cb_prem_7d_bps ?? null; }

  const skew = fin(md.deribit_otm_skew_pts) ? md.deribit_otm_skew_pts : (radar.deribit_otm_put_minus_call_skew_pts ?? null);
  const nextExp = (derivs?.options?.expiries || []).filter(e => e.expiry_ms > now).sort((a, c) => a.expiry_ms - c.expiry_ms);
  const bk1 = htf?.book_1_invest_v2, bk2 = htf?.book_2_trade_v2, bear = htf?.bear_market_radar, etf = ci.us_spot_etf_flow;

  return {
    at_ms: now,
    price: px,
    bar_utc: ltf.decision_timestamp_utc,
    close1h: ltf.price_usd,
    chg24: stats?.change_pct ?? null,
    hi24, lo24,
    align: ltf.mtf_supertrend_alignment,
    st: {
      m30: { dir: m30.supertrend_10_3_dir, line: m30.supertrend_line_usd },
      h1: { dir: h1.supertrend_10_3_dir, line: h1.supertrend_line_usd },
      h4: { dir: h4.supertrend_dir, line: h4.supertrend_line_usd },
    },
    h1: { ker: h1.ker24, chop: h1.chop_regime, squeeze: h1.squeeze_state, bbwPct: h1.bbw_360_percentile, atrUsd: h1.atr20_usd, atrPct: h1.atr20_pct, pos24 },
    m30: { chop: m30.chop_regime, squeeze: m30.squeeze_state, bbwPct: m30.bbw_360_percentile },
    vol: hud.implied_annual_vol_pct ?? null,
    lv: {
      up24p50: up('h24').median_p50, dd24p50: dd('h24').median_p50,
      up48p50: up('h48').median_p50, up48p75: up('h48').p75, dd48p50: dd('h48').median_p50, dd48p75: dd('h48').p75,
      up7p50: up('d7').median_p50, up7p75: up('d7').p75, dd7p50: dd('d7').median_p50, dd7p75: dd('d7').p75,
    },
    engineTouch: {
      d7dn5: hz.d7?.touch_down_prob_pct?.minus_5pct ?? null, d7up5: hz.d7?.touch_up_prob_pct?.plus_5pct ?? null,
      h48dn5: hz.h48?.touch_down_prob_pct?.minus_5pct ?? null, h48up5: hz.h48?.touch_up_prob_pct?.plus_5pct ?? null,
    },
    touch: (level, hours) => (prob && sigma > 0 ? touchPct(prob, px, sigma, level, hours) : null),
    race: (upLevel, dnLevel) => (prob && sigma > 0 ? raceFirst(prob, px, sigma, upLevel, dnLevel) : null),
    gov: ltf.prareg_governance?.standalone_ltf_signal ?? null,
    cb,
    taker: fin(md.okx_taker_1h_buy_m) && md.okx_taker_1h_sell_m > 0 ? { ratio: +(md.okx_taker_1h_buy_m / md.okx_taker_1h_sell_m).toFixed(2) } : null,
    spotDelta: md.binance_spot_delta_1h_btc ?? null,
    whale: md.okx_top_pos_ls_1h ?? null,
    microAt: micro?.at_ms ?? null,
    funding: tot ? {
      now: tot.funding_8h_pct, yday: fundYday, n: rows.length,
      neg: rows.filter(r => r.data.funding_8h_pct < 0).length,
      per: rows.map(r => ({ name: r.name, v: r.data.funding_8h_pct })),
    } : null,
    oi: tot ? { usd: tot.oi_usd, chg24: tot.oi_24h_chg_pct, names: rows.filter(r => r.data.oi_24h_chg_pct != null).map(r => r.name), n: rows.length } : null,
    ls: tot?.ls_ratio != null || fin(radar.okx_retail_ls_ratio) ? {
      ratio: tot?.ls_ratio ?? radar.okx_retail_ls_ratio,
      names: tot?.ls_ratio != null ? rows.filter(r => r.data.ls_ratio != null).map(r => r.name) : ['OKX'],
      okxPct180: radar.okx_retail_ls_180d_pct ?? null,
    } : null,
    derivsAt: rows.length ? Math.max(...rows.map(r => r.data.at_ms || 0)) : null,
    opt: {
      skew, dvol: radar.deribit_dvol_iv_pct ?? null, atmIv: md.deribit_atm_iv_pct ?? null, putCall: radar.deribit_put_call_oi ?? null,
      expiries: nextExp.map(e => ({ code: e.code, expiry_ms: e.expiry_ms, maxPain: e.max_pain_usd, putCall: e.put_call_oi, oiBtc: e.oi_btc })),
    },
    htf: htf ? {
      at_ms: htfAt,
      version: htf.version,
      bear: bear ? { score: bear.score_0_100, light: bear.light } : null,
      trade: bk2 ? { pct: bk2.blended_v2_weight_pct, action: bk2.action } : null,
      invest: bk1 ? { pct: bk1.target_btc_spot_pct, regime: bk1.regime, action: bk1.action } : null,
      alloc: htf.combined_allocation_pct || null,
      fng: ci.fear_and_greed?.ok ? { value: ci.fear_and_greed.value, cls: ci.fear_and_greed.classification } : null,
      etf: etf?.ok ? { sum5: etf.sum_5d_m, status: etf.status, asOf: etf.as_of } : null,
      lowerLow: ci.lower_low_risk_monitor?.active_bear_context ? { level: ci.lower_low_risk_monitor.level, score: ci.lower_low_risk_monitor.score_0_5 } : null,
      triggers: htf.next_action_triggers_usd || {},
    } : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Rules: each one reads the facts and may add one sentence to the buyers' side (up) or to the
// pressure side (dn). Thresholds live in T above.
// ---------------------------------------------------------------------------------------------
export function signals(f) {
  const up = [], dn = [];
  const { st, price: px } = f;
  const h1Down = st.h1.dir === 'DOWN', h4Down = st.h4.dir === 'DOWN', m30Down = st.m30.dir === 'DOWN';
  const line = tf => b(usd(st[tf].line));
  const chg = f.chg24;

  // 1. Structure (Supertrend 1H and 4H, from the LTF engine)
  if (h1Down && h4Down) {
    dn.push({ id: 'struct', text: `${b('Struktur masih turun:')} ${b('1H ST')} (${line('h1')}) dan ${b('4H ST')} (${line('h4')}) sama-sama di atas harga.${m30Down ? ' 30m juga turun.' : ` Baru ${b('30m')} yang naik (${line('m30')}).`}` });
  } else if (!h1Down && !h4Down) {
    up.push({ id: 'struct', text: `${b('Struktur naik:')} ${b('1H ST')} (${line('h1')}) dan ${b('4H ST')} (${line('h4')}) sama-sama di bawah harga sebagai penopang.${m30Down ? ` Baru ${b('30m')} yang turun (${line('m30')}).` : ''}` });
  } else if (!h1Down && h4Down) {
    up.push({ id: 'struct', text: `${b('1H sudah naik:')} ${b('1H ST')} (${line('h1')}) di bawah harga.` });
    dn.push({ id: 'struct4h', text: `${b('4H masih turun:')} ${b('4H ST')} (${line('h4')}, ${b(pct(dist(st.h4.line, px), 1))} dari harga) belum direbut, jadi kenaikan 1H masih pantulan di dalam tren turun.` });
  } else {
    dn.push({ id: 'struct', text: `${b('1H turun:')} ${b('1H ST')} (${line('h1')}) di atas harga.` });
    up.push({ id: 'struct4h', text: `${b('4H masih naik:')} ${b('4H ST')} (${line('h4')}) di bawah harga, jadi penurunan 1H masih koreksi di dalam tren naik.` });
  }

  // 2. US spot demand (Coinbase premium)
  const cb = f.cb;
  if (cb) {
    const now = `${b('Coinbase Premium')} ${b(bps(cb.bps))} (${b(signed(cb.usd, 0).replace(/^([+−]?)/, '$1$$'))})`;
    if (cb.bps >= T.cbBps) up.push({ id: 'cb', text: `${b('Spot AS membeli:')} ${now}${fin(cb.d1) && cb.d1 < T.cbBps ? `, naik dari rata-rata kemarin ${b(bps(cb.d1))}` : ''}.` });
    else if (cb.bps <= -T.cbBps) dn.push({ id: 'cb', text: `${b('Spot AS masih menjual:')} ${now}${fin(cb.d7) ? `; rata-rata 7 hari ${b(bps(cb.d7))}` : ''}.` });
    else if (fin(cb.d1) && cb.d1 <= -T.cbBps) up.push({ id: 'cb', text: `${b('Tekanan jual spot AS mereda:')} ${now}, dari rata-rata kemarin ${b(bps(cb.d1))}.` });
  }

  // 3. Aggressive flow in the last hour
  if (fin(f.spotDelta) && Math.abs(f.spotDelta) >= T.spotDelta) {
    const txt = `${b(signed(f.spotDelta, 0, ' BTC'))} pada candle 1H terakhir`;
    if (f.spotDelta > 0) up.push({ id: 'spotDelta', text: `${b('Spot Binance net beli:')} ${txt}.` });
    else dn.push({ id: 'spotDelta', text: `${b('Spot Binance net jual:')} ${txt}.` });
  }
  if (f.taker) {
    if (f.taker.ratio >= T.takerSkew) up.push({ id: 'taker', text: `${b('Pembeli agresif di kontrak OKX:')} taker beli ${b(num(f.taker.ratio, 2) + '×')} taker jual pada jam terakhir.` });
    else if (f.taker.ratio <= 1 / T.takerSkew) dn.push({ id: 'taker', text: `${b('Penjual agresif di kontrak OKX:')} taker beli hanya ${b(num(f.taker.ratio, 2) + '×')} taker jual pada jam terakhir.` });
  }

  // 4. Open interest against price, both over 24h
  const oi = f.oi;
  if (oi && fin(oi.chg24) && fin(chg) && Math.abs(oi.chg24) >= T.oiMove && Math.abs(chg) >= T.pxMove) {
    const from = oi.names.length < oi.n ? ` (${join(oi.names)})` : '';
    const nums = `OI${from} ${b(pct(oi.chg24, 1))} dalam 24 jam, harga ${b(pct(chg, 1))}`;
    if (oi.chg24 < 0 && chg < 0) up.push({ id: 'oi', text: `${b('Leverage tercuci:')} ${nums}. Sebagian posisi leverage sudah keluar.` });
    else if (oi.chg24 > 0 && chg < 0) dn.push({ id: 'oi', text: `${b('Posisi baru dibuka saat harga turun:')} ${nums}. Itu short baru, atau long yang menambah posisi rugi.` });
    else if (oi.chg24 > 0 && chg > 0) dn.push({ id: 'oi', text: `${b('Kenaikan ditopang leverage:')} ${nums}. Kalau harga berbalik, posisi baru ini jadi bahan likuidasi.` });
    else dn.push({ id: 'oi', text: `${b('Kenaikan dari short yang tutup posisi:')} ${nums}. Belum terlihat pembeli baru di kontrak.` });
  }

  // 5. Funding (OI-weighted average across the exchanges that answered)
  const fd = f.funding;
  if (fd && fin(fd.now)) {
    const avg = `rata-rata ${b(fund(fd.now))} per 8 jam`;
    const spread = `negatif di ${b(num(fd.neg))} dari ${b(num(fd.n))} exchange`;
    if (fd.now >= T.fundHot) dn.push({ id: 'funding', text: `${b('Funding panas:')} ${avg}. Long menumpuk, rawan long flush.` });
    else if (fd.now <= T.fundNeg) up.push({ id: 'funding', text: `${b('Funding negatif:')} ${avg}, ${spread}. Short padat, rawan short squeeze.` });
    else if (fin(fd.yday) && fd.now > 0 && fd.yday - fd.now >= T.fundLean) up.push({ id: 'funding', text: `${b('Funding mendingin:')} ${avg}, turun dari ${b(fund(fd.yday))} kemarin.` });
    else if (fd.now >= T.fundLean && fin(chg) && chg <= -2 * T.pxMove) dn.push({ id: 'funding', text: `${b('Long belum menyerah:')} funding tetap positif (${avg}) walau harga ${b(pct(chg, 1))} dalam 24 jam.` });
    else if (fd.now < 0 && fd.neg * 2 >= fd.n) up.push({ id: 'funding', text: `${b('Funding condong negatif:')} ${avg}, ${spread}. Short yang membayar, tetapi belum ekstrem.` });
  }

  // 6. Retail positioning (long/short accounts)
  const ls = f.ls;
  if (ls && fin(ls.ratio)) {
    const pctTxt = fin(ls.okxPct180) ? `; OKX lebih tinggi dari ${b(share(ls.okxPct180))} hari dalam 180 hari terakhir` : '';
    const val = `long/short akun ${b(num(ls.ratio, 2))} (${join(ls.names)})`;
    if (ls.ratio >= T.lsCrowded || (fin(ls.okxPct180) && ls.okxPct180 >= T.lsPctHigh)) {
      dn.push({ id: 'ls', text: `${b(fin(chg) && chg <= -T.pxMove ? 'Ritel belum kapitulasi:' : 'Ritel padat di sisi long:')} ${val}${pctTxt}.` });
    } else if (ls.ratio <= T.lsWashed || (fin(ls.okxPct180) && ls.okxPct180 <= T.lsPctLow)) {
      up.push({ id: 'ls', text: `${b('Long ritel sudah tercuci:')} ${val}${pctTxt}.` });
    }
  }

  // 7. Large traders on OKX (top-trader position ratio)
  if (fin(f.whale)) {
    if (f.whale >= T.whaleLong) up.push({ id: 'whale', text: `${b('Trader besar OKX net long:')} rasio posisi ${b(num(f.whale, 2))}.` });
    else if (f.whale <= T.whaleShort) dn.push({ id: 'whale', text: `${b('Trader besar OKX net short:')} rasio posisi ${b(num(f.whale, 2))}.` });
  }

  // 8. Options (Deribit put − call skew)
  const o = f.opt;
  if (fin(o.skew)) {
    const tail = `skew put − call ${b(signed(o.skew, 1, ' poin'))}${fin(o.dvol) ? `, ${b('DVOL ' + num(o.dvol, 1))}` : ''}`;
    if (o.skew >= T.skewPanic) dn.push({ id: 'skew', text: `${b('Opsi panik:')} ${tail}. Put jauh lebih mahal dari call.` });
    else if (o.skew >= T.skewHedge) dn.push({ id: 'skew', text: `${b('Opsi masih memagari crash:')} ${tail}.` });
    else if (o.skew >= T.skewDefensive) dn.push({ id: 'skew', text: `${b('Opsi defensif:')} ${tail} (put lebih mahal).` });
    else if (o.skew <= T.skewCall) up.push({ id: 'skew', text: `${b('Opsi condong optimistis:')} ${tail} (call lebih mahal).` });
  }

  // 9. Intraday regime (chop and squeeze on 1H, from the LTF engine)
  const coil = f.h1.squeeze === 'SQUEEZE_COIL';
  if (f.h1.chop === 'CHOP_NOISE') {
    dn.push({ id: 'chop', text: `${b('1H masih chop:')} ${b('KER ' + num(f.h1.ker, 2))}${coil ? ` dengan squeeze coil (${b('BBW p' + num(f.h1.bbwPct, 0))}), jadi gerak berikutnya cenderung melebar` : ', arah jam-jaman belum bisa dipegang'}.` });
  } else if (coil) {
    dn.push({ id: 'chop', text: `${b('Volatilitas mengerut:')} ${b('BBW 1H p' + num(f.h1.bbwPct, 0))}. Gerak berikutnya cenderung melebar, arahnya belum ditentukan.` });
  }

  // 10. Place inside the 24h range
  if (fin(f.h1.pos24) && fin(f.lo24) && fin(f.hi24)) {
    const rng = `${b(share(f.h1.pos24))} dari bawah (${b(usd(f.lo24))} – ${b(usd(f.hi24))})`;
    if (f.h1.pos24 <= T.rangeLow) dn.push({ id: 'range', text: `${b('Harga di dasar rentang 24 jam:')} ${rng}.` });
    else if (f.h1.pos24 >= T.rangeHigh) up.push({ id: 'range', text: `${b('Harga di puncak rentang 24 jam:')} ${rng}.` });
  }

  // 11. Daily backdrop from the HTF engine
  const etf = f.htf?.etf;
  if (etf && fin(etf.sum5) && Math.abs(etf.sum5) >= T.etfFlowM) {
    const txt = `5 hari ${b(usdMillions(etf.sum5))} (data ${b(dayMonth(Date.parse(etf.asOf + 'T00:00:00Z')))})`;
    if (etf.sum5 > 0) up.push({ id: 'etf', text: `${b('ETF spot AS masuk:')} ${txt}.` });
    else dn.push({ id: 'etf', text: `${b('ETF spot AS keluar:')} ${txt}.` });
  }
  const bear = f.htf?.bear;
  if (bear && (bear.light === 'MERAH' || bear.light === 'ORANYE')) {
    dn.push({ id: 'bear', text: `${b('Latar harian bear:')} ${b('Bear Radar ' + num(bear.score))} (${L.lightLabel(bear.light)}).` });
  }

  const rank = x => { const i = PRIORITY.indexOf(x.id); return i < 0 ? PRIORITY.length : i; };
  up.sort((a, c) => rank(a) - rank(c)); dn.sort((a, c) => rank(a) - rank(c));
  return { up, dn };
}

// Order of importance when a side has more sentences than fit on a phone screen.
const PRIORITY = ['struct', 'struct4h', 'cb', 'oi', 'funding', 'ls', 'skew', 'whale', 'taker', 'spotDelta', 'chop', 'range', 'bear', 'etf'];
const MAX_ITEMS = 5;

// ---------------------------------------------------------------------------------------------
// LTF brief
// ---------------------------------------------------------------------------------------------
// Headline per Telegram alert key (same keys as btc_ltf_alert.mjs).
function triggerHeadline(tr, f) {
  const k = tr.key || '';
  if (k === 'H1_ST_FLIP_DOWN') return `1H Supertrend berbalik turun di ${usd(f.st.h1.line)}`;
  if (k === 'H1_ST_FLIP_UP') return `1H Supertrend berbalik naik di ${usd(f.st.h1.line)}`;
  if (k === 'H4_ST_FLIP_DOWN') return `4H Supertrend berbalik turun di ${usd(f.st.h4.line)}`;
  if (k === 'H4_ST_FLIP_UP') return `4H Supertrend berbalik naik di ${usd(f.st.h4.line)}`;
  if (k === 'H1_SPIKE_BEAR_FLUSH') return 'Candle 1H dihantam turun';
  if (k === 'H1_SPIKE_BULL_IMPULSE') return 'Candle 1H melonjak';
  if (k === 'DONCHIAN_24H_BREAKDOWN') return 'Support 24 jam jebol';
  if (k === 'DONCHIAN_24H_BREAKOUT') return 'Puncak 24 jam tembus';
  if (k === 'MICRO_CB_PREM_GREEN') return 'Premium Coinbase berbalik positif';
  if (k === 'MICRO_FUNDING_NEG_EXTREME') return 'Funding OKX negatif ekstrem';
  if (k === 'MICRO_FUNDING_POS_EXTREME') return 'Funding OKX panas';
  if (k === 'MICRO_DERIBIT_SKEW_PANIC') return 'Skew opsi melonjak, mode panik';
  if (k === 'MICRO_DERIBIT_SKEW_UNWIND') return 'Skew opsi mereda';
  if (k === 'MICRO_WHALE_FLIP_LONG') return 'Trader besar OKX berbalik net long';
  if (k === 'SUPPORT_455K_BOUNCE_SIGNAL') return 'Tanda pantulan di zona support';
  return tr.title || L.tidy(k);
}

// Alert titles start with an emoji and use US number style: keep the words, fix the numbers.
export function cleanTitle(title) {
  return idText(String(title || '').replace(/^[^\p{L}\p{N}$]+/u, '').trim());
}

function stateHeadline(f) {
  const h1Down = f.st.h1.dir === 'DOWN', h4Down = f.st.h4.dir === 'DOWN', m30Down = f.st.m30.dir === 'DOWN';
  if (h1Down && h4Down) return m30Down ? 'Tiga timeframe turun, tekanan masih utuh' : 'Pantulan 30m di dalam struktur turun';
  if (!h1Down && !h4Down) return m30Down ? 'Koreksi 30m di dalam struktur naik' : 'Tiga timeframe naik, struktur intraday utuh';
  return h1Down ? '1H turun di dalam 4H naik: masih koreksi' : '1H naik di dalam 4H turun: masih pantulan';
}

// Levels above / below the live price, nearest first, for "ruang ke … lalu …".
function targets(f) {
  const { st, lv, price: px } = f;
  const above = [
    st.h1.dir === 'DOWN' ? ['1H ST', st.h1.line] : null, st.h4.dir === 'DOWN' ? ['4H ST', st.h4.line] : null,
    ['48H UP Median', lv.up48p50], ['48H UP p75', lv.up48p75], ['puncak 24 jam', f.hi24],
  ].filter(x => x && x[1] > px * 1.001).sort((a, c) => a[1] - c[1]);
  // Levels closer than 0.3% to the previous one say the same thing: keep the first.
  const thin = list => list.filter((x, i) => i === 0 || Math.abs(x[1] / list[i - 1][1] - 1) >= 0.003);
  const below = [
    st.m30.dir === 'UP' ? ['30m ST', st.m30.line] : null, st.h1.dir === 'UP' ? ['1H ST', st.h1.line] : null, st.h4.dir === 'UP' ? ['4H ST', st.h4.line] : null,
    ['low 24 jam', f.lo24], ['48H DD Median', lv.dd48p50], ['48H DD p75', lv.dd48p75],
  ].filter(x => x && x[1] < px * 0.999).sort((a, c) => c[1] - a[1]);
  return { above: thin(above), below: thin(below) };
}

const lvl = ([name, v]) => `${b(usd(v))} (${name})`;
// "A lalu B": the nearest level, then the structural one behind it (4H ST above, 48H DD p75 below).
const ANCHORS = ['4H ST', '48H DD p75'];
const room = list => {
  if (!list.length) return '';
  const second = list.slice(1).find(x => ANCHORS.includes(x[0])) || list[1];
  return second ? `${lvl(list[0])} lalu ${lvl(second)}` : lvl(list[0]);
};

function deciders(f) {
  const { st, price: px } = f, out = [];
  const h1Down = st.h1.dir === 'DOWN', h4Down = st.h4.dir === 'DOWN', m30Down = st.m30.dir === 'DOWN';
  const tg = targets(f);
  const odds = (level, hours) => {
    const p = f.touch(level, hours);
    return p == null ? '' : ` Peluang tersentuh dalam ${hours === 24 ? '24 jam' : '48 jam'}: ${b(share(p))}.`;
  };

  // Upside decider
  if (h1Down && st.h1.line > px) {
    const r = room(tg.above.filter(x => x[1] > st.h1.line));
    out.push({ side: 'up', level: st.h1.line, hours: 24, text: `${b('Close 1H > ' + usd(st.h1.line))}: ${b('1H ST')} balik naik${r ? `, ruang ke ${r}` : ''}.${odds(st.h1.line, 24)}` });
  } else if (h4Down && st.h4.line > px) {
    const r = room(tg.above.filter(x => x[1] > st.h4.line));
    out.push({ side: 'up', level: st.h4.line, hours: 48, text: `${b('Close 4H > ' + usd(st.h4.line))}: ${b('4H ST')} balik naik dan tekanan 4H gugur${r ? `, ruang ke ${r}` : ''}.${odds(st.h4.line, 48)}` });
  } else if (tg.above.length) {
    const [name, v] = tg.above[0];
    const r = room(tg.above.slice(1));
    out.push({ side: 'up', level: v, hours: 24, text: `${b('Close 1H > ' + usd(v))} (${name})${r ? `: ruang ke ${r}` : ''}.${odds(v, 24)}` });
  }

  // Downside decider
  if (h1Down && !m30Down && st.m30.line < px) {
    const low = fin(f.lo24) && f.lo24 < st.m30.line ? `, low ${b(usd(f.lo24))} diuji lagi` : '';
    out.push({ side: 'dn', level: st.m30.line, hours: 24, text: `${b('Close 1H < ' + usd(st.m30.line))}: ${b('30m')} ikut turun, struktur jadi tiga timeframe turun${low}.${odds(st.m30.line, 24)}` });
  } else if (!h1Down && st.h1.line < px) {
    const r = room(tg.below.filter(x => x[1] < st.h1.line));
    out.push({ side: 'dn', level: st.h1.line, hours: 24, text: `${b('Close 1H < ' + usd(st.h1.line))}: ${b('1H ST')} balik turun${r ? `, risiko ke ${r}` : ''}.${odds(st.h1.line, 24)}` });
  } else if (tg.below.length) {
    const [name, v] = tg.below[0];
    const r = room(tg.below.slice(1));
    out.push({ side: 'dn', level: v, hours: 24, text: `${b('Close 1H < ' + usd(v))} (${name})${r ? `: risiko ke ${r}` : ''}.${odds(v, 24)}` });
  }
  return out;
}

// What the HTF engine officially holds. This is the only part that speaks about positions.
export function engineStance(f) {
  const h = f.htf;
  if (!h) return ['Data engine HTF belum tersedia, jadi aksi resmi mesin tidak bisa ditampilkan.'];
  const out = [];
  if (h.trade) out.push(`${b('Buku Trade:')} ${b(weight(h.trade.pct))} BTC (${L.tradeAction(h.trade.action).label}).`);
  if (h.invest) out.push(`${b('Buku Invest:')} ${b(weight(h.invest.pct))} BTC (${L.investRegimeShort(h.invest.regime)}).`);
  if (h.bear) out.push(`${b('Bear Radar:')} ${b(num(h.bear.score))} · ${L.lightLabel(h.bear.light)}.`);
  return out;
}

// triggers: [{ key, title, detail }] from the alert rules, with title/detail already passed
// through cleanTitle()/idText() once (doing it twice would mangle the numbers).
export function ltfBrief(f, { triggers = [] } = {}) {
  if (!f) return null;
  const sg = signals(f);
  const { st, price: px } = f;
  const h1Down = st.h1.dir === 'DOWN', h4Down = st.h4.dir === 'DOWN';
  const bearish = h1Down || h4Down;

  const headline = triggers.length ? triggerHeadline(triggers[0], f) : stateHeadline(f);

  const lead = [`Harga ${b(wibTime(f.at_ms))}: ${b(usd(px))}${fin(f.chg24) ? `, ${b(pct(f.chg24, 1))} dalam 24 jam` : ''}.`];
  if (fin(f.lo24) && fin(f.hi24)) {
    const fromLow = dist(px, f.lo24), fromHigh = dist(px, f.hi24);
    lead.push(`Rentang 24 jam ${b(usd(f.lo24))} – ${b(usd(f.hi24))}; harga ${b(pct(fromLow, 1))} dari low dan ${b(pct(fromHigh, 1))} dari high.`);
  }
  if (triggers.length) {
    // The headline already names the first trigger; the opening adds its detail and any others.
    const others = triggers.slice(1).map(t => triggerHeadline(t, f));
    if (others.length) lead.unshift(`Pemicu lain pada bar yang sama: ${others.join('; ')}.`);
    if (triggers[0].detail) lead.unshift(`Pemicu: ${triggers[0].detail}.`);
  }

  let verdict;
  const nUp = sg.up.length;
  if (h1Down && h4Down) {
    verdict = `${nUp >= 3 ? `Ada ${countWord(nUp).toLowerCase()} tanda pembeli, tetapi struktur BELUM berubah` : 'Tekanan masih dominan'}: 1H dan 4H turun. Perlakukan kenaikan sebagai ${b('retest')} sampai ${b('1H ST')} (${b(usd(st.h1.line))}) direbut.`;
  } else if (!h1Down && h4Down) {
    verdict = `Pantulan 1H sudah sah (1H ST naik), tetapi 4H masih turun. Ini ${b('lower high')} sampai ada ${b('4H Close > ' + usd(st.h4.line))}.`;
  } else if (!h1Down && !h4Down) {
    verdict = `Struktur intraday naik. Selama harga di atas ${b('1H ST')} (${b(usd(st.h1.line))}) koreksi masih wajar; di bawah itu gambarnya berubah.`;
  } else {
    verdict = `Koreksi 1H di dalam 4H naik. Penentunya ${b('4H ST')} (${b(usd(st.h4.line))}): selama bertahan, struktur besar intraday belum rusak.`;
  }

  const title = (n, word, fallback) => (n ? `${countWord(n)} ${word}` : fallback);
  const side = (list, word, fallback, empty) => ({ title: title(list.length, word, fallback), items: list.slice(0, MAX_ITEMS), more: list.slice(MAX_ITEMS), empty });
  const pros = side(sg.up, bearish ? 'tanda di sisi pembeli' : 'tanda kenaikan masih sehat', 'Belum ada tanda di sisi pembeli', 'Tidak ada data yang melewati ambang di sisi pembeli.');
  const cons = side(sg.dn, bearish ? 'rem yang masih menahan' : 'hal yang perlu diwaspadai', 'Tidak ada rem yang menonjol', 'Tidak ada data yang melewati ambang di sisi tekanan.');

  const stance = [];
  if (h1Down && h4Down) stance.push(`${b('Jangan kejar pantulan')} selama harga di bawah ${b('1H ST')} (${b(usd(st.h1.line))}).`);
  else if (!h1Down && h4Down) stance.push(`${b('Pantulan belum jadi tren:')} tekanan 4H baru gugur dengan ${b('4H Close > ' + usd(st.h4.line))}.`);
  else if (!h1Down && !h4Down) stance.push(`${b('Jangan kejar di puncak rentang;')} penopang terdekat ${b('1H ST')} (${b(usd(st.h1.line))}).`);
  else stance.push(`${b('Koreksi belum merusak 4H;')} yang dijaga ${b('4H ST')} (${b(usd(st.h4.line))}).`);
  const eng = engineStance(f);
  stance.push(`Aksi resmi mesin: ${eng.join(' ')} Brief ini konteks risiko, bukan sinyal entry.`);

  return {
    kind: 'ltf', at_ms: f.at_ms, bar_utc: f.bar_utc, price: px,
    headline, lead: lead.join(' '), verdict, pros, cons,
    deciders: deciders(f), stance,
    footer: 'Disusun otomatis dari data engine dan API publik exchange. Riset sistematis, bukan nasihat keuangan.',
  };
}

// ---------------------------------------------------------------------------------------------
// Weekly map
// ---------------------------------------------------------------------------------------------
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const wibDate = ms => new Date(ms + WIB);
const dateKey = ms => wibDate(ms).toISOString().slice(0, 10);
const keyToMs = key => Date.parse(key + 'T00:00:00+07:00');
function dayMonth(ms) { const d = wibDate(ms); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; }
const dayName = ms => DAYS[wibDate(ms).getUTCDay()];
const IMPACT = { tinggi: 2, sedang: 1, rendah: 0 };
// Monday (WIB) of the week that contains `now`, as YYYY-MM-DD.
export const weekStart = now => dateKey(keyToMs(dateKey(now)) - ((wibDate(now).getUTCDay() + 6) % 7) * DAY);

// Accepts the calendar file and returns clean events; anything malformed is dropped.
export function calendarEvents(calendar) {
  const list = Array.isArray(calendar?.acara) ? calendar.acara : [];
  return list.filter(e => e && /^\d{4}-\d{2}-\d{2}$/.test(e.tanggal || '') && typeof e.nama === 'string' && e.nama.trim())
    .map(e => ({
      date: e.tanggal,
      time: /^\d{1,2}[:.]\d{2}$/.test(e.jam_wib || '') ? e.jam_wib.replace('.', ':').padStart(5, '0') : null,
      name: e.nama.trim(),
      consensus: typeof e.konsensus === 'string' && e.konsensus.trim() ? e.konsensus.trim() : null,
      impact: e.dampak in IMPACT ? e.dampak : 'sedang',
      dir: ['tinggi_turun', 'tinggi_naik', 'ketat_turun'].includes(e.arah) ? e.arah : null,
      note: typeof e.catatan === 'string' && e.catatan.trim() ? e.catatan.trim() : null,
    }));
}

// Which way an event cuts, in one line. The levels themselves are written once per day.
function eventEffect(ev) {
  if (ev.dir === 'tinggi_turun') return 'Di atas konsensus → jalur bawah. Di bawah atau sama dengan konsensus → jalur atas.';
  if (ev.dir === 'tinggi_naik') return 'Di atas konsensus → jalur atas. Di bawah konsensus → jalur bawah.';
  if (ev.dir === 'ketat_turun') return 'Nada ketat (hawkish) → jalur bawah. Nada longgar (dovish) → jalur atas.';
  return 'Arah dampaknya tidak ditetapkan di kalender.';
}

// Levels for a day: the 48-hour set while the day ends within 48 hours, the 7-day set after that.
function dayPaths(f, tg, hoursAhead) {
  const { st, lv, price: px } = f;
  let up, dn;
  if (hoursAhead <= 48) { up = room(tg.above); dn = room(tg.below); }
  else {
    up = [['7D UP Median', lv.up7p50], ['7D UP p75', lv.up7p75]].filter(x => fin(x[1]) && x[1] > px).map(lvl).join(' hingga ');
    dn = [['7D DD Median', lv.dd7p50], ['7D DD p75', lv.dd7p75]].filter(x => fin(x[1]) && x[1] < px).map(lvl).join(' hingga ');
  }
  const cap = st.h4.dir === 'DOWN' && st.h4.line > px ? ` Selama belum ada ${b('4H Close > ' + usd(st.h4.line))}, kenaikan masih ${b('lower high')}.` : '';
  return {
    horizon: hoursAhead <= 48 ? 'level 48 jam' : 'level 7 hari',
    up: up ? `${b('Jalur atas:')} ${up}.${cap}` : null,
    dn: dn ? `${b('Jalur bawah:')} ${dn}.` : null,
  };
}

export function weeklyMap(f, calendar, { now = f?.at_ms ?? Date.now() } = {}) {
  if (!f) return null;
  const { st, lv, price: px } = f;
  const today = dateKey(now), dow = wibDate(now).getUTCDay();
  const span = 7 - dow; // through Sunday; on a Sunday (0), through the next one
  const keys = Array.from({ length: span + 1 }, (_, i) => dateKey(keyToMs(today) + i * DAY));
  const endMs = keyToMs(keys[keys.length - 1]) + DAY;
  const tg = targets(f);
  const h4Down = st.h4.dir === 'DOWN';

  const events = calendarEvents(calendar);
  const expiries = f.opt.expiries.filter(e => e.expiry_ms >= keyToMs(today) && e.expiry_ms < endMs);
  const days = keys.map(key => {
    const ms = keyToMs(key);
    const evs = events.filter(e => e.date === key).sort((a, c) => (a.time || '99').localeCompare(c.time || '99'));
    const exp = expiries.filter(e => dateKey(e.expiry_ms) === key);
    const items = evs.map(e => ({
      head: `${e.name}${e.time ? ` (${b(e.time + ' WIB')})` : ''}${e.consensus ? `, konsensus ${b(e.consensus)}` : ''}`,
      impact: e.impact, lines: [eventEffect(e), e.note].filter(Boolean),
    }));
    for (const e of exp) {
      items.push({
        head: `Expiry opsi Deribit ${b(e.code)} (${b(wibTime(e.expiry_ms))})`, impact: 'sedang',
        lines: [`Max pain ${b(usd(e.maxPain))} (${b(pct(dist(e.maxPain, px), 1))} dari harga)${fin(e.putCall) ? `, put/call OI ${b(num(e.putCall, 2))}` : ''}, open interest ${b(num(e.oiBtc, 0) + ' BTC')}.`],
      });
    }
    const score = evs.reduce((s, e) => s + IMPACT[e.impact], 0) + exp.length;
    return { from: ms, to: ms, today: key === today, items, score, climax: false, paths: items.length ? dayPaths(f, tg, (ms + DAY - now) / H) : null };
  });

  // The busiest day of the week: highest impact score, ties broken by the number of events.
  const order = [...days].sort((a, c) => c.score - a.score || c.items.length - a.items.length);
  if (order[0].score >= 3 && (order.length < 2 || order[0].score > order[1].score || order[0].items.length > order[1].items.length)) order[0].climax = true;

  // Consecutive days with nothing scheduled collapse into one entry.
  const shown = [];
  for (const d of days) {
    const last = shown[shown.length - 1];
    if (!d.items.length && last && !last.items.length) { last.to = d.to; continue; }
    shown.push(d);
  }
  for (const d of shown) {
    d.label = d.from === d.to ? `${dayName(d.from)} (${dayMonth(d.from)}${d.today ? ', hari ini' : ''})`
      : `${dayName(d.from)}–${dayName(d.to)} (${wibDate(d.from).getUTCMonth() === wibDate(d.to).getUTCMonth() ? wibDate(d.from).getUTCDate() : dayMonth(d.from)}–${dayMonth(d.to)})`;
  }

  // Which is reached first: the structural level above or the 48H p75 pullback below.
  const upLv = h4Down ? ['4H ST', st.h4.line] : ['48H UP p75', lv.up48p75];
  const dnLv = ['48H DD p75', lv.dd48p75];
  const race = upLv[1] > px && dnLv[1] < px ? f.race(upLv[1], dnLv[1]) : null;
  const upFirst = race ? Math.round(race.up) : null;
  const paths = race ? {
    dn: { pct: 100 - upFirst, text: `${b(usd(dnLv[1]))} (${dnLv[0]}) tersentuh lebih dulu` },
    up: { pct: upFirst, text: `${b(usd(upLv[1]))} (${upLv[0]}) tersentuh lebih dulu${h4Down ? `; tekanan 4H baru gugur dengan ${b('4H Close > ' + usd(st.h4.line))}` : ''}` },
    note: 'Hitungan engine tanpa arah: level yang lebih dekat selalu lebih mungkin tersentuh dulu. Ini bukan ramalan arah.',
  } : null;

  // Key levels with the engine's 7-day touch probability, highest price first.
  const raw = [
    ['4H ST', st.h4.line], ['1H ST', st.h1.line], ['30m ST', st.m30.line],
    ['48H UP Median', lv.up48p50], ['48H UP p75', lv.up48p75], ['7D UP Median', lv.up7p50], ['7D UP p75', lv.up7p75],
    ['Low 24 jam', f.lo24], ['High 24 jam', f.hi24],
    ['48H DD Median', lv.dd48p50], ['48H DD p75', lv.dd48p75], ['7D DD Median', lv.dd7p50], ['7D DD p75', lv.dd7p75],
  ].filter(x => fin(x[1]) && Math.abs(dist(x[1], px)) >= 0.1);
  for (const e of expiries.slice(0, 1)) if (fin(e.maxPain)) raw.push([`Max pain ${e.code}`, e.maxPain]);
  // HTF triggers that are still ahead: buy levels below the price, the others above it.
  const ahead = Object.entries(f.htf?.triggers || {}).filter(([k, v]) => k.endsWith('_usd') && fin(v) && (k.includes('_buy_') ? v < px : v > px));
  for (const [k, v] of ahead) if (Math.abs(dist(v, px)) <= 15) raw.push([L.triggerLabel(k), v]);
  const levels = raw.map(([name, price]) => ({ name, price, dist: dist(price, px), touch7: f.touch(price, 168) })).sort((a, c) => c.price - a.price);
  const at = levels.findIndex(x => x.price < px);
  levels.splice(at < 0 ? levels.length : at, 0, { name: 'Harga sekarang', price: px, now: true });

  const calib = [];
  if (fin(f.engineTouch.d7dn5) && fin(f.engineTouch.h48up5)) {
    calib.push(`Kalibrasi engine LTF dari close 1H ${b(usd(f.close1h))}: peluang menyentuh ${b('−5%')} (${b(usd(f.close1h * 0.95))}) dalam 7 hari ${b(share(f.engineTouch.d7dn5))}, dan menyentuh ${b('+5%')} (${b(usd(f.close1h * 1.05))}) dalam 48 jam ${b(share(f.engineTouch.h48up5))}.`);
  }
  if (fin(f.vol)) calib.push(`Volatilitas tahunan dari ATR 4H: ${b(share(f.vol, 1))}.`);

  const stance = engineStance(f);
  const buy = ahead.filter(([k]) => k.startsWith('invest_') && k.includes('_buy_')).sort((a, c) => c[1] - a[1])[0];
  if (buy) stance.push(`Pemicu Invest berikutnya di bawah harga: ${L.triggerLabel(buy[0]).replace(/^Invest: /, '')} di ${b(usd(buy[1]))} (${b(pct(dist(buy[1], px), 1))}).`);

  const from = keyToMs(keys[0]), to = keyToMs(keys[keys.length - 1]);
  return {
    kind: 'weekly', at_ms: now, price: px,
    title: `Peta pergerakan ${dow === 1 ? 'minggu ini' : 'sisa minggu ini'} (${dayName(from)} ${dayMonth(from)} → ${dayName(to)} ${dayMonth(to)}, WIB)`,
    calib: calib.join(' '),
    days: shown, paths, stance, levels,
    calendar: { updated: calendar?.diperbarui ?? null, source: calendar?.sumber ?? null, count: events.filter(e => keys.includes(e.date)).length },
    footer: 'Jadwal dari kalender yang diisi manual; level dan peluang dari engine LTF. Riset sistematis, bukan nasihat keuangan.',
  };
}

// ---------------------------------------------------------------------------------------------
// Plain text: the brief itself, the facts sheet, and the prompt for the Gemini app
// ---------------------------------------------------------------------------------------------
export const plain = s => String(s ?? '').replace(/\*\*/g, '');

export function briefText(br, { bold = false } = {}) {
  if (!br) return '';
  const out = [];
  const p = s => out.push(bold ? s : plain(s));
  if (br.kind === 'ltf') {
    p(br.headline.toUpperCase()); p(''); p(br.lead); p(''); p(`Kesimpulan: ${br.verdict}`); p('');
    for (const [n, sd] of [[1, br.pros], [2, br.cons]]) {
      const all = [...sd.items, ...(sd.more || [])];
      p(`${n}. ${sd.title}`); (all.length ? all : [{ text: sd.empty }]).forEach(i => p(`• ${i.text}`)); p('');
    }
    p('Penentu berikutnya'); br.deciders.forEach(d => p(`• ${d.text}`)); p('');
    p('Sikap paling aman'); br.stance.forEach(s => p(`• ${s}`)); p('');
    p(`(${br.footer})`);
  } else {
    p(br.title.toUpperCase()); p(''); if (br.calib) { p(br.calib); p(''); }
    br.days.forEach((d, i) => {
      p(`${i + 1}. ${d.label}${d.climax ? ' — HARI PALING PADAT' : ''}`);
      if (!d.items.length) p('• Tidak ada acara di kalender.');
      for (const it of d.items) { p(`• ${it.head}`); it.lines.forEach(l => p(`  ${l}`)); }
      if (d.paths?.up) p(`  ${d.paths.up}`);
      if (d.paths?.dn) p(`  ${d.paths.dn}`);
      p('');
    });
    if (br.paths) { p('Mana yang tersentuh dulu (hitungan engine)'); p(`• ${share(br.paths.dn.pct)}: ${br.paths.dn.text}.`); p(`• ${share(br.paths.up.pct)}: ${br.paths.up.text}.`); p(`  ${br.paths.note}`); p(''); }
    p('Aksi resmi mesin'); br.stance.forEach(s => p(`• ${s}`)); p('');
    p('Level kunci (jarak dari harga · peluang tersentuh dalam 7 hari)');
    for (const l of br.levels) p(l.now ? `• ${usd(l.price)} — ${l.name}` : `• ${usd(l.price)} — ${l.name} · ${pct(l.dist, 1)}${l.touch7 != null ? ` · ${share(l.touch7)}` : ''}`);
    p(''); p(`(${br.footer})`);
  }
  return out.join('\n').trim();
}

export function factsText(f) {
  if (!f) return '';
  const out = [];
  const sec = t => { out.push('', `[${t}]`); };
  const row = (k, v) => { if (v != null && v !== '' && v !== '–') out.push(`- ${k}: ${v}`); };
  const dirTxt = d => (d === 'UP' ? 'NAIK' : d === 'DOWN' ? 'TURUN' : '–');

  out.push(`Waktu lembar fakta: ${wibDateTime(f.at_ms, { year: true })}`);
  sec('Harga');
  row('Harga sekarang', usd(f.price));
  row('Perubahan 24 jam', fin(f.chg24) ? pct(f.chg24, 2) : null);
  row('Rentang 24 jam', fin(f.lo24) ? `${usd(f.lo24)} – ${usd(f.hi24)}` : null);
  row('Close 1H terakhir', `${usd(f.close1h)} (bar ${wibDateTime(f.bar_utc)})`);

  sec('Struktur engine LTF (Supertrend 10,3)');
  row('30m ST', `${dirTxt(f.st.m30.dir)} di ${usd(f.st.m30.line)}`);
  row('1H ST', `${dirTxt(f.st.h1.dir)} di ${usd(f.st.h1.line)}`);
  row('4H ST', `${dirTxt(f.st.h4.dir)} di ${usd(f.st.h4.line)}`);
  row('Keselarasan', L.alignment(f.align).label);
  row('1H KER(24)', fin(f.h1.ker) ? `${num(f.h1.ker, 2)} (${L.chop(f.h1.chop)}; di bawah 0,22 = chop)` : null);
  row('1H volatilitas', f.h1.squeeze ? L.squeeze(f.h1.squeeze, f.h1.bbwPct) : null);
  row('1H ATR(20)', fin(f.h1.atrUsd) ? `${usd(f.h1.atrUsd)} (${share(f.h1.atrPct, 2)})` : null);
  row('Posisi di rentang 24 jam', fin(f.h1.pos24) ? `${share(f.h1.pos24)} dari bawah` : null);
  row('Sinyal entry LTF mandiri', f.gov ? `${f.gov} (diblokir permanen; brief bukan sinyal entry)` : null);

  sec('Level dan peluang engine LTF');
  const lv = f.lv, q = (name, v, hours) => row(name, fin(v) ? `${usd(v)} (${pct(dist(v, f.price), 1)} dari harga${f.touch(v, hours) != null ? `; peluang tersentuh ${hours === 168 ? '7 hari' : hours + ' jam'} ${share(f.touch(v, hours))}` : ''})` : null);
  q('24H UP Median', lv.up24p50, 24); q('24H DD Median', lv.dd24p50, 24);
  q('48H UP Median', lv.up48p50, 48); q('48H UP p75', lv.up48p75, 48); q('48H DD Median', lv.dd48p50, 48); q('48H DD p75', lv.dd48p75, 48);
  q('7D UP Median', lv.up7p50, 168); q('7D UP p75', lv.up7p75, 168); q('7D DD Median', lv.dd7p50, 168); q('7D DD p75', lv.dd7p75, 168);
  q('1H ST', f.st.h1.line, 24); q('4H ST', f.st.h4.line, 48);
  row('Volatilitas tahunan (ATR 4H)', fin(f.vol) ? share(f.vol, 1) : null);

  sec('Spot dan mikrostruktur');
  if (f.cb) row('Coinbase Premium', `${bps(f.cb.bps)} (${signed(f.cb.usd, 0)} USD) · ${f.cb.src} ${wibTime(f.cb.at_ms)}${fin(f.cb.d1) ? ` · rata-rata kemarin ${bps(f.cb.d1)}` : ''}${fin(f.cb.d7) ? ` · rata-rata 7 hari ${bps(f.cb.d7)}` : ''}`);
  row('Spot Binance taker beli − jual, 1H terakhir', fin(f.spotDelta) ? signed(f.spotDelta, 0, ' BTC') : null);
  row('OKX kontrak taker beli ÷ jual, 1H terakhir', f.taker ? num(f.taker.ratio, 2) : null);
  row('OKX trader besar, rasio posisi long/short', fin(f.whale) ? num(f.whale, 2) : null);

  sec('Derivatif');
  if (f.funding) {
    row('Funding rata-rata tertimbang OI', `${fund(f.funding.now)} per 8 jam${fin(f.funding.yday) ? ` (rata-rata kemarin ${fund(f.funding.yday)})` : ''}`);
    row('Funding per exchange', f.funding.per.map(x => `${x.name} ${fund(x.v)}`).join(' · '));
  }
  if (f.oi) row('Open interest', `${usdCompact(f.oi.usd)} di ${num(f.oi.n)} exchange${fin(f.oi.chg24) ? `; perubahan 24 jam ${pct(f.oi.chg24, 1)} (${join(f.oi.names)})` : ''}`);
  if (f.ls) row('Long/short akun', `${num(f.ls.ratio, 2)} (${join(f.ls.names)})${fin(f.ls.okxPct180) ? `; OKX persentil ${num(f.ls.okxPct180, 0)} dari 180 hari` : ''}`);

  sec('Opsi Deribit');
  row('Skew put − call (OTM, 14–45 hari)', fin(f.opt.skew) ? signed(f.opt.skew, 1, ' poin') : null);
  row('DVOL', fin(f.opt.dvol) ? num(f.opt.dvol, 1) : null);
  row('Put/call OI', fin(f.opt.putCall) ? num(f.opt.putCall, 2) : null);
  for (const e of f.opt.expiries.slice(0, 4)) row(`Expiry ${e.code} (${wibDateTime(e.expiry_ms)})`, `max pain ${usd(e.maxPain)}, put/call ${fin(e.putCall) ? num(e.putCall, 2) : '–'}, OI ${num(e.oiBtc, 0)} BTC`);

  const h = f.htf;
  if (h) {
    sec(`Engine HTF v${h.version} (keputusan posisi ada di sini)`);
    if (h.trade) row('Buku Trade', `${weight(h.trade.pct)} BTC — ${L.tradeAction(h.trade.action).label}`);
    if (h.invest) row('Buku Invest', `${weight(h.invest.pct)} BTC — ${L.investRegime(h.invest.regime)}; ${L.investAction(h.invest.action)}`);
    if (h.alloc) row('Alokasi gabungan', `${share(h.alloc.total_directional_crypto_pct, 1)} kripto, ${share(h.alloc.total_cash_pct, 1)} kas`);
    if (h.bear) row('Bear Radar', `${num(h.bear.score)} dari 100 · ${L.lightLabel(h.bear.light)}`);
    if (h.lowerLow) row('Risiko lower low', `${L.tidy(h.lowerLow.level)} (${num(h.lowerLow.score)}/5)`);
    if (h.fng) row('Fear & Greed', `${num(h.fng.value)} (${L.fearGreed(h.fng.cls)})`);
    if (h.etf) row('ETF spot AS, arus 5 hari', `${usdMillions(h.etf.sum5)} (data ${h.etf.asOf})`);
    for (const [k, v] of Object.entries(h.triggers)) if (k.endsWith('_usd') && fin(v)) row(L.triggerLabel(k), `${usd(v)} (${pct(dist(v, f.price), 1)})`);
  }
  return out.join('\n').trim();
}

const STYLE = [
  'Aturan:',
  '1. Pakai HANYA angka dan level yang ada di lembar fakta. Jangan mengarang angka, level, berita, atau jadwal.',
  '2. Keputusan posisi milik engine HTF (bagian "Engine HTF"). Jangan membantahnya, dan jangan mengubah tulisan ini menjadi sinyal entry: entry LTF mandiri diblokir.',
  '3. Kalau kamu menambahkan penilaian sendiri (misalnya persentase jalur), beri label "penilaian, tidak dikalibrasi" dan pisahkan dari peluang hitungan engine.',
  '4. Gaya: bahasa Indonesia yang lugas, kalimat pendek, angka dan istilah kunci ditebalkan, format angka Indonesia ($60.412 · −2,2%), jam dalam WIB.',
  '5. Tutup dengan satu kalimat bahwa ini riset untuk edukasi, bukan nasihat keuangan.',
].join('\n');

export function geminiPrompt(kind, f, br, calendar) {
  if (!f || !br) return '';
  const parts = [];
  if (kind === 'weekly') {
    parts.push('Kamu analis pasar BTC. Tulis PETA MINGGUAN dari lembar fakta dan kalender di bawah.', '', STYLE,
      '6. Susunan: judul dengan rentang tanggal; satu kalimat kalibrasi; lalu per hari: acara, jam WIB, konsensus, dan skenario dua arah dengan level engine; tandai hari paling padat; tutup dengan "Peta aksi mesin" dan "Aksi resmi mesin".');
    const evs = calendarEvents(calendar);
    parts.push('', 'KALENDER (diisi manual, belum tentu lengkap)' + (calendar?.diperbarui ? ` — diperbarui ${calendar.diperbarui}` : ''));
    parts.push(evs.length ? evs.map(e => `- ${e.date}${e.time ? ' ' + e.time + ' WIB' : ''}: ${e.name}${e.consensus ? ` (konsensus ${e.consensus})` : ''} · dampak ${e.impact}`).join('\n') : '- (kosong)');
  } else {
    parts.push('Kamu analis mikrostruktur BTC. Tulis BRIEF LTF dari lembar fakta di bawah.', '', STYLE,
      '6. Susunan: judul satu baris; paragraf pembuka (harga dan pemicu); "Kesimpulan"; "1. Tanda di sisi pembeli"; "2. Rem yang masih menahan"; "Penentu berikutnya" (dua level dengan syarat close 1H atau 4H); "Sikap paling aman".');
  }
  parts.push('', 'LEMBAR FAKTA', factsText(f), '', 'DRAF TEMPLATE (kerangka dari aturan tetap; tulis ulang dengan bahasamu, boleh menimbang ulang mana yang paling penting)', briefText(br));
  return parts.join('\n');
}

// Rule list shown in the app, so every template sentence can be traced to its threshold.
export const RULE_DOCS = [
  ['Struktur', 'Supertrend 1H dan 4H dari engine LTF', 'Dua-duanya turun: rem. Dua-duanya naik: tanda pembeli. Berbeda: satu kalimat di tiap sisi.'],
  ['Coinbase Premium', `≥ +${T.cbBps} bps · ≤ −${T.cbBps} bps`, 'Positif: spot AS membeli. Negatif: spot AS menjual. Di antaranya, tetapi kemarin ≤ −5 bps: tekanan jual mereda.'],
  ['Spot Binance (1H)', `selisih taker ≥ ${T.spotDelta} BTC`, 'Net beli: tanda pembeli. Net jual: rem.'],
  ['Taker kontrak OKX (1H)', `beli ÷ jual ≥ ${String(T.takerSkew).replace('.', ',')} atau ≤ ${(1 / T.takerSkew).toFixed(2).replace('.', ',')}`, 'Pembeli atau penjual agresif.'],
  ['Open interest vs harga (24 jam)', `OI ≥ ${T.oiMove}% dan harga ≥ ${T.pxMove}%`, 'OI turun + harga turun: leverage tercuci. OI naik + harga turun: posisi baru melawan. OI naik + harga naik: ditopang leverage. OI turun + harga naik: short covering.'],
  ['Funding rata-rata', `≥ +${String(T.fundHot).replace('.', ',')}% · ≤ ${String(T.fundNeg).replace('.', ',').replace('-', '−')}% per 8 jam`, 'Panas: rawan long flush. Negatif: rawan short squeeze. Juga: mendingin dari kemarin, tetap positif saat harga turun, atau condong negatif.'],
  ['Long/short akun', `≥ ${String(T.lsCrowded).replace('.', ',')} atau persentil OKX ≥ ${T.lsPctHigh} · ≤ ${String(T.lsWashed).replace('.', ',')} atau persentil ≤ ${T.lsPctLow}`, 'Tinggi: ritel belum kapitulasi. Rendah: long ritel tercuci.'],
  ['Trader besar OKX', `rasio posisi ≥ ${String(T.whaleLong).replace('.', ',')} · ≤ ${String(T.whaleShort).replace('.', ',')}`, 'Net long: tanda pembeli. Net short: rem.'],
  ['Skew opsi Deribit', `≥ ${T.skewPanic} · ≥ ${T.skewHedge} · ≥ ${T.skewDefensive} · ≤ ${String(T.skewCall).replace('-', '−')} poin`, 'Panik · memagari crash · defensif · condong optimistis.'],
  ['Chop dan squeeze 1H', 'KER < 0,22 · BBW ≤ persentil 30 (engine LTF)', 'Chop: arah jam-jaman belum bisa dipegang. Coil: gerak berikutnya cenderung melebar.'],
  ['Posisi di rentang 24 jam', `≤ ${T.rangeLow}% · ≥ ${T.rangeHigh}% dari bawah`, 'Di dasar rentang: rem. Di puncak rentang: tanda pembeli.'],
  ['ETF spot AS (5 hari)', `≥ $${T.etfFlowM} jt masuk atau keluar`, 'Masuk: tanda pembeli. Keluar: rem.'],
  ['Bear Radar harian', 'lampu Merah atau Oranye', 'Latar harian bear: rem.'],
];
