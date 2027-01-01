// Screen 4 — Engine LTF: risk HUD, v1.3 Chop/3-Way Directional Break & Fakeout HUD, v1.29 Tactical Orderflow, Swing Microscope & 15m/30m High-Bounce Rocket Radars, and calibrated probabilities.
import { h, replace } from '../dom.js';
import { card, chip, kv, table, meter, check, notice, empty } from '../ui.js';
import { mountChart, coneChart, legend } from '../charts.js';
import { usd, pct, num, signed, wibDateTime, wibTime, ago, idText, parsePriceInput } from '../format.js';
import * as L from '../labels.js';
import { touchPct, raceFirst } from '../ltf_core.js';
import { state, ltfModel, radarsModel, microModel } from '../store.js';

const pctPlain = (x, d = 1) => pct(x, d, { sign: false });

export function viewLtf() {
  const ltf = ltfModel();
  if (!ltf) {
    return [pageHead(null, null), card({ body: [empty(state.snapStatus === 'loading' ? 'Memuat data engine LTF…' : 'Data engine LTF belum tersedia. ' + (state.snap?.ltf?.error || state.snapError || ''))] })];
  }
  const d = ltf.data;
  const chopCard = chopHudCard(d);
  return [
    pageHead(d, ltf),
    notice('warning', 'Bukan sinyal entry grafik mandiri.', 'Entry LTF murni dari indikator grafik dan shorting sistematis gagal validasi (PRAREG_LTF_V1) dan diblokir permanen. Layar ini menampilkan HUD risiko, peluang arah 3-way (v1.3), dan 20 radar jeroan mikrostruktur + Mikroskop Swing & Roket Pantulan 15m/30m kausal (v1.29).'),
    h('div', { class: 'row' }, mtfCard(d), noiseCard(d)),
    chopCard ? h('div', { class: 'row' }, chopCard) : null,
    ...tacticalRadarsSection(),
    h('div', { class: 'row' }, ...probabilitySection(d, ltf)),
    h('div', { class: 'row' }, quantileCard(d), touchCard(d)),
  ];
}

function pageHead(d, ltf) {
  const origin = !ltf ? '' : ltf.origin === 'live' ? 'dihitung langsung di perangkat ini' : 'dari snapshot server';
  const busy = state.microLiveStatus === 'loading';
  return h('div', { class: 'page-head' },
    h('h1', null, 'Engine LTF' + (d?.version ? ` · Risk Shield & Probability HUD v${d.version}` : '')),
    h('p', { class: 'sub' }, d ? `Bar 1H ${wibDateTime(d.decision_timestamp_utc)} (${ago(d.decision_timestamp_utc)}) · ${origin} · jeroan diperbarui otomatis tiap 2 menit` : 'Keluaran btc_ltf_engine.mjs'),
    h('button', {
      type: 'button',
      class: 'btn',
      style: { marginLeft: 'auto', minHeight: '32px', fontSize: '12px' },
      disabled: busy,
      onClick: () => document.dispatchEvent(new CustomEvent('app:refresh-micro')),
    }, busy ? 'Memperbarui…' : 'Perbarui jeroan'));
}

function mtfCard(d) {
  const a = L.alignment(d.mtf_supertrend_alignment);
  const h4 = d.htf_4h_anchor || {}, h1 = d.ltf_1h_hud || {}, m30 = d.ltf_30m_hud || {};
  const row = (tf, x, stDir, line, emaBias) => [tf, L.dir(stDir), usd(line), L.bias(emaBias), num(x.ker24, 2),
    x.chop_regime ? L.chop(x.chop_regime) : (x.ker24 < 0.22 ? 'Chop' : 'Trending'), x.squeeze_state ? L.squeeze(x.squeeze_state, x.bbw_360_percentile) : '–'];
  return card({
    title: 'Keselarasan multi-timeframe',
    sub: L.tacticalNote(d.tactical_hud_note),
    aside: chip(a.tone, a.label),
    cls: 'wide',
    body: [
      table(
        [{ label: 'Timeframe' }, { label: 'Supertrend' }, { label: 'Garis ST', num: true }, { label: 'Bias EMA 50/200' }, { label: 'KER(24)', num: true }, { label: 'Rezim' }, { label: 'Volatilitas' }],
        [row('4H', h4, h4.supertrend_dir, h4.supertrend_line_usd, h4.regime_4h), row('1H', h1, h1.supertrend_10_3_dir, h1.supertrend_line_usd, h1.local_ema_bias), row('30m', m30, m30.supertrend_10_3_dir, m30.supertrend_line_usd, m30.local_ema_bias)],
        { minWidth: 600 }),
      kv([
        ['Engine 4H (E1B long-only)', L.e1bStatus(h4.e1b_long_only_status), h4.e1b_long_only_weight_pct > 0 ? `bobot ${pctPlain(h4.e1b_long_only_weight_pct)}` : null],
        h1.f4a_passive_shield_status === m30.f4a_passive_shield_status
          ? ['Shield trailing F4A (pasif)', L.shield(h1.f4a_passive_shield_status), '1H dan 30m']
          : ['Shield trailing F4A (pasif) 1H / 30m', `${L.shield(h1.f4a_passive_shield_status)} / ${L.shield(m30.f4a_passive_shield_status)}`],
        ['Rentang 24 jam (Donchian)', `${usd(h1.donchian_24h?.lo)} – ${usd(h1.donchian_24h?.hi)}`, h1.donchian_24h?.posInRangePct != null ? `posisi harga ${pctPlain(h1.donchian_24h.posInRangePct, 0)} dari bawah` : null],
        ['Rentang 48 jam (Donchian)', `${usd(h1.donchian_48h?.lo)} – ${usd(h1.donchian_48h?.hi)}`],
        ['Volatilitas tahunan (dari ATR 4H)', pctPlain(d.calibrated_probability_hud?.implied_annual_vol_pct)],
      ]),
    ],
  });
}

function noiseCard(d) {
  const h1 = d.ltf_1h_hud || {}, nb = h1.noise_bands_usd;
  if (!nb) return card({ title: 'Noise band 1H', body: [empty('ATR belum tersedia.')] });
  const rows = [
    ['+3 ATR', usd(nb.plus_3atr)], ['+2 ATR', usd(nb.plus_2atr)], ['+1 ATR', usd(nb.plus_1atr)],
    { cls: 'row-now', cells: ['Close 1H terakhir', usd(h1.close_usd)] },
    ['−1 ATR', usd(nb.minus_1atr)], ['−2 ATR', usd(nb.minus_2atr)], ['−3 ATR', usd(nb.minus_3atr)],
  ];
  return card({
    title: 'Noise band 1H',
    sub: `ATR(20) 1H = ${usd(h1.atr20_usd)}, ${pctPlain(h1.atr20_pct, 2)} dari harga. Gerakan di dalam ±1 ATR masih noise.`,
    body: [table([{ label: 'Band' }, { label: 'Harga', num: true }], rows, { dense: true })],
  });
}

// ---------- Module 5 (btc_ltf_engine.mjs v1.3.0): Chop Range, 3-Way Break & Fakeout Detector ----------
function chopHudCard(d) {
  const ch = d.chop_diagnostic_hud;
  const c4 = ch?.htf_4h_7d_range, c1 = ch?.ltf_1h_48h_range;
  if (!c4 && !c1) return null;

  const fmtRow = (label, horizon, x) => {
    const fakeTxt = x.c2_probe_active
      ? `Menyundul tepi (${L.tidy(x.c2_probe_state)}) → Fakeout ${pctPlain(x.c2_live_fakeout_prob_pct, 0)} vs Asli ${pctPlain(x.c2_live_real_break_prob_pct, 0)}`
      : `Di dalam range · ekor tolak: ${pctPlain(x.c2_cond_fakeout_if_wick_pct, 0)} fakeout · tutup tembus: ${pctPlain(x.c2_cond_fakeout_if_close_break_pct, 0)} fakeout`;
    return [
      h('span', { class: 'two two-left' }, label, h('small', null, `horizon ${horizon}`)),
      h('span', { class: 'two' }, `${usd(x.range_low_usd)} – ${usd(x.range_high_usd)}`, h('small', null, `tengah ${usd(x.range_mid_usd)} · pos ${pctPlain(x.pos_in_range_pct, 0)}`)),
      pctPlain(x.d1_prob_break_up_pct, 1),
      pctPlain(x.d1_prob_break_dn_pct, 1),
      pctPlain(x.d1_prob_stay_inside_pct, 1),
      h('span', { class: 'two two-left' }, L.dominant3Way(x.d1_dominant_path),
        h('small', null, `jika jebol: ${pctPlain(x.d1_cond_prob_break_up_pct, 0)} atas / ${pctPlain(x.d1_cond_prob_break_dn_pct, 0)} bawah`)),
      fakeTxt,
    ];
  };

  const rows = [
    c4 ? fmtRow('4H (Rentang 7 hari)', '48 jam ke depan', c4) : null,
    c1 ? fmtRow('1H (Rentang 48 jam)', '24 jam ke depan', c1) : null,
  ].filter(Boolean);

  return card({
    title: 'Diagnostik pasar sideways (Chop), peluang arah 3-way & sumbu tipuan (v1.3)',
    sub: 'Model tanpa parameter PRAREG_CHOP_V1 + PRAREG_LTF_V3 D1-B1 (tervalidasi 6/6 aset OOS & Bear Q4-2026)',
    aside: c4 ? chip(c4.c2_probe_active ? 'warning' : 'info', L.dominant3Way(c4.d1_dominant_path)) : null,
    cls: 'wide',
    body: [
      table(
        [
          { label: 'Rentang acuan' },
          { label: 'Batas bawah – atas', num: true },
          { label: 'Tembus atas', num: true },
          { label: 'Jebol bawah', num: true },
          { label: 'Tetap di dalam', num: true },
          { label: 'Jalur dominan' },
          { label: 'Risiko sumbu tipuan (Fakeout C2)' },
        ],
        rows,
        { minWidth: 740 }
      ),
      d.sequential_path_note ? h('p', { class: 'sub' }, 'Ringkasan jalur berurutan: ' + idText(d.sequential_path_note)) : null,
    ],
  });
}

// ---------- Tactical Microstructure & Trap Radars (btc_ltf_alert.mjs v1.29.0) ----------
export function buildTrapMatrixRows(r = {}) {
  const fb = r.funding_breadth_radar || {};
  const srg = r.short_reload_guard || {};
  const ts = r.trapped_late_shorts || {};
  const tl = r.trapped_late_longs || {};
  const mt = r.bear_m_top_rollover || {};
  const bw = r.bear_pump_bart_watch || {};
  const wo = r.weekly_open_fakeout || {};
  const w2 = r.intra_range_w2_sweep || {};
  const ox = r.options_expiry_pin || {};
  const rp = r.bear_range_high_purge || {};
  const sc = r.retail_short_capitulation || {};
  const fbs = r.failed_breakdown_squeeze || {};
  const sm = r.swing_microscope || {};
  const hbr = r.high_bounce_rocket_radar || {};

  const fbMeta = L.fundingBreadthMeta(fb.tier);
  const srgMeta = L.shortReloadMeta(srg.stage);
  const mtMeta = L.mTopMeta(mt.tier);
  const bwMeta = L.bartMeta(bw.stage);
  const rpMeta = L.rangePurgeMeta(rp.tier);
  const scMeta = L.shortCapMeta(sc.stage);
  const fbsMeta = L.failedBreakMeta(fbs.tier);
  const smMeta = L.swingMicroscopeMeta(sm.tier);
  const hbrMeta = L.highBounceRocketMeta(hbr.tier);

  return [
    {
      name: '1. Sebaran funding 9 bursa (Hukum #12)',
      tone: fbMeta.tone,
      status: fb.venue_count ? `${num(fb.neg_count)}/${num(fb.venue_count)} minus · ${fbMeta.label}` : fbMeta.label,
      numbers: fb.venue_count
        ? `Median ${signed(fb.median_funding_8h_pct, 4, '%')} · CB ${signed(fb.cb_prem_bps, 1, ' bps')}${fb.triggered ? ` · SL ${usd(fb.stop_loss_usd)} · TP ${usd(fb.take_profit_usd)}` : ''}`
        : '–',
      action: fb.triggered ? 'Tutup posisi Short segera; peluang pantulan squeeze valid (OOS PF 1,49–1,60).'
        : fb.tier === 'SPLIT_FUNDING_BEAR_DOWNSIDE_WHIPSAW' ? 'Jangan ketipu beli "short squeeze" (72,5% lanjut turun), jangan pula kejar market-short di dasar candle merah.'
        : fb.tier === 'CONTAGION_BUILDING_WAIT_SPOT' ? 'Mayoritas bursa sudah minus; tunggu Coinbase AS ≥ 0 bps & candle 1H hijau.'
        : 'Tidak ada anomali funding lintas bursa.',
    },
    {
      name: '2. Perisai Short-Reload & Exhaustion (Hukum #9)',
      tone: srgMeta.tone,
      status: srgMeta.label,
      numbers: srg.stage === 'SHORT_RELOAD_SQUEEZE_ACTIVE'
        ? `Naik 12j ${pct(srg.ret_12h_pct, 1)} · magnet sapuan ${usd(srg.median_squeeze_target_usd)}${srg.ema20d_usd ? ` · EMA20H ${usd(srg.ema20d_usd)}` : ''}`
        : srg.stage === 'POST_SQUEEZE_SHORTS_FLUSHED_FADE'
          ? `RSI 6j ${num(srg.max_rsi1h_6h, 1)} · SL ${usd(srg.stop_loss_usd)} · target turun ${usd(srg.target_reversion_usd)}`
          : '–',
      action: srg.stage === 'SHORT_RELOAD_SQUEEZE_ACTIVE' ? 'Tahan buka Short dini (68,7%–76,9% menyapu atas dulu), tapi dilarang kejar FOMO Long (OOS PF 0,58).'
        : srg.stage === 'POST_SQUEEZE_SHORTS_FLUSHED_FADE' ? 'Shorters sudah habis terbilas & AS menolak — peluang turun pasca-squeeze aktif (OOS PF 2,61).'
        : 'Tidak ada squeeze aktif.',
    },
    {
      name: '3. Trapped Late-Shorts di lantai (Hukum #10)',
      tone: ts.triggered ? 'warning' : ts.building ? 'info' : 'neutral',
      status: ts.triggered ? 'TERJEBAK (OOS 90,9% sapu atas)' : ts.building ? 'Mulai menumpuk di bawah' : 'Aman / tidak ada',
      numbers: ts.active
        ? `VWAP Short ${usd(ts.trapped_short_vwap_usd)} (${num(ts.hrs_above_vwap)}j di bawah air) · kantong likuidasi ${usd(ts.immediate_liq_pocket_usd)} · OI +${num(ts.oi_spike_14h_pct, 1)}%`
        : '–',
      action: ts.triggered ? 'Wajib keluar Short di harga modal/impas (BE) & cabut limit Short dekat di atasnya!'
        : ts.building ? 'Perketat pengaman Short ke harga impas (BE).'
        : 'Tidak ada shorters telat yang nyangkut di dasar.',
    },
    {
      name: '4. Trapped Late-Longs di pucuk (Hukum #11)',
      tone: tl.triggered ? 'critical' : tl.building ? 'warning' : 'neutral',
      status: tl.triggered ? 'TERJEBAK (OOS 77,8% bilas bawah)' : tl.tier === 'BULL_SPOT_SUPPORTED_NO_SHORT' ? 'Ditopang AS (jangan Short)' : tl.building ? 'Mulai nyangkut di pucuk' : 'Aman / tidak ada',
      numbers: tl.active
        ? `Pucuk ${usd(tl.rally_peak_usd)} · VWAP Long ${usd(tl.trapped_long_vwap_usd)} (${num(tl.hrs_below_vwap)}j tenggelam) · kantong bawah ${usd(tl.immediate_liq_pocket_usd)}`
        : '–',
      action: tl.triggered ? 'Keluar posisi Long saat balik modal (BE) & cabut antrean beli dekat (Short OOS PF 2,96).'
        : tl.tier === 'BULL_SPOT_SUPPORTED_NO_SHORT' ? 'Perketat SL Long, jangan buka Naked Short karena Coinbase AS masih beli.'
        : 'Tidak ada pembeli pucuk yang nyangkut.',
    },
    {
      name: '5. Pola pucuk huruf "M" 4H & garis 4H ST (Hukum #13)',
      tone: mtMeta.tone,
      status: mtMeta.label,
      numbers: mt.active
        ? `Pucuk 1 ${usd(mt.peak1_usd)} → Pucuk 2 ${usd(mt.peak2_lower_high_usd)} · leher ${usd(mt.neckline_usd)} · 4H ST ${usd(mt.st4_bifurcation_line_usd)} (${mt.st4_dir}) · SL > ${usd(mt.stop_loss_peak1_usd)}`
        : '–',
      action: mt.tier === 'BLOCKED_US_COINBASE_BUYING' ? 'Jangan di-Short! Saat AS masih beli, 56,7% menyapu Pucuk 1.'
        : mt.tier === 'AT_4H_ST_BIFURCATION_NO_LATE_SHORT' ? 'Ambil untung sebagian, dilarang telat buka Short dekat lantai 4H ST (jika 4H ST bertahan, 14/14 menyapu Pucuk 1).'
        : mt.tier === 'CONFIRMED_CASCADE_4H_ST_BROKEN' ? '4H ST sudah patah + AS jualan: 72%–80% tidak kembali ke Pucuk 1 (target −4% di ' + usd(mt.target_minus4_usd) + ').'
        : mt.active ? 'Short hanya valid dengan SL wajib di atas Pucuk 1 (+0,2%), jangan pasang SL sempit di Pucuk 2.'
        : 'Tidak ada pola M-Top aktif di 4H.',
    },
    {
      name: '6. Pola Bart pump bear 17/17 & jeroan pangkal (Hukum #2–#3)',
      tone: bwMeta.tone,
      status: bwMeta.label,
      numbers: bw.active
        ? `Pangkal ${usd(bw.origin_low_usd)} → Pucuk ${usd(bw.peak_high_usd)} (+${num(bw.pump_pct, 1)}%) · turun balik ${num(bw.retrace_done_pct, 0)}% · SERAP ${num(bw.absorption_score)}/4`
        : '–',
      action: bw.stage === 'STAGE_1_BART_RETRACE_WARNING' ? 'Jangan kejar beli di atas; 17/17 pump bear tanpa Coinbase kembali ke pangkal ≤ 7 hari.'
        : bw.stage === 'ORIGIN_RETEST_ABSORBED' ? 'Pangkal ditadah pembeli AS (4/4 SERAP) — peluang pantulan gelombang ke-2.'
        : bw.stage === 'ORIGIN_RETEST_LEAKING' ? 'Pangkal BOCOR disertai jualan AS — jangan tangkap pisau jatuh!'
        : 'Tidak ada pola Bart aktif.',
    },
    {
      name: '7. Jebakan harga buka Senin / Weekly Open (Hukum #7)',
      tone: wo.triggered ? 'serious' : wo.blocked_short_reload ? 'warning' : 'neutral',
      status: wo.triggered ? 'Sinyal balik ke Weekly Open aktif' : wo.blocked_short_reload ? 'Ditahan perisai shorters padat' : wo.active ? 'Pantau lonjakan awal minggu' : 'Tidak aktif',
      numbers: wo.weekly_open_usd
        ? `Weekly Open ${usd(wo.weekly_open_usd)} (${pct(wo.dist_from_weekly_open_pct, 2)}) · magnet ${usd(wo.magnet_target_usd)} · SL ${usd(wo.stop_loss_usd)}`
        : '–',
      action: wo.triggered ? 'Lonjakan Senin–Selasa ditolak AS — peluang kembali ke magnet Weekly Open (OOS PF 1,85–2,13).'
        : wo.blocked_short_reload ? 'Jangan fade dulu karena funding terlalu dingin (shorters terlalu ramai).'
        : 'Ingat: dilarang beli buta hanya karena harga di bawah Weekly Open (PF 0,83).',
    },
    {
      name: '8. Wave-2 Higher-Low Sweep + serapan spot (Hukum #8)',
      tone: w2.triggered ? 'good' : 'neutral',
      status: w2.triggered ? 'Sinyal pantulan 2R aktif (PF 2,58)' : 'Menunggu setup 4/4',
      numbers: w2.triggered
        ? `Lantai utama ${usd(w2.major_floor_usd)} · sapu sub-low ${usd(w2.sub_low_usd)} → entry ${usd(w2.entry_usd)} · SL ${usd(w2.stop_loss_usd)} · TP ${usd(w2.take_profit_usd)}`
        : (w2.sub_low_usd ? `Lantai ${usd(w2.major_floor_usd)} · sub-low ${usd(w2.sub_low_usd)}` : '–'),
      action: w2.triggered ? 'Stop-hunt di atas lantai utama diserap pembeli Spot dengan funding dingin — target 2,0R (maks 48j).'
        : 'Jangan tangkap tusukan ekor biasa (Naked SFP PF 0,63–0,83) tanpa SpotΔ positif.',
    },
    {
      name: '9. Gamma-Pin opsi besar Deribit 36 jam (Hukum #9)',
      tone: ox.pin_window_active ? 'warning' : 'neutral',
      status: ox.pin_window_active ? `Gamma-Pin 36j AKTIF (${ox.expiry_code})` : ox.expiry_code ? `Siaga ${ox.expiry_code} (${num(ox.hours_to_expiry, 0)}j lagi)` : 'Di luar jendela pin',
      numbers: ox.active_band_max_pain_usd
        ? `Max Pain aktif ${usd(ox.active_band_max_pain_usd)} · Put Wall ${usd(ox.put_wall_below_usd)} · Call Wall ${usd(ox.call_wall_above_usd)}`
        : (ox.expiry_code ? `${L.expiryTier(ox.tier)} · sisa ${num(ox.hours_to_expiry, 1)} jam` : '–'),
      action: ox.pin_window_active ? 'Rentang 36j pra-expiry menyempit −11,9% & rawan fakeout kembali ke koridor (67,9% atas / 56,8% bawah) sebelum 15:00 WIB.'
        : 'Jangan auto-short buta tepat jam 15:00 WIB pasca-expiry (peluang langsung turun hanya 20%).',
    },
    {
      name: '10. Sapuan atap range bear & kolam Long 2-Lapis (Hukum #15)',
      tone: rpMeta.tone,
      status: rpMeta.label,
      numbers: rp.active
        ? `Atap ${num(rp.range_age_days)}h ${usd(rp.range_high_usd)} → sapu ${usd(rp.sweep_high_usd)} · SL ${usd(rp.stop_loss_usd)} · Lapis 1 ${usd(rp.lapis1_fib050_usd)}–${usd(rp.lapis1_fib0618_usd)} · Lapis 2 ${usd(rp.lapis2_crash_low_usd)}`
        : (rp.range_high_usd ? `Dasar crash ${usd(rp.crash_low_usd)} · atap range ${usd(rp.range_high_usd)}` : '–'),
      action: rp.triggered ? 'Close 4H merah + paus Spot jualan aktif (WR 81,3%, PF 4,03; OOS PF 7,04): kunci mayoritas untung di Lapis 1 (0,50–0,618 Fib), sisakan sedikit ke Lapis 2 (1,0 Fib) hanya bila lantai 0,618 bocor.'
        : rp.tier === 'BLOCKED_BABAK1_RETAIL_SHORTING' ? 'Tahan buka Short! Ritel masih serbu Short / funding minus (perisai ini menaikkan OOS PF ke 65,21).'
        : rp.tier === 'BLOCKED_TRUE_CYCLE_BOTTOM' ? 'Dilarang Short karena 3 syarat dasar siklus asli (Hukum #14) sudah terpenuhi.'
        : rp.active ? '84,8% kolam Long multi-minggu sudah menumpuk di paruh bawah; dilarang FOMO beli pucuk, tunggu 4H merah + SpotΔ < 0 + ritel kapok Short.'
        : 'Belum ada sapuan atap range pasca-crash multi-minggu.',
    },
    {
      name: '11. Status 1H shorter kapok & 5-syarat bandar dump (Hukum #16)',
      tone: scMeta.tone,
      status: scMeta.label,
      numbers: sc.active
        ? `Pucuk 24j ${usd(sc.high_24h_usd)} (+${num(sc.rally_36h_pct, 1)}%) · leher kotak ${usd(sc.top_box_neck_usd)} · SpotΔ 4j ${signed(sc.spot_delta_4h_btc, 0, ' BTC')}${sc.venue_summary ? ` · ${idText(sc.venue_summary)}` : ''}`
        : '–',
      action: sc.capitulated
        ? (sc.syarat5_spot_dump_ready
            ? 'Shorters sudah kapok + paus Spot aktif mengguyur jebol leher kotak — ke-5 syarat keranjang jual bandar lengkap!'
            : 'Shorters ritel sudah kapok (Syarat #4 selesai) — tinggal pantau pelatuk Syarat #5: paus Spot jualan (4H SpotΔ < 0) & jebol leher ' + usd(sc.top_box_neck_usd) + '.')
        : sc.stage === 'RETAIL_STILL_ADDING_SHORTS'
          ? '74,4% ritel belum kapok di jarum pertama (masih nambah Short median +4,5–5j); tahan Short dini karena 61%–65% disapu jarum ke-2 dulu (~' + usd(sc.upside_lapis1_usd) + ').'
          : 'Tidak ada serbuan Short ritel di pucuk pantulan.',
    },
    {
      name: '12. Perisai Bear-Trap 4H (Failed Breakdown Reclaim · Hukum #17)',
      tone: fbsMeta.tone,
      status: fbsMeta.label,
      numbers: fbs.active
        ? `Lantai ${usd(fbs.broken_support_usd)} → jebakan ${usd(fbs.trap_low_usd)} → reclaim ${usd(fbs.entry_close_4h_usd)} (SpotΔ +${num(fbs.spot_delta_4h_btc)} BTC) · SL ${usd(fbs.stop_loss_usd)} · Lapis 1 ${usd(fbs.lapis1_peak1_usd)} · Lapis 2 ${usd(fbs.lapis2_range_high_25d_usd)}–${usd(fbs.lapis2_overshoot_usd)}`
        : '–',
      action: fbs.spot_4h_buying
        ? `WAJIB tutup semua Short bawah (Stay-Short PF 0,15 / Bear WR 0%)! Walau Coinbase AS minus, serapan Spot offshore memicu squeeze ke Lapis 1 pucuk 7h (${usd(fbs.lapis1_peak1_usd)}, WR 77,8% · PF 4,45)${fbs.chain_sweep_high_prob ? ` & 87,5% lanjut Chain-Sweep Lapis 2 atap 25h (${usd(fbs.lapis2_range_high_25d_usd)})!` : ` dan Lapis 2 atap 25h (${usd(fbs.lapis2_range_high_25d_usd)}).`}`
        : fbs.tier === 'BLOCKED_HOLLOW_RECLAIM_NO_SPOT'
          ? 'Jangan kejar beli! Reclaim tanpa beli Spot (SpotΔ ≤ 0) gagal secara kausal (PF 0,91).'
          : 'Belum ada jebakan gagal jebol lantai 4H (Bear-Trap) yang aktif.',
    },
    {
      name: '13. Mikroskop Swing 30m / 1H / 2H & Perisai Anti-Noise 15m (Hukum #18)',
      tone: smMeta.tone,
      status: smMeta.label,
      numbers: sm.bear_early_exit_alarm?.triggered
        ? `${sm.bear_early_exit_alarm.trigger_tf} ${sm.bear_early_exit_alarm.protect_side === 'PROTECT_SWING_LONG' ? 'Dump' : 'Buy'}-Shock @ ${usd(sm.bear_early_exit_alarm.trigger_close_usd)} (SpotΔ ${signed(sm.bear_early_exit_alarm.spot_delta_btc, 0, ' BTC')} [${signed(sm.bear_early_exit_alarm.spot_delta_z, 2, 'σ')}]) · Lapis 1 ${usd(sm.bear_early_exit_alarm.lapis1_retrace_usd)} · Lapis 2 ${usd(sm.bear_early_exit_alarm.lapis2_retrace_usd)}`
        : sm.sniper_macro_long?.triggered
          ? `Sniper ${sm.sniper_macro_long.trigger_tf} @ ${usd(sm.sniper_macro_long.entry_usd)} · SL ${usd(sm.sniper_macro_long.stop_loss_usd)} · Lapis 1 ${usd(sm.sniper_macro_long.lapis1_usd)} · Lapis 2 ${usd(sm.sniper_macro_long.lapis2_usd)}`
          : sm.early_1h_bear_trap?.triggered
            ? `1H Reclaim ${usd(sm.early_1h_bear_trap.entry_1h_usd)} > lantai ${usd(sm.early_1h_bear_trap.broken_support_usd)} · SL ${usd(sm.early_1h_bear_trap.stop_loss_usd)} · Lapis 1 ${usd(sm.early_1h_bear_trap.lapis1_peak1_usd)}`
            : sm.intra_4h_st_shield?.active
              ? `4H ST ${usd(sm.intra_4h_st_shield.st4_line_usd)} tertusuk ke ${usd(sm.intra_4h_st_shield.probe_price_usd)} (-${num(sm.intra_4h_st_shield.pierce_pct, 2)}%) sblm 4H tutup`
              : (sm.latest_2h_st_line_usd ? `2H ST ${sm.latest_2h_st_dir || '–'} ${usd(sm.latest_2h_st_line_usd)} · SpotΔ 30m ${signed(sm.spot_delta_30m_z, 2, 'σ')} · 1H ${signed(sm.spot_delta_1h_z, 2, 'σ')}` : '–'),
      action: sm.bear_early_exit_alarm?.triggered
        ? `Alarm Dini Bear (${num(sm.bear_early_exit_alarm.historical_beat_4h_pct, 1)}% mengalahkan 4H, OOS PF ${num(sm.bear_early_exit_alarm.oos_pf, 2)}): segera kunci mayoritas profit ${sm.bear_early_exit_alarm.protect_side === 'PROTECT_SWING_LONG' ? 'Swing Long' : 'Swing Short'}!`
        : sm.sniper_macro_long?.triggered
          ? `Sniper ${sm.sniper_macro_long.trigger_tf} Macro Swing Long aktif (2H WR 61,3% PF 3,43 / OOS PF 3,70) — masuk ~0,85% lebih murah & cepat dr 8H!`
          : sm.early_1h_bear_trap?.triggered
            ? 'Deteksi dini 1H Bear-Trap (+1–3 jam lebih cepat dr 4H, WR 75% PF 2,62) — tutup semua Short bawah!'
            : sm.intra_4h_st_shield?.active
              ? 'DILARANG kejar breakdown Short dari 15m/1H (36,2% batal sblm 4H tutup & 49,4% mental +2% dulu; OOS PF 0,79 rugi) — wajib tunggu 4H Close!'
              : 'Aturan Hukum #18: 2H/1H untuk Sniper Macro Long, 1H untuk Bear-Trap dini, 4H wajib untuk Breakdown Short, & 30m/1H/2H untuk Early-Exit Bear (15m murni ditolak untuk Swing).',
    },
    {
      name: '14. Antisipasi Roket Pantulan Tinggi vs Dead-Cat 15m/30m (Hukum #19)',
      tone: hbrMeta.tone,
      status: hbrMeta.label,
      numbers: hbr.triggered
        ? `${hbr.trigger_tf} @ ${usd(hbr.trigger_close_usd)} (mantul ${pct(hbr.bounce_from_low_pct, 1)} dr ${usd(hbr.low_12h_usd)}) · Spot 3j ${signed(hbr.spot_share_3h_pct, 1, '% vol')} · CB ${signed(hbr.cb_prem_bps, 1, ' bps')} · Lapis 1 ${usd(hbr.lapis1_usd)} · Lapis 2 ${usd(hbr.lapis2_domino_usd)}`
        : hbr.active
          ? `Dasar 12j ${usd(hbr.low_12h_usd)} (${pct(hbr.bounce_from_low_pct, 1)}) · Spot 3j ${signed(hbr.spot_share_3h_pct, 1, '% vol')} · CB ${signed(hbr.cb_prem_bps, 1, ' bps')} · Lapis 1 ${usd(hbr.lapis1_usd)}`
          : (hbr.low_12h_usd ? `Dasar 12j ${usd(hbr.low_12h_usd)} · Spot 3j ${signed(hbr.spot_share_3h_pct, 1, '% vol')} · Bensin ${num(hbr.fuel_count ?? 0)}/3` : '–'),
      action: hbr.tier === 'HIGH_BOUNCE_ROCKET_IGNITION'
        ? 'Bensin Short + Api Tunai Spot/Coinbase AS menyala! Segera amankan/kunci profit Short (Stay-Short PF 0,67 hancur; OOS Long PF 1,30).'
        : hbr.tier === 'HOLLOW_DEAD_CAT_TRAP_LONGS'
          ? 'Pantulan kosong Dead-Cat (Trapped Longs masuk tapi Spot 3j & Coinbase AS jualan): dilarang kejar Long (OOS PF 0,32–0,49), aman tahan Short (OOS PF 1,53–2,24).'
          : hbr.tier === 'TRAPPED_SHORTS_FUEL_BUILDING'
            ? 'Siaga dini: Trapped Short mulai menumpuk di bawah — perketat SL Short & waspadai pantulan tinggi bila Spot + Coinbase AS mulai hijau!'
            : hbr.tier === 'TRAPPED_LONGS_FUEL_BUILDING'
              ? 'Siaga dini: Trapped Long mulai nyangkut di pantulan atas saat AS diskon — aman tahan Short.'
              : 'Hukum #19 (181.152 bar 15m): 93,5% pantulan tinggi Bear dipicu ≥2 bensin (Trapped Short/Dislokasi/Spring) + wajib disulut beli Spot & pemulihan Coinbase AS.',
    },
  ];
}

function tacticalRadarsSection() {
  const rad = radarsModel(), mic = microModel();
  if (!rad) {
    return [h('div', { class: 'row' }, card({
      title: 'Radar taktis jeroan & mikrostruktur (v1.29)',
      sub: 'Keluaran btc_ltf_alert.mjs pada snapshot server',
      body: [empty('Menunggu data radar taktis dari snapshot server…')],
    }))];
  }
  const r = rad.data, m = mic?.data || {}, liveMs = rad.live_at_ms || mic?.live_at_ms || null;
  return [
    h('div', { class: 'row' }, spotVsPerpOiCard(r, m, liveMs), orderbookWallsCard(r, liveMs)),
    h('div', { class: 'row' }, swing8hCard(r), washoutSpotCard(r, m)),
    h('div', { class: 'row' }, swingMicroscopeCard(r)),
    h('div', { class: 'row' }, trapMatrixCard(r, rad.at_utc)),
  ];
}

function spotVsPerpOiCard(r, m, liveMs = null) {
  const fl = r.intraday_flow || {};
  const oi1 = L.oiRegimeMeta(fl.oi_regime_1h), oi4 = L.oiRegimeMeta(fl.oi_regime_4h);
  const hasLiveOi = fl.oi_regime_live_1h && fl.oi_regime_live_1h !== 'UNAVAILABLE';
  const oiLive = hasLiveOi ? L.oiRegimeMeta(fl.oi_regime_live_1h) : null;
  const asideChip = hasLiveOi && fl.oi_regime_live_1h !== 'FLAT_BALANCED'
    ? chip(oiLive.tone, `Jam ini: ${oiLive.label}`)
    : chip(oi1.tone, oi1.label);
  const drv = L.flowDriverMeta(fl.flow_driver_1h);
  const spot1 = fl.spot_delta_1h_btc ?? m.binance_spot_delta_1h_btc;
  const spotLive = fl.spot_delta_live_1h_btc ?? m.binance_spot_delta_live_1h_btc;
  const spot4 = fl.spot_delta_4h_btc ?? m.bin_spot_delta_4h_latest_btc;
  const tkBuy = fl.okx_taker_buy_1h_m ?? m.okx_taker_1h_buy_m;
  const tkSell = fl.okx_taker_sell_1h_m ?? m.okx_taker_1h_sell_m;
  return card({
    title: 'Adu Tunai (Spot) vs Utang (Perp) & Diagnosa OI 1J / 4J',
    sub: liveMs
      ? `Langsung diperbarui tiap 2 menit (${wibTime(liveMs)}) · membedakan short covering vs posisi baru`
      : 'Membedakan kenaikan asli tunai vs short covering vs pembeli pucuk baru',
    aside: asideChip,
    body: [
      h('p', { class: 'verdict' },
        hasLiveOi
          ? `Jam berjalan: ${oiLive.label} · Tutup 1j: ${oi1.label} (${drv.label})`
          : `${drv.label} · 1 jam: ${oi1.label}`),
      kv([
        hasLiveOi ? [
          `Coin-OI jam berjalan (${fl.oi_source || 'Perp'})`,
          `ΔOI ${signed(fl.oi_live_1h_chg_btc, 0, ' BTC')} (${pct(fl.oi_live_1h_chg_pct, 2)})`,
          `harga jam ini ${pct(fl.price_live_1h_chg_pct, 2)} → ${oiLive.label}`,
        ] : null,
        ['Spot Taker Delta (1j / 4j tutup)', `${signed(spot1, 0, ' BTC')} / ${signed(spot4, 0, ' BTC')}`,
          spotLive != null ? `jam berjalan ${signed(spotLive, 0, ' BTC')}` : null],
        ['Perp Taker Delta (1j / 4j tutup)', `${signed(fl.perp_delta_1h_btc, 0, ' BTC')} / ${signed(fl.perp_delta_4h_btc, 0, ' BTC')}`,
          fl.perp_delta_live_1h_btc != null
            ? `jam berjalan ${signed(fl.perp_delta_live_1h_btc, 0, ' BTC')}${fl.perp_delta_source ? ` (${fl.perp_delta_source})` : ''}`
            : (fl.perp_delta_source ? `sumber ${fl.perp_delta_source}` : null)],
        ['Taker Kontrak OKX 1 jam', (tkBuy != null && tkSell != null) ? `Beli $${num(tkBuy, 1)} jt vs Jual $${num(tkSell, 1)} jt` : '–',
          (tkBuy > 0 && tkSell > 0) ? `rasio beli/jual ${num(tkBuy / tkSell, 2)}×` : null],
        ['Perubahan Coin-OI 1 jam tutup', fl.oi_1h_chg_pct != null ? `${signed(fl.oi_1h_chg_btc, 0, ' BTC')} (${pct(fl.oi_1h_chg_pct, 2)})` : '–',
          fl.oi_latest_btc ? `total kini ${num(fl.oi_latest_btc, 0)} BTC (${fl.oi_source || 'Perp'})` : null],
        ['Perubahan Coin-OI 4 jam tutup', fl.oi_4h_chg_pct != null ? `${signed(fl.oi_4h_chg_btc, 0, ' BTC')} (${pct(fl.oi_4h_chg_pct, 2)})` : '–', oi4.label],
        ['Perubahan OI OKX 6 jam / 24 jam', `${pct(fl.okx_oi_6h_chg_pct ?? m.okx_oi_6h_chg_pct, 2)} / ${pct(fl.okx_oi_24h_chg_pct ?? m.okx_oi_24h_chg_pct, 1)}`],
        ['Hyperliquid OI & Basis Perp', fl.hl_oi_btc != null ? `${num(fl.hl_oi_btc, 0)} BTC` : '–',
          fl.hl_basis_usd != null ? `basis ${signed(fl.hl_basis_usd, 1, ' USD')} (${signed(fl.hl_prem_bps, 1, ' bps')})` : null],
        ['Prediksi Funding OKX Berikutnya', fl.okx_next_funding_8h_pct != null ? signed(fl.okx_next_funding_8h_pct, 4, '%') : '–'],
      ]),
    ],
  });
}

function orderbookWallsCard(r, liveMs = null) {
  const ow = r.orderbook_walls;
  if (!ow) {
    return card({
      title: 'Tembok antrean orderbook (Spot) & ruang kosong',
      sub: 'Gabungan antrean beli/jual tebal Binance + Coinbase Spot (±15%)',
      body: [empty('Data buku antrean orderbook spot belum tersedia pada snapshot ini.')],
    });
  }
  const ratio = ow.bid_ask_ratio;
  const sideChip = ratio == null ? chip('neutral', 'Orderbook aktif')
    : ratio >= 1.25 ? chip('good', `Lantai Bid ${num(ratio, 2)}× lebih tebal`)
    : ratio <= 0.80 ? chip('warning', `Atap Ask ${num(1 / Math.max(ratio, 0.01), 2)}× lebih tebal`)
    : chip('info', `Bid vs Ask imbang (${num(ratio, 2)}×)`);

  const rows = [
    ...(ow.asks || []).slice(0, 4).reverse().map(w => [
      chip('critical', 'Atap Jual (Ask)', { strong: false }),
      `${usd(w.lo)} – ${usd(w.hi)}`,
      `${num(w.btc, 1)} BTC`,
      pct(w.dist_pct, 2),
    ]),
    ...(ow.bids || []).slice(0, 4).map(w => [
      chip('good', 'Lantai Beli (Bid)', { strong: false }),
      `${usd(w.lo)} – ${usd(w.hi)}`,
      `${num(w.btc, 1)} BTC`,
      pct(w.dist_pct, 2),
    ]),
  ];

  const downP = ow.downside_air_pocket, upP = ow.upside_air_pocket;
  return card({
    title: 'Tembok antrean orderbook (Spot) & ruang kosong',
    sub: `${liveMs ? `Langsung (${wibTime(liveMs)}) · ` : ''}Binance + Coinbase Spot · total 6 Bid ${num(ow.bid_top6_total_btc, 0)} BTC vs 6 Ask ${num(ow.ask_top6_total_btc, 0)} BTC`,
    aside: sideChip,
    body: [
      rows.length
        ? table([{ label: 'Sisi' }, { label: 'Zona Harga', num: true }, { label: 'Tebal Antrean', num: true }, { label: 'Jarak', num: true }], rows, { dense: true })
        : empty('Tidak ada tembok antrean ≥ 40–60 BTC di dekat harga saat ini.'),
      kv([
        ['Ruang kosong bawah (Air Pocket)', downP ? `${usd(downP.from_usd)} → ${usd(downP.to_usd)}` : 'Tidak ada celah lebar (< $1.000)',
          downP ? `celah tipis ${usd(downP.gap_usd)} (−${num(downP.gap_pct, 1)}%) sebelum lantai ${idText(downP.landing_wall_label)}` : 'lantai antrean bawah rapat'],
        ['Ruang kosong atas (Air Pocket)', upP ? `${usd(upP.from_usd)} → ${usd(upP.to_usd)}` : 'Tidak ada celah lebar (< $1.000)',
          upP ? `celah tipis ${usd(upP.gap_usd)} (+${num(upP.gap_pct, 1)}%) sebelum atap ${idText(upP.ceiling_wall_label)}` : 'atap antrean atas rapat'],
      ]),
    ],
  });
}

function swing8hCard(r) {
  const bt = r.bottoming_process || {}, tp = r.topping_process || {};
  const sm = L.swingStageMeta(bt.stage), tm = L.topStageMeta(tp.stage);
  const isBear = bt.swing_engine_mode === 'BEAR_SWING_MODE';
  const sp = bt.swing_plan, w2 = bt.bear_wave2_spring;
  return card({
    title: 'Radar swing bottom 8H & pucuk lokal 12H',
    sub: isBear
      ? 'Mode BEAR SWING aktif (7–14 hari · wajib diskon ≤ 0,82× EMA200D + Wave-2 Spring · TP penuh +8,5%)'
      : 'Mode BULL SWING aktif (14–30 hari · beli koreksi −10,5% · kawal trailing 4H Supertrend)',
    aside: chip(sm.tone, sm.label),
    body: [
      h('p', { class: 'verdict' },
        isBear
          ? (bt.macro_swing_regime === 'BEAR_ELASTIC_DISCOUNT_ACTIVE'
              ? `Sudah masuk zona diskon elastis Bear (${bt.price_to_ema200d_ratio != null ? num(bt.price_to_ema200d_ratio * 100, 0) + '% dari EMA200D' : '≤ 82% EMA200D'}).`
              : `Masih di Bear No-Man's-Land (${bt.price_to_ema200d_ratio != null ? num(bt.price_to_ema200d_ratio * 100, 0) + '% dari EMA200D' : '> 82% EMA200D'}) — mesin menahan tangkap pisau jatuh.`)
          : `Mode Bull Pullback · posisi 21 hari ${pctPlain(bt.pos21d_pct, 0)} dari bawah.`),
      kv([
        ['Rasio harga vs EMA200 harian', bt.price_to_ema200d_ratio != null ? `${num(bt.price_to_ema200d_ratio, 3)}×` : '–', bt.ema200d_usd ? `EMA200D ${usd(bt.ema200d_usd)} · EMA20D ${usd(bt.ema20d_usd)}` : null],
        w2 ? ['Struktur Wave-2 Bear Spring', `W1 ${usd(w2.w1_low_usd)} → W2 ${usd(w2.w2_low_usd)}`, `divergensi RSI 4H +${num(w2.rsi_div_pts, 1)} poin`] : null,
        sp && (bt.path_a_institutional || bt.path_b_panic_exhausted)
          ? ['Rencana Swing Aktif', `Entry ${usd(sp.entry_usd)} · SL ${usd(sp.stop_loss_usd)}`, sp.take_profit_usd ? `TP penuh ${usd(sp.take_profit_usd)} (+${num(sp.take_profit_pct, 1)}%)` : `target awal ${usd(sp.initial_target_21d_high_usd)}`]
          : null,
        ['Radar pucuk lokal 12H', tm.label, tp.hl_cb_spread_bps != null ? `selisih Perp − Coinbase ${signed(tp.hl_cb_spread_bps, 1, ' bps')}` : null],
      ]),
      (bt.passed?.length || bt.missing?.length) ? h('ul', { class: 'checks' },
        ...(bt.passed || []).slice(0, 4).map(txt => check(true, idText(txt))),
        ...(bt.missing || []).slice(0, 3).map(txt => check(false, idText(txt)))) : null,
    ],
  });
}

function washoutSpotCard(r, m) {
  const lw = r.long_washout || {}, sw = r.short_washout || {}, sbr = r.spot_buying_return || {}, ps = r.pump_signal || {};
  const lm = L.washoutMeta(lw.status), sm = L.washoutMeta(sw.status);
  const pos = r.positioning_ls;
  const lsRow = pos && (pos.retail_count || pos.whale_pos_count)
    ? [
        'Ritel vs Paus / Whale (6 bursa)',
        `Ritel median ${num(pos.retail_median_ls, 2)}× (${num(pos.retail_count)} bursa)`,
        `Paus Posisi median ${num(pos.whale_pos_median_ls, 2)}× (${num(pos.whale_pos_count)} bursa)${pos.whale_short_venues?.length ? ` · Net Short: ${pos.whale_short_venues.join(', ')}` : ''}`,
      ]
    : ['Ritel vs Whale (OKX / Gate)', `Ritel L/S ${num(m.okx_ls_1h, 2)}`, `Whale TopPos OKX ${num(m.okx_top_pos_ls_1h, 2)}${m.gate_top_pos_ls_1h != null ? ` · Gate ${num(m.gate_top_pos_ls_1h, 2)}` : ''}`];
  return card({
    title: 'Cuci posisi utang (leverage) & arus spot 1H',
    sub: 'Skor pembersihan Long/Short (0–6) + konfirmasi pembeli tunai & institusi AS',
    aside: chip(sbr.triggered ? 'good' : lm.tone, sbr.triggered ? 'Spot tunai masuk' : `Cuci Long ${num(lw.score ?? 0)}/6`),
    body: [
      kv([
        ['Cuci posisi Long (pembeli utang)', `${num(lw.score ?? 0)} / 6 · ${lm.label}`, lw.waiting_price_turn ? 'tunggu candle 1H berhenti turun dulu!' : null],
        ['Cuci posisi Short (bensin squeeze)', `${num(sw.score ?? 0)} / 6 · ${sm.label}`, sw.squeeze_clues?.length ? idText(sw.squeeze_clues.join(', ')) : null],
        ['Pembeli tunai Spot 1H', sbr.triggered ? `TERKONFIRMASI (${L.tidy(sbr.path)})` : sbr.live_building ? 'Mulai deras di jam berjalan' : 'Belum dominan',
          `tutup 1j ${signed(m.binance_spot_delta_1h_btc ?? sbr.spot_delta_1h_btc, 0, ' BTC')}${m.binance_spot_delta_live_1h_btc != null ? ` · berjalan ${signed(m.binance_spot_delta_live_1h_btc, 0, ' BTC')}` : ''}`],
        ['Investor AS (Coinbase Premium)', signed(m.cb_prem_bps, 1, ' bps'), `close 1j ${signed(m.cb_prem_closed_1h_bps, 1, ' bps')} · pulih 72j ${signed(m.cb_prem_improve72h_bps, 1, ' bps')}`],
        lsRow,
        ['Likuidasi 12 jam (Gate.io)', `Long $${num(m.gate_long_liq_12h_usd_m, 1)} jt · Short $${num(m.gate_short_liq_12h_usd_m, 1)} jt`],
        ['Skor dorongan pump 1H', `${num(ps.score ?? 0)} / 6`, ps.status === 'CONFIRMED' ? 'Breakout spot + AS valid' : ps.is_counter_trend_bear ? 'Pantulan lawan arus 4H Bear (hati-hati)' : 'Belum breakout penuh'],
      ]),
      h('a', { class: 'more', href: '#/derivatif' }, 'Buka rincian L/S Ritel vs Paus di 6 exchange'),
    ],
  });
}

function swingMicroscopeCard(r) {
  const sm = r.swing_microscope || {};
  const meta = L.swingMicroscopeMeta(sm.tier);
  const sn = sm.sniper_macro_long || {};
  const eb = sm.early_1h_bear_trap || {};
  const sh = sm.intra_4h_st_shield || {};
  const ex = sm.bear_early_exit_alarm || {};

  const rows = [
    [
      '1. Sniper Macro Swing Long (2H Juara #1 · 1H #2)',
      chip(sn.triggered ? 'good' : sn.active ? 'info' : 'neutral', sn.triggered ? `AKTIF (${sn.trigger_tf})` : sn.tier === 'BLOCKED_US_COINBASE_DUMPING' ? 'Ditahan Coinbase AS' : sn.active ? 'Siaga zona diskon' : 'Belum di zona diskon', { strong: false }),
      sn.triggered
        ? `Entry ${usd(sn.entry_usd)} · SL ${usd(sn.stop_loss_usd)} · Lapis 1 ${usd(sn.lapis1_usd)} · Lapis 2 ${usd(sn.lapis2_usd)}`
        : (sn.low_dd_21d_pct != null ? `Diskon 21h ${pct(sn.low_dd_21d_pct, 1)} · posisi kotak ${num(sn.pos_21d_pct, 0)}%` : 'Menunggu koreksi ≥ −10,5% & kapitulasi 5H'),
      '2H (WR 61,3%, PF 3,43, OOS PF 3,70) masuk ~0,85% lebih murah dr 8H & memangkas drawdown 15m (−29,9% → −12,6%).',
    ],
    [
      '2. Deteksi Dini 1H Bear-Trap Reclaim (+1–3j < 4H)',
      chip(eb.triggered ? 'good' : eb.active ? 'warning' : 'neutral', eb.triggered ? 'RECLAIM 1H AKTIF' : eb.tier === 'BLOCKED_HOLLOW_1H_NO_SPOT' ? 'Kosong tanpa Spot' : 'Tenang', { strong: false }),
      eb.triggered
        ? `Lantai ${usd(eb.broken_support_usd)} → 1H ${usd(eb.entry_1h_usd)} (SpotΔ +${num(eb.spot_delta_1h_btc)} BTC) · SL ${usd(eb.stop_loss_usd)} · Lapis 1 ${usd(eb.lapis1_peak1_usd)}`
        : 'Menunggu lantai 4H patah dangkal lalu direbut Close 1H + SpotΔ > 0',
      '1H Close (WR 75,0%, PF 2,62, OOS PF 1,74) memberi sinyal tutup Short bawah 1–3 jam sebelum 4H tutup.',
    ],
    [
      '3. Perisai Anti-Noise 15m/1H di Garis 4H Supertrend',
      chip(sh.active ? 'warning' : 'good', sh.active ? 'AWAS FAKEOUT!' : 'Aman (patuh 4H Close)', { strong: false }),
      sh.active
        ? `4H ST ${usd(sh.st4_line_usd)} tertusuk ke ${usd(sh.probe_price_usd)} (-${num(sh.pierce_pct, 2)}%)${sh.mins_to_4h_close != null ? ` · sisa ${num(sh.mins_to_4h_close)} mnt ke 4H tutup` : ''}`
        : 'Tidak ada tusukan intra-4H di bawah garis 4H Supertrend UP',
      'DILARANG Short tembusan 15m/1H (36,2% batal sblm 4H tutup & 49,4% mental +2% dulu; Short 15m OOS PF 0,79 rugi)!',
    ],
    [
      '4. Alarm Bahaya Dini 30m / 1H / 2H (Early-Exit Bear)',
      chip(ex.triggered ? 'critical' : ex.tier === 'BULL_REGIME_HOLD_4H_ST' ? 'info' : 'neutral', ex.triggered ? `BAHAYA (${ex.trigger_tf})` : ex.tier === 'BULL_REGIME_HOLD_4H_ST' ? 'OFF (Musim Naik)' : 'Siaga kawal profit', { strong: false }),
      ex.triggered
        ? `${ex.reason_label} @ ${usd(ex.trigger_close_usd)} · retrace Lapis 1 ${usd(ex.lapis1_retrace_usd)} → Lapis 2 ${usd(ex.lapis2_retrace_usd)}`
        : `2H ST ${sm.latest_2h_st_dir || '–'}${sm.latest_2h_st_line_usd ? ` (${usd(sm.latest_2h_st_line_usd)})` : ''} · SpotΔ Z: 30m ${signed(sm.spot_delta_30m_z, 2, 'σ')} / 1H ${signed(sm.spot_delta_1h_z, 2, 'σ')}`,
      ex.tier === 'BULL_REGIME_HOLD_4H_ST'
        ? 'Di Bull Market semua early-exit LTF dimatikan agar tren besar tidak terpotong (kawal murni 4H ST).'
        : 'Di Bear Market: 30m/1H FlowShock (Beat 76,5%–83,3%, OOS PF 9,20–9,77) & 2H ST (Beat 84,2%, OOS PF 39,03); 15m EMA/ST ditolak!',
    ],
  ];

  return card({
    title: 'Mikroskop Swing 30m / 1H / 2H & Perisai Anti-Noise 15m (Hukum #18 · v1.28)',
    sub: 'Pembagian tugas timeframe tervalidasi 181.152 candle 15m (2022–2026, bersih fee 0,12%): cepat tanpa terjebak noise 15m',
    aside: chip(meta.tone, meta.label),
    cls: 'wide',
    body: [
      table(
        [
          { label: 'Modul mikroskop (Hukum #18)' },
          { label: 'Status live' },
          { label: 'Angka & peta 2-lapis' },
          { label: 'Aturan backtest kausal (ELI15)' },
        ],
        rows,
        { minWidth: 780 }
      ),
    ],
  });
}

function trapMatrixCard(r, atUtc) {
  const rows = buildTrapMatrixRows(r).map(row => [
    row.name,
    chip(row.tone, row.status, { strong: false }),
    row.numbers,
    row.action,
  ]);
  return card({
    title: '14 radar jebakan likuidasi, pola pucuk/dasar & roket pantulan (v1.29)',
    sub: atUtc ? `Dihitung kausal tanpa intip masa depan pada snapshot ${wibDateTime(atUtc)} (${ago(atUtc)})` : '14 radar orderflow tervalidasi IS & OOS (bersih fee 0,12%)',
    cls: 'wide',
    body: [
      table(
        [
          { label: 'Radar mikrostruktur' },
          { label: 'Status sekarang' },
          { label: 'Angka & level kunci' },
          { label: 'Panduan sikap aman (ELI15)' },
        ],
        rows,
        { minWidth: 780 }
      ),
    ],
  });
}

// Cone chart + target calculator. They share the two targets, so they are built together.
function probabilitySection(d, ltf) {
  const hud = d.calibrated_probability_hud, hr = ltf.hourly;
  if (!hud) return [card({ title: 'Kerucut volatilitas', body: [empty('Probabilitas belum tersedia.')] })];
  const price = d.price_usd, sigmaBar = ltf.sigma, fn = state.engine?.computeCalibratedProbabilities;
  const canCalc = !!fn && sigmaBar > 0;

  if (!state.calc.up && !state.calc.dn) {
    // Start from the engine's own 7D 1σ edges, rounded to a clean number.
    const step = price >= 20000 ? 500 : 100;
    state.calc.up = String(Math.round(hud.horizons.d7.cone_1sd_usd.high / step) * step);
    state.calc.dn = String(Math.round(hud.horizons.d7.cone_1sd_usd.low / step) * step);
  }

  const chartBox = h('div', null);
  const results = h('div', { class: 'calc-out' });
  const paint = () => {
    const up = parsePriceInput(state.calc.up), dn = parsePriceInput(state.calc.dn);
    const targets = [up > price ? { name: 'Target atas', value: up } : null, dn && dn < price ? { name: 'Target bawah', value: dn } : null].filter(Boolean);
    if (hr?.c?.length > 2 && sigmaBar > 0) {
      const c1 = hud.horizons.h48.cone_1sd_usd;
      // A fresh element each time so the chart redraws with the new target lines.
      const fresh = h('div', { class: 'chart' });
      chartBox.replaceChildren(fresh);
      mountChart(fresh, coneChart({
        series: hr, price, sigmaHour: sigmaBar / 2, targets,
        label: `Harga BTC tiga hari terakhir dan kerucut volatilitas 48 jam ke depan: 1σ antara ${usd(c1.low)} dan ${usd(c1.high)}.`,
      }));
    }
    replace(results, canCalc ? calcResults(fn, price, sigmaBar, up, dn) : empty('Kalkulator butuh engine LTF aktif di perangkat ini. Tabel peluang bawaan engine tetap tersedia di bawah.'));
  };

  const input = (id, label, key) => h('div', { class: 'field' },
    h('label', { for: id }, label),
    h('input', { id, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: state.calc[key], disabled: !canCalc,
      onInput: e => { state.calc[key] = e.target.value; paint(); } }));

  const chartCard = card({
    title: 'Kerucut volatilitas 48 jam',
    sub: 'Close 1H tiga hari terakhir, lalu rentang yang mungkin ke depan',
    aside: legend([{ kind: 'line', color: '#338ced', label: 'Harga' }, { kind: 'rect', color: '#213e5d', label: 'Pita 1σ' }, { kind: 'rect', color: '#1c2835', label: 'Pita 2σ' }]),
    cls: 'wide',
    body: [
      hr?.c?.length > 2 && sigmaBar > 0 ? chartBox : empty('Grafik butuh data harga per jam.'),
      table([{ label: 'Horizon' }, { label: '1σ', num: true }, { label: 'Batas bawah', num: true }, { label: 'Batas atas', num: true }],
        [['24 jam', hud.horizons.h24], ['48 jam', hud.horizons.h48], ['7 hari', hud.horizons.d7]].map(([name, x]) => [name, pctPlain(x.sigma_1sd_pct, 2), usd(x.cone_1sd_usd.low), usd(x.cone_1sd_usd.high)]),
        ),
    ],
  });

  const calcCard = card({
    title: 'Peluang sentuh target',
    sub: `Dari close 1H terakhir ${usd(price)}. Ubah target, peluang dan garis di grafik ikut berubah.`,
    body: [
      h('div', { class: 'fields' }, input('tup', 'Target atas (USD)', 'up'), input('tdn', 'Target bawah (USD)', 'dn')),
      results,
      h('p', { class: 'sub' }, `Model ATR(20) reflection tanpa parameter (PRAREG_LTF_V2), dihitung oleh fungsi engine yang sama.${ltf.sigmaExact ? '' : ' Volatilitas diambil dari angka bulat engine, selisih bisa sampai 0,1 poin.'}`),
    ],
  });
  paint();
  return [chartCard, calcCard];
}

function calcResults(fn, price, sigmaBar, up, dn) {
  const bars = (title, level, valid) => {
    const rows = [['24 jam', 24], ['48 jam', 48], ['7 hari', 168]].map(([name, hrs]) => {
      const v = valid ? touchPct(fn, price, sigmaBar, level, hrs) : null;
      return h('div', { class: 'bar-row' }, h('span', { class: 'bar-label' }, name),
        h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: { width: (v ?? 0) + '%' } })),
        h('span', { class: 'bar-val' }, v == null ? '–' : pctPlain(v, 0)));
    });
    return h('div', { class: 'bar-group' }, h('h3', null, title), rows);
  };
  const upOk = up > price, dnOk = dn > 0 && dn < price;
  const race = upOk && dnOk ? raceFirst(fn, price, sigmaBar, up, dn) : null;
  return [
    bars(upOk ? `Menyentuh ${usd(up)}` : 'Target atas harus di atas harga', up, upOk),
    bars(dnOk ? `Menyentuh ${usd(dn)}` : 'Target bawah harus di bawah harga', dn, dnOk),
    h('div', { class: 'race' },
      h('h3', null, 'Mana yang tersentuh dulu'),
      race ? [
        h('div', { class: 'segbar', 'aria-hidden': 'true' }, h('div', { class: 'seg seg-1', style: { flexGrow: race.up } }), h('div', { class: 'seg seg-2', style: { flexGrow: race.dn } })),
        h('div', { class: 'legend legend-split' },
          h('span', null, h('i', { class: 'key key-rect seg-1' }), `Atas dulu ${pctPlain(Math.round(race.up), 0)}`),
          h('span', null, h('i', { class: 'key key-rect seg-2' }), `Bawah dulu ${pctPlain(100 - Math.round(race.up), 0)}`)),
      ] : h('p', { class: 'sub' }, 'Isi kedua target untuk melihat perbandingannya.')),
  ];
}

function quantileCard(d) {
  const hz = d.calibrated_probability_hud?.horizons;
  if (!hz) return null;
  const cell = (px, pc) => h('span', { class: 'two' }, usd(px), h('small', null, pct(pc, 1)));
  const quant = (name, pxs, pcs) => [name, cell(pxs.p25, pcs.p25), cell(pxs.median_p50, pcs.median_p50), cell(pxs.p75, pcs.p75)];
  const row = (name, x) => quant(name, x.pullback_quantiles_usd, x.pullback_quantiles_pct);
  const rowUp = (name, x) => quant(name, x.upside_quantiles_usd, x.upside_quantiles_pct);
  const cols = first => [{ label: first }, { label: 'Kecil (p25)', num: true }, { label: 'Median', num: true }, { label: 'Besar (p75)', num: true }];
  const hs = [['24 jam', hz.h24], ['48 jam', hz.h48], ['7 hari', hz.d7]];
  return card({
    title: 'Seberapa jauh harga biasanya bergerak',
    sub: 'Titik terendah dan tertinggi yang wajar dalam tiap horizon. Median: separuh kasus bergerak lebih kecil, separuh lebih besar.',
    cls: 'wide',
    body: [
      table(cols('Pullback terdalam'), hs.map(([n, x]) => row(n, x))),
      table(cols('Kenaikan tertinggi'), hs.map(([n, x]) => rowUp(n, x))),
    ],
  });
}

function touchCard(d) {
  const hud = d.calibrated_probability_hud, hz = hud?.horizons;
  if (!hz) return null;
  const moves = [['+10%', 'touch_up_prob_pct', 'plus_10pct'], ['+8%', 'touch_up_prob_pct', 'plus_8pct'], ['+5%', 'touch_up_prob_pct', 'plus_5pct'], ['+3%', 'touch_up_prob_pct', 'plus_3pct'],
    ['−3%', 'touch_down_prob_pct', 'minus_3pct'], ['−5%', 'touch_down_prob_pct', 'minus_5pct'], ['−8%', 'touch_down_prob_pct', 'minus_8pct'], ['−10%', 'touch_down_prob_pct', 'minus_10pct']];
  const cell = (x, grp, key) => pctPlain(x[grp]?.[key], 0);
  const races = Object.values(hud.standard_races || {}).filter(Boolean);
  return card({
    title: 'Peluang sentuh bawaan engine',
    sub: 'Peluang harga menyentuh jarak tertentu dari close 1H terakhir',
    body: [
      table([{ label: 'Gerakan' }, { label: '24 jam', num: true }, { label: '48 jam', num: true }, { label: '7 hari', num: true }],
        moves.map(([name, grp, key]) => [name, cell(hz.h24, grp, key), cell(hz.h48, grp, key), cell(hz.d7, grp, key)]), { dense: true }),
      races.length ? table([{ label: 'Adu target' }, { label: 'Atas dulu', num: true }, { label: 'Bawah dulu', num: true }],
        races.map(r => [`${usd(r.target_up_usd)} vs ${usd(r.target_dn_usd)}`, pctPlain(Math.round(r.prob_hit_up_first_pct), 0), pctPlain(100 - Math.round(r.prob_hit_up_first_pct), 0)]), { dense: true }) : null,
    ],
  });
}
