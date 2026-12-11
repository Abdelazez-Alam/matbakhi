// عناصر واجهة مشتركة بين الشاشات.
import { h } from './utils.js';
import { prefs } from './prefs.js';

export { isLow } from './logic.js';
export const chip = (t, cls = '') => h('span', { class: 'chip ' + cls, text: t });
export const fmtQty = (n) => String(Math.round(n * 100) / 100);
export const fmtMoney = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n) + (prefs.currency ? ` ${prefs.currency}` : '');

export function stateBox(icon, title, msg, ...actions) {
  return h('div', { class: 'state' }, h('div', { class: 'state-ico', text: icon }), h('h3', { text: title }), msg ? h('p', { text: msg }) : null, actions);
}

export function skeletons(n = 6) {
  return Array.from({ length: n }, (_, i) => { const s = h('div', { class: 'skel' }); s.style.setProperty('--i', i); return s; });
}
