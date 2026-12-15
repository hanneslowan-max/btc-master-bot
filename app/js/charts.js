// Charts drawn as SVG at the container's real pixel width, so text stays readable on a phone.
// Every chart has a hover/touch/keyboard readout; the same numbers are also in a table nearby.
import { h, s, replace } from './dom.js';
import { axisUsd, usd, wibShort } from './format.js';

const C = {
  series: '#338ced', surface: '#191919', grid: '#303030', axis: '#474747',
  ink: '#efefef', ink2: '#9c9c9c', ref: '#9c9c9c',
};

// Redraws `draw(width)` whenever the container's width changes.
export function mountChart(el, draw) {
  let lastW = 0;
  const paint = () => {
    const w = Math.floor(el.clientWidth);
    if (w > 0 && w !== lastW) { lastW = w; replace(el, draw(w)); }
  };
  new ResizeObserver(paint).observe(el);
  paint();
  return el;
}

const path = pts => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');

function niceTicks(lo, hi, target = 5) {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const raw = span / target, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(st => st >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

// Crosshair + tooltip shared by the line charts.
// stops: [{ x, y|null, rows: [[value, label], ...] }], one per snap position.
function hoverLayer({ svgEl, w, top, bottom, stops, startIndex }) {
  const hair = s('line', { y1: top, y2: bottom, stroke: C.ink2, 'stroke-width': 1, visibility: 'hidden' });
  const dot = s('circle', { r: 4, fill: C.series, stroke: C.surface, 'stroke-width': 2, visibility: 'hidden' });
  const hit = s('rect', { x: 0, y: 0, width: w, height: bottom + 4, fill: 'transparent' });
  svgEl.append(hair, dot, hit);
  const tip = h('div', { class: 'tip', role: 'status', hidden: true });
  let idx = startIndex;

  const show = i => {
    idx = Math.max(0, Math.min(stops.length - 1, i));
    const st = stops[idx];
    hair.setAttribute('x1', st.x); hair.setAttribute('x2', st.x); hair.setAttribute('visibility', 'visible');
    if (st.y != null) { dot.setAttribute('cx', st.x); dot.setAttribute('cy', st.y); dot.setAttribute('visibility', 'visible'); }
    else dot.setAttribute('visibility', 'hidden');
    replace(tip, st.rows.map(([value, label]) => h('div', { class: 'tip-row' }, h('strong', null, value), h('span', null, label))));
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(w - half, st.x)) + 'px';
  };
  const hide = () => { hair.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  const nearest = clientX => {
    const x = clientX - svgEl.getBoundingClientRect().left;
    let best = 0, bd = Infinity;
    for (let i = 0; i < stops.length; i++) { const d = Math.abs(stops[i].x - x); if (d < bd) { bd = d; best = i; } }
    return best;
  };
  hit.addEventListener('pointermove', e => show(nearest(e.clientX)));
  hit.addEventListener('pointerdown', e => show(nearest(e.clientX)));
  hit.addEventListener('pointerleave', hide);
  svgEl.addEventListener('focus', () => show(idx));
  svgEl.addEventListener('blur', hide);
  svgEl.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { show(idx - 1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { show(idx + 1); e.preventDefault(); }
    else if (e.key === 'Escape') hide();
  });
  return tip;
}

// Hourly closes as a bare line with an end dot. No axes: the caption and tooltip carry the values.
export function sparkline(series, { label }) {
  return w => {
    const n = series.c.length;
    const H = w < 420 ? 120 : 160, padL = 6, padR = 12, padT = 10, padB = 10;
    let lo = Infinity, hi = -Infinity;
    for (const v of series.c) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const span = hi - lo || 1;
    const X = i => padL + (i / Math.max(1, n - 1)) * (w - padL - padR);
    const Y = v => padT + (1 - (v - lo) / span) * (H - padT - padB);
    const pts = series.c.map((v, i) => [X(i), Y(v)]);
    const svgEl = s('svg', { class: 'chart-svg', width: w, height: H, role: 'img', tabindex: 0, 'aria-label': label + '. Tekan panah kiri atau kanan untuk membaca nilainya.' },
      s('path', { d: path(pts), fill: 'none', stroke: C.series, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
      s('circle', { cx: pts[n - 1][0], cy: pts[n - 1][1], r: 5, fill: C.series, stroke: C.surface, 'stroke-width': 2 }));
    const stops = pts.map((p, i) => ({ x: p[0], y: p[1], rows: [[usd(series.c[i]), wibShort(series.t[i]) + ' WIB']] }));
    return [svgEl, hoverLayer({ svgEl, w, top: padT - 4, bottom: H - padB + 4, stops, startIndex: n - 1 })];
  };
}

// Recent hourly closes, then the engine's volatility cone 48 hours ahead (1σ and 2σ bands).
export function coneChart({ series, price, sigmaHour, targets = [], label }) {
  const HIST = 72, FWD = 48;
  return w => {
    const from = Math.max(0, series.c.length - HIST);
    const ht = series.t.slice(from), hc = series.c.slice(from);
    const n = hc.length, now = ht[n - 1];
    const H = w < 520 ? 250 : 300, L = 46, R = 12, T = 14, B = 28;
    const plotR = w - R, plotB = H - B;
    const band = (k, hrs) => price * Math.exp(k * sigmaHour * Math.sqrt(hrs));

    let lo = Math.min(...hc, band(-2, FWD)), hi = Math.max(...hc, band(2, FWD));
    const reach = (hi - lo) * 0.6;
    const shown = targets.filter(tg => tg.value > lo - reach && tg.value < hi + reach);
    for (const tg of shown) { lo = Math.min(lo, tg.value); hi = Math.max(hi, tg.value); }
    const padY = (hi - lo) * 0.06; lo -= padY; hi += padY;

    const t0 = now - HIST * 3600000, t1 = now + FWD * 3600000;
    const X = t => L + ((t - t0) / (t1 - t0)) * (plotR - L);
    const Y = v => T + (1 - (v - lo) / (hi - lo)) * (plotB - T);
    const xNow = X(now), fwdW = plotR - xNow;

    const svgEl = s('svg', { class: 'chart-svg', width: w, height: H, role: 'img', tabindex: 0, 'aria-label': label + ' Tekan panah kiri atau kanan untuk membaca nilainya.' });
    for (const v of niceTicks(lo, hi, w < 520 ? 4 : 5)) {
      svgEl.append(
        s('line', { x1: L, x2: plotR, y1: Y(v), y2: Y(v), stroke: C.grid, 'stroke-width': 1 }),
        s('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', fill: C.ink2, 'font-size': 11, class: 'tnum' }, axisUsd(v)));
    }
    svgEl.append(
      s('line', { x1: xNow, x2: xNow, y1: T, y2: plotB, stroke: C.axis, 'stroke-width': 1 }),
      s('line', { x1: X(now + 24 * 3600000), x2: X(now + 24 * 3600000), y1: T, y2: plotB, stroke: C.grid, 'stroke-width': 1 }));

    const hours = Array.from({ length: FWD + 1 }, (_, k) => k);
    const cone = k => path([...hours.map(hr => [X(now + hr * 3600000), Y(band(k, hr))]), ...hours.slice().reverse().map(hr => [X(now + hr * 3600000), Y(band(-k, hr))])]) + 'Z';
    svgEl.append(
      s('path', { d: cone(2), fill: C.series, 'fill-opacity': 0.13 }),
      s('path', { d: cone(1), fill: C.series, 'fill-opacity': 0.22 }));

    // Reference lines for the calculator's targets: dashed, in the secondary ink, named at the line.
    for (const tg of shown) {
      svgEl.append(
        s('line', { x1: L, x2: plotR, y1: Y(tg.value), y2: Y(tg.value), stroke: C.ref, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }),
        s('text', { x: L + 6, y: Y(tg.value) - 5, fill: C.ink, 'font-size': 11, 'font-weight': 600, class: 'halo' }, tg.name + ' ' + usd(tg.value)));
    }

    const hist = ht.map((t, i) => [X(t), Y(hc[i])]);
    svgEl.append(
      s('path', { d: path(hist), fill: 'none', stroke: C.series, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
      s('circle', { cx: xNow, cy: Y(hc[n - 1]), r: 5, fill: C.series, stroke: C.surface, 'stroke-width': 2 }),
      s('text', { x: plotR - 4, y: Y(band(1, FWD)) - 6, 'text-anchor': 'end', fill: C.ink, 'font-size': 11, class: 'halo' }, '+1σ ' + usd(band(1, FWD))),
      s('text', { x: plotR - 4, y: Y(band(-1, FWD)) + 15, 'text-anchor': 'end', fill: C.ink, 'font-size': 11, class: 'halo' }, '−1σ ' + usd(band(-1, FWD))));

    const xl = (x, anchor, text) => s('text', { x, y: H - 8, 'text-anchor': anchor, fill: C.ink2, 'font-size': 11 }, text);
    svgEl.append(xl(L, 'start', wibShort(ht[0])), xl(xNow, 'middle', 'Sekarang'), xl(plotR, 'end', '+48 jam'));
    if (fwdW >= 170) svgEl.append(xl(X(now + 24 * 3600000), 'middle', '+24 jam'));

    const stops = [
      ...hist.map((p, i) => ({ x: p[0], y: p[1], rows: [[usd(hc[i]), wibShort(ht[i]) + ' WIB']] })),
      ...hours.slice(1).map(hr => ({
        x: X(now + hr * 3600000), y: null,
        rows: [
          [`+${hr} jam`, wibShort(now + hr * 3600000) + ' WIB'],
          [`${usd(band(-1, hr))} – ${usd(band(1, hr))}`, 'pita 1σ'],
          [`${usd(band(-2, hr))} – ${usd(band(2, hr))}`, 'pita 2σ'],
        ],
      })),
    ];
    return [svgEl, hoverLayer({ svgEl, w, top: T, bottom: plotB, stops, startIndex: n - 1 })];
  };
}

// One time series against a zero baseline (funding). Values below zero stay the same hue:
// the baseline and the axis carry the sign.
export function zeroLineChart({ t, v, fmtY, fmtTip, label }) {
  return w => {
    const n = v.length;
    const H = w < 520 ? 220 : 260, L = 58, R = 12, T = 12, B = 28;
    const plotR = w - R, plotB = H - B;
    let lo = Math.min(0, ...v), hi = Math.max(0, ...v);
    if (hi === lo) hi = lo + 1;
    const padY = (hi - lo) * 0.08; lo -= lo < 0 ? padY : 0; hi += padY;
    const X = i => L + (n > 1 ? i / (n - 1) : 0.5) * (plotR - L);
    const Y = val => T + (1 - (val - lo) / (hi - lo)) * (plotB - T);

    const svgEl = s('svg', { class: 'chart-svg', width: w, height: H, role: 'img', tabindex: 0, 'aria-label': label + ' Tekan panah kiri atau kanan untuk membaca nilainya.' });
    for (const tick of niceTicks(lo, hi, w < 520 ? 4 : 5)) {
      const zero = Math.abs(tick) < 1e-12;
      svgEl.append(
        s('line', { x1: L, x2: plotR, y1: Y(tick), y2: Y(tick), stroke: zero ? C.axis : C.grid, 'stroke-width': 1 }),
        s('text', { x: L - 8, y: Y(tick) + 4, 'text-anchor': 'end', fill: C.ink2, 'font-size': 11, class: 'tnum' }, fmtY(tick)));
    }
    const pts = v.map((val, i) => [X(i), Y(val)]);
    svgEl.append(
      s('path', { d: path(pts), fill: 'none', stroke: C.series, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
      s('circle', { cx: pts[n - 1][0], cy: pts[n - 1][1], r: 5, fill: C.series, stroke: C.surface, 'stroke-width': 2 }));
    const xl = (x, anchor, text) => s('text', { x, y: H - 8, 'text-anchor': anchor, fill: C.ink2, 'font-size': 11 }, text);
    svgEl.append(xl(L, 'start', wibShort(t[0])), xl(plotR, 'end', wibShort(t[n - 1])));
    const stops = pts.map((p, i) => ({ x: p[0], y: p[1], rows: [[fmtTip(v[i]), wibShort(t[i]) + ' WIB']] }));
    return [svgEl, hoverLayer({ svgEl, w, top: T, bottom: plotB, stops, startIndex: n - 1 })];
  };
}

export function legend(items) {
  return h('div', { class: 'legend' }, items.map(it => h('span', null, h('i', { class: 'key key-' + it.kind, style: { background: it.color } }), it.label)));
}
