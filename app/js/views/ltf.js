// Screen 3 — Engine LTF: risk HUD and calibrated probabilities from btc_ltf_engine.mjs.
import { h, replace } from '../dom.js';
import { card, chip, kv, table, notice, empty } from '../ui.js';
import { mountChart, coneChart, legend } from '../charts.js';
import { usd, pct, num, wibDateTime, ago, parsePriceInput } from '../format.js';
import * as L from '../labels.js';
import { touchPct, raceFirst } from '../ltf_core.js';
import { state, ltfModel } from '../store.js';

const pctPlain = (x, d = 1) => pct(x, d, { sign: false });

export function viewLtf() {
  const ltf = ltfModel();
  if (!ltf) {
    return [pageHead(null, null), card({ body: [empty(state.snapStatus === 'loading' ? 'Memuat data engine LTF…' : 'Data engine LTF belum tersedia. ' + (state.snap?.ltf?.error || state.snapError || ''))] })];
  }
  const d = ltf.data;
  return [
    pageHead(d, ltf),
    notice('warning', 'Bukan sinyal entry.', 'Entry LTF mandiri dan shorting sistematis gagal validasi (PRAREG_LTF_V1) dan diblokir permanen. Layar ini hanya HUD risiko dan probabilitas.'),
    h('div', { class: 'row' }, mtfCard(d), noiseCard(d)),
    h('div', { class: 'row' }, ...probabilitySection(d, ltf)),
    h('div', { class: 'row' }, quantileCard(d), touchCard(d)),
  ];
}

function pageHead(d, ltf) {
  const origin = !ltf ? '' : ltf.origin === 'live' ? 'dihitung langsung di perangkat ini' : 'dari snapshot server';
  return h('div', { class: 'page-head' },
    h('h1', null, 'Engine LTF' + (d?.version ? ` · Risk Shield & Probability HUD v${d.version}` : '')),
    h('p', { class: 'sub' }, d ? `Bar 1H ${wibDateTime(d.decision_timestamp_utc)} (${ago(d.decision_timestamp_utc)}) · ${origin}` : 'Keluaran btc_ltf_engine.mjs'));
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
