// Derivatives data: the requests. Public endpoints only, no API key.
// Runs both in the browser (live, from the user's own connection) and in the Node snapshot builder.
// Binance futures and Bybit refuse US servers, so those two usually exist only in the browser run.
import { BUCKET_MS, HOUR_MS, PAYMENTS_PER_BUCKET, bucketFunding, optionsSummary, packSeries, parseCurrent, parseFundingHistory } from './derivs_core.js';

const TIMEOUT_MS = 12000;
const DAY_MS = 24 * HOUR_MS;

async function getJson(url, body) {
  const init = { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (body) { init.method = 'POST'; init.headers = { 'Content-Type': 'application/json' }; init.body = JSON.stringify(body); }
  const r = await fetch(url, init);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
// Optional pieces (history, long/short) must not take the whole row down with them.
const soft = p => p.catch(() => null);

const BINANCE = 'https://fapi.binance.com';
const OKX = 'https://www.okx.com/api/v5';
const BYBIT = 'https://api.bybit.com/v5/market';
const DERIBIT = 'https://www.deribit.com/api/v2/public';
const BITGET = 'https://api.bitget.com/api/v2/mix/market';
const HYPER = 'https://api.hyperliquid.xyz/info';

const CURRENT = {
  async binance() {
    const [premium, oi, ticker, oiHist, ls] = await Promise.all([
      getJson(`${BINANCE}/fapi/v1/premiumIndex?symbol=BTCUSDT`),
      getJson(`${BINANCE}/fapi/v1/openInterest?symbol=BTCUSDT`),
      soft(getJson(`${BINANCE}/fapi/v1/ticker/24hr?symbol=BTCUSDT`)),
      soft(getJson(`${BINANCE}/futures/data/openInterestHist?symbol=BTCUSDT&period=1h&limit=26`)),
      soft(getJson(`${BINANCE}/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=1h&limit=1`)),
    ]);
    return { premium, oi, ticker, oiHist, ls };
  },
  async okx() {
    const [funding, oi, ticker, oiHist, ls] = await Promise.all([
      getJson(`${OKX}/public/funding-rate?instId=BTC-USDT-SWAP`),
      getJson(`${OKX}/public/open-interest?instType=SWAP&instId=BTC-USDT-SWAP`),
      soft(getJson(`${OKX}/market/ticker?instId=BTC-USDT-SWAP`)),
      soft(getJson(`${OKX}/rubik/stat/contracts/open-interest-history?instId=BTC-USDT-SWAP&period=1H&limit=26`)),
      soft(getJson(`${OKX}/rubik/stat/contracts/long-short-account-ratio-contract?instId=BTC-USDT-SWAP&period=1H&limit=1`)),
    ]);
    return { funding, oi, ticker, oiHist, ls };
  },
  async bybit() {
    const [ticker, oiHist, ls] = await Promise.all([
      getJson(`${BYBIT}/tickers?category=linear&symbol=BTCUSDT`),
      soft(getJson(`${BYBIT}/open-interest?category=linear&symbol=BTCUSDT&intervalTime=1h&limit=26`)),
      soft(getJson(`${BYBIT}/account-ratio?category=linear&symbol=BTCUSDT&period=1h&limit=1`)),
    ]);
    return { ticker, oiHist, ls };
  },
  async deribit() {
    return { perp: await getJson(`${DERIBIT}/ticker?instrument_name=BTC-PERPETUAL`) };
  },
  async bitget() {
    const q = 'symbol=BTCUSDT&productType=USDT-FUTURES';
    const [ticker, fund, ls] = await Promise.all([
      getJson(`${BITGET}/ticker?${q}`),
      soft(getJson(`${BITGET}/current-fund-rate?${q}`)),
      soft(getJson(`${BITGET}/account-long-short?symbol=BTCUSDT&period=1h`)),
    ]);
    return { ticker, fund, ls };
  },
  async hyperliquid() {
    return { ctx: await getJson(HYPER, { type: 'metaAndAssetCtxs' }) };
  },
};

// Current funding, open interest, long/short and volume for one exchange.
export async function fetchCurrent(id) {
  const raw = await CURRENT[id]();
  return parseCurrent[id](raw, Date.now());
}

// Every exchange at once. A failure stays inside its own entry: { ok, data | error }.
export async function fetchAllCurrent(ids) {
  const settled = await Promise.allSettled(ids.map(id => fetchCurrent(id)));
  const out = {};
  ids.forEach((id, i) => {
    const s = settled[i];
    out[id] = s.status === 'fulfilled' ? { ok: true, data: s.value } : { ok: false, error: String(s.reason?.message || s.reason).slice(0, 120) };
  });
  return out;
}

// Each exchange pages its history differently; all return raw bodies oldest-need-not-be-first.
const HISTORY = {
  async binance(days) {
    return [await getJson(`${BINANCE}/fapi/v1/fundingRate?symbol=BTCUSDT&limit=${Math.min(1000, days * 3 + 3)}`)];
  },
  async okx(days) {
    const pages = [];
    let after = '';
    for (let i = 0; i < Math.ceil((days * 3 + 3) / 100); i++) {
      const page = await getJson(`${OKX}/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=100${after}`);
      pages.push(page);
      const rows = page?.data ?? [];
      if (rows.length < 100) break;
      after = '&after=' + rows[rows.length - 1].fundingTime;
    }
    return pages;
  },
  async bybit(days) {
    const pages = [];
    let end = '';
    for (let i = 0; i < Math.ceil((days * 3 + 3) / 200); i++) {
      const page = await getJson(`${BYBIT}/funding/history?category=linear&symbol=BTCUSDT&limit=200${end}`);
      pages.push(page);
      const rows = page?.result?.list ?? [];
      if (rows.length < 200) break;
      end = '&endTime=' + (Number(rows[rows.length - 1].fundingRateTimestamp) - 1);
    }
    return pages;
  },
  async deribit(days) {
    // At most 744 hourly rows per request: walk back in 30-day windows.
    const pages = [], now = Date.now();
    for (let to = now; to > now - days * DAY_MS; to -= 30 * DAY_MS) {
      const from = Math.max(now - days * DAY_MS - BUCKET_MS, to - 30 * DAY_MS);
      pages.push(await getJson(`${DERIBIT}/get_funding_rate_history?instrument_name=BTC-PERPETUAL&start_timestamp=${from}&end_timestamp=${to}`));
    }
    return pages;
  },
  async bitget(days) {
    const pages = [];
    for (let no = 1; no <= Math.ceil((days * 3 + 3) / 100); no++) {
      const page = await getJson(`${BITGET}/history-fund-rate?symbol=BTCUSDT&productType=USDT-FUTURES&pageSize=100&pageNo=${no}`);
      pages.push(page);
      if ((page?.data ?? []).length < 100) break;
    }
    return pages;
  },
  async hyperliquid(days) {
    // 500 hourly rows per request, oldest first: walk forward.
    const pages = [];
    let start = Date.now() - days * DAY_MS - BUCKET_MS;
    for (let i = 0; i < Math.ceil((days * 24 + 8) / 500) + 1; i++) {
      const page = await getJson(HYPER, { type: 'fundingHistory', coin: 'BTC', startTime: start });
      pages.push(page);
      if (!Array.isArray(page) || page.length < 500) break;
      start = page[page.length - 1].time + 1;
    }
    return pages;
  },
};

// Funding history of one exchange on the shared 8-hour grid: { t0, r: [% per 8h | null] }.
export async function fetchFundingHistory(id, days = 90) {
  const pages = await HISTORY[id](days);
  const points = pages.flatMap(p => parseFundingHistory[id](p));
  const packed = packSeries(bucketFunding(points, PAYMENTS_PER_BUCKET[id]), days * 3);
  if (!packed) throw new Error('riwayat funding kosong');
  return packed;
}

// Per-expiry max pain, put/call open interest and ATM IV from Deribit's option book.
export async function fetchOptions(now = Date.now()) {
  const book = await getJson(`${DERIBIT}/get_book_summary_by_currency?currency=BTC&kind=option`);
  const sum = optionsSummary(book, now);
  if (!sum) throw new Error('data opsi kosong');
  return sum;
}
