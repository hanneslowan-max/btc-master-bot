// Live 2-minute browser microstructure refresh for Ringkasan, Engine LTF, and Derivatif.
// Public CORS-enabled endpoints only, no API keys. Gracefully falls back across exchanges
// (Binance Vision / Binance Futures -> Bybit -> OKX + Hyperliquid) and preserves server
// snapshot fields whenever any venue is blocked on the user's network.
import { state } from './store.js';
import { parseLiveMicroPayload } from './micro_core.js';

export const MICRO_EVERY_MS = 2 * 60000;
const BOOK_EVERY_MS = 4 * 60000;
const TIMEOUT_MS = 10000;

const soft = p => p.catch(() => null);

async function getJson(url, body = null) {
  const init = { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (body) {
    init.method = 'POST';
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const r = await fetch(url, init);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

let busy = false;
let lastAt = 0;
let lastBookAt = 0;
let fallbackHourKey = 0;
let fallbackHourStartOi = null;

async function fetchRefSpot() {
  const bin = await soft(getJson('https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT'));
  if (+bin?.price > 0) return +bin.price;
  const okx = await soft(getJson('https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT'));
  if (+okx?.data?.[0]?.last > 0) return +okx.data[0].last;
  return null;
}

async function fetchPrimaryOi() {
  const [bHist, bCur] = await Promise.all([
    soft(getJson('https://fapi.binance.com/futures/data/openInterestHist?symbol=BTCUSDT&period=1h&limit=6')),
    soft(getJson('https://fapi.binance.com/fapi/v1/openInterest?symbol=BTCUSDT')),
  ]);
  if (Array.isArray(bHist) && bHist.length >= 2) {
    return {
      oiSource: 'Binance',
      oiPoints: bHist.map(r => ({ t: Number(r.timestamp), oi_btc: Number(r.sumOpenInterest) })),
      oiLiveBtc: +bCur?.openInterest > 0 ? +bCur.openInterest : null,
    };
  }
  const [byHist, byTick] = await Promise.all([
    soft(getJson('https://api.bybit.com/v5/market/open-interest?category=linear&symbol=BTCUSDT&intervalTime=1h&limit=6')),
    soft(getJson('https://api.bybit.com/v5/market/tickers?category=linear&symbol=BTCUSDT')),
  ]);
  const list = byHist?.result?.list;
  if (Array.isArray(list) && list.length >= 2) {
    const liveBy = +byTick?.result?.list?.[0]?.openInterest;
    return {
      oiSource: 'Bybit',
      oiPoints: list.map(r => ({ t: Number(r.timestamp), oi_btc: Number(r.openInterest) })),
      oiLiveBtc: liveBy > 0 ? liveBy : null,
    };
  }
  return null;
}

async function fetchLivePositioningLs() {
  const [binGlob, binTopPos, binTopAcc, bybAcc, bgAcc, gateStats] = await Promise.all([
    soft(getJson('https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=1h&limit=1')),
    soft(getJson('https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=BTCUSDT&period=1h&limit=1')),
    soft(getJson('https://fapi.binance.com/futures/data/topLongShortAccountRatio?symbol=BTCUSDT&period=1h&limit=1')),
    soft(getJson('https://api.bybit.com/v5/market/account-ratio?category=linear&symbol=BTCUSDT&period=1h&limit=1')),
    soft(getJson('https://api.bitget.com/api/v2/mix/market/account-long-short?symbol=BTCUSDT&period=1h')),
    soft(getJson('https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract=BTC_USDT&interval=1h&limit=1')),
  ]);

  const out = {};
  const bG = Array.isArray(binGlob) && binGlob.length ? +binGlob[binGlob.length - 1]?.longShortRatio : null;
  const bP = Array.isArray(binTopPos) && binTopPos.length ? +binTopPos[binTopPos.length - 1]?.longShortRatio : null;
  const bA = Array.isArray(binTopAcc) && binTopAcc.length ? +binTopAcc[binTopAcc.length - 1]?.longShortRatio : null;
  if (bG > 0 || bP > 0 || bA > 0) {
    out.binance = { origin: 'live', retail_ls: bG > 0 ? bG : null, whale_pos_ls: bP > 0 ? bP : null, whale_acc_ls: bA > 0 ? bA : null };
  }

  const byL = bybAcc?.result?.list?.[0];
  const byBuy = +byL?.buyRatio, bySell = +byL?.sellRatio;
  if (byBuy > 0 && bySell > 0) {
    out.bybit = { origin: 'live', retail_ls: byBuy / bySell };
  }

  let bgNewest = null;
  for (const r of (Array.isArray(bgAcc?.data) ? bgAcc.data : [])) {
    if (!bgNewest || Number(r.ts) > Number(bgNewest.ts)) bgNewest = r;
  }
  if (+bgNewest?.longShortAccountRatio > 0) {
    out.bitget = { origin: 'live', retail_ls: +bgNewest.longShortAccountRatio };
  }

  const gRow = Array.isArray(gateStats) && gateStats.length ? gateStats[gateStats.length - 1] : null;
  if (gRow && (+gRow.lsr_account > 0 || +gRow.top_lsr_size > 0 || +gRow.top_lsr_account > 0)) {
    out.gate = {
      origin: 'live',
      retail_ls: +gRow.lsr_account > 0 ? +gRow.lsr_account : null,
      whale_pos_ls: +gRow.top_lsr_size > 0 ? +gRow.top_lsr_size : null,
      whale_acc_ls: +gRow.top_lsr_account > 0 ? +gRow.top_lsr_account : null,
    };
  }
  return Object.keys(out).length ? out : null;
}

export async function refreshMicroLive({ force = false } = {}) {
  const now = Date.now();
  if (busy) return false;
  if (!force && lastAt > 0 && now - lastAt < MICRO_EVERY_MS - 5000) return false;
  busy = true;
  state.microLiveStatus = 'loading';

  try {
    const wantBook = force || !state.microLive?.orderbook_walls || (now - lastBookAt >= BOOK_EVERY_MS - 5000);

    const [
      cbTick,
      refSpotPx,
      spotKlines1h,
      perpKlines1h,
      primaryOi,
      hlMeta,
      okxOi,
      okxFr,
      lsVenues,
      binBook,
      cbBook,
    ] = await Promise.all([
      soft(getJson('https://api.exchange.coinbase.com/products/BTC-USD/ticker')),
      fetchRefSpot(),
      soft(getJson('https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=6')),
      soft(getJson('https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=6')),
      fetchPrimaryOi(),
      soft(getJson('https://api.hyperliquid.xyz/info', { type: 'metaAndAssetCtxs' })),
      soft(getJson('https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=BTC-USDT-SWAP')),
      soft(getJson('https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP')),
      fetchLivePositioningLs(),
      wantBook ? soft(getJson('https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=1000')) : Promise.resolve(null),
      wantBook ? soft(getJson('https://api.exchange.coinbase.com/products/BTC-USD/book?level=2')) : Promise.resolve(null),
    ]);

    const cbPx = +cbTick?.price > 0 ? +cbTick.price : null;

    let hlOiBtc = null, hlBasisUsd = null, hlPremBps = null;
    if (Array.isArray(hlMeta) && hlMeta.length >= 2) {
      const idx = (hlMeta[0]?.universe || []).findIndex(u => u.name === 'BTC');
      const ctx = idx >= 0 ? hlMeta[1]?.[idx] : null;
      if (ctx) {
        if (+ctx.openInterest > 0) hlOiBtc = Math.round(+ctx.openInterest);
        if (+ctx.markPx > 0 && +ctx.oraclePx > 0) {
          hlBasisUsd = +(+ctx.markPx - +ctx.oraclePx).toFixed(1);
          hlPremBps = +(((+ctx.markPx / +ctx.oraclePx) - 1) * 10000).toFixed(1);
        }
      }
    }

    const okxFrRow = okxFr?.data?.[0];
    const okxNextRaw = okxFrRow?.nextFundingRate !== '' && okxFrRow?.nextFundingRate != null
      ? Number(okxFrRow.nextFundingRate)
      : (okxFrRow?.fundingRate != null ? Number(okxFrRow.fundingRate) : null);
    const okxNextFundingPct = okxNextRaw != null && isFinite(okxNextRaw) ? +(okxNextRaw * 100).toFixed(5) : null;

    // Fallback intra-hour OI tracking via OKX + Hyperliquid if both Binance Futures & Bybit are blocked
    let oiSource = primaryOi?.oiSource ?? null;
    let oiPoints = primaryOi?.oiPoints ?? null;
    let oiLiveBtc = primaryOi?.oiLiveBtc ?? null;
    if (!primaryOi) {
      const okxBtc = +okxOi?.data?.[0]?.oiCcy > 0 ? +okxOi.data[0].oiCcy : 0;
      const comb = okxBtc + (hlOiBtc || 0);
      if (comb > 0) {
        const hrStart = Math.floor(now / 3600000) * 3600000;
        if (fallbackHourKey !== hrStart || !(fallbackHourStartOi > 0)) {
          fallbackHourKey = hrStart;
          const snapHl = state.snap?.radars?.data?.intraday_flow?.hl_oi_btc;
          fallbackHourStartOi = (!okxBtc && snapHl > 0) ? snapHl : comb;
        }
        oiSource = okxBtc > 0 && hlOiBtc > 0 ? 'OKX+HL' : (okxBtc > 0 ? 'OKX' : 'Hyperliquid');
        oiPoints = [{ t: hrStart, oi_btc: fallbackHourStartOi }];
        oiLiveBtc = comb;
      }
    }

    const parsed = parseLiveMicroPayload({
      nowMs: Date.now(),
      cbPx,
      refSpotPx,
      spotKlines1h,
      perpKlines1h,
      perpDeltaSource: Array.isArray(perpKlines1h) && perpKlines1h.length >= 2 ? 'Binance' : null,
      oiPoints,
      oiLiveBtc,
      oiSource,
      hlOiBtc,
      hlBasisUsd,
      hlPremBps,
      okxNextFundingPct,
      cbBook,
      binBook,
      prevWalls: state.microLive?.orderbook_walls ?? null,
      lsVenues,
    });

    if (!parsed) throw new Error('sumber mikrostruktur langsung belum merespons');

    state.microLive = parsed;
    state.microLiveStatus = 'ok';
    state.microLiveError = null;
    if (parsed.cb) state.notif.cb = parsed.cb;
    lastAt = Date.now();
    if (wantBook && (binBook || cbBook)) lastBookAt = lastAt;
    return true;
  } catch (err) {
    state.microLiveStatus = 'error';
    state.microLiveError = String(err?.message || err);
    return false;
  } finally {
    busy = false;
  }
}
