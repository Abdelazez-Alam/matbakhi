// لوحة الإدارة (#/admin): صحة البيانات، عمليات جماعية، النسخ، التشخيص، السجل، الإعدادات، منطقة الخطر.
import { h, clear, debounce, openModal, confirmBox, toast, errMsg, todayStr } from './utils.js';
import { ENT, UNITS, sanitize } from './schema.js';
import { norm } from './logic.js';
import { stateBox, skeletons } from './ui.js';
import { analyze, summarize } from './health.js';
import { exportBackup, backupHistory } from './backup.js';
import { importFlow } from './importflow.js';
import { prefs, sanitizePrefs, WEEK_STARTS } from './prefs.js';
import { AUDIT_LABELS } from './store.js';
import { APP_VERSION, CACHE_VERSION, BUILD_DATE } from './version.js';
import { appCheckSiteKey, sentryDsn } from './env.js';
import { getErrors } from './monitor.js';
import { openEditor } from './views.js';

const NAMES = ['recipes', 'inventory', 'tools', 'plan'];
const TITLE = { recipes: 'title', inventory: 'name', tools: 'name' };
const MAX_SHOW = 200;
const fmtDate = (t) => { const d = t && t.toDate ? t.toDate() : null; return d ? d.toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '…'; };
const needOnline = () => { if (!navigator.onLine) { toast('هذه العملية تتطلب اتصالًا بالإنترنت', 'error'); return false; } return true; };

/* ---------- 1) صحة البيانات ---------- */
function healthPane(api) {
  let ran = false;
  const out = h('div', { class: 'issues' });
  const run = h('button', {
    type: 'button', class: 'btn primary', text: '▶️ تشغيل الفحص',
    onclick: () => { ran = true; NAMES.forEach((n) => api.loadAll(n)); refresh(); },
  });
  const fixBtn = (i) => {
    const f = i.fix;
    if (!f) return null;
    const label = { createStock: '＋ إنشاء في المخزون', addCategory: '＋ إضافة التصنيف', deletePlan: '🗑 حذف الوجبة', merge: '🔀 دمج' }[f.kind];
    return h('button', {
      type: 'button', class: 'btn ghost sm', text: label,
      onclick: async (ev) => {
        ev.currentTarget.disabled = true;
        try {
          if (f.kind === 'createStock') {
            const s = sanitize('inventory', { name: f.name, category: api.cats('inventory')[0], qty: 0, unit: UNITS.includes(f.unit) ? f.unit : 'قطعة', price: 0, minQty: 0, expiry: '', location: '', notes: '' });
            if (!s.ok) throw Object.assign(new Error('x'), { userMessage: Object.values(s.errors)[0] });
            await api.save('inventory', null, s.data);
          } else if (f.kind === 'addCategory') {
            const cur = api.cats(f.ent);
            if (cur.length >= 30) throw Object.assign(new Error('x'), { userMessage: 'بلغت الحد الأقصى 30 تصنيفًا' });
            const lists = {};
            Object.keys(ENT).forEach((e) => { lists[e] = api.cats(e); });
            lists[f.ent] = [...cur, f.name];
            await api.saveCats(lists);
          } else if (f.kind === 'deletePlan') {
            await api.remove('plan', f.id);
          } else if (f.kind === 'merge') {
            await api.mergeItems(f);
            return;
          }
          api.audit('fix', i.ent || '', i.id || '', i.title);
        } catch (e) { toast(errMsg(e), 'error'); ev.currentTarget.disabled = false; }
      },
    });
  };
  const openBtn = (i, d) => {
    if (!i.id || !i.ent || i.ent === 'plan' || !d[i.ent]) return null;
    const item = d[i.ent].find((x) => x.id === i.id);
    if (!item) return null;
    return h('button', { type: 'button', class: 'btn ghost sm', text: '✏️ فتح', onclick: () => openEditor(i.ent, item, (v) => api.save(i.ent, item.id, v), api) });
  };
  function refresh() {
    clear(out);
    if (!ran) { out.append(stateBox('🩺', 'فحص سلامة البيانات', 'يحمّل كل بياناتك (حتى 2000 لكل قسم) ثم يحلّلها محليًا. يُشغَّل بالزر لتوفير القراءات.')); return; }
    const d = {};
    for (const n of NAMES) {
      if (api.error(n)) { out.append(stateBox('⚠️', 'تعذر تحميل البيانات', api.error(n))); return; }
      d[n] = api.items(n);
      if (d[n] === null) { out.append(...skeletons(3)); return; }
    }
    const partial = NAMES.filter((n) => api.hasMore(n));
    const cats = {};
    Object.keys(ENT).forEach((e) => { cats[e] = api.cats(e); });
    const issues = analyze({ recipes: d.recipes, inventory: d.inventory, tools: d.tools, plan: d.plan, cats, today: todayStr() });
    const sm = summarize(issues);
    out.append(h('p', { class: sm.warn ? 'err' : 'muted', text: issues.length ? `⚠️ ${sm.warn} تحذير • ℹ️ ${sm.info} ملاحظة` : '✅ لا مشاكل. بياناتك سليمة.' }));
    if (partial.length) out.append(h('p', { class: 'muted', text: `تنبيه: لم تُحمَّل كل عناصر ${partial.join('، ')} (الحد 2000)، فقد تكون النتيجة جزئية.` }));
    issues.forEach((i) => out.append(h('div', { class: 'card panel issue ' + i.sev },
      h('div', {}, h('b', { text: (i.sev === 'warn' ? '⚠️ ' : 'ℹ️ ') + i.title }), h('small', { class: 'muted', text: i.detail })),
      h('div', { class: 'row wrap' }, fixBtn(i), openBtn(i, d)))));
  }
  return { node: h('div', {}, h('div', { class: 'row wrap' }, run), out), refresh };
}

/* ---------- 2) عمليات جماعية ---------- */
function bulkPane(api) {
  let ent = 'inventory';
  let q = '';
  const sel = new Set();
  const entSel = h('select', { 'aria-label': 'القسم' }, ['recipes', 'inventory', 'tools'].map((k) => h('option', { value: k, text: `${ENT[k].icon} ${ENT[k].plural}`, selected: k === ent })));
  const search = h('input', { type: 'search', placeholder: 'بحث بالاسم…', maxLength: 60, 'aria-label': 'بحث' });
  const info = h('b', { class: 'muted' });
  const body = h('div', { class: 'tbl' });
  const catSel = h('select', { 'aria-label': 'التصنيف' });
  const unitSel = h('select', { 'aria-label': 'الوحدة' }, UNITS.map((u) => h('option', { value: u, text: u })));
  const price = h('input', { type: 'number', min: 0, max: 1000000, step: '0.01', placeholder: 'السعر', 'aria-label': 'السعر', inputMode: 'decimal' });
  const invOnly = [];

  const visible = () => (api.items(ent) || []).filter((x) => !q || norm(x[TITLE[ent]]).includes(norm(q)));
  const chosen = () => (api.items(ent) || []).filter((x) => sel.has(x.id));

  async function apply(label, patch, extra = '') {
    const rows = chosen();
    if (!rows.length) { toast('حدّد عناصر أولًا', 'error'); return; }
    const names = rows.slice(0, 3).map((x) => x[TITLE[ent]]).join('، ');
    if (!(await confirmBox(`${label} لـ ${rows.length} عنصرًا (${names}${rows.length > 3 ? '…' : ''}). ${extra}متابعة؟`, { okText: 'تنفيذ', danger: patch === 'trash' }))) return;
    try {
      if (patch === 'trash') await api.bulkDelete(rows.map((x) => ({ ent, id: x.id })));
      else await api.bulkUpdate(rows.map((x) => ({ ent, id: x.id, patch })), `${label} (${rows.length})`);
      sel.clear(); render();
    } catch (e) { toast(errMsg(e), 'error'); }
  }
  const actBtn = (text, fn, cls = 'ghost') => h('button', { type: 'button', class: `btn ${cls} sm`, text, onclick: fn });
  const bCat = actBtn('تطبيق التصنيف', () => apply('تغيير التصنيف', { category: catSel.value }));
  const bUnit = actBtn('تطبيق الوحدة', () => apply('تغيير الوحدة', { unit: unitSel.value }, 'لا تُحوَّل الكميات الحالية. '));
  const bPrice = actBtn('تطبيق السعر', () => {
    const v = Number(price.value);
    if (price.value === '' || !Number.isFinite(v) || v < 0 || v > 1000000) { toast('سعر غير صالح', 'error'); return; }
    apply('تغيير السعر', { price: v });
  });
  const bDel = actBtn('🗑 نقل إلى السلة', () => apply('نقل إلى السلة', 'trash'), 'danger');
  invOnly.push(unitSel, bUnit, price, bPrice);

  function fillCats() {
    clear(catSel);
    api.cats(ent).forEach((c) => catSel.append(h('option', { value: c, text: c })));
    invOnly.forEach((el) => { el.hidden = ent !== 'inventory'; });
  }
  function render() {
    clear(body);
    const all = api.items(ent);
    if (all === null) { body.append(...skeletons(3)); return; }
    const list = visible();
    info.textContent = `المحدد: ${sel.size} • المعروض: ${Math.min(list.length, MAX_SHOW)} من ${list.length}`;
    if (!list.length) { body.append(stateBox('🔍', 'لا نتائج', 'غيّر البحث أو القسم')); return; }
    const all0 = h('input', { type: 'checkbox', 'aria-label': 'تحديد المعروض', checked: list.slice(0, MAX_SHOW).every((x) => sel.has(x.id)),
      onchange: (e) => { list.slice(0, MAX_SHOW).forEach((x) => (e.target.checked ? sel.add(x.id) : sel.delete(x.id))); render(); } });
    body.append(h('label', { class: 'trow head' }, all0, h('span', { text: 'تحديد المعروض' })));
    list.slice(0, MAX_SHOW).forEach((x) => body.append(h('label', { class: 'trow' },
      h('input', { type: 'checkbox', checked: sel.has(x.id), onchange: (e) => { if (e.target.checked) sel.add(x.id); else sel.delete(x.id); render(); } }),
      h('span', { text: x[TITLE[ent]] }), h('small', { class: 'muted', text: x.category + (ent === 'inventory' ? ` • ${x.unit}${x.price ? ` • ${x.price}` : ''}` : '') }))));
    if (list.length > MAX_SHOW) body.append(h('p', { class: 'muted', text: 'اضيّق البحث لعرض الباقي.' }));
  }
  entSel.addEventListener('change', () => { ent = entSel.value; sel.clear(); fillCats(); render(); });
  search.addEventListener('input', debounce(() => { q = search.value; render(); }, 200));
  fillCats();
  const node = h('div', {},
    h('div', { class: 'row wrap' }, entSel, search, info),
    h('div', { class: 'row wrap bar' }, catSel, bCat, unitSel, bUnit, price, bPrice, bDel),
    h('p', { class: 'muted', text: 'كل عملية بتأكيد ومعاينة، والحذف إلى السلة قابل للاسترجاع.' }), body);
  return { node, refresh: render, show: () => { fillCats(); render(); } };
}

/* ---------- 3) النسخ والاستعادة ---------- */
function backupPane(api) {
  const hist = h('ul', { class: 'imp-list' });
  const renderHist = () => {
    clear(hist);
    const l = backupHistory().slice().reverse();
    if (!l.length) hist.append(h('li', { class: 'muted', text: 'لا نسخ مسجّلة على هذا الجهاز.' }));
    l.forEach((x) => { const c = x.counts || {}; hist.append(h('li', { text: `${new Date(x.t).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })} — وصفات ${c.recipes ?? 0}، مخزون ${c.inventory ?? 0}، أدوات ${c.tools ?? 0}، مخطط ${c.plan ?? 0}` })); });
  };
  const exp = h('button', {
    type: 'button', class: 'btn primary', text: '⬇️ تصدير نسخة كاملة',
    onclick: async () => { exp.disabled = true; try { await exportBackup(api); toast('تم التصدير ✅', 'ok'); renderHist(); } catch (e) { toast(errMsg(e), 'error'); } finally { exp.disabled = false; } },
  });
  renderHist();
  return {
    node: h('div', {}, h('div', { class: 'row wrap' }, exp, h('button', { type: 'button', class: 'btn ghost', text: '⬆️ استيراد (بمعاينة)', onclick: () => importFlow(api) })),
      h('p', { class: 'muted', text: 'النسخة (v3) تشمل الوصفات والمخزون والأدوات والمخطط والتصنيفات والإعدادات. الاستيراد يعرض معاينة جافة قبل أي كتابة.' }),
      h('h3', { text: 'سجل النسخ على هذا الجهاز' }), hist),
    show: renderHist,
  };
}

/* ---------- 4) التشخيص ---------- */
function diagPane(api) {
  const info = h('ul', { class: 'imp-list' });
  const probeOut = h('ul', { class: 'imp-list' });
  async function fill() {
    clear(info);
    let caches_ = [];
    try { caches_ = (await caches.keys()).filter((k) => k.startsWith('matbakhi-')); } catch { /* تجاهل */ }
    const rows = [
      ['الإصدار', `${APP_VERSION} (${CACHE_VERSION} • ${BUILD_DATE})`], ['الاتصال', navigator.onLine ? 'متصل' : 'غير متصل'], ['كتابات معلقة', api.pending() ? 'نعم' : 'لا'],
      ['Service Worker', navigator.serviceWorker && navigator.serviceWorker.controller ? 'يعمل' : 'غير مفعّل'], ['الكاش', caches_.join('، ') || '—'],
      ['App Check', appCheckSiteKey ? 'مفعّل' : 'معطّل'], ['Sentry', sentryDsn ? 'مفعّل' : 'معطّل'], ['أخطاء محلية', String(getErrors().length)],
    ];
    rows.forEach(([k, v]) => info.append(h('li', {}, h('b', { text: k + ': ' }), h('span', { text: v }))));
  }
  const probe = async (write) => {
    if (!needOnline()) return;
    if (write && !(await confirmBox('سيُنشأ مستند مؤقت في كل قسم ثم يُحذف فورًا لاختبار قواعد الكتابة. متابعة؟', { okText: 'تشغيل' }))) return;
    clear(probeOut); probeOut.append(h('li', { text: '… جارٍ الفحص' }));
    try {
      const res = await api.probe(write);
      clear(probeOut);
      res.forEach((r) => probeOut.append(h('li', { class: r.ok ? '' : 'err', text: `${r.ok ? '✅' : '❌'} ${r.name}${r.ok ? '' : ` — ${r.err}`}` })));
      if (res.some((r) => !r.ok)) probeOut.append(h('li', { class: 'muted', text: 'إن ظهر permission-denied فانشر آخر firestore.rules من Firebase Console ← Firestore ← Rules.' }));
    } catch (e) { clear(probeOut); toast(errMsg(e), 'error'); }
  };
  const btn = (t, fn, cls = 'ghost') => h('button', { type: 'button', class: `btn ${cls} sm`, text: t, onclick: fn });
  const node = h('div', {}, info, h('div', { class: 'row wrap' },
    btn('🔄 تحديث', fill),
    btn('🧹 مسح كاش التطبيق وإعادة التحميل', async () => {
      if (!(await confirmBox('سيُمسح كاش التطبيق ويُلغى Service Worker ثم تُعاد الصفحة. بياناتك آمنة.', { okText: 'متابعة' }))) return;
      try { for (const k of await caches.keys()) if (k.startsWith('matbakhi-')) await caches.delete(k); const regs = await navigator.serviceWorker.getRegistrations(); for (const r of regs) await r.unregister(); } catch { /* تجاهل */ }
      location.reload();
    }),
    btn('🗄 مسح كاش البيانات المحلي', async () => {
      if (!(await confirmBox('سيُمسح كاش Firestore المحلي وتُعاد الصفحة وتنزل البيانات من الخادم من جديد. يتطلب اتصالًا ولا كتابات معلقة.', { okText: 'متابعة' }))) return;
      if (!needOnline()) return;
      try { await api.clearLocalCache(); location.reload(); } catch (e) { toast(errMsg(e), 'error'); }
    })),
  h('h3', { text: 'فحص قواعد الأمان' }),
  h('div', { class: 'row wrap' }, btn('فحص القراءة', () => probe(false)), btn('فحص القراءة والكتابة', () => probe(true))), probeOut);
  fill();
  return { node, show: fill };
}

/* ---------- 5) سجل التدقيق ---------- */
function auditPane(api) {
  const list = h('ul', { class: 'imp-list' });
  async function load() {
    clear(list); list.append(h('li', { class: 'muted', text: '… جارٍ التحميل' }));
    try {
      const rows = await api.fetchAudit();
      clear(list);
      if (!rows.length) list.append(h('li', { class: 'muted', text: 'لا سجلات بعد.' }));
      rows.forEach((r) => list.append(h('li', { text: `${fmtDate(r.at)} — ${AUDIT_LABELS[r.action] || r.action}${r.ent ? ` (${ENT[r.ent] ? ENT[r.ent].plural : r.ent})` : ''}${r.label ? `: ${r.label}` : ''}` })));
    } catch (e) { clear(list); list.append(h('li', { class: 'err', text: errMsg(e) })); }
  }
  return { node: h('div', {}, h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'btn ghost sm', text: '🔄 تحديث', onclick: load }), h('small', { class: 'muted', text: 'آخر 60 عملية • السجل للإضافة فقط' })), list), show: load };
}

/* ---------- 6) إعدادات التشغيل ---------- */
function settingsPane(api) {
  const f = {
    currency: h('input', { type: 'text', maxLength: 8, placeholder: 'مثال: ج.م', 'aria-label': 'العملة' }),
    expiryDays: h('input', { type: 'number', min: 1, max: 60, 'aria-label': 'أيام تنبيه الصلاحية' }),
    shopMultiplier: h('input', { type: 'number', min: 1, max: 5, step: '0.5', 'aria-label': 'مضاعف التسوق' }),
    weekStart: h('select', { 'aria-label': 'بداية الأسبوع' }, WEEK_STARTS.map(([d, l]) => h('option', { value: String(d), text: l }))),
    defaultServings: h('input', { type: 'number', min: 1, max: 100, 'aria-label': 'عدد الأشخاص الافتراضي' }),
  };
  const err = h('div', { class: 'err', role: 'alert' });
  const fill = () => { Object.entries(f).forEach(([k, el]) => { el.value = String(prefs[k]); }); };
  const field = (label, el, hint) => h('div', { class: 'field' }, h('label', { text: label }), el, hint ? h('small', { class: 'muted', text: hint }) : null);
  const save = h('button', { type: 'submit', class: 'btn primary', text: 'حفظ' });
  const form = h('form', { class: 'form', novalidate: true },
    field('العملة (تظهر بعد الأسعار)', f.currency), field('تنبيه قرب الانتهاء (أيام)', f.expiryDays),
    field('مضاعف هدف التسوق', f.shopMultiplier, 'الكمية المستهدفة بعد الشراء = حد التنبيه × المضاعف'),
    field('بداية الأسبوع', f.weekStart), field('عدد الأشخاص الافتراضي للوصفة', f.defaultServings), err, h('div', { class: 'row' }, save));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const s = sanitizePrefs({ currency: f.currency.value, expiryDays: f.expiryDays.value, shopMultiplier: f.shopMultiplier.value, weekStart: f.weekStart.value, defaultServings: f.defaultServings.value });
    if (!s.ok) { err.textContent = Object.values(s.errors).join(' • '); return; }
    err.textContent = ''; save.disabled = true;
    try { await api.saveSettings(s.data); } catch (ex) { toast(errMsg(ex), 'error'); } finally { save.disabled = false; }
  });
  fill();
  return { node: form, show: fill };
}

/* ---------- 7) منطقة الخطر ---------- */
const WORD = 'مسح';
function dangerPane(api) {
  const btn = h('button', {
    type: 'button', class: 'btn danger', text: '🗑 مسح كل البيانات نهائيًا',
    onclick: async () => {
      if (!needOnline()) return;
      if (!(await confirmBox('سيُصدَّر نسخة احتياطية كاملة أولًا (إلزامي) ثم تُطلب كتابة كلمة تأكيد. متابعة؟', { okText: 'تصدير ومتابعة', danger: true }))) return;
      btn.disabled = true;
      try { await exportBackup(api); } catch (e) { toast('تعذر التصدير فأُلغي المسح: ' + errMsg(e), 'error'); btn.disabled = false; return; }
      const input = h('input', { type: 'text', 'aria-label': 'كلمة التأكيد', autocomplete: 'off', dir: 'rtl' });
      const go = h('button', { type: 'button', class: 'btn danger', text: 'مسح نهائي', disabled: true });
      const body = h('div', { class: 'form' }, h('p', { text: `سيُحذف نهائيًا: الوصفات والمخزون والأدوات والمخطط والتصنيفات (الإعدادات وسجل التدقيق يبقيان). اكتب «${WORD}» للتأكيد.` }), input,
        h('div', { class: 'row' }, go, h('button', { type: 'button', class: 'btn ghost', text: 'إلغاء', onclick: () => m.close() })));
      input.addEventListener('input', () => { go.disabled = input.value.trim() !== WORD; });
      const m = openModal('تأكيد المسح الشامل', body, { onClose: () => { btn.disabled = false; } });
      go.addEventListener('click', async () => {
        if (input.value.trim() !== WORD) return;
        go.disabled = true;
        try { const n = await api.wipeAll(); toast(`تم مسح ${n} مستند`, 'ok'); m.close(); } catch (e) { toast(errMsg(e), 'error'); go.disabled = false; }
      });
    },
  });
  return { node: h('div', {}, h('p', { class: 'err', text: 'عملية لا يمكن التراجع عنها. تُنفَّذ بعد تصدير نسخة احتياطية تلقائيًا وتأكيد بكتابة كلمة.' }), btn) };
}

/* ---------- الهيكل ---------- */
const TABS = [['health', '🩺 الصحة', healthPane], ['bulk', '🧰 جماعية', bulkPane], ['backup', '💾 النسخ', backupPane], ['diag', '🔧 التشخيص', diagPane],
  ['audit', '📜 السجل', auditPane], ['settings', '⚙️ الإعدادات', settingsPane], ['danger', '⚠️ الخطر', dangerPane]];

export function adminView(api) {
  const panes = {};
  let active = 'health';
  const bar = h('div', { class: 'admin-tabs', role: 'tablist' });
  const host = h('div', { class: 'card panel admin-pane' });
  const btns = {};
  const select = (k) => {
    active = k;
    Object.entries(btns).forEach(([n, b]) => { b.setAttribute('aria-selected', String(n === k)); });
    clear(host);
    if (!panes[k]) panes[k] = TABS.find((t) => t[0] === k)[2](api);
    host.append(panes[k].node);
    if (panes[k].show) panes[k].show();
    if (panes[k].refresh) panes[k].refresh();
  };
  TABS.forEach(([k, label]) => { btns[k] = h('button', { type: 'button', role: 'tab', class: 'btn ghost sm', text: label, onclick: () => select(k) }); bar.append(btns[k]); });
  const node = h('section', { class: 'view' },
    h('div', { class: 'view-head' }, h('h1', { text: '🛠 لوحة الإدارة' }), h('a', { class: 'btn ghost sm', href: '#/settings', text: '← الإعدادات' })), bar, host);
  select(active);
  return { node, refresh() { const p = panes[active]; if (p && p.refresh) p.refresh(); } };
}

