// الطبخ، مخطط الوجبات الأسبوعي، وقائمة التسوق.
import { h, clear, openModal, confirmBox, toast, errMsg, todayStr } from './utils.js';
import { PLAN_SLOTS, sanitizePlan } from './schema.js';
import { planCook, deductions, shoppingList, weekStart, addDays, parseYmd } from './logic.js';
import { prefs } from './prefs.js';
import { chip, fmtQty, stateBox, skeletons } from './ui.js';

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const dayLabel = (s) => { const d = parseYmd(s); return `${DAYS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`; };

/* ---------- نافذة الطبخ: تعرض الاحتياج وتخصم من المخزون دفعة واحدة ---------- */
export function cookDialog(recipe, api, { servings, onDone } = {}) {
  let sv = servings || recipe.servings || 1;
  let m;
  const inv = api.items('inventory') || [];
  const list = h('ul', { class: 'cook-list' });
  const note = h('p', { class: 'muted' });
  const go = h('button', { type: 'button', class: 'btn primary', text: '👨‍🍳 طبخ وخصم من المخزون' });
  const num = h('input', {
    type: 'number', min: 1, max: 100, value: sv, 'aria-label': 'عدد الأشخاص',
    oninput: (e) => { sv = Math.min(100, Math.max(1, Math.round(Number(e.target.value) || 1))); render(); },
  });

  const STATUS = {
    ok: ['✅ متوفر', 'ok'], short: ['⚠️ ناقص', 'warn'], nolink: ['غير مرتبط بالمخزون', ''], manual: ['✋ خصم يدوي', ''],
  };
  let rows = [];
  function render() {
    rows = planCook(recipe, inv, sv);
    clear(list);
    rows.forEach((r) => {
      const [lbl, cls] = STATUS[r.status];
      const need = r.need != null ? `${fmtQty(r.need)} ${r.item.unit}` : (r.ing.qty || '');
      list.append(h('li', {}, h('span', {}, h('b', { text: r.ing.name }), need ? ` — ${need}` : ''),
        chip(r.status === 'short' ? `${lbl} (المتوفر ${fmtQty(r.item.qty)})` : lbl, cls)));
    });
    const d = deductions(rows);
    note.textContent = rows.length ? `سيُخصم من ${d.length} صنفًا في المخزون.` : 'لا توجد مكونات في هذه الوصفة.';
  }

  go.addEventListener('click', async () => {
    const d = deductions(rows);
    if (d.some((x) => x.short) && !(await confirmBox('بعض المكونات غير كافية؛ سيُخصم المتوفر منها فقط. متابعة؟', { okText: 'متابعة' }))) return;
    go.disabled = true; go.classList.add('busy');
    try {
      if (d.length) await api.cook(d.map(({ id, qty }) => ({ id, qty })));
      else toast('لا يوجد ما يُخصم من المخزون', 'ok');
      m.close();
      if (onDone) onDone();
    } catch (e) { toast(errMsg(e), 'error'); go.disabled = false; go.classList.remove('busy'); }
  });

  const body = h('div', { class: 'cook' },
    h('div', { class: 'field' }, h('label', { text: 'عدد الأشخاص' }), num), list, note,
    h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn ghost', text: 'إلغاء', onclick: () => m.close() }), go));
  render();
  m = openModal(`طبخ: ${recipe.title}`, body, { wide: true });
}

/* ---------- مخطط الوجبات ---------- */
function addMealDialog(date, api) {
  const recipes = api.items('recipes') || [];
  let m;
  if (!recipes.length) { toast('أضف وصفة أولًا من قسم الوصفات', 'error'); return; }
  const sel = h('select', { 'aria-label': 'الوصفة' }, recipes.map((r) => h('option', { value: r.id, text: r.title })));
  const slot = h('select', { 'aria-label': 'الوجبة' }, PLAN_SLOTS.map((s, i) => h('option', { value: s, text: s, selected: i === 1 })));
  const sv = h('input', { type: 'number', min: 1, max: 100, value: recipes[0].servings, 'aria-label': 'عدد الأشخاص' });
  sel.addEventListener('change', () => { const r = recipes.find((x) => x.id === sel.value); if (r) sv.value = r.servings; });
  const form = h('form', { class: 'form', novalidate: true },
    h('div', { class: 'field' }, h('label', { text: 'الوصفة' }), sel),
    h('div', { class: 'field' }, h('label', { text: 'الوجبة' }), slot),
    h('div', { class: 'field' }, h('label', { text: 'عدد الأشخاص' }), sv),
    h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn ghost', text: 'إلغاء', onclick: () => m.close() }),
      h('button', { type: 'submit', class: 'btn primary', text: 'إضافة' })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = recipes.find((x) => x.id === sel.value);
    const s = sanitizePlan({ date, slot: slot.value, recipeId: r ? r.id : '', title: r ? r.title : '', servings: Number(sv.value), done: false });
    if (!s.ok) { toast('راجع البيانات (عدد الأشخاص من 1 إلى 100)', 'error'); return; }
    try { await api.save('plan', null, s.data); m.close(); } catch (err) { toast(errMsg(err), 'error'); }
  });
  m = openModal(`إضافة وجبة — ${dayLabel(date)}`, form);
}

export function planView(api) {
  let start = weekStart(todayStr(), prefs.weekStart);
  const label = h('b', { class: 'range' });
  const grid = h('div', { class: 'week' });
  const nav = h('div', { class: 'row wrap' },
    h('button', { type: 'button', class: 'btn ghost sm', text: '→ الأسبوع السابق', onclick: () => { start = addDays(start, -7); refresh(); } }),
    h('button', { type: 'button', class: 'btn ghost sm', text: 'هذا الأسبوع', onclick: () => { start = weekStart(todayStr(), prefs.weekStart); refresh(); } }),
    h('button', { type: 'button', class: 'btn ghost sm', text: 'الأسبوع التالي ←', onclick: () => { start = addDays(start, 7); refresh(); } }), label);
  const node = h('section', { class: 'view' }, h('div', { class: 'view-head' }, h('h1', { text: '📅 مخطط الوجبات' })), nav, grid);

  function refresh() {
    clear(grid);
    label.textContent = `${dayLabel(start)} – ${dayLabel(addDays(start, 6))}`;
    const err = api.error('plan') || api.error('recipes');
    if (err) { grid.append(stateBox('⚠️', 'تعذر تحميل المخطط', `${err} — تأكد من نشر قواعد Firestore المحدّثة`)); return; }
    const plan = api.items('plan');
    const recipes = api.items('recipes');
    if (plan === null || recipes === null) { grid.append(...skeletons(4)); return; }
    const today = todayStr();
    for (let i = 0; i < 7; i++) {
      const date = addDays(start, i);
      const meals = plan.filter((x) => x.date === date).sort((a, b) => PLAN_SLOTS.indexOf(a.slot) - PLAN_SLOTS.indexOf(b.slot));
      const col = h('div', { class: 'card day' + (date === today ? ' today' : '') },
        h('div', { class: 'panel-head' }, h('h3', { text: dayLabel(date) }),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': `إضافة وجبة ${dayLabel(date)}`, text: '＋', onclick: () => addMealDialog(date, api) })));
      if (!meals.length) col.append(h('p', { class: 'muted', text: '—' }));
      meals.forEach((ml) => {
        const rec = recipes.find((r) => r.id === ml.recipeId);
        col.append(h('div', { class: 'meal' + (ml.done ? ' done' : '') },
          h('div', {}, chip(ml.slot), ' ', h('b', { text: ml.title }), h('small', { class: 'muted', text: ` 👥 ${ml.servings}` }), ml.done ? ' ✅' : ''),
          h('div', { class: 'row' },
            !ml.done && rec ? h('button', { type: 'button', class: 'btn ghost sm', text: '👨‍🍳 طبخ', onclick: () => cookDialog(rec, api, { servings: ml.servings, onDone: () => api.patch('plan', ml.id, { done: true }) }) }) : null,
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'حذف الوجبة', text: '✕', onclick: () => api.remove('plan', ml.id) }))));
      });
      grid.append(col);
    }
  }
  return { node, refresh };
}

/* ---------- قائمة التسوق ---------- */
export function shoppingView(api) {
  let scope = 'week';
  const checked = new Set();
  const list = h('div', { class: 'shop' });
  const sel = h('select', { 'aria-label': 'النطاق', onchange: (e) => { scope = e.target.value; refresh(); } },
    h('option', { value: 'week', text: 'النواقص + وجبات هذا الأسبوع' }),
    h('option', { value: 'next', text: 'النواقص + وجبات الأسبوع القادم' }),
    h('option', { value: 'low', text: 'النواقص فقط' }));
  const node = h('section', { class: 'view' }, h('div', { class: 'view-head' }, h('h1', { text: '🛒 قائمة التسوق' })),
    h('div', { class: 'toolbar' }, sel), list);

  function refresh() {
    clear(list);
    const inv = api.items('inventory'); const recipes = api.items('recipes'); const plan = api.items('plan');
    if (api.error('inventory') || api.error('recipes')) { list.append(stateBox('⚠️', 'تعذر تحميل البيانات', api.error('inventory') || api.error('recipes'))); return; }
    if (inv === null || recipes === null) { list.append(...skeletons(3)); return; }
    const ws = weekStart(todayStr(), prefs.weekStart);
    const range = scope === 'low' ? {} : scope === 'next' ? { from: addDays(ws, 7), to: addDays(ws, 13) } : { from: ws, to: addDays(ws, 6) };
    const { rows, manual } = shoppingList({ inventory: inv, recipes, plan: plan || [], multiplier: prefs.shopMultiplier, ...range });
    if (!rows.length && !manual.length) { list.append(stateBox('🎉', 'لا شيء تشتريه الآن', 'المخزون يغطي النواقص والوجبات المخططة')); return; }

    const text = () => [
      ...rows.filter((r) => !checked.has(r.item.id)).map((r) => `- ${r.item.name}: ${fmtQty(r.buy)} ${r.item.unit}`),
      ...manual.map((x) => `- ${x.name}${x.qty ? `: ${x.qty}` : ''}`),
    ].join('\n');
    list.append(h('div', { class: 'row wrap' }, h('button', {
      type: 'button', class: 'btn ghost sm', text: '📋 نسخ القائمة',
      onclick: async () => { try { await navigator.clipboard.writeText(text()); toast('تم نسخ القائمة', 'ok'); } catch { toast('تعذر النسخ', 'error'); } },
    })));
    if (rows.length) {
      list.append(h('div', { class: 'card panel' }, h('ul', {}, rows.map((r) => {
        const cb = h('input', { type: 'checkbox', checked: checked.has(r.item.id), 'aria-label': `تم شراء ${r.item.name}` });
        cb.addEventListener('change', () => { if (cb.checked) checked.add(r.item.id); else checked.delete(r.item.id); li.classList.toggle('done', cb.checked); });
        const li = h('li', { class: checked.has(r.item.id) ? 'done' : '' },
          h('label', { class: 'check' }, cb, h('span', {}, h('b', { text: r.item.name }), ' ', h('small', { class: 'muted', text: r.from.length ? r.from.join('، ') : '' }))),
          h('span', { class: 'row' }, r.low ? chip('⚠️ قليل', 'warn') : null,
            chip(`اشترِ ${fmtQty(r.buy)} ${r.item.unit}`, 'ok2'),
            h('button', {
              type: 'button', class: 'btn ghost sm', text: '✅ اشتريته',
              onclick: () => api.patch('inventory', r.item.id, { qty: Math.round((r.item.qty + r.buy) * 100) / 100 }),
            })));
        return li;
      }))));
    }
    if (manual.length) {
      list.append(h('div', { class: 'card panel' }, h('h3', { text: 'مكونات غير مرتبطة بالمخزون' }),
        h('ul', {}, manual.map((x) => h('li', {}, h('span', {}, h('b', { text: x.name }), x.qty ? ` — ${x.qty}` : ''), h('small', { class: 'muted', text: x.from }))))));
    }
  }
  return { node, refresh };
}
