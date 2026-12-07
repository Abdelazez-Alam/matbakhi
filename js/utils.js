export const IMG_MAX = 120000;
export const $ = (s, r = document) => r.querySelector(s);

// بناء DOM آمن: النصوص دائمًا عبر textContent (لا innerHTML إطلاقًا).
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) {
      if (typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k in e && k !== 'list' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}

export const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };

export function debounce(fn, ms = 150) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

const pad = (n) => String(n).padStart(2, '0');
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export function daysUntil(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date();
  const a = new Date(y, m - 1, d).getTime();
  const b = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  return Math.round((a - b) / 86400000);
}

export function toast(msg, type = 'info', action) {
  const box = $('#toasts');
  if (!box) return;
  const t = h('div', { class: `toast ${type}`, role: 'status' }, h('span', { text: msg }));
  const hide = () => { t.classList.add('out'); setTimeout(() => t.remove(), 300); };
  if (action) t.append(h('button', { type: 'button', class: 'toast-act', text: action.text, onclick: () => { hide(); action.run(); } }));
  box.append(t);
  setTimeout(hide, action ? 7000 : 3500);
}

export function errMsg(err) {
  const c = err && err.code ? String(err.code) : '';
  if (c.includes('permission-denied')) return 'تم رفض العملية بواسطة قواعد الأمان';
  if (c.includes('unavailable') || c.includes('network')) return 'تعذر الاتصال بالخادم';
  if (c.includes('resource-exhausted')) return 'تم تجاوز الحصة المجانية اليومية';
  return err && err.userMessage ? err.userMessage : 'حدث خطأ غير متوقع';
}

const modals = new Set();
export const closeModals = () => [...modals].reverse().forEach((c) => c());

export function openModal(title, content, { wide = false, onClose } = {}) {
  const prev = document.activeElement;
  const back = h('div', { class: 'modal-back' });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    modals.delete(close);
    document.removeEventListener('keydown', onKey);
    back.classList.add('closing');
    if (!document.querySelector('.modal-back:not(.closing)')) document.body.classList.remove('lock');
    setTimeout(() => back.remove(), 180);
    if (prev && prev.focus) prev.focus();
    if (onClose) onClose();
  };
  // Escape يغلق النافذة العليا فقط.
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    const stack = document.querySelectorAll('.modal-back:not(.closing)');
    if (stack[stack.length - 1] === back) close();
  };
  const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'modal-head' },
      h('h2', { text: title }),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'إغلاق', text: '✕', onclick: close })),
    h('div', { class: 'modal-body' }, content));
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  back.append(box);
  document.body.append(back);
  document.body.classList.add('lock');
  document.addEventListener('keydown', onKey);
  modals.add(close);
  // في تأكيد الحذف يذهب التركيز إلى «إلغاء».
  const f = box.querySelector('input,select,textarea,button.primary') || box.querySelector('.modal-body button');
  if (f) f.focus();
  return { close };
}

export function confirmBox(message, { okText = 'تأكيد', danger = false } = {}) {
  return new Promise((resolve) => {
    let m;
    const body = h('div', { class: 'confirm' },
      h('p', { text: message }),
      h('div', { class: 'row end' },
        h('button', { type: 'button', class: 'btn ghost', text: 'إلغاء', onclick: () => m.close() }),
        h('button', { type: 'button', class: 'btn ' + (danger ? 'danger' : 'primary'), text: okText, onclick: () => { resolve(true); m.close(); } })));
    m = openModal('تأكيد', body, { onClose: () => resolve(false) });
  });
}

export async function compressImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw Object.assign(new Error('type'), { userMessage: 'نوع الصورة غير مدعوم (JPG/PNG/WebP)' });
  if (file.size > 8 * 1024 * 1024) throw Object.assign(new Error('size'), { userMessage: 'الصورة كبيرة جدًا (الحد 8MB)' });
  const bmp = await createImageBitmap(file);
  let max = 640;
  let q = 0.72;
  for (let i = 0; i < 7; i++) {
    const r = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * r));
    c.height = Math.max(1, Math.round(bmp.height * r));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; // JPEG بلا شفافية: خلفية بيضاء بدل السوداء
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', q);
    if (url.length <= IMG_MAX) { if (bmp.close) bmp.close(); return url; }
    max *= 0.8;
    q = Math.max(0.4, q - 0.05);
  }
  throw Object.assign(new Error('compress'), { userMessage: 'تعذر ضغط الصورة، جرّب صورة أصغر' });
}
