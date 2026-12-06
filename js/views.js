import { h, clear, debounce, daysUntil, openModal, confirmBox, toast, errMsg, compressImage } from './utils.js';
import { ENT, sanitize } from './schema.js';

const norm = (s) => String(s ?? '').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
const chip = (t, cls = '') => h('span', { class: 'chip ' + cls, text: t });
const STATUS_CLS = { 'ممتاز': 'ok', 'جيد': 'ok2', 'يحتاج صيانة': 'warn', 'معطل': 'bad' };
const isLow = (it) => it.minQty > 0 && it.qty <= it.minQty;
const fmtQty = (n) => String(Math.round(n * 100) / 100);

function stateBox(icon, title, msg, ...actions) {
  return h('div', { class: 'state' }, h('div', { class: 'state-ico', text: icon }), h('h3', { text: title }), msg ? h('p', { text: msg }) : null, actions);
}

function skeletons(n = 6) {
  return Array.from({ length: n }, (_, i) => { const s = h('div', { class: 'skel' }); s.style.setProperty('--i', i); return s; });
}

/* ---------- نموذج الإضافة/التعديل (مبني من المخطط) ---------- */
const catOpts = (ent, api, cur) => { const l = api.cats(ent); return cur && !l.includes(cur) ? [...l, cur] : l; };
const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 40);

export function openEditor(ent, item, onSave, api) {
  const E = ENT[ent];
  const getters = {};
  const errEls = {};
  const form = h('form', { class: 'form', novalidate: true });
  let m;

  for (const f of E.fields) {
    const cur = item ? item[f.k] : undefined;
    const isCat = f.k === 'category';
    const opts = isCat ? catOpts(ent, api, cur) : f.opts;
    const val = cur ?? (isCat ? opts[0] : f.def) ?? '';
    let input;
    let wrapCls = 'field';
    if (f.t === 'text' || f.t === 'date') {
      input = h('input', { type: f.t, maxLength: f.t === 'text' ? f.max : null, value: val });
      getters[f.k] = () => input.value;
    } else if (f.t === 'int' || f.t === 'num') {
      input = h('input', { type: 'number', min: f.min, max: f.max, step: f.t === 'int' ? '1' : 'any', inputMode: 'decimal', value: val });
      getters[f.k] = () => input.value;
    } else if (f.t === 'select') {
      input = h('select', {}, opts.map((o) => h('option', { value: o, text: o, selected: o === val })));
      getters[f.k] = () => input.value;
    } else if (f.t === 'textarea') {
      input = h('textarea', { rows: 4, maxLength: f.max, value: val });
      getters[f.k] = () => input.value;
    } else if (f.t === 'bool') {
      const cb = h('input', { type: 'checkbox', checked: !!val });
      input = h('label', { class: 'check' }, cb, h('span', { text: f.label }));
      getters[f.k] = () => cb.checked;
      wrapCls += ' inline';
    } else if (f.t === 'image') {
      let img = typeof cur === 'string' ? cur : '';
      const prev = h('img', { class: 'prev', alt: '' });
      prev.hidden = !img;
      if (img) prev.src = img;
      const file = h('input', {
        type: 'file', accept: 'image/jpeg,image/png,image/webp',
        onchange: async (e) => {
          const fl = e.target.files && e.target.files[0];
          if (!fl) return;
          try { img = await compressImage(fl); prev.src = img; prev.hidden = false; } catch (err) { toast(errMsg(err), 'error'); }
          e.target.value = '';
        },
      });
      const del = h('button', { type: 'button', class: 'btn ghost sm', text: 'إزالة الصورة', onclick: () => { img = ''; prev.hidden = true; prev.removeAttribute('src'); } });
      input = h('div', { class: 'img-pick' }, prev, file, del);
      getters[f.k] = () => img;
    } else if (f.t === 'list') {
      const rows = h('div', { class: 'rows' });
      const addRow = (n = '', q = '') => {
        const r = h('div', { class: 'row2' },
          h('input', { type: 'text', maxLength: 80, placeholder: 'المكوّن', 'aria-label': 'المكوّن', value: n }),
          h('input', { type: 'text', maxLength: 30, placeholder: 'الكمية', 'aria-label': 'الكمية', value: q }),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'حذف المكوّن', text: '✕', onclick: () => r.remove() }));
        rows.append(r);
      };
      const list = Array.isArray(cur) ? cur : [];
      list.forEach((x) => addRow(x.name, x.qty));
      if (!list.length) addRow();
      input = h('div', {}, rows, h('button', { type: 'button', class: 'btn ghost sm', text: '＋ مكوّن', onclick: () => { if (rows.children.length < f.max) addRow(); } }));
      getters[f.k] = () => [...rows.children].map((r) => ({ name: r.children[0].value, qty: r.children[1].value }));
    }
    const err = h('div', { class: 'err', role: 'alert' });
    errEls[f.k] = err;
    form.append(h('div', { class: wrapCls }, f.t === 'bool' ? null : h('label', { text: f.label }), input, err));
  }

  const save = h('button', { type: 'submit', class: 'btn primary', text: 'حفظ' });
  const del = item ? h('button', {
    type: 'button', class: 'btn danger push', text: '🗑 حذف',
    onclick: async () => {
      if (await confirmBox(`حذف "${item[E.title]}" نهائيًا؟`, { okText: 'حذف', danger: true })) { m.close(); api.remove(ent, item.id); }
    },
  }) : null;
  form.append(h('div', { class: 'row end' }, del, h('button', { type: 'button', class: 'btn ghost', text: 'إلغاء', onclick: () => m.close() }), save));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = {};
    E.fields.forEach((f) => { raw[f.k] = getters[f.k](); });
    const { data, errors, ok } = sanitize(ent, raw);
    Object.keys(errEls).forEach((k) => { errEls[k].textContent = errors[k] || ''; });
    if (!ok) { toast('راجع الحقول المطلوبة', 'error'); return; }
    save.disabled = true;
    save.classList.add('busy');
    try { await onSave(data); m.close(); } catch (err) {
      toast(errMsg(err), 'error');
      save.disabled = false;
      save.classList.remove('busy');
    }
  });

  m = openModal((item ? 'تعديل ' : 'إضافة ') + E.label, form, { wide: true });
}

/* ---------- البطاقات ---------- */
function openRecipe(it, api) {
  const ing = (it.ingredients || []).length
    ? h('ul', { class: 'ing' }, it.ingredients.map((x) => h('li', {}, h('b', { text: x.name }), x.qty ? ` — ${x.qty}` : '')))
    : h('p', { class: 'muted', text: 'لا توجد مكونات' });
  let m;
  const body = h('div', { class: 'detail' },
    it.image ? h('img', { class: 'cover', alt: '', src: it.image }) : null,
    h('div', { class: 'chips' }, chip(it.category), chip(`👥 ${it.servings}`), chip(`⏱ تحضير ${it.prepMin} د`), chip(`🔥 طهي ${it.cookMin} د`)),
    h('h3', { text: 'المكونات' }), ing,
    h('h3', { text: 'الطريقة' }), h('p', { class: 'pre', text: it.steps || '—' }),
    it.notes ? [h('h3', { text: 'ملاحظات' }), h('p', { class: 'pre', text: it.notes })] : null,
    h('div', { class: 'row end' },
      h('button', { type: 'button', class: 'btn danger', text: 'حذف', onclick: async () => { if (await confirmBox(`حذف "${it.title}" نهائيًا؟`, { okText: 'حذف', danger: true })) { m.close(); api.remove('recipes', it.id); } } }),
      h('button', { type: 'button', class: 'btn primary', text: 'تعديل', onclick: () => { m.close(); openEditor('recipes', it, (d) => api.save('recipes', it.id, d), api); } })));
  m = openModal((it.favorite ? '⭐ ' : '') + it.title, body, { wide: true });
}

function buildCard(ent, it, api, i) {
  const E = ENT[ent];
  const c = h('article', { class: 'card item', tabindex: 0, role: 'button', 'aria-label': it[E.title] });
  c.style.setProperty('--i', Math.min(i, 14));
  const open = () => (ent === 'recipes' ? openRecipe(it, api) : openEditor(ent, it, (d) => api.save(ent, it.id, d), api));
  c.addEventListener('click', open);
  c.addEventListener('keydown', (e) => { if (e.target !== c) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };

  if (ent === 'recipes') {
    const media = h('div', { class: 'media' });
    if (it.image) media.append(h('img', { alt: '', src: it.image, loading: 'lazy' }));
    else media.append(h('span', { class: 'ph', text: '🍲' }));
    media.append(h('button', {
      type: 'button', class: 'fav' + (it.favorite ? ' on' : ''), 'aria-label': 'مفضلة', 'aria-pressed': String(!!it.favorite), text: it.favorite ? '★' : '☆',
      onclick: stop(() => api.patch('recipes', it.id, { favorite: !it.favorite })),
    }));
    c.append(media, h('div', { class: 'body' }, h('h3', { text: it.title }),
      h('div', { class: 'chips' }, chip(it.category), chip(`⏱ ${it.prepMin + it.cookMin} د`), chip(`👥 ${it.servings}`))));
  } else if (ent === 'inventory') {
    const d = daysUntil(it.expiry);
    const badges = [];
    if (isLow(it)) badges.push(chip('⚠️ كمية قليلة', 'warn'));
    if (d !== null && d < 0) badges.push(chip('⛔ منتهي', 'bad'));
    else if (d !== null && d <= 7) badges.push(chip(`⏳ ${d} يوم`, 'warn'));
    const step = (dl) => stop(() => api.patch('inventory', it.id, { qty: Math.max(0, Math.round((it.qty + dl) * 100) / 100) }));
    c.append(h('div', { class: 'body' },
      h('h3', { text: it.name }),
      h('div', { class: 'qty' }, `${fmtQty(it.qty)} `, h('small', { text: it.unit })),
      h('div', { class: 'chips' }, chip(it.category), it.location ? chip('📍 ' + it.location) : null, badges),
      h('div', { class: 'stepper' },
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'إنقاص', text: '−', onclick: step(-1) }),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'زيادة', text: '+', onclick: step(1) }))));
  } else {
    c.append(h('div', { class: 'body' },
      h('h3', { text: it.name }),
      h('div', { class: 'chips' }, chip(it.status, STATUS_CLS[it.status] || ''), chip(it.category), chip(`× ${it.qty}`), it.location ? chip('📍 ' + it.location) : null)));
  }
  return c;
}

/* ---------- قوائم الكيانات ---------- */
export function listView(ent, api) {
  const E = ENT[ent];
  let q = '';
  let cat = '';
  const search = h('input', { type: 'search', placeholder: 'بحث…', maxLength: 60, 'aria-label': 'بحث', oninput: debounce((e) => { q = norm(e.target.value); refresh(); }) });
  const sel = h('select', { 'aria-label': 'التصنيف', onchange: (e) => { cat = e.target.value; refresh(); } });
  // خيارات التصنيف = قائمتك + تصنيفات محذوفة ما زالت مستخدمة في عناصر.
  const fillSel = () => {
    const base = api.cats(ent);
    const used = [...new Set((api.items(ent) || []).map((x) => x.category))].filter((c) => c && !base.includes(c));
    const list = [...base, ...used];
    const key = list.join('\u0001');
    if (sel.dataset.k === key) return;
    sel.dataset.k = key;
    if (cat && !list.includes(cat)) cat = '';
    clear(sel);
    sel.append(h('option', { value: '', text: 'كل التصنيفات' }), ...list.map((c) => h('option', { value: c, text: c, selected: c === cat })));
  };
  const addBtn = () => h('button', { type: 'button', class: 'btn primary', text: `＋ إضافة ${E.label}`, onclick: () => openEditor(ent, null, (d) => api.save(ent, null, d), api) });
  const grid = h('div', { class: 'grid' });
  const node = h('section', { class: 'view' },
    h('div', { class: 'view-head' }, h('h1', { text: `${E.icon} ${E.plural}` }), addBtn()),
    h('div', { class: 'toolbar' }, search, sel), grid);

  function refresh() {
    fillSel();
    clear(grid);
    const err = api.error(ent);
    const items = api.items(ent);
    if (err) { grid.append(stateBox('⚠️', 'تعذر تحميل البيانات', err, h('button', { type: 'button', class: 'btn ghost', text: 'إعادة المحاولة', onclick: () => location.reload() }))); return; }
    if (items === null) { grid.append(...skeletons()); return; }
    if (!items.length) { grid.append(stateBox(E.icon, `لا توجد عناصر في ${E.plural} بعد`, 'ابدأ بإضافة أول عنصر', addBtn())); return; }
    const list = items.filter((it) => (!cat || it.category === cat) &&
      (!q || norm(it[E.title]).includes(q) || (ent === 'recipes' && (it.ingredients || []).some((x) => norm(x.name).includes(q)))));
    if (!list.length) { grid.append(stateBox('🔍', 'لا توجد نتائج مطابقة')); return; }
    list.forEach((it, i) => grid.append(buildCard(ent, it, api, i)));
  }
  return { node, refresh };
}

/* ---------- الرئيسية ---------- */
function countUp(el, to) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || to === 0) { el.textContent = String(to); return; }
  const t0 = performance.now();
  const tick = (t) => {
    const p = Math.min(1, (t - t0) / 700);
    el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function dashboardView(api) {
  const node = h('section', { class: 'view dash' });
  function panel(title, rows, emptyMsg, extra) {
    return h('div', { class: 'card panel' }, h('div', { class: 'panel-head' }, h('h3', { text: title }), extra || null),
      rows.length ? h('ul', {}, rows) : h('p', { class: 'muted', text: emptyMsg }));
  }
  function refresh() {
    clear(node);
    const r = api.items('recipes'); const inv = api.items('inventory'); const tl = api.items('tools');
    const hr = new Date().getHours();
    node.append(h('div', { class: 'view-head' }, h('h1', { text: `${hr < 12 ? '☀️ صباح الخير' : hr < 18 ? '🌤️ طاب يومك' : '🌙 مساء الخير'}` })));
    if (['recipes', 'inventory', 'tools'].some((n) => api.error(n))) {
      node.append(stateBox('⚠️', 'تعذر تحميل بعض البيانات', 'تحقق من الاتصال وقواعد Firestore', h('button', { type: 'button', class: 'btn ghost', text: 'إعادة المحاولة', onclick: () => location.reload() })));
      return;
    }
    if (r === null || inv === null || tl === null) { node.append(h('div', { class: 'grid' }, skeletons(4))); return; }
    const low = inv.filter(isLow);
    const stats = [['🍲', 'وصفة', r.length], ['🥫', 'صنف', inv.length], ['🔪', 'أداة', tl.length], ['⚠️', 'ينقص', low.length]];
    const sg = h('div', { class: 'stats' });
    stats.forEach(([ico, lbl, n], i) => {
      const num = h('b', { text: '0' });
      const s = h('div', { class: 'card stat item' }, h('span', { class: 'ico', text: ico }), num, h('small', { text: lbl }));
      s.style.setProperty('--i', i);
      sg.append(s);
      countUp(num, n);
    });
    const exp = inv.filter((x) => { const d = daysUntil(x.expiry); return d !== null && d <= 7; })
      .sort((a, b) => daysUntil(a.expiry) - daysUntil(b.expiry));
    const favs = r.filter((x) => x.favorite).slice(0, 6);
    const copy = h('button', {
      type: 'button', class: 'btn ghost sm', text: 'نسخ',
      onclick: async () => { try { await navigator.clipboard.writeText(low.map((x) => `- ${x.name}`).join('\n')); toast('تم نسخ القائمة', 'ok'); } catch { toast('تعذر النسخ', 'error'); } },
    });
    node.append(sg, h('div', { class: 'panels' },
      panel('🛒 قائمة التسوق (كمية قليلة)', low.map((x) => h('li', {}, h('span', { text: x.name }), chip(`${fmtQty(x.qty)} ${x.unit}`, 'warn'))), 'المخزون بخير 🎉', low.length ? copy : null),
      panel('⏳ قريب الانتهاء', exp.map((x) => { const d = daysUntil(x.expiry); return h('li', {}, h('span', { text: x.name }), chip(d < 0 ? 'منتهي' : `${d} يوم`, d < 0 ? 'bad' : 'warn')); }), 'لا شيء قريب الانتهاء ✅'),
      panel('⭐ وصفاتك المفضلة', favs.map((x) => h('li', {}, h('span', { text: x.title }), chip(x.category))), 'علّم وصفة بالنجمة لتظهر هنا')));
  }
  return { node, refresh };
}

/* ---------- إدارة التصنيفات ---------- */
function askText(title, value, validate) {
  return new Promise((resolve) => {
    let m;
    let done = false;
    const input = h('input', { type: 'text', maxLength: 40, value });
    const err = h('div', { class: 'err', role: 'alert' });
    const form = h('form', { class: 'form', novalidate: true },
      h('div', { class: 'field' }, input, err),
      h('div', { class: 'row end' },
        h('button', { type: 'button', class: 'btn ghost', text: 'إلغاء', onclick: () => m.close() }),
        h('button', { type: 'submit', class: 'btn primary', text: 'حفظ' })));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = cleanName(input.value);
      const bad = !v ? 'أدخل اسمًا (حتى 40 حرفًا)' : validate(v);
      if (bad) { err.textContent = bad; return; }
      done = true; resolve(v); m.close();
    });
    m = openModal(title, form, { onClose: () => { if (!done) resolve(null); } });
  });
}

function catsCard(api) {
  let ent = 'recipes';
  const lists = () => ({ recipes: api.cats('recipes'), inventory: api.cats('inventory'), tools: api.cats('tools') });
  const used = (c) => (api.items(ent) || []).filter((x) => x.category === c).length;
  const taken = (name, except) => api.cats(ent).some((c) => c !== except && norm(c) === norm(name));
  const run = async (fn) => { try { await fn(); } catch (e) { toast(errMsg(e), 'error'); } };

  const tabs = h('select', { 'aria-label': 'القسم', onchange: (e) => { ent = e.target.value; refresh(); } },
    Object.keys(ENT).map((k) => h('option', { value: k, text: `${ENT[k].icon} ${ENT[k].plural}` })));
  const list = h('ul', { class: 'cat-list' });
  const note = h('p', { class: 'err' });
  const addIn = h('input', { type: 'text', maxLength: 40, placeholder: 'تصنيف جديد', 'aria-label': 'تصنيف جديد' });
  const addForm = h('form', { class: 'row', novalidate: true }, addIn, h('button', { type: 'submit', class: 'btn primary', text: '＋ إضافة' }));

  addForm.addEventListener('submit', (e) => {
    e.preventDefault();
    run(async () => {
      const v = cleanName(addIn.value);
      if (!v) return;
      if (taken(v)) { toast('هذا التصنيف موجود بالفعل', 'error'); return; }
      if (api.cats(ent).length >= 30) { toast('الحد الأقصى 30 تصنيفًا', 'error'); return; }
      addIn.value = '';
      await api.saveCats({ ...lists(), [ent]: [...api.cats(ent), v] });
    });
  });

  const rename = (c) => run(async () => {
    const v = await askText('تعديل التصنيف', c, (x) => (taken(x, c) ? 'هذا التصنيف موجود بالفعل' : ''));
    if (!v || v === c) return;
    await api.renameCat(ent, c, v, { ...lists(), [ent]: api.cats(ent).map((x) => (x === c ? v : x)) });
  });
  const remove = (c) => run(async () => {
    if (api.cats(ent).length <= 1) { toast('يجب بقاء تصنيف واحد على الأقل', 'error'); return; }
    const n = used(c);
    const msg = `حذف التصنيف "${c}"؟` + (n ? ` ${n} عنصر سيحتفظ بهذا التصنيف حتى تعدّله.` : '');
    if (!(await confirmBox(msg, { okText: 'حذف', danger: true }))) return;
    await api.saveCats({ ...lists(), [ent]: api.cats(ent).filter((x) => x !== c) });
  });

  const node = h('div', { class: 'card panel cats item' },
    h('h3', { text: '🏷️ التصنيفات' }),
    h('p', { class: 'muted', text: 'أضف تصنيفاتك أو عدّلها أو احذفها لكل قسم. تعديل الاسم يشمل العناصر المرتبطة.' }),
    tabs, list, addForm, note);

  function refresh() {
    clear(list);
    api.cats(ent).forEach((c) => list.append(h('li', {},
      h('span', { text: c }), chip(String(used(c))),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `تعديل ${c}`, text: '✏️', onclick: () => rename(c) }),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `حذف ${c}`, text: '🗑', onclick: () => remove(c) }))));
    note.textContent = api.catsError() ? '⚠️ تعذر تحميل/حفظ التصنيفات المخصصة. انشر قواعد Firestore المحدّثة من firestore.rules (راجع README).' : '';
  }
  return { node, refresh };
}

/* ---------- الإعدادات: نسخ احتياطي/استيراد/خروج ---------- */
export function settingsView(api) {
  const email = h('b', { text: api.email() });
  const exportBtn = h('button', {
    type: 'button', class: 'btn primary', text: '⬇️ تصدير نسخة احتياطية (JSON)',
    onclick: () => {
      const names = Object.keys(ENT);
      if (!navigator.onLine || names.some((n) => api.items(n) === null || api.error(n))) { toast('التصدير يتطلب اتصالًا واكتمال تحميل البيانات', 'error'); return; }
      if (names.some((n) => api.items(n).length >= 500)) toast('تنبيه: النسخة تشمل أحدث 500 عنصر فقط من كل قسم', 'error');
      const out = { app: 'matbakhi', version: 1, exportedAt: new Date().toISOString() };
      for (const ent of Object.keys(ENT)) {
        out[ent] = (api.items(ent) || []).map((it) => { const o = {}; ENT[ent].fields.forEach((f) => { o[f.k] = it[f.k]; }); return o; });
      }
      const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })), download: `matbakhi-backup-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
  });
  const file = h('input', {
    type: 'file', accept: 'application/json,.json', hidden: true,
    onchange: async (e) => {
      const fl = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!fl) return;
      if (fl.size > 50 * 1024 * 1024) { toast('الملف كبير جدًا (الحد 50MB)', 'error'); return; }
      try {
        const j = JSON.parse(await fl.text());
        const rows = []; let skipped = 0;
        for (const ent of Object.keys(ENT)) {
          for (const raw of Array.isArray(j?.[ent]) ? j[ent] : []) {
            const s = sanitize(ent, raw);
            if (s.ok) rows.push({ ent, data: s.data }); else skipped++;
          }
        }
        if (!rows.length) { toast('لا توجد بيانات صالحة في الملف', 'error'); return; }
        if (rows.length > 1500) { toast('الحد الأقصى 1500 عنصر لكل استيراد', 'error'); return; }
        if (!(await confirmBox(`سيتم إضافة ${rows.length} عنصرًا${skipped ? ` (تجاهل ${skipped} غير صالح)` : ''} إلى بياناتك. متابعة؟`, { okText: 'استيراد' }))) return;
        await api.importMany(rows);
        toast('تم الاستيراد ✅', 'ok');
      } catch (err) { toast(err instanceof SyntaxError ? 'ملف JSON غير صالح' : errMsg(err), 'error'); }
    },
  });
  const cats = catsCard(api);
  const node = h('section', { class: 'view' },
    h('div', { class: 'view-head' }, h('h1', { text: '⚙️ الإعدادات' })),
    cats.node,
    h('div', { class: 'card panel set item' },
      h('p', {}, 'الحساب: ', email),
      h('div', { class: 'row wrap' }, exportBtn, h('button', { type: 'button', class: 'btn ghost', text: '⬆️ استيراد نسخة', onclick: () => file.click() }), file),
      h('p', { class: 'muted', text: 'الاستيراد يضيف عناصر جديدة ولا يحذف أو يستبدل شيئًا موجودًا.' }),
      h('button', { type: 'button', class: 'btn danger', text: 'تسجيل الخروج', onclick: () => api.logout() })));
  return { node, refresh: cats.refresh };
}
