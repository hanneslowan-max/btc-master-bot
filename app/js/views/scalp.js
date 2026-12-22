// Screen — Engine Scalp: 15m Trigger + 1H/4H Anchor Two-Way (LONG & SHORT) Orderflow Scalper.
import { h } from '../dom.js';
import { card, chip, kv, table, meter, check, notice, empty } from '../ui.js';
import { usd, pct, num, signed, wibDateTime, ago, idText } from '../format.js';
import { state, scalpModel } from '../store.js';

const pctPlain = (x, d = 2) => pct(x, d, { sign: false });

export function viewScalp() {
  const sc = scalpModel();
  if (!sc) {
    const loading = state.scalpLiveStatus === 'loading' || state.snapStatus === 'loading';
    const err = state.scalpLiveError || state.snap?.scalp?.error || state.snapError || '';
    return [
      pageHead(null, null),
      card({ body: [empty(loading ? 'Memuat data candle 15m & orderflow lintas bursa…' : 'Data Engine Scalp belum tersedia. ' + err)] }),
    ];
  }
  const d = sc.data;
  return [
    pageHead(d, sc),
    signalBanner(d),
    h('div', { class: 'row' }, activePlanCard(d), triggerZonesCard(d)),
    h('div', { class: 'row' },
      playbookCard(
        'Playbook LONG · Panic Liquidation Snapback',
        'Tangkap pantulan elastis saat likuidasi waterfall melar <= −2,45% di bawah 1H EMA20 dan diserap spot taker.',
        d.readiness?.long_score ?? 0,
        d.readiness?.long_max ?? 6,
        d.readiness?.long_checks ?? [],
        'good'
      ),
      playbookCard(
        'Playbook SHORT · Offshore Squeeze Fade',
        'Fade reli perp offshore yang melar saat 4H Supertrend TURUN, institusi AS (Coinbase) aktif jualan, & funding aman.',
        d.readiness?.short_score ?? 0,
        d.readiness?.short_max ?? 6,
        d.readiness?.short_checks ?? [],
        'critical'
      )
    ),
    h('div', { class: 'row' }, orderflowCard(d), governanceCard()),
  ];
}

function pageHead(d, sc) {
  const origin = !sc ? '' : sc.origin === 'live' ? 'dihitung langsung di perangkat ini' : 'dari snapshot server';
  const busy = state.scalpLiveStatus === 'loading';
  return h('div', { class: 'page-head' },
    h('h1', null, 'Engine Scalp' + (d?.version ? ` · 15m + 1H/4H Orderflow v${d.version}` : '')),
    h('p', { class: 'sub' }, d
      ? `Close 15m ${wibDateTime(d.decision_timestamp_utc)} (${ago(d.decision_timestamp_utc)}) · ${origin}`
      : 'Keluaran btc_scalp_engine.mjs'),
    h('button', {
      type: 'button',
      class: 'btn',
      style: { marginLeft: 'auto', minHeight: '32px', fontSize: '12px' },
      disabled: busy,
      onClick: () => document.dispatchEvent(new CustomEvent('app:refresh-scalp')),
    }, busy ? 'Memperbarui…' : 'Perbarui 15m'));
}

function signalBanner(d) {
  if (d.signal === 'A_PLUS_LONG') {
    return notice('good', 'SINYAL SCALP A+ LONG AKTIF (6/6 Gerbang Lulus).',
      'Dislokasi likuidasi <= −2,45% di bawah 1H EMA20 telah terkonfirmasi berbalik arah dengan serapan spot positif pada penutupan bar 15m ini.');
  }
  if (d.signal === 'A_PLUS_SHORT') {
    return notice('critical', 'SINYAL SCALP A+ SHORT AKTIF (6/6 Gerbang Lulus).',
      'Reli perp offshore di dalam tren turun 4H ditolak oleh penjualan institusi AS (Coinbase) dan patah di bawah EMA20 15m.');
  }
  if (d.signal === 'WATCH_LONG_BUILDING') {
    return notice('warning', 'Siaga Pantau LONG (Dislokasi Aktif).',
      'Harga sudah masuk zona diskon likuidasi di bawah 1H EMA20. Tunggu candle 15m ditutup hijau kuat (Higher-Low + Spot Taker Delta positif) sebelum eksekusi.');
  }
  if (d.signal === 'WATCH_SHORT_BUILDING') {
    return notice('warning', 'Siaga Pantau SHORT (Reli Melar di 4H Turun).',
      'Reli mulai jenuh beli di tengah penjualan Coinbase AS. Tunggu candle 15m patah ke bawah EMA20 dengan Spot Taker Delta jual sebelum eksekusi.');
  }
  return notice('info', 'Disiplin Sniper A+ (2 Arah Long & Short).',
    'Mesin sengaja diam di area chop tengah agar modal tidak terkikis fee 0,12%. Notifikasi Telegram 24/7 otomatis berbunyi hanya saat skor mencapai 6/6.');
}

function signalChip(d) {
  if (d.signal === 'A_PLUS_LONG') return chip('good', 'SINYAL A+ LONG · 6/6');
  if (d.signal === 'A_PLUS_SHORT') return chip('critical', 'SINYAL A+ SHORT · 6/6');
  if (d.signal === 'WATCH_LONG_BUILDING') return chip('warning', `SIAGA LONG · ${d.readiness?.long_score ?? 0}/6`);
  if (d.signal === 'WATCH_SHORT_BUILDING') return chip('warning', `SIAGA SHORT · ${d.readiness?.short_score ?? 0}/6`);
  return chip('neutral', 'MENUNGGU SETUP A+');
}

function activePlanCard(d) {
  const tp = d.trade_plan;
  if (!tp) {
    const r = d.regime_context || {}, m = d.metrics_15m || {};
    return card({
      title: 'Rencana Eksekusi Scalp Saat Ini',
      sub: 'Timeframe pemicu 15m · Anchor 1H EMA20 & 4H Supertrend',
      aside: signalChip(d),
      cls: 'wide',
      body: [
        h('p', { class: 'verdict' }, 'Belum ada sinyal eksekusi (FLAT / Menunggu Dislokasi ±2,45%).'),
        kv([
          ['Harga spot saat ini', h('span', { 'data-live': 'price-cell' }, usd(d.live_spot_usd))],
          ['Close 15m terakhir', usd(d.closed_15m_usd)],
          ['Jarak ke magnet 1H EMA20', pct(m.stretch_1h_ema20_pct, 2), `1H EMA20 di ${usd(r.ema20_1h_usd)}`],
          ['Anchor 4H Supertrend(10,3)', r.htf_4h_supertrend === 'UP' ? 'NAIK (UP)' : 'TURUN (DOWN)',
            r.htf_4h_supertrend_line_usd ? `garis ST ${usd(r.htf_4h_supertrend_line_usd)}` : null],
          ['Izin arah SHORT oleh 4H', r.short_allowed_by_4h ? 'Diizinkan (4H Turun)' : 'Diblokir (4H masih Naik)'],
          ['Rezim makro harian', r.macro_daily_regime === 'BULL_MACRO' ? 'Bull Makro (>= EMA200D)' : 'Bear Makro (< EMA200D)',
            r.ema200d_usd ? `EMA200D ${usd(r.ema200d_usd)}` : null],
        ]),
      ],
    });
  }

  const isLong = tp.direction === 'LONG';
  return card({
    title: `Rencana Eksekusi ${isLong ? 'LONG' : 'SHORT'} (${tp.grade})`,
    sub: idText(tp.playbook_title),
    aside: signalChip(d),
    cls: 'wide',
    body: [
      h('p', { class: 'verdict verdict-lg' },
        `${isLong ? 'LONG' : 'SHORT'} di ${usd(tp.entry_usd)} · SL ${usd(tp.stop_loss_usd)} · TP ${usd(tp.take_profit_usd)}`),
      kv([
        ['Area Entry (Close 15m)', usd(tp.entry_usd), `spot live ${usd(d.live_spot_usd)}`],
        ['Stop-Loss Ketat (Wajib)', usd(tp.stop_loss_usd), `${isLong ? '−' : '+'}${pctPlain(tp.stop_loss_pct)} dari entry`],
        ['Take-Profit Utama', usd(tp.take_profit_usd), `+${pctPlain(tp.take_profit_pct)} (magnet 1H EMA20 ${usd(tp.magnet_1h_ema20_usd)})`],
        ['Aturan Exit Cepat (Mean-Snap)', idText(tp.early_rsi_snap_exit)],
        ['Batas Waktu Hold Maksimal', `${num(tp.max_hold_hours, 1)} jam`, `${tp.max_hold_bars_15m} candle 15m`],
        ['Net R:R (Setelah Fee 0,12%)', `${num(tp.net_rr, 2)}x`, `net TP ${pct(tp.net_tp_pct, 2)} vs net SL ${pct(tp.net_sl_pct, 2)}`],
        ['Batas Invalidation', idText(tp.invalidation_note)],
      ]),
    ],
  });
}

function triggerZonesCard(d) {
  const rd = d.readiness || {}, r = d.regime_context || {}, m = d.metrics_15m || {};
  const px = d.closed_15m_usd || d.live_spot_usd || 0;
  const distLong = (px > 0 && rd.long_trigger_zone_usd)
    ? ((rd.long_trigger_zone_usd / px) - 1) * 100
    : null;
  const distShort = (px > 0 && rd.short_trigger_zone_usd)
    ? ((rd.short_trigger_zone_usd / px) - 1) * 100
    : null;

  return card({
    title: 'Peta Pemicu Harga A+',
    sub: 'Batas harga minimal agar syarat Fee-Barrier (±2,45% vs 1H EMA20) aktif',
    body: [
      kv([
        ['Magnet 1H EMA20', usd(r.ema20_1h_usd), `posisi sekarang ${pct(m.stretch_1h_ema20_pct, 2)}`],
        ['Garis 15m EMA20', usd(r.ema20_15m_usd), `pemicu patah momentum 15m`],
        ['Zona Pantau LONG (<=)', usd(rd.long_trigger_zone_usd),
          distLong != null ? (distLong >= 0 ? 'Sudah di dalam zona diskon' : `${pct(distLong, 2)} dari harga sekarang`) : null],
        ['Zona Pantau SHORT (>=)', rd.short_trigger_zone_usd ? usd(rd.short_trigger_zone_usd) : 'Diblokir (4H Naik)',
          distShort != null ? (distShort <= 0 ? 'Sudah di dalam zona jenuh beli' : `${pct(distShort, 2)} dari harga sekarang`) : 'menunggu 4H Supertrend flip turun'],
        ['Skor Kesiapan LONG', `${rd.long_score ?? 0} / ${rd.long_max ?? 6} gerbang`],
        ['Skor Kesiapan SHORT', `${rd.short_score ?? 0} / ${rd.short_max ?? 6} gerbang`],
      ]),
    ],
  });
}

function playbookCard(title, sub, score, maxScore, checks, activeTone) {
  const pctScore = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
  const tone = score === maxScore ? activeTone : score >= 4 ? 'warning' : 'neutral';
  return card({
    title,
    sub,
    aside: chip(tone, `${score}/${maxScore} lulus`),
    body: [
      h('div', { class: 'score' },
        h('span', { class: 'score-num tnum' }, String(score)),
        h('span', { class: 'score-of' }, `/ ${maxScore} syarat terkonfirmasi`)),
      meter(pctScore, tone, `${title}: ${score} dari ${maxScore}`),
      h('ul', { class: 'checks' }, checks.map(c => check(!!c.ok, idText(c.label)))),
    ],
  });
}

function orderflowCard(d) {
  const m = d.metrics_15m || {}, of = d.orderflow_cross_venue || {}, r = d.regime_context || {};
  const venues = Array.isArray(of.venues_funding) && of.venues_funding.length
    ? of.venues_funding.map(v => `${v.venue} ${pct(v.rate_8h_pct, 4)}`).join(' · ')
    : null;
  return card({
    title: 'Mikrostruktur 15m & Orderflow Lintas Bursa',
    sub: 'Bacaan kausal 0-lookahead dari Spot Taker Delta, Coinbase AS, dan Perp Funding',
    cls: 'wide',
    body: [
      kv([
        ['Spot Taker Delta 15m (Z-Score)', signed(m.spot_delta_15m_z24h, 2, 'σ'),
          `${signed(m.spot_delta_15m_btc, 1, ' BTC')} · terendah 90m ${signed(m.min_spot_delta_z_90m, 2, 'σ')}`],
        ['Rasio Volume 15m vs Rata2 24j', `${num(m.vol_ratio_15m_vs_24h, 2)}x`,
          `puncak 90m ${num(m.max_vol_ratio_90m, 2)}x`],
        ['RSI(14) 15m / 1H', `${num(m.rsi_15m, 1)} / ${num(m.rsi_1h, 1)}`,
          `rentang 90m RSI 15m: ${num(m.min_rsi_15m_90m, 1)} – ${num(m.max_rsi_15m_90m, 1)}`],
        ['Posisi Close dlm Candle 15m', pctPlain(m.close_pos_in_bar_pct, 0),
          `ATR(20) 15m ${usd(m.atr_15m_usd)} (${pctPlain(m.atr_15m_pct, 2)})`],
        ['Perubahan & Rentang 24 Jam', pct(m.ret_24h_pct, 2),
          `${usd(m.range_24h_low_usd)} – ${usd(m.range_24h_high_usd)}`],
        ['Coinbase Premium (4H / Live)', signed(of.cb_prem_4h_bps, 1, ' bps'),
          `live ${signed(of.cb_prem_live_bps, 1, ' bps')} · pemulihan 12j ${signed(of.cb_prem_improve12h_bps, 1, ' bps')}`],
        ['Funding Perp 8H Lintas Bursa', of.fund_latest_8h_pct != null ? pct(of.fund_latest_8h_pct, 4) : '–',
          venues || `16j min ${pct(of.fund_min16h_8h_pct, 4)} / maks ${pct(of.fund_max16h_8h_pct, 4)}`],
        ['Supertrend 4H / 1H / 15m', `${r.htf_4h_supertrend} / ${r.ltf_1h_supertrend} / ${r.ltf_15m_supertrend}`],
      ]),
    ],
  });
}

function governanceCard() {
  const rows = [
    ['Out-of-Sample (2024H2–2026)', '26', '73,1%', '2,92', '+13,09%', '−4,42%'],
    ['Bull Market (2024–2025)', '18', '66,7%', '2,09', '+7,18%', '−4,42%'],
    ['Bear Market (2026)', '9', '88,9%', '33,46', '+7,79%', '−0,24%'],
    ['Playbook LONG Saja (5 Thn)', '62', '54,8%', '1,37', '+10,43%', '−7,29%'],
    ['Playbook SHORT Saja (5 Thn)', '13', '69,2%', '1,73', '+4,15%', '−1,47%'],
    { cls: 'row-total', cells: ['Penuh 5 Tahun (2022–2026)', '75', '57,3%', '1,43', '+14,58%', '−7,42%'] },
  ];
  return card({
    title: 'Validasi Walk-Forward 5 Tahun (Net Fee 0,12%)',
    sub: '180.245 candle 15m (2022–2026) · SL dicek konservatif sebelum TP · Lulus 27/27 sel L7 Plateau',
    body: [
      table(
        [
          { label: 'Periode Uji' },
          { label: 'Trade', num: true },
          { label: 'Win Rate', num: true },
          { label: 'PF Net', num: true },
          { label: 'Total Net', num: true },
          { label: 'Max DD', num: true },
        ],
        rows,
        { dense: true, minWidth: 460 }
      ),
      h('p', { class: 'sub' },
        'Strategi yang diblokir permanen karena gagal OOS setelah fee 0,12%: scalping breakout 15m (>55% fakeout wick, PF 0,55), beli dip dangkal <2,0% tanpa fee-barrier 1H EMA20 (PF 0,87), dan short melawan 4H Supertrend UP atau saat funding minus dalam < −0,0025% (PF 0,31).'),
    ],
  });
}
