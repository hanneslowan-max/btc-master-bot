// Screen 5 — Notifikasi: the LTF brief and the weekly map, written by fixed rules (no AI) from the
// engines' numbers, the history of fired triggers, and a "copy for Gemini" button.
import { h } from '../dom.js';
import { card, chip, kv, table, notice, empty } from '../ui.js';
import { usd, pct, num, wibDateTime, wibTime, wibShort, dateId } from '../format.js';
import * as L from '../labels.js';
import { ltfBrief, weeklyMap, briefText, geminiPrompt, weekStart, RULE_DOCS } from '../brief_core.js';
import { state, factsNow } from '../store.js';

const share = (x, d = 0) => pct(x, d, { sign: false });
const weight = x => share(x, Number.isInteger(x) ? 0 : 1);
const GEMINI_URL = 'https://gemini.google.com/app';

// "**bold**" marks -> <strong>. Everything else stays a text node, so data can never inject markup.
const rich = text => String(text ?? '').split('**').map((part, i) => (i % 2 ? h('strong', null, part) : part));

// A <details> that remembers whether it is open across data refreshes.
function keep(key, summary, body, cls = 'tableview') {
  return h('details', { class: cls, open: !!state.notifOpen[key], onToggle: e => { state.notifOpen[key] = e.target.open; } },
    h('summary', null, summary), body);
}

export function viewNotifikasi(rerender) {
  const tab = state.notifTab === 'weekly' ? 'weekly' : 'ltf';
  const f = factsNow();
  const tabs = h('div', { class: 'segctl segctl-page', role: 'group', 'aria-label': 'Jenis tulisan' },
    [['ltf', 'Brief LTF'], ['weekly', 'Peta mingguan']].map(([id, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(id === tab), onClick: () => { state.notifTab = id; rerender(); } }, label)));
  return [
    h('div', { class: 'page-head' }, h('h1', null, 'Notifikasi'),
      h('p', { class: 'sub' }, 'Ditulis otomatis dengan aturan tetap dari angka engine, tanpa AI. Untuk versi narasi, salin ke aplikasi Gemini.')),
    tabs,
    ...(tab === 'ltf' ? ltfTab(f) : weeklyTab(f)),
  ];
}

const waiting = () => [card({ body: [empty(state.snapStatus === 'loading' ? 'Memuat data engine…' : 'Data engine LTF belum tersedia, jadi tulisan belum bisa disusun. ' + (state.snap?.ltf?.error || state.snapError || ''))] })];

// ---------- Copy buttons ----------
function actions(primaryLabel, getPrompt, plainLabel, getPlain) {
  const status = h('span', { class: 'sr', role: 'status' });
  const fallback = h('div', { hidden: true });
  const button = (label, getText, cls) => {
    const btn = h('button', { type: 'button', class: 'btn ' + cls }, label);
    btn.addEventListener('click', async () => {
      const text = getText();
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch { ok = false; }
      if (ok) {
        fallback.hidden = true;
        btn.textContent = 'Tersalin'; status.textContent = `${label}: tersalin.`;
        setTimeout(() => { btn.textContent = label; status.textContent = ''; }, 2000);
        return;
      }
      // Clipboard access can be refused; then the text is shown so it can be copied by hand.
      const box = h('textarea', { class: 'copybox', readonly: true, rows: 8, 'aria-label': label });
      box.value = text;
      fallback.replaceChildren(h('p', { class: 'sub' }, 'Browser menolak menyalin otomatis. Teksnya sudah dipilih di kotak ini, tinggal salin:'), box);
      fallback.hidden = false;
      box.focus(); box.select();
    });
    return btn;
  };
  return h('div', { class: 'copy' },
    h('div', { class: 'actions' },
      button(primaryLabel, getPrompt, 'btn-primary'), button(plainLabel, getPlain, ''),
      h('a', { class: 'more', href: GEMINI_URL, target: '_blank', rel: 'noopener' }, 'Buka Gemini')),
    h('p', { class: 'sub' }, 'Tombol pertama menyalin instruksi gaya, lembar fakta lengkap, dan draf ini. Tempel di aplikasi Gemini untuk mendapat versi narasinya.'),
    status, fallback);
}

// ---------- LTF brief ----------
function briefBody(br, key) {
  const list = items => h('ul', { class: 'brief-list' }, items.map(i => h('li', null, rich(i.text ?? i))));
  const side = (n, sd, k) => [
    h('h3', null, `${n}. ${sd.title}`),
    sd.items.length ? list(sd.items) : h('p', { class: 'sub' }, sd.empty),
    sd.more?.length ? keep(`${key}:${k}`, `Lihat ${num(sd.more.length)} lainnya`, list(sd.more)) : null,
  ];
  return [
    h('p', { class: 'brief-lead' }, rich(br.lead)),
    h('p', { class: 'brief-verdict' }, h('strong', null, 'Kesimpulan: '), rich(br.verdict)),
    side(1, br.pros, 'up'), side(2, br.cons, 'dn'),
    h('h3', null, 'Penentu berikutnya'),
    br.deciders.length ? list(br.deciders) : h('p', { class: 'sub' }, 'Tidak ada level penentu yang bisa dihitung dari data saat ini.'),
    h('h3', null, 'Sikap paling aman'), list(br.stance),
    h('p', { class: 'sub' }, br.footer),
  ];
}

function ltfTab(f) {
  if (!f) return waiting();
  const br = ltfBrief(f), cal = state.notif.calendar;
  const main = card({
    title: br.headline,
    sub: `Brief LTF · disusun ${wibDateTime(br.at_ms)} · bar 1H ${wibTime(br.bar_utc)}`,
    aside: chip('info', 'Template, bukan AI', { strong: false }),
    cls: 'wide brief',
    body: [
      actions('Salin untuk Gemini', () => geminiPrompt('ltf', f, br, cal), 'Salin brief', () => briefText(br)),
      ...briefBody(br, 'live'),
    ],
  });
  return [
    h('div', { class: 'row' }, main, h('div', { class: 'col' }, oddsCard(f, br), engineCard(f), sourceCard(f))),
    h('div', { class: 'row' }, historyCard()),
    h('div', { class: 'row' }, rulesCard()),
  ];
}

function oddsCard(f, br) {
  const title = 'Peluang dari engine';
  const rows = br.deciders.map(d => {
    const t = hrs => { const p = f.touch(d.level, hrs); return p == null ? '–' : share(p); };
    return [h('span', { class: 'two two-left' }, `Sentuh ${usd(d.level)}`, h('small', null, `${pct(((d.level / f.price) - 1) * 100, 1)} dari harga`)), t(24), t(48), t(168)];
  });
  if (!rows.length || f.touch(br.deciders[0].level, 24) == null) {
    return card({ title, body: [empty('Peluang muncul setelah engine LTF selesai dimuat di perangkat ini.')] });
  }
  const up = br.deciders.find(d => d.side === 'up'), dn = br.deciders.find(d => d.side === 'dn');
  const race = up && dn ? f.race(up.level, dn.level) : null;
  const upFirst = race ? Math.round(race.up) : null;
  return card({
    title,
    sub: `Peluang menyentuh dua level penentu, dihitung dari harga ${usd(f.price)}.`,
    body: [
      table([{ label: 'Level' }, { label: '24 jam', num: true }, { label: '48 jam', num: true }, { label: '7 hari', num: true }], rows, { dense: true }),
      race ? h('div', { class: 'race' },
        h('h3', null, 'Mana yang tersentuh dulu'),
        h('div', { class: 'segbar', 'aria-hidden': 'true' }, h('div', { class: 'seg seg-1', style: { flexGrow: upFirst } }), h('div', { class: 'seg seg-2', style: { flexGrow: 100 - upFirst } })),
        h('div', { class: 'legend legend-split' },
          h('span', null, h('i', { class: 'key key-rect seg-1' }), `${usd(up.level)} dulu ${share(upFirst)}`),
          h('span', null, h('i', { class: 'key key-rect seg-2' }), `${usd(dn.level)} dulu ${share(100 - upFirst)}`)),
        h('p', { class: 'sub' }, 'Hitungan tanpa arah: level yang lebih dekat selalu lebih mungkin tersentuh dulu.')) : null,
    ],
  });
}

function engineCard(f) {
  const hd = f.htf;
  if (!hd) return card({ title: 'Aksi resmi mesin', body: [empty('Data engine HTF belum tersedia.')] });
  return card({
    title: 'Aksi resmi mesin',
    sub: 'Keputusan posisi hanya dari engine HTF. Brief di sebelah ini konteks risiko.',
    body: [
      kv([
        hd.trade ? ['Buku Trade', `${weight(hd.trade.pct)} BTC`, L.tradeAction(hd.trade.action).label] : null,
        hd.invest ? ['Buku Invest', `${weight(hd.invest.pct)} BTC`, L.investRegimeShort(hd.invest.regime)] : null,
        hd.bear ? ['Bear Radar', chip(L.lightTone(hd.bear.light), `${num(hd.bear.score)} · ${L.lightLabel(hd.bear.light)}`)] : null,
      ]),
      h('a', { class: 'more', href: '#/htf' }, 'Lihat Engine HTF'),
    ],
  });
}

function sourceCard(f) {
  const m = f.meta || {};
  const price = m.priceKind === 'live' ? 'Langsung' : m.priceKind === 'close15m' ? 'Close 15 menit terakhir' : 'Close terakhir dari engine';
  return card({
    title: 'Asal data tulisan ini',
    body: [
      kv([
        ['Harga', price],
        ['Engine LTF', m.ltfOrigin === 'live' ? 'Dihitung di perangkat ini' : 'Snapshot server', `bar 1H ${wibTime(f.bar_utc)}`],
        ['Engine HTF', f.htf ? `Snapshot ${wibDateTime(f.htf.at_ms)}` : 'Tidak tersedia'],
        ['Derivatif', f.derivsAt ? `${m.derivsLive ? 'Langsung dari exchange' : 'Snapshot server'}` : 'Tidak tersedia', f.derivsAt ? wibTime(f.derivsAt) : null],
        ['Coinbase Premium', f.cb ? `${f.cb.src === 'perangkat' ? 'Dibaca perangkat ini' : f.cb.src === 'snapshot' ? 'Snapshot server' : 'Engine HTF'}` : 'Tidak tersedia', f.cb?.at_ms ? wibTime(f.cb.at_ms) : null],
        ['Arus 1 jam dan trader besar', m.hourlyFresh ? 'Snapshot server' : 'Tidak dipakai', m.hourlyFresh ? wibTime(m.microAt) : 'snapshot lebih tua dari 90 menit'],
      ]),
      h('button', { type: 'button', class: 'btn', onClick: () => document.dispatchEvent(new CustomEvent('app:refresh-notif')) }, 'Perbarui data'),
    ],
  });
}

function historyCard() {
  const n = state.notif, title = 'Riwayat pemicu';
  const sub = 'Aturan pemicunya sama dengan alert Telegram (jeda 6 jam per jenis), dicek setiap data situs diperbarui.';
  if (!n.briefs) return card({ title, sub, cls: 'wide', body: [empty(n.briefsError ? `Riwayat belum terbaca (${n.briefsError}).` : 'Memuat riwayat…')] });
  const items = n.briefs.items;
  const checked = h('p', { class: 'sub' }, `Pengecekan terakhir ${wibDateTime(n.briefs.updated_utc)}.`);
  if (!items.length) return card({ title, sub, cls: 'wide', body: [empty('Belum ada pemicu yang tercatat sejak fitur ini aktif.'), checked] });
  return card({
    title, sub, cls: 'wide',
    body: [
      h('div', { class: 'hist' }, items.map(it => keep(`hist:${it.id}`,
        [h('span', { class: 'hist-when' }, wibShort(it.at_ms)), h('span', { class: 'hist-what' }, it.brief?.headline || it.triggers?.[0]?.title || 'Pemicu')],
        h('div', { class: 'brief hist-body' },
          h('ul', { class: 'notes' }, (it.triggers || []).map(t => h('li', null, `${t.title}${t.detail ? ' — ' + t.detail : ''}`))),
          it.brief ? briefBody(it.brief, `hist:${it.id}`) : null), 'hist-item'))),
      checked,
    ],
  });
}

function rulesCard() {
  return card({
    title: 'Aturan template',
    sub: 'Setiap kalimat brief berasal dari salah satu aturan ini. Angka ambangnya bisa diubah.',
    cls: 'wide',
    body: [keep('rules', `Lihat ${num(RULE_DOCS.length)} aturan`,
      table([{ label: 'Data' }, { label: 'Ambang' }, { label: 'Yang ditulis' }], RULE_DOCS.map(r => [r[0], r[1], r[2]]), { minWidth: 640, sticky: true, caption: 'Aturan template brief LTF' }))],
  });
}

// ---------- Weekly map ----------
function weeklyTab(f) {
  if (!f) return waiting();
  const n = state.notif, cal = n.calendar;
  const wm = weeklyMap(f, cal);
  const calNote = !cal
    ? notice('warning', n.calendarError ? 'Kalender tidak terbaca.' : 'Memuat kalender…', n.calendarError ? `Peta di bawah hanya berisi level engine dan expiry opsi (${n.calendarError}).` : '')
    : wm.calendar.updated && wm.calendar.updated < weekStart(wm.at_ms)
      ? notice('warning', `Kalender terakhir diperbarui ${dateId(wm.calendar.updated)}.`, 'Acara minggu ini mungkin belum dimasukkan.')
      : wm.calendar.count === 0 ? notice('info', 'Belum ada acara minggu ini di kalender.', 'Peta di bawah hanya berisi level engine dan expiry opsi.') : null;

  const dayBlock = (d, i) => h('section', { class: 'day' },
    h('div', { class: 'day-head' }, h('h3', null, `${i + 1}. ${d.label}`), d.climax ? chip('warning', 'Hari paling padat') : null),
    d.items.length ? h('ul', { class: 'brief-list' }, d.items.map(it => h('li', null, rich(it.head), it.lines.map(l => h('span', { class: 'line' }, rich(l))))))
      : h('p', { class: 'sub' }, 'Tidak ada acara di kalender.'),
    d.paths?.up ? h('p', { class: 'path' }, rich(d.paths.up)) : null,
    d.paths?.dn ? h('p', { class: 'path' }, rich(d.paths.dn)) : null);

  const main = card({
    title: wm.title,
    sub: `Peta mingguan · disusun ${wibDateTime(wm.at_ms)}`,
    aside: chip('info', 'Template, bukan AI', { strong: false }),
    cls: 'wide brief',
    body: [
      actions('Salin untuk Gemini', () => geminiPrompt('weekly', f, wm, cal), 'Salin peta', () => briefText(wm)),
      wm.calib ? h('p', { class: 'brief-lead' }, rich(wm.calib)) : null,
      wm.days.map(dayBlock),
      h('p', { class: 'sub' }, wm.footer),
    ],
  });

  const p = wm.paths;
  const raceCard = card({
    title: 'Mana yang tersentuh dulu',
    sub: 'Adu dua level dari engine LTF, dihitung dari harga sekarang.',
    body: p ? [
      h('div', { class: 'segbar', 'aria-hidden': 'true' }, h('div', { class: 'seg seg-1', style: { flexGrow: p.up.pct } }), h('div', { class: 'seg seg-2', style: { flexGrow: p.dn.pct } })),
      h('ul', { class: 'brief-list plain' },
        h('li', null, h('i', { class: 'key key-rect seg-1' }), h('span', null, h('strong', null, share(p.up.pct) + ' '), rich(p.up.text), '.')),
        h('li', null, h('i', { class: 'key key-rect seg-2' }), h('span', null, h('strong', null, share(p.dn.pct) + ' '), rich(p.dn.text), '.'))),
      h('p', { class: 'sub' }, p.note),
    ] : [empty('Peluang muncul setelah engine LTF selesai dimuat di perangkat ini.')],
  });

  const stanceCard = card({
    title: 'Aksi resmi mesin',
    body: [h('ul', { class: 'brief-list' }, wm.stance.map(s => h('li', null, rich(s)))), h('a', { class: 'more', href: '#/htf' }, 'Lihat Engine HTF')],
  });

  const levels = card({
    title: 'Level kunci minggu ini',
    sub: 'Dari engine LTF dan HTF, dengan peluang tersentuh dalam 7 hari dari harga sekarang.',
    cls: 'wide',
    body: [table(
      [{ label: 'Level' }, { label: 'Harga', num: true }, { label: 'Jarak', num: true }, { label: 'Sentuh 7 hari', num: true }],
      wm.levels.map(l => (l.now ? { cls: 'row-now', cells: [l.name, usd(l.price), '', ''] } : [l.name, usd(l.price), pct(l.dist, 1), l.touch7 == null ? '–' : share(l.touch7)])),
      { dense: true, minWidth: 420, sticky: true, caption: 'Level kunci minggu ini' })],
  });

  return [
    calNote,
    h('div', { class: 'row' }, main, h('div', { class: 'col' }, raceCard, stanceCard, calendarCard(cal, wm))),
    h('div', { class: 'row' }, levels),
  ];
}

function calendarCard(cal, wm) {
  const title = 'Kalender';
  if (!cal) return card({ title, body: [empty('Kalender belum tersedia.')] });
  return card({
    title,
    sub: `Diisi manual seminggu sekali${wm.calendar.updated ? ` · terakhir ${dateId(wm.calendar.updated)}` : ''}`,
    body: [
      kv([['Acara minggu ini', num(wm.calendar.count)], ['Expiry opsi Deribit', 'Dihitung otomatis']]),
      wm.calendar.source ? h('p', { class: 'sub' }, wm.calendar.source) : null,
      h('p', { class: 'sub' }, 'Sumbernya file app/data/calendar.json di repo. Acara yang belum ditulis di sana tidak muncul di peta.'),
    ],
  });
}
