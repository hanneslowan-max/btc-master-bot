// Data for the Notifikasi screen, fetched only while that screen is open and visible:
// the notification history and the calendar (two small files from this site) and the Coinbase
// premium (two public price requests), which the brief uses as its freshest spot-demand reading.
import { state } from './store.js';

const FILES_EVERY_MS = 10 * 60000;
const CB_EVERY_MS = 2 * 60000;
const COINBASE = 'https://api.exchange.coinbase.com/products/BTC-USD/ticker';
const BINANCE = 'https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT';

let busy = false, filesAt = 0, cbAt = 0;

async function getJson(url, ms) {
  const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const text = e => String(e?.message || e);

// Coinbase BTC-USD against Binance BTC-USDT, the same definition the Telegram alert uses.
export function premium(coinbasePrice, binancePrice, at_ms = Date.now()) {
  const c = Number(coinbasePrice), b = Number(binancePrice);
  if (!(c > 0) || !(b > 0)) return null;
  return { bps: +(((c / b) - 1) * 10000).toFixed(1), usd: +(c - b).toFixed(1), at_ms };
}

// Returns true when anything on screen may have changed. force skips the "recently fetched" check.
export async function refreshNotif({ force = false } = {}) {
  if (busy) return false;
  const now = Date.now(), n = state.notif, jobs = [];

  if (force || now - filesAt >= FILES_EVERY_MS) {
    filesAt = now;
    jobs.push(getJson('data/briefs.json', 12000).then(
      j => { if (j?.schema === 1 && Array.isArray(j.items)) { n.briefs = j; n.briefsError = null; } else n.briefsError = 'format riwayat tidak dikenal'; },
      e => { n.briefsError = text(e); filesAt = now - FILES_EVERY_MS + 60000; }));
    jobs.push(getJson('data/calendar.json', 12000).then(
      j => { n.calendar = j; n.calendarError = null; },
      e => { n.calendarError = text(e); }));
  }
  if (force || now - cbAt >= CB_EVERY_MS) {
    cbAt = now;
    jobs.push(Promise.all([getJson(COINBASE, 8000), getJson(BINANCE, 8000)]).then(
      ([cb, bin]) => { n.cb = premium(cb?.price, bin?.price) ?? n.cb; },
      () => { /* the brief falls back to the snapshot's reading */ }));
  }

  if (!jobs.length) return false;
  busy = true; n.status = 'loading';
  try { await Promise.allSettled(jobs); } finally { busy = false; n.status = 'ok'; }
  return true;
}
