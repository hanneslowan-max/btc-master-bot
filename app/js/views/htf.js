// Screen 3 — Engine HTF: everything btc_master_engine.mjs decided on the last closed 4H / 1D bar + Law #14 Cycle Bottom Checklist.
import { h } from '../dom.js';
import { card, chip, kv, table, meter, check, notice, empty } from '../ui.js';
import { usd, pct, num, signed, usdMillions, wibDateTime, wibShort, ago, dateId, idText } from '../format.js';
import * as L from '../labels.js';
import { state, htfModel, microModel } from '../store.js';

const yn = v => v == null ? '–' : v ? 'Ya' : 'Tidak';
const pctPlain = (x, d = 1) => pct(x, d, { sign: false });

// Pure helper for Empirical Law #14: 3-Stage Chronological True vs False Bear Cycle Bottom (2010–2026).
export function computeCycleBottomStatus(d, micro = null) {
  const b1 = d?.book_1_invest_v2 || {}, o = d?.options_and_smart_money_radar || {};
  const wf = d?.confluence_intelligence?.whale_flow_monitor || {};
  const mvrv = typeof b1.mvrv === 'number' && isFinite(b1.mvrv) ? b1.mvrv : null;
  const realPx = typeof b1.realized_price_usd === 'number' && b1.realized_price_usd > 0 ? b1.realized_price_usd : null;
  const ls = typeof o.okx_retail_ls_ratio === 'number' && isFinite(o.okx_retail_ls_ratio)
    ? o.okx_retail_ls_ratio
    : (typeof micro?.okx_ls_1h === 'number' && isFinite(micro.okx_ls_1h) ? micro.okx_ls_1h : null);
  const cb7d = typeof wf.cb_prem_7d_bps === 'number' && isFinite(wf.cb_prem_7d_bps) ? wf.cb_prem_7d_bps : null;
  const cbLive = typeof micro?.cb_prem_bps === 'number' && isFinite(micro.cb_prem_bps)
    ? micro.cb_prem_bps
    : (typeof wf.cb_prem_live_bps === 'number' ? wf.cb_prem_live_bps : wf.cb_prem_1d_bps ?? null);

  const stage1MvrvFloor = mvrv != null && mvrv <= 0.81;
  const stage1DeepValue = mvrv != null && mvrv < 1.00;
  const stage2RetailCap = ls != null && ls <= 1.20;
  const stage3UsCbGreen = cb7d != null && cb7d >= 0.0;
  const score = [stage1MvrvFloor, stage2RetailCap, stage3UsCbGreen].filter(Boolean).length;

  return {
    mvrv,
    realized_price_usd: realPx,
    retail_ls: ls,
    cb_prem_7d_bps: cb7d,
    cb_prem_live_bps: cbLive,
    stage1_mvrv_floor_ok: stage1MvrvFloor,
    stage1_deep_value_ok: stage1DeepValue,
    stage2_retail_capitulated_ok: stage2RetailCap,
    stage3_us_coinbase_green_ok: stage3UsCbGreen,
    score,
    max_score: 3,
    implied_prices_usd: realPx ? {
      mvrv_1_00: Math.round(realPx),
      mvrv_0_85: Math.round(realPx * 0.85),
      mvrv_0_81: Math.round(realPx * 0.81),
      mvrv_0_80: Math.round(realPx * 0.80),
      mvrv_0_78: Math.round(realPx * 0.78),
      mvrv_0_75: Math.round(realPx * 0.75),
    } : null,
  };
}

export function viewHtf() {
  const htf = htfModel();
  if (!htf) {
    return [pageHead(null), card({ body: [empty(state.snapStatus === 'loading' ? 'Memuat data engine HTF…' : 'Data engine HTF belum tersedia. ' + (state.snap?.htf?.error || state.snapError || ''))] })];
  }
  const d = htf.data;
  return [
    pageHead(d),
    htf.fresh ? null : notice('warning', 'Data HTF tertinggal.', `Pembaruan terakhir gagal (${htf.error || 'sumber data tidak merespons'}). Yang tampil adalah hasil ${wibDateTime(d.generated_at_utc)}.`),
    h('div', { class: 'row' }, decisionCard(d)),
    h('div', { class: 'row' }, investCard(d), tradeCard(d)),
    h('div', { class: 'row' }, bearCard(d), topCard(d), prePumpCard(d)),
    h('div', { class: 'row' }, lowerLowCard(d), chasingCard(d)),
    h('div', { class: 'row' }, cycleBottomCard(d)),
    h('div', { class: 'row' }, flowCard(d), macroCard(d), optionsCard(d)),
    h('div', { class: 'row' }, triggersCard(d)),
    h('div', { class: 'row' }, journalCard()),
  ];
}

function pageHead(d) {
  return h('div', { class: 'page-head' },
    h('h1', null, 'Engine HTF' + (d?.version ? ` · Master Command v${d.version}` : '')),
    h('p', { class: 'sub' }, d ? `Bar 4H ${wibDateTime(d.book_2_trade_v2?.bar_close_utc)} · dihitung ${wibDateTime(d.generated_at_utc)} (${ago(d.generated_at_utc)})` : 'Keluaran btc_master_engine.mjs'));
}

function decisionCard(d) {
  const a = d.combined_allocation_pct || {};
  const parts = [
    { label: 'Kripto', v: a.total_directional_crypto_pct ?? 0, cls: 'seg-1' },
    { label: 'Emas PAXG', v: a.total_paxg_gold_pct ?? 0, cls: 'seg-2' },
    { label: 'Kas', v: a.total_cash_pct ?? 0, cls: 'seg-0' },
  ];
  const known = parts.reduce((sum, p) => sum + p.v, 0);
  if (known < 99.5) parts.push({ label: 'Carry funding', v: +(100 - known).toFixed(1), cls: 'seg-3' });
  return card({
    title: 'Keputusan akhir',
    sub: `Pembagian modal: Invest ${pctPlain(d.split_pct?.invest, 0)} · Trade ${pctPlain(d.split_pct?.trade, 0)}`,
    aside: chip(d.signal_change ? 'warning' : 'neutral', d.signal_change ? 'Ada perubahan sinyal' : 'Tidak ada perubahan'),
    body: [
      h('p', { class: 'verdict verdict-lg' }, L.masterVerdict(d)),
      h('div', { class: 'segbar', role: 'img', 'aria-label': 'Alokasi gabungan: ' + parts.map(p => `${p.label} ${pctPlain(p.v)}`).join(', ') },
        parts.filter(p => p.v > 0).map(p => h('div', { class: 'seg ' + p.cls, style: { flexGrow: p.v }, title: `${p.label} ${pctPlain(p.v)}` }))),
      h('div', { class: 'legend' }, parts.map(p => h('span', null, h('i', { class: 'key key-rect ' + p.cls }), `${p.label} ${pctPlain(p.v)}`))),
      kv([['Mode trade', idText(d.trade_mode) || '–'], ['Rotasi emas saat bear', L.word(d.bear_gold_mode)]], { cls: 'kv-wrap' }),
    ],
  });
}

function investCard(d) {
  const b = d.book_1_invest_v2 || {};
  return card({
    title: 'Buku 1 · Invest',
    sub: `Data harian sampai ${dateId(b.as_of_closed_1d)}`,
    aside: chip(b.changed ? 'warning' : 'neutral', b.changed ? 'Berubah' : 'Tetap'),
    body: [
      h('p', { class: 'verdict' }, `${L.investRegime(b.regime)} · target ${pctPlain(b.target_btc_spot_pct, 0)} BTC`),
      kv([
        ['Aksi', L.investAction(b.action)],
        ['Sisa di kas aman', pctPlain(b.target_safe_cash_pct, 0)],
        b.target_paxg_spot_pct > 0 ? ['Emas PAXG', pctPlain(b.target_paxg_spot_pct, 0)] : null,
        ['MVRV', num(b.mvrv, 3), b.mvrv_4y_percentile != null ? `persentil 4 tahun p${num(b.mvrv_4y_percentile)}` : null],
        ['Harga realisasi (MVRV = 1)', usd(b.realized_price_usd)],
        ['SMA200 1D', usd(b.sma200_1d_usd)],
        ['Batas kunci puncak (MVRV)', num(b.adaptive_top_mvrv_cutoff, 2)],
      ]),
    ],
  });
}

function tradeCard(d) {
  const b = d.book_2_trade_v2 || {}, ta = L.tradeAction(b.action), tv = b.leg_tv1_horizons || {};
  const up = Object.values(tv).filter(v => v === 'UP').length;
  return card({
    title: 'Buku 2 · Trade',
    sub: `Bar 4H ${wibDateTime(b.bar_close_utc)} · close ${usd(b.price)}`,
    aside: chip(b.changed ? 'warning' : 'neutral', b.changed ? 'Berubah' : 'Tetap'),
    body: [
      h('p', { class: 'verdict' }, `${ta.label} · bobot ${pctPlain(b.blended_v2_weight_pct)} BTC`),
      ta.detail ? h('p', { class: 'sub' }, idText(ta.detail)) : null,
      kv([
        ['Leg E1B (tren 4H)', pctPlain(b.leg_e1b_pct), b.e1b_nofomo_blocked ? 'ditahan gerbang No-FOMO' : null],
        ['Leg TV-1 (harian)', pctPlain(b.leg_tv1_raw_pct), `${up}/3 horizon naik · pengali makro ${num(b.leg_tv1_macro_mult, 2)}`],
        ['Leg G3 (likuiditas bank sentral)', b.leg_g3_available ? pctPlain(b.leg_g3_pct) : 'tidak tersedia', b.leg_g3_available ? (b.leg_g3_price_confirmed ? 'harga mengonfirmasi' : 'belum dikonfirmasi harga') : null],
        ['Rezim 4H', `${L.bias(b.regime_4h)} · EMA50 ${usd(b.ema50)} / EMA200 ${usd(b.ema200)}`],
        ['Supertrend 4H', `${L.dir(b.supertrend_dir)} · garis ${usd(b.supertrend_line)}`],
        ['KER(24) · ATR(20)', `${num(b.ker24, 2)} · ${pctPlain(b.atr20_pct, 2)}`],
        ['Dana menganggur', L.word(b.idle_router), b.idle_carry_pct > 0 ? `carry ${pctPlain(b.idle_carry_pct)}` : null],
      ]),
      b.e1b_nofomo_blocked && b.e1b_nofomo_reason ? h('p', { class: 'sub' }, 'Alasan No-FOMO: ' + idText(b.e1b_nofomo_reason)) : null,
    ],
  });
}

function radarCard({ title, radar, comps, extra, missing }) {
  const tone = L.lightTone(radar.light);
  const delta = radar.prev_1d_score != null ? radar.score_0_100 - radar.prev_1d_score : null;
  return card({
    title,
    sub: radar.as_of_closed_1d ? `Data harian sampai ${dateId(radar.as_of_closed_1d)}` : 'Bar harian terakhir',
    aside: chip(tone, L.lightLabel(radar.light)),
    cls: 'radar',
    body: [
      h('div', { class: 'score' },
        h('span', { class: 'score-num' }, num(radar.score_0_100)), h('span', { class: 'score-of' }, '/ 100'),
        delta != null ? h('span', { class: 'sub' }, delta === 0 ? 'sama dengan kemarin' : `${signed(delta, 0)} dari kemarin`) : null),
      meter(radar.score_0_100, tone, `${title}: skor ${radar.score_0_100} dari 100`),
      h('p', { class: 'radar-sum' }, idText(radar.summary) || '–'),
      h('ul', { class: 'checks' }, comps.map(([on, label, pts]) => check(!!on, label, pts))),
      missing?.length ? h('p', { class: 'sub' }, 'Belum terpenuhi: ' + idText(missing.join(', '))) : null,
      extra ? kv(extra) : null,
    ],
  });
}

function bearCard(d) {
  const r = d.bear_market_radar || {}, c = r.components || {}, k = r.key_levels_usd || {};
  return radarCard({
    title: 'Bear market radar', radar: r,
    comps: [
      [c.supertrend_1d_down_25pts, 'Supertrend 1D turun', 25],
      [c.tv1_daily_0of3_25pts, 'TV-1 harian 0 dari 3', 25],
      [c.mvrv_below_90d_and_ema50_20pts, 'MVRV di bawah SMA 90 hari dan EMA50', 20],
      [c.sma200_bear_shield_20pts, 'Di bawah SMA200 1D −3%', 20],
      [c.liquidity_or_stable_stress_10pts, 'Tekanan likuiditas / stablecoin', 10],
    ],
    extra: [['Garis Supertrend 1D', usd(k.supertrend_1d_line)], ['EMA50 1D', usd(k.ema50_1d)], ['Reclaim SMA200 +3%', usd(k.sma200_1d_reclaim_3pct)]],
  });
}

function topCard(d) {
  const r = d.top_distribution_radar || {}, c = r.components || {}, x = r.context || {};
  return radarCard({
    title: `Top / distribusi radar${r.regime ? ' · mode ' + r.regime : ''}`, radar: r,
    comps: [
      [c.low_vol_rally_25pts, 'Reli dengan volume tipis', 25],
      [c.failed_breakout_double_top_25pts, 'Breakout gagal / double top', 25],
      [c.dxy_macro_headwind_20pts, 'DXY menekan', 20],
      [c.rsi_1d_bearish_div_15pts, 'Divergensi bearish RSI 1D', 15],
      [c.mvrv_heat_or_cmf_dist_15pts, 'MVRV panas atau distribusi CMF', 15],
      [c.bull_cycle_hot_fail_brk_15pts, 'Bull: siklus panas + breakout gagal', 15],
      [c.bull_macro_credit_sma50_crack_30pts, 'Bull: kredit retak + di bawah SMA50', 30],
    ],
    extra: [['Tertinggi 60 hari', usd(x.high_60d_usd), `jarak ${pct(x.dist_from_60d_high_pct, 1)}`], ['Batas merah', '≥ ' + idText(r.red_threshold ?? '–')], ['RSI 1D', num(x.rsi_1d, 1)]],
  });
}

function prePumpCard(d) {
  const r = d.pre_pump_ignition_radar || {}, c = r.components || {}, x = r.context || {};
  return radarCard({
    title: `Pre-pump radar${r.regime ? ' · mode ' + r.regime : ''}`, radar: r,
    comps: [
      [c.vol_dry_up_25pts, 'Volume mengering', 25],
      [c.bbw_squeeze_25pts, 'BBW squeeze', 25],
      [c.spot_taker_cmf_absorb_20pts, 'Spot taker / CMF menyerap', 20],
      [c.macro_tailwind_no_crack_15pts, 'Makro mendukung, kredit tidak retak', 15],
      [c.deep_value_or_adr_15pts, 'Deep value atau alamat aktif naik', 15],
    ],
    missing: r.missing_for_hijau,
    extra: [['Return 7 hari / 14 hari', `${pct(x.ret_7d_pct, 1)} / ${pct(x.ret_14d_pct, 1)}`], ['Terhadap SMA50 1D', pct(x.vs_sma50_pct, 1)], ['BBW persentil 180 hari', x.bbw_180d_pct != null ? 'p' + num(x.bbw_180d_pct) : '–']],
  });
}

const PILLAR = { cpi_yield: 'CPI dan yield', structure: 'Struktur harga', flows: 'Arus dana', credit_mstr: 'Kredit dan MSTR', event_regime: 'Event dan rezim' };

function lowerLowCard(d) {
  const m = d.confluence_intelligence?.lower_low_risk_monitor;
  if (!m) return null;
  const p = m.pillars || {};
  const detail = {
    cpi_yield: x => `CPI inti ${pct(x.core_cpi_mom_pct, 2)} (${x.cpi_month || '–'}) · US10Y ${pctPlain(x.us_10y_pct, 2)} · DXY ${num(x.dxy, 1)}`,
    structure: x => `Harga ${usd(x.price_usd)} · harga realisasi ${usd(x.realized_price_usd)}`,
    flows: x => `${num(x.bearish_flags_0_4)}/4 tanda bearish · ETF 5 hari ${usdMillions(x.etf_5d_m)} · bursa 7 hari ${signed(x.ex_7d_btc, 0, ' BTC')}`,
    credit_mstr: x => `HY OAS ${pctPlain(x.hy_oas_pct, 2)} · VIX ${num(x.vix, 1)} · MSTR ${usd(x.mstr_usd, 1)} (${pct(x.mstr_5d_pct, 1)} 5 hari)`,
    event_regime: x => idText(x.next_event) || '–',
  };
  return card({
    title: 'Risiko lower-low',
    sub: 'Lima pilar yang menaikkan peluang harga membuat low baru',
    aside: chip(L.lowerLowTone(m.level), `${L.tidy(m.level)} · ${num(m.score_0_5)}/5`),
    body: [
      h('p', { class: 'verdict' }, `Perkiraan peluang low baru: ${idText(m.prob_band) || '–'}`),
      h('ul', { class: 'pillars' }, Object.entries(PILLAR).filter(([k]) => p[k]).map(([k, name]) => h('li', null,
        h('div', { class: 'pillar-head' }, h('span', null, name), chip(L.lightTone(p[k].status), L.lightLabel(p[k].status), { strong: false })),
        h('p', { class: 'pillar-detail' }, detail[k](p[k]))))),
    ],
  });
}

function chasingCard(d) {
  const m = d.confluence_intelligence?.chasing_bounce_monitor;
  if (!m) return null;
  const p = m.pillars || {}, t = m.trigger_levels_usd || {}, x = m.microstructure || {};
  return card({
    title: 'Chasing vs pantulan teknikal',
    sub: 'Empat syarat breakout sungguhan',
    aside: chip(L.statusTone(m.status), `${num(m.score_0_4)}/4`),
    body: [
      h('p', { class: 'verdict' }, L.chasingHeadline(m.status) || idText(m.label) || '–'),
      h('ul', { class: 'checks' },
        check(!!p.high_60d_break, `Tembus tertinggi 60 hari (${usd(t.high_60d)})`),
        check(!!p.mvrv_ge_1_00, `MVRV ≥ 1,00 (harga realisasi ${usd(t.realized_price)})`),
        check(!!p.above_1d_sma200, `Di atas SMA200 1D (${usd(t.sma200_1d)})`),
        check(!!p.supertrend_1d_up, `Supertrend 1D naik (garis ${usd(t.supertrend_1d)})`)),
      kv([
        ['Open interest OKX', x.okx_oi_usd_b != null ? `$${num(x.okx_oi_usd_b, 2)} miliar` : '–', `1 hari ${pct(x.okx_oi_1d_pct, 1)} · 3 hari ${pct(x.okx_oi_3d_pct, 1)}`],
        ['Spot net OKX', signed(x.okx_spot_net_btc, 0, ' BTC')],
        ['Volume vs rata-rata 20 hari', x.vol_ratio_20d != null ? num(x.vol_ratio_20d, 2) + '×' : '–'],
      ]),
    ],
  });
}

// Empirical Law #14 — Chronological Anatomy of True vs False Bear Cycle Bottoms (2010–2026).
function cycleBottomCard(d) {
  const st = computeCycleBottomStatus(d, microModel()?.data || null);
  const px = st.implied_prices_usd;
  const tone = st.score === 3 ? 'good' : st.score >= 1 ? 'warning' : 'neutral';
  const verdict = st.score === 3
    ? '3/3 Syarat Dasar Siklus Asli Terpenuhi: valuasi sudah di lantai proyeksi, ritel kapok buka Long, dan investor Amerika kembali rutin belanja (historis OOS PF 25,25).'
    : st.stage1_deep_value_ok
      ? `Valuasi sudah masuk zona cicil murah (MVRV ${num(st.mvrv, 3)} < 1,00), tetapi dasar siklus akhir belum terkunci penuh (${st.score}/3 syarat). Tetap cicil spot bertahap sesuai Buku 1 tanpa leverage.`
      : `Harga belum masuk lantai diskon akhir siklus (${st.score}/3 syarat). Jangan menebak pisau jatuh hanya karena funding sempat minus.`;

  return card({
    title: 'Anatomi dasar siklus bear sejati vs palsu (Hukum #14 · 2010–2026)',
    sub: 'Hukum kenaikan lantai MVRV (2011: 0,387 → 2015: 0,564 → 2018: 0,690 → 2022: 0,754 → Proyeksi 2026: 0,78–0,81) & urutan waktu jeroan pasca-low',
    aside: chip(tone, `${st.score}/3 tahap`),
    cls: 'wide',
    body: [
      h('p', { class: 'verdict' }, verdict),
      h('ul', { class: 'checks' },
        check(st.stage1_mvrv_floor_ok,
          `Tahap 1 — Lantai valuasi MVRV ≤ 0,81 & pematangan waktu ≥ 110 hari di bawah MVRV 1,00 (saat ini MVRV ${num(st.mvrv, 3)}${px ? ` · zona 0,78–0,81 setara ${usd(px.mvrv_0_78)} – ${usd(px.mvrv_0_81)}` : ''})`),
        check(st.stage2_retail_capitulated_ok,
          `Tahap 2 (H+1 s/d H+3 SESUDAH harga terendah) — Ritel trauma & berhenti buka Long: rasio L/S anjlok ≤ 1,20 (saat ini ${num(st.retail_ls, 2)}; sebelum bottom ritel selalu nekat tangkap pisau)`),
        check(st.stage3_us_coinbase_green_ok,
          `Tahap 3 (H+10 s/d H+13 SESUDAH harga terendah) — Investor AS kembali rutin belanja saat harga menyamping murah: rata-rata Coinbase 7 hari ≥ 0,0 bps (saat ini 7h ${signed(st.cb_prem_7d_bps, 1, ' bps')} · live ${signed(st.cb_prem_live_bps, 1, ' bps')})`)),
      px ? kv([
        ['Harga realisasi (MVRV 1,00 · cicil 45%)', usd(px.mvrv_1_00)],
        ['Beli ekstrem Buku 1 (MVRV 0,85 · cicil 60%)', usd(px.mvrv_0_85)],
        ['Zona lantai proyeksi Siklus 2026 (MVRV 0,78 – 0,81)', `${usd(px.mvrv_0_78)} – ${usd(px.mvrv_0_81)}`, `titik tengah 0,80x = ${usd(px.mvrv_0_80)}`],
        ['Batas panik maksimal setara FTX 2022 (MVRV 0,75)', usd(px.mvrv_0_75), '4/4 siklus selalu sideways 2,5–9 bulan di dasar'],
        ['Peringatan Mitos #12 (Funding Minus)', '85% (17/20) adalah bottom palsu', 'funding 7h < 0% selalu menyala 27–313 hari terlalu cepat'],
      ]) : null,
    ],
  });
}

function flowCard(d) {
  const ci = d.confluence_intelligence || {}, wf = ci.whale_flow_monitor || {}, etf = ci.us_spot_etf_flow || {};
  const sp = ci.onchain_supply_pl || {}, fng = ci.fear_and_greed || {};
  return card({
    title: 'Arus dana dan sentimen',
    sub: 'Whale flow, ETF spot AS, on-chain',
    aside: chip(L.statusTone(wf.status), L.statusLabel(wf.status)),
    body: [
      h('p', { class: 'verdict' }, L.whaleHeadline(wf.status) || idText(wf.label) || '–'),
      kv([
        ['Cadangan bursa 7 / 14 / 30 hari', `${signed(wf.ex_chg_7d_btc, 0)} / ${signed(wf.ex_chg_14d_btc, 0)} / ${signed(wf.ex_chg_30d_btc, 0)} BTC`],
        ['Premium Coinbase', signed(wf.cb_prem_live_bps ?? wf.cb_prem_1d_bps, 1, ' bps'), `rata-rata 7 hari ${signed(wf.cb_prem_7d_bps, 1, ' bps')}`],
        ['ETF spot AS', L.etfHeadline(etf.status) || idText(etf.label) || '–', etf.ok ? `1 hari ${usdMillions(etf.latest_total_m)} · 5 hari ${usdMillions(etf.sum_5d_m)} · beruntun ${signed(etf.streak_days, 0, ' hari')}` : null],
        ['Supply untung / rugi', `${pctPlain(sp.supply_in_profit_pct)} / ${pctPlain(sp.supply_in_loss_pct)}`],
        ['Fear & Greed', num(fng.value), fng.ok ? L.fearGreed(fng.classification) : null],
        ['Sentimen gabungan', `${num(ci.composite_sentiment_0_100, 1)} / 100`],
        ['Risiko short squeeze', L.word(ci.short_squeeze_risk)],
      ]),
    ],
  });
}

function macroCard(d) {
  const m = d.macro_liquidity_trinity || {}, g = m.g3_global_cb_liquidity || {}, mc = d.confluence_intelligence?.macro_credit_stress || {};
  return card({
    title: 'Makro dan likuiditas',
    sub: 'Trinity likuiditas, bank sentral G3, tekanan kredit',
    aside: chip(L.statusTone(mc.status), L.statusLabel(mc.status)),
    body: [
      h('p', { class: 'verdict' }, L.macroHeadline(mc) || idText(mc.label) || '–'),
      kv([
        ['Skor trinity', m.trinity_score_0_100 != null ? `${num(m.trinity_score_0_100, 1)} / 100` : '–', m.regime ? L.word(m.regime) : null],
        ['Likuiditas bersih Fed', m.fed_net_liquidity_usd_b != null ? `$${num(m.fed_net_liquidity_usd_b, 0)} miliar` : '–', `60 hari ${pct(m.fed_net_liquidity_60d_pct, 2)}`],
        ['Yield US 2 tahun', pctPlain(m.us_2y_yield_pct, 2), m.us_2y_60d_chg_bps != null ? `60 hari ${signed(m.us_2y_60d_chg_bps, 0, ' bps')}` : null],
        ['DXY', num(m.dxy_level, 2)],
        ['Neraca G3 (Fed + ECB + BoJ)', g.g3_total_usd_b != null ? `$${num(g.g3_total_usd_b, 0)} miliar` : '–', g.g3_forward_season_45_60d ? L.word(g.g3_forward_season_45_60d) + ' 45–60 hari ke depan' : null],
        ['VIX', num(mc.vix, 1), mc.vix_20d_pct != null ? `20 hari ${pct(mc.vix_20d_pct, 1)}` : null],
        ['HY OAS', pctPlain(mc.hy_oas_pct, 2), mc.hy_oas_20d_bps != null ? `20 hari ${signed(mc.hy_oas_20d_bps, 0, ' bps')}` : null],
        ['Nasdaq di bawah SMA50 / SMA200', `${yn(mc.ndx_below_sma50)} / ${yn(mc.ndx_below_sma200)}`],
      ]),
    ],
  });
}

function optionsCard(d) {
  const o = d.options_and_smart_money_radar || {}, px = d.paxg_safe_haven || {}, exp = o.deribit_major_expiry || null;
  return card({
    title: 'Opsi dan smart money',
    sub: 'Deribit Active-Band Max Pain, funding OKX, fase Wyckoff',
    aside: chip('neutral', L.smartMoneyPhase(o.smart_money_phase)),
    body: [
      kv([
        ['DVOL (volatilitas tersirat)', pctPlain(o.deribit_dvol_iv_pct, 1), `nyata 30 hari ${pctPlain(o.btc_rv30_pct, 1)} · selisih ${signed(o.iv_minus_rv_fear_pts, 1, ' poin')}`],
        ['Skew put − call OTM', signed(o.deribit_otm_put_minus_call_skew_pts, 1, ' poin'), L.word(o.deribit_skew_regime)],
        ['Rasio OI put / call', num(o.deribit_put_call_oi, 2)],
        exp ? [`Expiry utama (${exp.expiry_code})`, usd(exp.active_band_max_pain_usd), `${L.expiryTier(exp.tier)} · sisa ${num(exp.hours_to_expiry, 1)}j${exp.pin_window_36h_active ? ' · Gamma-Pin 36j AKTIF' : ''}`] : null,
        exp ? ['Put Wall / Call Wall utama', `${usd(exp.put_wall_below_usd)} / ${usd(exp.call_wall_above_usd)}`, exp.full_max_pain_usd ? `full-chain ${usd(exp.full_max_pain_usd)}` : null] : null,
        ['Funding OKX 8 jam', pct(o.okx_funding_latest_8h_pct, 4), `setahun ${pct(o.okx_funding_latest_8h_ann_pct, 1)}`],
        ['Funding kotor 14 hari (setahun)', pct(o.okx_funding_14d_gross_pct, 2)],
        ['Long/short ritel OKX', num(o.okx_retail_ls_ratio, 2), o.okx_retail_ls_180d_pct != null ? `persentil 180 hari p${num(o.okx_retail_ls_180d_pct)}` : null],
        ['Skor smart money', o.smart_money_score_0_100 != null ? `${num(o.smart_money_score_0_100)} / 100` : '–'],
        ['Pertumbuhan stablecoin 30 hari', pct(o.stablecoin_30d_growth_pct, 2)],
        px.ok ? ['Emas PAXG', usd(px.price_usd), px.uptrend ? 'tren naik' : 'bukan tren naik'] : null,
      ]),
    ],
  });
}

function triggersCard(d) {
  const t = d.next_action_triggers_usd || {}, price = d.book_2_trade_v2?.price;
  const rows = Object.entries(t).filter(([k, v]) => k.endsWith('_usd') && v > 0).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => [L.triggerLabel(k), usd(v), price > 0 ? pct(((v / price) - 1) * 100, 1) : '–']);
  return card({
    title: 'Level pemicu aksi berikutnya',
    sub: `Jarak dihitung dari close 4H terakhir ${usd(price)}`,
    body: [rows.length ? table([{ label: 'Pemicu' }, { label: 'Harga', num: true }, { label: 'Jarak', num: true }], rows) : empty('Belum ada pemicu.')],
  });
}

function journalCard() {
  const rows = (state.snap?.journal || []).slice().reverse();
  if (!rows.length) return card({ title: 'Jurnal paper', body: [empty('Jurnal belum tersedia.')] });
  return card({
    title: 'Jurnal paper (L9)',
    sub: `${rows.length} bar 4H terakhir yang tercatat, terbaru di atas`,
    body: [table(
      [{ label: 'Bar (WIB)' }, { label: 'Harga', num: true }, { label: 'Bear', num: true }, { label: 'Lampu' }, { label: 'Rezim invest' }, { label: 'Invest', num: true }, { label: 'Trade', num: true }, { label: 'Sinyal berubah' }],
      rows.map(r => [wibShort(r.bar_close_utc), usd(r.btc_price), num(r.bear_score), L.lightLabel(r.bear_light), L.investRegimeShort(r.invest_regime), pctPlain(r.invest_btc_pct, 0), pctPlain(r.trade_btc_pct, 0), r.signal_change ? 'Ya' : 'Tidak']),
      { minWidth: 760, dense: true })],
  });
}
