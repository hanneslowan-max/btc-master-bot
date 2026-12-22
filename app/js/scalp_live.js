// Runs the unmodified 15m Scalp engine file in the browser on closed bars fetched straight from
// public exchanges, keeping the Scalp screen live on every 15m candle close.
let scalpPromise = null;

export function loadScalpEngine() {
  if (!scalpPromise) {
    scalpPromise = import('../engine/btc_scalp_engine.mjs')
      .then(eng => ({
        loadScalpFeeds: eng.loadScalpFeeds,
        evaluateScalpSetup: eng.evaluateScalpSetup,
      }))
      .catch(err => { scalpPromise = null; throw err; });
  }
  return scalpPromise;
}

export async function computeScalpLive() {
  const engine = await loadScalpEngine();
  const feeds = await engine.loadScalpFeeds();
  const out = engine.evaluateScalpSetup({
    bars15m: feeds.bars15m,
    bars4h: feeds.bars4h,
    micro: feeds.micro,
    liveSpotUsd: feeds.live_spot_usd,
  });
  return {
    out,
    source: feeds.source,
    at: Date.now(),
  };
}
