import {
  configured, auth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, signOut,
} from './firebase.js';
import { $, h, clear, toast, errMsg, closeModals } from './utils.js';
import * as store from './store.js';
import { CATS } from './schema.js';
import { dashboardView, listView, settingsView } from './views.js';
import { planView, shoppingView } from './planner.js';
import { adminView } from './admin.js';
import { applyPrefs } from './prefs.js';
import { APP_VERSION } from './version.js';
import { initMonitor } from './monitor.js';

initMonitor();
const root = $('#root');
const emptyData = () => ({ recipes: null, inventory: null, tools: null, plan: null });
const LIMIT0 = 300; // تحميل أولي لكل قسم، وزر «تحميل المزيد» يزيده
const STEP = 300;
const MAXL = 2000;
const state = { user: null, data: emptyData(), err: {}, pending: {}, lim: {}, cats: null, catErr: false, settings: null, unsub: null };
let unsubs = {};
let current = null;
let raf = 0;

/* ---------- خلفية متحركة + سمة ---------- */
(function bg() {
  const box = $('#bg');
  ['🍳', '🥕', '🍅', '🧅', '🥑', '🍋', '🌶️', '🥖', '🧄', '🍄'].forEach((e, i) => {
    const s = h('span', { class: 'float', text: e });
    s.style.setProperty('--x', `${(i * 37 + 6) % 94}%`);
    s.style.setProperty('--d', `${26 + (i % 5) * 7}s`);
    s.style.setProperty('--dl', `${-(i * 4.3)}s`);
    s.style.setProperty('--s', `${1.4 + (i % 4) * 0.5}rem`);
    box.append(s);
  });
  try { const t = localStorage.getItem('theme'); if (t) document.documentElement.dataset.theme = t; } catch { /* تجاهل */ }
})();
function toggleTheme() {
  const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('theme', t); } catch { /* تجاهل */ }
}
function updateSync() {
  const el = $('#sync');
  if (!el) return;
  const pend = Object.values(state.pending).some(Boolean);
  const [ico, txt] = !navigator.onLine ? ['🟠', 'غير متصل'] : pend ? ['🔄', 'مزامنة…'] : ['🟢', 'متزامن'];
  el.title = txt;
  el.setAttribute('aria-label', txt);
  el.firstChild.textContent = ico;
  el.lastChild.textContent = txt;
}
const syncOffline = () => { $('#offline').hidden = navigator.onLine; updateSync(); };
addEventListener('online', syncOffline);
addEventListener('offline', syncOffline);
syncOffline();

/* ---------- واجهة البيانات للشاشات ---------- */
// true = أكده الخادم، false = ما زال معلقًا (أي فشل لاحق يظهر كتنبيه)
const settle = (p) => {
  let late = false;
  const guarded = p.then(() => true, (e) => { if (!late) throw e; toast(errMsg(e), 'error'); return false; });
  const timeout = new Promise((r) => setTimeout(() => { late = true; r(false); }, navigator.onLine ? 4000 : 0));
  return Promise.race([guarded, timeout]);
};
const ms = (t) => (t && t.toMillis ? t.toMillis() : 0);
const TITLE = { recipes: 'title', inventory: 'name', tools: 'name', plan: 'title' };
const labelOf = (ent, id) => { const it = (state.data[ent] || []).find((x) => x.id === id); return it ? it[TITLE[ent]] : ''; };
const audit = (a, ent, id, label) => { if (state.user) store.audit(state.user.uid, a, ent, id, label); };
const api = {
  audit,
  items: (n) => state.data[n] && (n === 'plan' ? state.data[n] : state.data[n].filter((x) => !x.deletedAt)),
  trash: () => ['recipes', 'inventory', 'tools']
    .flatMap((ent) => (state.data[ent] || []).filter((x) => x.deletedAt).map((item) => ({ ent, item })))
    .sort((a, b) => ms(b.item.deletedAt) - ms(a.item.deletedAt)),
  hasMore: (n) => !!state.data[n] && state.data[n].length >= state.lim[n] && state.lim[n] < MAXL,
  more(n) { state.lim[n] = Math.min(MAXL, state.lim[n] + STEP); subscribe(n); },
  loadAll(n) { if (api.hasMore(n)) { state.lim[n] = MAXL; subscribe(n); } },
  fetchAll: (n) => store.fetchAll(state.user.uid, n),
  cats: (n) => { const c = state.cats && state.cats[n]; return Array.isArray(c) && c.length ? c : CATS[n]; },
  catsError: () => state.catErr,
  async saveCats(lists) {
    const done = await settle(store.saveCats(state.user.uid, lists));
    toast(done ? 'تم الحفظ ✅' : 'محفوظ محليًا، بانتظار المزامنة', 'ok');
  },
  async renameCat(ent, from, to, lists) {
    const done = await settle(store.renameCategory(state.user.uid, ent, state.data[ent] || [], from, to, lists));
    audit('rename_category', ent, '', `${from} ← ${to}`);
    toast(done ? 'تم التعديل ✅' : 'محفوظ محليًا، بانتظار المزامنة', 'ok');
  },
  error: (n) => state.err[n] || null,
  email: () => (state.user && state.user.email) || '',
  async save(ent, id, data) {
    const uid = state.user.uid;
    const done = await settle(id ? store.update(uid, ent, id, data) : store.create(uid, ent, data));
    toast(done ? 'تم الحفظ ✅' : 'محفوظ محليًا، بانتظار المزامنة', 'ok');
  },
  async patch(ent, id, partial) {
    try { await settle(store.update(state.user.uid, ent, id, partial)); } catch (e) { toast(errMsg(e), 'error'); }
  },
  // حذف ناعم مع «تراجع»؛ المخطط يُحذف مباشرة (لا يحتاج سلة).
  async remove(ent, id) {
    const uid = state.user.uid;
    try {
      if (ent === 'plan') { await settle(store.remove(uid, 'plan', id)); toast('تم الحذف', 'ok'); return; }
      const label = labelOf(ent, id);
      const done = await settle(store.softDelete(uid, ent, id));
      audit('delete', ent, id, label);
      toast(done ? 'نُقل إلى السلة' : 'نُقل إلى السلة محليًا، بانتظار المزامنة', 'ok', { text: 'تراجع', run: () => api.restore(ent, id) });
    } catch (e) { toast(errMsg(e), 'error'); }
  },
  async restore(ent, id) {
    try { await settle(store.restore(state.user.uid, ent, id)); audit('restore', ent, id, labelOf(ent, id)); toast('تم الاسترجاع ✅', 'ok'); } catch (e) { toast(errMsg(e), 'error'); }
  },
  async purge(ent, id) {
    try { const label = labelOf(ent, id); await settle(store.remove(state.user.uid, ent, id)); audit('purge', ent, id, label); toast('حُذف نهائيًا', 'ok'); } catch (e) { toast(errMsg(e), 'error'); }
  },
  async emptyTrash() {
    try {
      await settle(store.removeMany(state.user.uid, api.trash().map(({ ent, item }) => ({ ent, id: item.id }))));
      audit('empty_trash', '', '', '');
      toast('أُفرغت السلة', 'ok');
    } catch (e) { toast(errMsg(e), 'error'); }
  },
  async cook(updates) {
    const done = await settle(store.cook(state.user.uid, updates));
    audit('cook', 'inventory', '', `${updates.length} صنف`);
    toast(done ? 'تم الخصم من المخزون ✅' : 'خُصم محليًا، بانتظار المزامنة', 'ok');
  },
  importMany: (rows) => {
    if (!navigator.onLine) return Promise.reject(Object.assign(new Error('offline'), { userMessage: 'الاستيراد يتطلب اتصالًا بالإنترنت' }));
    return store.importMany(state.user.uid, rows);
  },
  logout: () => signOut(auth),

  /* ---- الإدارة ---- */
  settings: () => state.settings,
  pending: () => Object.values(state.pending).some(Boolean),
  async saveSettings(d) {
    const done = await settle(store.saveSettings(state.user.uid, d));
    toast(done ? 'تم حفظ الإعدادات ✅' : 'محفوظ محليًا، بانتظار المزامنة', 'ok');
  },
  fetchAudit: () => store.fetchAudit(state.user.uid),
  async bulkUpdate(rows, label) {
    const done = await settle(store.bulkUpdate(state.user.uid, rows));
    audit('bulk_update', '', '', label);
    toast(done ? `تم تعديل ${rows.length} ✅` : 'محفوظ محليًا، بانتظار المزامنة', 'ok');
  },
  async bulkDelete(rows) {
    const done = await settle(store.bulkSoftDelete(state.user.uid, rows));
    audit('bulk_delete', rows[0] ? rows[0].ent : '', '', `${rows.length} عنصر`);
    toast(done ? `نُقل ${rows.length} إلى السلة` : 'نُقل محليًا، بانتظار المزامنة', 'ok', { text: 'السلة', run: () => { location.hash = '#/settings'; } });
  },
  async mergeItems(fix) {
    const done = await settle(store.mergeItems(state.user.uid, fix));
    audit('merge', fix.ent, fix.keepId, `${fix.dupeIds.length} مكرر`);
    toast(done ? 'تم الدمج ✅ (المكررات في السلة)' : 'دُمج محليًا، بانتظار المزامنة', 'ok');
  },
  probe: (write) => store.probeRules(state.user.uid, { write }),
  async wipeAll() {
    const n = await store.wipeAll(state.user.uid);
    audit('wipe', '', '', `${n} مستند`);
    return n;
  },
  async clearLocalCache() {
    if (api.pending()) throw Object.assign(new Error('pending'), { userMessage: 'توجد كتابات لم تُزامَن بعد، انتظر ثم أعد المحاولة' });
    await store.clearLocalCache();
  },
};

function schedule() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => { updateSync(); if (current) current.refresh(); });
}

function subscribe(n) {
  if (unsubs[n]) unsubs[n]();
  unsubs[n] = store.subscribeEntity(state.user.uid, n, state.lim[n],
    (name, items, pend) => { state.data[name] = items; state.pending[name] = pend; delete state.err[name]; schedule(); },
    (name, e) => { state.err[name] = errMsg(e); schedule(); });
}

/* ---------- شاشة الإعداد الأولي ---------- */
function setupView() {
  root.append(h('main', { class: 'auth' }, h('div', { class: 'card glass pop' },
    h('h1', { text: '🔧 إعداد Firebase مطلوب' }),
    h('p', { text: 'افتح js/firebase-config.js واستبدل القيم بإعدادات مشروعك من Firebase Console، ثم أعد تحميل الصفحة. التفاصيل في README.md.' }))));
}

/* ---------- المصادقة ---------- */
const AUTH_ERR = {
  'auth/invalid-credential': 'البريد أو كلمة المرور غير صحيحة',
  'auth/wrong-password': 'البريد أو كلمة المرور غير صحيحة',
  'auth/user-not-found': 'البريد أو كلمة المرور غير صحيحة',
  'auth/invalid-email': 'بريد إلكتروني غير صالح',
  'auth/email-already-in-use': 'تعذر إنشاء الحساب بهذه البيانات',
  'auth/weak-password': 'كلمة المرور ضعيفة (8 أحرف على الأقل)',
  'auth/too-many-requests': 'محاولات كثيرة، حاول لاحقًا',
  'auth/network-request-failed': 'تعذر الاتصال بالشبكة',
};
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

function authView() {
  clear(root);
  let register = false;
  const email = h('input', { type: 'email', autocomplete: 'email', maxLength: 120, dir: 'ltr', required: true });
  const pass = h('input', { type: 'password', autocomplete: 'current-password', minLength: 8, maxLength: 128, dir: 'ltr', required: true });
  const pass2 = h('input', { type: 'password', autocomplete: 'new-password', maxLength: 128, dir: 'ltr' });
  const row2 = h('div', { class: 'field' }, h('label', { text: 'تأكيد كلمة المرور' }), pass2);
  row2.hidden = true;
  const err = h('div', { class: 'err', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn primary block', text: 'دخول' });
  const switchBtn = h('button', { type: 'button', class: 'link', text: 'ليس لديك حساب؟ إنشاء حساب' });
  const reset = h('button', { type: 'button', class: 'link', text: 'نسيت كلمة المرور؟' });
  const title = h('h1', { text: '🍳 مطبخي' });

  const setMode = (r) => {
    register = r;
    row2.hidden = !r;
    pass.autocomplete = r ? 'new-password' : 'current-password';
    submit.textContent = r ? 'إنشاء الحساب' : 'دخول';
    switchBtn.textContent = r ? 'لديك حساب؟ تسجيل الدخول' : 'ليس لديك حساب؟ إنشاء حساب';
    reset.hidden = r;
    err.textContent = '';
  };
  switchBtn.addEventListener('click', () => setMode(!register));
  reset.addEventListener('click', async () => {
    if (!EMAIL_RE.test(email.value.trim())) { err.textContent = 'أدخل بريدك أولًا'; return; }
    try { await sendPasswordResetEmail(auth, email.value.trim()); } catch { /* لا نكشف وجود الحساب */ }
    toast('إن كان البريد مسجلًا ستصلك رسالة لإعادة التعيين', 'ok');
  });

  const form = h('form', { class: 'card glass pop auth-card', novalidate: true },
    title, h('p', { class: 'muted', text: 'وصفاتك ومخزونك وأدواتك في مكان واحد' }), h('small', { class: 'ver', text: `v${APP_VERSION}` }),
    h('div', { class: 'field' }, h('label', { text: 'البريد الإلكتروني' }), email),
    h('div', { class: 'field' }, h('label', { text: 'كلمة المرور' }), pass), row2, err, submit,
    h('div', { class: 'row between' }, switchBtn, reset));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const em = email.value.trim();
    if (!EMAIL_RE.test(em)) { err.textContent = 'بريد إلكتروني غير صالح'; return; }
    if (pass.value.length < 8 || pass.value.length > 128) { err.textContent = 'كلمة المرور من 8 إلى 128 حرفًا'; return; }
    if (register && pass.value !== pass2.value) { err.textContent = 'كلمتا المرور غير متطابقتين'; return; }
    submit.disabled = true; submit.classList.add('busy');
    try {
      if (register) await createUserWithEmailAndPassword(auth, em, pass.value);
      else await signInWithEmailAndPassword(auth, em, pass.value);
    } catch (ex) {
      err.textContent = AUTH_ERR[ex && ex.code] || 'تعذر إكمال العملية';
      submit.disabled = false; submit.classList.remove('busy');
    }
  });
  root.append(h('main', { class: 'auth' }, form));
}

/* ---------- الهيكل والتوجيه ---------- */
const VIEWS = {
  dash: () => dashboardView(api),
  recipes: () => listView('recipes', api),
  inventory: () => listView('inventory', api),
  tools: () => listView('tools', api),
  plan: () => planView(api),
  shopping: () => shoppingView(api),
  settings: () => settingsView(api),
  admin: () => adminView(api),
};
const NAV = [['dash', '🏠', 'الرئيسية'], ['recipes', '🍲', 'الوصفات'], ['inventory', '🥫', 'المخزون'], ['plan', '📅', 'المخطط'], ['shopping', '🛒', 'التسوق'], ['tools', '🔪', 'الأدوات'], ['settings', '⚙️', 'الإعدادات']];
let main;
let navLinks = {};

function shell() {
  clear(root);
  navLinks = {};
  const nav = h('nav', { class: 'tabs', 'aria-label': 'التنقل' }, NAV.map(([k, ico, lbl]) => {
    const a = h('a', { class: 'tab', href: `#/${k}` }, h('span', { class: 'ico', text: ico }), h('span', { text: lbl }));
    navLinks[k] = a;
    return a;
  }));
  main = h('main', { id: 'view' });
  root.append(
    h('header', { class: 'top' }, h('a', { class: 'brand', href: '#/dash', text: '🍳 مطبخي' }), h('small', { class: 'ver', text: `v${APP_VERSION}`, title: 'إصدار التطبيق' }), nav,
      h('span', { id: 'sync', class: 'sync', role: 'status' }, h('span', { class: 'dot' }), h('span', { class: 'lbl' })),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'تبديل السمة', text: '🌓', onclick: toggleTheme })),
    main);
}

function route() {
  if (!state.user || !main) return;
  const k = location.hash.replace(/^#\/?/, '') || 'dash';
  const name = VIEWS[k] ? k : 'dash';
  Object.entries(navLinks).forEach(([n, a]) => { if (n === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  clear(main);
  current = VIEWS[name]();
  current.node.classList.add('page-in');
  main.append(current.node);
  current.refresh();
  scrollTo(0, 0);
}
addEventListener('hashchange', () => { closeModals(); route(); });

function start(user) {
  state.user = user;
  state.cats = null; state.catErr = false; state.settings = null;
  applyPrefs(null);
  state.data = emptyData();
  state.pending = {};
  state.err = {};
  shell();
  updateSync();
  route();
  store.NAMES.forEach((n) => { state.lim[n] = LIMIT0; subscribe(n); });
  const u2 = store.subscribeCats(user.uid,
    (c) => { state.cats = c; state.catErr = false; schedule(); },
    () => { state.catErr = true; schedule(); });
  const u3 = store.subscribeSettings(user.uid,
    (s) => { state.settings = s; applyPrefs(s); schedule(); },
    () => { /* الإعدادات اختيارية: تبقى الافتراضية */ });
  state.unsub = () => { Object.values(unsubs).forEach((u) => u()); unsubs = {}; u2(); u3(); };
}

function stop() {
  closeModals();
  if (state.unsub) state.unsub();
  state.unsub = null; state.user = null; current = null; main = null;
  state.data = emptyData();
  state.pending = {};
  state.err = {};
  state.cats = null; state.catErr = false; state.settings = null;
  applyPrefs(null);
  authView();
}

if (!configured) setupView();
else {
  onAuthStateChanged(auth, (u) => {
    if (state.unsub) { state.unsub(); state.unsub = null; }
    if (u) start(u); else stop();
  });
}

if ('serviceWorker' in navigator) {
  addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      // نسخة جديدة جاهزة: تنبيه بإعادة التحميل لتطبيقها.
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) toast('يتوفر إصدار جديد من التطبيق', 'ok', { text: 'تحديث', run: () => location.reload() });
        });
      });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    } catch { /* تجاهل */ }
  });
}
