// Runs the unmodified LTF engine file in the browser, on closed bars fetched straight from the
// exchange. This keeps the LTF screen current even when the server snapshot is hours old.
import { sigma4hBar, hourlyCloses, stats24h } from './ltf_core.js';

let enginePromise = null;

// The engine imports node:* modules; index.html maps those to tiny stand-ins (see app/shims).
export function loadEngine() {
  if (!enginePromise) {
    enginePromise = Promise.all([import('../engine/btc_ltf_engine.mjs'), import('../engine/lib/quant_core.mjs')])
      .then(([eng, core]) => ({
        loadLtfFeeds: eng.loadLtfFeeds,
        evaluateLtfEngine: eng.evaluateLtfEngine,
        computeCalibratedProbabilities: eng.computeCalibratedProbabilities,
        atr: core.atr,
      }))
      .catch(err => { enginePromise = null; throw err; });
  }
  return enginePromise;
}

export async function computeLtfLive() {
  const engine = await loadEngine();
  const feeds = await engine.loadLtfFeeds({ sym: 'BTC' });
  const out = engine.evaluateLtfEngine(feeds);
  return {
    out,
    sigma: sigma4hBar(feeds, out, engine),
    hourly: hourlyCloses(feeds.bars15m),
    stats: stats24h(feeds.bars15m),
    source: feeds.src15m,
    at: Date.now(),
  };
}
