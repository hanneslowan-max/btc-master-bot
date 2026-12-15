// ============================================================================
// BTC Terminal — dashboard tests (no network, no dependencies)
// ============================================================================
// Run:  node --test tools/test_dashboard.mjs
//
// What is covered:
//   - Indonesian number/time formatting and the engine-code -> label tables
//   - the LTF probability helpers, checked against the engine's own output
//   - derivatives parsing, funding buckets, max pain and request paging, on recorded responses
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
import * as D from '../app/js/derivs_core.js';
import { fetchAllCurrent, fetchFundingHistory, fetchOptions } from '../app/js/derivs_fetch.js';
import { state, derivsModel } from '../app/js/store.js';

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
  assert.equal(F.usdCompact(1438965910), '$1,44 miliar');
  assert.equal(F.usdCompact(751729660), '$752 jt');
  assert.equal(F.usdCompact(45640), '$45.640');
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

test('judul tab: harga di depan, tanpa harga bila tidak ada yang terbaru', () => {
  assert.equal(F.tabTitle('Ringkasan', { price: 45663.4, change_pct: -4.22 }), '$45.663 ▼4,2% · Ringkasan · BTC Terminal');
  assert.equal(F.tabTitle('Engine LTF', { price: 61250, change_pct: 1.04 }), '$61.250 ▲1,0% · Engine LTF · BTC Terminal');
  assert.equal(F.tabTitle('Ringkasan', { price: 60000, change_pct: 0 }), '$60.000 0,0% · Ringkasan · BTC Terminal');
  assert.equal(F.tabTitle('Ringkasan', { price: 60000, change_pct: null }), '$60.000 · Ringkasan · BTC Terminal');
  assert.equal(F.tabTitle('Derivatif', null), 'Derivatif · BTC Terminal');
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

// ---------- Derivatives ----------
// Fixture: OKX, Deribit, Bitget and Hyperliquid are real responses recorded on 2026-12-15;
// Binance and Bybit are written from their API documentation (see the fixture's _note).
const FX = JSON.parse(readFileSync(join(ROOT, 'tools/fixtures/derivs.json'), 'utf8'));
const AT = FX.at_ms, H1 = 3600000, B8 = 8 * H1;
const rawCurrent = id => { const { fundingHistory, options, ...raw } = FX[id]; return raw; };

test('derivatif: tiap exchange dibaca ke bentuk yang sama', () => {
  const r = Object.fromEntries(D.EXCHANGES.map(e => [e.id, D.parseCurrent[e.id](rawCurrent(e.id), AT)]));
  assert.deepEqual(r.okx, { funding_8h_pct: 0.00035, funding_interval_h: 8, next_funding_ms: 1797321600000, price_usd: 45554.9,
    oi_usd: 1438965910, oi_btc: 31601.32, oi_24h_chg_pct: -2.16, ls_ratio: 2.22, vol_24h_usd: 6222926083, at_ms: AT });
  assert.deepEqual(r.binance, { funding_8h_pct: 0.0052, funding_interval_h: 8, next_funding_ms: 1797321600000, price_usd: 45500,
    oi_usd: 3567200000, oi_btc: 78400, oi_24h_chg_pct: -2, ls_ratio: 1.51, vol_24h_usd: 14200000000, at_ms: AT });
  assert.deepEqual(r.bybit, { funding_8h_pct: 0.0045, funding_interval_h: 8, next_funding_ms: 1797321600000, price_usd: 45500,
    oi_usd: 2320500000, oi_btc: 51000, oi_24h_chg_pct: 2, ls_ratio: 1.439, vol_24h_usd: 6100000000, at_ms: AT });
  // Deribit funding is continuous and already quoted per 8 hours; its open interest is in dollars.
  assert.equal(r.deribit.funding_8h_pct, -0.00953);
  assert.equal(r.deribit.funding_interval_h, null);
  assert.equal(r.deribit.oi_usd, 751729660);
  assert.equal(r.deribit.oi_btc, 16512.29);
  assert.equal(r.deribit.oi_24h_chg_pct, null);
  assert.equal(r.bitget.funding_8h_pct, -0.0036);
  assert.equal(r.bitget.oi_usd, Math.round(36260.768500000478 * 45550.9));
  assert.equal(r.bitget.ls_ratio, 2.812, 'baris long/short terbaru yang dipakai');
  // Hyperliquid pays hourly: 0.0000032215 per hour = 0.00258% per 8 hours.
  assert.equal(r.hyperliquid.funding_8h_pct, 0.00258);
  assert.equal(r.hyperliquid.funding_interval_h, 1);
  assert.equal(r.hyperliquid.next_funding_ms, 1797303600000);
  assert.equal(r.hyperliquid.oi_usd, Math.round(45867.32626 * 45545.5));
});

test('derivatif: respons tidak lengkap ditolak, bagian opsional boleh kosong', () => {
  assert.throws(() => D.parseCurrent.okx({ funding: { data: [] }, oi: FX.okx.oi }, AT), /tidak lengkap/);
  assert.throws(() => D.parseCurrent.binance({ premium: { code: 0, msg: 'Service unavailable from a restricted location' }, oi: null }, AT), /tidak lengkap/);
  assert.throws(() => D.parseCurrent.hyperliquid({ ctx: [{ universe: [{ name: 'ETH' }] }, [{}]] }, AT), /tidak lengkap/);
  const slim = D.parseCurrent.okx({ funding: FX.okx.funding, oi: FX.okx.oi, ticker: null, oiHist: null, ls: null }, AT);
  assert.equal(slim.oi_usd, 1438965910);
  assert.equal(slim.oi_24h_chg_pct, null);
  assert.equal(slim.ls_ratio, null);
  assert.equal(slim.vol_24h_usd, null);
  // History that does not reach back 24 hours gives no change figure rather than a wrong one.
  assert.equal(D.change24h(100, [{ t: AT - 5 * H1, v: 90 }], AT), null);
  assert.equal(D.change24h(110, [{ t: AT - 24 * H1 - 20 * 60000, v: 100 }, { t: AT - 23 * H1, v: 500 }], AT), 10);
});

test('derivatif: total dan rata-rata tertimbang open interest', () => {
  const t = D.totals([
    { funding_8h_pct: 0.01, oi_usd: 3e9, oi_btc: 60000, oi_24h_chg_pct: -4, ls_ratio: 2, vol_24h_usd: 10e9 },
    { funding_8h_pct: -0.02, oi_usd: 1e9, oi_btc: 20000, oi_24h_chg_pct: null, ls_ratio: null, vol_24h_usd: 2e9 },
    { funding_8h_pct: 0.03, oi_usd: 1e9, oi_btc: 21000, oi_24h_chg_pct: 5, ls_ratio: 1, vol_24h_usd: null },
    null,
  ]);
  assert.equal(t.count, 3);
  assert.equal(t.oi_usd, 5e9);
  assert.equal(t.funding_8h_pct, 0.008, '(0,01×3 − 0,02×1 + 0,03×1) / 5');
  assert.equal(t.ls_ratio, 1.75, 'hanya exchange yang menerbitkannya: (2×3 + 1×1) / 4');
  assert.equal(t.ls_count, 2);
  assert.equal(t.vol_24h_usd, 12e9);
  // 81.000 BTC now against 62.500 + 20.000 a day earlier.
  assert.equal(t.oi_24h_chg_pct, -1.82);
  assert.equal(t.oi_24h_count, 2);
  assert.equal(D.totals([null, undefined]), null);
});

test('derivatif: riwayat funding disatukan per 8 jam', () => {
  // 8-hour exchanges: one payment per bucket, stamped a few ms late.
  assert.deepEqual([...D.bucketFunding(D.parseFundingHistory.binance(FX.binance.fundingHistory), 1)],
    [[1797235200000, 0.01], [1797264000000, -0.0025], [1797292800000, 0.0052]]);
  assert.deepEqual([...D.bucketFunding(D.parseFundingHistory.bybit(FX.bybit.fundingHistory), 1)].sort((a, b) => a[0] - b[0]),
    [[1797264000000, 0.01], [1797292800000, 0.0045]]);
  assert.equal(D.bucketFunding(D.parseFundingHistory.okx(FX.okx.fundingHistory), 1).get(1797292800000), 0.00108);
  assert.equal(D.bucketFunding(D.parseFundingHistory.bitget(FX.bitget.fundingHistory), 1).get(1797292800000), 0.0004);

  // Hourly exchanges: eight payments are added up; the unfinished bucket is left out.
  const hl = D.bucketFunding(D.parseFundingHistory.hyperliquid(FX.hyperliquid.fundingHistory), 8);
  assert.deepEqual([...hl], [[1797235200000, 0.00376], [1797264000000, 0.00963], [1797292800000, 0.00677]]);
  const der = D.bucketFunding(D.parseFundingHistory.deribit(FX.deribit.fundingHistory), 8);
  assert.deepEqual([...der.keys()], [1797235200000, 1797264000000, 1797292800000]);
  // Deribit also publishes its own rolling 8-hour figure: ours must agree with it.
  for (const row of FX.deribit.fundingHistory.result) {
    if (der.has(row.timestamp)) assert.ok(Math.abs(der.get(row.timestamp) - row.interest_8h * 100) < 0.0003, `bucket ${row.timestamp}`);
  }

  const T = 1797292800000;
  const hours = k => Array.from({ length: 8 }, (_, i) => ({ t: T + k * B8 - i * H1 + 7, r: 0.00001 }));
  assert.deepEqual([...D.bucketFunding([...hours(0), ...hours(1)], 8)], [[T, 0.008], [T + B8, 0.008]]);
  assert.deepEqual([...D.bucketFunding([...hours(0), ...hours(1).slice(1)], 8)], [[T, 0.008]], 'bucket yang kurang satu jam dibuang');
  assert.equal(D.bucketFunding([{ t: null, r: 1 }, { t: T, r: null }], 1).size, 0);
});

test('derivatif: rata-rata funding antar-exchange', () => {
  const T = 1797292800000;
  const a = D.packSeries(new Map([[T - 2 * B8, 0.01], [T, 0.03]]));           // gap in the middle
  assert.deepEqual(a, { t0: T - 2 * B8, r: [0.01, null, 0.03] });
  const b = D.packSeries(new Map([[T - B8, -0.01], [T, 0.01]]));
  assert.equal(D.packSeries(new Map()), null);
  assert.deepEqual(D.packSeries(new Map([[T - 3 * B8, 1], [T - 2 * B8, 2], [T - B8, 3], [T, 4]]), 2), { t0: T - B8, r: [3, 4] }, 'hanya periode terakhir');

  const w = D.weightedFunding({ a, b, c: { t0: T, r: [9] } }, { a: 3, b: 1 });  // c has no open interest: left out
  assert.deepEqual(w.ids, ['a', 'b']);
  assert.deepEqual(w.t, [T - 2 * B8, T - B8, T]);
  assert.deepEqual(w.v, [0.01, -0.01, 0.025], 'bucket terakhir: (0,03×3 + 0,01×1) / 4');
  assert.deepEqual(w.count, [1, 1, 2]);
  assert.equal(D.weightedFunding({ a }, {}), null);
});

test('derivatif: opsi Deribit per kedaluwarsa', () => {
  assert.deepEqual(D.parseInstrument('BTC-18DEC26-50000-C'), { code: '18DEC26', expiry_ms: Date.UTC(2026, 11, 18, 8), strike: 50000, call: true });
  assert.deepEqual(D.parseInstrument('BTC-1JAN27-45500-P'), { code: '1JAN27', expiry_ms: Date.UTC(2027, 0, 1, 8), strike: 45500, call: false });
  assert.equal(D.parseInstrument('BTC-PERPETUAL'), null);
  assert.equal(D.parseInstrument('ETH-18DEC26-3000-C'), null);

  // Settling at 100 pays the 90-call 10×10; at 90 it pays the 100-put 5×10; at 110 it pays 20×10 + 10×0.
  assert.equal(D.maxPain([{ strike: 90, call: 10, put: 0 }, { strike: 100, call: 0, put: 5 }, { strike: 110, call: 0, put: 0 }]), 90);
  assert.equal(D.maxPain([{ strike: 90, call: 10, put: 0 }, { strike: 100, call: 0, put: 50 }, { strike: 110, call: 0, put: 0 }]), 100);

  const o = D.optionsSummary(FX.deribit.options, AT);
  assert.equal(o.expiry_count, 3);
  assert.deepEqual(o.expiries.map(e => [e.code, e.max_pain_usd, e.put_call_oi, e.atm_iv_pct, e.oi_btc]), [
    ['18DEC26', 51000, 0.76, 68.7, 32186.5],
    ['25DEC26', 62000, 0.79, 63.5, 210912.8],
    ['29JAN27', 57000, 0.94, 63.9, 68398.9],
  ]);
  assert.equal(o.total_oi_btc, 311498.2);
  // An expiry that has already settled is not listed.
  assert.deepEqual(D.optionsSummary(FX.deribit.options, Date.UTC(2026, 11, 18, 8)).expiries.map(e => e.code), ['25DEC26', '29JAN27']);
  assert.equal(D.optionsSummary({ result: [] }, AT), null);
});

// Serves the recorded bodies to derivs_fetch.js in place of the network, and records the URLs asked for.
async function withFakeExchanges(handler, run) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    const res = handler(String(url), init?.body ? JSON.parse(init.body) : null);
    if (res === undefined) return { ok: false, status: 404, json: async () => ({}) };
    if (res instanceof Error) throw res;
    if (typeof res === 'number') return { ok: false, status: res, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => res };
  };
  try { return await run(calls); } finally { globalThis.fetch = real; }
}

const CURRENT_ROUTES = [
  ['fapi/v1/premiumIndex', () => FX.binance.premium], ['fapi/v1/openInterest', () => FX.binance.oi], ['fapi/v1/ticker/24hr', () => FX.binance.ticker],
  ['futures/data/openInterestHist', () => FX.binance.oiHist], ['futures/data/globalLongShortAccountRatio', () => FX.binance.ls],
  ['okx.com/api/v5/public/funding-rate?', () => FX.okx.funding], ['okx.com/api/v5/public/open-interest', () => FX.okx.oi], ['okx.com/api/v5/market/ticker', () => FX.okx.ticker],
  ['rubik/stat/contracts/open-interest-history', () => FX.okx.oiHist], ['rubik/stat/contracts/long-short-account-ratio-contract', () => FX.okx.ls],
  ['bybit.com/v5/market/tickers', () => FX.bybit.ticker], ['bybit.com/v5/market/open-interest', () => FX.bybit.oiHist], ['bybit.com/v5/market/account-ratio', () => FX.bybit.ls],
  ['deribit.com/api/v2/public/ticker', () => FX.deribit.perp], ['deribit.com/api/v2/public/get_book_summary_by_currency', () => FX.deribit.options],
  ['bitget.com/api/v2/mix/market/ticker', () => FX.bitget.ticker], ['bitget.com/api/v2/mix/market/current-fund-rate', () => FX.bitget.fund], ['bitget.com/api/v2/mix/market/account-long-short', () => FX.bitget.ls],
];
const routeCurrent = (url, body) => {
  if (url.includes('hyperliquid.xyz')) return body?.type === 'metaAndAssetCtxs' ? FX.hyperliquid.ctx : undefined;
  const hit = CURRENT_ROUTES.find(([part]) => url.includes(part));
  return hit ? hit[1]() : undefined;
};

test('derivatif: permintaan ke enam exchange, satu gagal tidak menjatuhkan yang lain', async () => {
  const ids = D.EXCHANGES.map(e => e.id);
  const all = await withFakeExchanges(routeCurrent, () => fetchAllCurrent(ids));
  assert.deepEqual(ids.filter(id => all[id].ok), ids);
  assert.equal(all.binance.data.funding_8h_pct, 0.0052);
  assert.equal(all.okx.data.oi_usd, 1438965910);
  assert.equal(all.hyperliquid.data.funding_8h_pct, 0.00258);

  // Binance and Bybit answer 451/403 to US servers; OKX's statistics endpoints fail in browsers.
  const part = await withFakeExchanges((url, body) => {
    if (url.includes('binance.com')) return 451;
    if (url.includes('bybit.com')) return new TypeError('Failed to fetch');
    if (url.includes('rubik/stat')) return new TypeError('Failed to fetch');
    return routeCurrent(url, body);
  }, () => fetchAllCurrent(ids));
  assert.deepEqual(part.binance, { ok: false, error: 'HTTP 451' });
  assert.deepEqual(part.bybit, { ok: false, error: 'Failed to fetch' });
  assert.equal(part.okx.ok, true);
  assert.equal(part.okx.data.oi_usd, 1438965910);
  assert.equal(part.okx.data.oi_24h_chg_pct, null);
  assert.equal(part.okx.data.ls_ratio, null);
  assert.equal(part.deribit.ok && part.bitget.ok && part.hyperliquid.ok, true);

  const opt = await withFakeExchanges(routeCurrent, () => fetchOptions());
  assert.equal(opt.expiries[0].code, '18DEC26');
});

test('derivatif: riwayat funding diambil per halaman sesuai aturan tiap exchange', async () => {
  const T = Math.floor(Date.now() / B8) * B8; // last settlement
  const rows8h = (from, count) => Array.from({ length: count }, (_, i) => T - (from + i) * B8); // newest first

  // OKX: 100 per page, the next page asks for rows older than the last one received.
  await withFakeExchanges(url => {
    const after = /after=(\d+)/.exec(url)?.[1];
    const start = after ? (T - Number(after)) / B8 + 1 : 0;
    return { code: '0', data: rows8h(start, start >= 200 ? 73 : 100).map(t => ({ fundingTime: String(t), realizedRate: '0.0001' })) };
  }, async calls => {
    const ser = await fetchFundingHistory('okx', 90);
    assert.equal(calls.length, 3);
    assert.ok(calls[1].url.endsWith('&after=' + (T - 99 * B8)) && calls[2].url.endsWith('&after=' + (T - 199 * B8)));
    assert.deepEqual([ser.r.length, ser.t0, ser.r[0], ser.r.includes(null)], [270, T - 269 * B8, 0.01, false]);
  });

  // Bybit: 200 per page, paged with endTime.
  await withFakeExchanges(url => {
    const end = /endTime=(\d+)/.exec(url)?.[1];
    const start = end ? (T - (Number(end) + 1)) / B8 + 1 : 0;
    return { retCode: 0, result: { list: rows8h(start, start ? 73 : 200).map(t => ({ fundingRateTimestamp: String(t), fundingRate: '-0.00005' })) } };
  }, async calls => {
    const ser = await fetchFundingHistory('bybit', 90);
    assert.equal(calls.length, 2);
    assert.ok(calls[1].url.endsWith('&endTime=' + (T - 199 * B8 - 1)));
    assert.deepEqual([ser.r.length, ser.r[269]], [270, -0.005]);
  });

  // Bitget: numbered pages.
  await withFakeExchanges(url => {
    const no = Number(/pageNo=(\d+)/.exec(url)[1]);
    return { code: '00000', data: rows8h((no - 1) * 100, no === 3 ? 70 : 100).map(t => ({ fundingTime: String(t), fundingRate: '0.0002' })) };
  }, async calls => {
    const ser = await fetchFundingHistory('bitget', 90);
    assert.deepEqual(calls.map(c => /pageNo=(\d+)/.exec(c.url)[1]), ['1', '2', '3']);
    assert.deepEqual([ser.r.length, ser.r[0]], [270, 0.02]);
  });

  // Binance: one request is enough.
  await withFakeExchanges(() => rows8h(0, 273).reverse().map(t => ({ fundingTime: t + 2, fundingRate: '0.0001' })), async calls => {
    const ser = await fetchFundingHistory('binance', 90);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith('limit=273'));
    assert.equal(ser.r.length, 270);
  });

  // Deribit: hourly, at most 744 rows per request -> three 30-day windows.
  await withFakeExchanges(url => {
    const from = Number(/start_timestamp=(\d+)/.exec(url)[1]), to = Number(/end_timestamp=(\d+)/.exec(url)[1]);
    const out = [];
    for (let t = Math.ceil(from / H1) * H1; t <= to; t += H1) out.push({ timestamp: t, interest_1h: 0.00001 });
    return { result: out };
  }, async calls => {
    const ser = await fetchFundingHistory('deribit', 90);
    assert.equal(calls.length, 3);
    for (const c of calls) assert.ok(Number(/end_timestamp=(\d+)/.exec(c.url)[1]) - Number(/start_timestamp=(\d+)/.exec(c.url)[1]) <= 30 * 24 * H1);
    assert.ok(ser.r.length >= 268 && ser.r.length <= 270, `buckets ${ser.r.length}`);
    assert.ok(ser.r.every(x => x === 0.008), 'delapan pembayaran per jam dijumlahkan, tanpa bucket bolong di sambungan jendela');
    assert.equal(ser.t0 + (ser.r.length - 1) * B8, T);
  });

  // Hyperliquid: hourly, 500 rows per request, oldest first -> walk forward from the last row.
  await withFakeExchanges((url, body) => {
    const out = [];
    for (let t = Math.ceil(body.startTime / H1) * H1; t <= Date.now() && out.length < 500; t += H1) out.push({ time: t + 31, fundingRate: '0.00000125' });
    return out;
  }, async calls => {
    const ser = await fetchFundingHistory('hyperliquid', 90);
    assert.equal(calls.length, 5);
    for (let i = 1; i < calls.length; i++) assert.ok(calls[i].body.startTime > calls[i - 1].body.startTime);
    assert.ok(ser.r.length >= 268 && ser.r.every(x => x === 0.001));
  });

  await assert.rejects(withFakeExchanges(() => 451, () => fetchFundingHistory('binance', 90)), /HTTP 451/);
  await assert.rejects(withFakeExchanges(() => [], () => fetchFundingHistory('binance', 90)), /kosong/);
});

test('derivatif: layar memakai bacaan perangkat dulu, lalu snapshot server', () => {
  const row = (extra = {}) => ({ funding_8h_pct: 0.001, funding_interval_h: 8, next_funding_ms: AT + H1, price_usd: 45000, oi_usd: 1e9, oi_btc: 22000, oi_24h_chg_pct: null, ls_ratio: null, vol_24h_usd: 2e9, at_ms: AT, ...extra });
  const before = { snap: state.snap, derivs: state.derivs };
  try {
    state.snap = { derivs: {
      exchanges: {
        okx: { ok: true, data: row({ oi_24h_chg_pct: -2.16, ls_ratio: 2.22, at_ms: AT - H1 }) },
        bitget: { ok: true, data: row({ oi_usd: 5e8, at_ms: AT - H1 }) },
        deribit: { ok: true, data: row({ oi_24h_chg_pct: 9, at_ms: AT - 7 * H1 }) },
        binance: { ok: false, error: 'HTTP 451' },
      },
      funding_hist: { okx: { t0: 1, r: [0.01] }, bitget: { t0: 1, r: [0.02] } },
      options: { at_ms: AT - H1, expiries: [{ code: 'SERVER' }] },
    } };
    state.derivs = {
      cur: {
        okx: { ok: true, data: row({ oi_usd: 2e9 }) },            // live; two fields the browser cannot read
        deribit: { ok: true, data: row() },                       // live; the server reading is too old to borrow from
        bitget: { ok: false, error: 'Failed to fetch' },          // device failed -> whole row from the snapshot
        binance: { ok: false, error: 'Failed to fetch' },         // nobody has it
        bybit: { ok: true, data: row({ ls_ratio: 1.4 }) },        // only the device has it
      },
      hist: { binance: { t0: 1, r: [0.03] }, okx: { t0: 9, r: [0.05] } },
      options: { at_ms: AT, expiries: [{ code: 'DEVICE' }] },
      status: 'ok',
    };
    const m = derivsModel();
    const by = Object.fromEntries(m.rows.map(r => [r.id, r]));
    assert.deepEqual(m.rows.map(r => r.id), ['binance', 'okx', 'bybit', 'deribit', 'bitget', 'hyperliquid']);
    assert.deepEqual([by.okx.origin, by.okx.data.oi_usd, by.okx.data.oi_24h_chg_pct, by.okx.data.ls_ratio], ['live', 2e9, -2.16, 2.22]);
    assert.deepEqual([by.okx.filled, by.okx.filledAt], [['oi_24h_chg_pct', 'ls_ratio'], AT - H1]);
    assert.deepEqual([by.deribit.origin, by.deribit.data.oi_24h_chg_pct, by.deribit.filled], ['live', null, []]);
    assert.deepEqual([by.bitget.origin, by.bitget.data.oi_usd], ['snapshot', 5e8]);
    assert.deepEqual([by.binance.origin, by.binance.data, by.binance.error], ['none', null, 'Failed to fetch']);
    assert.equal(by.bybit.origin, 'live');
    assert.deepEqual([by.hyperliquid.origin, by.hyperliquid.error], ['none', null]);
    assert.equal(m.totals.count, 4);
    assert.equal(m.totals.oi_usd, 2e9 + 1e9 + 1e9 + 5e8);
    assert.deepEqual(Object.keys(m.hist).sort(), ['binance', 'bitget', 'okx']);
    assert.equal(m.hist.okx.t0, 9, 'riwayat dari perangkat menggantikan snapshot');
    assert.equal(m.options.expiries[0].code, 'DEVICE');
    // Nothing fetched yet: the snapshot alone fills the screen.
    state.derivs = { cur: null, hist: {}, options: null, status: 'idle' };
    const cold = derivsModel();
    assert.deepEqual(cold.rows.filter(r => r.data).map(r => r.id), ['okx', 'deribit', 'bitget']);
    assert.equal(cold.options.expiries[0].code, 'SERVER');
    assert.equal(cold.loading, false);
  } finally { state.snap = before.snap; state.derivs = before.derivs; }
});
