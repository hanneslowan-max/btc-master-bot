// Live BTC price for the header and hero.
// Battery rules: one light WebSocket (one message a second) only while the page is visible,
// falling back to a slow REST poll when the socket cannot connect. stop() closes everything.

const WS_URL = 'wss://data-stream.binance.vision/ws/btcusdt@miniTicker';
const REST = [
  { name: 'OKX', url: 'https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT',
    parse: j => { const d = j?.data?.[0]; return d ? { price: +d.last, open: +d.open24h, high: +d.high24h, low: +d.low24h } : null; } },
  { name: 'Binance', url: 'https://data-api.binance.vision/api/v3/ticker/24hr?symbol=BTCUSDT',
    parse: j => j?.lastPrice ? { price: +j.lastPrice, open: +j.openPrice, high: +j.highPrice, low: +j.lowPrice } : null },
];
const POLL_MS = 10000, SILENCE_MS = 15000, FIRST_MESSAGE_MS = 8000;

export function createTicker(onTick, onStatus) {
  let running = false, ws = null, watchdog = null, pollTimer = null, wsFailures = 0;

  const emit = (t, src) => {
    if (!(t?.price > 0)) return;
    onTick({ price: t.price, change_pct: t.open > 0 ? ((t.price / t.open) - 1) * 100 : null, high: t.high, low: t.low, src, ts: Date.now() });
  };

  function clear() {
    clearTimeout(watchdog); clearTimeout(pollTimer); watchdog = pollTimer = null;
    if (ws) { ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null; try { ws.close(); } catch { /* already closed */ } ws = null; }
  }

  function socketFailed() {
    if (!running) return;
    clear();
    wsFailures++;
    if (wsFailures >= 2) poll(); else pollTimer = setTimeout(connect, 1500);
  }

  function connect() {
    if (!running) return;
    onStatus('connecting');
    try { ws = new WebSocket(WS_URL); } catch { socketFailed(); return; }
    watchdog = setTimeout(socketFailed, FIRST_MESSAGE_MS);
    ws.onmessage = ev => {
      clearTimeout(watchdog);
      watchdog = setTimeout(socketFailed, SILENCE_MS);
      try {
        const m = JSON.parse(ev.data);
        wsFailures = 0;
        onStatus('live');
        emit({ price: +m.c, open: +m.o, high: +m.h, low: +m.l }, 'Binance');
      } catch { /* ignore a malformed frame */ }
    };
    ws.onerror = socketFailed;
    ws.onclose = socketFailed;
  }

  async function poll() {
    if (!running) return;
    let done = false;
    for (const src of REST) {
      try {
        const r = await fetch(src.url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
        if (!r.ok) continue;
        const t = src.parse(await r.json());
        if (t?.price > 0) { if (running) { onStatus('polling'); emit(t, src.name); } done = true; break; }
      } catch { /* try the next source */ }
    }
    if (!running) return;
    if (!done) onStatus('down');
    pollTimer = setTimeout(poll, done ? POLL_MS : POLL_MS * 3);
  }

  return {
    start() { if (running) return; running = true; wsFailures = 0; connect(); },
    stop() { running = false; clear(); onStatus('off'); },
  };
}
