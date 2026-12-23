// Screen 1 — Ringkasan: price, both engine verdicts, key numbers and the level map.
import { h } from '../dom.js';
import { card, chip, kv, table, tile, empty } from '../ui.js';
import { mountChart, sparkline } from '../charts.js';
import { usd, pct, num, signed, usdMillions, wibDateTime, wibShort, dateId } from '../format.js';
import * as L from '../labels.js';
import { htfModel, ltfModel, scalpModel, priceNow } from '../store.js';

export function viewRingkasan() {
  const htf = htfModel(), ltf = ltfModel(), scalp = scalpModel();
  return [
    h('div', { class: 'page-head' }, h('h1', null, 'Ringkasan pasar BTC'),
      h('p', { class: 'sub' }, 'Harga bergerak langsung. Engine LTF & Scalp (15m) dihitung langsung di perangkat ini, engine HTF dari snapshot server.')),
    h('div', { class: 'row' }, heroCard(ltf)),
    h('div', { class: 'row' }, htfVerdict(htf), ltfVerdict(ltf), scalpVerdict(scalp)),
    htf ? tiles(htf.data) : null,
    h('div', { class: 'row' }, levelsCard(htf, ltf)),
  ];
}

function heroCard(ltf) {
  const left = h('div', { class: 'hero-left' },
    h('span', { class: 'sub' }, 'BTC / USDT · harga spot'),
    h('span', { class: 'hero-price', 'data-live': 'price' }, '–'),
    h('span', { class: 'delta', 'data-live': 'chg' }),
    h('span', { class: 'sub', 'data-live': 'range' }),
    h('span', { class: 'sub', 'data-live': 'src' }));
  const hr = ltf?.hourly;
  if (!hr?.c?.length) return card({ cls: 'hero', body: [left, empty('Grafik harga belum tersedia.')] });

  const from = Math.max(0, hr.c.length - 168);
  const series = { t: hr.t.slice(from), c: hr.c.slice(from) };
  const first = series.c[0], last = series.c[series.c.length - 1];
  const lo = Math.min(...series.c), hi = Math.max(...series.c);
  const days = Math.round(series.c.length / 24);
  const fig = h('figure', { class: 'hero-fig' },
    mountChart(h('div', { class: 'chart' }), sparkline(series, { label: `Grafik harga BTC ${days} hari terakhir, dari ${usd(first)} ke ${usd(last)}` })),
    h('figcaption', { class: 'sub' }, `${days} hari terakhir · close 1 jam · dari ${usd(first)} ke ${usd(last)} · terendah ${usd(lo)} · tertinggi ${usd(hi)}`),
    dailyTable(series));
  return card({ cls: 'hero', body: [left, fig] });
}

// Table view of the sparkline: the close at the end of each UTC day (07:00 WIB).
function dailyTable(series) {
  const rows = [];
  for (let i = 0; i < series.t.length; i++) {
    if (series.t[i] % 86400000 === 0) rows.push([dateId(series.t[i] - 1), usd(series.c[i])]);
  }
  const lastI = series.t.length - 1;
  if (series.t[lastI] % 86400000 !== 0) rows.push([wibShort(series.t[lastI]) + ' WIB (terakhir)', usd(series.c[lastI])]);
  return h('details', { class: 'tableview' }, h('summary', null, 'Lihat sebagai tabel'),
    table([{ label: 'Penutupan harian (07:00 WIB)' }, { label: 'Harga', num: true }], rows, { dense: true }));
}

function htfVerdict(htf) {
  if (!htf) return card({ title: 'Engine HTF', sub: 'Keputusan 4H / 1D', body: [empty('Data engine HTF belum tersedia.')] });
  const d = htf.data, br = d.bear_market_radar || {}, b1 = d.book_1_invest_v2 || {}, b2 = d.book_2_trade_v2 || {};
  const tr = d.top_distribution_radar || {}, pp = d.pre_pump_ignition_radar || {};
  const ta = L.tradeAction(b2.action);
  return card({
    title: 'Engine HTF',
    sub: `Keputusan 4H / 1D · bar ${wibDateTime(b2.bar_close_utc)}`,
    aside: chip(L.lightTone(br.light), `Bear radar ${L.lightLabel(br.light)} · ${num(br.score_0_100)}`),
    body: [
      h('p', { class: 'verdict' }, L.masterVerdict(d)),
      kv([
        ['Buku Invest', `${L.investRegime(b1.regime)}`, `target ${pct(b1.target_btc_spot_pct, 0, { sign: false })} BTC`],
        ['Buku Trade', ta.label, `bobot ${pct(b2.blended_v2_weight_pct, 1, { sign: false })} BTC`],
        ['Top radar', `${L.lightLabel(tr.light)} · ${num(tr.score_0_100)}/100`],
        ['Pre-pump radar', `${L.lightLabel(pp.light)} · ${num(pp.score_0_100)}/100`],
        ['Ada perubahan sinyal di bar ini', d.signal_change ? 'Ya' : 'Tidak'],
      ]),
      h('a', { class: 'more', href: '#/htf' }, 'Buka Engine HTF'),
    ],
  });
}

function ltfVerdict(ltf) {
  if (!ltf) return card({ title: 'Engine LTF', sub: 'HUD risiko 4H / 1H / 30m', body: [empty('Data engine LTF belum tersedia.')] });
  const d = ltf.data, a = L.alignment(d.mtf_supertrend_alignment);
  const h4 = d.htf_4h_anchor || {}, h1 = d.ltf_1h_hud || {}, m30 = d.ltf_30m_hud || {};
  const c24 = d.calibrated_probability_hud?.horizons?.h24?.cone_1sd_usd;
  const st = (dirCode, line) => `${L.dir(dirCode)} · garis ${usd(line)}`;
  return card({
    title: 'Engine LTF',
    sub: `HUD risiko 4H / 1H / 30m · bar 1H ${wibDateTime(d.decision_timestamp_utc)}`,
    aside: chip(a.tone, a.label),
    body: [
      h('p', { class: 'verdict' }, L.tacticalNote(d.tactical_hud_note)),
      kv([
        ['Supertrend 4H', st(h4.supertrend_dir, h4.supertrend_line_usd)],
        ['Supertrend 1H', st(h1.supertrend_10_3_dir, h1.supertrend_line_usd)],
        ['Supertrend 30m', st(m30.supertrend_10_3_dir, m30.supertrend_line_usd)],
        c24 ? ['Rentang 1σ 24 jam', `${usd(c24.low)} – ${usd(c24.high)}`] : null,
        ['Sinyal entry LTF', 'Tidak ada', 'diblokir permanen'],
      ]),
      h('a', { class: 'more', href: '#/ltf' }, 'Buka Engine LTF'),
    ],
  });
}

function scalpVerdict(scalp) {
  if (!scalp) return card({ title: 'Engine Scalp', sub: 'Trigger 15m · Anchor 1H / 4H', body: [empty('Data Engine Scalp (15m) sedang dimuat…')] });
  const d = scalp.data, rd = d.readiness || {}, m = d.metrics_15m || {}, r = d.regime_context || {}, tp = d.trade_plan;
  const maxL = rd.long_max ?? 7, maxS = rd.short_max ?? 7;
  const badge = d.signal === 'A_PLUS_LONG' ? ['good', `SINYAL ${tp?.grade || 'A+'} LONG`]
    : d.signal === 'A_PLUS_SHORT' ? ['critical', `SINYAL ${tp?.grade || 'A+'} SHORT`]
    : d.signal === 'WATCH_LONG_BUILDING' ? ['warning', `Siaga LONG ${rd.long_score}/${maxL}`]
    : d.signal === 'WATCH_SHORT_BUILDING' ? ['warning', `Siaga SHORT ${rd.short_score}/${maxS}`]
    : r.session_allowed === false ? ['neutral', 'Tahan Sesi Makro']
    : ['neutral', 'Menunggu A+'];
  const headline = tp
    ? `${tp.direction} (${tp.grade}) di ${usd(tp.entry_usd)} · SL ${usd(tp.stop_loss_usd)} · TP ${usd(tp.take_profit_usd)}`
    : r.session_allowed === false
      ? 'Pelindung Sesi Aktif (08–17 UTC): menahan fade lawan arus di jam buka makro London/NY.'
      : `Belum ada sinyal eksekusi ${maxL}/${maxL} (menunggu dislokasi ±2,45% vs 1H EMA20).`;
  return card({
    title: 'Engine Scalp',
    sub: `2 arah 15m · bar ${wibDateTime(d.decision_timestamp_utc)}`,
    aside: chip(badge[0], badge[1]),
    body: [
      h('p', { class: 'verdict' }, headline),
      kv([
        ['Jarak vs 1H EMA20', pct(m.stretch_1h_ema20_pct, 2), `1H EMA20 ${usd(r.ema20_1h_usd)}`],
        ['Kesiapan LONG', `${rd.long_score ?? 0}/${maxL}`, `pemicu <= ${usd(rd.long_trigger_zone_usd)}`],
        ['Kesiapan SHORT', `${rd.short_score ?? 0}/${maxS}`, rd.short_trigger_zone_usd ? `pemicu >= ${usd(rd.short_trigger_zone_usd)}` : 'diblokir 4H UP'],
        ['Sesi Likuiditas', r.session_regime === 'PRIME_OFF_WALLST' ? 'PRIME Off-WallSt' : r.session_allowed === false ? 'Diblokir (08–17 UTC)' : 'AS Sore Aman'],
      ]),
      h('a', { class: 'more', href: '#/scalp' }, 'Buka Engine Scalp'),
    ],
  });
}

function tiles(d) {
  const o = d.options_and_smart_money_radar || {}, ci = d.confluence_intelligence || {}, b1 = d.book_1_invest_v2 || {};
  const fng = ci.fear_and_greed || {}, sp = ci.onchain_supply_pl || {}, etf = ci.us_spot_etf_flow || {}, wf = ci.whale_flow_monitor || {};
  const micro = ci.chasing_bounce_monitor?.microstructure || {};
  const cb = wf.cb_prem_live_bps ?? wf.cb_prem_1d_bps;
  return h('div', { class: 'tiles' },
    tile('Funding OKX (8 jam)', pct(o.okx_funding_latest_8h_pct, 4), `setahun ${pct(o.okx_funding_latest_8h_ann_pct, 1)}`),
    tile('Open interest OKX', micro.okx_oi_usd_b != null ? `$${num(micro.okx_oi_usd_b, 2)} miliar` : '–', `1 hari ${pct(micro.okx_oi_1d_pct, 1)}`),
    tile('DVOL Deribit', pct(o.deribit_dvol_iv_pct, 1, { sign: false }), `volatilitas nyata 30 hari ${pct(o.btc_rv30_pct, 1, { sign: false })}`),
    tile('Skew put − call', signed(o.deribit_otm_put_minus_call_skew_pts, 1, ' poin'), L.word(o.deribit_skew_regime)),
    tile('Fear & Greed', num(fng.value), fng.ok ? L.fearGreed(fng.classification) : null),
    tile('MVRV', num(b1.mvrv, 3), `harga realisasi ${usd(b1.realized_price_usd)}`),
    tile('Supply dalam untung', pct(sp.supply_in_profit_pct, 1, { sign: false }), `rugi ${pct(sp.supply_in_loss_pct, 1, { sign: false })}`),
    tile('Arus ETF spot AS (1 hari)', usdMillions(etf.latest_total_m), `5 hari ${usdMillions(etf.sum_5d_m)}`),
    tile('Premium Coinbase', signed(cb, 1, ' bps'), `rata-rata 7 hari ${signed(wf.cb_prem_7d_bps, 1, ' bps')}`),
    tile('Long/short ritel OKX', num(o.okx_retail_ls_ratio, 2), o.okx_retail_ls_180d_pct != null ? `persentil 180 hari p${num(o.okx_retail_ls_180d_pct)}` : null));
}

const LTF_LEVELS = {
  shield_30m_supertrend: 'Supertrend 30m',
  shield_1h_supertrend: 'Supertrend 1H',
  htf_4h_supertrend: 'Supertrend 4H',
  htf_4h_ema200_regime: 'EMA200 4H (batas rezim)',
  range_24h_low: 'Terendah 24 jam',
  range_24h_high: 'Tertinggi 24 jam',
  range_48h_low: 'Terendah 48 jam',
  range_48h_high: 'Tertinggi 48 jam',
};

export function collectLevels(htf, ltf) {
  const out = [];
  const add = (label, value, src) => { if (value > 0) out.push({ label, value: Number(value), src }); };
  if (ltf) for (const [k, v] of Object.entries(ltf.data.tactical_risk_levels_usd || {})) add(LTF_LEVELS[k] ?? L.tidy(k), v, 'LTF');
  if (htf) {
    for (const [k, v] of Object.entries(htf.data.next_action_triggers_usd || {})) {
      if (!k.endsWith('_usd')) continue;
      if (k === 'trade_4h_ema200_regime_usd' && ltf) continue; // same line as the LTF row above
      add(L.triggerLabel(k), v, 'HTF');
    }
    const kl = htf.data.bear_market_radar?.key_levels_usd || {};
    add('EMA50 1D', kl.ema50_1d, 'HTF');
    const tl = htf.data.confluence_intelligence?.chasing_bounce_monitor?.trigger_levels_usd || {};
    add('Tertinggi 60 hari', tl.high_60d, 'HTF');
    add('SMA200 1D', tl.sma200_1d, 'HTF');
  }
  return out.sort((a, b) => b.value - a.value);
}

function levelsCard(htf, ltf) {
  const levels = collectLevels(htf, ltf);
  const now = priceNow();
  if (!levels.length || !now) return card({ title: 'Level penting', body: [empty('Level belum tersedia.')] });
  const rows = [];
  let placed = false;
  const nowRow = { cls: 'row-now', cells: ['Harga sekarang', h('span', { 'data-live': 'price-cell' }, usd(now.price)), ''] };
  for (const lv of levels) {
    if (!placed && lv.value < now.price) { rows.push(nowRow); placed = true; }
    rows.push([[h('span', { class: 'tag' }, lv.src), ' ', lv.label], usd(lv.value), pct(((lv.value / now.price) - 1) * 100, 1)]);
  }
  if (!placed) rows.push(nowRow);
  return card({
    title: 'Level penting',
    sub: 'Garis dan pemicu dari kedua engine, urut dari harga tertinggi. Jarak dihitung dari harga saat layar dibuka.',
    body: [table([{ label: 'Level' }, { label: 'Harga', num: true }, { label: 'Jarak', num: true }], rows)],
  });
}
