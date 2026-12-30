// Screen 2 — Derivatif: funding, open interest, 9-venue funding breadth (v1.23), funding history, & Deribit Active-Band options.
import { h } from '../dom.js';
import { card, chip, kv, table, notice, empty } from '../ui.js';
import { mountChart, zeroLineChart } from '../charts.js';
import { num, pct, signed, usd, usdCompact, wibTime, wibShort, wibDateTime, dateId, ago } from '../format.js';
import * as L from '../labels.js';
import { EXCHANGES, weightedFunding } from '../derivs_core.js';
import { state, derivsModel, htfModel, radarsModel, microModel } from '../store.js';

const funding = x => signed(x, 4, '%');
const FIELD = { oi_24h_chg_pct: 'OI 24 jam', ls_ratio: 'long/short' };
const NAME = Object.fromEntries(EXCHANGES.map(e => [e.id, e.name]));
const VENUE_LABEL = {
  okx: 'OKX', binance: 'Binance', bybit: 'Bybit', bitget: 'Bitget',
  deribit: 'Deribit', hyperliquid: 'Hyperliquid', gate: 'Gate.io', htx: 'HTX', kraken: 'Kraken',
};
const list = names => (names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' dan ' + names[names.length - 1]);

export function viewDerivatif(rerender) {
  const m = derivsModel();
  const lsCard = whaleVsRetailCard();
  return [
    h('div', { class: 'page-head' }, h('h1', null, 'Derivatif BTC'),
      h('p', { class: 'sub' }, 'Semua angka dari API publik exchange, tanpa API key. Diperbarui tiap 2 menit selama layar ini terbuka.')),
    shortTermOiCard() ? h('div', { class: 'row' }, shortTermOiCard()) : null,
    h('div', { class: 'row' }, exchangeCard(m)),
    lsCard ? h('div', { class: 'row' }, lsCard) : null,
    h('div', { class: 'row' }, fundingBreadthCard(m)),
    h('div', { class: 'row' }, fundingCard(m, rerender)),
    h('div', { class: 'row' }, optionsCard(m)),
  ];
}

// ---------- Short-Term Intra-Hour / 1H / 4H / 6H OI & Perp vs Spot Flow Diagnosis ----------
function shortTermOiCard() {
  const rad = radarsModel(), mic = microModel();
  const fl = rad?.data?.intraday_flow;
  if (!fl) return null;
  const oi1 = L.oiRegimeMeta(fl.oi_regime_1h), oi4 = L.oiRegimeMeta(fl.oi_regime_4h);
  const hasLiveOi = fl.oi_regime_live_1h && fl.oi_regime_live_1h !== 'UNAVAILABLE';
  const oiLive = hasLiveOi ? L.oiRegimeMeta(fl.oi_regime_live_1h) : null;
  const asideChip = hasLiveOi && fl.oi_regime_live_1h !== 'FLAT_BALANCED'
    ? chip(oiLive.tone, `Jam ini: ${oiLive.label}`)
    : chip(oi1.tone, oi1.label);
  const drv = L.flowDriverMeta(fl.flow_driver_1h);
  const liveMs = rad?.live_at_ms || mic?.live_at_ms || null;
  const spotLive = fl.spot_delta_live_1h_btc ?? mic?.data?.binance_spot_delta_live_1h_btc;
  return card({
    title: 'Diagnosa kontrak jangka pendek (Jam berjalan · 1 jam · 4 jam · 6 jam)',
    sub: liveMs
      ? `Diperbarui langsung tiap 2 menit (${wibTime(liveMs)}) · membedakan Short Covering vs Long/Short baru masuk`
      : (rad?.at_utc ? `Membedakan Short Covering vs Long/Short baru masuk pada snapshot ${wibDateTime(rad.at_utc)} (${ago(rad.at_utc)})` : 'Perubahan Coin-OI & Perp Taker Delta per jam'),
    aside: asideChip,
    cls: 'wide',
    body: [
      h('p', { class: 'verdict' },
        hasLiveOi
          ? `Jam berjalan: ${oiLive.label} · 1 jam tutup: ${oi1.label} · Penggerak orderflow: ${drv.label}`
          : `1 jam terakhir: ${oi1.label} · Penggerak orderflow: ${drv.label}`),
      kv([
        hasLiveOi ? [
          `Jam berjalan (${fl.oi_source || 'Perp'})`,
          `${pct(fl.price_live_1h_chg_pct, 2)} · ΔOI ${signed(fl.oi_live_1h_chg_btc, 0, ' BTC')} (${pct(fl.oi_live_1h_chg_pct, 2)})`,
          oiLive.label,
        ] : null,
        ['Perubahan harga vs ΔOI 1 jam tutup', `${pct(fl.price_1h_chg_pct, 2)} · ΔOI ${signed(fl.oi_1h_chg_btc, 0, ' BTC')} (${pct(fl.oi_1h_chg_pct, 2)})`, oi1.label],
        ['Perubahan harga vs ΔOI 4 jam tutup', `${pct(fl.price_4h_chg_pct, 2)} · ΔOI ${signed(fl.oi_4h_chg_btc, 0, ' BTC')} (${pct(fl.oi_4h_chg_pct, 2)})`, oi4.label],
        ['Adu PerpΔ vs SpotΔ (1 jam / 4 jam)', `Perp ${signed(fl.perp_delta_1h_btc, 0, ' BTC')} vs Spot ${signed(fl.spot_delta_1h_btc, 0, ' BTC')}`,
          `4 jam: Perp ${signed(fl.perp_delta_4h_btc, 0, ' BTC')} vs Spot ${signed(fl.spot_delta_4h_btc, 0, ' BTC')}${spotLive != null ? ` · berjalan Spot ${signed(spotLive, 0, ' BTC')}` : ''}${fl.perp_delta_live_1h_btc != null ? ` / Perp ${signed(fl.perp_delta_live_1h_btc, 0, ' BTC')}` : ''}`],
        ['OKX OI 6 jam & Taker 1 jam', `OI 6j ${pct(fl.okx_oi_6h_chg_pct ?? mic?.data?.okx_oi_6h_chg_pct, 2)}`,
          (fl.okx_taker_buy_1h_m != null && fl.okx_taker_sell_1h_m != null) ? `taker beli $${num(fl.okx_taker_buy_1h_m, 1)} jt vs jual $${num(fl.okx_taker_sell_1h_m, 1)} jt` : null],
        ['Hyperliquid OI & Prediksi Funding OKX', fl.hl_oi_btc != null ? `${num(fl.hl_oi_btc, 0)} BTC (basis ${signed(fl.hl_basis_usd, 1, ' USD')})` : '–',
          fl.okx_next_funding_8h_pct != null ? `prediksi funding OKX berikutnya ${funding(fl.okx_next_funding_8h_pct)}` : null],
      ]),
    ],
  });
}

// ---------- Per exchange ----------
function exchangeCard(m) {
  if (m.loading) return card({ title: 'Per exchange', body: [empty('Mengambil data dari exchange…')] });
  if (!m.totals) return card({ title: 'Per exchange', body: [empty('Belum ada exchange yang bisa dihubungi. Coba lagi beberapa saat.')] });

  const cols = [{ label: 'Exchange' }, { label: 'Funding 8 jam', num: true }, { label: 'Open interest', num: true },
    { label: 'OI 24 jam', num: true }, { label: 'Long/short akun', num: true }, { label: 'Volume 24 jam', num: true }];
  const rows = m.rows.map(r => {
    const d = r.data;
    const note = r.origin === 'snapshot' ? `snapshot ${wibTime(d.at_ms)}` : r.origin === 'none' ? 'tidak tersedia' : null;
    const name = h('span', { class: 'two two-left' }, r.name, note ? h('small', null, note) : null);
    if (!d) return [name, '–', '–', '–', '–', '–'];
    return [name, funding(d.funding_8h_pct), usdCompact(d.oi_usd), pct(d.oi_24h_pct ?? d.oi_24h_chg_pct, 1), d.ls_ratio != null ? num(d.ls_ratio, 2) : '–', usdCompact(d.vol_24h_usd)];
  });
  const t = m.totals;
  rows.push({ cls: 'row-total', cells: [
    `Total / rata-rata (${t.count})`, funding(t.funding_8h_pct), usdCompact(t.oi_usd),
    t.oi_24h_chg_pct != null ? pct(t.oi_24h_chg_pct, 1) : '–', t.ls_ratio != null ? num(t.ls_ratio, 2) : '–', usdCompact(t.vol_24h_usd),
  ] });

  const next = Math.min(...m.rows.filter(r => r.data?.funding_interval_h === 8 && r.data.next_funding_ms > Date.now()).map(r => r.data.next_funding_ms));
  const missing = m.rows.filter(r => r.origin === 'none').map(r => r.name);
  const stale = m.rows.filter(r => r.origin === 'snapshot').map(r => r.name);
  const filled = m.rows.filter(r => r.filled?.length);

  return card({
    title: 'Per exchange',
    sub: `Kontrak perpetual utama tiap exchange. Funding disetarakan ke periode 8 jam.${isFinite(next) ? ` Funding berikutnya ${wibTime(next)}.` : ''}`,
    cls: 'wide',
    body: [
      table(cols, rows, { minWidth: 620, sticky: true, caption: 'Funding, open interest, long/short dan volume per exchange' }),
      missing.length ? notice('warning', `${list(missing)} tidak bisa dihubungi dari perangkat ini.`, 'Total dan rata-rata dihitung dari exchange yang tersedia saja.') : null,
      h('ul', { class: 'notes' },
        h('li', null, 'Rata-rata funding dan long/short ditimbang dengan open interest. Long/short adalah perbandingan jumlah akun.'),
        h('li', null, 'OI 24 jam dihitung dalam BTC, jadi naik-turun harga tidak ikut terhitung.'),
        h('li', null, 'Tanda – berarti exchange tidak menerbitkan angka itu, atau angkanya tidak bisa dibaca dari perangkat ini.'),
        stale.length ? h('li', null, `${list(stale)}: perangkat ini belum mendapat jawaban, jadi seluruh barisnya dari snapshot server.`) : null,
        filled.map(r => h('li', null, `${r.name}: ${list(r.filled.map(k => FIELD[k]))} dari snapshot server ${wibTime(r.filledAt)}, karena tidak bisa dibaca langsung oleh browser.`))),
    ],
  });
}

// ---------- Multi-Exchange Retail (Account) vs Whale / Top-Trader (Position & Account) L/S ----------
function whaleVsRetailCard() {
  const rad = radarsModel(), mic = microModel();
  const pos = rad?.data?.positioning_ls;
  if (!pos?.venues?.length) return null;

  const reg = L.lsRegimeMeta(pos.regime);
  const liveMs = rad?.live_at_ms || mic?.live_at_ms || null;
  const shortWhaleTxt = pos.whale_short_venues?.length
    ? `Paus pasang posisi Net Short (< 1,00×) di ${list(pos.whale_short_venues)}.`
    : (pos.whale_acc_short_venues?.length
        ? `Mayoritas akun Paus di ${list(pos.whale_acc_short_venues)} condong Short (< 1,00×).`
        : 'Belum ada bursa dengan ukuran posisi Paus Net Short (< 1,00×).');

  const headline = `Median Ritel (${num(pos.retail_count)} bursa): ${pos.retail_median_ls != null ? `${num(pos.retail_median_ls, 2)}× (${num(pos.retail_long_pct, 0)}% akun Long)` : '–'} · Median Ukuran Posisi Paus (${num(pos.whale_pos_count)} bursa): ${pos.whale_pos_median_ls != null ? `${num(pos.whale_pos_median_ls, 2)}× (${num(pos.whale_pos_long_pct, 0)}% posisi Long)` : '–'}. ${shortWhaleTxt}`;

  const fmtLsCell = (ratio, longPct, extra = null) => {
    if (ratio == null) return '–';
    const sub = [
      longPct != null ? `${num(longPct, 0)}% Long` : null,
      ratio < 1.0 ? 'Net Short' : null,
      extra,
    ].filter(Boolean).join(' · ');
    return h('span', { class: 'two' }, `${num(ratio, 2)}×`, sub ? h('small', null, sub) : null);
  };

  const rows = pos.venues.map(v => {
    const srcNote = [
      v.whale_scope || 'khusus akun ritel',
      v.origin === 'live' ? 'langsung 2m' : v.origin === 'snapshot' ? 'snapshot 1j' : 'belum terbaca',
    ].join(' · ');
    const st = L.lsStanceMeta(v.stance);
    return [
      h('span', { class: 'two two-left' }, v.name, h('small', null, srcNote)),
      fmtLsCell(v.retail_ls, v.retail_long_pct),
      fmtLsCell(v.whale_pos_ls, v.whale_pos_long_pct),
      v.whale_acc_ls != null
        ? fmtLsCell(v.whale_acc_ls, null, v.whale_hedged_pct != null ? `${num(v.whale_hedged_pct, 0)}% hedged` : null)
        : '–',
      v.origin === 'none' ? '–' : chip(st.tone, st.label, { strong: false }),
    ];
  });

  rows.push({
    cls: 'row-total',
    cells: [
      `Median lintas bursa`,
      pos.retail_median_ls != null ? `${num(pos.retail_median_ls, 2)}× (${num(pos.retail_count)} bursa)` : '–',
      pos.whale_pos_median_ls != null ? `${num(pos.whale_pos_median_ls, 2)}× (${num(pos.whale_pos_count)} bursa)` : '–',
      '–',
      reg.label,
    ],
  });

  return card({
    title: 'Adu Posisi Ritel (Semua Akun) vs Paus / Whale (Ukuran Posisi) · 6 Bursa',
    sub: liveMs
      ? `Binance, Bybit, Bitget & Gate.io langsung tiap 2 menit (${wibTime(liveMs)}) · OKX & HTX dari snapshot server`
      : 'Gabungan rasio Long/Short akun ritel vs ukuran posisi Top Trader (Whale) lintas bursa',
    aside: chip(reg.tone, reg.label),
    cls: 'wide',
    body: [
      h('p', { class: 'verdict' }, headline),
      table(
        [
          { label: 'Exchange' },
          { label: 'Ritel (Semua Akun)', num: true },
          { label: 'Paus (Ukuran Posisi)', num: true },
          { label: 'Paus (Jumlah Akun)', num: true },
          { label: 'Sikap Paus vs Ritel' },
        ],
        rows,
        { minWidth: 640, sticky: true, caption: 'Perbandingan rasio Long/Short akun ritel dan posisi whale di 6 exchange' }
      ),
      h('ul', { class: 'notes' },
        h('li', null, 'Ritel (Semua Akun) menghitung jumlah kepala (1 akun modal $50 sama bobotnya dengan 1 akun modal $1 juta). Paus (Ukuran Posisi) menghitung total ukuran koin BTC milik 5%–20% trader bermodal terbesar.'),
        h('li', null, 'Angka > 1,00× artinya lebih berat Long; < 1,00× artinya Net Short. Sesuai Hukum #14, ritel baru resmi kapok/kapitulasi di dasar siklus saat L/S ritel anjlok ke ≤ 1,20× pada H+1..+3 pasca-low.'),
        h('li', null, 'Bybit & Bitget tidak mempublikasikan rasio ukuran posisi khusus Whale, HTX hanya mempublikasikan akun Elite/Whale, sedangkan Hyperliquid, Deribit, dan Kraken tidak menerbitkan statistik L/S di API publik.')),
    ],
  });
}

// ---------- 9-Venue Funding Breadth & Split-Funding Diagnostic (Hukum #12, v1.23) ----------
function fundingBreadthCard(m) {
  const rad = radarsModel(), mic = microModel();
  const fb = rad?.data?.funding_breadth_radar || mic?.data?.funding_breadth || null;
  // Merge snapshot 9-venue map with any live browser readings from the 6 main exchanges
  const merged = { ...(fb?.venues_8h_pct || fb?.venues || {}) };
  for (const r of (m?.rows || [])) {
    if (r.origin === 'live' && r.data?.funding_8h_pct != null && isFinite(r.data.funding_8h_pct)) {
      merged[r.id] = r.data.funding_8h_pct;
    }
  }
  const entries = Object.entries(merged).filter(([, v]) => v != null && isFinite(v));
  if (!entries.length) return null;

  entries.sort((a, b) => a[1] - b[1]);
  const vals = entries.map(([, v]) => v);
  const n = vals.length;
  const negNames = entries.filter(([, v]) => v < 0).map(([k]) => VENUE_LABEL[k] || L.tidy(k));
  const negCount = negNames.length;
  const median = n % 2 === 1 ? vals[(n - 1) / 2] : 0.5 * (vals[n / 2 - 1] + vals[n / 2]);
  const reqNeg = n <= 3 ? 2 : Math.ceil(n * 0.60);
  const isSplit = n >= 4 && negCount >= 1 && negCount <= 2 && (negCount / n) < 0.50 && vals[n - 1] >= 0.0055;
  const isBroad = n >= 3 && negCount >= reqNeg && median <= -0.0010;

  const tier = fb?.triggered ? fb.tier
    : isBroad ? 'CONTAGION_BUILDING_WAIT_SPOT'
    : isSplit ? 'SPLIT_FUNDING_BEAR_DOWNSIDE_WHIPSAW'
    : 'NEUTRAL';
  const meta = L.fundingBreadthMeta(tier);

  const explanation = fb?.triggered
    ? `Funding negatif sudah menular ke ${num(negCount)}/${num(n)} bursa DAN Coinbase AS berbalik positif (${signed(fb.cb_prem_bps, 1, ' bps')}) dengan candle 1H hijau — sinyal kuat tutup Short (OOS PF 1,49–1,60).`
    : isBroad
      ? `Mayoritas bursa (${num(negCount)}/${num(n)}, ≥ 60%) sudah funding minus (median ${funding(median)}). Jangan buka Short baru di bawah; tunggu Coinbase AS berbalik ≥ 0 bps & candle 1H hijau sebelum tangkap pantulan.`
      : isSplit
        ? `Hati-hati jebakan Split Funding: baru ${num(negCount)} bursa ritel minus (${negNames.join(', ')}) sementara mayoritas bursa besar masih positif. Dalam sejarah (2020–2026), 72,5%–76,0% tetap lanjut turun dulu dan 44,6% mengalami gergaji dua arah — jangan ketipu beli "short squeeze", tapi jangan pula kejar market-short telat di dasar candle merah.`
        : `Sebaran funding lintas ${num(n)} bursa masih normal/mayoritas positif (${num(n - negCount)} positif, ${num(negCount)} negatif · median ${funding(median)}).`;

  return card({
    title: 'Sebaran funding 9 bursa · Split vs Penularan (Hukum #12)',
    sub: rad?.at_utc ? `Gabungan panel 9 bursa (${wibDateTime(rad.at_utc)}, ${ago(rad.at_utc)}) + bacaan langsung perangkat` : 'Panel lintas bursa floating vs clamp (+0,01%)',
    aside: chip(meta.tone, `${num(negCount)}/${num(n)} minus · ${meta.label}`),
    cls: 'wide',
    body: [
      h('p', { class: 'verdict' }, explanation),
      table(
        [{ label: 'Bursa' }, { label: 'Tipe rumus' }, { label: 'Funding 8 jam', num: true }, { label: 'Status' }],
        entries.map(([id, val]) => {
          const clamped = id === 'binance' || id === 'hyperliquid' || id === 'bybit';
          return [
            VENUE_LABEL[id] || L.tidy(id),
            clamped ? 'Clamp bunga +0,01%' : 'Floating / sensitif ritel',
            funding(val),
            val < 0 ? chip('warning', 'Negatif (shorters bayar)', { strong: false })
              : val >= 0.0085 ? chip('neutral', 'Normal / panas (+0,01%)', { strong: false })
              : chip('info', 'Positif dingin', { strong: false }),
          ];
        }),
        { dense: true, minWidth: 500 }
      ),
    ],
  });
}

// ---------- Funding history ----------
function fundingCard(m, rerender) {
  const weights = Object.fromEntries(m.rows.filter(r => r.data).map(r => [r.id, r.data.oi_usd]));
  const all = weightedFunding(m.hist, weights);
  const title = 'Funding rata-rata tertimbang OI';
  if (!all) return card({ title, body: [empty('Riwayat funding belum tersedia.')] });

  const days = state.fundingDays, from = Math.max(0, all.t.length - days * 3);
  const t = all.t.slice(from), v = all.v.slice(from), count = all.count.slice(from);
  const neg = v.filter(x => x < 0).length;
  const mean = v.reduce((s, x) => s + x, 0) / v.length;

  const range = h('div', { class: 'segctl', role: 'group', 'aria-label': 'Rentang waktu' }, [7, 30, 90].map(d =>
    h('button', { type: 'button', 'aria-pressed': String(d === days), onClick: () => { state.fundingDays = d; rerender(); } }, `${d} hari`)));

  const chartBox = h('div', { class: 'chart' });
  mountChart(chartBox, zeroLineChart({
    t, v, fmtY: x => num(x, 3) + '%', fmtTip: funding,
    label: `Funding rata-rata tertimbang open interest, ${days} hari terakhir, dalam persen per 8 jam. Terakhir ${funding(v[v.length - 1])}.`,
  }));

  // The table is only built when someone opens it: 90 days is 270 rows.
  const holder = h('div');
  const fillTable = () => holder.replaceChildren(table(
    [{ label: 'Periode berakhir (WIB)' }, { label: 'Funding 8 jam', num: true }, { label: 'Exchange', num: true }],
    t.map((ts, i) => [wibShort(ts), funding(v[i]), num(count[i])]).reverse(), { dense: true }));
  const details = h('details', { class: 'tableview', open: state.fundingTableOpen,
    onToggle: e => { state.fundingTableOpen = e.target.open; if (e.target.open && !holder.firstChild) fillTable(); } },
    h('summary', null, 'Lihat sebagai tabel'), holder);
  if (state.fundingTableOpen) fillTable();

  return card({
    title,
    sub: `% per 8 jam · ${days} hari terakhir · negatif di ${num(neg)} dari ${num(v.length)} periode · rata-rata ${funding(mean)}`,
    aside: range,
    cls: 'wide',
    body: [
      chartBox,
      h('p', { class: 'sub note' }, `Dari ${list(all.ids.map(id => NAME[id]))}, ditimbang dengan open interest saat ini. Periode terakhir berakhir ${wibDateTime(t[t.length - 1])}; periode berjalan belum masuk.`),
      details,
    ],
  });
}

// ---------- Options ----------
function optionsCard(m) {
  const o = m.options, radar = htfModel()?.data?.options_and_smart_money_radar;
  const maj = radar?.deribit_major_expiry || radarsModel()?.data?.options_expiry_pin || null;
  const head = radar?.deribit_dvol_iv_pct != null
    ? `DVOL ${num(radar.deribit_dvol_iv_pct, 1)} · skew put − call ${signed(radar.deribit_otm_put_minus_call_skew_pts, 1, ' poin')} (engine HTF)`
    : 'Deribit, bursa opsi BTC terbesar';
  if (!o?.expiries?.length && !maj?.active_band_max_pain_usd) {
    return card({ title: 'Opsi · Deribit', sub: head, body: [empty('Data opsi belum tersedia.')] });
  }
  const now = Date.now();
  const rows = (o?.expiries || []).map(e => {
    const daysLeft = Math.max(0, Math.round((e.expiry_ms - now) / (24 * 3600000)));
    return [
      h('span', { class: 'two two-left' }, dateId(e.expiry_ms), h('small', null, daysLeft === 0 ? 'hari ini' : `${daysLeft} hari lagi`)),
      usd(e.max_pain_usd), e.put_call_oi != null ? num(e.put_call_oi, 2) : '–',
      e.atm_iv_pct != null ? pct(e.atm_iv_pct, 1, { sign: false }) : '–', `${num(e.oi_btc, 0)} BTC`,
    ];
  });
  const pinActive = Boolean(maj?.pin_window_36h_active || maj?.pin_window_active);
  return card({
    title: 'Opsi · Deribit',
    sub: head,
    aside: maj?.expiry_code ? chip(pinActive ? 'warning' : 'info', pinActive ? `Gamma-Pin 36j · ${maj.expiry_code}` : `Expiry utama · ${maj.expiry_code}`) : null,
    cls: 'wide',
    body: [
      maj?.active_band_max_pain_usd ? kv([
        [`Jatuh tempo besar (${maj.expiry_code})`, L.expiryTier(maj.tier), maj.hours_to_expiry != null ? `sisa ${num(maj.hours_to_expiry, 1)} jam (15:00 WIB)${pinActive ? ' · rentang biasanya menyempit & rawan fakeout' : ''}` : null],
        ['Active-Band Max Pain (±25% harga spot)', usd(maj.active_band_max_pain_usd), maj.full_max_pain_usd ? `full-chain ${usd(maj.full_max_pain_usd)} (terdistorsi strike lama)` : null],
        ['Benteng Put Wall bawah / Call Wall atas', `${usd(maj.put_wall_below_usd)} / ${usd(maj.call_wall_above_usd)}`, maj.nearest_call_magnet_usd ? `magnet Call terdekat ${usd(maj.nearest_call_magnet_usd)}` : null],
      ]) : null,
      rows.length ? table([{ label: 'Kedaluwarsa' }, { label: 'Max pain penuh', num: true }, { label: 'Put/call OI', num: true }, { label: 'IV ATM', num: true }, { label: 'Open interest', num: true }],
        rows, { minWidth: 520, sticky: true, caption: 'Opsi BTC Deribit per tanggal kedaluwarsa' }) : null,
      o ? h('p', { class: 'sub note' }, `Active-Band Max Pain hanya menghitung strike di dalam ±25% harga sekarang agar tidak tertarik strike warisan siklus puncak. Tabel di bawah menampilkan semua kedaluwarsa ≥ 2% dari total ${num(o.total_oi_btc, 0)} BTC. Data ${wibDateTime(o.at_ms)}.`) : null,
    ],
  });
}
