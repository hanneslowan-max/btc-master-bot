// Shared interface pieces: cards, status chips, tables, meters, stat tiles.
import { h, s } from './dom.js';

// A status never rides on color alone: every tone has its own shape and a text label.
const SHAPES = {
  good: () => s('circle', { cx: 7, cy: 7, r: 6 }),
  warning: () => s('path', { d: 'M7 1l6.5 12h-13z' }),
  serious: () => s('path', { d: 'M7 0.5l6.5 6.5L7 13.5 0.5 7z' }),
  critical: () => s('rect', { x: 1, y: 1, width: 12, height: 12, rx: 2 }),
  neutral: () => s('circle', { cx: 7, cy: 7, r: 5, fill: 'none', 'stroke-width': 2, stroke: 'currentColor' }),
  info: () => s('circle', { cx: 7, cy: 7, r: 6 }),
};

export function statusIcon(tone = 'neutral', size = 10) {
  return s('svg', { class: 'ico tone-' + tone, width: size, height: size, viewBox: '0 0 14 14', 'aria-hidden': 'true' }, (SHAPES[tone] || SHAPES.neutral)());
}

export function chip(tone, label, { strong = true } = {}) {
  return h('span', { class: 'chip' + (strong ? ' chip-strong' : '') }, statusIcon(tone), label);
}

export function card({ title, sub, aside, cls = '', body = [] }) {
  const head = (title || aside) ? h('div', { class: 'card-head' },
    h('div', { class: 'card-titles' }, title ? h('h2', null, title) : null, sub ? h('p', { class: 'sub' }, sub) : null),
    aside || null) : null;
  return h('section', { class: 'card ' + cls }, head, body);
}

// rows: [label, value] or [label, value, hint]
export function kv(rows, { cls = '' } = {}) {
  return h('dl', { class: 'kv ' + cls }, rows.filter(Boolean).map(([k, v, hint]) => [
    h('dt', null, k),
    h('dd', null, v, hint ? h('span', { class: 'hint' }, hint) : null),
  ]));
}

// cols: [{ label, num?, w? }] · rows: arrays of cell content; a row may carry { cells, cls }
export function table(cols, rows, { minWidth, caption, dense = false, sticky = false } = {}) {
  const t = h('table', { class: 'tbl' + (dense ? ' tbl-dense' : '') + (sticky ? ' tbl-sticky' : ''), style: minWidth ? { minWidth: minWidth + 'px' } : null },
    caption ? h('caption', { class: 'sr' }, caption) : null,
    h('thead', null, h('tr', null, cols.map(c => h('th', { scope: 'col', class: c.num ? 'num' : null, style: c.w ? { width: c.w } : null }, c.label)))),
    h('tbody', null, rows.map(r => {
      const cells = Array.isArray(r) ? r : r.cells;
      return h('tr', { class: Array.isArray(r) ? null : r.cls }, cells.map((cell, i) =>
        i === 0 ? h('th', { scope: 'row', class: cols[i].num ? 'num' : null }, cell) : h('td', { class: cols[i].num ? 'num' : null }, cell)));
    })));
  const scroller = h('div', { class: 'scroll-x' }, t);
  if (!minWidth) return scroller;
  // A table wider than a phone scrolls sideways: say so, and make the region reachable by keyboard.
  const hint = h('p', { class: 'sub scroll-hint', hidden: true }, 'Geser tabel ke samping untuk kolom lainnya.');
  new ResizeObserver(() => {
    const over = scroller.scrollWidth > scroller.clientWidth + 1;
    hint.hidden = !over;
    if (over) { scroller.tabIndex = 0; scroller.setAttribute('role', 'region'); scroller.setAttribute('aria-label', caption || 'Tabel, bisa digeser ke samping'); }
    else { scroller.removeAttribute('tabindex'); scroller.removeAttribute('role'); scroller.removeAttribute('aria-label'); }
  }).observe(scroller);
  return h('div', null, hint, scroller);
}

// 0–100 meter. The fill carries severity; the track is a darker step of the same hue.
export function meter(value, tone, label) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return h('div', { class: 'meter tone-' + tone, role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': v, 'aria-label': label },
    h('div', { class: 'meter-fill', style: { width: v + '%' } }));
}

export function tile(label, value, sub) {
  return h('div', { class: 'tile' }, h('span', { class: 'tile-label' }, label), h('span', { class: 'tile-value' }, value), sub ? h('span', { class: 'tile-sub' }, sub) : null);
}

// Yes/no checklist line used by the radar score breakdowns.
export function check(on, label, points) {
  return h('li', { class: on ? 'on' : 'off' },
    s('svg', { width: 14, height: 14, viewBox: '0 0 14 14', 'aria-hidden': 'true' },
      on ? s('path', { d: 'M2.5 7.5l3 3 6-7', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
         : s('path', { d: 'M3.5 7h7', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' })),
    h('span', { class: 'check-label' }, label),
    h('span', { class: 'sr' }, on ? ' — aktif' : ' — tidak aktif'),
    points != null ? h('span', { class: 'check-pts' }, on ? '+' + points : '0') : null);
}

export function notice(tone, strong, text) {
  return h('div', { class: 'notice' }, statusIcon(tone, 16), h('p', null, strong ? h('strong', null, strong + ' ') : null, text));
}

export function empty(text) {
  return h('p', { class: 'empty' }, text);
}
