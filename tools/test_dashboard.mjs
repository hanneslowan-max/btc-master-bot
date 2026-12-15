// ============================================================================
// BTC Terminal — dashboard tests (no network, no dependencies)
// ============================================================================
// Run:  node --test tools/test_dashboard.mjs
//
// What is covered:
//   - Indonesian number/time formatting and the engine-code -> label tables
//   - the LTF probability helpers, checked against the engine's own output
//   - the snapshot builder's privacy filter and journal reader
//   - the assembled site: service-worker stamping, byte-identical engine copies,
//     and the import map that lets the browser run the engine file unmodified
// ============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { atr } from '../lib/quant_core.mjs';
import { computeCalibratedProbabilities, evaluateLtfEngine } from '../btc_ltf_engine.mjs';
import * as F from '../app/js/format.js';
import * as L from '../app/js/labels.js';
import { hourlyCloses, raceFirst, sigma4hBar, sigmaFromHud, stats24h, touchPct } from '../app/js/ltf_core.js';
import { SNAPSHOT_SCHEMA, assembleSite, publicHtf, readJournal } from './build_dashboard.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const M15 = 15 * 60000, H4 = 4 * 3600000;

// ---------- Synthetic market (deterministic random walk) ----------
function syntheticFeeds() {
  let seed = 20261215;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const end = Date.UTC(2026, 0, 20, 0, 0, 0); // aligned to a 4H boundary
  const n4h = 400, n15 = n4h * 16;
  const all = [];
  let px = 60000;
  for (let i = 0; i < n15; i++) {
    const o = px;
    const c = o * Math.exp((rnd() - 0.5) * 0.008);
    const h = Math.max(o, c) * (1 + rnd() * 0.0015), l = Math.min(o, c) * (1 - rnd() * 0.0015);
    all.push({ t: end - (n15 - i) * M15, o, h, l, c, v: 10 + rnd() * 5 });
    px = c;
  }
  const bars4h = [];
  for (let i = 0; i < n15; i += 16) {
    const grp = all.slice(i, i + 16);
    bars4h.push({
      t: grp[0].t, o: grp[0].o, c: grp[15].c,
      h: Math.max(...grp.map(b => b.h)), l: Math.min(...grp.map(b => b.l)),
      v: grp.reduce((s, b) => s + b.v, 0),
    });
  }
  return { sym: 'BTC', bars15m: all.slice(-1800), bars4h, src15m: 'SYNTHETIC 15m', src4h: 'SYNTHETIC 4h' };
}

// ---------- Formatting ----------
test('angka memakai format Indonesia', () => {
  assert.equal(F.usd(45640), '$45.640');
  assert.equal(F.usd(1234567.5, 1), '$1.234.567,5');
  assert.equal(F.num(0.937, 3), '0,937');
  assert.equal(F.pct(-3.58, 2), '−3,58%');
  assert.equal(F.pct(0.48, 2), '+0,48%');
  assert.equal(F.pct(22.5, 1, { sign: false }), '22,5%');
  assert.equal(F.pct(-0.001, 1), '0,0%', 'nol tidak diberi tanda minus');
  assert.equal(F.signed(-9, 1, ' bps'), '−9,0 bps');
  assert.equal(F.usdMillions(781), '+$781 jt');
  assert.equal(F.usdMillions(-1250), '−$1,3 miliar');
  assert.equal(F.usd(null), '–');
  assert.equal(F.pct(NaN), '–');
});

test('waktu ditampilkan dalam WIB', () => {
  assert.equal(F.wibDateTime('2026-12-15T00:00:00Z'), '15 Des, 07:00 WIB');
  assert.equal(F.wibDateTime('2026-12-31T18:30:00Z', { year: true }), '1 Jan 2027, 01:30 WIB');
  assert.equal(F.wibShort('2026-12-14 04:00Z'), '14 Des 11:00', 'stempel jurnal terbaca');
  assert.equal(F.dateId('2026-12-13'), '13 Des 2026');
  assert.equal(F.wibDateTime('bukan tanggal'), '–');
  const now = Date.parse('2026-12-15T02:00:00Z');
  assert.equal(F.ago('2026-12-15T01:59:40Z', now), 'baru saja');
  assert.equal(F.ago('2026-12-15T01:01:00Z', now), '59 menit lalu');
  assert.equal(F.ago('2026-12-14T21:00:00Z', now), '5 jam lalu');
  assert.equal(F.ago('2026-12-12T02:00:00Z', now), '3 hari lalu');
});

test('idText hanya mengubah angka, bukan kode dan versi', () => {
  assert.equal(F.idText('OFF (-45.6% dr 60D High)'), 'OFF (−45,6% dr 60D High)');
  assert.equal(F.idText('Fed $5,875.2B'), 'Fed $5.875,2B');
  assert.equal(F.idText('v2.7 CTA+G3 Ensemble (52.5% E1B+NoFOMO)'), 'v2.7 CTA+G3 Ensemble (52,5% E1B+NoFOMO)');
  assert.equal(F.idText('engine 2.10.0 p90'), 'engine 2.10.0 p90');
  assert.equal(F.idText('butuh >=40+FailBrk'), 'butuh >=40+FailBrk');
  assert.equal(F.idText(null), '');
});

test('kolom harga menerima cara ketik yang umum', () => {
  assert.equal(F.parsePriceInput('61.500'), 61500);
  assert.equal(F.parsePriceInput('61,500'), 61500);
  assert.equal(F.parsePriceInput('$61500'), 61500);
  assert.equal(F.parsePriceInput('61.500,5'), 61500.5);
  assert.equal(F.parsePriceInput('61,500.5'), 61500.5);
  assert.equal(F.parsePriceInput('61500,5'), 61500.5);
  assert.equal(F.parsePriceInput(''), null);
  assert.equal(F.parsePriceInput('abc'), null);
  assert.equal(F.parsePriceInput('0'), null);
});

// ---------- Labels ----------
test('kode engine diterjemahkan, kode baru tidak merusak layar', () => {
  assert.equal(L.investAction('HOLD_45PCT_SPOT'), 'Tahan spot 45%');
  assert.equal(L.investAction('BUY_SPOT_TO_60PCT'), 'Beli spot sampai 60%');
  assert.equal(L.investAction('TRIM_SPOT_TO_15PCT'), 'Kurangi spot sampai 15%');
  assert.deepEqual(L.tradeAction('FLAT_NO_TRADE (E1B=0% | TV1=0% | G3=0%)'), { label: 'Flat, tidak ada trade', detail: 'E1B=0% | TV1=0% | G3=0%' });
  assert.equal(L.tradeAction('SOMETHING_NEW').label, 'Something new');
  assert.equal(L.alignment('3/3_ALIGNED_DOWN').tone, 'critical');
  assert.equal(L.alignment('KODE_BARU').tone, 'neutral');
  assert.equal(L.lightTone('MERAH'), 'critical');
  assert.equal(L.lightTone('WARNA_BARU'), 'neutral');
  assert.equal(L.triggerLabel('some_new_level_usd'), 'Some new level');
  assert.equal(L.fearGreed('Extreme Fear'), 'Takut ekstrem');
  assert.equal(L.chasingHeadline('TECH_BOUNCE_SHORT_COVERING'), 'Pantulan teknikal / short covering');
  assert.equal(L.chasingHeadline('KODE_BARU'), null, 'kode tak dikenal: pemanggil memakai kalimat engine');
  assert.equal(L.macroHeadline({ status: 'EARLY_CREDIT_CRACK', ndx_below_sma50: true }), 'Kredit dan saham teknologi mulai retak, zona rawan drawdown');
  assert.equal(L.macroHeadline({ status: 'EARLY_CREDIT_CRACK', ndx_below_sma50: false }), 'Spread kredit mulai retak');
});

test('judul keputusan dibangun dari persentase alokasi', () => {
  const v = alloc => L.masterVerdict({ combined_allocation_pct: alloc, master_verdict: 'ENGINE TEXT' });
  assert.equal(v({ total_directional_crypto_pct: 22.5, total_paxg_gold_pct: 0, total_cash_pct: 77.5 }), 'Eksposur aktif 22,5% kripto · 77,5% kas dan aset aman');
  assert.equal(v({ total_directional_crypto_pct: 0, total_paxg_gold_pct: 0, total_cash_pct: 100 }), '100% kas defensif — tahan USDT, jangan beli di harga sekarang');
  assert.match(v({ total_directional_crypto_pct: 0, total_paxg_gold_pct: 25, total_cash_pct: 75 }), /^Mode aset aman — 0% kripto, 25,0% emas PAXG/);
  assert.match(v({ total_directional_crypto_pct: 0, total_paxg_gold_pct: 0, total_cash_pct: 50 }), /^Mode carry defensif/);
  assert.equal(L.masterVerdict({ master_verdict: 'ENGINE TEXT' }), 'ENGINE TEXT', 'tanpa persentase: kalimat engine dipakai');
});

// ---------- LTF helpers vs the engine ----------
test('sigma dihitung ulang persis seperti engine', () => {
  const feeds = syntheticFeeds();
  const out = evaluateLtfEngine(feeds);
  const sig = sigma4hBar(feeds, out, { atr, computeCalibratedProbabilities });
  assert.equal(sig.exact, true, 'HUD engine direproduksi persis dari sigma yang dihitung ulang');
  assert.ok(sig.sigma > 0 && sig.sigma < 0.2);

  // Fallback (no feeds): close to the exact value, flagged as not exact.
  const approx = sigmaFromHud(out.calibrated_probability_hud);
  assert.equal(approx.exact, false);
  assert.ok(Math.abs(approx.sigma / sig.sigma - 1) < 0.01);
  assert.equal(sigmaFromHud(null), null);
});

test('peluang sentuh sama dengan angka engine di 24 jam, 48 jam dan 7 hari', () => {
  const feeds = syntheticFeeds();
  const out = evaluateLtfEngine(feeds);
  const { sigma } = sigma4hBar(feeds, out, { atr, computeCalibratedProbabilities });
  const price = out.price_usd, hz = out.calibrated_probability_hud.horizons;
  const moves = [['plus_3pct', 0.03], ['plus_5pct', 0.05], ['plus_8pct', 0.08], ['plus_10pct', 0.10]];
  for (const [key, hours] of [['h24', 24], ['h48', 48], ['d7', 168]]) {
    for (const [name, mv] of moves) {
      assert.equal(touchPct(computeCalibratedProbabilities, price, sigma, price * (1 + mv), hours), hz[key].touch_up_prob_pct[name], `${key} ${name}`);
      assert.equal(touchPct(computeCalibratedProbabilities, price, sigma, price * (1 - mv), hours), hz[key].touch_down_prob_pct[name.replace('plus', 'minus')], `${key} -${name}`);
    }
  }
  assert.equal(touchPct(computeCalibratedProbabilities, price, sigma, price, 24), null, 'target sama dengan harga: tidak ada jawaban');
  assert.equal(touchPct(computeCalibratedProbabilities, price, 0, price * 1.05, 24), null);
});

test('adu target sama dengan standard races engine', () => {
  const feeds = syntheticFeeds();
  const out = evaluateLtfEngine(feeds);
  const { sigma } = sigma4hBar(feeds, out, { atr, computeCalibratedProbabilities });
  const price = out.price_usd, std = out.calibrated_probability_hud.standard_races;
  const r = raceFirst(computeCalibratedProbabilities, price, sigma, price * 1.06, price * 0.88);
  assert.deepEqual(r, { up: std.plus6_vs_minus12.prob_hit_up_first_pct, dn: std.plus6_vs_minus12.prob_hit_dn_first_pct });
  assert.equal(raceFirst(computeCalibratedProbabilities, price, sigma, price * 0.99, price * 0.95), null, 'target atas harus di atas harga');
  assert.equal(raceFirst(computeCalibratedProbabilities, price, sigma, price * 1.05, price * 1.01), null, 'target bawah harus di bawah harga');
});

test('ringkasan harga dari bar 15 menit', () => {
  const feeds = syntheticFeeds();
  const hr = hourlyCloses(feeds.bars15m);
  assert.equal(hr.t.length, 336, 'paling banyak 14 hari');
  assert.equal(hr.c.at(-1), feeds.bars15m.at(-1).c);
  assert.equal(hr.t.at(-1), feeds.bars15m.at(-1).t + M15);
  // An hour with a missing 15m bar is dropped rather than drawn from partial data.
  const holed = feeds.bars15m.slice(0, -2).concat(feeds.bars15m.slice(-1));
  assert.equal(hourlyCloses(holed).t.at(-1), hr.t.at(-2));

  const st = stats24h(feeds.bars15m);
  const win = feeds.bars15m.slice(-96);
  assert.equal(st.high_usd, Math.max(...win.map(b => b.h)));
  assert.equal(st.low_usd, Math.min(...win.map(b => b.l)));
  assert.equal(st.last_usd, win.at(-1).c);
  assert.equal(st.change_pct, +(((win.at(-1).c / feeds.bars15m.at(-97).c) - 1) * 100).toFixed(2));
  assert.equal(stats24h(feeds.bars15m.slice(0, 50)), null);
});

// ---------- Builder ----------
test('snapshot publik tidak membawa modal, nominal dolar alokasi, atau teks Telegram', () => {
  const out = publicHtf({
    version: '2.10.0',
    capital_usd: 123456,
    telegram_html: '<b>rahasia</b>',
    combined_allocation_usd: { total_directional_crypto_usd: 27777, total_directional_crypto_pct: 22.5, total_cash_usd: 95679, total_cash_pct: 77.5 },
    book_1_invest_v2: { target_btc_spot_pct: 45 },
  });
  assert.deepEqual(out.combined_allocation_pct, { total_directional_crypto_pct: 22.5, total_cash_pct: 77.5 });
  const text = JSON.stringify(out);
  for (const banned of ['capital_usd', 'telegram_html', 'combined_allocation_usd', '123456', '27777', '95679', 'rahasia']) {
    assert.ok(!text.includes(banned), `${banned} tidak boleh ikut`);
  }
  assert.equal(out.book_1_invest_v2.target_btc_spot_pct, 45);
  assert.deepEqual(publicHtf({ version: 'x' }).combined_allocation_pct, {});
});

test('jurnal paper terbaca dengan tipe yang benar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dash-test-'));
  try {
    const p = join(dir, 'j.csv');
    writeFileSync(p, [
      'bar_close_utc,btc_price,bear_score,bear_light,trade_action,signal_change',
      '2026-12-13 20:00Z,47689.1,100,MERAH,"FLAT_NO_TRADE (E1B=0% | TV1=0%, G3=0%)",false',
      '2026-12-14 04:00Z,47364.0,,MERAH,FLAT_NO_TRADE,true',
      '',
    ].join('\n'));
    const rows = readJournal(p);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], { bar_close_utc: '2026-12-13 20:00Z', btc_price: 47689.1, bear_score: 100, bear_light: 'MERAH', trade_action: 'FLAT_NO_TRADE (E1B=0% | TV1=0%, G3=0%)', signal_change: false });
    assert.equal(rows[1].bear_score, null, 'sel kosong menjadi null, bukan 0');
    assert.equal(rows[1].signal_change, true);
    assert.equal(readJournal(p, 1).length, 1);
    assert.equal(readJournal(p, 1)[0].bar_close_utc, '2026-12-14 04:00Z', 'baris terbaru yang diambil');
    assert.deepEqual(readJournal(join(dir, 'tidak-ada.csv')), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }

  const real = readJournal(join(ROOT, 'journal_master_v2.csv'));
  if (real.length) {
    assert.ok(real.length <= 30);
    assert.ok(isFinite(F.toMs(real.at(-1).bar_close_utc)), 'stempel waktu jurnal asli terbaca');
    assert.equal(typeof real.at(-1).btc_price, 'number');
    assert.equal(typeof real.at(-1).signal_change, 'boolean');
  }
});

// ---------- Assembled site ----------
function listAll(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) listAll(p, base, out);
    else out.push(p.slice(base.length + 1).split('\\').join('/'));
  }
  return out;
}

test('situs dirakit lengkap dan service worker distempel', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dash-site-'));
  try {
    const first = assembleSite(dir);
    const files = listAll(dir);
    for (const need of ['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest', '.nojekyll', 'js/main.js', 'engine/btc_ltf_engine.mjs', 'engine/lib/quant_core.mjs', 'icons/icon-192.png', 'icons/icon-512.png']) {
      assert.ok(files.includes(need), `${need} ada di situs`);
    }
    assert.ok(!files.includes('package.json'), 'package.json tidak ikut ke situs');
    assert.ok(!files.some(f => f.startsWith('data/')), 'perakitan tidak membuat data');

    // The browser runs the very same engine bytes as the Telegram bot.
    assert.ok(readFileSync(join(dir, 'engine/btc_ltf_engine.mjs')).equals(readFileSync(join(ROOT, 'btc_ltf_engine.mjs'))));
    assert.ok(readFileSync(join(dir, 'engine/lib/quant_core.mjs')).equals(readFileSync(join(ROOT, 'lib/quant_core.mjs'))));

    const sw = readFileSync(join(dir, 'sw.js'), 'utf8');
    assert.ok(!sw.includes('__BUILD_ID__') && !sw.includes('__PRECACHE__'), 'placeholder sudah diisi');
    assert.ok(sw.includes(`const BUILD_ID = '${first.buildId}'`));
    const precache = JSON.parse(/const PRECACHE = (\[.*?\]);/s.exec(sw)[1]);
    assert.equal(precache[0], './');
    for (const f of precache.slice(1)) assert.ok(existsSync(join(dir, f)), `${f} di daftar cache benar-benar ada`);
    assert.ok(!precache.includes('sw.js'));
    for (const f of ['index.html', 'styles.css', 'js/main.js', 'engine/btc_ltf_engine.mjs', 'shims/node-fs.js']) assert.ok(precache.includes(f), `${f} ikut di-cache`);

    // Same sources -> same id, so an hourly data deploy does not make phones re-download the app.
    assert.equal(assembleSite(dir).buildId, first.buildId);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('semua impor node: di file engine punya pengganti di browser', async () => {
  const html = readFileSync(join(ROOT, 'app/index.html'), 'utf8');
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1]).imports;
  const needs = new Map(); // specifier -> Set of imported names ('default' included)
  for (const file of ['btc_ltf_engine.mjs', 'lib/quant_core.mjs']) {
    const src = readFileSync(join(ROOT, file), 'utf8');
    assert.ok(!/\bimport\s*\(\s*['"]node:/.test(src), `${file}: impor dinamis node: tidak didukung di browser`);
    for (const m of src.matchAll(/^import\s+(.+?)\s+from\s+['"]([^'"]+)['"]/gm)) {
      const spec = m[2];
      if (spec.startsWith('.')) continue;
      assert.ok(spec.startsWith('node:'), `${file}: impor "${spec}" tidak bisa dijalankan di browser`);
      const names = needs.get(spec) ?? new Set();
      const named = /\{([^}]*)\}/.exec(m[1]);
      if (named) for (const n of named[1].split(',')) { const k = n.trim().split(/\s+as\s+/)[0]; if (k) names.add(k); }
      const def = m[1].replace(/\{[^}]*\}/, '').replace(/,/g, '').trim();
      if (def && !def.startsWith('*')) names.add('default');
      needs.set(spec, names);
    }
  }
  assert.ok(needs.size > 0, 'engine memang mengimpor modul node:');
  for (const [spec, names] of needs) {
    assert.ok(map[spec], `${spec} ada di import map index.html`);
    const shim = await import(pathToFileURL(join(ROOT, 'app', map[spec])).href);
    for (const n of names) assert.ok(n in shim, `${map[spec]} mengekspor ${n}`);
  }
});

test('kode aplikasi tidak memakai modul Node dan tidak menyimpan rahasia', () => {
  const appFiles = listAll(join(ROOT, 'app')).filter(f => /\.(js|html|css|webmanifest)$/.test(f));
  for (const f of appFiles) {
    const src = readFileSync(join(ROOT, 'app', f), 'utf8');
    if (f.startsWith('js/')) assert.ok(!/from\s+['"]node:|import\s*\(\s*['"]node:/.test(src), `${f} tidak boleh mengimpor node:`);
    assert.ok(!/api\.telegram\.org|TG_BOT_TOKEN|TG_CHAT_ID/.test(src), `${f} tidak boleh menyentuh Telegram`);
  }
  assert.equal(SNAPSHOT_SCHEMA, 1);
});
