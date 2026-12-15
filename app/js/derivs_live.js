// Derivatives fetched straight from the exchanges by this device (only while the Derivatif
// screen is open and visible). The server snapshot fills in whatever the device cannot reach.
import { BUCKET_MS, EXCHANGES } from './derivs_core.js';
import { fetchAllCurrent, fetchFundingHistory, fetchOptions } from './derivs_fetch.js';
import { state } from './store.js';

export const CURRENT_EVERY_MS = 2 * 60000;
const OPTIONS_EVERY_MS = 10 * 60000;
const KEEP_LAST_GOOD_MS = 15 * 60000;
const IDS = EXCHANGES.map(e => e.id);

let busy = false, currentAt = 0, optionsAt = 0;
const histTried = {}; // id -> 8-hour bucket in which the history was last requested

const seriesEnd = ser => (ser?.r?.length ? ser.t0 + (ser.r.length - 1) * BUCKET_MS : 0);

// Returns true when anything on screen may have changed.
export async function refreshDerivs() {
  if (busy) return false;
  const now = Date.now();
  const d = state.derivs;
  const jobs = [];

  if (now - currentAt >= CURRENT_EVERY_MS - 5000) {
    jobs.push(fetchAllCurrent(IDS).then(fresh => {
      const next = {};
      for (const id of IDS) {
        const old = d.cur?.[id];
        // A single failed poll keeps the last good reading for a while instead of flickering.
        next[id] = fresh[id].ok || !(old?.ok && now - old.data.at_ms < KEEP_LAST_GOOD_MS) ? fresh[id] : old;
      }
      d.cur = next; currentAt = Date.now();
    }));
  }

  // Funding history: only for exchanges the snapshot does not cover (or covers with old data),
  // and at most once per 8-hour period.
  const bucket = Math.floor(now / BUCKET_MS);
  for (const id of IDS) {
    if (histTried[id] === bucket) continue;
    const have = Math.max(seriesEnd(state.snap?.derivs?.funding_hist?.[id]), seriesEnd(d.hist[id]));
    if (have >= (bucket - 1) * BUCKET_MS) continue;
    histTried[id] = bucket;
    jobs.push(fetchFundingHistory(id, 90).then(ser => { d.hist[id] = ser; }, () => { /* stays on the snapshot */ }));
  }

  if (now - optionsAt >= OPTIONS_EVERY_MS) {
    jobs.push(fetchOptions().then(o => { d.options = o; optionsAt = Date.now(); }, () => { optionsAt = Date.now() - OPTIONS_EVERY_MS + 60000; }));
  }

  if (!jobs.length) return false;
  busy = true; d.status = 'loading';
  try { await Promise.allSettled(jobs); } finally { busy = false; d.status = 'ok'; }
  return true;
}
