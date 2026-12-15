// BTC Terminal — app entry: routing, data loading, refresh timers.
import { replace } from './dom.js';
import { statusIcon } from './ui.js';
import { usd, pct, wibDateTime, wibTime, ageHours } from './format.js';
import { state, ltfModel, priceNow } from './store.js';
import { createTicker } from './live_price.js';
import { computeLtfLive, loadEngine } from './ltf_live.js';
import { refreshDerivs, CURRENT_EVERY_MS } from './derivs_live.js';
import { viewRingkasan } from './views/ringkasan.js';
import { viewDerivatif } from './views/derivatif.js';
import { viewHtf } from './views/htf.js';
import { viewLtf } from './views/ltf.js';

const ROUTES = { ringkasan: viewRingkasan, derivatif: viewDerivatif, htf: viewHtf, ltf: viewLtf };
const TITLES = { ringkasan: 'Ringkasan', derivatif: 'Derivatif', htf: 'Engine HTF', ltf: 'Engine LTF' };
const SNAPSHOT_URL = 'data/snapshot.json';
const SNAPSHOT_EVERY_MS = 10 * 60000;
const HALF_HOUR = 30 * 60000;

const view = document.getElementById('view');
let renderWaiting = false;

// ---------- Rendering ----------
function render() {
  // Never rebuild the screen under someone who is typing in the calculator.
  const active = document.activeElement;
  if (active && active.tagName === 'INPUT' && view.contains(active)) { renderWaiting = true; return; }
  renderWaiting = false;
  replace(view, ROUTES[state.route](render));
  paintLive();
  paintChrome();
}

view.addEventListener('focusout', () => { if (renderWaiting) setTimeout(render, 0); });

function setText(sel, text) {
  for (const el of view.querySelectorAll(sel)) if (el.textContent !== text) el.textContent = text;
}

// Updates only the few price texts, so a tick never rebuilds the screen.
function paintLive() {
  const now = priceNow();
  if (!now) return;
  const t = state.ticker, stats = ltfModel()?.stats;
  setText('[data-live="price"]', usd(now.price));
  setText('[data-live="price-cell"]', usd(now.price));
  const chg = t?.change_pct ?? stats?.change_pct;
  for (const el of view.querySelectorAll('[data-live="chg"]')) {
    if (chg == null) { el.textContent = ''; continue; }
    el.className = 'delta ' + (chg > 0.005 ? 'up' : chg < -0.005 ? 'down' : '');
    el.textContent = `${chg > 0.005 ? '▲ ' : chg < -0.005 ? '▼ ' : ''}${pct(chg, 2)} dalam 24 jam`;
  }
  const hi = t?.high ?? stats?.high_usd, lo = t?.low ?? stats?.low_usd;
  setText('[data-live="range"]', hi > 0 && lo > 0 ? `Tertinggi 24j ${usd(hi)} · Terendah 24j ${usd(lo)}` : '');
  const src = now.kind === 'live'
    ? (state.tickerStatus === 'live' ? `Langsung · ${t.src}` : `Diperbarui tiap 10 detik · ${t.src}`)
    : now.at ? `Close terakhir · ${wibTime(now.at)}` : 'Close 4H terakhir';
  setText('[data-live="src"]', src);
}

function paintChrome() {
  for (const a of document.querySelectorAll('nav.tabs a')) {
    if (a.dataset.route === state.route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  document.title = `${TITLES[state.route]} · BTC Terminal`;

  const conn = document.getElementById('conn');
  const feed = { live: ['good', 'Harga langsung'], polling: ['info', 'Harga tiap 10 detik'], connecting: ['neutral', 'Menyambung…'] }[state.tickerStatus] || ['neutral', 'Harga tidak langsung'];
  replace(conn, statusIcon(feed[0]), feed[1]);

  const upd = document.getElementById('updated');
  if (state.snap) {
    const stale = ageHours(state.snap.built_at_utc) > 6;
    upd.className = 'updated' + (stale ? ' stale' : '');
    upd.textContent = `Snapshot engine ${wibDateTime(state.snap.built_at_utc)}${stale ? ' — tertinggal' : ''}`;
  } else {
    upd.className = 'updated';
    upd.textContent = state.snapStatus === 'error' ? 'Snapshot engine tidak terbaca' : 'Memuat snapshot…';
  }
}

// ---------- Data ----------
let snapAt = 0;
async function loadSnapshot() {
  try {
    const r = await fetch(SNAPSHOT_URL, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const snap = await r.json();
    if (snap?.schema !== 1) throw new Error('format snapshot tidak dikenal');
    const changed = snap.built_at_utc !== state.snap?.built_at_utc;
    state.snap = snap; state.snapStatus = 'ok'; state.snapError = null; snapAt = Date.now();
    if (changed) render(); else paintChrome();
  } catch (err) {
    state.snapError = String(err?.message || err);
    if (!state.snap) { state.snapStatus = 'error'; render(); }
  }
}

let ltfBusy = false, ltfAt = 0;
async function refreshLtfLive() {
  if (ltfBusy || document.hidden) return;
  ltfBusy = true; state.ltfLiveStatus = 'loading';
  try {
    state.engine = await loadEngine();
    state.ltfLive = await computeLtfLive();
    state.ltfLiveStatus = 'ok'; state.ltfLiveError = null; ltfAt = Date.now();
  } catch (err) {
    state.ltfLiveStatus = 'error'; state.ltfLiveError = String(err?.message || err);
  } finally {
    ltfBusy = false;
    render();
  }
}

// ---------- Live price (throttled to one repaint a second) ----------
let lastPaint = 0;
const ticker = createTicker(
  t => { state.ticker = t; const now = Date.now(); if (now - lastPaint >= 1000) { lastPaint = now; paintLive(); } },
  status => { if (status !== state.tickerStatus) { state.tickerStatus = status; if (status === 'off' || status === 'down') state.ticker = null; paintChrome(); paintLive(); } });

// ---------- Derivatives: polled only while their screen is the one being looked at ----------
let derivsTimer = null;
async function tickDerivs() {
  if (document.hidden || state.route !== 'derivatif') return;
  if (await refreshDerivs() && state.route === 'derivatif') render();
}
function scheduleDerivs() {
  clearInterval(derivsTimer); derivsTimer = null;
  if (document.hidden || state.route !== 'derivatif') return;
  tickDerivs();
  derivsTimer = setInterval(tickDerivs, CURRENT_EVERY_MS);
}

// ---------- Timers: everything stops while the page is hidden ----------
let snapTimer = null, ltfTimer = null;
const lastHalfHour = () => Math.floor(Date.now() / HALF_HOUR) * HALF_HOUR;

function scheduleLtf() {
  clearTimeout(ltfTimer);
  // New closed bars exist shortly after each :00 and :30.
  ltfTimer = setTimeout(() => { refreshLtfLive(); scheduleLtf(); }, lastHalfHour() + HALF_HOUR + 25000 - Date.now());
}

function wake() {
  ticker.start();
  if (Date.now() - snapAt > SNAPSHOT_EVERY_MS / 2) loadSnapshot();
  if (ltfAt < lastHalfHour() + 25000) refreshLtfLive();
  clearInterval(snapTimer);
  snapTimer = setInterval(loadSnapshot, SNAPSHOT_EVERY_MS);
  scheduleLtf();
  scheduleDerivs();
}

function sleep() {
  ticker.stop();
  clearInterval(snapTimer); clearTimeout(ltfTimer);
  clearInterval(derivsTimer); derivsTimer = null;
}

document.addEventListener('visibilitychange', () => (document.hidden ? sleep() : wake()));

// ---------- Routing ----------
function readRoute() {
  const r = location.hash.replace(/^#\/?/, '');
  return ROUTES[r] ? r : 'ringkasan';
}
window.addEventListener('hashchange', () => {
  state.route = readRoute();
  render();
  scheduleDerivs();
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true });
});

// ---------- Start ----------
state.route = readRoute();
render();
if (!document.hidden) wake(); else loadSnapshot();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* the app works without it */ });
}
