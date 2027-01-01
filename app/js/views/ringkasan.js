// Screen 1 — Ringkasan: price, engine verdicts, live microstructure & trap radars, cycle bottom check, key numbers and level map.
import { h } from '../dom.js';
import { card, chip, kv, table, tile, check, empty } from '../ui.js';
import { mountChart, sparkline } from '../charts.js';
import { usd, pct, num, signed, usdMillions, wibDateTime, wibTime, wibShort, dateId, ago } from '../format.js';
import * as L from '../labels.js';
import { state, htfModel, ltfModel, scalpModel, radarsModel, microModel, priceNow } from '../store.js';

export function viewRingkasan() {
  const htf = htfModel(), ltf = ltfModel(), scalp = scalpModel(), radars = radarsModel(), micro = microModel();
  return [
    h('div', { class: 'page-head' }, h('h1', null, 'Ringkasan pasar BTC'),
      h('p', { class: 'sub' }, 'Harga bergerak langsung. Jeroan (Coinbase, SpotΔ vs PerpΔ, ΔOI & tembok orderbook) diperbarui otomatis tiap 2 menit, Scalp tiap 15m, LTF tiap 30m, & snapshot 20 radar penuh tiap jam.')),
    h('div', { class: 'row' }, heroCard(ltf)),
    h('div', { class: 'row' }, htfVerdict(htf), ltfVerdict(ltf), scalpVerdict(scalp)),
    h('div', { class: 'row' }, jeroanRadarCard(radars, micro), cycleBottomSummaryCard(htf, micro)),
    htf ? tiles(htf.data) : null,
    h('div', { class: 'row' }, levelsCard(htf, ltf, radars)),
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
  const ch4 = d.chop_diagnostic_hud?.htf_4h_7d_range;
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
        ch4 ? ['Arah 48j (Rentang 7h)', `Atas ${pct(ch4.d1_prob_break_up_pct, 0, { sign: false })} · Bawah ${pct(ch4.d1_prob_break_dn_pct, 0, { sign: false })}`, `tetap di dalam ${pct(ch4.d1_prob_stay_inside_pct, 0, { sign: false })}`] : ['Sinyal entry LTF', 'Tidak ada', 'diblokir permanen'],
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

// High-signal summary of the 20 microstructure, trap, swing-microscope & high-bounce radars from btc_ltf_alert.mjs (v1.29).
function jeroanRadarCard(radars, micro) {
  if (!radars && !micro) {
    return card({
      title: 'Radar jeroan & jebakan pasar (v1.29)',
      sub: 'Arus investor AS, sebaran funding 9 bursa, trader nyangkut, mikroskop swing & roket pantulan 15m/30m',
      cls: 'wide',
      body: [empty('Data radar jeroan mikrostruktur sedang dimuat dari snapshot server…')],
    });
  }
  const r = radars?.data || {}, m = micro?.data || {};
  const fb = r.funding_breadth_radar || m.funding_breadth || {};
  const srg = r.short_reload_guard || {}, ts = r.trapped_late_shorts || {}, tl = r.trapped_late_longs || {};
  const mt = r.bear_m_top_rollover || {}, bw = r.bear_pump_bart_watch || {}, wo = r.weekly_open_fakeout || {};
  const rp = r.bear_range_high_purge || {}, sc = r.retail_short_capitulation || {};
  const fbs = r.failed_breakdown_squeeze || {}, sm = r.swing_microscope || {}, hbr = r.high_bounce_rocket_radar || {};
  const w2 = r.intra_range_w2_sweep || {}, sbr = r.spot_buying_return || {};
  const lw = r.long_washout || {}, sw = r.short_washout || {}, sr = r.support_resistance || {};
  const bt = r.bottoming_process || {};

  let badge = ['info', 'Pantau tenang'];
  let headline = 'Belum ada jebakan likuidasi ekstrem di jam terakhir. Pantau arus investor Amerika (Coinbase) dan sebaran funding sebelum buka posisi.';
  if (hbr.triggered && hbr.tier === 'HIGH_BOUNCE_ROCKET_IGNITION') {
    badge = ['critical', `Roket Pantulan ${hbr.trigger_tf}!`];
    headline = `Bensin Short + Api Tunai menyala (${hbr.trigger_tf} > EMA20, Spot 3j +${num(hbr.spot_share_3h_pct, 1)}% vol, CB ${signed(hbr.cb_prem_bps, 1, ' bps')}) — amankan profit Short! Lapis 1 ${usd(hbr.lapis1_usd)} · Lapis 2 Domino ${usd(hbr.lapis2_domino_usd)}.`;
  } else if (hbr.triggered && hbr.tier === 'HOLLOW_DEAD_CAT_TRAP_LONGS') {
    badge = ['good', `Dead-Cat ${hbr.trigger_tf} (Tahan Short)`];
    headline = `Pantulan +${num(hbr.bounce_from_low_pct, 1)}% dari ${usd(hbr.low_12h_usd)} berbalik merah: Trapped Longs masuk tapi Spot 3j (${signed(hbr.spot_share_3h_pct, 1, '% vol')}) & AS (${signed(hbr.cb_prem_bps, 1, ' bps')}) jualan — aman tahan Short ke Lapis 1 ${usd(hbr.lapis1_usd)} / Lapis 2 ${usd(hbr.lapis2_domino_usd)}.`;
  } else if (sm.bear_early_exit_alarm?.triggered) {
    const ex = sm.bear_early_exit_alarm;
    const forLong = ex.protect_side === 'PROTECT_SWING_LONG';
    badge = ['critical', `Alarm Exit ${ex.trigger_tf}!`];
    headline = `${ex.reason_label} @ ${usd(ex.trigger_close_usd)} — segera kunci mayoritas untung ${forLong ? 'Swing Long' : 'Swing Short'} Bear sebelum berbalik ke Lapis 1 ${usd(ex.lapis1_retrace_usd)} / Lapis 2 ${usd(ex.lapis2_retrace_usd)}!`;
  } else if (sm.sniper_macro_long?.triggered) {
    const sn = sm.sniper_macro_long;
    badge = ['good', `Sniper ${sn.trigger_tf} Swing Long!`];
    headline = `Zona diskon 21H (${pct(sn.low_dd_21d_pct, 1)}) & kapitulasi 5H aktif + Higher-Low ${sn.trigger_tf} direbut di ${usd(sn.entry_usd)} — SL ${usd(sn.stop_loss_usd)}, Lapis 1 ${usd(sn.lapis1_usd)}, Lapis 2 ${usd(sn.lapis2_usd)}.`;
  } else if (fbs.triggered || (fbs.active && fbs.spot_4h_buying)) {
    badge = ['good', 'Bear-Trap 4H aktif!'];
    headline = `Lantai ${usd(fbs.broken_support_usd)} gagal jebol & direbut naik oleh pembeli Spot (+${num(fbs.spot_delta_4h_btc)} BTC) — tutup semua Short bawah! Magnet Lapis 1 di ${usd(fbs.lapis1_peak1_usd)}${fbs.chain_sweep_high_prob ? ` & 87,5% lanjut Chain-Sweep Lapis 2 atap ${usd(fbs.lapis2_range_high_25d_usd)}` : ` (Lapis 2 ${usd(fbs.lapis2_range_high_25d_usd)})`}.`;
  } else if (sm.early_1h_bear_trap?.triggered) {
    const eb = sm.early_1h_bear_trap;
    badge = ['good', '1H Bear-Trap Dini!'];
    headline = `Deteksi dini 1H (+1–3j sebelum 4H tutup): lantai ${usd(eb.broken_support_usd)} direbut Close 1H ${usd(eb.entry_1h_usd)} + SpotΔ +${num(eb.spot_delta_1h_btc)} BTC — tutup Short bawah!`;
  } else if (fb.triggered) {
    badge = ['good', 'Squeeze penularan aktif'];
    headline = `Mayoritas bursa (${num(fb.neg_count)}/${num(fb.venue_count)}) kompak taruhan turun & investor AS mulai beli — segera tutup posisi Short!`;
  } else if (rp.triggered) {
    badge = ['critical', 'Sapu atap range bear!'];
    headline = `Atap ${num(rp.range_age_days)} hari (${usd(rp.range_high_usd)}) sudah disapu ke ${usd(rp.sweep_high_usd)} & tutup 4H merah disertai jualan Spot — target Lapis 1 di ${usd(rp.lapis1_fib050_usd)}–${usd(rp.lapis1_fib0618_usd)} (SL ${usd(rp.stop_loss_usd)}).`;
  } else if (ts.triggered) {
    badge = ['warning', 'Late shorts terjebak'];
    headline = `Banyak shorters telat terjebak di bawah ${usd(ts.trapped_short_vwap_usd)} — dalam sejarah 90,9% disapu naik ke ${usd(ts.immediate_liq_pocket_usd)} dulu.`;
  } else if (tl.triggered) {
    badge = ['critical', 'Late longs terjebak'];
    headline = `Pembeli pucuk nyangkut di atas ${usd(tl.trapped_long_vwap_usd)} sementara AS jualan — rawan dibilas turun ke ${usd(tl.immediate_liq_pocket_usd)}.`;
  } else if (mt.active && mt.tier === 'CONFIRMED_CASCADE_4H_ST_BROKEN') {
    badge = ['critical', 'M-Top + 4H ST jebol'];
    headline = `Pucuk huruf M & garis penahan 4H ST (${usd(mt.st4_bifurcation_line_usd)}) sudah jebol disertai jualan AS — rawan lanjut turun ke ${usd(mt.target_minus4_usd)}.`;
  } else if (sm.intra_4h_st_shield?.active) {
    badge = ['warning', 'Tusukan 4H ST (tunggu 4H)'];
    headline = `Harga menusuk tipis di bawah 4H ST (${usd(sm.intra_4h_st_shield.st4_line_usd)}) tapi candle 4H belum tutup — tahan Short tembusan 15m/1H karena 49,4% mental +2% duluan!`;
  } else if (mt.active && mt.tier === 'AT_4H_ST_BIFURCATION_NO_LATE_SHORT') {
    badge = ['warning', 'Dekat lantai 4H ST'];
    headline = `Harga dekat garis penentu 4H ST (${usd(mt.st4_bifurcation_line_usd)}) — jangan telat kejar Short di bawah (bila 4H ST bertahan, 100% memantul balik).`;
  } else if (mt.active && mt.tier !== 'BLOCKED_US_COINBASE_BUYING' && mt.tier !== 'INVALIDATED_BY_BEAR_TRAP_RECLAIM') {
    badge = ['serious', 'Pola M-Top 4H aktif'];
    headline = `Pola pucuk huruf M (${usd(mt.peak1_usd)} → ${usd(mt.peak2_lower_high_usd)}) jebol leher ${usd(mt.neckline_usd)}; pantau garis 4H ST ${usd(mt.st4_bifurcation_line_usd)}.`;
  } else if (sc.capitulated) {
    badge = ['critical', 'Shorter ritel kapok!'];
    headline = `Ritel shorter sudah resmi kapok di pucuk (${idText(sc.venue_summary)}) — Syarat #4 selesai, tinggal pantau paus Spot jualan & jebol leher ${usd(sc.top_box_neck_usd)}!`;
  } else if (rp.active && rp.tier === 'WATCH_RANGE_HIGH_SWEEP_WAIT_CONFIRM') {
    badge = ['serious', 'Menyapu atap range bear'];
    headline = `Harga sedang menyapu atap ${num(rp.range_age_days)} hari (${usd(rp.range_high_usd)} → ${usd(rp.sweep_high_usd)}) — jangan FOMO beli pucuk, tunggu 4H merah + Spot jualan + ritel kapok Short!`;
  } else if (srg.stage === 'SHORT_RELOAD_SQUEEZE_ACTIVE' || sc.stage === 'RETAIL_STILL_ADDING_SHORTS') {
    badge = ['warning', 'Perisai squeeze aktif'];
    headline = sc.stage === 'RETAIL_STILL_ADDING_SHORTS'
      ? `Ritel masih terus menambah Short di pucuk (${idText(sc.venue_summary)}) — tahan Short dini karena 74,4% mengocok/menyapu tipis sekali lagi (~${usd(sc.upside_lapis1_usd)}) sebelum turun.`
      : `Shorters baru terus menumpuk saat harga naik — tahan Short terlalu dini, rawan sapuan tambahan ke sekitar ${usd(srg.median_squeeze_target_usd)}.`;
  } else if (srg.stage === 'POST_SQUEEZE_SHORTS_FLUSHED_FADE') {
    badge = ['critical', 'Bensin squeeze habis'];
    headline = `Shorters sudah habis tersapu & investor AS tetap menolak — tenaga naik habis, rawan berbalik turun ke ${usd(srg.target_reversion_usd)}.`;
  } else if (bw.active) {
    const bm = L.bartMeta(bw.stage);
    badge = [bm.tone, 'Pola Bart aktif'];
    headline = `${bm.label} — zona pangkal pra-pump berada di ${usd(bw.origin_low_usd)} – ${usd(bw.retest_zone_top_usd)}.`;
  } else if (sbr.triggered) {
    badge = ['good', 'Pembeli spot masuk'];
    headline = `Pembeli uang tunai (Spot) masuk kuat (${signed(sbr.spot_delta_1h_btc, 0, ' BTC')}/1j) disertai dukungan investor AS.`;
  }

  const cbBps = m.cb_prem_bps ?? sbr.cb_prem_live_bps ?? null;
  const cbChip = cbBps == null ? chip('neutral', 'Tidak tersedia', { strong: false })
    : cbBps >= 1.0 ? chip('good', `AS beli ${signed(cbBps, 1, ' bps')}`, { strong: false })
    : cbBps <= -3.0 ? chip('critical', `AS jual ${signed(cbBps, 1, ' bps')}`, { strong: false })
    : chip('neutral', `AS netral ${signed(cbBps, 1, ' bps')}`, { strong: false });

  const fbTier = fb.tier || (fb.is_broad_neg_contagion ? 'CONTAGION_BUILDING_WAIT_SPOT' : fb.is_split_neg_minority ? 'SPLIT_FUNDING_BEAR_DOWNSIDE_WHIPSAW' : 'NEUTRAL');
  const fbMeta = L.fundingBreadthMeta(fbTier);

  const trapParts = [];
  if (hbr.triggered) trapParts.push(`${L.highBounceRocketMeta(hbr.tier).label} (Lapis 1 ${usd(hbr.lapis1_usd)} → Lapis 2 ${usd(hbr.lapis2_domino_usd)})`);
  if (sc.active) trapParts.push(`${L.shortCapMeta(sc.stage).label}${sc.venue_summary ? ` (${idText(sc.venue_summary)})` : ''}`);
  if (srg.active) trapParts.push(L.shortReloadMeta(srg.stage).label);
  if (ts.active) trapParts.push(`Shorts nyangkut (VWAP ${usd(ts.trapped_short_vwap_usd)} → sapu ${usd(ts.immediate_liq_pocket_usd)})`);
  if (tl.active) trapParts.push(`Longs nyangkut (VWAP ${usd(tl.trapped_long_vwap_usd)} → bilas ${usd(tl.immediate_liq_pocket_usd)})`);
  const trapTone = (hbr.tier === 'HIGH_BOUNCE_ROCKET_IGNITION' || tl.triggered || sc.capitulated || srg.stage === 'POST_SQUEEZE_SHORTS_FLUSHED_FADE') ? 'critical'
    : (hbr.active || ts.triggered || sc.active || srg.active || ts.active || tl.active) ? 'warning' : 'good';

  const structParts = [];
  if (sm.active) structParts.push(L.swingMicroscopeMeta(sm.tier).label);
  if (fbs.active) structParts.push(`${L.failedBreakMeta(fbs.tier).label} (Lapis 1 ${usd(fbs.lapis1_peak1_usd)} → Lapis 2 ${usd(fbs.lapis2_range_high_25d_usd)})`);
  if (rp.active) structParts.push(`${L.rangePurgeMeta(rp.tier).label} (atap ${usd(rp.range_high_usd)} → Lapis 1 ${usd(rp.lapis1_fib050_usd)}–${usd(rp.lapis1_fib0618_usd)})`);
  if (mt.active) structParts.push(`${L.mTopMeta(mt.tier).label} (4H ST ${usd(mt.st4_bifurcation_line_usd)}, SL Pucuk 1 ${usd(mt.stop_loss_peak1_usd)})`);
  if (bw.active) structParts.push(`${L.bartMeta(bw.stage).label} (pangkal ${usd(bw.origin_low_usd)})`);
  if (wo.active) structParts.push(`Weekly Open ${usd(wo.weekly_open_usd)} (${wo.triggered ? 'sinyal balik ke WO aktif' : L.tidy(wo.tier)})`);
  if (w2.triggered) structParts.push(`Wave-2 Sweep aktif (TP ${usd(w2.take_profit_usd)}, SL ${usd(w2.stop_loss_usd)})`);
  const structTone = sm.bear_early_exit_alarm?.triggered ? 'critical' : (sm.sniper_macro_long?.triggered || sm.early_1h_bear_trap?.triggered || fbs.spot_4h_buying) ? 'good' : rp.triggered ? 'critical' : mt.active ? L.mTopMeta(mt.tier).tone : rp.active ? L.rangePurgeMeta(rp.tier).tone : bw.active ? L.bartMeta(bw.stage).tone : w2.triggered ? 'good' : 'neutral';

  const fl = r.intraday_flow || {}, ow = r.orderbook_walls || null;
  const oi1Meta = L.oiRegimeMeta(fl.oi_regime_1h);
  const hasLiveOi = fl.oi_regime_live_1h && fl.oi_regime_live_1h !== 'UNAVAILABLE';
  const oiLiveMeta = hasLiveOi ? L.oiRegimeMeta(fl.oi_regime_live_1h) : null;
  const oiHeadChip = hasLiveOi && fl.oi_regime_live_1h !== 'FLAT_BALANCED'
    ? chip(oiLiveMeta.tone, `Jam ini: ${oiLiveMeta.label}`, { strong: false })
    : chip(oi1Meta.tone, oi1Meta.label, { strong: false });
  const drvMeta = L.flowDriverMeta(fl.flow_driver_1h);
  const pocketParts = [];
  if (ow?.downside_air_pocket) {
    const p = ow.downside_air_pocket;
    pocketParts.push(`Ruang kosong bawah ${usd(p.from_usd)} → ${usd(p.to_usd)} (tipis ${usd(p.gap_usd)})`);
  }
  if (ow?.upside_air_pocket) {
    const p = ow.upside_air_pocket;
    pocketParts.push(`Ruang kosong atas ${usd(p.from_usd)} → ${usd(p.to_usd)} (tipis ${usd(p.gap_usd)})`);
  }

  const atStamp = radars?.at_utc || micro?.at_utc;
  const liveMs = radars?.live_at_ms || micro?.live_at_ms || null;
  const microBusy = state.microLiveStatus === 'loading';
  const subTxt = liveMs
    ? `Jeroan langsung tiap 2 mnt (${wibTime(liveMs)})${atStamp ? ` · snapshot 20 radar ${wibDateTime(atStamp)}` : ''}`
    : (atStamp ? `Snapshot mikrostruktur ${wibDateTime(atStamp)} (${ago(atStamp)})` : '20 radar orderflow kausal 15m / 30m / 1H / 2H / 4H / 8H / 12H');

  const spotLiveVal = fl.spot_delta_live_1h_btc ?? m.binance_spot_delta_live_1h_btc;
  const oiParts = [];
  if (fl.oi_live_1h_chg_pct != null) {
    oiParts.push(`Jam berjalan (${fl.oi_source || 'Perp'}): harga ${pct(fl.price_live_1h_chg_pct, 2)} · ΔOI ${signed(fl.oi_live_1h_chg_btc, 0, ' BTC')} (${pct(fl.oi_live_1h_chg_pct, 2)} → ${oiLiveMeta?.label || '–'})`);
  }
  if (fl.oi_1h_chg_pct != null) {
    oiParts.push(`Tutup 1j ${signed(fl.oi_1h_chg_btc, 0, ' BTC')} (${pct(fl.oi_1h_chg_pct, 2)} → ${oi1Meta.label})`);
  }
  if (fl.oi_4h_chg_pct != null) {
    oiParts.push(`4j ${signed(fl.oi_4h_chg_btc, 0, ' BTC')} (${pct(fl.oi_4h_chg_pct, 2)} → ${L.oiRegimeMeta(fl.oi_regime_4h).label})`);
  }
  if (fl.okx_oi_6h_chg_pct != null) {
    oiParts.push(`OKX OI 6j ${pct(fl.okx_oi_6h_chg_pct, 2)}`);
  }

  return card({
    title: 'Radar jeroan & jebakan pasar (v1.29)',
    sub: subTxt,
    aside: chip(badge[0], badge[1]),
    cls: 'wide',
    body: [
      h('p', { class: 'verdict' }, headline),
      h('ul', { class: 'pillars' },
        h('li', null,
          h('div', { class: 'pillar-head' }, h('span', null, '1. Investor AS (Coinbase) & adu Tunai (Spot) vs Utang (Perp)'), cbChip),
          h('p', { class: 'pillar-detail' },
            `Selisih AS ${signed(m.cb_prem_usd, 0, ' USD')} · pulih 24j ${signed(m.cb_prem_improve24h_bps, 1, ' bps')} · SpotΔ 1j ${signed(fl.spot_delta_1h_btc ?? m.binance_spot_delta_1h_btc, 0, ' BTC')}${spotLiveVal != null ? ` (berjalan ${signed(spotLiveVal, 0, ' BTC')})` : ''}${fl.perp_delta_1h_btc != null ? ` vs PerpΔ 1j ${signed(fl.perp_delta_1h_btc, 0, ' BTC')}${fl.perp_delta_live_1h_btc != null ? ` (berjalan ${signed(fl.perp_delta_live_1h_btc, 0, ' BTC')})` : ''} (${drvMeta.label})` : ''}.`)),
        h('li', null,
          h('div', { class: 'pillar-head' }, h('span', null, '2. Diagnosa kontrak OI (Jam berjalan · 1j · 4j: Short Covering vs Long Baru)'), oiHeadChip),
          h('p', { class: 'pillar-detail' },
            oiParts.length
              ? oiParts.join(' · ') + '.'
              : (m.okx_oi_6h_chg_pct != null ? `OKX OI 6j ${pct(m.okx_oi_6h_chg_pct, 2)} · 24j ${pct(m.okx_oi_24h_chg_pct, 1)}.` : 'Menunggu pembacaan perubahan OI per jam.'))),
        h('li', null,
          h('div', { class: 'pillar-head' }, h('span', null, '3. Sebaran funding 9 bursa (cek jebakan Split Funding)'), chip(fbMeta.tone, fbMeta.label, { strong: false })),
          h('p', { class: 'pillar-detail' },
            fb.venue_count
              ? `Negatif di ${num(fb.neg_count)} dari ${num(fb.venue_count)} bursa · median ${signed(fb.median_funding_8h_pct ?? fb.median_pct, 4, '%')} / 8j${fb.negative_venues?.length ? ` (bursa minus: ${fb.negative_venues.join(', ')})` : ''}. Ingat: baru 1–2 bursa minus bukanlah sinyal squeeze.`
              : 'Menunggu pembacaan sebaran funding multi-bursa.')),
        h('li', null,
          h('div', { class: 'pillar-head' }, h('span', null, '4. Perisai squeeze, shorter kapok 1H, & posisi trader yang nyangkut'), chip(trapTone, trapParts.length ? `${num(trapParts.length)} radar menyala` : 'Bersih / aman', { strong: false })),
          h('p', { class: 'pillar-detail' }, trapParts.length ? trapParts.join(' · ') : 'Tidak ada penumpukan shorters baru maupun posisi Long/Short pucuk-lantai yang terjebak saat ini.')),
        h('li', null,
          h('div', { class: 'pillar-head' }, h('span', null, '5. Pola pucuk/dasar musim turun (Sapu Atap Range, M-Top 4H, Bart 17/17)'), chip(structTone, structParts.length ? 'Aktif dipantau' : 'Tidak aktif', { strong: false })),
          h('p', { class: 'pillar-detail' }, structParts.length ? structParts.join(' · ') : 'Tidak ada sapuan atap range, pola pucuk huruf M 4H, pola Bart, atau pantulan Weekly Open yang sedang menyala.')),
        h('li', null,
          h('div', { class: 'pillar-head' },
            h('span', null, '6. Cuci utang, tembok antrean orderbook (BTC) & ruang kosong'),
            chip(L.swingStageMeta(bt.stage).tone, bt.swing_engine_mode === 'BEAR_SWING_MODE' ? 'Mode Bear Swing' : 'Mode Bull Swing', { strong: false })),
          h('p', { class: 'pillar-detail' },
            `Cuci Long ${num(lw.score ?? 0)}/6 · Cuci Short ${num(sw.score ?? 0)}/6${ow ? ` · Tebal 6 lantai Bid ${num(ow.bid_top6_total_btc, 0)} BTC vs 6 atap Ask ${num(ow.ask_top6_total_btc, 0)} BTC` : (sr.s1_label ? ` · Lantai ${sr.s1_label} · Atap ${sr.r1_label || '–'}` : '')}${pocketParts.length ? ' · ' + pocketParts.join(' · ') : ''}.`)),
        r.positioning_ls ? (() => {
          const pos = r.positioning_ls, reg = L.lsRegimeMeta(pos.regime);
          return h('li', null,
            h('div', { class: 'pillar-head' },
              h('span', null, '7. Adu posisi Ritel (Akun) vs Paus / Whale (Ukuran Posisi · 6 bursa)'),
              chip(reg.tone, reg.label, { strong: false })),
            h('p', { class: 'pillar-detail' },
              `Median Ritel ${pos.retail_median_ls != null ? `${num(pos.retail_median_ls, 2)}× (${num(pos.retail_count)} bursa, ${num(pos.retail_long_pct, 0)}% akun Long)` : '–'} vs Ukuran Posisi Paus ${pos.whale_pos_median_ls != null ? `${num(pos.whale_pos_median_ls, 2)}× (${num(pos.whale_pos_count)} bursa)` : '–'}${pos.whale_short_venues?.length ? ` · Paus Net Short (< 1,00×) di ${pos.whale_short_venues.join(', ')}` : ''}.`),
          );
        })() : null),
      h('div', { class: 'actions', style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
        h('button', {
          type: 'button',
          class: 'btn',
          style: { minHeight: '30px', fontSize: '12px' },
          disabled: microBusy,
          onClick: () => document.dispatchEvent(new CustomEvent('app:refresh-micro')),
        }, microBusy ? 'Memperbarui jeroan…' : 'Perbarui jeroan sekarang'),
        h('a', { class: 'more', href: '#/derivatif' }, 'Tabel L/S Ritel vs Paus 6 bursa'),
        h('a', { class: 'more', href: '#/ltf' }, 'Tabel tembok BTC & 20 radar di Engine LTF')),
    ],
  });
}

// Compact 3-Stage True vs False Bear Cycle Bottom checklist (Empirical Law #14, 2010–2026).
function cycleBottomSummaryCard(htf, micro) {
  if (!htf) {
    return card({
      title: 'Cek dasar siklus bear (Hukum #14)',
      sub: '3 syarat urutan waktu dasar siklus asli vs palsu',
      body: [empty('Menunggu data valuasi MVRV & arus harian dari Engine HTF…')],
    });
  }
  const d = htf.data, b1 = d.book_1_invest_v2 || {}, o = d.options_and_smart_money_radar || {};
  const wf = d.confluence_intelligence?.whale_flow_monitor || {};
  const mvrv = b1.mvrv, realPx = b1.realized_price_usd;
  const ls = o.okx_retail_ls_ratio ?? micro?.data?.okx_ls_1h ?? null;
  const cb7d = wf.cb_prem_7d_bps ?? null;
  const cbLive = micro?.data?.cb_prem_bps ?? wf.cb_prem_live_bps ?? wf.cb_prem_1d_bps ?? null;

  const s1Ok = typeof mvrv === 'number' && mvrv <= 0.81;
  const s2Ok = typeof ls === 'number' && ls <= 1.20;
  const s3Ok = typeof cb7d === 'number' && cb7d >= 0.0;
  const done = [s1Ok, s2Ok, s3Ok].filter(Boolean).length;
  const tone = done === 3 ? 'good' : done >= 1 ? 'warning' : 'neutral';

  const floorLo = realPx > 0 ? Math.round(realPx * 0.78) : null;
  const floorHi = realPx > 0 ? Math.round(realPx * 0.81) : null;
  const floorFtx = realPx > 0 ? Math.round(realPx * 0.75) : null;

  return card({
    title: 'Cek dasar siklus bear (Hukum #14)',
    sub: 'Urutan 3 tanda dasar siklus asli (2010–2026) — jangan tertipu funding minus dini',
    aside: chip(tone, `${done}/3 syarat`),
    body: [
      h('p', { class: 'verdict' },
        done === 3
          ? 'Ketiga tanda dasar siklus asli sudah lengkap (valuasi murah, ritel kapok, & AS kembali rutin beli).'
          : 'Dasar siklus asli belum terkunci penuh — tetap disiplin cicil bertahap (DCA) tanpa leverage.'),
      h('ul', { class: 'checks' },
        check(s1Ok, `1. Zona lantai MVRV siklus 2026 ≤ 0,81 (kini ${num(mvrv, 3)}${floorLo ? ` · zona 0,78–0,81 setara ${usd(floorLo)}–${usd(floorHi)}` : ''})`),
        check(s2Ok, `2. Ritel kapok buka Long: L/S ≤ 1,20 pada H+1..+3 pasca-low (kini ${num(ls, 2)})`),
        check(s3Ok, `3. Investor AS rutin hijau: Coinbase 7 hari ≥ 0,0 bps pada H+10..+13 (kini 7h ${signed(cb7d, 1, ' bps')} · live ${signed(cbLive, 1, ' bps')})`)),
      kv([
        floorLo ? ['Target harga MVRV 0,78 – 0,81', `${usd(floorLo)} – ${usd(floorHi)}`, `batas panik 0,75x = ${usd(floorFtx)}`] : null,
        ['Peringatan Mitos #12', 'Funding minus ≠ bottom dekat', '85% (17/20) sinyal 7h minus kecepatan 1–10 bln'],
      ]),
      h('a', { class: 'more', href: '#/htf' }, 'Lihat anatomi lengkap Hukum #14 di Engine HTF'),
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

export function collectLevels(htf, ltf, radars = null) {
  const out = [];
  const add = (label, value, src) => { if (value > 0 && isFinite(value)) out.push({ label, value: Number(value), src }); };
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
    const realPx = htf.data.book_1_invest_v2?.realized_price_usd;
    if (realPx > 0) add('Zona lantai siklus MVRV 0,80 (Hukum #14)', Math.round(realPx * 0.80), 'SIKLUS');
  }
  const exp = htf?.data?.options_and_smart_money_radar?.deribit_major_expiry || radars?.data?.options_expiry_pin || null;
  if (exp?.active_band_max_pain_usd > 0) {
    add(`Max Pain Aktif Deribit ${exp.expiry_code || ''} (±25%)`.trim(), exp.active_band_max_pain_usd, 'OPSI');
    add(`Call Wall Opsi ${exp.expiry_code || ''}`.trim(), exp.call_wall_above_usd, 'OPSI');
    add(`Put Wall Opsi ${exp.expiry_code || ''}`.trim(), exp.put_wall_below_usd, 'OPSI');
  }
  const r = radars?.data;
  if (r) {
    if (r.trapped_late_shorts?.active) {
      add('Kantong likuidasi Short di atas', r.trapped_late_shorts.immediate_liq_pocket_usd, 'RADAR');
      add('VWAP Short yang nyangkut', r.trapped_late_shorts.trapped_short_vwap_usd, 'RADAR');
    }
    if (r.trapped_late_longs?.active) {
      add('VWAP Long yang nyangkut', r.trapped_late_longs.trapped_long_vwap_usd, 'RADAR');
      add('Kantong likuidasi Long di bawah', r.trapped_late_longs.immediate_liq_pocket_usd, 'RADAR');
    }
    if (r.bear_m_top_rollover?.active) {
      add('Pucuk 1 M-Top 4H (batas SL Short)', r.bear_m_top_rollover.stop_loss_peak1_usd, 'RADAR');
      add('Garis leher (Neckline) M-Top 4H', r.bear_m_top_rollover.neckline_usd, 'RADAR');
    }
    if (r.bear_range_high_purge?.active) {
      add('SL struktur sapuan atap range (Hukum #15)', r.bear_range_high_purge.stop_loss_usd, 'RADAR');
      add('Atap range bear multi-minggu (Hukum #15)', r.bear_range_high_purge.range_high_usd, 'RADAR');
      add('Target Lapis 1 (0,50 Fib · kolam Long bawah)', r.bear_range_high_purge.lapis1_fib050_usd, 'RADAR');
      add('Target Lapis 1 (0,618 Fib · kolam Long bawah)', r.bear_range_high_purge.lapis1_fib0618_usd, 'RADAR');
    }
    if (r.retail_short_capitulation?.active) {
      add('Leher kotak distribusi pucuk 1H (Hukum #16)', r.retail_short_capitulation.top_box_neck_usd, 'RADAR');
    }
    if (r.failed_breakdown_squeeze?.active && r.failed_breakdown_squeeze.spot_4h_buying) {
      add('Target Lapis 2 Bear-Trap (Atap 25H · Hukum #17)', r.failed_breakdown_squeeze.lapis2_range_high_25d_usd, 'RADAR');
      add('Target Lapis 1 Bear-Trap (Pucuk 7H · Hukum #17)', r.failed_breakdown_squeeze.lapis1_peak1_usd, 'RADAR');
      add('Bekas lantai Bear-Trap yang direbut naik (Hukum #17)', r.failed_breakdown_squeeze.broken_support_usd, 'RADAR');
    }
    if (r.swing_microscope?.sniper_macro_long?.triggered) {
      add('Target Lapis 1 Sniper Swing Long (Hukum #18)', r.swing_microscope.sniper_macro_long.lapis1_usd, 'RADAR');
      add('SL Sniper Swing Long (Hukum #18)', r.swing_microscope.sniper_macro_long.stop_loss_usd, 'RADAR');
    }
    if (r.swing_microscope?.early_1h_bear_trap?.triggered) {
      add('Bekas lantai 1H Bear-Trap Reclaim (Hukum #18)', r.swing_microscope.early_1h_bear_trap.broken_support_usd, 'RADAR');
    }
    if (r.swing_microscope?.intra_4h_st_shield?.active) {
      add('Garis 4H Supertrend · Wajib Tunggu Close 4H (Hukum #18)', r.swing_microscope.intra_4h_st_shield.st4_line_usd, 'RADAR');
    }
    if (r.high_bounce_rocket_radar?.triggered) {
      const hbr = r.high_bounce_rocket_radar;
      const isUp = hbr.tier === 'HIGH_BOUNCE_ROCKET_IGNITION';
      add(isUp ? 'Target Lapis 1 Roket Pantulan (Hukum #19)' : 'Target Lapis 1 Bilasan Dead-Cat (Hukum #19)', hbr.lapis1_usd, 'RADAR');
      add(isUp ? 'Target Lapis 2 Domino Roket Pantulan (Hukum #19)' : 'Target Lapis 2 Domino Dead-Cat (Hukum #19)', hbr.lapis2_domino_usd, 'RADAR');
    }
    if (r.bear_pump_bart_watch?.active) {
      add('Pangkal pra-pump pola Bart', r.bear_pump_bart_watch.origin_low_usd, 'RADAR');
    }
    if (r.weekly_open_fakeout?.active) {
      add('Harga buka Senin (Weekly Open)', r.weekly_open_fakeout.weekly_open_usd, 'RADAR');
    }
  }
  return out.sort((a, b) => b.value - a.value);
}

function levelsCard(htf, ltf, radars) {
  const levels = collectLevels(htf, ltf, radars);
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
    sub: 'Garis pemicu, magnet opsi aktif, & kantong likuidasi dari seluruh engine, urut dari harga tertinggi.',
    body: [table([{ label: 'Level' }, { label: 'Harga', num: true }, { label: 'Jarak', num: true }], rows)],
  });
}
