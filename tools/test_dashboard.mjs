// ============================================================================
// BTC Terminal — dashboard tests (no network, no dependencies)
// ============================================================================
// Run:  node --test tools/test_dashboard.mjs
//
// What is covered:
//   - Indonesian number/time formatting and the engine-code -> label tables
//   - the LTF probability helpers, checked against the engine's own output
//   - derivatives parsing, funding buckets, max pain and request paging, on recorded responses
//   - the Notifikasi screen: facts sheet, every template rule at its threshold, the LTF brief,
//     the weekly map, the calendar file, the text copied for Gemini, and the trigger history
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
import {
  evaluateBottomingProcess,
  evaluateLongWashout,
  evaluateShortWashout,
  evaluateBearPumpBartWatch,
  evaluateWeeklyOpenFakeout,
  evaluateIntraRangeW2Sweep,
  evaluateSpotBuyingReturn,
  evaluateShortReloadGuard,
  evaluateOptionsExpiryPin,
  evaluateTrappedLateShorts,
  evaluateTrappedLateLongs,
  summarizeMultiVenueFunding,
  evaluateMultiVenueFundingBreadth,
  evaluateBearMTopRollover,
  evaluateBearRangeHighPurge,
  evaluateRetailShortCapitulation,
  evaluateFailedBreakdownSqueeze,
  evaluateSwingMicroscope,
  evaluateHighBounceRocketRadar,
  parseDeribitMajorExpiry,
  formatBearBartTelegramLines,
  formatSwingRadarTelegramLines,
  formatLiquidityMicroRadarLines,
} from '../btc_ltf_alert.mjs';
import { evaluateScalpSetup, buildScalpTelegramHtml } from '../btc_scalp_engine.mjs';
import { formatTelegramHtml } from '../btc_master_engine.mjs';
import * as F from '../app/js/format.js';
import * as L from '../app/js/labels.js';
import { hourlyCloses, raceFirst, sigma4hBar, sigmaFromHud, stats24h, touchPct } from '../app/js/ltf_core.js';
import { BRIEFS_SCHEMA, SNAPSHOT_SCHEMA, advanceBriefs, assembleSite, buildLtfRadars, parseWatchLevels, publicHtf, readJournal, summarizeOrderflowAndWalls } from './build_dashboard.mjs';
import * as D from '../app/js/derivs_core.js';
import { fetchAllCurrent, fetchFundingHistory, fetchOptions } from '../app/js/derivs_fetch.js';
import { state, derivsModel, factsNow, scalpModel, radarsModel, microModel } from '../app/js/store.js';
import * as B from '../app/js/brief_core.js';
import { premium } from '../app/js/notif_live.js';
import { parseLiveMicroPayload } from '../app/js/micro_core.js';
import { viewRingkasan, collectLevels } from '../app/js/views/ringkasan.js';
import { viewHtf, computeCycleBottomStatus } from '../app/js/views/htf.js';
import { viewLtf, buildTrapMatrixRows } from '../app/js/views/ltf.js';
import { viewDerivatif } from '../app/js/views/derivatif.js';
import { viewScalp } from '../app/js/views/scalp.js';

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
    for (const need of ['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest', '.nojekyll', 'js/main.js', 'engine/btc_ltf_engine.mjs', 'engine/btc_scalp_engine.mjs', 'engine/lib/quant_core.mjs', 'icons/icon-192.png', 'icons/icon-512.png']) {
      assert.ok(files.includes(need), `${need} ada di situs`);
    }
    assert.ok(!files.includes('package.json'), 'package.json tidak ikut ke situs');
    // The only data file that ships with the app itself is the hand-edited calendar.
    assert.deepEqual(files.filter(f => f.startsWith('data/')), ['data/calendar.json']);

    // The browser runs the very same engine bytes as the Telegram bots.
    assert.ok(readFileSync(join(dir, 'engine/btc_ltf_engine.mjs')).equals(readFileSync(join(ROOT, 'btc_ltf_engine.mjs'))));
    assert.ok(readFileSync(join(dir, 'engine/btc_scalp_engine.mjs')).equals(readFileSync(join(ROOT, 'btc_scalp_engine.mjs'))));
    assert.ok(readFileSync(join(dir, 'engine/lib/quant_core.mjs')).equals(readFileSync(join(ROOT, 'lib/quant_core.mjs'))));

    const sw = readFileSync(join(dir, 'sw.js'), 'utf8');
    assert.ok(!sw.includes('__BUILD_ID__') && !sw.includes('__PRECACHE__'), 'placeholder sudah diisi');
    assert.ok(sw.includes(`const BUILD_ID = '${first.buildId}'`));
    const precache = JSON.parse(/const PRECACHE = (\[.*?\]);/s.exec(sw)[1]);
    assert.equal(precache[0], './');
    for (const f of precache.slice(1)) assert.ok(existsSync(join(dir, f)), `${f} di daftar cache benar-benar ada`);
    assert.ok(!precache.includes('sw.js'));
    assert.ok(!precache.some(f => f.startsWith('data/')), 'data selalu diambil dari jaringan dulu, tidak ikut cache aplikasi');
    for (const f of ['index.html', 'styles.css', 'js/main.js', 'engine/btc_ltf_engine.mjs', 'engine/btc_scalp_engine.mjs', 'shims/node-fs.js']) assert.ok(precache.includes(f), `${f} ikut di-cache`);

    // Same sources -> same id, so an hourly data deploy does not make phones re-download the app.
    assert.equal(assembleSite(dir).buildId, first.buildId);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('semua impor node: di file engine punya pengganti di browser', async () => {
  const html = readFileSync(join(ROOT, 'app/index.html'), 'utf8');
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1]).imports;
  const needs = new Map(); // specifier -> Set of imported names ('default' included)
  for (const file of ['btc_ltf_engine.mjs', 'btc_scalp_engine.mjs', 'lib/quant_core.mjs']) {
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

  const opt = await withFakeExchanges(routeCurrent, () => fetchOptions(AT));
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

// ---------- Notifikasi: facts sheet, template rules, weekly map, history ----------
const NOW = Date.parse('2026-12-15T03:04:00Z'); // Selasa 15 Des 2026, 10:04 WIB
const DAY = 24 * H1;
const BAD_TEXT = /undefined|NaN|null|Infinity|\[object|\$\d{1,3},\d{3}/; // also catches US-style "$45,245"

let synCache = null;
function synEngine() {
  if (!synCache) {
    const feeds = syntheticFeeds();
    const out = evaluateLtfEngine(feeds);
    synCache = { out, sigma: sigma4hBar(feeds, out, { atr, computeCalibratedProbabilities }).sigma, stats: stats24h(feeds.bars15m) };
  }
  return synCache;
}

// Public HTF output, with trigger prices placed around the given price.
const htfFixture = px => ({
  version: '2.10.0', generated_at_utc: '2026-12-15T03:02:00Z',
  book_1_invest_v2: { target_btc_spot_pct: 45, regime: 'DEEP_VALUE', action: 'HOLD' },
  book_2_trade_v2: { blended_v2_weight_pct: 0, action: 'FLAT_NO_TRADE' },
  bear_market_radar: { score_0_100: 100, light: 'MERAH' },
  combined_allocation_pct: { total_directional_crypto_pct: 22.5, total_cash_pct: 77.5 },
  confluence_intelligence: {
    us_spot_etf_flow: { ok: true, as_of: '2026-12-11', status: 'STRONG_INFLOW', sum_5d_m: 777.3 },
    whale_flow_monitor: { cb_prem_1d_bps: -8.2, cb_prem_7d_bps: -5.9, cb_prem_live_bps: -10.7, cb_prem_live_usd: -48.7 },
    fear_and_greed: { ok: true, value: 20, classification: 'Extreme Fear' },
  },
  options_and_smart_money_radar: { deribit_dvol_iv_pct: 69.3, deribit_put_call_oi: 0.821, deribit_otm_put_minus_call_skew_pts: 14.49, okx_retail_ls_ratio: 2.33, okx_retail_ls_180d_pct: 80.6 },
  next_action_triggers_usd: {
    invest_extreme_value_buy_60pct_usd: Math.round(px * 0.95),  // buy level still below the price
    invest_deep_value_buy_45pct_usd: Math.round(px * 1.12),     // buy level already passed
    invest_bull_reclaim_50pct_usd: Math.round(px * 1.10),       // reclaim level above the price
    trade_tv1_first_step_20d_usd: Math.round(px * 1.30),        // too far to matter this week
    carry_gate_min_gross_funding_pct: 3,                        // not a price
  },
});

function derivsFixture(now) {
  const row = (id, name, d) => ({ id, name, data: d && { funding_8h_pct: 0.002, oi_usd: 1e9, oi_btc: 20000, oi_24h_chg_pct: null, ls_ratio: null, vol_24h_usd: 1e9, at_ms: now - 60000, ...d } });
  const rows = [
    row('binance', 'Binance', null),
    row('okx', 'OKX', { funding_8h_pct: -0.002, oi_usd: 3e9, oi_btc: 60000, oi_24h_chg_pct: -4, ls_ratio: 2.4 }),
    row('bitget', 'Bitget', { funding_8h_pct: 0.004, oi_usd: 1e9, ls_ratio: 2.0 }),
  ];
  const t0 = Math.floor((now - 4 * DAY) / B8) * B8;
  const n = Math.floor((now - t0) / B8) + 1;
  return {
    rows, totals: D.totals(rows.map(r => r.data)),
    hist: { okx: { t0, r: Array(n).fill(0.01) }, bitget: { t0, r: Array(n).fill(0.02) } },
    options: { at_ms: now, expiries: [
      { code: '14DEC26', expiry_ms: Date.UTC(2026, 11, 14, 8), oi_btc: 1000, max_pain_usd: 60000, put_call_oi: 1 },
      { code: '18DEC26', expiry_ms: Date.UTC(2026, 11, 18, 8), oi_btc: 32136.6, max_pain_usd: 61000, put_call_oi: 0.76 },
      { code: '25DEC26', expiry_ms: Date.UTC(2026, 11, 25, 8), oi_btc: 90000, max_pain_usd: 62000, put_call_oi: 0.6 },
    ] },
  };
}

const microFixture = now => ({ at_ms: now - 2 * 60000, data: { cb_prem_bps: -6.4, cb_prem_usd: -29, okx_taker_1h_buy_m: 120, okx_taker_1h_sell_m: 100, binance_spot_delta_1h_btc: -210, okx_top_pos_ls_1h: 0.91, deribit_otm_skew_pts: 14.3, deribit_atm_iv_pct: 68 } });

function facts({ now = NOW, price, htf, derivs, micro } = {}) {
  const { out, sigma, stats } = synEngine();
  const px = price ?? out.price_usd;
  return B.buildFacts({
    now, price: px, stats, ltf: out, sigma, prob: computeCalibratedProbabilities,
    htf: htf === undefined ? htfFixture(px) : htf,
    derivs: derivs === undefined ? derivsFixture(now) : derivs,
    micro: micro === undefined ? microFixture(now) : micro,
  });
}

// Sets the three Supertrend states, with each line on the correct side of the price.
function setStruct(f, h1, h4, m30 = h1) {
  const line = (dir, far) => f.price * (dir === 'DOWN' ? 1 + far : 1 - far);
  f.st = { m30: { dir: m30, line: line(m30, 0.01) }, h1: { dir: h1, line: line(h1, 0.03) }, h4: { dir: h4, line: line(h4, 0.07) } };
  return f;
}

// A facts sheet on which only the structure rule has something to say.
function quiet(h1 = 'DOWN', h4 = 'DOWN', m30 = h1) {
  const f = setStruct(facts({ htf: null, derivs: null, micro: null }), h1, h4, m30);
  f.h1.chop = 'TRENDING_IMPULSE'; f.h1.squeeze = 'NORMAL'; f.h1.pos24 = 50; f.chg24 = 0;
  return f;
}
const sides = f => { const s = B.signals(f); return { up: s.up.map(x => x.id), dn: s.dn.map(x => x.id), all: [...s.up, ...s.dn] }; };

test('brief: lembar fakta memilih sumber yang paling baru dan tidak mengarang yang kosong', () => {
  const { out, stats } = synEngine();
  assert.equal(B.buildFacts({}), null, 'tanpa engine LTF tidak ada lembar fakta');

  const f = facts();
  assert.equal(f.price, out.price_usd);
  assert.equal(f.bar_utc, out.decision_timestamp_utc);
  assert.deepEqual([f.hi24, f.lo24], [stats.high_usd, stats.low_usd]);
  assert.equal(f.st.h1.line, out.ltf_1h_hud.supertrend_line_usd);
  assert.equal(f.lv.up48p75, out.calibrated_probability_hud.horizons.h48.upside_quantiles_usd.p75);
  assert.equal(f.engineTouch.d7dn5, out.calibrated_probability_hud.horizons.d7.touch_down_prob_pct.minus_5pct);
  assert.equal(f.touch(f.price * 1.05, 48), f.engineTouch.h48up5, 'peluang sentuh memakai fungsi engine yang sama');

  // Coinbase premium: this device's reading, then the hourly snapshot, then the HTF engine.
  assert.deepEqual([f.cb.bps, f.cb.src, f.cb.d1, f.cb.d7], [-6.4, 'snapshot', -8.2, -5.9]);
  const live = facts({ micro: { ...microFixture(NOW), live: { bps: 3.1, usd: 14, at_ms: NOW } } });
  assert.deepEqual([live.cb.bps, live.cb.src], [3.1, 'perangkat']);
  const htfOnly = facts({ micro: null });
  assert.deepEqual([htfOnly.cb.bps, htfOnly.cb.src], [-10.7, 'engine HTF']);
  assert.equal(facts({ micro: null, htf: null }).cb, null);

  // Hourly flow readings exist only when the hourly block does.
  assert.deepEqual([f.taker.ratio, f.spotDelta, f.whale], [1.2, -210, 0.91]);
  assert.deepEqual([htfOnly.taker, htfOnly.spotDelta, htfOnly.whale], [null, null, null]);
  assert.equal(f.opt.skew, 14.3, 'skew per jam lebih baru dari angka engine HTF');
  assert.equal(htfOnly.opt.skew, 14.49);

  // Derivatives: only exchanges that answered; averages weighted by open interest.
  assert.deepEqual([f.funding.n, f.funding.neg, f.funding.now], [2, 1, -0.0005]);
  assert.equal(f.funding.yday, 0.0125, 'rata-rata kemarin = (0,01 × 3 + 0,02 × 1) ÷ 4');
  assert.deepEqual([f.oi.usd, f.oi.chg24, f.oi.names, f.oi.n], [4e9, -4, ['OKX'], 2]);
  assert.deepEqual([f.ls.ratio, f.ls.names, f.ls.okxPct180], [2.3, ['OKX', 'Bitget'], 80.6]);
  const noDerivs = facts({ derivs: null });
  assert.deepEqual([noDerivs.funding, noDerivs.oi], [null, null]);
  assert.deepEqual([noDerivs.ls.ratio, noDerivs.ls.names], [2.33, ['OKX']], 'tanpa exchange, long/short dari engine HTF');
  assert.deepEqual(f.opt.expiries.map(e => e.code), ['18DEC26', '25DEC26'], 'expiry yang sudah lewat tidak ikut');

  // The place inside the 24h range follows the live price, not the last closed bar.
  const mid = (stats.high_usd + stats.low_usd) / 2;
  assert.equal(Math.round(facts({ price: mid }).h1.pos24), 50);
  assert.equal(facts({ price: stats.low_usd * 0.99 }).h1.pos24, 0);
  assert.equal(facts({ price: stats.high_usd * 1.01 }).h1.pos24, 100);

  // HTF block carries percentages only.
  assert.deepEqual([f.htf.trade.pct, f.htf.invest.pct, f.htf.bear.light, f.htf.etf.sum5], [0, 45, 'MERAH', 777.3]);
  assert.equal(facts({ htf: null }).htf, null);
});

test('brief: tiap aturan template menyala tepat di ambangnya dan di sisi yang benar', () => {
  // Structure: four combinations of 1H and 4H.
  assert.deepEqual([sides(quiet('DOWN', 'DOWN')).up, sides(quiet('DOWN', 'DOWN')).dn], [[], ['struct']]);
  assert.deepEqual([sides(quiet('UP', 'UP')).up, sides(quiet('UP', 'UP')).dn], [['struct'], []]);
  assert.deepEqual([sides(quiet('UP', 'DOWN')).up, sides(quiet('UP', 'DOWN')).dn], [['struct'], ['struct4h']]);
  assert.deepEqual([sides(quiet('DOWN', 'UP')).up, sides(quiet('DOWN', 'UP')).dn], [['struct4h'], ['struct']]);

  const htf = extra => ({ etf: null, bear: null, triggers: {}, ...extra });
  const fd = extra => ({ now: 0.002, yday: null, n: 4, neg: 0, per: [], ...extra });
  const oi = chg24 => ({ usd: 4e9, chg24, names: ['OKX'], n: 2 });
  const ls = (ratio, okxPct180 = null) => ({ ratio, names: ['OKX'], okxPct180 });
  // [what changes, expected side ('up' | 'dn' | null), rule id]
  const cases = [
    [f => { f.cb = { bps: 5, usd: 22, d1: -8, d7: -6 }; }, 'up', 'cb'],
    [f => { f.cb = { bps: -5, usd: -22, d1: -8, d7: -6 }; }, 'dn', 'cb'],
    [f => { f.cb = { bps: 4.9, usd: 20, d1: -5, d7: -6 }; }, 'up', 'cb'],      // selling pressure eased
    [f => { f.cb = { bps: 4.9, usd: 20, d1: -4.9, d7: -6 }; }, null, 'cb'],
    [f => { f.cb = { bps: -4.9, usd: -20, d1: null, d7: null }; }, null, 'cb'],
    [f => { f.spotDelta = 150; }, 'up', 'spotDelta'],
    [f => { f.spotDelta = -150; }, 'dn', 'spotDelta'],
    [f => { f.spotDelta = 149; }, null, 'spotDelta'],
    [f => { f.taker = { ratio: 1.15 }; }, 'up', 'taker'],
    [f => { f.taker = { ratio: 0.86 }; }, 'dn', 'taker'],
    [f => { f.taker = { ratio: 0.9 }; }, null, 'taker'],
    [f => { f.oi = oi(-2); f.chg24 = -1; }, 'up', 'oi'],                        // leverage flushed
    [f => { f.oi = oi(2); f.chg24 = -1; }, 'dn', 'oi'],
    [f => { f.oi = oi(2); f.chg24 = 1; }, 'dn', 'oi'],
    [f => { f.oi = oi(-2); f.chg24 = 1; }, 'dn', 'oi'],
    [f => { f.oi = oi(-1.9); f.chg24 = -3; }, null, 'oi'],
    [f => { f.oi = oi(-5); f.chg24 = -0.9; }, null, 'oi'],
    [f => { f.oi = oi(null); f.chg24 = -3; }, null, 'oi'],
    [f => { f.funding = fd({ now: 0.03 }); }, 'dn', 'funding'],
    [f => { f.funding = fd({ now: -0.01, neg: 4 }); }, 'up', 'funding'],
    [f => { f.funding = fd({ now: 0.002, yday: 0.007 }); }, 'up', 'funding'],   // cooling
    [f => { f.funding = fd({ now: 0.002, yday: 0.0069 }); }, null, 'funding'],
    [f => { f.funding = fd({ now: 0.005 }); f.chg24 = -2; }, 'dn', 'funding'],  // longs not giving up
    [f => { f.funding = fd({ now: 0.005 }); f.chg24 = -1.9; }, null, 'funding'],
    [f => { f.funding = fd({ now: -0.001, neg: 2 }); }, 'up', 'funding'],
    [f => { f.funding = fd({ now: -0.001, neg: 1 }); }, null, 'funding'],
    [f => { f.ls = ls(2.0); }, 'dn', 'ls'],
    [f => { f.ls = ls(1.5, 75); }, 'dn', 'ls'],
    [f => { f.ls = ls(1.0); }, 'up', 'ls'],
    [f => { f.ls = ls(1.5, 25); }, 'up', 'ls'],
    [f => { f.ls = ls(1.5, 50); }, null, 'ls'],
    [f => { f.whale = 1.0; }, 'up', 'whale'],
    [f => { f.whale = 0.95; }, 'dn', 'whale'],
    [f => { f.whale = 0.97; }, null, 'whale'],
    [f => { f.opt.skew = 25; }, 'dn', 'skew'],
    [f => { f.opt.skew = 8; }, 'dn', 'skew'],
    [f => { f.opt.skew = 3; }, 'dn', 'skew'],
    [f => { f.opt.skew = -3; }, 'up', 'skew'],
    [f => { f.opt.skew = 2.9; }, null, 'skew'],
    [f => { f.h1.chop = 'CHOP_NOISE'; f.h1.ker = 0.11; }, 'dn', 'chop'],
    [f => { f.h1.squeeze = 'SQUEEZE_COIL'; f.h1.bbwPct = 12; }, 'dn', 'chop'],
    [f => { f.h1.pos24 = 20; }, 'dn', 'range'],
    [f => { f.h1.pos24 = 80; }, 'up', 'range'],
    [f => { f.h1.pos24 = 21; }, null, 'range'],
    [f => { f.htf = htf({ etf: { sum5: 300, asOf: '2026-12-11' } }); }, 'up', 'etf'],
    [f => { f.htf = htf({ etf: { sum5: -300, asOf: '2026-12-11' } }); }, 'dn', 'etf'],
    [f => { f.htf = htf({ etf: { sum5: 299, asOf: '2026-12-11' } }); }, null, 'etf'],
    [f => { f.htf = htf({ bear: { score: 100, light: 'MERAH' } }); }, 'dn', 'bear'],
    [f => { f.htf = htf({ bear: { score: 70, light: 'ORANYE' } }); }, 'dn', 'bear'],
    [f => { f.htf = htf({ bear: { score: 20, light: 'HIJAU' } }); }, null, 'bear'],
  ];
  cases.forEach(([change, side, id], i) => {
    const f = quiet(); change(f);
    const s = sides(f);
    assert.equal(s.up.includes(id), side === 'up', `kasus ${i + 1} (${id}): sisi pembeli`);
    assert.equal(s.dn.includes(id), side === 'dn', `kasus ${i + 1} (${id}): sisi tekanan`);
    for (const x of s.all) assert.ok(!BAD_TEXT.test(x.text), `kasus ${i + 1}: "${x.text}"`);
  });
  assert.equal(B.RULE_DOCS.length, 13, 'daftar aturan di layar');

  // Wording that depends on a second number.
  const text = (change, id) => { const f = quiet(); change(f); return B.plain(B.signals(f).dn.concat(B.signals(f).up).find(x => x.id === id).text); };
  assert.match(text(f => { f.ls = ls(2.5); f.chg24 = -1; }, 'ls'), /^Ritel belum kapitulasi: long\/short akun 2,50 \(OKX\)\.$/);
  assert.match(text(f => { f.ls = ls(2.5, 81); f.chg24 = 0.5; }, 'ls'), /^Ritel padat di sisi long: .*OKX lebih tinggi dari 81% hari dalam 180 hari terakhir\.$/);
  assert.match(text(f => { f.opt.skew = 25; f.opt.dvol = 69.7; }, 'skew'), /^Opsi panik: skew put − call \+25,0 poin, DVOL 69,7\./);
  assert.match(text(f => { f.cb = { bps: -9.3, usd: -42, d1: -8, d7: -5.9 }; }, 'cb'), /^Spot AS masih menjual: Coinbase Premium −9,3 bps \(−\$42\); rata-rata 7 hari −5,9 bps\.$/);
  assert.match(text(f => { f.funding = fd({ now: -0.0006, n: 4, neg: 2 }); }, 'funding'), /^Funding condong negatif: rata-rata −0,0006% per 8 jam, negatif di 2 dari 4 exchange\./);

  // The most important sentences come first.
  const many = quiet();
  many.htf = htf({ bear: { score: 100, light: 'MERAH' }, etf: { sum5: -500, asOf: '2026-12-11' } });
  many.h1.pos24 = 5; many.whale = 0.9; many.cb = { bps: -9, usd: -40, d1: null, d7: null }; many.opt.skew = 30; many.ls = ls(2.6);
  assert.deepEqual(sides(many).dn, ['struct', 'cb', 'ls', 'skew', 'whale', 'range', 'bear', 'etf']);
});

test('brief LTF: judul, kesimpulan, penentu dan sikap mengikuti struktur', () => {
  assert.equal(B.ltfBrief(null), null);
  const head = (h1, h4, m30) => B.ltfBrief(quiet(h1, h4, m30)).headline;
  assert.equal(head('DOWN', 'DOWN', 'DOWN'), 'Tiga timeframe turun, tekanan masih utuh');
  assert.equal(head('DOWN', 'DOWN', 'UP'), 'Pantulan 30m di dalam struktur turun');
  assert.equal(head('UP', 'UP', 'UP'), 'Tiga timeframe naik, struktur intraday utuh');
  assert.equal(head('UP', 'UP', 'DOWN'), 'Koreksi 30m di dalam struktur naik');
  assert.equal(head('UP', 'DOWN'), '1H naik di dalam 4H turun: masih pantulan');
  assert.equal(head('DOWN', 'UP'), '1H turun di dalam 4H naik: masih koreksi');

  // Three timeframes down, nothing on the buyers' side.
  const f = quiet();
  const br = B.ltfBrief(f);
  assert.deepEqual([br.kind, br.at_ms, br.price, br.bar_utc], ['ltf', NOW, f.price, f.bar_utc]);
  assert.match(B.plain(br.lead), /^Harga 10:04 WIB: \$[\d.]+, 0,0% dalam 24 jam\. Rentang 24 jam \$[\d.]+ – \$[\d.]+; harga [+−][\d,]+% dari low dan [+−][\d,]+% dari high\.$/);
  assert.match(B.plain(br.verdict), /^Tekanan masih dominan: 1H dan 4H turun\. Perlakukan kenaikan sebagai retest sampai 1H ST/);
  assert.deepEqual([br.pros.title, br.pros.items.length, br.cons.title, br.cons.items.length], ['Belum ada tanda di sisi pembeli', 0, 'Satu rem yang masih menahan', 1]);
  const [up, dn] = br.deciders;
  assert.deepEqual([up.side, up.level, up.hours], ['up', f.st.h1.line, 24]);
  const odds = F.pct(touchPct(computeCalibratedProbabilities, f.price, synEngine().sigma, f.st.h1.line, 24), 0, { sign: false });
  assert.ok(B.plain(up.text).startsWith(`Close 1H > ${F.usd(f.st.h1.line)}: 1H ST balik naik`) && B.plain(up.text).endsWith(`Peluang tersentuh dalam 24 jam: ${odds}.`), up.text);
  assert.ok(B.plain(up.text).includes(`${F.usd(f.st.h4.line)} (4H ST)`), 'ruang di atas menyebut 4H ST sebagai jangkar');
  assert.equal(dn.side, 'dn');
  assert.ok(dn.level < f.price && B.plain(dn.text).startsWith(`Close 1H < ${F.usd(dn.level)}`));
  assert.match(B.plain(br.stance[0]), /^Jangan kejar pantulan selama harga di bawah 1H ST/);
  assert.match(br.stance[1], /Data engine HTF belum tersedia.*bukan sinyal entry\.$/);

  // 30m already up inside a falling structure: the 30m line is what decides the downside.
  const bounce = quiet('DOWN', 'DOWN', 'UP');
  assert.deepEqual(B.ltfBrief(bounce).deciders.map(d => [d.side, d.level]), [['up', bounce.st.h1.line], ['dn', bounce.st.m30.line]]);
  // 1H up, 4H down: the 4H line above and the 1H line below.
  const mixed = quiet('UP', 'DOWN');
  assert.deepEqual(B.ltfBrief(mixed).deciders.map(d => [d.side, d.level, d.hours]), [['up', mixed.st.h4.line, 48], ['dn', mixed.st.h1.line, 24]]);
  assert.match(B.plain(B.ltfBrief(mixed).verdict), /^Pantulan 1H sudah sah .* Ini lower high sampai ada 4H Close > \$/);
  assert.match(B.plain(B.ltfBrief(quiet('UP', 'UP')).pros.title), /^Satu tanda kenaikan masih sehat$/);
  assert.match(B.plain(B.ltfBrief(quiet('DOWN', 'UP')).verdict), /^Koreksi 1H di dalam 4H naik\./);

  // Three buyer signs do not change the verdict while the structure is down.
  const three = quiet(); three.whale = 1.2; three.spotDelta = 300; three.opt.skew = -5;
  assert.match(B.ltfBrief(three).verdict, /^Ada tiga tanda pembeli, tetapi struktur BELUM berubah/);

  // More sentences than fit: five shown, the rest kept for "Lihat N lainnya" and for the copied text.
  const many = quiet();
  many.htf = { etf: { sum5: -500, asOf: '2026-12-11' }, bear: { score: 100, light: 'MERAH' }, trade: { pct: 0, action: 'FLAT_NO_TRADE' }, invest: { pct: 22.5, regime: 'DEEP_VALUE' }, triggers: {} };
  many.h1.pos24 = 5; many.whale = 0.9; many.cb = { bps: -9, usd: -40, d1: null, d7: null }; many.opt.skew = 30;
  const long = B.ltfBrief(many);
  assert.deepEqual([long.cons.title, long.cons.items.length, long.cons.more.length], ['Tujuh rem yang masih menahan', 5, 2]);
  const txt = B.briefText(long);
  for (const part of [long.headline.toUpperCase(), 'Kesimpulan: ', '1. Belum ada tanda di sisi pembeli', '• Tidak ada data yang melewati ambang di sisi pembeli.', '2. Tujuh rem yang masih menahan', 'Penentu berikutnya', 'Sikap paling aman', 'Buku Trade: 0% BTC', 'Buku Invest: 22,5% BTC', 'Bear Radar: 100 · Merah', 'bukan nasihat keuangan']) {
    assert.ok(txt.includes(part), `teks salin memuat "${part}"`);
  }
  assert.equal(txt.split('\n').filter(l => l.startsWith('• ')).length, 1 + 7 + 2 + 2, 'semua kalimat ikut di teks salin');
  assert.ok(!txt.includes('**') && B.briefText(long, { bold: true }).includes('**'));
  assert.ok(!BAD_TEXT.test(txt), txt);
  assert.equal(B.briefText(null), '');

  // Written for a trigger: the headline names it, the opening carries its detail.
  const trig = B.ltfBrief(f, { triggers: [
    { key: 'H1_ST_FLIP_DOWN', title: '1H ST FLIP DOWN', detail: 'Close 1H $45.245 | Garis 1H ST: $46.939' },
    { key: 'DONCHIAN_24H_BREAKDOWN', title: 'Jebol 24H Low', detail: 'x' },
  ] });
  assert.equal(trig.headline, `1H Supertrend berbalik turun di ${F.usd(f.st.h1.line)}`);
  assert.ok(trig.lead.startsWith('Pemicu: Close 1H $45.245 | Garis 1H ST: $46.939. Pemicu lain pada bar yang sama: Support 24 jam jebol. Harga '), trig.lead);
  assert.equal(B.ltfBrief(f, { triggers: [{ key: 'LVL_DN_PUT_WALL', title: 'Jebol Bawah: Put Wall ($43,0k)' }] }).headline, 'Jebol Bawah: Put Wall ($43,0k)');
  assert.equal(B.cleanTitle('🔴 1H ST FLIP DOWN (Selaras 4H BEAR!)'), '1H ST FLIP DOWN (Selaras 4H BEAR!)');
  assert.equal(B.cleanTitle('📉 Jebol 24H Low ($45,050)'), 'Jebol 24H Low ($45.050)');
});

test('kalender: isi yang rusak dibuang, file bawaan valid', () => {
  const evs = B.calendarEvents({ acara: [
    { tanggal: '2026-12-15', jam_wib: '8.30', nama: ' US PPI ', konsensus: ' +0,2% ', dampak: 'tinggi', arah: 'tinggi_turun', catatan: '' },
    { tanggal: '2026-12-16', nama: 'Tanpa jam', dampak: 'heboh', arah: 'naik' },
    { tanggal: '16-12-2026', nama: 'Tanggal salah' },
    { tanggal: '2026-12-17', nama: '   ' },
    null, 'teks',
  ] });
  assert.deepEqual(evs, [
    { date: '2026-12-15', time: '08:30', name: 'US PPI', consensus: '+0,2%', impact: 'tinggi', dir: 'tinggi_turun', note: null },
    { date: '2026-12-16', time: null, name: 'Tanpa jam', consensus: null, impact: 'sedang', dir: null, note: null },
  ]);
  assert.deepEqual([B.calendarEvents(null), B.calendarEvents({ acara: 'x' })], [[], []]);

  const cal = JSON.parse(readFileSync(join(ROOT, 'app/data/calendar.json'), 'utf8'));
  assert.match(cal.diperbarui, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(typeof cal.sumber === 'string' && cal.sumber.length > 10, 'asal jadwal ditulis');
  assert.equal(B.calendarEvents(cal).length, cal.acara.length, 'semua acara di file terbaca');
  for (const e of cal.acara) {
    assert.ok(['tinggi', 'sedang', 'rendah'].includes(e.dampak), `${e.nama}: dampak`);
    assert.ok(e.arah == null || ['tinggi_turun', 'tinggi_naik', 'ketat_turun'].includes(e.arah), `${e.nama}: arah`);
    assert.ok(e.jam_wib == null || /^\d{2}:\d{2}$/.test(e.jam_wib), `${e.nama}: jam`);
  }
});

test('peta mingguan: hari, acara, level dan peluang', () => {
  const cal = JSON.parse(readFileSync(join(ROOT, 'app/data/calendar.json'), 'utf8'));
  cal.acara = [ // the week of 15 Dec 2026, fixed here so that editing the shipped file does not break the test
    { tanggal: '2026-12-15', jam_wib: '20:30', nama: 'US PPI November', konsensus: 'headline −0,2%', dampak: 'tinggi', arah: 'tinggi_turun' },
    { tanggal: '2026-12-16', jam_wib: '21:45', nama: 'US Flash PMI', dampak: 'sedang', arah: null },
    { tanggal: '2026-12-16', jam_wib: '20:30', nama: 'US Retail Sales', konsensus: '0,0%', dampak: 'tinggi', arah: null },
    { tanggal: '2026-12-18', jam_wib: '10:00', nama: 'Keputusan suku bunga BoJ', dampak: 'tinggi', arah: 'ketat_turun', catatan: 'Jam perkiraan.' },
    { tanggal: '2026-12-18', nama: 'Triple Witching AS', dampak: 'sedang', arah: null },
    { tanggal: '2026-12-23', jam_wib: '20:30', nama: 'US PCE', dampak: 'tinggi', arah: 'tinggi_turun' },
  ];
  assert.equal(B.weeklyMap(null, cal), null);
  assert.equal(B.weekStart(NOW), '2026-12-14');

  const f = setStruct(facts(), 'DOWN', 'DOWN');
  const map = B.weeklyMap(f, cal);
  assert.equal(map.title, 'Peta pergerakan sisa minggu ini (Selasa 15 Des → Minggu 20 Des, WIB)');
  assert.deepEqual(map.days.map(d => d.label), ['Selasa (15 Des, hari ini)', 'Rabu (16 Des)', 'Kamis (17 Des)', 'Jumat (18 Des)', 'Sabtu–Minggu (19–20 Des)']);
  assert.deepEqual(map.days.map(d => d.items.length), [1, 2, 0, 3, 0]);
  assert.deepEqual(map.days.map(d => d.climax), [false, false, false, true, false], 'Jumat paling padat');
  assert.equal(map.calendar.count, 5, 'acara 23 Des di luar minggu ini');

  const plainHead = it => B.plain(it.head);
  assert.equal(plainHead(map.days[0].items[0]), 'US PPI November (20:30 WIB), konsensus headline −0,2%');
  assert.deepEqual(map.days[0].items[0].lines, ['Di atas konsensus → jalur bawah. Di bawah atau sama dengan konsensus → jalur atas.']);
  assert.deepEqual(map.days[1].items.map(plainHead), ['US Retail Sales (20:30 WIB), konsensus 0,0%', 'US Flash PMI (21:45 WIB)'], 'urut jam');
  assert.deepEqual(map.days[3].items.map(plainHead), ['Keputusan suku bunga BoJ (10:00 WIB)', 'Triple Witching AS', 'Expiry opsi Deribit 18DEC26 (15:00 WIB)']);
  assert.deepEqual(map.days[3].items[0].lines, ['Nada ketat (hawkish) → jalur bawah. Nada longgar (dovish) → jalur atas.', 'Jam perkiraan.']);
  assert.match(B.plain(map.days[3].items[2].lines[0]), /^Max pain \$61\.000 \([+−][\d,]+% dari harga\), put\/call OI 0,76, open interest 32\.137 BTC\.$/);

  // Days that end within 48 hours speak in 48-hour levels, later days in 7-day levels.
  assert.deepEqual(map.days.map(d => d.paths?.horizon ?? null), ['level 48 jam', 'level 48 jam', null, 'level 7 hari', null]);
  assert.match(B.plain(map.days[0].paths.up), /^Jalur atas: .* Selama belum ada 4H Close > \$[\d.]+, kenaikan masih lower high\.$/);
  assert.match(B.plain(map.days[3].paths.up), /^Jalur atas: \$[\d.]+ \(7D UP Median\) hingga \$[\d.]+ \(7D UP p75\)\./);
  assert.match(B.plain(map.days[3].paths.dn), /^Jalur bawah: \$[\d.]+ \(7D DD Median\) hingga \$[\d.]+ \(7D DD p75\)\.$/);

  // Which level is reached first: the engine's race, shown as two shares of 100.
  const race = raceFirst(computeCalibratedProbabilities, f.price, synEngine().sigma, f.st.h4.line, f.lv.dd48p75);
  assert.deepEqual([map.paths.up.pct, map.paths.dn.pct], [Math.round(race.up), 100 - Math.round(race.up)]);
  assert.ok(B.plain(map.paths.up.text).startsWith(`${F.usd(f.st.h4.line)} (4H ST) tersentuh lebih dulu; tekanan 4H baru gugur`));

  // Key levels: highest first, the price in its place, the engine's own 7-day odds.
  const prices = map.levels.map(l => l.price);
  assert.deepEqual(prices, [...prices].sort((a, c) => c - a));
  assert.equal(map.levels.filter(l => l.now).length, 1);
  assert.equal(map.levels.find(l => l.now).price, f.price);
  const names = map.levels.map(l => l.name);
  for (const need of ['4H ST', '1H ST', '48H DD p75', '7D UP p75', 'Max pain 18DEC26', 'Invest: beli ekstrem 60% (MVRV < 0,85)', 'Invest: reclaim bull 50% (SMA200 1D +3%)']) assert.ok(names.includes(need), need);
  assert.ok(!names.includes('Invest: beli siklus 45% (MVRV < 1,00)'), 'pemicu beli yang sudah terlewati tidak ditulis sebagai pemicu di atas');
  assert.ok(!names.some(n => /tv1|TV1/.test(n)), 'pemicu yang lebih jauh dari 15% tidak ikut');
  for (const l of map.levels.filter(l => !l.now)) {
    assert.equal(l.touch7, touchPct(computeCalibratedProbabilities, f.price, synEngine().sigma, l.price, 168), l.name);
    assert.ok(Math.abs(l.dist - ((l.price / f.price) - 1) * 100) < 1e-9);
  }
  assert.match(B.plain(map.stance.at(-1)), /^Pemicu Invest berikutnya di bawah harga: beli ekstrem 60% \(MVRV < 0,85\) di \$[\d.]+ \(−5,0%\)\.$/);
  assert.match(B.plain(map.calib), /^Kalibrasi engine LTF dari close 1H \$[\d.]+: peluang menyentuh −5% .* dalam 7 hari \d+%, dan menyentuh \+5% .* dalam 48 jam \d+%\. Volatilitas tahunan dari ATR 4H: [\d,]+%\.$/);

  const txt = B.briefText(map);
  for (const part of [map.title.toUpperCase(), '4. Jumat (18 Des) — HARI PALING PADAT', '5. Sabtu–Minggu (19–20 Des)', '• Tidak ada acara di kalender.', 'Mana yang tersentuh dulu (hitungan engine)', 'Aksi resmi mesin', 'Level kunci', '— Harga sekarang']) {
    assert.ok(txt.includes(part), `teks salin memuat "${part}"`);
  }
  assert.ok(!txt.includes('**') && !BAD_TEXT.test(txt), txt);

  // Monday: the whole week. Sunday: through the next Sunday.
  const monday = B.weeklyMap(f, cal, { now: Date.parse('2026-12-14T01:00:00Z') });
  assert.equal(monday.title, 'Peta pergerakan minggu ini (Senin 14 Des → Minggu 20 Des, WIB)');
  assert.equal(monday.days[0].label, 'Senin (14 Des, hari ini)');
  const sunday = B.weeklyMap(f, cal, { now: Date.parse('2026-12-20T05:00:00Z') });
  assert.equal(sunday.title, 'Peta pergerakan sisa minggu ini (Minggu 20 Des → Minggu 27 Des, WIB)');
  assert.ok(sunday.days.some(d => d.items.some(it => it.head.startsWith('US PCE'))));
  // Just after midnight WIB the day has already changed, although it is still the day before in UTC.
  assert.equal(B.weeklyMap(f, cal, { now: Date.parse('2026-12-15T17:30:00Z') }).days[0].label, 'Rabu (16 Des, hari ini)');

  // Empty calendar: one collapsed entry, no busiest day; a week that crosses into a new month.
  const empty = B.weeklyMap(facts({ derivs: null }), { acara: [] });
  assert.deepEqual(empty.days.map(d => [d.label, d.climax, d.paths]), [['Selasa–Minggu (15–20 Des)', false, null]]);
  assert.equal(empty.calendar.count, 0);
  const newYear = B.weeklyMap(facts({ derivs: null, now: Date.parse('2026-12-29T03:00:00Z') }), { acara: [] });
  assert.equal(newYear.days[0].label, 'Selasa–Minggu (29 Des–3 Jan)');
  assert.equal(newYear.title, 'Peta pergerakan sisa minggu ini (Selasa 29 Des → Minggu 3 Jan, WIB)');

  // 4H up: the level above is the 48H p75, with no "lower high" caveat.
  const upMap = B.weeklyMap(setStruct(facts(), 'UP', 'UP'), cal);
  assert.ok(B.plain(upMap.paths.up.text).endsWith('(48H UP p75) tersentuh lebih dulu'));
  assert.ok(!B.plain(upMap.days[0].paths.up).includes('lower high'));
});

test('salin untuk Gemini: instruksi, lembar fakta lengkap dan draf', () => {
  const cal = { diperbarui: '2026-12-15', acara: [{ tanggal: '2026-12-15', jam_wib: '20:30', nama: 'US PPI November', konsensus: '+0,2%', dampak: 'tinggi', arah: 'tinggi_turun' }] };
  const f = setStruct(facts(), 'DOWN', 'DOWN');
  const sheet = B.factsText(f);
  for (const part of ['Waktu lembar fakta: 15 Des 2026', '[Harga]', '[Struktur engine LTF (Supertrend 10,3)]', '- 1H ST: TURUN di $', '[Level dan peluang engine LTF]', '- 48H DD p75: $', '[Spot dan mikrostruktur]', '- Coinbase Premium: −6,4 bps (−29 USD) · snapshot 10:02 WIB · rata-rata kemarin −8,2 bps · rata-rata 7 hari −5,9 bps', '- Spot Binance taker beli − jual, 1H terakhir: −210 BTC', '- OKX kontrak taker beli ÷ jual, 1H terakhir: 1,20', '[Derivatif]', '- Funding rata-rata tertimbang OI: −0,0005% per 8 jam (rata-rata kemarin +0,0125%)', '- Funding per exchange: OKX −0,0020% · Bitget +0,0040%', '- Long/short akun: 2,30 (OKX dan Bitget); OKX persentil 81 dari 180 hari', '[Opsi Deribit]', '- Skew put − call (OTM, 14–45 hari): +14,3 poin', '- Expiry 18DEC26 (18 Des, 15:00 WIB): max pain $61.000, put/call 0,76, OI 32.137 BTC', '[Engine HTF v2.10.0 (keputusan posisi ada di sini)]', '- Buku Trade: 0% BTC', '- Buku Invest: 45% BTC', '- Alokasi gabungan: 22,5% kripto, 77,5% kas', '- Bear Radar: 100 dari 100 · Merah', '- ETF spot AS, arus 5 hari: +$777 jt (data 2026-12-11)']) {
    assert.ok(sheet.includes(part), `lembar fakta memuat "${part}"\n${sheet}`);
  }
  assert.ok(!BAD_TEXT.test(sheet), sheet);
  assert.ok(!/capital|modal/i.test(sheet), 'lembar fakta tidak membawa modal');
  // Missing sources leave their lines out instead of printing blanks.
  const bare = B.factsText(setStruct(facts({ htf: null, derivs: null, micro: null }), 'UP', 'UP'));
  assert.ok(!BAD_TEXT.test(bare) && !bare.includes('Engine HTF') && !bare.includes('Coinbase') && !bare.includes('Funding'), bare);
  assert.equal(B.factsText(null), '');

  const br = B.ltfBrief(f);
  const prompt = B.geminiPrompt('ltf', f, br, cal);
  assert.ok(prompt.startsWith('Kamu analis mikrostruktur BTC. Tulis BRIEF LTF dari lembar fakta di bawah.'));
  for (const part of ['Jangan mengarang angka, level, berita, atau jadwal.', 'jangan mengubah tulisan ini menjadi sinyal entry', 'penilaian, tidak dikalibrasi', 'LEMBAR FAKTA\n' + sheet, 'DRAF TEMPLATE', B.briefText(br)]) assert.ok(prompt.includes(part), part);
  assert.ok(!prompt.includes('KALENDER') && !prompt.includes('**'));

  const map = B.weeklyMap(f, cal);
  const weekly = B.geminiPrompt('weekly', f, map, cal);
  assert.ok(weekly.startsWith('Kamu analis pasar BTC. Tulis PETA MINGGUAN'));
  for (const part of ['KALENDER (diisi manual, belum tentu lengkap) — diperbarui 2026-12-15', '- 2026-12-15 20:30 WIB: US PPI November (konsensus +0,2%) · dampak tinggi', 'LEMBAR FAKTA\n' + sheet, B.briefText(map)]) assert.ok(weekly.includes(part), part);
  assert.ok(B.geminiPrompt('weekly', f, map, { acara: [] }).includes('- (kosong)'));
  assert.deepEqual([B.geminiPrompt('ltf', null, br), B.geminiPrompt('ltf', f, null)], ['', '']);
});

test('riwayat pemicu: aturan dan jeda sama dengan alert Telegram', () => {
  const eng = synEngine().out;
  const f = facts();
  const micro = { live_spot_usd: eng.price_usd + 12, cb_prem_bps: -3, deribit_otm_skew_pts: 12, okx_top_pos_ls_1h: 0.9, closed_1h_bars: [] };
  const hourLater = e => ({ ...e, decision_timestamp_utc: new Date(Date.parse(e.decision_timestamp_utc) + H1).toISOString() });
  const alert = { key: 'H1_ST_FLIP_DOWN', severity: 'HIGH', title: '🔴 1H ST FLIP DOWN (Selaras 4H BEAR!)', detail: 'Close 1H $45,245 | Garis 1H ST: $46,939' };
  let calls = [];
  const fire = list => args => { calls.push(args); return list; };

  // First run, nothing published yet: the state is recorded, nothing is reported.
  const first = advanceBriefs({ prev: null, eng, micro, facts: f, nowMs: NOW, evaluate: fire([alert]) });
  assert.equal(calls.length, 0, 'kondisi yang sudah lama benar tidak dilaporkan sebagai berita');
  assert.deepEqual([first.schema, first.items, first.new_count, first.updated_utc], [BRIEFS_SCHEMA, [], 0, '2026-12-15T03:04:00Z']);
  assert.deepEqual(first.state, {
    last_bar_utc: eng.decision_timestamp_utc, last_price_usd: micro.live_spot_usd,
    last_1h_st_dir: eng.ltf_1h_hud.supertrend_10_3_dir, last_4h_st_dir: eng.htf_4h_anchor.supertrend_dir,
    last_e1b_status: eng.htf_4h_anchor.e1b_long_only_status ?? null,
    last_cb_prem_bps: -3, last_skew_pts: 12, last_top_pos_ls: 0.9,
    last_bottom_8h_bar_utc: null, last_top_12h_bar_utc: null,
    last_fired_ms: {},
  });
  // A file in an unknown format is treated the same way.
  assert.deepEqual(advanceBriefs({ prev: { schema: 99, items: [{ id: 'x' }], state: {} }, eng, micro, facts: f, nowMs: NOW, evaluate: fire([alert]) }).items, []);
  assert.equal(calls.length, 0);

  // The same closed bar again: not checked twice.
  assert.equal(advanceBriefs({ prev: first, eng, micro, facts: f, nowMs: NOW + 60000, evaluate: fire([alert]) }).new_count, 0);
  assert.equal(calls.length, 0);

  // A new bar: the rules run on the carried state (with bars4h forwarded); a trigger is stored with its brief.
  const eng2 = hourLater(eng), levels = parseWatchLevels('43000:Put Wall:DN'), dummy4h = [{ t: 1, o: 1, h: 2, l: 1, c: 2 }];
  const second = advanceBriefs({ prev: first, eng: eng2, prev4hEng: eng, micro, facts: f, nowMs: NOW + H1, watchLevels: levels, cooldownHours: 4, bars4h: dummy4h, evaluate: fire([alert]) });
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].state, calls[0].eng, calls[0].prev4hEng, calls[0].micro, calls[0].watchLevels, calls[0].cooldownHours, calls[0].nowMs, calls[0].bars4h], [first.state, eng2, eng, micro, levels, 4, NOW + H1, dummy4h]);
  assert.deepEqual([second.new_count, second.items.length], [1, 1]);
  const item = second.items[0];
  assert.deepEqual([item.id, item.at_ms, item.bar_utc], [eng2.decision_timestamp_utc, NOW + H1, eng2.decision_timestamp_utc]);
  assert.deepEqual(item.triggers, [{ key: 'H1_ST_FLIP_DOWN', severity: 'HIGH', title: '1H ST FLIP DOWN (Selaras 4H BEAR!)', detail: 'Close 1H $45.245 | Garis 1H ST: $46.939' }]);
  assert.equal(item.brief.headline, `1H Supertrend berbalik turun di ${F.usd(f.st.h1.line)}`);
  assert.ok(item.brief.lead.startsWith('Pemicu: Close 1H $45.245 | Garis 1H ST: $46.939. Harga '));
  assert.deepEqual(second.state.last_fired_ms, { H1_ST_FLIP_DOWN: NOW + H1 });
  assert.equal(second.state.last_bar_utc, eng2.decision_timestamp_utc);
  assert.ok(!BAD_TEXT.test(B.briefText(item.brief)));
  JSON.parse(JSON.stringify(second)); // the file content survives a round trip

  // A quiet bar keeps the history; the newest 30 are kept; week-old cooldown marks are dropped.
  calls = [];
  const eng3 = hourLater(eng2);
  const quietRun = advanceBriefs({ prev: second, eng: eng3, micro, facts: f, nowMs: NOW + 2 * H1, evaluate: fire([]) });
  assert.deepEqual([quietRun.new_count, quietRun.items, quietRun.state.last_fired_ms], [0, second.items, second.state.last_fired_ms]);
  const full = { ...second, items: Array.from({ length: 30 }, (_, i) => ({ id: 'lama-' + i })), state: { ...second.state, last_fired_ms: { TUA: NOW - 8 * DAY, BARU: NOW - DAY } } };
  const capped = advanceBriefs({ prev: full, eng: eng3, micro, facts: f, nowMs: NOW + 2 * H1, evaluate: fire([alert]) });
  assert.deepEqual([capped.items.length, capped.items[0].id, capped.items[1].id, capped.items.at(-1).id], [30, eng3.decision_timestamp_utc, 'lama-0', 'lama-28']);
  assert.deepEqual(capped.state.last_fired_ms, { BARU: NOW - DAY, H1_ST_FLIP_DOWN: NOW + 2 * H1 });

  // With the alert's real rules: a 1H Supertrend that differs from the stored state is a flip,
  // and the 6-hour pause keeps the same trigger from repeating.
  const dir = eng.ltf_1h_hud.supertrend_10_3_dir, other = dir === 'UP' ? 'DOWN' : 'UP', key = `H1_ST_FLIP_${dir}`;
  const stale = { ...first, state: { ...first.state, last_1h_st_dir: other } };
  const real = advanceBriefs({ prev: stale, eng: eng2, micro, facts: f, nowMs: NOW + H1 });
  assert.ok(real.items[0].triggers.some(t => t.key === key), JSON.stringify(real.items[0]?.triggers));
  assert.equal(real.state.last_1h_st_dir, dir);
  assert.equal(real.state.last_fired_ms[key], NOW + H1);
  assert.deepEqual([real.new_count, real.items.length], [1, 1]);
  const steady = advanceBriefs({ prev: real, eng: eng3, micro, facts: f, nowMs: NOW + 2 * H1 });
  assert.deepEqual([steady.new_count, steady.items.length], [0, 1], 'arah tidak berubah: tidak ada pemicu baru');
  const flippedBack = { ...real, state: { ...real.state, last_1h_st_dir: other } };
  const again = advanceBriefs({ prev: flippedBack, eng: eng3, micro, facts: f, nowMs: NOW + 2 * H1 });
  assert.deepEqual([again.new_count, again.items.length], [0, 1], 'pemicu yang sama ditahan selama jeda 6 jam');
  const later = advanceBriefs({ prev: flippedBack, eng: eng3, micro, facts: f, nowMs: NOW + 8 * H1 });
  assert.deepEqual([later.new_count, later.items.length, later.items[0].id], [1, 2, eng3.decision_timestamp_utc], 'setelah jeda lewat, pemicu boleh muncul lagi');
  assert.ok(later.items[0].triggers.some(t => t.key === key));
});

test('level pantauan dibaca dengan format yang sama dengan alert', () => {
  assert.deepEqual(parseWatchLevels('43000:Put Wall #2:DN, 47500::up ,45000:Pivot:wick,abc:x,-5,'), [
    { price: 43000, id: 'PUT_WALL_2', label: 'Put Wall #2', wickAlert: false, side: 'DN' },
    { price: 47500, id: 'LVL_47500', label: '$47,500', wickAlert: false, side: 'UP' },
    { price: 45000, id: 'PIVOT', label: 'Pivot', wickAlert: true, side: 'BOTH' },
  ]);
  assert.deepEqual([parseWatchLevels(''), parseWatchLevels(undefined)], [[], []]);
});

test('premium Coinbase dan umur data di layar Notifikasi', () => {
  assert.deepEqual(premium('45210.5', '45250.00', 7), { bps: -8.7, usd: -39.5, at_ms: 7 });
  assert.deepEqual(premium(45295.25, 45250, 7), { bps: 10, usd: 45.3, at_ms: 7 });
  assert.deepEqual([premium(null, 45250), premium(45250, 0), premium('x', 'y')], [null, null, null]);

  const { out, sigma, stats } = synEngine();
  const before = { snap: state.snap, ltfLive: state.ltfLive, ticker: state.ticker, notif: state.notif, derivs: state.derivs, engine: state.engine };
  const micro = ageMin => ({ ok: true, at_utc: new Date(NOW - ageMin * 60000).toISOString(), data: microFixture(NOW).data });
  try {
    state.snap = null; state.ltfLive = null;
    assert.equal(factsNow(NOW), null, 'tanpa engine LTF tidak ada tulisan');

    state.snap = { ltf: { data: out, sigma_4h_bar: sigma, sigma_exact: true, fresh: true }, price: { stats_24h: stats }, htf: { data: htfFixture(out.price_usd) }, micro: micro(30), derivs: null };
    state.ticker = { price: out.price_usd * 1.004, change_pct: -1.25 };
    state.notif = { ...before.notif, cb: { bps: 2.2, usd: 10, at_ms: NOW - 60000 } };
    state.derivs = { cur: null, hist: {}, options: null, status: 'idle' };
    state.engine = { computeCalibratedProbabilities };
    const f = factsNow(NOW);
    assert.deepEqual([f.price, f.chg24], [state.ticker.price, -1.25], 'harga dan perubahan 24 jam dari harga langsung');
    assert.deepEqual([f.cb.bps, f.cb.src, f.whale], [2.2, 'perangkat', 0.91]);
    assert.deepEqual(f.meta, { ltfOrigin: 'snapshot', priceKind: 'live', hourlyFresh: true, microAt: NOW - 30 * 60000, cbLive: true, derivsLive: false });
    assert.ok(f.touch(f.price * 1.03, 24) > 0);

    // A device reading older than 5 minutes gives way to the hourly snapshot.
    state.notif = { ...state.notif, cb: { bps: 2.2, usd: 10, at_ms: NOW - 6 * 60000 } };
    assert.deepEqual([factsNow(NOW).cb.bps, factsNow(NOW).cb.src, factsNow(NOW).meta.cbLive], [-6.4, 'snapshot', false]);

    // "Last hour" readings older than 90 minutes are not presented as current.
    state.snap = { ...state.snap, micro: micro(91) };
    const old = factsNow(NOW);
    assert.deepEqual([old.whale, old.taker, old.spotDelta, old.meta.hourlyFresh], [null, null, null, false]);
    assert.deepEqual([old.cb.bps, old.cb.src], [-10.7, 'engine HTF']);
    assert.equal(old.opt.skew, 14.49, 'skew kembali ke angka engine HTF');

    // No price feed: the last closed 15m bar.
    state.ticker = null;
    assert.deepEqual([factsNow(NOW).price, factsNow(NOW).meta.priceKind, factsNow(NOW).chg24], [stats.last_usd, 'close15m', stats.change_pct]);
  } finally { Object.assign(state, before); }
});

test('layar navigasi: enam tab termasuk Engine Scalp, dan build memakai pengaturan alert yang sama', () => {
  const html = readFileSync(join(ROOT, 'app/index.html'), 'utf8');
  assert.deepEqual([...html.matchAll(/data-route="([a-z]+)"/g)].map(m => m[1]), ['ringkasan', 'derivatif', 'htf', 'ltf', 'scalp', 'notifikasi']);
  const workflow = readFileSync(join(ROOT, '.github/workflows/dashboard.yml'), 'utf8');
  assert.ok(workflow.includes('LTF_WATCH_LEVELS: ${{ vars.LTF_WATCH_LEVELS') && workflow.includes('LTF_COOLDOWN_HOURS: ${{ vars.LTF_COOLDOWN_HOURS'), 'build memakai pengaturan alert yang sama');
});

test('adaptive LTF swing bottom v1.16.0: otomatis switch BULL_SWING_MODE (14-30D) vs BEAR_SWING_MODE (7-14D Wave-2 Spring)', () => {
  // Modelled on April 9, 2025 $74.5k -> $77.2k Bull Wyckoff Double-Bottom Swing setup
  const baseSwing8h = {
    close_ms: NOW,
    close_utc: new Date(NOW).toISOString(),
    live_spot_usd: 77258,
    daily_golden_cross: true,
    deep_bear_value: false,
    range_7d: { hi: 84500, lo: 74508 },
    range_21d: { hi: 88500, lo: 74508 },
    age_lo7_bars: 5,
    min_rsi4h_7d: 20.4,
    rsi4h_cur: 43.2,
    vol_climax_ratio: 4.3,
    wyckoff_spring: true,
    above_ema12_4h: true,
    bin_spot_delta_8h_z_min5d: -2.65,
    fund_min32h_8h_pct: -0.0023,
    cb_prem_bps: 0.4,
    cb_prem_improve72h_bps: 6.4,
    bin_4h_latest_bar: { o: 75800, h: 77500, l: 75600, c: 77258 },
  };

  // 1) Bull Mode: Green 8H reflex bar while 8H spot delta z-score is still negative (-1.48) -> MUST NOT confirm!
  const negSpot = evaluateBottomingProcess({
    tf_bottom_8h: { ...baseSwing8h, bin_spot_delta_8h_z_latest: -1.48, higher_low_4h: true },
  });
  assert.equal(negSpot.swing_engine_mode, 'BULL_SWING_MODE');
  assert.equal(negSpot.stage, 'STAGE_2_BUILDING');
  assert.equal(negSpot.path_b_panic_exhausted, false);

  // 2) Bull Mode: Spot turned positive (+0.76), but constituent 4H swept a new lower-low (higher_low_4h = false) -> MUST NOT confirm!
  const noHl = evaluateBottomingProcess({
    tf_bottom_8h: { ...baseSwing8h, bin_spot_delta_8h_z_latest: 0.76, higher_low_4h: false },
  });
  assert.equal(noHl.stage, 'STAGE_2_BUILDING');
  assert.equal(noHl.path_b_panic_exhausted, false);

  // 3) Bull Mode: Golden Pullback + Higher-Low 4H + Positive Spot (+0.76σ) + Wyckoff Spring -> CONFIRMED_PANIC_BOUNCE + 14D-30D BULL_TREND_SWING!
  const okSwing = evaluateBottomingProcess({
    tf_bottom_8h: { ...baseSwing8h, bin_spot_delta_8h_z_latest: 0.76, higher_low_4h: true },
  });
  assert.equal(okSwing.swing_engine_mode, 'BULL_SWING_MODE');
  assert.equal(okSwing.stage, 'CONFIRMED_PANIC_BOUNCE');
  assert.equal(okSwing.path_b_panic_exhausted, true);
  assert.equal(okSwing.horizon, '14D-30D_SWING');
  assert.equal(okSwing.swing_plan.mode, 'BULL_TREND_SWING');
  assert.equal(okSwing.swing_plan.swing_low_7d_usd, 74508);
  assert.equal(okSwing.swing_plan.stop_loss_usd, Math.round(74508 * 0.992));
  assert.equal(okSwing.swing_plan.initial_target_21d_high_usd, 88500);

  // 4) Bull Mode: Path A Institutional Swing (Negative Perp Funding <= -0.0025% + US Coinbase >= +1.5 bps) -> CONFIRMED_INSTITUTIONAL!
  const okInst = evaluateBottomingProcess({
    tf_bottom_8h: {
      ...baseSwing8h,
      bin_spot_delta_8h_z_min5d: -1.1,
      bin_spot_delta_8h_z_latest: 0.35,
      fund_min32h_8h_pct: -0.0038,
      cb_prem_bps: 2.1,
      higher_low_4h: true,
    },
  });
  assert.equal(okInst.stage, 'CONFIRMED_INSTITUTIONAL');
  assert.equal(okInst.path_a_institutional, true);

  // 5) Bear Mode: Death Cross in Bear No-Man's-Land (> 0.82x 200D EMA / shallow 50D stretch) -> MUST block waterfall trap!
  const bearTrap = evaluateBottomingProcess({
    tf_bottom_8h: {
      ...baseSwing8h,
      daily_golden_cross: false,
      ratio_ema200d: 0.84,
      dist_ema50d_pct: -6.0,
      min_dist_ema50d_21d_pct: -8.5,
      bin_spot_delta_8h_z_latest: 0.76,
      higher_low_4h: true,
    },
  });
  assert.equal(bearTrap.swing_engine_mode, 'BEAR_SWING_MODE');
  assert.equal(bearTrap.macro_swing_regime, 'BEAR_NO_MANS_LAND_BLOCKED');
  assert.equal(bearTrap.stage, 'STAGE_1_FALLING_KNIFE');
  assert.equal(bearTrap.path_b_panic_exhausted, false);

  // Modelled on Feb 25, 2026 $60k (W1) -> $62.5k (W2) -> $65,028 Bear Wave-2 Spring setup
  const baseBear8h = {
    close_ms: NOW,
    close_utc: new Date(NOW).toISOString(),
    live_spot_usd: 65028,
    daily_golden_cross: false,
    ratio_ema200d: 0.71,
    dist_ema50d_pct: -15.4,
    min_dist_ema50d_21d_pct: -31.5,
    range_7d: { hi: 69000, lo: 62510 },
    range_21d: { hi: 78500, lo: 60000 },
    rsi4h_cur: 44.5,
    vol_climax_21d_ratio: 3.8,
    above_ema12_4h: true,
    higher_low_4h: true,
    bin_spot_delta_8h_z_min21d: -3.1,
    bin_spot_delta_8h_z_latest: 0.42,
    cb_prem_bps: -0.4,
    cb_prem_improve72h_bps: 5.3,
    bear_wave2_spring: {
      w1_low_usd: 60000,
      w2_low_usd: 62510,
      mid_bounce_pct: 18.0,
      w2_vs_w1_pct: 4.18,
      w1_rsi: 11.7,
      w2_rsi: 29.0,
      rsi_div_pts: 17.3,
    },
  };

  // 6) Bear Mode: Wave-1 oversold bounce WITHOUT Wave-2 Bear Spring -> MUST block (prevents Wave-2 stop-hunt)!
  const bearWave1Trap = evaluateBottomingProcess({
    tf_bottom_8h: { ...baseBear8h, bear_wave2_spring: null },
  });
  assert.equal(bearWave1Trap.swing_engine_mode, 'BEAR_SWING_MODE');
  assert.equal(bearWave1Trap.macro_swing_regime, 'BEAR_ELASTIC_DISCOUNT_ACTIVE');
  assert.equal(bearWave1Trap.stage, 'STAGE_2_BUILDING');
  assert.equal(bearWave1Trap.path_b_panic_exhausted, false);

  // 7) Bear Mode: Active US Insolvency Waterfall (Coinbase -14.5 bps, e.g. 3AC / early FTX) -> MUST block!
  const bearInsolvency = evaluateBottomingProcess({
    tf_bottom_8h: { ...baseBear8h, cb_prem_bps: -14.5, cb_prem_improve72h_bps: 2.0 },
  });
  assert.equal(bearInsolvency.stage, 'STAGE_2_BUILDING');
  assert.equal(bearInsolvency.path_b_panic_exhausted, false);

  // 8) Bear Mode: Validated Wave-2 Bear Spring + Elastic Discount + US Selling Subsided -> CONFIRMED + 7D-14D Mean-Reversion Plan (TP +8.5%)!
  const okBearSwing = evaluateBottomingProcess({ tf_bottom_8h: baseBear8h });
  assert.equal(okBearSwing.swing_engine_mode, 'BEAR_SWING_MODE');
  assert.equal(okBearSwing.macro_swing_regime, 'BEAR_ELASTIC_DISCOUNT_ACTIVE');
  assert.equal(okBearSwing.stage, 'CONFIRMED_PANIC_BOUNCE');
  assert.equal(okBearSwing.horizon, '7D-14D_BEAR_SWING');
  assert.equal(okBearSwing.swing_plan.mode, 'BEAR_MEAN_REVERSION_SWING');
  assert.equal(okBearSwing.swing_plan.take_profit_pct, 8.5);
  assert.equal(okBearSwing.swing_plan.rsi4h_exhaust_exit_level, 65.0);
  assert.equal(okBearSwing.swing_plan.stop_loss_usd, Math.round(62510 * 0.990));

  // Telegram Auto-Regime Swing Radar lines cover Bull Confirmed, Bear Blocked, and Bear Confirmed
  const tgBull = formatSwingRadarTelegramLines(okSwing).join('\n');
  assert.ok(tgBull.includes('Musim Naik (Bull Market)') && tgBull.includes('YA, SUDAH MURAH') && tgBull.includes('dikawal pengaman'));
  const tgBearBlock = formatSwingRadarTelegramLines(bearTrap).join('\n');
  assert.ok(tgBearBlock.includes('Musim Turun (Bear Market)') && tgBearBlock.includes('BELUM (Masih Kemahalan / Tanggung)'));
  const tgBearOk = formatSwingRadarTelegramLines(okBearSwing).join('\n');
  assert.ok(tgBearOk.includes('Musim Turun (Bear Market)') && tgBearOk.includes('Wajib Bungkus Semua Untung') && tgBearOk.includes('(+8.5%)'));

  // 9) 1H Long Washout: 5/6 derivatives clean on a red waterfall 1H bar -> capped at EARLY (waiting_price_turn: true)
  const washBase = {
    okx_ls_1h: 1.55,
    okx_funding_8h_pct: -0.005,
    hl_funding_8h_pct: -0.004,
    okx_oi_24h_chg_pct: -6.8,
    okx_top_pos_ls_1h: 1.02,
    cb_prem_bps: -0.4,
    binance_spot_delta_1h_btc: 180,
  };
  const waterfallWash = evaluateLongWashout({
    ...washBase,
    binance_spot_delta_1h_btc: -90,
    bin_recent_closed_1h: [
      { o: 45200, h: 45300, l: 44700, c: 44800 },
      { o: 44800, h: 44900, l: 44300, c: 44400 },
      { o: 44400, h: 44450, l: 43800, c: 43900 }, // red lower-low waterfall bar
    ],
  });
  assert.equal(waterfallWash.status, 'EARLY');
  assert.equal(waterfallWash.waiting_price_turn, true);

  // 10) Once closed 1H prints Higher-Low + strong green close (>=55% range) + non-negative spot -> COMPLETE!
  const stabilizedWash = evaluateLongWashout({
    ...washBase,
    bin_recent_closed_1h: [
      { o: 44800, h: 44900, l: 44300, c: 44400 },
      { o: 44400, h: 44450, l: 43800, c: 43900 },
      { o: 43900, h: 44350, l: 43880, c: 44300 }, // Higher-Low (43880 > 43800) + green close at 89% of range
    ],
  });
  assert.equal(stabilizedWash.status, 'COMPLETE');
  assert.equal(stabilizedWash.waiting_price_turn, false);
});

test('15m Scalp Engine v1.1.0: 7/7 A+ PRIME Off-WallSt, blokir Sesi Makro London/NY (08-17 UTC), proteksi 4H ST & anti-short-squeeze, serta scalpModel()', () => {
  // T_PRIME + 240 * 15m (60h) -> closes at 04:00 UTC (PRIME_OFF_WALLST: 21:00-08:00 UTC)
  const T_PRIME = Date.UTC(2026, 5, 1, 16, 0, 0);
  // T_MACRO + 240 * 15m (60h) -> closes at 12:00 UTC (EU_US_MACRO_OPEN_BLOCKED: 08:00-17:00 UTC)
  const T_MACRO = Date.UTC(2026, 5, 1, 0, 0, 0);

  // 1) Neutral Chop -> WAIT_NO_SETUP, trade_plan === null
  const chop15 = Array.from({ length: 240 }, (_, k) => {
    const px = 60000 + Math.sin(k * 0.2) * 80;
    return { t: T_PRIME + k * M15, o: px - 10, h: px + 35, l: px - 35, c: px, v: 100, delta: (k % 2 ? 4 : -4) };
  });
  const chop4h = Array.from({ length: 60 }, (_, k) => {
    const px = 60000 + k * 25;
    return { t: T_PRIME - (60 - k) * H4, o: px - 40, h: px + 80, l: px - 80, c: px, v: 1500, delta: 20 };
  });
  const neutral = evaluateScalpSetup({ bars15m: chop15, bars4h: chop4h, liveSpotUsd: 60000 });
  assert.equal(neutral.signal, 'WAIT_NO_SETUP');
  assert.equal(neutral.direction, 'FLAT');
  assert.equal(neutral.trade_plan, null);
  const neutralHtml = buildScalpTelegramHtml(neutral, { isManualForce: true });
  assert.ok(neutralHtml.includes('RADAR SCALP BTC 15m (CEK MANUAL)') && neutralHtml.includes('BELUM ADA SETUP A+'));

  // Helper builder for LONG_LIQ_SNAP stream anchored at any start timestamp
  const makeLong15 = (baseT) => Array.from({ length: 240 }, (_, k) => {
    const t = baseT + k * M15;
    if (k < 224) return { t, o: 60000, h: 60060, l: 59940, c: 60000, v: 100, delta: (k % 2 ? 6 : -6) };
    if (k < 238) {
      const step = k - 223;
      const o = 60000 - (step - 1) * 180;
      const c = 60000 - step * 180;
      return { t, o, h: o + 20, l: c - 40, c, v: 180, delta: -35 };
    }
    if (k === 238) {
      return { t, o: 57480, h: 57500, l: 56600, c: 56850, v: 480, delta: -260 };
    }
    return { t, o: 56850, h: 57260, l: 56780, c: 57180, v: 260, delta: 95 };
  });

  // 2) A_PLUS_LONG (LONG_LIQ_SNAP 7/7 during PRIME_OFF_WALLST 04:00 UTC)
  const longMicro = { cb_prem_4h_bps: 0.8, cb_prem_improve12h_bps: 5.2, fund_max16h_8h_pct: 0.0035, fund_min16h_8h_pct: 0.001 };
  const longEv = evaluateScalpSetup({
    bars15m: makeLong15(T_PRIME),
    bars4h: chop4h,
    micro: longMicro,
    liveSpotUsd: 57180,
  });
  assert.equal(longEv.signal, 'A_PLUS_LONG');
  assert.equal(longEv.direction, 'LONG');
  assert.equal(longEv.playbook, 'LONG_LIQ_SNAP');
  assert.equal(longEv.readiness.long_score, 7);
  assert.equal(longEv.regime_context.session_regime, 'PRIME_OFF_WALLST');
  assert.equal(longEv.trade_plan?.grade, 'A+ PRIME');
  assert.ok(longEv.trade_plan && longEv.trade_plan.stop_loss_usd < longEv.trade_plan.entry_usd && longEv.trade_plan.take_profit_usd > longEv.trade_plan.entry_usd);
  const longHtml = buildScalpTelegramHtml(longEv);
  assert.ok(longHtml.includes('SINYAL SCALP A+ LONG (15m)') && longHtml.includes('7/7 Lulus'));

  // 2b) Guard C (Session Liquidity Guard): Exact same 6/6 price+orderflow setup at 12:00 UTC (London/NY Macro Open 08-17 UTC) MUST BE BLOCKED!
  const chop4hMacro = Array.from({ length: 60 }, (_, k) => {
    const px = 60000 + k * 25;
    return { t: T_MACRO - (60 - k) * H4, o: px - 40, h: px + 80, l: px - 80, c: px, v: 1500, delta: 20 };
  });
  const blockedByMacroSession = evaluateScalpSetup({
    bars15m: makeLong15(T_MACRO),
    bars4h: chop4hMacro,
    micro: longMicro,
    liveSpotUsd: 57180,
  });
  assert.equal(blockedByMacroSession.regime_context.session_regime, 'EU_US_MACRO_OPEN_BLOCKED');
  assert.equal(blockedByMacroSession.regime_context.session_allowed, false);
  assert.equal(blockedByMacroSession.readiness.long_score, 6);
  assert.equal(blockedByMacroSession.signal, 'WATCH_LONG_BUILDING');
  assert.equal(blockedByMacroSession.trade_plan, null);
  assert.ok(buildScalpTelegramHtml(blockedByMacroSession, { isManualForce: true }).includes('DITAHAN PELINDUNG SESI LONDON/NY'));

  // 3) A_PLUS_SHORT (SHORT_OFFSHORE_FADE 7/7 during PRIME_OFF_WALLST 04:00 UTC):
  const bear4h = Array.from({ length: 80 }, (_, k) => {
    const o = 70000 - k * 320;
    const c = o - 260;
    return { t: T_PRIME - (80 - k) * H4, o, h: o + 60, l: c - 80, c, v: 2200, delta: -120 };
  });
  const short15 = Array.from({ length: 240 }, (_, k) => {
    const t = T_PRIME + k * M15;
    if (k < 180) return { t, o: 45000, h: 45050, l: 44950, c: 45000, v: 100, delta: (k % 2 ? 8 : -8) };
    if (k < 238) {
      const step = k - 179;
      const o = 45000 + (step - 1) * 40;
      const c = 45000 + step * 40;
      return { t, o, h: c + 25, l: o - 15, c, v: 130, delta: 14 };
    }
    if (k === 238) {
      return { t, o: 47320, h: 47550, l: 47280, c: 47380, v: 190, delta: 10 };
    }
    return { t, o: 47360, h: 47390, l: 46780, c: 46820, v: 240, delta: -65 };
  });
  const shortMicro = { cb_prem_4h_bps: -4.8, cb_prem_improve12h_bps: 0.5, fund_min16h_8h_pct: 0.0020, fund_max16h_8h_pct: 0.0085 };
  const shortEv = evaluateScalpSetup({ bars15m: short15, bars4h: bear4h, micro: shortMicro, liveSpotUsd: 46820 });
  assert.equal(shortEv.signal, 'A_PLUS_SHORT');
  assert.equal(shortEv.direction, 'SHORT');
  assert.equal(shortEv.playbook, 'SHORT_OFFSHORE_FADE');
  assert.equal(shortEv.readiness.short_score, 7);
  assert.equal(shortEv.trade_plan?.grade, 'A+ PRIME');
  assert.ok(shortEv.trade_plan && shortEv.trade_plan.stop_loss_usd > shortEv.trade_plan.entry_usd && shortEv.trade_plan.take_profit_usd < shortEv.trade_plan.entry_usd);
  const shortHtml = buildScalpTelegramHtml(shortEv);
  assert.ok(shortHtml.includes('SINYAL SCALP A+ SHORT (15m)') && shortHtml.includes('7/7 Lulus'));

  // 4) Guard A: Same overextended short setup MUST BE BLOCKED if 4H Supertrend is UP!
  const blockedBy4hUp = evaluateScalpSetup({ bars15m: short15, bars4h: chop4h, micro: shortMicro, liveSpotUsd: 46820 });
  assert.equal(blockedBy4hUp.regime_context.htf_4h_supertrend, 'UP');
  assert.notEqual(blockedBy4hUp.signal, 'A_PLUS_SHORT');
  assert.equal(blockedBy4hUp.trade_plan, null);

  // 5) Guard B: Same short setup MUST BE BLOCKED if Perp Funding is deeply negative (< -0.0025% short-squeeze fuel!)
  const blockedByNegFund = evaluateScalpSetup({
    bars15m: short15,
    bars4h: bear4h,
    micro: { ...shortMicro, fund_min16h_8h_pct: -0.0065 },
    liveSpotUsd: 46820,
  });
  assert.notEqual(blockedByNegFund.signal, 'A_PLUS_SHORT');
  assert.equal(blockedByNegFund.trade_plan, null);

  // 6) scalpModel() prefers live browser run when >= snapshot timestamp, falls back to snapshot otherwise
  const prevSnap = state.snap, prevLive = state.scalpLive;
  try {
    state.snap = { scalp: { ok: true, fresh: true, source: 'snap_src', data: neutral } };
    state.scalpLive = null;
    assert.deepEqual([scalpModel().origin, scalpModel().data.signal], ['snapshot', 'WAIT_NO_SETUP']);
    state.scalpLive = { out: longEv, source: 'browser_live', at: Date.now() };
    assert.deepEqual([scalpModel().origin, scalpModel().data.signal], ['live', 'A_PLUS_LONG']);
  } finally {
    state.snap = prevSnap;
    state.scalpLive = prevLive;
  }
});

test('Bear-Pump Bart 17/17 & Jeroan Retest Pangkal v1.17.0: Fase 1 Bart, Kontras CB Positif, Serap AS (Jul 2022), & Bocor (Jun 2022)', () => {
  const T0 = Date.UTC(2026, 4, 1, 0, 0, 0);
  // Build 1,300 closed 4H bars (~216 days) in Bear Regime (110k -> 45k -> ratio vs 200D EMA ~0.60 <= 0.82, 50D < 200D)
  const baseBear4h = Array.from({ length: 1300 }, (_, k) => {
    const px = 110000 - k * 50; // k=1299 -> 45,050
    return { t: T0 + k * H4, o: px + 40, h: px + 110, l: px - 90, c: px, v: 1800, delta: -40 };
  });

  // 1) Inject Dec 22-23 style +10.5% Bear Short-Squeeze Spike ($44,800 -> Peak $49,550 -> Settle $47,400 < 20D EMA)
  const spikeBars = baseBear4h.map(b => ({ ...b }));
  spikeBars[1297] = { t: T0 + 1297 * H4, o: 45100, h: 45200, l: 44800, c: 45050, v: 1500, delta: -20 };
  spikeBars[1298] = { t: T0 + 1298 * H4, o: 45050, h: 49550, l: 45000, c: 48100, v: 4200, delta: 450 };
  spikeBars[1299] = { t: T0 + 1299 * H4, o: 48100, h: 48200, l: 47200, c: 47400, v: 2100, delta: -140 };

  // Fase 1: CB Prem discounted (-14.5 bps) -> STAGE_1_BART_RETRACE_WARNING active!
  const fase1 = evaluateBearPumpBartWatch({ live_spot_usd: 47400, cb_prem_bps: -14.5 }, null, spikeBars);
  assert.equal(fase1.active, true);
  assert.equal(fase1.stage, 'STAGE_1_BART_RETRACE_WARNING');
  assert.equal(fase1.origin_low_usd, 44800);
  assert.equal(fase1.peak_high_usd, 49550);
  assert.ok(formatBearBartTelegramLines(fase1).join('\n').includes('AWAS POLA BART'));

  // Contrast Group B Guard: if US Coinbase WAS actively buying (+3.2 bps), do NOT flag as Bart trap!
  const usBuying = evaluateBearPumpBartWatch({ live_spot_usd: 47400, cb_prem_bps: 3.2 }, null, spikeBars);
  assert.equal(usBuying.active, false);
  assert.equal(usBuying.reason, 'US_COINBASE_NOT_DISCOUNTED');

  // 2) Fase 2A — Retrace back to Origin ($44,800) with 4/4 US Absorption (30 Jun / 13 Jul 2022 pattern) -> ORIGIN_RETEST_ABSORBED!
  const absorbedBars = [
    ...spikeBars,
    { t: T0 + 1300 * H4, o: 47400, h: 47500, l: 44820, c: 44850, v: 2000, delta: -180 },
    { t: T0 + 1301 * H4, o: 44850, h: 45500, l: 44650, c: 45350, v: 3600, delta: 310 }, // Wyckoff Spring at $44,650 -> closes green $45,350!
  ];
  const absorbed = evaluateBearPumpBartWatch({
    live_spot_usd: 45350,
    cb_prem_bps: -4.8,
    cb_prem_improve72h_bps: 7.2,
    okx_funding_8h_pct: -0.0018,
    binance_spot_delta_1h_btc: 165,
    bin_spot_delta_4h_latest_btc: 310,
  }, null, absorbedBars);
  assert.equal(absorbed.active, true);
  assert.equal(absorbed.stage, 'ORIGIN_RETEST_ABSORBED');
  assert.equal(absorbed.absorption_score, 4);
  assert.ok(formatBearBartTelegramLines(absorbed).join('\n').includes('TITIK AWAL DITADAH PEMBELI AMERIKA'));

  // 3) Fase 2B — Retrace breaks below Origin ($43,900 < 0.985 * $44,800) with deep Coinbase discount (-18 bps) & negative SpotΔ -> ORIGIN_RETEST_LEAKING!
  const leakedBars = [
    ...spikeBars,
    { t: T0 + 1300 * H4, o: 47400, h: 47450, l: 45500, c: 45600, v: 2400, delta: -400 },
    { t: T0 + 1301 * H4, o: 45600, h: 45650, l: 43750, c: 43900, v: 4900, delta: -950 },
  ];
  const leaked = evaluateBearPumpBartWatch({
    live_spot_usd: 43900,
    cb_prem_bps: -18.5,
    cb_prem_improve72h_bps: 0.0,
    okx_funding_8h_pct: 0.0065,
    binance_spot_delta_1h_btc: -240,
    bin_spot_delta_4h_latest_btc: -950,
  }, null, leakedBars);
  assert.equal(leaked.active, true);
  assert.equal(leaked.stage, 'ORIGIN_RETEST_LEAKING');
  assert.ok(formatBearBartTelegramLines(leaked).join('\n').includes('LANTAI TITIK AWAL JEBOL / BOCOR'));
});

test('LTF Alert v1.18.0: Mon-Tue Weekly Open Offshore Fakeout & Intra-Range Wave-2 HL Sweep (+ Falsification Guards)', () => {
  const H1_MS = 3600000;
  // Monday 2026-12-21T00:00:00Z -> Weekly Open = $46,000
  const MON_00 = Date.UTC(2026, 11, 21, 0, 0, 0);

  // 1) Mon-Tue Offshore Fakeout Above Weekly Open (+4.0% pump on Tuesday 10:00Z, red rejection + SpotΔ < 0 + CB Prem -4.2 bps + Hot Funding +0.014%)
  const week1h = Array.from({ length: 35 }, (_, k) => {
    const t = MON_00 + k * H1_MS;
    if (k === 0) return { t, o: 46000, h: 46120, l: 45850, c: 46080, v: 900, delta: 20 };
    if (k < 34) {
      const px = 46080 + k * 52; // climbs cleanly up to ~47,800 without dipping < -1.8% below WO
      return { t, o: px - 30, h: px + 40, l: px - 50, c: px, v: 850, delta: 15 };
    }
    // Bar 34 (Tue 10:00Z -> close 11:00Z, 35h into week): spikes to 48,150, closes RED at 47,840 (+4.0% above WO) with delta -115 BTC!
    return { t, o: 48060, h: 48150, l: 47790, c: 47840, v: 1600, delta: -115 };
  });
  const woTrig = evaluateWeeklyOpenFakeout({
    bin_1h_bars: week1h,
    bin_closed_1h_bar: week1h[34],
    cb_prem_closed_1h_bps: -4.2,
    okx_funding_8h_pct: 0.014,
  });
  assert.equal(woTrig.triggered, true);
  assert.equal(woTrig.tier, 'HIGH_CONVICTION_FAKEOUT');
  assert.equal(woTrig.weekly_open_usd, 46000);
  assert.ok(woTrig.magnet_target_usd > 46000 && woTrig.magnet_target_usd < 46300);
  assert.ok(woTrig.stop_loss_usd > 48150);

  // Guard 1A: If US Coinbase IS buying (+2.5 bps), must NOT trigger fakeout short!
  const woUsBuying = evaluateWeeklyOpenFakeout({
    bin_1h_bars: week1h,
    bin_closed_1h_bar: week1h[34],
    cb_prem_closed_1h_bps: 2.5,
    okx_funding_8h_pct: 0.014,
  });
  assert.equal(woUsBuying.triggered, false);
  assert.equal(woUsBuying.tier, 'WATCH_UPPER_TAIL');

  // Guard 1B: Price BELOW Weekly Open (-3.5% on Tuesday) must NOT trigger blind long (coin-flip PF 0.83 falsified)!
  const belowWo1h = week1h.map((b, k) => k === 0 ? b : ({ ...b, o: 44500, h: 44600, l: 44300, c: 44400, delta: 80 }));
  const woBelow = evaluateWeeklyOpenFakeout({
    bin_1h_bars: belowWo1h,
    bin_closed_1h_bar: belowWo1h[34],
    cb_prem_closed_1h_bps: 1.5,
  });
  assert.equal(woBelow.triggered, false);
  assert.equal(woBelow.active, false);

  // 2) Intra-Range Wave-2 Higher-Low Sweep + Spot Buyer Absorption (Dec 16 $42.7k above Dec 5 $40.8k archetype)
  const T_START = Date.UTC(2026, 11, 8, 0, 0, 0);
  const w2Bars = Array.from({ length: 200 }, (_, k) => {
    const t = T_START + k * H1_MS;
    if (k === 30) return { t, o: 41600, h: 41700, l: 40800, c: 41300, v: 3200, delta: -300 }; // Major floor $40,800 (~7D ago)
    if (k > 30 && k < 90) return { t, o: 44800, h: 45900, l: 44500, c: 45200, v: 1200, delta: 40 }; // +12.5% structural bounce
    if (k === 160) return { t, o: 43300, h: 43400, l: 42800, c: 43200, v: 1500, delta: -50 }; // Intermediate sub-low $42,800 (40h ago)
    if (k === 199) {
      // Latest closed 1H bar sweeps sub-low $42,800 down to $42,550 (-0.58%), holds well above $40,800, closes back at $43,050 with +145 BTC SpotΔ!
      return { t, o: 42920, h: 43120, l: 42550, c: 43050, v: 2100, delta: 145 };
    }
    return { t, o: 43600, h: 43850, l: 43350, c: 43650, v: 900, delta: 10 };
  });
  const w2Ok = evaluateIntraRangeW2Sweep({
    bin_1h_bars: w2Bars,
    okx_funding_8h_pct: -0.0015,
    hl_funding_8h_pct: 0.0005,
  });
  assert.equal(w2Ok.triggered, true);
  assert.equal(w2Ok.major_floor_usd, 40800);
  assert.equal(w2Ok.sub_low_usd, 42800);
  assert.equal(w2Ok.entry_usd, 43050);
  assert.equal(w2Ok.target_rr, 2.0);
  assert.ok(w2Ok.stop_loss_usd < 42550 && w2Ok.take_profit_usd > 44000);
  const radarHtml = formatLiquidityMicroRadarLines(woTrig, w2Ok).join('\n');
  assert.ok(radarHtml.includes('Jebakan Lonjakan Awal Minggu') && radarHtml.includes('Sinyal Pantulan Setelah Sapu Bawah'));

  // Guard 2A (Naked CT SFP Falsification): Exact same candle wick & reclaim WITHOUT Spot Buyer Absorption (delta = -90 BTC) MUST BE REJECTED!
  const w2NoDelta = w2Bars.map((b, k) => k === 199 ? { ...b, delta: -90 } : b);
  const w2RejDelta = evaluateIntraRangeW2Sweep({ bin_1h_bars: w2NoDelta, okx_funding_8h_pct: -0.0015 });
  assert.equal(w2RejDelta.triggered, false);
  assert.equal(w2RejDelta.reason, 'NO_SPOT_BUYER_ABSORPTION');

  // Guard 2B (Crowded Long Funding): Exact same sweep + positive delta WITH hot funding (+0.018%) MUST BE REJECTED!
  const w2RejFund = evaluateIntraRangeW2Sweep({ bin_1h_bars: w2Bars, okx_funding_8h_pct: 0.018 });
  assert.equal(w2RejFund.triggered, false);
  assert.equal(w2RejFund.reason, 'FUNDING_TOO_HOT');
});

test('LTF Alert v1.19.0: evaluateSpotBuyingReturn — US Reclaim 6H, Heavy Climax Absorption, Live Intra-1H Surge, & Tolak Pantulan Lemah $47.4k', () => {
  const H1_MS = 3600000;
  const T0 = Date.UTC(2026, 11, 22, 12, 0, 0);
  // Prior 24 bars averaging 1,000 BTC/1H volume; prior 6H high at $47,420
  const base1h = Array.from({ length: 25 }, (_, k) => ({
    t: T0 + k * H1_MS,
    o: 47000,
    h: k >= 18 && k < 24 ? 47420 : 47250,
    l: 46800,
    c: 47050,
    v: 1000,
    delta: -20,
  }));

  // 1) Weak $47.4k Dead-Cat Bounce (+94 BTC = 9.4% vol, CB Prem -12.7 bps, rejected below $47,420) -> MUST NOT TRIGGER!
  const weakBars = base1h.map((b, k) => k === 24 ? { ...b, o: 47020, h: 47410, l: 46980, c: 47230, v: 950, delta: 94 } : b);
  const weakRes = evaluateSpotBuyingReturn({
    bin_1h_bars: weakBars,
    bin_closed_1h_bar: weakBars[24],
    bin_avg_1h_vol_24h_btc: 1000,
    cb_prem_closed_1h_bps: -12.7,
    cb_prem_bps: -12.2,
    binance_spot_delta_live_1h_btc: -18,
    okx_funding_8h_pct: 0.01,
  });
  assert.equal(weakRes.triggered, false);
  assert.equal(weakRes.live_building, false);

  // 2) Live Intra-1H Spot Buying Surge (+260 BTC live >= 200 BTC threshold + Coinbase healed to +0.8 bps) -> live_building === true!
  const liveSurge = evaluateSpotBuyingReturn({
    bin_1h_bars: weakBars,
    bin_closed_1h_bar: weakBars[24],
    bin_avg_1h_vol_24h_btc: 1000,
    cb_prem_closed_1h_bps: -12.7,
    cb_prem_bps: 0.8,
    cb_prem_improve24h_bps: 13.5,
    binance_spot_delta_live_1h_btc: 260,
    okx_funding_8h_pct: 0.004,
  });
  assert.equal(liveSurge.triggered, false);
  assert.equal(liveSurge.live_building, true);
  assert.equal(liveSurge.path, 'LIVE_INTRA_1H_SPOT_SURGE');

  // 3) Path A — Closed 1H US_SPOT_RECLAIM_6H (closes $47,620 > $47,420 prior 6H high, close_pos 84%, SpotΔ +240 BTC = 24% vol, CB Prem +1.8 bps, Cool Funding)
  const reclaimBars = base1h.map((b, k) => k === 24 ? { ...b, o: 47050, h: 47730, l: 47020, c: 47620, v: 1450, delta: 240 } : b);
  const pathA = evaluateSpotBuyingReturn({
    bin_1h_bars: reclaimBars,
    bin_closed_1h_bar: reclaimBars[24],
    bin_avg_1h_vol_24h_btc: 1000,
    cb_prem_closed_1h_bps: 1.8,
    okx_funding_8h_pct: 0.004,
  });
  assert.equal(pathA.triggered, true);
  assert.equal(pathA.path, 'US_SPOT_RECLAIM_6H');
  assert.ok(formatLiquidityMicroRadarLines(null, null, pathA).join('\n').includes('masuknya pembeli Amerika dan tembus atap 6 jam terakhir'));

  // 4) Path B — Closed 1H HEAVY_SPOT_CLIMAX_ABSORPTION at dip ($45,800 < $47,420, SpotΔ +410 BTC = 41% vol >= 35%, CB Prem -1.2 bps >= -2.0 bps, Cool Funding -0.001%)
  const climaxBars = base1h.map((b, k) => k === 24 ? { ...b, o: 45150, h: 45950, l: 44980, c: 45800, v: 2200, delta: 410 } : b);
  const pathB = evaluateSpotBuyingReturn({
    bin_1h_bars: climaxBars,
    bin_closed_1h_bar: climaxBars[24],
    bin_avg_1h_vol_24h_btc: 1000,
    cb_prem_closed_1h_bps: -1.2,
    okx_funding_8h_pct: -0.001,
  });
  assert.equal(pathB.triggered, true);
  assert.equal(pathB.path, 'HEAVY_SPOT_CLIMAX_ABSORPTION');
});

test('LTF Alert v1.20.0: Short-Reload Squeeze Shield, Post-Squeeze Exhaustion Fade, WeeklyOpen Crowded-Short Guard, & Deribit Active-Band Max Pain', () => {
  const H1_MS = 3600000;
  const T0 = Date.UTC(2026, 11, 23, 0, 0, 0);

  // 1) Active Short-Reloading Squeeze (Dec 24 15:40 WIB archetype: price rallied +2.4% from $47,000 -> $48,130 while OKX funding dropped +0.0070% -> +0.0028% & Next FR 0.0000%)
  const sqz1h = Array.from({ length: 36 }, (_, k) => {
    const px = k < 24 ? 47000 : 47000 + (k - 23) * 95; // climbs to 48,140
    return { t: T0 + k * H1_MS, o: px - 60, h: px + 80, l: px - 80, c: px, v: 950, delta: k >= 32 ? 120 : 15 };
  });
  const srgActive = evaluateShortReloadGuard({
    bin_1h_bars: sqz1h,
    bin_closed_1h_bar: sqz1h[35],
    live_spot_usd: 48140,
    okx_funding_8h_pct: 0.0028,
    okx_next_funding_8h_pct: 0.0,
    okx_prev_max24h_funding_8h_pct: 0.007,
    okx_oi_6h_chg_pct: 1.4,
    cb_prem_bps: -10.4,
  }, { htf_4h_anchor: { ema200_usd: 54000 } });
  assert.equal(srgActive.active, true);
  assert.equal(srgActive.stage, 'SHORT_RELOAD_SQUEEZE_ACTIVE');
  assert.ok(srgActive.median_squeeze_target_usd > 48900);

  // Calibrated evaluateShortWashout MUST NOT declare COMPLETE while funding is only +0.0028% -> Next 0.0000%!
  const swReload = evaluateShortWashout({
    okx_ls_1h: 2.26,
    okx_funding_8h_pct: 0.0028,
    okx_next_funding_8h_pct: 0.0,
    okx_prev_max24h_funding_8h_pct: 0.007,
    hl_funding_8h_pct: 0.0013,
    gate_short_liq_12h_usd_m: 3.5,
    okx_top_pos_ls_1h: 0.917,
    cb_prem_bps: -10.4,
    deribit_otm_skew_pts: 21.0,
  }, { ltf_1h_hud: { supertrend_10_3_dir: 'UP' } });
  assert.notEqual(swReload.status, 'COMPLETE');
  assert.equal(swReload.status, 'SQUEEZE_RISK');

  // 2) Post-Squeeze Shorts Flushed Exhaustion Fade (Bear regime < 200D EMA, overbought RSI1H >= 62, Funding jumped hot >= +0.0105%, CB Prem -11.5 bps, 1H Red + SpotΔ -185 BTC)
  const exhBars = sqz1h.map((b, k) => k === 35
    ? { t: b.t, o: 48650, h: 48820, l: 48200, c: 48260, v: 1850, delta: -185 }
    : (k >= 28 ? { ...b, c: 47200 + (k - 27) * 210, h: 47260 + (k - 27) * 210 } : b));
  const srgFlushed = evaluateShortReloadGuard({
    bin_1h_bars: exhBars,
    bin_closed_1h_bar: exhBars[35],
    live_spot_usd: 48260,
    okx_funding_8h_pct: 0.0105,
    okx_next_funding_8h_pct: 0.0095,
    hl_funding_8h_pct: 0.01,
    cb_prem_closed_1h_bps: -11.5,
  }, { htf_4h_anchor: { ema200_usd: 54000 } });
  assert.equal(srgFlushed.active, true);
  assert.equal(srgFlushed.stage, 'POST_SQUEEZE_SHORTS_FLUSHED_FADE');
  assert.ok(srgFlushed.stop_loss_usd > 48820 && srgFlushed.target_reversion_usd < 48260);

  // 3) Weekly Open Mon-Tue Fakeout MUST block premature short if funding <= +0.0020% (crowded shorts)
  const MON = Date.UTC(2026, 11, 21, 0, 0, 0);
  const woBars = Array.from({ length: 35 }, (_, k) => k === 0
    ? { t: MON, o: 46000, h: 46100, l: 45950, c: 46050, v: 900, delta: 20 }
    : k < 34
      ? { t: MON + k * H1_MS, o: 46050 + k * 50, h: 46120 + k * 50, l: 46020 + k * 50, c: 46080 + k * 50, v: 850, delta: 10 }
      : { t: MON + 34 * H1_MS, o: 48060, h: 48150, l: 47790, c: 47840, v: 1500, delta: -120 });
  const woBlocked = evaluateWeeklyOpenFakeout({
    bin_1h_bars: woBars,
    bin_closed_1h_bar: woBars[34],
    cb_prem_closed_1h_bps: -5.0,
    okx_funding_8h_pct: 0.0008, // crowded shorts!
  });
  assert.equal(woBlocked.triggered, false);
  assert.equal(woBlocked.blocked_short_reload, true);
  assert.equal(woBlocked.tier, 'BLOCKED_SHORT_RELOAD');

  // 4) Deribit 25DEC26 Yearly Mega Expiry Active-Band Max Pain (filters out legacy $90k-$100k strikes distorting Full Max Pain)
  const nowDec24 = Date.UTC(2026, 11, 24, 9, 0, 0); // 23h before 25DEC26 08:00 UTC!
  const mockChain = [
    { instrument_name: 'BTC-25DEC26-44000-P', open_interest: 4500, underlying_price: 48100 },
    { instrument_name: 'BTC-25DEC26-45000-P', open_interest: 4200, underlying_price: 48100 },
    { instrument_name: 'BTC-25DEC26-48000-C', open_interest: 1250, underlying_price: 48100 },
    { instrument_name: 'BTC-25DEC26-50000-C', open_interest: 2500, underlying_price: 48100 },
    { instrument_name: 'BTC-25DEC26-50000-P', open_interest: 4700, underlying_price: 48100 },
    { instrument_name: 'BTC-25DEC26-52000-C', open_interest: 2800, underlying_price: 48100 },
    { instrument_name: 'BTC-25DEC26-95000-P', open_interest: 18000, underlying_price: 48100 }, // legacy ITM put from bull top!
  ];
  const parsedExp = parseDeribitMajorExpiry(mockChain, 48100, nowDec24);
  assert.equal(parsedExp.expiry_code, '25DEC26');
  assert.equal(parsedExp.tier, 'YEARLY_MEGA');
  assert.equal(parsedExp.pin_window_36h_active, true);
  assert.equal(parsedExp.hours_to_expiry, 23);
  assert.equal(parsedExp.put_wall_below_usd, 44000);
  assert.equal(parsedExp.call_wall_above_usd, 52000);
  assert.ok(parsedExp.active_band_max_pain_usd >= 48000 && parsedExp.active_band_max_pain_usd <= 52000);
  assert.ok(parsedExp.full_max_pain_usd > parsedExp.active_band_max_pain_usd);

  const expHud = evaluateOptionsExpiryPin({ deribit_major_expiry: parsedExp }, nowDec24);
  const hudHtml = formatLiquidityMicroRadarLines(woBlocked, null, null, srgActive, expHud).join('\n');
  assert.ok(hudHtml.includes('jangan buka Short dulu') && hudHtml.includes('Tahunan Super Besar'));
});

test('LTF Alert v1.21.0: Trapped Underwater Late-Shorts at Drop Lows (Astronomer Dec 23 BE-Exit Detector & Negative Control)', () => {
  const H1 = 3600000;
  const T0 = Date.UTC(2026, 11, 20, 22, 0, 0);
  const bars = [];
  const perpMap = new Map();

  // Build 80 closed 1H bars reproducing the Dec 22-23, 2026 archetype:
  // - Bars 0..55: prior base around $45,000 -> impulse to $49,500 -> pullback settling at $47,480 (bar 68 = locHi $47,500)
  // - Bars 69..73: drop from $47,500 into trough $46,130 (Higher-Low above $45,000) WHILE Coin-OI spikes +4.8% (65,000 -> 68,150 BTC) with negative PerpΔ
  // - Bars 74..79: reclaim to $47,070 (> trapped VWAP ~$46,700) for 6 consecutive hours, green-candle OI flush + positive 3H SpotΔ!
  for (let k = 0; k < 80; k++) {
    const t = T0 + k * H1;
    let o = 45200, h = 45400, l = 44950, c = 45250, delta = 25, oi = 65000, perpD = 40;
    if (k >= 45 && k <= 52) {
      o = 46000 + (k - 45) * 450; c = o + 380; h = c + 120; l = o - 80;
      if (k === 50) h = 49588;
    } else if (k >= 53 && k <= 68) {
      o = 47300; h = k === 68 ? 47500 : 47420; l = 47120; c = 47340; oi = 65100;
    } else if (k >= 69 && k <= 73) {
      // Aggressive Perp selling into the lows adding +3,100 BTC Coin-OI!
      const step = k - 68; // 1..5
      o = 47340 - (step - 1) * 230;
      c = 47340 - step * 210;
      l = k === 73 ? 46133 : c - 90;
      h = o + 40;
      delta = -140;
      oi = 65100 + step * 620; // climbs to 68,200 (+4.76%)
      perpD = -650;
    } else if (k >= 74 && k <= 79) {
      // Reclaim & 6h hold above trapped VWAP (~$46,700) + green candle OI punishment + positive 3H SpotΔ
      o = k === 74 ? 46680 : 46960 + (k - 75) * 22;
      c = k === 74 ? 46950 : o + 35; // small green candles reaching ~$47,083
      l = o - 35;
      h = Math.min(47360, c + 65); // has NOT yet swept $47,500
      delta = k >= 77 ? 110 : 20;
      oi = k === 79 ? 67550 : (k === 75 ? 67800 : 68250); // green candle OI punishment (-dOI on green bar)!
      perpD = k === 78 ? -420 : 120;
    }
    bars.push({ t, o, h, l, c, v: 1100, delta });
    perpMap.set(t, { oi_btc: oi, perp_delta_btc: perpD });
  }

  const microTrap = {
    bin_1h_bars: bars,
    perp_oi_1h_map: perpMap,
    perp_oi_source: 'BYBIT_LINEAR_BTC',
    perp_delta_source: 'BINANCE_PERP_BTC',
    okx_funding_8h_pct: 0.0100, // clamped at +0.0100% — previously blind to funding-only detectors!
  };
  const res = evaluateTrappedLateShorts(microTrap);
  assert.equal(res.triggered, true);
  assert.equal(res.tier, 'HIGH_CONVICTION_TRAP');
  assert.equal(res.short_action, 'EXIT_SHORT_AT_BE_AND_PULL_NEARBY_LIMITS');
  assert.equal(res.immediate_liq_pocket_usd, 47500);
  assert.equal(res.collateral_cascade_pocket_usd, 49650);
  assert.ok(res.trapped_short_vwap_usd >= 46400 && res.trapped_short_vwap_usd <= 46950);
  assert.ok(res.hrs_above_vwap >= 4 && res.short_oi_bars >= 4);

  const trapHtml = formatLiquidityMicroRadarLines(null, null, null, null, null, res).join('\n');
  assert.ok(trapHtml.includes('keluar di harga modal/impas (BE)') && trapHtml.includes('$47,500'));

  // Negative Control: Long liquidation drop where OI DECREASED during the drop (no late shorts trapped!)
  const liqMap = new Map();
  for (const [t, v] of perpMap.entries()) {
    liqMap.set(t, { oi_btc: 65000, perp_delta_btc: v.perp_delta_btc });
  }
  const resNoOi = evaluateTrappedLateShorts({ ...microTrap, perp_oi_1h_map: liqMap });
  assert.equal(resNoOi.triggered, false);
});

test('evaluateTrappedLateLongs: Dec 15 late-longs trap, Bull Coinbase guard, and flat-OI negative control', () => {
  const T0 = Date.UTC(2026, 11, 12, 8, 0, 0);
  const H1 = 3600_000;
  const bars = [];
  const perpMap = new Map();

  // Build 80 closed 1H bars reproducing the Dec 15, 2026 "Late longs went in -> $42.7k Longs rinsed" archetype:
  // - Bars 0..55: prior 72H high at $48,200 (bar 20) & deep 72H low at $42,900 (bar 10)
  // - Bars 56..68: drop settling into pre-rally swing low locLo = $43,675 (bar 68), OI = 68,800 BTC
  // - Bars 69..74: Hollow Perp-led rally up to Lower-High pkHi = $46,185 (bar 74) with OI spiking +7.5% (68,800 -> 74,000 BTC) & PerpΔ >> SpotΔ
  // - Bars 75..79: rollover to $44,995 (4 consecutive hours submerged < trapped Long VWAP ~$45,480) while OI remains bloated at 72,600 (+5.5%), red-candle OI flush + SpotΔ < 0!
  for (let k = 0; k < 80; k++) {
    const t = T0 + k * H1;
    let o = 45600, h = 45800, l = 45350, c = 45550, delta = -20, oi = 69000, perpD = -40;
    if (k === 10) {
      l = 42900; c = 43300;
    } else if (k === 20) {
      h = 48200; c = 47800;
    } else if (k >= 56 && k <= 68) {
      o = 44600; h = 44750; l = k === 68 ? 43675 : 44250; c = k === 68 ? 43710 : 44450; oi = 68800;
    } else if (k >= 69 && k <= 74) {
      const step = k - 68; // 1..6
      o = 43710 + (step - 1) * 390;
      c = 43710 + step * 370;
      h = k === 74 ? 46185 : c + 110;
      l = Math.max(43680, o - 40);
      delta = 90;       // modest spot
      perpD = 1850;     // aggressive hollow Perp buying (rallyPerpBuy >> rallySpotBuy)
      oi = 68800 + step * 870; // climbs to 74,020 (+7.59%)
    } else if (k >= 75 && k <= 79) {
      // Rollover below trapped Long VWAP (~$45,450): bar 75 transitions, bars 76..79 stay submerged (< VWAP) with bloated OI & red-candle OI punishment
      o = k === 75 ? 45850 : 45160 - (k - 76) * 35;
      c = k === 75 ? 45090 : o - 45; // red candles closing down to ~$45,010 / $44,995
      h = k === 75 ? 45880 : o + 30;
      l = Math.max(44650, c - 70);   // has NOT yet rinsed $43,675
      delta = k >= 77 ? -190 : -60;
      oi = k === 79 ? 72550 : (k === 77 ? 72700 : 73100); // still +5.45% above baseOi, with -dOI on red candles!
      perpD = k === 78 ? 260 : -320; // bar 78 failed Perp buy rescue below VWAP!
    }
    bars.push({ t, o, h, l, c, v: 1200, delta });
    perpMap.set(t, { oi_btc: oi, perp_delta_btc: perpD });
  }

  const microBearTrap = {
    bin_1h_bars: bars,
    perp_oi_1h_map: perpMap,
    perp_oi_source: 'BYBIT_LINEAR_BTC',
    perp_delta_source: 'BINANCE_PERP_BTC',
    cb_prem_bps: -12.5,
    okx_funding_8h_pct: -0.0011,
    is_bear_regime: true,
  };
  const res = evaluateTrappedLateLongs(microBearTrap);
  assert.equal(res.triggered, true);
  assert.equal(res.tier, 'HIGH_CONVICTION_TRAP');
  assert.equal(res.long_action, 'EXIT_LONG_AT_BE_AND_PULL_NEARBY_BIDS');
  assert.equal(res.rally_peak_usd, 46185);
  assert.equal(res.immediate_liq_pocket_usd, 43675);
  assert.equal(res.collateral_cascade_pocket_usd, 42900);
  assert.ok(res.trapped_long_vwap_usd >= 45150 && res.trapped_long_vwap_usd <= 45900);
  assert.ok(res.hrs_below_vwap >= 3 && res.long_oi_bars >= 4);
  assert.ok(res.intraday_short_plan && res.intraday_short_plan.stop_loss_usd === Math.round(46185 * 1.001));

  const trapHtml = formatLiquidityMicroRadarLines(null, null, null, null, null, null, res).join('\n');
  assert.ok(trapHtml.includes('keluar saat balik modal (impas)') && trapHtml.includes('$43,675'));

  // Bull + Positive Coinbase Asymmetry Guard: blocks naked short when US Spot supports a bull trend!
  const resBullGuard = evaluateTrappedLateLongs({
    ...microBearTrap,
    cb_prem_bps: 3.8,
    is_bear_regime: false,
  });
  assert.equal(resBullGuard.triggered, false);
  assert.equal(resBullGuard.building, true);
  assert.equal(resBullGuard.tier, 'BULL_SPOT_SUPPORTED_NO_SHORT');
  assert.equal(resBullGuard.long_action, 'TIGHTEN_LONG_STOP_NO_NAKED_SHORT');
  assert.equal(resBullGuard.intraday_short_plan, null);

  // Negative Control: Short-covering bounce where OI stayed flat/dropped (no late longs trapped!)
  const flatOiMap = new Map();
  for (const [t, v] of perpMap.entries()) {
    flatOiMap.set(t, { oi_btc: 68800, perp_delta_btc: v.perp_delta_btc });
  }
  const resNoOi = evaluateTrappedLateLongs({ ...microBearTrap, perp_oi_1h_map: flatOiMap });
  assert.equal(resNoOi.triggered, false);
});

test('multi-venue funding breadth v1.23: split-funding false-squeeze suppression, weekly-open outlier tolerance, and broad contagion squeeze', () => {
  const t0 = Date.UTC(2026, 11, 22, 18, 0, 0); // Tuesday 18:00 UTC (42h into week)
  const bars1h = [];
  for (let k = 0; k < 72; k++) {
    const t = t0 - (71 - k) * 3600000;
    // Monday 00:00 UTC is at k = 71 - 42 = 29 (wo = 47000)
    let o = 48500, h = 48700, l = 48350, c = 48550, delta = -40;
    if (k === 29) { o = 47000; h = 47250; l = 46950; c = 47200; }
    else if (k >= 30 && k <= 62) { o = 49200; h = 49800; l = 49000; c = 49600; }
    else if (k >= 63 && k <= 70) { o = 49600; h = 49750; l = 48350; c = 48600; delta = -120; }
    else if (k === 71) { o = 48800; h = 48850; l = 48480; c = 48550; delta = -164; } // Red 1H bar (+3.3% above Mon WO 47000)
    bars1h.push({ t, o, h, l, c, v: 1400, delta });
  }

  // 1) Split Funding (2/9 negative: Bitget & HTX, 7/9 positive + CB -6.1 bps + SpotΔ -164 BTC)
  const splitMicro = {
    bin_1h_bars: bars1h,
    cb_prem_bps: -6.1,
    cb_prem_closed_1h_bps: -6.1,
    binance_spot_delta_1h_btc: -164,
    okx_funding_8h_pct: 0.0023,
    okx_prev_max24h_funding_8h_pct: 0.0100,
    hl_funding_8h_pct: 0.0100,
    bitget_funding_8h_pct: -0.0015,
    gate_funding_8h_pct: 0.0022,
    deribit_funding_8h_pct: 0.0078,
    htx_funding_8h_pct: -0.0008,
    kraken_funding_8h_pct: 0.0036,
    binance_funding_8h_pct: 0.0100,
    bybit_funding_8h_pct: 0.0046,
    okx_ls_1h: 1.39,
    gate_acc_ls_1h: 1.08,
    gate_short_liq_12h_usd_m: 3.7,
    okx_top_pos_ls_1h: 0.986,
    gate_top_pos_ls_1h: 1.214,
  };
  const fbSplit = summarizeMultiVenueFunding(splitMicro);
  assert.equal(fbSplit.venue_count, 9);
  assert.equal(fbSplit.neg_count, 2);
  assert.equal(fbSplit.pos_count, 7);
  assert.equal(fbSplit.is_split_neg_minority, true);
  assert.equal(fbSplit.is_broad_neg_contagion, false);

  const radarSplit = evaluateMultiVenueFundingBreadth(splitMicro);
  assert.equal(radarSplit.triggered, false);
  assert.equal(radarSplit.tier, 'SPLIT_FUNDING_BEAR_DOWNSIDE_WHIPSAW');
  assert.equal(radarSplit.long_action, 'DO_NOT_BUY_FAKE_SQUEEZE');

  // False SHORT_SQUEEZE_BUILDING must be suppressed in evaluateShortWashout!
  const swSplit = evaluateShortWashout(splitMicro, { ltf_1h_hud: { supertrend_10_3_dir: 'UP' } });
  assert.equal(swSplit.squeeze_risk, false);
  assert.equal(swSplit.split_funding_whipsaw, true);
  assert.equal(swSplit.status, 'SPLIT_FUNDING_WHIPSAW');

  // WeeklyOpenFakeout must NOT be falsely blocked by 2 outlier negative retail venues when 7/9 are positive (median +0.0036%, secondMin -0.0008% -> test 1 outlier neg with secondMin > +0.0020%)
  const woSplit1 = evaluateWeeklyOpenFakeout({ ...splitMicro, htx_funding_8h_pct: 0.0024 });
  assert.equal(woSplit1.triggered, true);
  assert.equal(woSplit1.blocked_short_reload, false);

  // 2) Contagion Building (6/9 negative, median -0.0024%, but Coinbase still -4.8 bps & 1H red -> WAIT_SPOT)
  const contagionWaitMicro = {
    ...splitMicro,
    cb_prem_bps: -4.8,
    cb_prem_closed_1h_bps: -4.8,
    okx_funding_8h_pct: -0.0032,
    hl_funding_8h_pct: -0.0018,
    bitget_funding_8h_pct: -0.0045,
    gate_funding_8h_pct: -0.0024,
    deribit_funding_8h_pct: 0.0012,
    htx_funding_8h_pct: -0.0038,
    kraken_funding_8h_pct: -0.0015,
    binance_funding_8h_pct: 0.0042,
    bybit_funding_8h_pct: 0.0020,
  };
  const radarWait = evaluateMultiVenueFundingBreadth(contagionWaitMicro);
  assert.equal(radarWait.triggered, false);
  assert.equal(radarWait.tier, 'CONTAGION_BUILDING_WAIT_SPOT');

  // 3) Confirmed Broad Negative Contagion + US Coinbase Positive (+1.9 bps) + 1H Green Spot Reclaim -> TRIGGERED!
  const barsReclaim = bars1h.slice(0, -1).concat([{
    t: bars1h[71].t,
    o: 48520,
    h: 49080,
    l: 48490,
    c: 49020, // c > o && c > prev.h (49850? adjust prev bar h to 48900)
    v: 1850,
    delta: 215,
  }]);
  barsReclaim[70] = { ...barsReclaim[70], h: 48900, l: 48200, c: 48520 };
  const radarTrig = evaluateMultiVenueFundingBreadth({
    ...contagionWaitMicro,
    bin_1h_bars: barsReclaim,
    cb_prem_bps: 1.9,
    cb_prem_closed_1h_bps: 1.9,
    binance_spot_delta_1h_btc: 215,
  });
  assert.equal(radarTrig.triggered, true);
  assert.equal(radarTrig.tier, 'HIGH_CONVICTION_CONTAGION_SQUEEZE');
  assert.equal(radarTrig.short_action, 'COVER_SHORT_IMMEDIATELY');
  assert.ok(radarTrig.take_profit_usd > radarTrig.close_1h_usd && radarTrig.stop_loss_usd < radarTrig.close_1h_usd);

  const html = formatLiquidityMicroRadarLines(null, null, null, null, null, null, null, radarTrig).join('\n');
  assert.ok(html.includes('Mayoritas Bursa Kompak Taruhan Turun') && html.includes('Segera tutup posisi Short'));
});

test('HTF Master Daily Brief formatTelegramHtml: bahasa simpel bebas jargon, WIB otomatis, dan pemicu Trade cerdas di atas harga', () => {
  const sampleOut = {
    version: '2.10.0',
    capital_usd: 10000,
    signal_change: false,
    bear_market_radar: { emoji: '🔴', light: 'MERAH', score_0_100: 75, status: 'CONFIRMED_BEAR', changed: false, components: { supertrend_1d_down_25pts: true } },
    top_distribution_radar: { regime: 'BEAR', emoji: '🟢', light: 'AMAN', score_0_100: 0, status: 'OFF_BELOW_HIGH', changed: false },
    pre_pump_ignition_radar: { regime: 'BEAR', emoji: '⚪', light: 'OFF', score_0_100: 35, status: 'OFF_NOT_READY', hijau_flip: false, missing_for_hijau: ['Base>=-10%_SMA50', 'VolDry<0.75x', 'BBW_Sqz<=p25'] },
    book_1_invest_v2: { regime: 'DEEP_VALUE_ACCUM', changed: false, target_btc_spot_pct: 45, mvrv: 1.009, realized_price_usd: 49442, sma200_1d_usd: 68503 },
    book_2_trade_v2: {
      bar_close_utc: '2026-12-26 04:00Z',
      price: 49026,
      blended_v2_weight_pct: 0,
      e1b_nofomo_blocked: false,
      idle_router: 'CARRY_SLEEVE_ACTIVE',
      idle_carry_pct: 100,
      tv1_reclaim_prices: { d20: 43079, d40: 55200, d80: 64000 },
    },
    paxg_safe_haven: { ok: true, price_usd: 3614, eligible: false },
    macro_liquidity_trinity: { trinity_score_0_100: 45.4, regime: 'NEUTRAL' },
    options_and_smart_money_radar: { smart_money_phase: 'NET_DISTRIBUTION', smart_money_score_0_100: 25.7 },
    confluence_intelligence: {
      lower_low_risk_monitor: {
        active_bear_context: true,
        emoji: '🔴',
        score_0_5: 4,
        prob_band: '75–85%',
        high_risk_flip: false,
        pillars: {
          cpi_yield: { status: 'MERAH', core_cpi_mom_pct: 0.24, cpi_month: 'Nov', us_10y_pct: 5.03, dxy: 106.1 },
          structure: { status: 'KUNING', support_46k_broken: false, price_usd: 49026, realized_price_usd: 49442, support_shelf_usd: 45733, cycle_low_60d_usd: 40833 },
          flows: { status: 'MERAH', etf_5d_m: -713, cb_bps: -8.8, stable_30d_pct: -1.0 },
          credit_mstr: { status: 'MERAH', hy_oas_pct: 3.55, vix: 14.8, mstr_usd: 65.9 },
          event_regime: { status: 'MERAH', next_event: 'FOMC 27 Jan (H-32)', prepump_light: 'OFF' },
        },
      },
      chasing_bounce_monitor: { emoji: '🩹', status: 'TECH_BOUNCE_SHORT_COVERING', score_0_4: 1, microstructure: { okx_oi_usd_b: 2.38, okx_oi_1d_pct: -2.0, okx_spot_net_btc: -101 } },
      whale_flow_monitor: { emoji: '⚪', status: 'NEUTRAL_MIXED', ex_chg_7d_btc: -123300, cb_prem_7d_bps: -9.4 },
      us_spot_etf_flow: { ok: true, emoji: '🔴', status: 'HEAVY_OUTFLOW', latest_total_m: 0, sum_5d_m: -713, streak_days: 1 },
      macro_credit_stress: { emoji: '🟠', status: 'EARLY_CREDIT_CRACK', ndx_below_sma50: false },
      fear_and_greed: { value: 15 },
      onchain_supply_pl: { supply_in_profit_pct: 54.5 },
      short_squeeze_risk: 'ELEVATED',
    },
    combined_allocation_usd: {
      btc_spot_invest: 2250,
      btc_spot_trade: 0,
      carry_sleeve_trade: 5000,
      safe_cash_invest: 2750,
      total_directional_crypto_pct: 22.5,
      total_paxg_gold_pct: 0,
      total_cash_pct: 27.5,
    },
    next_action_triggers_usd: {
      invest_extreme_value_buy_60pct_usd: 42025,
      invest_deep_value_buy_45pct_usd: 49442,
      invest_bull_reclaim_50pct_usd: 70558,
      bear_radar_1d_supertrend_flip_usd: 53244,
      trade_tv1_first_step_20d_usd: 43079,
      trade_4h_ema200_regime_usd: 53800,
    },
  };

  const html = formatTelegramHtml(sampleOut);
  assert.ok(!/undefined|NaN/.test(html), html);
  assert.ok(html.includes('LAPORAN HARIAN BTC (GAMBAR BESAR) — $49,026'));
  assert.ok(html.includes('26 Des, 11:00 WIB'));
  assert.ok(html.includes('PEMBAGIAN UANGMU SEKARANG'));
  assert.ok(html.includes('BAHAYA JEBOL KE BAWAH $40,833'));
  assert.ok(html.includes('$53,800') && !html.includes('&gt; $43,079'), 'patokan masuk Trade harus memilih level di atas harga saat ini ($53,800), bukan $43,079 yang sudah dilewati');
});

test('LTF Alert v1.25.0: evaluateBearMTopRollover — 4H Bear M-Top Breakdown + US Coinbase Divergence, Falsification Guard, & 4H Supertrend Bifurcation', () => {
  const T0 = Date.UTC(2026, 11, 6, 0, 0, 0);
  // Build 120 closed 4H bars (~20 days) reproducing the 9–10 Dec & 25–26 Dec 2026 Bear Relief-Rally M-Top archetype:
  // - Bars 0..80: prior base at $42,700–$44,200 (14D low = $42,700)
  // - Bars 81..112: relief rally climbing from $42,700 -> $49,800 so 4H Supertrend(10,3) flips UP (~$47,100)
  // - Bar 113: Peak 1 = $50,705 (+18.75% >= +10% 14D rally)
  // - Bar 115: Neckline dip = $49,126 (-3.11% dip)
  // - Bar 117: Lower-High Peak 2 = $50,299 (+2.39% bounce, -0.80% below Peak 1)
  // - Bar 119: 4H Breakdown close = $49,024 (< $49,126) with negative SpotΔ (-665 BTC)
  const bars4h = Array.from({ length: 120 }, (_, k) => {
    const t = T0 + k * H4;
    if (k < 80) {
      const px = k === 45 ? 43300 : 44000 + (k % 3) * 150;
      return { t, o: px - 120, h: px + 550, l: k === 45 ? 42700 : px - 550, c: px, v: 1600, delta: 20 };
    }
    if (k <= 112) {
      const px = 44100 + Math.round(((k - 80) / 32) * 5700); // climbs to 49,800 with realistic 4H ATR ~$1,150
      return { t, o: px - 180, h: Math.min(50400, px + 580), l: px - 580, c: px, v: 1850, delta: 85 };
    }
    if (k === 113) return { t, o: 49900, h: 50705, l: 49800, c: 50400, v: 2600, delta: 220 }; // Peak 1
    if (k === 114) return { t, o: 50400, h: 50480, l: 49720, c: 49850, v: 1900, delta: -110 };
    if (k === 115) return { t, o: 49850, h: 50020, l: 49126, c: 49350, v: 2200, delta: -210 }; // Neckline $49,126
    if (k === 116) return { t, o: 49350, h: 49780, l: 49280, c: 49690, v: 1500, delta: 45 };
    if (k === 117) return { t, o: 49690, h: 50299, l: 49580, c: 49840, v: 1800, delta: 35 };   // Lower-High Peak 2 $50,299
    if (k === 118) return { t, o: 49840, h: 49910, l: 49210, c: 49270, v: 1750, delta: -140 };
    return { t, o: 49270, h: 49320, l: 48880, c: 49024, v: 2800, delta: -665 };                // 4H Neckline Breakdown!
  });

  // Closed 1H bar ending right on the 4H close boundary of bar 119
  const closed1hOn4hBoundary = {
    t: bars4h[119].t + 3 * 3600000,
    o: 49150,
    h: 49180,
    l: 48880,
    c: 49024,
    v: 950,
    delta: -240,
  };

  // 1) Validated Signal: Bear Regime + 4H M-Top Breakdown + US Coinbase Selling (-9.8 bps) -> CONFIRMED_M_TOP_BREAKDOWN!
  const baseMicro = {
    bin_4h_bars: bars4h,
    bin_closed_1h_bar: closed1hOn4hBoundary,
    live_spot_usd: 49024,
    cb_prem_closed_1h_bps: -9.8,
    cb_prem_bps: -9.8,
    is_bear_regime: true,
    okx_funding_8h_pct: -0.0017,
    bybit_funding_8h_pct: -0.0056,
    gate_funding_8h_pct: -0.0018,
    htx_funding_8h_pct: -0.0144,
    kraken_funding_8h_pct: -0.0003,
    bitget_funding_8h_pct: -0.0002,
    binance_funding_8h_pct: 0.0085,
    hl_funding_8h_pct: 0.0012,
    deribit_funding_8h_pct: 0.0005,
  };
  const confirmed = evaluateBearMTopRollover(baseMicro);
  assert.equal(confirmed.active, true);
  assert.equal(confirmed.triggered, true);
  assert.equal(confirmed.tier, 'CONFIRMED_M_TOP_BREAKDOWN');
  assert.equal(confirmed.peak1_usd, 50705);
  assert.equal(confirmed.peak2_lower_high_usd, 50299);
  assert.equal(confirmed.neckline_usd, 49126);
  assert.equal(confirmed.break_close_4h_usd, 49024);
  assert.equal(confirmed.st4_dir, 'UP');
  assert.equal(confirmed.crowded_fomo_shorts, true);
  assert.equal(confirmed.stop_loss_peak1_usd, Math.round(50705 * 1.002));
  assert.equal(confirmed.target_minus4_usd, Math.round(49024 * 0.960));
  assert.ok(confirmed.st4_bifurcation_line_usd > 46000 && confirmed.st4_bifurcation_line_usd < 48500);

  const mTopHtml = formatLiquidityMicroRadarLines(null, null, null, null, null, null, null, null, confirmed).join('\n');
  assert.ok(mTopHtml.includes('Pola Pucuk Huruf "M" Musim Turun Jebol') && mTopHtml.includes('$50,705'));

  // 2) Bull Regime Guard: exact same chart in Bull Market (is_bear_regime = false) -> INACTIVE!
  const bullBlocked = evaluateBearMTopRollover({ ...baseMicro, is_bear_regime: false });
  assert.equal(bullBlocked.active, false);
  assert.equal(bullBlocked.triggered, false);
  assert.equal(bullBlocked.reason, 'NOT_BEAR_REGIME');

  // 3) Falsification Control: US Coinbase Actively BUYING (+2.4 bps) -> MUST NOT trigger short (56.7% sweep Peak 1, PF 0.89)!
  const usBuyingBlocked = evaluateBearMTopRollover({
    ...baseMicro,
    cb_prem_closed_1h_bps: 2.4,
    cb_prem_bps: 2.4,
  });
  assert.equal(usBuyingBlocked.active, true);
  assert.equal(usBuyingBlocked.triggered, false);
  assert.equal(usBuyingBlocked.tier, 'BLOCKED_US_COINBASE_BUYING');
  assert.equal(usBuyingBlocked.short_action, 'DO_NOT_SHORT_US_SPOT_BUYING');
  const usBuyHtml = formatLiquidityMicroRadarLines(null, null, null, null, null, null, null, null, usBuyingBlocked).join('\n');
  assert.ok(usBuyHtml.includes('Amerika Masih Beli (Jangan Di-Short!)'));

  // 4) Near-4H-Supertrend Bifurcation Anti-Late-Short Guard (Astronomer Rule: 14/14 = 100% sweep Peak 1 if 4H ST holds!)
  const nearStPrice = confirmed.st4_bifurcation_line_usd + 350; // within <= 1.8% above 4H ST
  const nearStRes = evaluateBearMTopRollover({
    ...baseMicro,
    live_spot_usd: nearStPrice,
    bin_closed_1h_bar: { ...closed1hOn4hBoundary, t: closed1hOn4hBoundary.t + 3600000, c: nearStPrice }, // off 4H boundary, active HUD
  });
  assert.equal(nearStRes.active, true);
  assert.equal(nearStRes.triggered, false);
  assert.equal(nearStRes.tier, 'AT_4H_ST_BIFURCATION_NO_LATE_SHORT');
  assert.equal(nearStRes.short_action, 'TAKE_PARTIAL_PROFIT_NO_NEW_LATE_SHORT_AT_4H_ST');
  const nearStHtml = formatLiquidityMicroRadarLines(null, null, null, null, null, null, null, null, nearStRes).join('\n');
  assert.ok(nearStHtml.includes('Jangan Telat Short'));

  // 5) 4H Supertrend Broken Cascade (10 Desember Twin Rule: 72%–80% never sweep Peak 1 once 4H ST breaks with negative CB!)
  const cascade4h = [
    ...bars4h,
    { t: T0 + 120 * H4, o: 49024, h: 49080, l: 47600, c: 47750, v: 2600, delta: -520 },
    { t: T0 + 121 * H4, o: 47750, h: 47810, l: 46100, c: 46320, v: 3900, delta: -1150 }, // decisive 4H close below 4H Supertrend!
  ];
  const cascadeRes = evaluateBearMTopRollover({
    ...baseMicro,
    bin_4h_bars: cascade4h,
    live_spot_usd: 46320,
    bin_closed_1h_bar: { ...closed1hOn4hBoundary, t: cascade4h[121].t + 3 * 3600000, c: 46320 },
  });
  assert.equal(cascadeRes.active, true);
  assert.equal(cascadeRes.triggered, false); // fresh break was 2 bars ago; HUD escalates without duplicate spam
  assert.equal(cascadeRes.st4_dir, 'DOWN');
  assert.equal(cascadeRes.tier, 'CONFIRMED_CASCADE_4H_ST_BROKEN');
  assert.equal(cascadeRes.short_action, 'HOLD_SHORT_WITH_SL_ABOVE_PEAK1_CASCADE_ACTIVE');
  const cascadeHtml = formatLiquidityMicroRadarLines(null, null, null, null, null, null, null, null, cascadeRes).join('\n');
  assert.ok(cascadeHtml.includes('Garis Penahan 4 Jam JEBOL'));
});

test('Dashboard v1.25 upgrade: buildLtfRadars, Hukum #14 Cycle Bottom Checklist, Level Map, & full 5-screen render smoke test', () => {
  const feeds = syntheticFeeds();
  const ltfOut = evaluateLtfEngine(feeds);
  const { sigma } = sigma4hBar(feeds, ltfOut, { atr, computeCalibratedProbabilities });
  const scalpOut = evaluateScalpSetup({ bars15m: feeds.bars15m.slice(-240), bars4h: feeds.bars4h.slice(-80), liveSpotUsd: ltfOut.price_usd });

  // 1) Law #14 True vs False Bear Cycle Bottom Checklist (0/3 False Bottom vs 3/3 Confirmed Cycle Bottom)
  const falseBottomHtf = {
    book_1_invest_v2: { mvrv: 0.842, realized_price_usd: 58000 },
    options_and_smart_money_radar: { okx_retail_ls_ratio: 1.92 },
    confluence_intelligence: { whale_flow_monitor: { cb_prem_7d_bps: -8.7, cb_prem_live_bps: -9.4 } },
  };
  const fbSt = computeCycleBottomStatus(falseBottomHtf);
  assert.equal(fbSt.score, 0);
  assert.equal(fbSt.stage1_deep_value_ok, true);
  assert.equal(fbSt.stage1_mvrv_floor_ok, false);
  assert.equal(fbSt.stage2_retail_capitulated_ok, false);
  assert.equal(fbSt.stage3_us_coinbase_green_ok, false);
  assert.deepEqual(fbSt.implied_prices_usd, {
    mvrv_1_00: 58000,
    mvrv_0_85: 49300,
    mvrv_0_81: 46980,
    mvrv_0_80: 46400,
    mvrv_0_78: 45240,
    mvrv_0_75: 43500,
  });

  const trueBottomHtf = {
    book_1_invest_v2: { mvrv: 0.792, realized_price_usd: 58000 },
    options_and_smart_money_radar: { okx_retail_ls_ratio: 1.06 },
    confluence_intelligence: { whale_flow_monitor: { cb_prem_7d_bps: 0.8, cb_prem_live_bps: 1.5 } },
  };
  const tbSt = computeCycleBottomStatus(trueBottomHtf);
  assert.equal(tbSt.score, 3);
  assert.equal(tbSt.stage1_mvrv_floor_ok, true);
  assert.equal(tbSt.stage2_retail_capitulated_ok, true);
  assert.equal(tbSt.stage3_us_coinbase_green_ok, true);

  // 2) buildLtfRadars + JSON round-trip + buildTrapMatrixRows + collectLevels
  const nowDec30 = Date.UTC(2026, 11, 30, 14, 0, 0);
  const sampleMicro = {
    live_spot_usd: ltfOut.price_usd,
    cb_prem_bps: -9.4,
    cb_prem_usd: -46,
    cb_prem_closed_1h_bps: -9.1,
    cb_prem_improve24h_bps: 1.2,
    cb_prem_improve72h_bps: 2.5,
    binance_spot_delta_1h_btc: -85,
    binance_spot_delta_live_1h_btc: 42,
    okx_funding_8h_pct: 0.0021,
    hl_funding_8h_pct: 0.0100,
    bitget_funding_8h_pct: -0.0014,
    gate_funding_8h_pct: 0.0018,
    deribit_funding_8h_pct: 0.0045,
    htx_funding_8h_pct: -0.0022,
    kraken_funding_8h_pct: 0.0031,
    binance_funding_8h_pct: 0.0100,
    bybit_funding_8h_pct: 0.0052,
    okx_ls_1h: 1.94,
    okx_top_pos_ls_1h: 0.92,
    gate_top_pos_ls_1h: 0.95,
    gate_long_liq_12h_usd_m: 4.2,
    gate_short_liq_12h_usd_m: 2.8,
    deribit_otm_skew_pts: 16.4,
    okx_oi_6h_chg_pct: -1.42,
    okx_oi_24h_chg_pct: -2.85,
    okx_taker_1h_buy_m: 148.5,
    okx_taker_1h_sell_m: 112.0,
    okx_next_funding_8h_pct: 0.0012,
    hl_oi_btc: 24650,
    hl_basis_usd: -14.2,
    hl_prem_bps: -2.9,
    perp_oi_source: 'BYBIT_LINEAR_BTC',
    perp_delta_source: 'BINANCE_PERP_BTC',
    bid_walls: [
      { lo: Math.floor(ltfOut.price_usd / 500) * 500 - 1500, hi: Math.floor(ltfOut.price_usd / 500) * 500 - 1000, btc: 245.5 },
      { lo: Math.floor(ltfOut.price_usd / 500) * 500 - 3500, hi: Math.floor(ltfOut.price_usd / 500) * 500 - 3000, btc: 410.0 },
    ],
    ask_walls: [
      { lo: Math.ceil(ltfOut.price_usd / 500) * 500 + 1000, hi: Math.ceil(ltfOut.price_usd / 500) * 500 + 1500, btc: 190.2 },
      { lo: Math.ceil(ltfOut.price_usd / 500) * 500 + 2500, hi: Math.ceil(ltfOut.price_usd / 500) * 500 + 3000, btc: 320.8 },
    ],
    deribit_major_expiry: {
      expiry_code: '29JAN27',
      expiry_utc: '2027-01-29T08:00:00.000Z',
      tier: 'MONTHLY',
      hours_to_expiry: 714,
      pin_window_36h_active: false,
      total_oi_btc: 42100,
      put_call_ratio: 0.84,
      full_max_pain_usd: 54000,
      active_band_max_pain_usd: 50000,
      put_wall_below_usd: 45000,
      call_wall_above_usd: 52000,
      nearest_call_magnet_usd: 50000,
    },
  };
  // Attach 6 closed 1H bars + perp_oi_1h_map simulating a Hollow Perp Short-Covering bounce (price up, PerpΔ +620 >> SpotΔ +40, OI dropping -950 BTC)
  const mock1h = Array.from({ length: 6 }, (_, k) => ({
    t: nowDec30 - (6 - k) * 3600000,
    o: ltfOut.price_usd - (6 - k) * 180,
    h: ltfOut.price_usd - (5 - k) * 180 + 40,
    l: ltfOut.price_usd - (6 - k) * 180 - 30,
    c: k === 5 ? ltfOut.price_usd : ltfOut.price_usd - (5 - k) * 180,
    v: 1100,
    delta: k === 5 ? 40 : 25,
  }));
  const mockPerpMap = new Map(mock1h.map((b, k) => [b.t, { oi_btc: 68000 - k * 320, perp_delta_btc: k === 5 ? 620 : 180 }]));
  Object.defineProperty(sampleMicro, 'bin_1h_bars', { value: mock1h, enumerable: false });
  Object.defineProperty(sampleMicro, 'perp_oi_1h_map', { value: mockPerpMap, enumerable: false });
  Object.defineProperty(sampleMicro, 'bin_4h_bars', { value: feeds.bars4h, enumerable: false });

  const flowWalls = summarizeOrderflowAndWalls(sampleMicro, ltfOut);
  assert.equal(flowWalls.intraday_flow.oi_regime_1h, 'SHORT_COVERING');
  assert.equal(flowWalls.intraday_flow.oi_regime_4h, 'SHORT_COVERING');
  assert.equal(flowWalls.intraday_flow.flow_driver_1h, 'HOLLOW_PERP_LED');
  assert.equal(flowWalls.intraday_flow.oi_1h_chg_btc, -320);
  assert.ok(flowWalls.orderbook_walls.downside_air_pocket?.gap_usd >= 1000, 'celah ruang kosong bawah terdeteksi');
  assert.ok(flowWalls.orderbook_walls.upside_air_pocket?.gap_usd >= 1000, 'celah ruang kosong atas terdeteksi');

  const radarsObj = buildLtfRadars({ micro: sampleMicro, eng: ltfOut, bars4h: feeds.bars4h, nowMs: nowDec30 });
  assert.ok(radarsObj && radarsObj.support_resistance && radarsObj.bottoming_process && radarsObj.funding_breadth_radar && radarsObj.bear_range_high_purge && radarsObj.retail_short_capitulation && radarsObj.failed_breakdown_squeeze && radarsObj.swing_microscope && radarsObj.high_bounce_rocket_radar);
  const serialized = JSON.stringify(radarsObj);
  assert.ok(!/undefined|NaN/.test(serialized));

  const matrixRows = buildTrapMatrixRows(radarsObj);
  assert.equal(matrixRows.length, 14);
  for (const row of matrixRows) {
    assert.ok(row.name && row.status && row.action, row.name);
    assert.ok(!/undefined|NaN/.test(`${row.name} ${row.status} ${row.numbers} ${row.action}`), JSON.stringify(row));
  }

  const htfMock = {
    version: '2.10.0',
    generated_at_utc: '2026-12-30T12:00:00Z',
    split_pct: { invest: 50, trade: 50 },
    trade_mode: 'v2.7 CTA+G3 Ensemble',
    bear_gold_mode: 'MONITOR_ONLY',
    signal_change: false,
    combined_allocation_pct: { total_directional_crypto_pct: 22.5, total_paxg_gold_pct: 0, total_cash_pct: 27.5 },
    bear_market_radar: { light: 'MERAH', score_0_100: 75, summary: 'BEAR MARKET TERKONFIRMASI', components: {}, key_levels_usd: { ema50_1d: 57200, supertrend_1d_line: 53200, sma200_1d_reclaim_3pct: 70500 } },
    top_distribution_radar: { light: 'AMAN', score_0_100: 0, regime: 'BEAR', summary: 'OFF', components: {}, context: {} },
    pre_pump_ignition_radar: { light: 'OFF', score_0_100: 35, regime: 'BEAR', summary: 'OFF', components: {}, context: {} },
    book_1_invest_v2: { as_of_closed_1d: '2026-12-29', regime: 'DEEP_VALUE_ACCUM', action: 'HOLD_45PCT_SPOT', target_btc_spot_pct: 45, target_safe_cash_pct: 55, mvrv: 0.855, realized_price_usd: 57300, sma200_1d_usd: 68500, adaptive_top_mvrv_cutoff: 2.35 },
    book_2_trade_v2: { bar_close_utc: '2026-12-30T12:00:00Z', price: ltfOut.price_usd, action: 'FLAT_NO_TRADE (E1B=0% | TV1=0% | G3=0%)', blended_v2_weight_pct: 0, leg_e1b_pct: 0, leg_tv1_raw_pct: 0, leg_tv1_horizons: { d20: 'DOWN', d40: 'DOWN', d80: 'DOWN' }, leg_tv1_macro_mult: 1, leg_g3_available: true, leg_g3_pct: 0, regime_4h: 'BEAR', ema50: 49200, ema200: 53800, supertrend_dir: 'DOWN', supertrend_line: 50100, ker24: 0.19, atr20_pct: 1.85, idle_router: 'PARK_IDLE_IN_CARRY', idle_carry_pct: 100 },
    options_and_smart_money_radar: { deribit_dvol_iv_pct: 52.4, btc_rv30_pct: 48.1, iv_minus_rv_fear_pts: 4.3, deribit_otm_put_minus_call_skew_pts: 16.4, deribit_skew_regime: 'DEFENSIVE_PUT_DEMAND', deribit_put_call_oi: 0.84, deribit_major_expiry: sampleMicro.deribit_major_expiry, smart_money_phase: 'NET_DISTRIBUTION', smart_money_score_0_100: 28, stablecoin_30d_growth_pct: -0.8, okx_funding_latest_8h_pct: 0.0021, okx_funding_latest_8h_ann_pct: 2.3, okx_funding_14d_gross_pct: 3.6, okx_retail_ls_ratio: 1.94, okx_retail_ls_180d_pct: 74 },
    macro_liquidity_trinity: { trinity_score_0_100: 46.2, regime: 'NEUTRAL', fed_net_liquidity_usd_b: 5890, fed_net_liquidity_60d_pct: -0.8, us_2y_yield_pct: 4.32, dxy_level: 105.8, g3_global_cb_liquidity: { g3_total_usd_b: 18400, g3_forward_season_45_60d: 'NEUTRAL' } },
    confluence_intelligence: {
      composite_sentiment_0_100: 24.5,
      short_squeeze_risk: 'ELEVATED',
      fear_and_greed: { ok: true, value: 18, classification: 'Extreme Fear' },
      onchain_supply_pl: { supply_in_profit_pct: 55.2, supply_in_loss_pct: 44.8 },
      us_spot_etf_flow: { ok: true, status: 'MILD_OUTFLOW', latest_total_m: -45, sum_5d_m: -280, streak_days: -2 },
      whale_flow_monitor: { status: 'US_SPOT_DISCOUNT', ex_chg_7d_btc: -4200, ex_chg_14d_btc: -9100, ex_chg_30d_btc: -15400, cb_prem_live_bps: -9.4, cb_prem_7d_bps: -8.7 },
      macro_credit_stress: { status: 'EQUITY_CAUTION', vix: 17.4, hy_oas_pct: 3.21, ndx_below_sma50: true, ndx_below_sma200: false },
      chasing_bounce_monitor: { status: 'TECH_BOUNCE_SHORT_COVERING', score_0_4: 0, pillars: {}, trigger_levels_usd: { high_60d: 87000, realized_price: 57300, sma200_1d: 68500, supertrend_1d: 53200 }, microstructure: { okx_oi_usd_b: 2.31, okx_oi_1d_pct: -1.8, okx_oi_3d_pct: -3.2, okx_spot_net_btc: -95, vol_ratio_20d: 0.84 } },
      lower_low_risk_monitor: { level: 'TINGGI', score_0_5: 4, prob_band: '75–85%', pillars: { cpi_yield: { status: 'MERAH', core_cpi_mom_pct: 0.24, cpi_month: 'Nov', us_10y_pct: 4.98, dxy: 105.8 }, structure: { status: 'KUNING', price_usd: ltfOut.price_usd, realized_price_usd: 57300 }, flows: { status: 'MERAH', bearish_flags_0_4: 3, etf_5d_m: -280, ex_7d_btc: -4200 }, credit_mstr: { status: 'KUNING', hy_oas_pct: 3.21, vix: 17.4, mstr_usd: 142.5, mstr_5d_pct: -6.2 }, event_regime: { status: 'MERAH', next_event: 'FOMC 27 Jan' } } },
    },
    next_action_triggers_usd: {
      invest_deep_value_buy_45pct_usd: 57300,
      invest_extreme_value_buy_60pct_usd: 48705,
      bear_radar_1d_supertrend_flip_usd: 53200,
      trade_4h_ema200_regime_usd: 53800,
    },
  };

  const lvls = collectLevels({ data: htfMock }, { data: ltfOut }, { data: radarsObj });
  assert.ok(lvls.some(l => l.src === 'SIKLUS' && l.value === Math.round(57300 * 0.80)), 'level MVRV 0,80 ikut masuk');
  assert.ok(lvls.some(l => l.src === 'OPSI' && l.value === 50000), 'Active-Band Max Pain Deribit ikut masuk');

  // 3) Full 5-Screen DOM Render Smoke Test (verifies zero thrown errors and zero undefined/NaN text)
  class MockNode {
    constructor(tag = '#text', text = '') {
      this.tag = tag; this.text = text; this.attrs = {}; this.style = {}; this.children = [];
      this.clientWidth = 640; this.scrollWidth = 640; this.offsetWidth = 100;
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener() {}
    appendChild(n) { this.children.push(n); return n; }
    append(...ns) { for (const n of ns) this.appendChild(n); }
    replaceChildren(...ns) { this.children = []; this.append(...ns); }
    getBoundingClientRect() { return { left: 0, width: 640 }; }
    toText() { return this.tag === '#text' ? this.text : this.children.map(c => c.toText()).join(' '); }
  }
  const prevGlobals = { Node: globalThis.Node, document: globalThis.document, ResizeObserver: globalThis.ResizeObserver };
  const prevSnap = state.snap, prevTicker = state.ticker, prevEngine = state.engine;
  try {
    globalThis.Node = MockNode;
    globalThis.document = {
      createElement: t => new MockNode(t),
      createElementNS: (_ns, t) => new MockNode(t),
      createTextNode: txt => new MockNode('#text', txt),
      dispatchEvent: () => {},
    };
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };

    state.snap = {
      schema: 1,
      built_at_utc: '2026-12-30T14:00:00Z',
      htf: { ok: true, fresh: true, data: htfMock },
      ltf: { ok: true, fresh: true, sigma_4h_bar: sigma, sigma_exact: true, data: ltfOut },
      scalp: { ok: true, fresh: true, source: 'SYNTHETIC', data: scalpOut },
      price: { source: 'SYNTHETIC', hourly: hourlyCloses(feeds.bars15m), stats_24h: stats24h(feeds.bars15m) },
      micro: { ok: true, fresh: true, at_utc: '2026-12-30T14:00:00Z', data: sampleMicro },
      radars: { ok: true, fresh: true, at_utc: '2026-12-30T14:00:00Z', data: radarsObj },
      derivs: { ok: true, fresh: true, at_utc: '2026-12-30T14:00:00Z', exchanges: {}, funding_hist: {}, options: { at_ms: nowDec30, total_oi_btc: 95000, expiries: [{ expiry_ms: Date.parse('2027-01-29T08:00:00Z'), max_pain_usd: 54000, put_call_oi: 0.84, atm_iv_pct: 51.2, oi_btc: 42100 }] } },
      journal: [],
    };
    state.ticker = { price: ltfOut.price_usd, change_pct: 1.2, ts: nowDec30, src: 'TEST' };
    state.engine = { computeCalibratedProbabilities };

    assert.ok(radarsModel()?.data && microModel()?.data);

    const flattenText = nodes => {
      const root = new MockNode('main');
      const walk = xs => { for (const x of (xs || [])) { if (!x) continue; if (Array.isArray(x)) walk(x); else root.appendChild(x); } };
      walk(nodes);
      return root.toText();
    };

    const ringkasTxt = flattenText(viewRingkasan());
    const htfTxt = flattenText(viewHtf());
    const ltfTxt = flattenText(viewLtf());
    const derivTxt = flattenText(viewDerivatif(() => {}));
    const scalpTxt = flattenText(viewScalp());

    for (const [name, txt] of [['Ringkasan', ringkasTxt], ['HTF', htfTxt], ['LTF', htfTxt && ltfTxt], ['Derivatif', derivTxt], ['Scalp', scalpTxt]]) {
      assert.ok(!/\bundefined\b|\bNaN\b/.test(txt), `${name} mengandung undefined/NaN`);
    }
    assert.ok(ringkasTxt.includes('Radar jeroan & jebakan pasar (v1.29)') && ringkasTxt.includes('Short covering') && ringkasTxt.includes('Ruang kosong bawah'));
    assert.ok(htfTxt.includes('Anatomi dasar siklus bear sejati vs palsu (Hukum #14') && htfTxt.includes('29JAN27'));
    assert.ok(ltfTxt.includes('Adu Tunai (Spot) vs Utang (Perp) & Diagnosa OI 1J / 4J') && ltfTxt.includes('Tembok antrean orderbook (Spot) & ruang kosong') && ltfTxt.includes('14 radar jebakan likuidasi') && ltfTxt.includes('Mikroskop Swing 30m / 1H / 2H'));
    assert.ok(derivTxt.includes('Diagnosa kontrak jangka pendek (Jam berjalan · 1 jam · 4 jam · 6 jam)') && derivTxt.includes('Sebaran funding 9 bursa · Split vs Penularan (Hukum #12)') && derivTxt.includes('Active-Band Max Pain'));
    assert.ok(scalpTxt.includes('7/7'));

    // 4) Live 2-minute browser microstructure overlay test (flips live intra-hour chip to "Jam ini: Long baru masuk")
    const tLive = Date.parse('2026-12-30T15:24:00Z');
    const hStart = Date.parse('2026-12-30T15:00:00Z');
    const makeK = (openMs, o, c, v, tb) => [openMs, String(o), String(Math.max(o, c) + 25), String(Math.min(o, c) - 25), String(c), String(v), openMs + 3599999, '0', 100, String(tb)];
    const spotK = [
      makeK(hStart - 5 * 3600000, 48500, 48600, 800, 410),
      makeK(hStart - 4 * 3600000, 48600, 48700, 800, 415),
      makeK(hStart - 3 * 3600000, 48700, 48800, 800, 420),
      makeK(hStart - 2 * 3600000, 48800, 48900, 800, 410),
      makeK(hStart - 1 * 3600000, 48900, 49050, 900, 470), // last closed 1H
      makeK(hStart, 49050, 49240, 500, 290),               // running 1H bar (nowMs <= closeTime)
    ];
    const perpK = [
      ...spotK.slice(0, 5).map(k => makeK(k[0], +k[1], +k[4], 3000, 1750)),
      makeK(hStart, 49050, 49245, 2200, 1450), // +700 BTC live PerpΔ
    ];
    const oiPts = [
      { t: hStart - 4 * 3600000, oi_btc: 118900 },
      { t: hStart - 3 * 3600000, oi_btc: 118700 },
      { t: hStart - 2 * 3600000, oi_btc: 118500 },
      { t: hStart - 1 * 3600000, oi_btc: 118400 },
      { t: hStart, oi_btc: 118100 }, // closed 1H dropped -300 BTC (SHORT_COVERING), then live OI jumps to 118650 (+550 BTC = NEW_LONGS_ENTERING)
    ];
    // Attach HTX elite snapshot onto radarsObj to verify server+browser 6-venue merge
    const htxVenue = radarsObj.positioning_ls.venues.find(v => v.id === 'htx');
    if (htxVenue) {
      htxVenue.origin = 'snapshot';
      htxVenue.whale_pos_ls = 0.87;
      htxVenue.whale_pos_long_pct = 46.5;
      htxVenue.whale_acc_ls = 5.13;
      htxVenue.whale_hedged_pct = 51;
      htxVenue.stance = 'WHALE_NET_SHORT';
    }

    const liveParsed = parseLiveMicroPayload({
      nowMs: tLive,
      cbPx: 49190,
      refSpotPx: 49240,
      spotKlines1h: spotK,
      perpKlines1h: perpK,
      perpDeltaSource: 'Binance',
      oiPoints: oiPts,
      oiLiveBtc: 118650,
      oiSource: 'Binance',
      hlOiBtc: 54120,
      hlBasisUsd: -14.2,
      hlPremBps: -2.9,
      okxNextFundingPct: 0.0085,
      binBook: { bids: [['48900', '210'], ['47400', '340']], asks: [['49600', '260'], ['51200', '410']] },
      lsVenues: {
        binance: { origin: 'live', retail_ls: 1.85, whale_pos_ls: 1.92, whale_acc_ls: 2.02 },
        bybit: { origin: 'live', retail_ls: 1.98 },
        bitget: { origin: 'live', retail_ls: 2.31 },
        gate: { origin: 'live', retail_ls: 1.29, whale_pos_ls: 1.15, whale_acc_ls: 0.52 },
      },
    });
    assert.ok(liveParsed, 'live micro payload parsed');
    assert.equal(liveParsed.intraday_flow.oi_regime_1h, 'SHORT_COVERING');
    assert.equal(liveParsed.intraday_flow.oi_regime_live_1h, 'NEW_LONGS_ENTERING');
    assert.equal(liveParsed.intraday_flow.oi_live_1h_chg_btc, 550);
    assert.equal(liveParsed.intraday_flow.perp_delta_live_1h_btc, 700);
    assert.ok(liveParsed.cb.prem_bps < -8 && liveParsed.orderbook_walls.bid_top6_total_btc >= 500);

    const prevMicroLive = state.microLive;
    try {
      state.microLive = liveParsed;
      assert.equal(radarsModel().origin, 'live');
      assert.equal(radarsModel().data.intraday_flow.oi_regime_live_1h, 'NEW_LONGS_ENTERING');
      assert.equal(radarsModel().data.intraday_flow.okx_oi_6h_chg_pct, radarsObj.intraday_flow.okx_oi_6h_chg_pct, 'snapshot fields preserved');
      const mergedPos = radarsModel().data.positioning_ls;
      assert.equal(mergedPos.retail_count, 5, '5 bursa ritel (Binance, OKX, Bybit, Bitget, Gate) tergabung');
      assert.equal(mergedPos.whale_pos_count, 4, '4 bursa posisi paus (Binance, OKX, Gate, HTX) tergabung');
      assert.ok(mergedPos.whale_short_venues.includes('OKX') && mergedPos.whale_short_venues.includes('HTX'));
      const ringkasLiveTxt = flattenText(viewRingkasan());
      const ltfLiveTxt = flattenText(viewLtf());
      const derivLiveTxt = flattenText(viewDerivatif(() => {}));
      for (const txt of [ringkasLiveTxt, ltfLiveTxt, derivLiveTxt]) {
        assert.ok(txt.includes('Jam ini: Long baru masuk'), 'chip langsung berubah ke Jam ini: Long baru masuk');
        assert.ok(!/\bundefined\b|\bNaN\b/.test(txt));
      }
      assert.ok(derivLiveTxt.includes('Adu Posisi Ritel (Semua Akun) vs Paus / Whale (Ukuran Posisi) · 6 Bursa'));
      assert.ok(ringkasLiveTxt.includes('7. Adu posisi Ritel (Akun) vs Paus / Whale (Ukuran Posisi · 6 bursa)'));
      assert.ok(ltfLiveTxt.includes('Ritel vs Paus / Whale (6 bursa)'));
    } finally {
      state.microLive = prevMicroLive;
    }
  } finally {
    globalThis.Node = prevGlobals.Node;
    globalThis.document = prevGlobals.document;
    globalThis.ResizeObserver = prevGlobals.ResizeObserver;
    state.snap = prevSnap;
    state.ticker = prevTicker;
    state.engine = prevEngine;
  }
});

test('Pelajaran #16 Syarat #4: evaluateRetailShortCapitulation — Babak 1 masih nambah short vs Babak 2 short kapok multi-bursa', () => {
  const baseTs = Date.parse('2026-12-30T00:00:00Z');
  const bars = [];
  for (let k = 0; k < 40; k++) {
    const px = k < 28 ? 48250 : k < 34 ? 48250 + (k - 27) * 560 : 51300;
    const hi = k === 33 ? 51692 : px + 80;
    const lo = k === 35 ? 50672 : px - 80;
    bars.push({ t: baseTs + k * 3600000, o: px, h: hi, l: lo, c: px, delta: k >= 36 ? -120 : 60 });
  }
  const mkSeries = (pre, bottom, tail3) => {
    const arr = [];
    for (let k = 0; k < 40; k++) {
      let ls = pre;
      if (k >= 29 && k <= 36) ls = pre - ((pre - bottom) * (k - 28)) / 8;
      else if (k === 37) ls = tail3[0];
      else if (k === 38) ls = tail3[1];
      else if (k === 39) ls = tail3[2];
      arr.push({ t: baseTs + k * 3600000, ls: +ls.toFixed(3) });
    }
    return arr;
  };

  // Case 1: Babak 1 (Dec 31 12:00 WIB live clone — retail still adding shorts across OKX & Gate)
  const stillShort = evaluateRetailShortCapitulation({
    live_spot_usd: 51285,
    cb_prem_bps: -11.4,
    bin_1h_bars: bars,
    retail_ls_1h_histories: {
      okx: mkSeries(1.92, 1.50, [1.50, 1.48, 1.47]),
      gate: mkSeries(1.32, 1.02, [1.02, 1.01, 1.003]),
    },
  });
  assert.equal(stillShort.stage, 'RETAIL_STILL_ADDING_SHORTS');
  assert.equal(stillShort.capitulated, false);
  assert.equal(stillShort.shorted_venue_count, 2);

  // Case 2: 1-hour tiny wiggle (+2.4%) must NOT false-fire capitulation
  const tinyWiggle = evaluateRetailShortCapitulation({
    live_spot_usd: 51310,
    cb_prem_bps: -10.8,
    bin_1h_bars: bars,
    retail_ls_1h_histories: {
      okx: mkSeries(1.92, 1.47, [1.47, 1.48, 1.50]),
      gate: mkSeries(1.32, 1.003, [1.003, 1.01, 1.025]),
    },
  });
  assert.equal(tinyWiggle.stage, 'RETAIL_STILL_ADDING_SHORTS');
  assert.equal(tinyWiggle.capitulated, false);

  // Case 3: Babak 2 Confirmed — both OKX & Gate rebounded >= +6.5% over >= 2 consecutive rising hours
  const kapok = evaluateRetailShortCapitulation({
    live_spot_usd: 51420,
    cb_prem_bps: -10.5,
    bin_1h_bars: bars,
    retail_ls_1h_histories: {
      okx: mkSeries(1.92, 1.47, [1.51, 1.55, 1.60]),
      gate: mkSeries(1.32, 1.003, [1.03, 1.06, 1.09]),
    },
  });
  assert.equal(kapok.stage, 'RETAIL_SHORTS_CAPITULATED');
  assert.equal(kapok.capitulated, true);
  assert.equal(kapok.capitulated_venue_count, 2);
  assert.equal(kapok.syarat5_spot_dump_ready, false, 'neck $50,672 not yet broken');
  assert.ok(kapok.venue_summary.includes('OKX') && kapok.venue_summary.includes('Gate'));
});

test('LTF Alert v1.26.0 (Trigger #27): evaluateBearRangeHighPurge — Pelajaran #15 Range-High Purge + Pelajaran #16 SpotΔ < 0, Babak-1 Shorter Shield, & Pelajaran #14 True Bottom Shield', () => {
  // Build 260 x 4H bars (~43 days):
  // - Bars 0..80: pre-crash $58,000 -> crash floor $40,860 at bar 120 (~23 days ago, -29.5% crash >= 15%)
  // - Bars 126..253: unbroken post-crash range inside $42,500 .. $51,100 (`rangeHi = 51100`, width +25.06%)
  // - Bars 257..259: sweep to $51,692 (+1.16% above rangeHi), bar 259 closes 4H RED ($51,580 -> $51,020) on a 4H boundary!
  const end4hOpen = Date.UTC(2026, 11, 31, 4, 0, 0); // closes at 08:00Z (4H boundary)
  const bars4h = [];
  for (let i = 0; i < 260; i++) {
    const t = end4hOpen - (259 - i) * H4;
    let o = 47500, h = 48200, l = 46800, c = 47400, delta = -40;
    if (i < 80) {
      o = 57500; h = 58200; l = 56800; c = 57400;
    } else if (i >= 80 && i < 120) {
      const p = 57400 - ((57400 - 41500) * (i - 80)) / 40;
      o = p + 300; h = p + 500; l = p - 400; c = p;
    } else if (i === 120) {
      o = 41600; h = 42100; l = 40860; c = 41400;
    } else if (i === 144) {
      // Dec 9 relief ceiling $51,100
      o = 49600; h = 51100; l = 49200; c = 50400;
    } else if (i > 120 && i < 258) {
      o = 47200; h = 48900; l = 44200; c = 47300;
    } else if (i === 258) {
      o = 50600; h = 51692; l = 50500; c = 51520; delta = 180;
    } else if (i === 259) {
      o = 51520; h = 51640; l = 50940; c = 51020; delta = -640;
    }
    bars4h.push({ t, o, h, l, c, v: 2400, delta });
  }

  const base1hClose = end4hOpen + 3 * 3600000; // last closed 1H bar open=07:00Z -> closes at 08:00Z (4H boundary!)
  const bars1h = Array.from({ length: 40 }, (_, k) => {
    const px = k < 30 ? 48400 : 51100;
    return { t: base1hClose - (39 - k) * 3600000, o: px + 60, h: k === 36 ? 51692 : px + 140, l: px - 120, c: px, delta: k === 39 ? -220 : 40 };
  });
  const mkLsSeries = (pre, bottom, tail3) => Array.from({ length: 40 }, (_, k) => {
    let ls = pre;
    if (k >= 29 && k <= 36) ls = pre - ((pre - bottom) * (k - 28)) / 8;
    else if (k === 37) ls = tail3[0];
    else if (k === 38) ls = tail3[1];
    else if (k === 39) ls = tail3[2];
    return { t: bars1h[k].t, ls: +ls.toFixed(3) };
  });

  // 1) A+ Confirmed Range-High Purge: 4H Red Close + 4H SpotΔ = -640 BTC + CB = -9.6 bps + Babak-2 Shorter Kapok
  const confirmed = evaluateBearRangeHighPurge({
    is_bear_regime: true,
    live_spot_usd: 51020,
    cb_prem_bps: -9.6,
    cb_prem_closed_1h_bps: -9.6,
    okx_ls_1h: 1.62,
    okx_funding_8h_pct: 0.0085,
    hl_funding_8h_pct: 0.01,
    bitget_funding_8h_pct: 0.009,
    bin_4h_bars: bars4h,
    bin_1h_bars: bars1h,
    bin_closed_1h_bar: bars1h[39],
    retail_ls_1h_histories: {
      okx: mkLsSeries(1.92, 1.47, [1.51, 1.56, 1.62]),
      gate: mkLsSeries(1.32, 1.00, [1.03, 1.06, 1.10]),
    },
  });
  assert.equal(confirmed.active, true);
  assert.equal(confirmed.triggered, true);
  assert.equal(confirmed.tier, 'CONFIRMED_PURGE_A_PLUS_US_SELL');
  assert.equal(confirmed.crash_low_usd, 40860);
  assert.equal(confirmed.range_high_usd, 51100);
  assert.equal(confirmed.sweep_high_usd, 51692);
  assert.equal(confirmed.stop_loss_usd, Math.round(51692 * 1.032));
  assert.equal(confirmed.lapis1_fib050_usd, Math.round(51692 - 0.50 * (51692 - 40860)));
  assert.equal(confirmed.lapis1_fib0618_usd, Math.round(51692 - 0.618 * (51692 - 40860)));
  assert.equal(confirmed.lapis2_crash_low_usd, 40860);

  const tgLines = formatLiquidityMicroRadarLines(null, null, null, null, null, null, null, null, null, confirmed, null).join('\n');
  assert.ok(tgLines.includes('Lapis 1') && tgLines.includes('Lapis 2 Domino') && tgLines.includes('PF 4,03'), 'Telegram Peta Target 2-Lapis ikut tercetak');

  // 2) Falsification Guard (Pelajaran #16 Syarat #5): SpotΔ >= 0 (historical PF 0.85 loser subset) MUST NOT trigger!
  const bars4hSpotPositive = bars4h.map((b, idx) => (idx === 259 ? { ...b, delta: 310 } : b));
  const blockedSpotPos = evaluateBearRangeHighPurge({
    is_bear_regime: true,
    live_spot_usd: 51020,
    cb_prem_bps: -9.6,
    okx_ls_1h: 1.62,
    okx_funding_8h_pct: 0.0085,
    hl_funding_8h_pct: 0.01,
    bin_4h_bars: bars4hSpotPositive,
    bin_1h_bars: bars1h,
    bin_closed_1h_bar: bars1h[39],
  });
  assert.equal(blockedSpotPos.triggered, false, '4H SpotΔ >= 0 wajib diblokir');

  // 3) Babak-1 Shorter Shield (Pelajaran #16 Syarat #4): Retail still adding shorts MUST hold fire!
  const blockedBabak1 = evaluateBearRangeHighPurge({
    is_bear_regime: true,
    live_spot_usd: 51020,
    cb_prem_bps: -9.6,
    okx_ls_1h: 1.46,
    okx_funding_8h_pct: 0.004,
    hl_funding_8h_pct: 0.01,
    bin_4h_bars: bars4h,
    bin_1h_bars: bars1h,
    bin_closed_1h_bar: bars1h[39],
    retail_ls_1h_histories: {
      okx: mkLsSeries(1.92, 1.48, [1.48, 1.47, 1.46]),
      gate: mkLsSeries(1.32, 1.01, [1.01, 1.005, 1.00]),
    },
  });
  assert.equal(blockedBabak1.triggered, false);
  assert.equal(blockedBabak1.tier, 'BLOCKED_BABAK1_RETAIL_SHORTING');

  // 4) True Cycle Bottom Shield (Pelajaran #14): Retail capitulated <= 1.18 + US Coinbase sustaining green MUST block short!
  const blockedTrueBottom = evaluateBearRangeHighPurge({
    is_bear_regime: true,
    live_spot_usd: 51020,
    cb_prem_bps: 2.5,
    cb_prem_closed_1h_bps: 2.5,
    cb_prem_min72h_bps: -0.8,
    okx_ls_1h: 1.08,
    okx_funding_8h_pct: 0.005,
    hl_funding_8h_pct: 0.008,
    bin_4h_bars: bars4h,
    bin_1h_bars: bars1h,
    bin_closed_1h_bar: bars1h[39],
  });
  assert.equal(blockedTrueBottom.triggered, false);
  assert.equal(blockedTrueBottom.tier, 'BLOCKED_TRUE_CYCLE_BOTTOM');
});

test('LTF Alert v1.27.0 (Trigger #28): evaluateFailedBreakdownSqueeze (Hukum #17 Bear-Trap + 87.5% Chain-Sweep) & W2 Double-Bottom Perp/Spot Spring', () => {
  const t0 = Date.parse('2026-12-01T00:00:00Z');
  const bars4h = [];
  // Build Dec 2026 post-crash Bear range: crash floor $40,833 -> 25D Range High $51,100 -> 7D Peak 1 $50,705 (+0.78% gap!) -> 4H support shelf $48,008 -> shallow break $47,849 -> trapLow $47,703 -> Spot-absorbed reclaim $48,623!
  for (let i = 0; i < 160; i++) {
    let o = 48600, h = 49100, l = 48200, c = 48500, delta = 40;
    if (i === 20) { o = 44000; h = 44500; l = 40833; c = 42000; delta = -800; } // 25D crash floor
    else if (i === 44) { o = 49800; h = 51100; l = 49200; c = 50400; delta = 350; } // 25D Range High ($51,100)
    else if (i >= 45 && i < 116) { o = 46800; h = 47500; l = 46200; c = 47000; }
    else if (i >= 116 && i < 136) { o = 49100; h = 49700; l = 48800; c = 49300; }
    else if (i === 136) { o = 49800; h = 50705; l = 49500; c = 50340; delta = 290; } // 7D Peak 1 ($50,705 -> 25D High is +0.78% higher!)
    else if (i >= 137 && i <= 155) { o = 48400; h = 48950; l = 47920; c = 48008 + ((i % 3) * 120); delta = -80; } // multi-day 4H shelf at $48,008
    else if (i === 156) { o = 48277; h = 48362; l = 47736; c = 47849; delta = -131; } // shallow break below $48,008 / 4H ST
    else if (i === 157) { o = 47849; h = 48278; l = 47830; c = 48075; delta = -90; }
    else if (i === 158) { o = 48075; h = 48452; l = 47865; c = 47896; delta = 160; }
    else if (i === 159) { o = 47896; h = 48880; l = 47703; c = 48623; delta = 168; } // Spot-absorbed 4H reclaim > broken shelf & > 4H EMA20!
    bars4h.push({ t: t0 + i * 4 * 3600000, o, h, l, c, v: 2500, delta });
  }
  const boundary1h = { t: bars4h[159].t + 3 * 3600000, o: 48550, h: 48880, l: 48468, c: 48623, delta: 89 };

  // 1) Confirmed Bear-Trap + High-Probability Chain-Sweep even while US Coinbase is -11.4 bps (Dec 30, 2026 replay!)
  const confirmed = evaluateFailedBreakdownSqueeze({
    is_bear_regime: true,
    live_spot_usd: 48623,
    cb_prem_bps: -11.4,
    cb_prem_closed_1h_bps: -11.4,
    okx_funding_8h_pct: 0.0007,
    hl_funding_8h_pct: 0.0015,
    bin_4h_bars: bars4h,
    bin_closed_1h_bar: boundary1h,
  });
  assert.equal(confirmed.active, true);
  assert.equal(confirmed.triggered, true);
  assert.equal(confirmed.tier, 'CONFIRMED_BEAR_TRAP_CHAIN_SWEEP');
  assert.equal(confirmed.offshore_led_despite_us_discount, true);
  assert.equal(confirmed.chain_sweep_high_prob, true);
  assert.equal(confirmed.lapis1_peak1_usd, 50705);
  assert.equal(confirmed.lapis2_range_high_25d_usd, 51100);
  assert.ok(confirmed.stop_loss_usd < 47703);

  // 2) Falsification Control: Reclaim WITHOUT Spot buying (4H SpotΔ <= 0 -> PF 0.91) MUST be blocked!
  const hollowBars = bars4h.map((b, idx) => (idx === 159 ? { ...b, delta: -145 } : b));
  const blockedHollow = evaluateFailedBreakdownSqueeze({
    is_bear_regime: true,
    live_spot_usd: 48623,
    cb_prem_bps: -11.4,
    okx_funding_8h_pct: 0.0007,
    bin_4h_bars: hollowBars,
    bin_closed_1h_bar: boundary1h,
  });
  assert.equal(blockedHollow.triggered, false);
  assert.equal(blockedHollow.tier, 'BLOCKED_HOLLOW_RECLAIM_NO_SPOT');

  // 3) Persistence: 2 bars later (pullback to $48,417 still > broken support & SL, before $51.1k swept) stays ACTIVE_BEAR_TRAP_SQUEEZE_IN_PLAY!
  const persistedBars = [
    ...bars4h,
    { t: bars4h[159].t + 4 * 3600000, o: 48623, h: 49250, l: 48540, c: 48892, v: 2100, delta: 213 },
    { t: bars4h[159].t + 8 * 3600000, o: 48892, h: 48963, l: 48198, c: 48417, v: 1900, delta: -180 },
  ];
  const inPlay = evaluateFailedBreakdownSqueeze({
    is_bear_regime: true,
    live_spot_usd: 48417,
    cb_prem_bps: -13.3,
    okx_funding_8h_pct: 0.0035,
    bin_4h_bars: persistedBars,
  });
  assert.equal(inPlay.active, true);
  assert.equal(inPlay.triggered, false);
  assert.equal(inPlay.tier, 'ACTIVE_BEAR_TRAP_SQUEEZE_IN_PLAY');

  // 4) 1H W2 Sweep Path C: Protected Double-Bottom Perp-Sell Spot-Absorbed Spring (Dec 30 04:00 $47,703 > Dec 28 $47,676, SpotΔ +103 vs PerpΔ -1044)
  const h0 = Date.parse('2026-12-23T00:00:00Z');
  const bars1h = [];
  for (let i = 0; i < 180; i++) {
    let o = 48600, h = 49000, l = 48300, c = 48500, delta = 15;
    if (i === 12) { o = 47200; h = 47400; l = 46133; c = 46678; delta = -500; } // Major floor >6% bounce
    else if (i === 60) { o = 49800; h = 50705; l = 49500; c = 50343; delta = 290; } // +9.9% bounce
    else if (i === 130) { o = 48345; h = 48500; l = 47676; c = 48008; delta = -313; } // 4-day sub-low ($47,676)
    else if (i === 166) { o = 47967; h = 47981; l = 47736; c = 47849; delta = 13; } // 13h recent sub-low ($47,736, +0.13% above $47,676)
    else if (i >= 167 && i <= 178) { o = 48050; h = 48350; l = 47865; c = 48100; delta = 20; }
    else if (i === 179) { o = 47896; h = 48108; l = 47703; c = 47929; delta = 103; } // Sweeps $47,736 while defending $47,676 w/ SpotΔ +103 vs PerpΔ -1044!
    bars1h.push({ t: h0 + i * 3600000, o, h, l, c, delta });
  }
  const perpMap = new Map([[bars1h[179].t, { oi_btc: 119596, perp_delta_btc: -1044 }]]);
  const w2Spring = evaluateIntraRangeW2Sweep({
    bin_1h_bars: bars1h,
    perp_oi_1h_map: perpMap,
    okx_funding_8h_pct: 0.0007,
    hl_funding_8h_pct: 0.001,
    bitget_funding_8h_pct: 0.0005,
  });
  assert.equal(w2Spring.triggered, true);
  assert.equal(w2Spring.path, 'DOUBLE_BOTTOM_PERP_SPOT_SPRING');
  assert.equal(w2Spring.entry_usd, 47929);
});

test('LTF Alert v1.28.0 (Triggers #29–#31): evaluateSwingMicroscope — Pelajaran #18 2H Sniper Long, 1H Early Bear-Trap, Intra-4H ST Anti-Noise Shield, & Bear 30m/1H Orderflow Shock Exit', () => {
  // 1) Module 1: 2H Sniper Macro Swing Long (Trigger #29) + Coinbase Dumping & Bear No-Man's-Land Guards
  const t0 = Date.UTC(2026, 10, 1, 0, 0, 0);
  const bull4h = [];
  for (let i = 0; i < 140; i++) {
    let o = 61200, h = 62000, l = 60800, c = 61400, delta = 40;
    if (i >= 106 && i <= 134) {
      const p = 61400 - ((61400 - 54600) * (i - 105)) / 29;
      o = p + 180; h = p + 320; l = p - 240; c = p; delta = -80;
    } else if (i === 135) {
      o = 54600; h = 54700; l = 53200; c = 53400; delta = -2600; // 21D -14.19% drawdown + 5D capitulation
    } else if (i >= 136) {
      o = 54100; h = 54850; l = 53850; c = 54500; delta = 90;
    }
    bull4h.push({ t: t0 + i * H4, o, h, l, c, v: 2600, delta });
  }
  const end1hOpen = bull4h[139].t + 3 * 3600000; // closes on exact 2H/4H boundary
  const sniper1h = [];
  for (let k = 0; k < 36; k++) {
    let o = 54200, h = 54500, l = 53950, c = 54150, v = 1200, delta = 30;
    if (k === 30 || k === 31) { o = 54050; h = 54300; l = 53820; c = 54100; delta = 25; }
    else if (k === 32 || k === 33) { o = 54100; h = 54400; l = 53960; c = 54250; delta = 60; }
    else if (k === 34) { o = 54250; h = 54600; l = 54180; c = 54550; v = 1500; delta = 140; }
    else if (k === 35) { o = 54550; h = 55050; l = 54480; c = 54950; v = 1700; delta = 220; }
    sniper1h.push({ t: end1hOpen - (35 - k) * 3600000, o, h, l, c, v, delta });
  }

  const sniperOk = evaluateSwingMicroscope({
    is_bull_regime: true,
    live_spot_usd: 54950,
    cb_prem_bps: 2.4,
    okx_funding_8h_pct: -0.0025,
    hl_funding_8h_pct: -0.0022,
    bitget_funding_8h_pct: -0.0021,
    bin_4h_bars: bull4h,
    bin_1h_bars: sniper1h,
  });
  assert.equal(sniperOk.sniper_macro_long.triggered, true);
  assert.equal(sniperOk.sniper_macro_long.tier, 'CONFIRMED_2H_SNIPER_SWING_LONG');
  assert.equal(sniperOk.sniper_macro_long.trigger_tf, '2H');
  assert.equal(sniperOk.sniper_macro_long.lapis2_usd, 62000);

  const sniperBlockedCb = evaluateSwingMicroscope({
    is_bull_regime: true,
    live_spot_usd: 54950,
    cb_prem_bps: -12.0,
    cb_prem_improve72h_bps: 0,
    okx_funding_8h_pct: -0.0025,
    bin_4h_bars: bull4h,
    bin_1h_bars: sniper1h,
  });
  assert.equal(sniperBlockedCb.sniper_macro_long.triggered, false);
  assert.equal(sniperBlockedCb.sniper_macro_long.tier, 'BLOCKED_US_COINBASE_DUMPING');

  const sniperBlockedNoMansLand = evaluateSwingMicroscope({
    is_bull_regime: false,
    is_bear_elastic: false,
    ema200d_usd: 62000, // 54950 > 0.82 * 62000 = 50840 -> Bear No-Man's-Land
    live_spot_usd: 54950,
    cb_prem_bps: 2.4,
    okx_funding_8h_pct: -0.0025,
    bin_4h_bars: bull4h,
    bin_1h_bars: sniper1h,
  });
  assert.equal(sniperBlockedNoMansLand.sniper_macro_long.triggered, false);
  assert.equal(sniperBlockedNoMansLand.sniper_macro_long.tier, 'BLOCKED_BEAR_NO_MANS_LAND');

  // 2) Module 2: 1H Early Bear-Trap Reclaim (+1–3h ahead of 4H Close, Trigger #30) + Hollow Spot Guard
  const bt0 = Date.parse('2026-12-01T00:00:00Z');
  const bt4h = [];
  for (let i = 0; i < 159; i++) {
    let o = 48600, h = 49100, l = 48200, c = 48500, delta = 40;
    if (i === 20) { o = 44000; h = 44500; l = 40833; c = 42000; delta = -800; }
    else if (i === 44) { o = 49800; h = 51100; l = 49200; c = 50400; delta = 350; }
    else if (i >= 45 && i < 116) { o = 46800; h = 47500; l = 46200; c = 47000; }
    else if (i >= 116 && i < 136) { o = 49100; h = 49700; l = 48800; c = 49300; }
    else if (i === 136) { o = 49800; h = 50705; l = 49500; c = 50340; delta = 290; }
    else if (i >= 137 && i <= 155) { o = 48400; h = 48950; l = 47920; c = 48008 + ((i % 3) * 120); delta = -80; }
    else if (i === 156) { o = 48277; h = 48362; l = 47736; c = 47849; delta = -131; } // shallow break < $48,008
    else if (i === 157) { o = 47849; h = 48278; l = 47830; c = 48075; delta = -90; }
    else if (i === 158) { o = 48075; h = 48452; l = 47865; c = 47896; delta = 160; }  // 4H has NOT reclaimed yet
    bt4h.push({ t: bt0 + i * H4, o, h, l, c, v: 2500, delta });
  }
  const last4Close = bt4h[158].t + H4;
  // Last 1H closes +2h into the new 4H candle (intra-4H, NOT on a 4H boundary!)
  const bt1h = Array.from({ length: 8 }, (_, k) => {
    const t = last4Close - (6 - k) * 3600000;
    if (k === 7) return { t, o: 48280, h: 48750, l: 48240, c: 48690, v: 1800, delta: 145 };
    return { t, o: 47950, h: 48250, l: 47703, c: 48120, v: 1100, delta: 40 };
  });

  const earlyBtOk = evaluateSwingMicroscope({
    is_bear_regime: true,
    live_spot_usd: 48690,
    cb_prem_bps: -10.5,
    okx_funding_8h_pct: 0.001,
    bin_4h_bars: bt4h,
    bin_1h_bars: bt1h,
  });
  assert.equal(earlyBtOk.early_1h_bear_trap.triggered, true);
  assert.equal(earlyBtOk.early_1h_bear_trap.tier, 'CONFIRMED_EARLY_1H_BEAR_TRAP');
  assert.equal(earlyBtOk.early_1h_bear_trap.lapis1_peak1_usd, 50705);
  assert.equal(earlyBtOk.early_1h_bear_trap.lapis2_range_high_25d_usd, 51100);

  const earlyBtHollow = evaluateSwingMicroscope({
    is_bear_regime: true,
    live_spot_usd: 48690,
    cb_prem_bps: -10.5,
    okx_funding_8h_pct: 0.001,
    bin_4h_bars: bt4h,
    bin_1h_bars: bt1h.map((b, idx) => (idx >= 4 ? { ...b, delta: -110 } : b)),
  });
  assert.equal(earlyBtHollow.early_1h_bear_trap.triggered, false);
  assert.equal(earlyBtHollow.early_1h_bear_trap.tier, 'BLOCKED_HOLLOW_1H_NO_SPOT');

  // 3) Module 3: Intra-4H Supertrend Pierce Anti-Fakeout Shield (Mitos #18 — 36.2% cancel / 15m Short OOS PF 0.79)
  const stShield = evaluateSwingMicroscope(
    {
      is_bear_regime: true,
      live_spot_usd: 48290,
      bin_4h_bars: bt4h,
      bin_1h_bars: bt1h.map(b => ({ ...b, c: 48310, l: 48220 })),
    },
    { htf_4h_anchor: { supertrend_dir: 'UP', supertrend_line_usd: 48455 } }
  );
  assert.equal(stShield.intra_4h_st_shield.active, true);
  assert.equal(stShield.intra_4h_st_shield.tier, 'INTRA_4H_ST_PIERCE_WAIT_4H_CLOSE');
  assert.equal(stShield.intra_4h_st_shield.st4_line_usd, 48455);

  // 4) Module 4: Bear-Regime 30m/1H Orderflow Shock Early Danger Exit (Trigger #31) + Bull Regime OFF Guard
  const d0 = Date.UTC(2026, 11, 15, 0, 0, 0);
  const bearRally4h = Array.from({ length: 96 }, (_, j) => {
    let o = 48500, h = 49200, l = 47800, c = 48600;
    if (j === 60) { o = 46500; h = 46800; l = 45800; c = 46200; } // lo7 = $45,800
    else if (j === 92) { o = 50800; h = 51692; l = 50600; c = 51400; } // hi7 = $51,692 (+12.86% rally)
    else if (j >= 93) { o = 51100; h = 51300; l = 50600; c = 50900; }
    return { t: d0 + j * H4, o, h, l, c, v: 2200, delta: 30 };
  });
  const end30Open = bearRally4h[95].t + H4 - 1800000;
  const shock30m = Array.from({ length: 60 }, (_, k) => {
    const t = end30Open - (59 - k) * 1800000;
    if (k === 59) return { t, o: 51050, h: 51080, l: 50150, c: 50250, v: 1350, delta: -720 }; // <= -2.0σ Spot dump + >= 1.8x Vol + < EMA20
    return { t, o: 51000, h: 51150, l: 50900, c: 51050, v: 400, delta: 15 + (k % 3) * 5 };
  });

  const bearExitLong = evaluateSwingMicroscope({
    is_bear_regime: true,
    live_spot_usd: 50250,
    cb_prem_bps: -9.8,
    bin_4h_bars: bearRally4h,
    bin_1h_bars: bt1h.slice(-6).map((b, idx) => ({ ...b, t: bearRally4h[95].t - (5 - idx) * 3600000, o: 51000, h: 51200, l: 50200, c: 50400, v: 800, delta: -40 })),
    bin_30m_bars: shock30m,
  });
  assert.equal(bearExitLong.bear_early_exit_alarm.triggered, true);
  assert.equal(bearExitLong.bear_early_exit_alarm.tier, 'DANGER_EXIT_BEAR_SWING_LONG');
  assert.equal(bearExitLong.bear_early_exit_alarm.trigger_tf, '30m');

  const tgMicro = formatLiquidityMicroRadarLines(null, null, null, null, null, null, null, null, null, null, null, null, bearExitLong).join('\n');
  assert.ok(tgMicro.includes('Alarm Mikroskop Swing 30m') && tgMicro.includes('Lapis 1'), 'Telegram Alarm Mikroskop Swing 2-Lapis tercetak');

  const bullHold4h = evaluateSwingMicroscope({
    is_bull_regime: true,
    live_spot_usd: 50250,
    cb_prem_bps: -9.8,
    bin_4h_bars: bearRally4h,
    bin_30m_bars: shock30m,
  });
  assert.equal(bullHold4h.bear_early_exit_alarm.triggered, false);
  assert.equal(bullHold4h.bear_early_exit_alarm.tier, 'BULL_REGIME_HOLD_4H_ST');

  // Symmetric Bear Short Profit Protection (1H Institutional Spot Climax Buy + Coinbase Green)
  const bearDrop4h = Array.from({ length: 96 }, (_, j) => {
    let o = 48500, h = 49200, l = 47800, c = 48600;
    if (j === 62) { o = 50800; h = 51692; l = 50600; c = 51400; } // hi7 = $51,692
    else if (j === 93) { o = 46500; h = 46800; l = 45800; c = 46200; } // lo7 = $45,800 (-11.4% drop)
    else if (j >= 94) { o = 46400; h = 46850; l = 46200; c = 46600; }
    return { t: d0 + j * H4, o, h, l, c, v: 2200, delta: -30 };
  });
  const buyShock1h = Array.from({ length: 40 }, (_, k) => {
    const t = bearDrop4h[95].t + 2 * 3600000 - (39 - k) * 3600000;
    if (k === 39) return { t, o: 46600, h: 47600, l: 46550, c: 47500, v: 2600, delta: 920 };
    return { t, o: 46650, h: 46800, l: 46450, c: 46600, v: 800, delta: -15 + (k % 3) * 5 };
  });
  const bearExitShort = evaluateSwingMicroscope({
    is_bear_regime: true,
    live_spot_usd: 47500,
    cb_prem_bps: 3.4,
    bin_4h_bars: bearDrop4h,
    bin_1h_bars: buyShock1h,
  });
  assert.equal(bearExitShort.bear_early_exit_alarm.triggered, true);
  assert.equal(bearExitShort.bear_early_exit_alarm.tier, 'DANGER_EXIT_BEAR_SWING_SHORT');
  assert.equal(bearExitShort.bear_early_exit_alarm.protect_side, 'PROTECT_SWING_SHORT');
  assert.equal(bearExitShort.bear_early_exit_alarm.trigger_tf, '1H');
});

test('LTF Alert v1.29.0 (Trigger #32): evaluateHighBounceRocketRadar — Pelajaran #19 15m/30m High-Bounce Rocket Ignition vs Hollow Dead-Cat Trap-Longs & Mitos #19 Cash-Igniter Guard', () => {
  const t0 = Date.UTC(2026, 11, 20, 0, 0, 0);
  const bear4h = Array.from({ length: 64 }, (_, i) => {
    let o = 50200, h = 50600, l = 49800, c = 50000;
    if (i >= 46 && i <= 60) {
      const p = 50100 - ((50100 - 47600) * (i - 46)) / 14;
      o = p + 180; h = i === 46 ? 50100 : p + 250; l = p - 220; c = p;
    } else if (i >= 61) {
      o = 47600; h = 48450; l = 47200; c = 48100;
    }
    return { t: t0 + i * H4, o, h, l, c, v: 2400, delta: -60 };
  });

  const endMs = bear4h[63].t + H4;
  // Build 48 closed 15m bars (12H) + 24 closed 30m bars (12H): trough at $47,200 (-5.79% from $50,100), bouncing +2.40% to $48,333 > EMA20
  const rocket15m = Array.from({ length: 48 }, (_, k) => {
    const t = endMs - (48 - k) * M15;
    if (k < 24) return { t, o: 47800, h: 47950, l: 47620, c: 47720, v: 300, delta: -15 };
    if (k === 24) return { t, o: 47700, h: 47740, l: 47200, c: 47310, v: 550, delta: -90 }; // 12H low = $47,200
    if (k >= 25 && k <= 35) return { t, o: 47400, h: 47680, l: 47340, c: 47580, v: 310, delta: 8 };
    // Last 12 x 15m bars (3H): strong Spot cash buying (+9.6% of volume) lifting price above EMA20 to $48,333 (+2.40%)
    const step = 47600 + ((48333 - 47600) * (k - 35)) / 12;
    return { t, o: step - 55, h: step + 30, l: step - 70, c: Math.round(step), v: 420, delta: 42 };
  });
  const rocket30m = [];
  for (let i = 0; i < rocket15m.length; i += 2) {
    const a = rocket15m[i], b = rocket15m[i + 1];
    rocket30m.push({ t: a.t, o: a.o, h: Math.max(a.h, b.h), l: Math.min(a.l, b.l), c: b.c, v: a.v + b.v, delta: a.delta + b.delta });
  }

  // 1) Valid High-Bounce Rocket Ignition (Shorters Fuel + 3H Spot >= +6% Vol + Coinbase Green/Recovering + Close > EMA20)
  const rocketOk = evaluateHighBounceRocketRadar({
    is_bear_regime: true,
    live_spot_usd: 48333,
    cb_prem_bps: 1.4,
    cb_prem_improve24h_bps: 4.9,
    deribit_funding_8h_pct: -0.0012,
    okx_funding_8h_pct: 0.0005,
    hl_prem_bps: -3.2,
    bin_4h_bars: bear4h,
    bin_30m_bars: rocket30m,
    bin_15m_bars: rocket15m,
  });
  assert.equal(rocketOk.triggered, true);
  assert.equal(rocketOk.tier, 'HIGH_BOUNCE_ROCKET_IGNITION');
  assert.equal(rocketOk.trigger_tf, '30m');
  assert.equal(rocketOk.short_action, 'PROTECT_SHORT_LOCK_PROFIT_OR_TIGHTEN_SL');
  assert.equal(rocketOk.low_12h_usd, 47200);
  assert.ok(rocketOk.spot_share_3h_pct >= 6.0);
  assert.ok(rocketOk.stop_loss_usd < 47200);
  assert.ok(rocketOk.lapis1_usd > 48333 && rocketOk.lapis2_domino_usd > rocketOk.lapis1_usd);

  // 2) Falsification Control (Mitos #19): Same +2.4% green bounce > EMA20 WITHOUT Spot & Coinbase cash ignition MUST NOT trigger!
  const hollowBounce15m = rocket15m.map((b, k) => (k >= 36 ? { ...b, delta: -6 } : b));
  const hollowBounce30m = rocket30m.map((b, k) => (k >= 18 ? { ...b, delta: -12 } : b));
  const noCashIgniter = evaluateHighBounceRocketRadar({
    is_bear_regime: true,
    live_spot_usd: 48333,
    cb_prem_bps: -8.5,
    cb_prem_improve24h_bps: 0.2,
    deribit_funding_8h_pct: -0.0012,
    bin_4h_bars: bear4h,
    bin_30m_bars: hollowBounce30m,
    bin_15m_bars: hollowBounce15m,
  });
  assert.equal(noCashIgniter.triggered, false);
  assert.equal(noCashIgniter.tier, 'WATCH_BOUNCE_WINDOW_WAIT_CASH_IGNITION');

  // 3) Valid Hollow Dead-Cat Trap-Longs (Bounce +2.86% -> turns RED at +2.01% w/ 3H Spot <= -4% Vol selling + Coinbase <= -3 bps + Positive Funding >= +0.003%)
  const deadCat15m = rocket15m.map((b, k) => {
    if (k >= 36 && k <= 44) return { ...b, h: 48550, c: 48420, o: 48360, v: 400, delta: -28 };
    if (k >= 45) return { ...b, o: 48380, h: 48410, l: 48110, c: 48150, v: 460, delta: -55 };
    return b;
  });
  const deadCat30m = [];
  for (let i = 0; i < deadCat15m.length; i += 2) {
    const a = deadCat15m[i], b = deadCat15m[i + 1];
    deadCat30m.push({ t: a.t, o: a.o, h: Math.max(a.h, b.h), l: Math.min(a.l, b.l), c: b.c, v: a.v + b.v, delta: a.delta + b.delta });
  }
  const deadCatOk = evaluateHighBounceRocketRadar({
    is_bear_regime: true,
    live_spot_usd: 48150,
    cb_prem_bps: -7.4,
    cb_prem_improve24h_bps: -1.1,
    okx_funding_8h_pct: 0.0065,
    binance_funding_8h_pct: 0.0085,
    bin_4h_bars: bear4h,
    bin_30m_bars: deadCat30m,
    bin_15m_bars: deadCat15m,
  });
  assert.equal(deadCatOk.triggered, true);
  assert.equal(deadCatOk.tier, 'HOLLOW_DEAD_CAT_TRAP_LONGS');
  assert.equal(deadCatOk.short_action, 'HOLD_SHORT_DEAD_CAT_CONFIRMED');
  assert.ok(deadCatOk.spot_share_3h_pct <= -4.0);
  assert.ok(deadCatOk.lapis1_usd < 48150 && deadCatOk.lapis2_domino_usd < deadCatOk.lapis1_usd);

  // 4) Bull Regime Guard + Telegram & Dashboard Row #14 2-Lapis rendering
  const bullGuard = evaluateHighBounceRocketRadar({
    is_bull_regime: true,
    live_spot_usd: 48333,
    cb_prem_bps: 1.4,
    deribit_funding_8h_pct: -0.0012,
    bin_4h_bars: bear4h,
    bin_30m_bars: rocket30m,
    bin_15m_bars: rocket15m,
  });
  assert.equal(bullGuard.triggered, false);
  assert.equal(bullGuard.tier, 'INACTIVE');

  const tgRocket = formatLiquidityMicroRadarLines(null, null, null, null, null, null, null, null, null, null, null, null, null, rocketOk).join('\n');
  assert.ok(tgRocket.includes('Alarm Pantulan Tinggi 30m') && tgRocket.includes('Lapis 1') && tgRocket.includes('Lapis 2 Domino'));
  const row14 = buildTrapMatrixRows({ high_bounce_rocket_radar: rocketOk })[13];
  assert.ok(row14.name.includes('14.') && row14.status.includes('ROKET PANTULAN TINGGI AKTIF') && !/undefined|NaN/.test(`${row14.numbers} ${row14.action}`));
});




