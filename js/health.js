// فحص سلامة البيانات (نقي): يرجع قائمة مشاكل، ولكلٍّ إصلاح آلي إن وُجد.
import { norm, planCook, convert, round2 } from './logic.js';

const ms = (t) => (t && t.toMillis ? t.toMillis() : 0);
export const ENT_AR = { recipes: 'الوصفات', inventory: 'المخزون', tools: 'الأدوات' };

// دمج مكرر: يبقى الأحدث تعديلًا وتُجمع الكميات، والبقية تذهب للسلة، وتُحدَّث روابط الوصفات.
function buildMerge(ent, keep, dupes, recipes) {
  let qty = keep.qty;
  let patch;
  if (ent === 'inventory') {
    for (const d of dupes) {
      const c = convert(d.qty, d.unit, keep.unit);
      if (c == null) return null; // وحدات غير متوافقة
      qty += c;
    }
    const price = keep.price > 0 ? keep.price : ((dupes.find((d) => d.price > 0) || {}).price || 0);
    patch = { qty: round2(qty), minQty: Math.max(keep.minQty || 0, ...dupes.map((d) => d.minQty || 0)), price };
  } else {
    patch = { qty: Math.min(1000, qty + dupes.reduce((s, d) => s + (d.qty || 0), 0)) };
  }
  const ids = new Set(dupes.map((d) => d.id));
  const relinks = [];
  if (ent === 'inventory') {
    for (const rec of recipes) {
      const ing = rec.ingredients || [];
      if (!ing.some((g) => ids.has(g.itemId))) continue;
      relinks.push({ id: rec.id, ingredients: ing.map((g) => (ids.has(g.itemId) ? { ...g, itemId: keep.id } : g)) });
    }
  }
  if (1 + ids.size + relinks.length > 400) return null;
  return { kind: 'merge', ent, keepId: keep.id, dupeIds: [...ids], patch, relinks };
}

export function analyze({ recipes = [], inventory = [], tools = [], plan = [], cats = {}, today = '' }) {
  const issues = [];
  const push = (i) => issues.push(i);

  // المكونات
  const missing = new Map();
  for (const rec of recipes) {
    const rows = planCook(rec, inventory, rec.servings > 0 ? rec.servings : 1);
    if (!rows.length) {
      push({ key: `empty:${rec.id}`, type: 'empty_recipe', sev: 'info', ent: 'recipes', id: rec.id, title: `«${rec.title}» بلا مكونات`, detail: 'أضف مكونات لتعمل ميزتا الطبخ والتكلفة.', fix: null });
    }
    for (const r of rows) {
      if (r.status === 'nolink') {
        const k = norm(r.ing.name);
        const m = missing.get(k) || { name: r.ing.name, unit: r.ing.unit, recipes: [] };
        m.recipes.push(rec.title);
        missing.set(k, m);
      } else if (r.status === 'manual' && r.item && Number(r.ing.amount) > 0) {
        push({ key: `unit:${rec.id}:${norm(r.ing.name)}`, type: 'unit_mismatch', sev: 'warn', ent: 'recipes', id: rec.id, title: `«${rec.title}»: وحدة «${r.ing.name}» لا تطابق المخزون`, detail: `${r.ing.qty} مقابل وحدة المخزون «${r.item.unit}» — لن يُخصم عند الطبخ.`, fix: null });
      }
    }
    if (rec.image && rec.image.length > 100000) {
      push({ key: `img:${rec.id}`, type: 'big_image', sev: 'info', ent: 'recipes', id: rec.id, title: `«${rec.title}» صورتها كبيرة`, detail: 'قد تُبطئ التحميل؛ أعد رفعها لتُضغط.', fix: null });
    }
  }
  for (const [k, m] of missing) {
    push({ key: `unlinked:${k}`, type: 'unlinked', sev: 'info', ent: 'inventory', id: '', title: `«${m.name}» غير موجود في المخزون`, detail: `مستخدم في: ${[...new Set(m.recipes)].join('، ')}`, fix: { kind: 'createStock', name: m.name, unit: m.unit } });
  }

  // المكررات
  for (const [ent, list] of [['inventory', inventory], ['tools', tools]]) {
    const groups = new Map();
    for (const it of list) {
      const k = norm(it.name).trim();
      if (!k) continue;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
    for (const [k, g] of groups) {
      if (g.length < 2) continue;
      const [keep, ...dupes] = [...g].sort((a, b) => ms(b.updatedAt) - ms(a.updatedAt));
      const fix = buildMerge(ent, keep, dupes, recipes);
      push({
        key: `dup:${ent}:${k}`, type: 'duplicate', sev: 'warn', ent, id: keep.id,
        title: `«${keep.name}» مكرر ${g.length} مرات في ${ENT_AR[ent]}`,
        detail: fix ? `الكمية بعد الدمج: ${fix.patch.qty}${ent === 'inventory' ? ' ' + keep.unit : ''}` : 'وحدات غير متوافقة — ادمجها يدويًا.',
        fix,
      });
    }
  }

  // تصنيفات خارج القائمة
  for (const [ent, list] of [['recipes', recipes], ['inventory', inventory], ['tools', tools]]) {
    const allowed = new Set(cats[ent] || []);
    const counts = new Map();
    for (const it of list) if (it.category && !allowed.has(it.category)) counts.set(it.category, (counts.get(it.category) || 0) + 1);
    for (const [name, n] of counts) {
      push({ key: `cat:${ent}:${name}`, type: 'orphan_category', sev: 'warn', ent, id: '', title: `تصنيف «${name}» (${n}) غير موجود في قائمة ${ENT_AR[ent]}`, detail: 'تصنيف محذوف ما زال مستخدمًا.', fix: { kind: 'addCategory', ent, name } });
    }
  }

  // منتهي الصلاحية
  if (today) {
    for (const it of inventory) {
      if (it.expiry && it.expiry < today) push({ key: `exp:${it.id}`, type: 'expired', sev: 'warn', ent: 'inventory', id: it.id, title: `«${it.name}» منتهي الصلاحية`, detail: `انتهى في ${it.expiry}`, fix: null });
    }
  }

  // وجبات بلا وصفة
  const ids = new Set(recipes.map((r) => r.id));
  for (const m of plan) {
    if (m.done || (m.recipeId && ids.has(m.recipeId))) continue;
    push({ key: `plan:${m.id}`, type: 'plan_orphan', sev: 'warn', ent: '', id: m.id, title: `وجبة «${m.title}» (${m.date}) بلا وصفة موجودة`, detail: 'لا يمكن طبخها من المخطط.', fix: { kind: 'deletePlan', id: m.id } });
  }

  return issues.sort((a, b) => (a.sev === b.sev ? 0 : a.sev === 'warn' ? -1 : 1));
}

export const summarize = (issues) => ({ warn: issues.filter((i) => i.sev === 'warn').length, info: issues.filter((i) => i.sev === 'info').length });
