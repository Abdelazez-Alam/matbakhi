// منطق نقي بلا DOM ولا Firebase (قابل للاختبار بـ node --test).

export const norm = (s) => String(s ?? '')
  .replace(/[ً-ْـ]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .toLowerCase();

export const round2 = (n) => Math.round(n * 100) / 100;
export const isLow = (it) => it.minQty > 0 && it.qty <= it.minQty;

/* ---------- التواريخ (الأسبوع يبدأ السبت) ---------- */
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
// startDay: يوم بداية الأسبوع (6 = السبت، 0 = الأحد، 1 = الاثنين).
export const weekStart = (s, startDay = 6) => { const d = parseYmd(s); d.setDate(d.getDate() - ((d.getDay() - startDay + 7) % 7)); return ymd(d); };

/* ---------- الوحدات ---------- */
const MASS = { 'جم': 1, 'كجم': 1000 };
const VOL = { 'مل': 1, 'لتر': 1000 };

// تحويل بين وحدات الكتلة أو الحجم فقط؛ غير ذلك null.
export function convert(amount, from, to) {
  if (!Number.isFinite(amount)) return null;
  if (from === to) return amount;
  for (const g of [MASS, VOL]) {
    if (Object.hasOwn(g, from) && Object.hasOwn(g, to)) return (amount * g[from]) / g[to];
  }
  return null;
}

// "2 كوب" → {amount:2, unit:'كوب', note:''} ؛ نص غير رقمي يبقى ملاحظة.
export function parseQty(q, units) {
  const s = String(q ?? '').trim();
  const m = /^(\d+(?:[.,]\d+)?)\s*(\S*)\s*(.*)$/.exec(s);
  if (!m) return { amount: null, unit: '', note: s };
  const amount = Number(m[1].replace(',', '.'));
  if (units.includes(m[2])) return { amount, unit: m[2], note: m[3].trim() };
  return { amount, unit: '', note: `${m[2]} ${m[3]}`.trim() };
}

/* ---------- ربط المكونات بالمخزون ---------- */
export function matchItem(ing, inventory) {
  if (ing.itemId) {
    const x = inventory.find((i) => i.id === ing.itemId);
    if (x) return x;
  }
  const n = norm(ing.name);
  return inventory.find((i) => norm(i.name) === n) || null;
}

// status: ok | short | nolink | manual
export function planCook(recipe, inventory, servings) {
  const base = recipe.servings > 0 ? recipe.servings : 1;
  const factor = servings / base;
  return (recipe.ingredients || []).map((ing) => {
    const item = matchItem(ing, inventory);
    const amount = ing.amount == null || ing.amount === '' ? null : Number(ing.amount) * factor;
    const row = { ing, item, amount, need: null, status: 'manual' };
    if (!item) { row.status = 'nolink'; return row; }
    if (amount == null || !Number.isFinite(amount) || amount <= 0) return row;
    const need = convert(amount, ing.unit || item.unit, item.unit);
    if (need == null) return row;
    row.need = round2(need);
    row.status = need > item.qty + 1e-9 ? 'short' : 'ok';
    return row;
  });
}

// يجمع الاحتياج لكل صنف ويحسب ما يُخصم فعلًا (لا يتجاوز المتوفر).
export function deductions(rows) {
  const per = new Map();
  for (const r of rows) {
    if (!r.item || r.need == null) continue;
    per.set(r.item.id, { item: r.item, need: (per.get(r.item.id)?.need || 0) + r.need });
  }
  return [...per.values()].map(({ item, need }) => ({
    id: item.id, item, need: round2(need), short: need > item.qty + 1e-9,
    qty: round2(Math.max(0, item.qty - need)),
  }));
}

// التكلفة التقديرية من سعر الوحدة في المخزون. unknown = مكونات بلا سعر/ربط.
export function recipeCost(recipe, inventory) {
  let total = 0;
  let unknown = 0;
  for (const r of planCook(recipe, inventory, recipe.servings > 0 ? recipe.servings : 1)) {
    const price = r.item ? Number(r.item.price) || 0 : 0;
    if (r.need == null || !(price > 0)) { unknown++; continue; }
    total += r.need * price;
  }
  const sv = recipe.servings > 0 ? recipe.servings : 1;
  return { total: round2(total), perServing: round2(total / sv), unknown };
}

/* ---------- قائمة التسوق ---------- */
// الحد المستهدف بعد الشراء = حد التنبيه × المضاعف (الافتراضي 2).
export function shoppingList({ inventory, recipes, plan, from, to, multiplier = 2 }) {
  const needs = new Map();
  const manual = [];
  const byId = new Map(recipes.map((r) => [r.id, r]));
  if (from && to) {
    for (const m of plan) {
      if (m.done || m.date < from || m.date > to) continue;
      const rec = byId.get(m.recipeId);
      if (!rec) continue;
      for (const r of planCook(rec, inventory, m.servings)) {
        if (r.item && r.need != null) {
          const cur = needs.get(r.item.id) || { need: 0, from: new Set() };
          cur.need += r.need; cur.from.add(rec.title);
          needs.set(r.item.id, cur);
        } else {
          manual.push({ name: r.ing.name, qty: r.ing.qty || '', from: rec.title });
        }
      }
    }
  }
  const rows = [];
  for (const item of inventory) {
    const n = needs.get(item.id);
    const low = isLow(item);
    if (!n && !low) continue;
    const need = n ? n.need : 0;
    const keep = item.minQty > 0 ? item.minQty * multiplier : 0;
    const buy = round2(Math.max(0, keep - (item.qty - need)));
    if (buy <= 0) continue;
    rows.push({ item, need: round2(need), buy, low, planned: !!n, from: n ? [...n.from] : [] });
  }
  rows.sort((a, b) => norm(a.item.name).localeCompare(norm(b.item.name)));
  return { rows, manual };
}
