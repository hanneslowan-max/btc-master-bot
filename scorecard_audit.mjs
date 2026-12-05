// ============================================================================
// BTC MASTER ENGINE — OFFLINE LIVE CALIBRATION SCORECARD (scorecard_audit.mjs)
// ============================================================================
// Evaluates forward live accuracy of logged signals in journal_master_v2.csv
// against subsequent closed 1D BTC prices (+1D, +7D, +14D, +30D) from Binance/OKX.
// Usage:
//   node scorecard_audit.mjs                           # Audits ./journal_master_v2.csv
//   node scorecard_audit.mjs --csv=../btc-master-bot/journal_master_v2.csv
// Zero dependencies. Zero API keys. Offline audit tool (not run on 4H cron).

import { existsSync, readFileSync } from 'node:fs';

const args = Object.fromEntries(
  process.argv.slice(2).filter(a => a.startsWith('--')).map(a => {
    const [k, v] = a.slice(2).split('=');
    return [k, v ?? 'true'];
  })
);
const CSV_PATH = args.csv || 'journal_master_v2.csv';

if (!existsSync(CSV_PATH)) {
  console.error(`CSV not found: ${CSV_PATH}`);
  process.exit(1);
}

function parseCsvLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

const lines = readFileSync(CSV_PATH, 'utf8').split(/\r?\n/).filter(l => l.trim().length > 0);
if (lines.length < 2) {
  console.log('Journal has no data rows yet.');
  process.exit(0);
}
const hdr = parseCsvLine(lines[0]);
const rawRows = lines.slice(1).map(l => {
  const vals = parseCsvLine(l);
  const o = {};
  hdr.forEach((k, idx) => { o[k] = vals[idx] ?? ''; });
  return o;
});

// Deduplicate to 1 daily snapshot per UTC date (latest logged bar of each date) for non-overlapping daily scoring
const byDate = new Map();
for (const r of rawRows) {
  const dt = (r.bar_close_utc || '').slice(0, 10);
  if (dt) byDate.set(dt, r);
}
const dailyLogs = [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dt, r]) => ({ dt, ...r, px: Number(r.btc_price) }));

async function fetchBtcDaily() {
  const now = Date.now();
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const r = await fetch(`${host}/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=1000`);
      if (!r.ok) continue;
      const arr = await r.json();
      const mp = new Map();
      for (const k of arr) if (+k[6] < now) mp.set(new Date(+k[0]).toISOString().slice(0, 10), +k[4]);
      if (mp.size > 100) return mp;
    } catch { /* next */ }
  }
  const j = await (await fetch('https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=1Dutc&limit=300')).json();
  const mp = new Map();
  for (const d of (j.data || [])) if (d[8] === '1') mp.set(new Date(+d[0]).toISOString().slice(0, 10), +d[4]);
  return mp;
}

const pxMap = await fetchBtcDaily();
const dates = [...pxMap.keys()].sort();
const latestCloseDt = dates[dates.length - 1];
const latestClosePx = pxMap.get(latestCloseDt);

const shiftDt = (dt, addDays) => new Date(new Date(dt + 'T00:00:00Z').getTime() + addDays * 86400000).toISOString().slice(0, 10);
const fwd = (dt, entryPx, d) => {
  const target = pxMap.get(shiftDt(dt, d));
  return (target != null && entryPx > 0) ? (target / entryPx - 1) : null;
};

const stats = (arr) => {
  const v = arr.filter(x => x != null && Number.isFinite(x));
  if (!v.length) return { n: 0, mean: null, wr: null };
  return { n: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, wr: v.filter(x => x > 0).length / v.length };
};
const fmtP = x => x == null ? 'pending' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;

console.log('\n================================================================================');
console.log('         BTC MASTER ENGINE — LIVE FORWARD-PAPER CALIBRATION SCORECARD           ');
console.log('================================================================================');
console.log(`Journal File : ${CSV_PATH}`);
console.log(`Logged Rows  : ${rawRows.length} 4H bars (${dailyLogs.length} unique UTC days: ${dailyLogs[0].dt} .. ${dailyLogs[dailyLogs.length - 1].dt})`);
console.log(`Latest 1D Px : ${latestCloseDt} = $${latestClosePx?.toLocaleString('en-US', { maximumFractionDigits: 0 }) ?? 'n/a'}`);
console.log('--------------------------------------------------------------------------------');
console.log('Daily Forward-Paper Log (Entry -> Forward Closed 1D Returns):');
console.log('Date'.padEnd(12) + 'Entry$'.padStart(9) + 'Bear'.padStart(9) + 'Top'.padStart(8) + 'Inv%'.padStart(6) + 'Trd%'.padStart(6) + '  +1D'.padStart(9) + '  +7D'.padStart(9) + ' +14D'.padStart(9) + ' +30D'.padStart(9));
for (const r of dailyLogs) {
  const r1 = fwd(r.dt, r.px, 1), r7 = fwd(r.dt, r.px, 7), r14 = fwd(r.dt, r.px, 14), r30 = fwd(r.dt, r.px, 30);
  console.log(
    r.dt.padEnd(12) +
    ('$' + Math.round(r.px)).padStart(9) +
    String(r.bear_light || '-').padStart(9) +
    String(r.top_light || '-').padStart(8) +
    (r.invest_btc_pct + '%').padStart(6) +
    (r.trade_btc_pct + '%').padStart(6) +
    fmtP(r1).padStart(9) +
    fmtP(r7).padStart(9) +
    fmtP(r14).padStart(9) +
    fmtP(r30).padStart(9)
  );
}

console.log('--------------------------------------------------------------------------------');
console.log('Calibration Summary by Bear Radar Light (Forward Matured Windows Only):');
console.log('Bear Light'.padEnd(14) + 'Days'.padStart(6) + '  +1D Avg (N)'.padStart(16) + '  +7D Avg (N)'.padStart(16) + ' +30D Avg (N)'.padStart(16));
for (const light of ['HIJAU', 'KUNING', 'ORANYE', 'MERAH']) {
  const sub = dailyLogs.filter(r => r.bear_light === light);
  if (!sub.length) continue;
  const s1 = stats(sub.map(r => fwd(r.dt, r.px, 1)));
  const s7 = stats(sub.map(r => fwd(r.dt, r.px, 7)));
  const s30 = stats(sub.map(r => fwd(r.dt, r.px, 30)));
  console.log(
    light.padEnd(14) +
    String(sub.length).padStart(6) +
    `${fmtP(s1.mean)} (${s1.n})`.padStart(16) +
    `${fmtP(s7.mean)} (${s7.n})`.padStart(16) +
    `${fmtP(s30.mean)} (${s30.n})`.padStart(16)
  );
}

// Track Strategy Directional Accuracy:
// Bear Radar MERAH / Trade 0% is "correct defensive" if forward return <= 0; Invest > 0% is long-term value accumulation.
const matured7 = dailyLogs.filter(r => fwd(r.dt, r.px, 7) != null);
console.log('--------------------------------------------------------------------------------');
if (matured7.length < 5) {
  console.log(`Status       : Collecting live sample (${matured7.length} matured +7D days). Re-run monthly once >= 14–30 days accumulate.`);
} else {
  const defDays = matured7.filter(r => Number(r.trade_btc_pct) === 0);
  const defAvoided = defDays.filter(r => fwd(r.dt, r.px, 7) < 0).length;
  console.log(`Trade Flat 0% Avoided 7D Loss: ${defAvoided}/${defDays.length} days (${defDays.length ? (defAvoided / defDays.length * 100).toFixed(0) : 0}%)`);
}
console.log('================================================================================\n');
