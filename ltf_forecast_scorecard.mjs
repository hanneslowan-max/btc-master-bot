// ============================================================================
// BTC LTF FORECAST CALIBRATION & BRIER SCORECARD (ltf_forecast_scorecard.mjs)
// ============================================================================
// Logs falsifiable live LTF probability forecasts (D1-B1 3-Way Range Break &
// Sequential First-Passage Barrier Races) to journal_ltf_forecasts.jsonl and
// audits realized Brier Score, Brier Skill Score (BSS), and Calibration Bias
// against strictly closed 1H candles from Binance Vision / OKX.
//
// Usage:
//   node ltf_forecast_scorecard.mjs --log-live
//   node ltf_forecast_scorecard.mjs --log-live --target-up=48748 --target-dn=42512 --horizon=48 --analyst-up=70 --note="Scen C vs A race"
//   node ltf_forecast_scorecard.mjs --audit [--file=journal_ltf_forecasts.jsonl] [--json]
//
// Zero dependencies. Zero API keys. Strict closed-bar resolution. Not financial advice.
// ============================================================================

import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { loadLtfFeeds, evaluateLtfEngine } from './btc_ltf_engine.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).filter(a => a.startsWith('--')).map(a => {
    const idx = a.indexOf('=');
    return idx === -1 ? [a.slice(2), 'true'] : [a.slice(2, idx), a.slice(idx + 1)];
  })
);

const LOG_FILE = args.file || 'journal_ltf_forecasts.jsonl';
const DO_LOG = args['log-live'] === 'true';
const DO_AUDIT = args.audit === 'true' || !DO_LOG;
const AS_JSON = args.json === 'true';

function readJournal(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => JSON.parse(l));
}

function appendUnique(path, records) {
  const existing = new Set(readJournal(path).map(r => r.id));
  let added = 0;
  for (const r of records) {
    if (!existing.has(r.id)) {
      appendFileSync(path, JSON.stringify(r) + '\n');
      existing.add(r.id);
      added++;
    }
  }
  return added;
}

async function fetchClosed1hSince(startMs) {
  const now = Date.now();
  const hoursNeeded = Math.max(48, Math.ceil((now - startMs) / 3600000) + 12);
  // 1. Primary: Binance Vision 1H klines
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const mp = new Map();
      let endTime = now;
      const maxPages = Math.ceil(hoursNeeded / 1000) + 1;
      for (let pg = 0; pg < maxPages; pg++) {
        const r = await fetch(`${host}/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=1000&endTime=${endTime}`, {
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok) break;
        const rows = await r.json();
        if (!Array.isArray(rows) || !rows.length) break;
        for (const k of rows) {
          if (+k[6] < now) mp.set(+k[0], { t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] });
        }
        endTime = +rows[0][0] - 1;
        if (+rows[0][0] <= startMs || rows.length < 500) break;
      }
      if (mp.size >= 24) return [...mp.values()].sort((a, b) => a.t - b.t);
    } catch { /* fallback */ }
  }
  // 2. Fallback: OKX 1H closed candles
  const mp = new Map();
  let after = '';
  const maxPages = Math.ceil(hoursNeeded / 300) + 1;
  for (let pg = 0; pg < maxPages; pg++) {
    const ep = pg === 0 ? 'candles' : 'history-candles';
    const url = `https://www.okx.com/api/v5/market/${ep}?instId=BTC-USDT&bar=1H&limit=300` + (after ? `&after=${after}` : '');
    const j = await (await fetch(url, { signal: AbortSignal.timeout(10000) })).json();
    if (j.code !== '0' || !Array.isArray(j.data) || !j.data.length) break;
    for (const d of j.data) if (d[8] === '1') mp.set(+d[0], { t: +d[0], o: +d[1], h: +d[2], l: +d[3], c: +d[4] });
    after = j.data[j.data.length - 1][0];
    if (+after <= startMs || j.data.length < 100) break;
  }
  return [...mp.values()].sort((a, b) => a.t - b.t);
}

function resolveForecast(rec, bars1h) {
  const startMs = Date.parse(rec.created_utc);
  const endMs = startMs + rec.horizon_hours * 3600000;
  // Strictly closed 1H candles AFTER created_utc and inside [startMs, endMs]
  const win = bars1h.filter(b => b.t >= startMs && (b.t + 3600000) <= endMs);
  const latestCloseMs = bars1h.length ? bars1h[bars1h.length - 1].t + 3600000 : 0;
  const horizonElapsed = latestCloseMs >= endMs;

  let hitUpMs = null, hitDnMs = null;
  for (const b of win) {
    if (hitUpMs == null && b.h >= rec.target_up_usd) hitUpMs = b.t + 3600000;
    if (hitDnMs == null && b.l <= rec.target_dn_usd) hitDnMs = b.t + 3600000;
  }

  if (rec.type === 'RANGE_3WAY') {
    let outcome = 'PENDING';
    if (hitUpMs != null && (hitDnMs == null || hitUpMs < hitDnMs)) outcome = 'BREAK_UP';
    else if (hitDnMs != null && (hitUpMs == null || hitDnMs < hitUpMs)) outcome = 'BREAK_DN';
    else if (hitUpMs != null && hitDnMs != null && hitUpMs === hitDnMs) outcome = 'SAME_BAR_TIE';
    else if (horizonElapsed) outcome = 'STAY_INSIDE';

    let bs3 = null, bss3 = null;
    if (outcome === 'BREAK_UP' || outcome === 'BREAK_DN' || outcome === 'STAY_INSIDE') {
      const pUp = rec.prob_engine.up_pct / 100;
      const pDn = rec.prob_engine.dn_pct / 100;
      const pSt = rec.prob_engine.stay_pct / 100;
      const yUp = outcome === 'BREAK_UP' ? 1 : 0;
      const yDn = outcome === 'BREAK_DN' ? 1 : 0;
      const ySt = outcome === 'STAY_INSIDE' ? 1 : 0;
      bs3 = (pUp - yUp) ** 2 + (pDn - yDn) ** 2 + (pSt - ySt) ** 2;
      bss3 = 1 - bs3 / (2 / 3); // vs uniform (1/3, 1/3, 1/3) Brier = 0.6667
    }
    return { outcome, resolved: bs3 != null, brier_engine: bs3, bss_engine: bss3, brier_analyst: null, bias_engine: null, bias_analyst: null };
  }

  if (rec.type === 'BARRIER_RACE') {
    let outcome = 'PENDING';
    if (hitUpMs != null && (hitDnMs == null || hitUpMs < hitDnMs)) outcome = 'HIT_UP_FIRST';
    else if (hitDnMs != null && (hitUpMs == null || hitDnMs < hitUpMs)) outcome = 'HIT_DN_FIRST';
    else if (hitUpMs != null && hitDnMs != null && hitUpMs === hitDnMs) outcome = 'SAME_BAR_TIE';
    else if (horizonElapsed) outcome = 'NEITHER_TOUCHED';

    let bsEng = null, bssEng = null, bsAna = null, bssAna = null, biasEng = null, biasAna = null;
    if (outcome === 'HIT_UP_FIRST' || outcome === 'HIT_DN_FIRST') {
      const y = outcome === 'HIT_UP_FIRST' ? 1 : 0;
      const pE = rec.prob_engine.up_first_pct / 100;
      bsEng = (pE - y) ** 2;
      bssEng = 1 - bsEng / 0.25;
      biasEng = pE - y;
      if (rec.prob_analyst?.up_first_pct != null) {
        const pA = rec.prob_analyst.up_first_pct / 100;
        bsAna = (pA - y) ** 2;
        bssAna = 1 - bsAna / 0.25;
        biasAna = pA - y;
      }
    }
    return { outcome, resolved: bsEng != null, brier_engine: bsEng, bss_engine: bssEng, brier_analyst: bsAna, bss_analyst: bssAna, bias_engine: biasEng, bias_analyst: biasAna };
  }

  return { outcome: 'UNKNOWN', resolved: false };
}

// ---------- Action 1: Log Live Forecast ----------
if (DO_LOG) {
  const targetUp = args['target-up'] != null ? Number(args['target-up']) : null;
  const targetDn = args['target-dn'] != null ? Number(args['target-dn']) : null;
  const horizonH = args.horizon != null ? Number(args.horizon) : 48;
  const analystUp = args['analyst-up'] != null ? Number(args['analyst-up']) : null;
  const note = args.note || '';

  const feeds = await loadLtfFeeds({ sym: 'BTC', offline: false });
  const eng = evaluateLtfEngine(feeds, { targetUp, targetDn });
  const ts = eng.decision_timestamp_utc;
  const toLog = [];

  const c4 = eng.chop_diagnostic_hud?.htf_4h_7d_range;
  if (c4) {
    toLog.push({
      id: `${ts}_4H_RANGE_3WAY_${Math.round(c4.range_high_usd)}_${Math.round(c4.range_low_usd)}`,
      created_utc: ts,
      type: 'RANGE_3WAY',
      timeframe: '4H_7D',
      horizon_hours: 48,
      entry_price_usd: eng.price_usd,
      target_up_usd: c4.range_high_usd,
      target_dn_usd: c4.range_low_usd,
      prob_engine: {
        up_pct: c4.d1_prob_break_up_pct,
        dn_pct: c4.d1_prob_break_dn_pct,
        stay_pct: c4.d1_prob_stay_inside_pct,
        cond_up_pct: c4.d1_cond_prob_break_up_pct,
      },
      prob_analyst: null,
      engine_version: eng.version,
      note: 'Auto-logged 4H 7D Range D1-B1 3-Way (48H)',
    });
  }

  const c1 = eng.chop_diagnostic_hud?.ltf_1h_48h_range;
  if (c1) {
    toLog.push({
      id: `${ts}_1H_RANGE_3WAY_${Math.round(c1.range_high_usd)}_${Math.round(c1.range_low_usd)}`,
      created_utc: ts,
      type: 'RANGE_3WAY',
      timeframe: '1H_48H',
      horizon_hours: 24,
      entry_price_usd: eng.price_usd,
      target_up_usd: c1.range_high_usd,
      target_dn_usd: c1.range_low_usd,
      prob_engine: {
        up_pct: c1.d1_prob_break_up_pct,
        dn_pct: c1.d1_prob_break_dn_pct,
        stay_pct: c1.d1_prob_stay_inside_pct,
        cond_up_pct: c1.d1_cond_prob_break_up_pct,
      },
      prob_analyst: null,
      engine_version: eng.version,
      note: 'Auto-logged 1H 48H Range D1-B1 3-Way (24H)',
    });
  }

  const race = eng.calibrated_probability_hud?.custom_barrier_race;
  if (race) {
    toLog.push({
      id: `${ts}_RACE_${horizonH}H_${Math.round(race.target_up_usd)}_${Math.round(race.target_dn_usd)}`,
      created_utc: ts,
      type: 'BARRIER_RACE',
      timeframe: 'CUSTOM_RACE',
      horizon_hours: horizonH,
      entry_price_usd: eng.price_usd,
      target_up_usd: race.target_up_usd,
      target_dn_usd: race.target_dn_usd,
      prob_engine: {
        up_first_pct: race.prob_hit_up_first_pct,
        dn_first_pct: race.prob_hit_dn_first_pct,
        touch_up_48h_pct: race.touch_up_48h_pct,
        touch_dn_48h_pct: race.touch_dn_48h_pct,
      },
      prob_analyst: analystUp != null ? { up_first_pct: analystUp, dn_first_pct: +(100 - analystUp).toFixed(1) } : null,
      engine_version: eng.version,
      note: note || `Barrier Race $${race.target_up_usd} vs $${race.target_dn_usd} (${horizonH}H)`,
    });
  }

  const added = appendUnique(LOG_FILE, toLog);
  if (!AS_JSON) {
    console.log(`[SCORECARD] Logged ${added} new forecast(s) into ${LOG_FILE} @ ${ts} (BTC $${eng.price_usd}).`);
  }
}

// ---------- Action 2: Audit Forecast Journal ----------
if (DO_AUDIT) {
  const rows = readJournal(LOG_FILE);
  if (!rows.length) {
    console.log(`No forecasts logged yet in ${LOG_FILE}. Run with --log-live first.`);
    process.exit(0);
  }
  const minMs = Math.min(...rows.map(r => Date.parse(r.created_utc)));
  const bars1h = await fetchClosed1hSince(minMs);
  const audited = rows.map(r => ({ ...r, audit: resolveForecast(r, bars1h) }));

  const resolved3 = audited.filter(r => r.type === 'RANGE_3WAY' && r.audit.resolved);
  const resolvedRace = audited.filter(r => r.type === 'BARRIER_RACE' && r.audit.resolved);
  const resolvedAna = resolvedRace.filter(r => r.audit.brier_analyst != null);

  const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
  const summary = {
    journal_file: LOG_FILE,
    total_forecasts: rows.length,
    resolved_3way: resolved3.length,
    resolved_races: resolvedRace.length,
    pending_count: audited.filter(r => r.audit.outcome === 'PENDING').length,
    range_3way_engine_brier: avg(resolved3.map(r => r.audit.brier_engine)),
    range_3way_engine_bss: avg(resolved3.map(r => r.audit.bss_engine)),
    race_engine_brier: avg(resolvedRace.map(r => r.audit.brier_engine)),
    race_engine_bss: avg(resolvedRace.map(r => r.audit.bss_engine)),
    race_engine_bias: avg(resolvedRace.map(r => r.audit.bias_engine)),
    race_analyst_brier: avg(resolvedAna.map(r => r.audit.brier_analyst)),
    race_analyst_bss: avg(resolvedAna.map(r => r.audit.bss_analyst)),
    race_analyst_bias: avg(resolvedAna.map(r => r.audit.bias_analyst)),
  };

  if (AS_JSON) {
    console.log(JSON.stringify({ summary, forecasts: audited }, null, 2));
  } else {
    console.log('\n================================================================================');
    console.log('       BTC LTF FORECAST CALIBRATION & BRIER SCORECARD (LIVE FORWARD LOG)        ');
    console.log('================================================================================');
    console.log(`Journal File : ${LOG_FILE} | Total: ${summary.total_forecasts} | Resolved: ${summary.resolved_3way + summary.resolved_races} | Pending: ${summary.pending_count}`);
    console.log('--------------------------------------------------------------------------------');
    console.log('Logged Forecasts:');
    for (const r of audited) {
      const pTxt = r.type === 'RANGE_3WAY'
        ? `U:${r.prob_engine.up_pct}% D:${r.prob_engine.dn_pct}% S:${r.prob_engine.stay_pct}%`
        : `Eng U:${r.prob_engine.up_first_pct}%` + (r.prob_analyst ? ` | Ana U:${r.prob_analyst.up_first_pct}%` : '');
      const bTxt = r.audit.brier_engine != null ? `BS=${r.audit.brier_engine.toFixed(3)} BSS=${(r.audit.bss_engine >= 0 ? '+' : '') + r.audit.bss_engine.toFixed(2)}` : 'pending';
      console.log(`  ${r.created_utc.slice(0, 16)}Z | ${r.timeframe.padEnd(11)} ${String(r.horizon_hours).padStart(3)}H | @$${Math.round(r.entry_price_usd)} [$${Math.round(r.target_dn_usd)}..$${Math.round(r.target_up_usd)}] | ${pTxt} | ${r.audit.outcome.padEnd(15)} | ${bTxt}`);
    }
    console.log('--------------------------------------------------------------------------------');
    const fmt = v => v == null ? 'collecting...' : v.toFixed(4);
    const fmtS = v => v == null ? 'collecting...' : `${v >= 0 ? '+' : ''}${v.toFixed(3)}`;
    console.log(`3-Way Range Engine  : Brier=${fmt(summary.range_3way_engine_brier)} | BSS vs Uniform=${fmtS(summary.range_3way_engine_bss)} (n=${summary.resolved_3way})`);
    console.log(`Barrier Race Engine : Brier=${fmt(summary.race_engine_brier)} | BSS vs 50/50=${fmtS(summary.race_engine_bss)} | Bias=${fmtS(summary.race_engine_bias)} (n=${summary.resolved_races})`);
    console.log(`Barrier Race Analyst: Brier=${fmt(summary.race_analyst_brier)} | BSS vs 50/50=${fmtS(summary.race_analyst_bss)} | Bias=${fmtS(summary.race_analyst_bias)} (n=${resolvedAna.length})`);
    console.log('  (Bias > 0 = overconfident bullish; Bias < 0 = overconfident bearish; BSS > 0 = beats naive baseline)');
    console.log('================================================================================\n');
  }
}
