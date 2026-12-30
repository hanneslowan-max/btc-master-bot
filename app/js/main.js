// BTC Terminal — app entry: routing, data loading, refresh timers.
import { replace } from './dom.js';
import { statusIcon } from './ui.js';
import { usd, pct, wibDateTime, wibTime, ageHours, tabTitle } from './format.js';
import { state, ltfModel, priceNow } from './store.js';
import { createTicker } from './live_price.js';
import { computeLtfLive, loadEngine } from './ltf_live.js';
import { computeScalpLive } from './scalp_live.js';
import { refreshDerivs, CURRENT_EVERY_MS } from './derivs_live.js';
import { refreshMicroLive, MICRO_EVERY_MS } from './micro_live.js';
import { refreshNotif } from './notif_live.js';
import { viewRingkasan } from './views/ringkasan.js';
import { viewDerivatif } from './views/derivatif.js';
import { viewHtf } from './views/htf.js';
import { viewLtf } from './views/ltf.js';
import { viewScalp } from './views/scalp.js';
import { viewNotifikasi } from './views/notifikasi.js';

const ROUTES = { ringkasan: viewRingkasan, derivatif: viewDerivatif, htf: viewHtf, ltf: viewLtf, scalp: viewScalp, notifikasi: viewNotifikasi };
const TITLES = { ringkasan: 'Ringkasan', derivatif: 'Derivatif', htf: 'Engine HTF', ltf: 'Engine LTF', scalp: 'Engine Scalp', notifikasi: 'Notifikasi' };
const SNAPSHOT_URL = 'data/snapshot.json';
const SNAPSHOT_EVERY_MS = 10 * 60000;
const HALF_HOUR = 30 * 60000;
const QUARTER_HOUR = 15 * 60000;

// A desktop browser shows the page title on its tab, so the price stays readable there while
// another tab is in front: on desktops the price feed keeps running in the background.
// Phones show no tab title, so there every feed still stops the moment the page is hidden.
const PRICE_IN_BACKGROUND = matchMedia('(hover: hover) and (pointer: fine)').matches;
const TITLE_STALE_MS = 60000;

const view = document.getElementById('view');
let renderWaiting = false;

// ---------- Rendering ----------
function render() {
  // Never rebuild the screen under someone who is typing in the calculator or copying from a text box.
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && view.contains(active)) { renderWaiting = true; return; }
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
  paintTitle(true);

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

// Tab title: live price first, because a narrow tab only shows the first few characters.
// A price older than a minute is dropped rather than shown as if it were current.
let titleAt = 0;
function paintTitle(force = false) {
  const now = Date.now();
  if (!force && now - titleAt < (document.hidden ? 5000 : 1000)) return;
  titleAt = now;
  const t = state.ticker;
  const title = tabTitle(TITLES[state.route], t && now - t.ts < TITLE_STALE_MS ? t : null);
  if (document.title !== title) document.title = title;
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

let scalpBusy = false, scalpAt = 0;
async function refreshScalpLive() {
  if (scalpBusy || document.hidden) return;
  scalpBusy = true; state.scalpLiveStatus = 'loading';
  if (state.route === 'scalp') render();
  try {
    state.scalpLive = await computeScalpLive();
    state.scalpLiveStatus = 'ok'; state.scalpLiveError = null; scalpAt = Date.now();
  } catch (err) {
    state.scalpLiveStatus = 'error'; state.scalpLiveError = String(err?.message || err);
  } finally {
    scalpBusy = false;
    render();
  }
}
document.addEventListener('app:refresh-scalp', () => refreshScalpLive());

// ---------- Live price (throttled to one repaint a second) ----------
let lastPaint = 0;
const ticker = createTicker(
  t => {
    state.ticker = t;
    if (document.hidden) { paintTitle(); return; } // nobody is looking at the page: only the tab title moves
    const now = Date.now();
    if (now - lastPaint >= 1000) { lastPaint = now; paintLive(); paintTitle(); }
  },
  status => { if (status !== state.tickerStatus) { state.tickerStatus = status; if (status === 'off' || status === 'down') state.ticker = null; paintChrome(); paintLive(); } });

// ---------- Live Jeroan (Orderflow, ΔOI & Orderbook Walls): every 2m on Ringkasan / LTF / Derivatif ----------
const MICRO_ROUTES = new Set(['ringkasan', 'ltf', 'derivatif']);
let microTimer = null;
async function tickMicro(force = false) {
  if (document.hidden || (!force && !MICRO_ROUTES.has(state.route))) return;
  if (force) render();
  const changed = await refreshMicroLive({ force });
  if ((changed || force) && MICRO_ROUTES.has(state.route)) render();
}
function scheduleMicro() {
  clearInterval(microTimer); microTimer = null;
  if (document.hidden || !MICRO_ROUTES.has(state.route)) return;
  tickMicro(false);
  microTimer = setInterval(() => tickMicro(false), MICRO_EVERY_MS);
}
document.addEventListener('app:refresh-micro', () => tickMicro(true));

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

// ---------- Notifikasi: its files, the Coinbase premium and the derivatives are read when the
// screen is opened (and on "Perbarui data"), not on a timer, so the text stays put while it is read.
async function tickNotif(force = false) {
  if (document.hidden || state.route !== 'notifikasi') return;
  const changed = await Promise.all([refreshNotif({ force }), refreshDerivs()]);
  if (changed.some(Boolean) && state.route === 'notifikasi') render();
}
document.addEventListener('app:refresh-notif', () => tickNotif(true));

// ---------- Timers: everything stops while the page is hidden ----------
let snapTimer = null, ltfTimer = null, scalpTimer = null;
const lastHalfHour = () => Math.floor(Date.now() / HALF_HOUR) * HALF_HOUR;
const lastQuarterHour = () => Math.floor(Date.now() / QUARTER_HOUR) * QUARTER_HOUR;

function scheduleLtf() {
  clearTimeout(ltfTimer);
  // New closed bars exist shortly after each :00 and :30.
  ltfTimer = setTimeout(() => { refreshLtfLive(); scheduleLtf(); }, lastHalfHour() + HALF_HOUR + 25000 - Date.now());
}

function scheduleScalp() {
  clearTimeout(scalpTimer);
  // Refresh 20s after each 15m candle close (:00, :15, :30, :45).
  scalpTimer = setTimeout(() => { refreshScalpLive(); scheduleScalp(); }, lastQuarterHour() + QUARTER_HOUR + 20000 - Date.now());
}

function wake() {
  ticker.start();
  paintLive(); paintTitle(true);
  if (Date.now() - snapAt > SNAPSHOT_EVERY_MS / 2) loadSnapshot();
  if (ltfAt < lastHalfHour() + 25000) refreshLtfLive();
  if (scalpAt < lastQuarterHour() + 20000) refreshScalpLive();
  clearInterval(snapTimer);
  snapTimer = setInterval(loadSnapshot, SNAPSHOT_EVERY_MS);
  scheduleLtf();
  scheduleScalp();
  scheduleMicro();
  scheduleDerivs();
  tickNotif();
}

function sleep() {
  if (!PRICE_IN_BACKGROUND) ticker.stop();
  clearInterval(snapTimer); clearTimeout(ltfTimer); clearTimeout(scalpTimer);
  clearInterval(microTimer); microTimer = null;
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
  if (state.route === 'scalp' && scalpAt < lastQuarterHour() + 20000) refreshScalpLive();
  scheduleMicro();
  scheduleDerivs();
  tickNotif();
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
