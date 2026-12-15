// Screen 2 — Derivatif: funding, open interest and long/short per exchange, funding history, options.
import { h } from '../dom.js';
import { card, table, notice, empty } from '../ui.js';
import { mountChart, zeroLineChart } from '../charts.js';
import { num, pct, signed, usd, usdCompact, wibTime, wibShort, wibDateTime, dateId } from '../format.js';
import { EXCHANGES, weightedFunding } from '../derivs_core.js';
import { state, derivsModel, htfModel } from '../store.js';

const funding = x => signed(x, 4, '%');
const FIELD = { oi_24h_chg_pct: 'OI 24 jam', ls_ratio: 'long/short' };
const NAME = Object.fromEntries(EXCHANGES.map(e => [e.id, e.name]));
const list = names => (names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' dan ' + names[names.length - 1]);

export function viewDerivatif(rerender) {
  const m = derivsModel();
  return [
    h('div', { class: 'page-head' }, h('h1', null, 'Derivatif BTC'),
      h('p', { class: 'sub' }, 'Semua angka dari API publik exchange, tanpa API key. Diperbarui tiap 2 menit selama layar ini terbuka.')),
    h('div', { class: 'row' }, exchangeCard(m)),
    h('div', { class: 'row' }, fundingCard(m, rerender)),
    h('div', { class: 'row' }, optionsCard(m)),
  ];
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
    return [name, funding(d.funding_8h_pct), usdCompact(d.oi_usd), pct(d.oi_24h_chg_pct, 1), d.ls_ratio != null ? num(d.ls_ratio, 2) : '–', usdCompact(d.vol_24h_usd)];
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
  const head = radar?.deribit_dvol_iv_pct != null
    ? `DVOL ${num(radar.deribit_dvol_iv_pct, 1)} · skew put − call ${signed(radar.deribit_otm_put_minus_call_skew_pts, 1, ' poin')} (engine HTF)`
    : 'Deribit, bursa opsi BTC terbesar';
  if (!o?.expiries?.length) return card({ title: 'Opsi · Deribit', sub: head, body: [empty('Data opsi belum tersedia.')] });
  const now = Date.now();
  const rows = o.expiries.map(e => {
    const daysLeft = Math.max(0, Math.round((e.expiry_ms - now) / (24 * 3600000)));
    return [
      h('span', { class: 'two two-left' }, dateId(e.expiry_ms), h('small', null, daysLeft === 0 ? 'hari ini' : `${daysLeft} hari lagi`)),
      usd(e.max_pain_usd), e.put_call_oi != null ? num(e.put_call_oi, 2) : '–',
      e.atm_iv_pct != null ? pct(e.atm_iv_pct, 1, { sign: false }) : '–', `${num(e.oi_btc, 0)} BTC`,
    ];
  });
  return card({
    title: 'Opsi · Deribit',
    sub: head,
    cls: 'wide',
    body: [
      table([{ label: 'Kedaluwarsa' }, { label: 'Max pain', num: true }, { label: 'Put/call OI', num: true }, { label: 'IV ATM', num: true }, { label: 'Open interest', num: true }],
        rows, { minWidth: 520, sticky: true, caption: 'Opsi BTC Deribit per tanggal kedaluwarsa' }),
      h('p', { class: 'sub note' }, `Max pain: harga penutupan yang membuat pembeli opsi menerima paling sedikit. Put/call di atas 1 berarti posisi put lebih banyak dari call. Hanya kedaluwarsa dengan minimal 2% dari total ${num(o.total_oi_btc, 0)} BTC yang ditampilkan. Data ${wibDateTime(o.at_ms)}.`),
    ],
  });
}
