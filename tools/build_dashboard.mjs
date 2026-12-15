// ============================================================================
// BTC Terminal — static site builder
// ============================================================================
// Assembles the dashboard into an output folder that GitHub Pages can serve:
//   1. copies the app shell (app/**) and the LTF engine files the browser runs,
//   2. runs both engines read-only, collects public derivatives data, and writes data/snapshot.json.
//
// Read-only by design: it never writes the paper journal, never sends Telegram,
// and never publishes capital amounts (the site is public).
//
// Usage:
//   node tools/build_dashboard.mjs --out=_site
//   node tools/build_dashboard.mjs --out=_site --prev-url=https://<user>.github.io/<repo>/data/snapshot.json
//   node tools/build_dashboard.mjs --out=_site --skip-htf            # LTF only (local testing)
//   node tools/build_dashboard.mjs --out=_site --ltf-local           # LTF from ./data/*.json instead of the network
//
// Flag names deliberately avoid the engines' own CLI flags (--json, --offline, --capital, ...),
// because importing an engine makes it read this process's arguments.
// ============================================================================

import { createHash } from 'node:crypto';
import { cpSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { atr } from '../lib/quant_core.mjs';
import { computeCalibratedProbabilities, evaluateLtfEngine, loadLtfFeeds } from '../btc_ltf_engine.mjs';
import { hourlyCloses, sigma4hBar, sigmaFromHud, stats24h } from '../app/js/ltf_core.js';
import { EXCHANGES } from '../app/js/derivs_core.js';
import { fetchAllCurrent, fetchFundingHistory, fetchOptions } from '../app/js/derivs_fetch.js';

export const SNAPSHOT_SCHEMA = 1;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const JOURNAL = join(ROOT, 'journal_master_v2.csv');
const JOURNAL_ROWS = 30;

const args = Object.fromEntries(
  process.argv.slice(2).filter(a => a.startsWith('--')).map(a => {
    const i = a.indexOf('=');
    return i < 0 ? [a.slice(2), 'true'] : [a.slice(2, i), a.slice(i + 1)];
  })
);

const iso = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';
const errText = e => String(e?.message || e).slice(0, 300);

// ---------- Paper journal (already public in this repo) ----------
function parseCsvLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (const ch of line) {
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export function readJournal(csvPath, maxRows = JOURNAL_ROWS) {
  if (!existsSync(csvPath)) return [];
  const lines = readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const hdr = parseCsvLine(lines[0]);
  const keepText = new Set(['bar_close_utc', 'bear_light', 'invest_regime', 'trade_action', 'sm_phase', 'top_light', 'prepump_light']);
  return lines.slice(1).slice(-maxRows).map(l => {
    const vals = parseCsvLine(l);
    const row = {};
    hdr.forEach((k, i) => {
      const v = vals[i] ?? '';
      if (keepText.has(k)) row[k] = v;
      else if (k === 'signal_change') row[k] = v === 'true';
      else row[k] = v === '' || isNaN(+v) ? null : +v;
    });
    return row;
  });
}

// ---------- Engines ----------
async function buildLtf() {
  const feeds = await loadLtfFeeds({ sym: 'BTC', offline: args['ltf-local'] === 'true' });
  const out = evaluateLtfEngine(feeds);
  const sig = sigma4hBar(feeds, out, { atr, computeCalibratedProbabilities }) || sigmaFromHud(out.calibrated_probability_hud);
  return {
    ltf: { ok: true, fresh: true, error: null, sigma_4h_bar: sig?.sigma ?? null, sigma_exact: !!sig?.exact, data: out },
    price: { source: feeds.src15m, hourly: hourlyCloses(feeds.bars15m), stats_24h: stats24h(feeds.bars15m) },
  };
}

// Removes everything that depends on the account size; percentages stay.
export function publicHtf(out) {
  const { telegram_html, capital_usd, combined_allocation_usd, ...rest } = out;
  const pctOnly = {};
  for (const [k, v] of Object.entries(combined_allocation_usd || {})) if (k.endsWith('_pct')) pctOnly[k] = v;
  return { ...rest, combined_allocation_pct: pctOnly };
}

async function buildHtf() {
  const master = await import('../btc_master_engine.mjs');
  const feeds = await master.fetchAllFeeds({});
  // The engine diffs against the journal to decide what counts as a change. Give it a throwaway
  // copy so the dashboard reports the same flips as Telegram without ever touching the real file.
  const tmp = mkdtempSync(join(tmpdir(), 'btc-dash-'));
  try {
    let logPaper = null;
    if (existsSync(JOURNAL)) { logPaper = join(tmp, 'journal.csv'); copyFileSync(JOURNAL, logPaper); }
    const invest = Number(process.env.INVEST_PCT ?? 50), trade = Number(process.env.TRADE_PCT ?? 50);
    const sum = invest + trade > 0 ? invest + trade : 100;
    const out = master.evaluateMasterEngine(feeds, {
      silent: true,
      logPaper,
      capital: 10000, // placeholder: every dollar amount is dropped by publicHtf()
      investShare: invest / sum,
      tradeShare: trade / sum,
      bearGold: process.env.BEAR_GOLD === 'true',
    });
    return { ok: true, fresh: true, error: null, data: publicHtf(out) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// Funding, open interest, funding history and options from the exchanges' public APIs.
// Exchanges that refuse this machine (Binance futures and Bybit block US servers) are recorded
// as unavailable; the app then reads them from the user's own device.
async function buildDerivs(prev) {
  const ids = EXCHANGES.map(e => e.id);
  const exchanges = await fetchAllCurrent(ids);
  const funding_hist = {};
  await Promise.all(ids.map(async id => {
    try { funding_hist[id] = await fetchFundingHistory(id, 90); }
    catch { if (prev?.funding_hist?.[id]) funding_hist[id] = prev.funding_hist[id]; }
  }));
  let options = null;
  try { options = await fetchOptions(); } catch { options = prev?.options ?? null; }
  if (!ids.some(id => exchanges[id].ok) && !options) throw new Error('semua sumber derivatif gagal');
  return { ok: true, fresh: true, error: null, at_utc: iso(Date.now()), exchanges, funding_hist, options };
}

async function fetchPrev(url) {
  if (!url) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.schema === SNAPSHOT_SCHEMA ? j : null;
  } catch { return null; }
}

// Keeps the last good block on screen (marked not fresh) when a data source is down.
function orPrevious(name, err, prevBlock) {
  console.error(`[dashboard] ${name} failed: ${errText(err)}`);
  if (prevBlock?.data) return { ...prevBlock, fresh: false, error: errText(err) };
  return { ok: false, fresh: false, error: errText(err), data: null };
}

export async function buildSnapshot({ prev = null, skipHtf = false } = {}) {
  const snap = {
    schema: SNAPSHOT_SCHEMA,
    built_at_utc: iso(Date.now()),
    build: { commit: (process.env.GITHUB_SHA || '').slice(0, 7) || null, run_id: process.env.GITHUB_RUN_ID || null },
    htf: null, ltf: null, price: null, derivs: null,
    journal: readJournal(JOURNAL),
  };

  try {
    const r = await buildLtf();
    snap.ltf = r.ltf; snap.price = r.price;
  } catch (e) {
    snap.ltf = orPrevious('LTF engine', e, prev?.ltf);
    snap.price = prev?.price ?? null;
  }

  try { snap.derivs = await buildDerivs(prev?.derivs); }
  catch (e) {
    console.error(`[dashboard] derivatives failed: ${errText(e)}`);
    snap.derivs = prev?.derivs?.exchanges
      ? { ...prev.derivs, fresh: false, error: errText(e) }
      : { ok: false, fresh: false, error: errText(e), at_utc: null, exchanges: {}, funding_hist: {}, options: null };
  }

  if (skipHtf) {
    snap.htf = prev?.htf ?? { ok: false, fresh: false, error: 'HTF dilewati pada build ini', data: null };
  } else {
    try { snap.htf = await buildHtf(); }
    catch (e) { snap.htf = orPrevious('HTF engine', e, prev?.htf); }
  }
  return snap;
}

// ---------- Site assembly ----------
function listFiles(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p, base));
    else out.push(relative(base, p).split('\\').join('/'));
  }
  return out;
}

export function assembleSite(outDir) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(join(ROOT, 'app'), outDir, { recursive: true });
  rmSync(join(outDir, 'package.json'), { force: true }); // only tells Node that app/js is ESM; not part of the site

  // The browser runs these exact files (byte-identical) for the live LTF panel.
  mkdirSync(join(outDir, 'engine', 'lib'), { recursive: true });
  copyFileSync(join(ROOT, 'btc_ltf_engine.mjs'), join(outDir, 'engine', 'btc_ltf_engine.mjs'));
  copyFileSync(join(ROOT, 'lib', 'quant_core.mjs'), join(outDir, 'engine', 'lib', 'quant_core.mjs'));
  writeFileSync(join(outDir, '.nojekyll'), '');

  // Stamp the service worker with the shell's content hash, so phones refresh the cached
  // shell only when the app itself changes — not on every hourly data deploy.
  const shell = listFiles(outDir).filter(f => f !== 'sw.js' && !f.startsWith('data/') && !f.startsWith('.'));
  const hash = createHash('sha256');
  for (const f of shell) { hash.update(f); hash.update(readFileSync(join(outDir, f))); }
  const buildId = hash.digest('hex').slice(0, 12);
  const swPath = join(outDir, 'sw.js');
  const sw = readFileSync(swPath, 'utf8');
  if (!sw.includes('__BUILD_ID__') || !sw.includes('"__PRECACHE__"')) throw new Error('sw.js is missing its build placeholders');
  writeFileSync(swPath, sw.replace('__BUILD_ID__', buildId).replace('"__PRECACHE__"', JSON.stringify(['./', ...shell])));
  return { buildId, files: shell.length };
}

// ---------- CLI ----------
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const outDir = resolve(args.out && args.out !== 'true' ? args.out : '_site');
  const site = assembleSite(outDir);
  const prev = await fetchPrev(args['prev-url'] && args['prev-url'] !== 'true' ? args['prev-url'] : null);
  const snap = await buildSnapshot({ prev, skipHtf: args['skip-htf'] === 'true' });
  mkdirSync(join(outDir, 'data'), { recursive: true });
  const json = JSON.stringify(snap);
  writeFileSync(join(outDir, 'data', 'snapshot.json'), json);

  console.error(`[dashboard] shell ${site.buildId} (${site.files} files) -> ${outDir}`);
  console.error(`[dashboard] LTF ok=${snap.ltf.ok} fresh=${snap.ltf.fresh} sigma_exact=${snap.ltf.sigma_exact ?? 'n/a'} | HTF ok=${snap.htf.ok} fresh=${snap.htf.fresh} | snapshot ${(json.length / 1024).toFixed(1)} KB`);
  const dv = snap.derivs, exOk = Object.entries(dv.exchanges).filter(([, x]) => x.ok).map(([id]) => id);
  console.error(`[dashboard] derivatives fresh=${dv.fresh} exchanges=${exOk.join(',') || 'none'} funding_hist=${Object.keys(dv.funding_hist).join(',') || 'none'} options=${dv.options ? dv.options.expiries.length + ' expiries' : 'none'}`);
  // A build with no usable data at all is a failure; a partial one still ships.
  if (!snap.ltf.data && !snap.htf.data) process.exit(1);
}
