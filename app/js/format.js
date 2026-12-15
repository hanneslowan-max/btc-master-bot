// Indonesian number and time formatting ($60.412 · −2,2% · 15 Des 2026, 14:00 WIB).
// Pure module: used by the app and by the Node tests.

const MINUS = '−';
const DASH = '–';
const nf = new Map();

function fmt(x, min, max) {
  const key = min + ':' + max;
  if (!nf.has(key)) nf.set(key, new Intl.NumberFormat('id-ID', { minimumFractionDigits: min, maximumFractionDigits: max }));
  return nf.get(key).format(Math.abs(x));
}

const ok = x => typeof x === 'number' && isFinite(x);

export function num(x, digits = 0) {
  if (!ok(x)) return DASH;
  const body = fmt(x, digits, digits);
  return (x < 0 && Number(body.replace(/\D/g, '')) !== 0 ? MINUS : '') + body;
}

export function usd(x, digits = 0) {
  if (!ok(x)) return DASH;
  const body = fmt(x, digits, digits);
  return (x < 0 && Number(body.replace(/\D/g, '')) !== 0 ? MINUS : '') + '$' + body;
}

// Signed percent: +0,48% / −2,2% / 0,0%
export function pct(x, digits = 1, { sign = true } = {}) {
  if (!ok(x)) return DASH;
  const body = fmt(x, digits, digits);
  const zero = Number(body.replace(/\D/g, '')) === 0;
  const s = zero ? '' : x < 0 ? MINUS : sign ? '+' : '';
  return s + body + '%';
}

export function signed(x, digits = 1, unit = '') {
  if (!ok(x)) return DASH;
  const body = fmt(x, digits, digits);
  const zero = Number(body.replace(/\D/g, '')) === 0;
  return (zero ? '' : x < 0 ? MINUS : '+') + body + unit;
}

// Signed dollars in millions, e.g. +$123 jt / −$1,2 miliar
export function usdMillions(m) {
  if (!ok(m)) return DASH;
  const a = Math.abs(m);
  const s = m < 0 ? MINUS : '+';
  if (a >= 1000) return s + '$' + fmt(a / 1000, 1, 1) + ' miliar';
  return s + '$' + fmt(a, 0, 0) + ' jt';
}

// Unsigned dollars, shortened: $1,44 miliar / $752 jt / $45.640
export function usdCompact(x) {
  if (!ok(x)) return DASH;
  const a = Math.abs(x), s = x < 0 ? MINUS : '';
  if (a >= 1e9) return s + '$' + fmt(a / 1e9, 2, 2) + ' miliar';
  if (a >= 1e6) return s + '$' + fmt(a / 1e6, 0, 0) + ' jt';
  return s + '$' + fmt(a, 0, 0);
}

// Browser tab title. The price leads because a narrow tab cuts the title after a few characters.
// ticker: { price, change_pct } or null when there is no current price.
export function tabTitle(screen, ticker) {
  const tail = `${screen} · BTC Terminal`;
  if (!(ticker?.price > 0)) return tail;
  const c = ticker.change_pct;
  const move = ok(c) ? ` ${c > 0.005 ? '▲' : c < -0.005 ? '▼' : ''}${pct(Math.abs(c), 1, { sign: false })}` : '';
  return `${usd(ticker.price)}${move} · ${tail}`;
}

export function axisUsd(x) {
  if (!ok(x)) return '';
  if (Math.abs(x) >= 10000) return fmt(x / 1000, 0, 1) + 'K';
  return fmt(x, 0, 0);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const WIB_OFFSET_MS = 7 * 3600000;
const pad = n => String(n).padStart(2, '0');

function wibParts(ms) {
  const d = new Date(ms + WIB_OFFSET_MS);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
}

// Accepts ISO strings, "2026-12-14 04:00Z" journal stamps, or epoch milliseconds.
export function toMs(v) {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string' || !v) return NaN;
  let s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += 'T00:00:00Z';
  else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}Z$/.test(s)) s = s.replace(' ', 'T').replace('Z', ':00Z');
  return Date.parse(s);
}

export function wibDateTime(v, { year = false } = {}) {
  const ms = toMs(v);
  if (!isFinite(ms)) return DASH;
  const p = wibParts(ms);
  return `${p.d} ${MONTHS[p.mo]}${year ? ' ' + p.y : ''}, ${pad(p.h)}:${pad(p.mi)} WIB`;
}

export function wibTime(v) {
  const ms = toMs(v);
  if (!isFinite(ms)) return DASH;
  const p = wibParts(ms);
  return `${pad(p.h)}:${pad(p.mi)} WIB`;
}

export function wibShort(v) {
  const ms = toMs(v);
  if (!isFinite(ms)) return DASH;
  const p = wibParts(ms);
  return `${p.d} ${MONTHS[p.mo]} ${pad(p.h)}:${pad(p.mi)}`;
}

export function dateId(v) {
  const ms = toMs(v);
  if (!isFinite(ms)) return DASH;
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function ago(v, nowMs = Date.now()) {
  const ms = toMs(v);
  if (!isFinite(ms)) return DASH;
  const min = Math.max(0, Math.round((nowMs - ms) / 60000));
  if (min < 1) return 'baru saja';
  if (min < 60) return `${min} menit lalu`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}

export function ageHours(v, nowMs = Date.now()) {
  const ms = toMs(v);
  return isFinite(ms) ? (nowMs - ms) / 3600000 : Infinity;
}

// Engine-written sentences carry US-style numbers ("-45.6%", "$5,875.2"). This rewrites only the
// numbers to Indonesian style and leaves codes and versions (v2.7, E1B, p90, 2.10.0) alone.
export function idText(text) {
  if (text == null) return '';
  return String(text)
    .replace(/\d[\d,]*(?:\.\d+)?/g, (m, off, str) => {
      const prev = off > 0 ? str[off - 1] : '', next = str[off + m.length] || '', next2 = str[off + m.length + 1] || '';
      if (/[A-Za-z_.]/.test(prev)) return m;
      if (next === '.' && /\d/.test(next2)) return m;
      if (!/[.,]/.test(m)) return m;
      if (m.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(m)) return m;
      return m.replace(/[.,]/g, ch => (ch === ',' ? '.' : ','));
    })
    .replace(/(^|[\s(|/:~])-(?=[\d$])/g, '$1' + MINUS);
}

// Parses what a person types into a price box: "61.500", "61,500", "$61500", "61500,5".
export function parsePriceInput(text) {
  let s = String(text ?? '').replace(/[^\d.,]/g, '');
  if (!s) return null;
  const groups = /^\d{1,3}([.,]\d{3})+$/;
  if (groups.test(s)) s = s.replace(/[.,]/g, '');
  else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const v = Number(s);
  return isFinite(v) && v > 0 ? v : null;
}
