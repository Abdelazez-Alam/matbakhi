import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, summarize } from '../../js/health.js';
import { previewImport, pickRows, mergeCats, buildBackup } from '../../js/backup.js';
import { sanitizePrefs, applyPrefs, prefs, DEFAULT_PREFS } from '../../js/prefs.js';
import { shoppingList, weekStart } from '../../js/logic.js';

const ts = (n) => ({ toMillis: () => n });
const cats = { recipes: ['أخرى'], inventory: ['خضار'], tools: ['أخرى'] };
const stock = (o) => ({ id: 'x', name: 'رز', category: 'خضار', qty: 1, unit: 'كجم', minQty: 0, price: 0, expiry: '', ...o });

test('analyze: مكرر قابل للدمج مع جمع الكميات وإعادة ربط الوصفات', () => {
  const inv = [stock({ id: 'a', qty: 1, unit: 'كجم', updatedAt: ts(2), minQty: 1 }), stock({ id: 'b', name: ' رز ', qty: 500, unit: 'جم', updatedAt: ts(1), price: 30 })];
  const rec = [{ id: 'r', title: 'ط', servings: 1, ingredients: [{ name: 'رز', amount: 1, unit: 'كجم', itemId: 'b' }] }];
  const dup = analyze({ recipes: rec, inventory: inv, cats }).find((i) => i.type === 'duplicate');
  assert.equal(dup.fix.keepId, 'a');
  assert.deepEqual(dup.fix.dupeIds, ['b']);
  assert.equal(dup.fix.patch.qty, 1.5);
  assert.equal(dup.fix.patch.price, 30);
  assert.equal(dup.fix.relinks[0].ingredients[0].itemId, 'a');
});

test('analyze: وحدات غير متوافقة لا تُدمج آليًا', () => {
  const inv = [stock({ id: 'a', unit: 'كجم', updatedAt: ts(2) }), stock({ id: 'b', unit: 'علبة', updatedAt: ts(1) })];
  assert.equal(analyze({ inventory: inv, cats }).find((i) => i.type === 'duplicate').fix, null);
});

test('analyze: مكونات بلا ربط، تصنيف يتيم، منتهٍ، وجبة بلا وصفة', () => {
  const rec = [{ id: 'r', title: 'ط', category: 'غريب', servings: 1, ingredients: [{ name: 'فلفل', amount: 1, unit: 'قطعة', itemId: '' }] }];
  const out = analyze({ recipes: rec, inventory: [stock({ id: 'a', name: 'ملح', expiry: '2020-01-01' })], plan: [{ id: 'p', date: '2026-01-01', title: 'س', recipeId: 'zz', done: false }], cats, today: '2026-06-01' });
  const types = out.map((i) => i.type);
  for (const t of ['unlinked', 'orphan_category', 'expired', 'plan_orphan']) assert.ok(types.includes(t), t);
  const s = summarize(out);
  assert.equal(s.warn + s.info, out.length);
});

test('previewImport: مكرر وغير صالح وتصنيف جديد وربط المخطط بالعنوان', () => {
  const json = { app: 'matbakhi', inventory: [{ name: 'رز', category: 'جديد', qty: 1, unit: 'كجم', minQty: 0 }, { name: '', qty: 'x' }],
    recipes: [{ title: 'ط', category: 'أخرى', servings: 2, prepMin: 1, cookMin: 1, ingredients: [], steps: '', notes: '', favorite: false, image: '' }],
    plan: [{ date: '2026-01-01', slot: 'غداء', title: 'ط', servings: 2, done: false }] };
  const pv = previewImport(json, { recipes: [{ id: 'r1', title: 'ط' }], inventory: [{ name: 'رز' }], tools: [], cats });
  assert.equal(pv.invalid, 1);
  assert.ok(pv.dups >= 1);
  assert.deepEqual(pv.cats.inventory, ['جديد']);
  assert.equal(pv.plan, 1);
  assert.equal(pv.rows.find((r) => r.ent === 'plan').data.recipeId, 'r1');
  assert.ok(pickRows(pv).every((r) => !r.dup));
  assert.equal(previewImport(null, {}).fatal !== '', true);
  assert.equal(previewImport([], {}).fatal !== '', true);
});

test('mergeCats: حد 30 لكل قسم', () => {
  const big = Array.from({ length: 29 }, (_, i) => `c${i}`);
  assert.equal(mergeCats({ recipes: big, inventory: [], tools: [] }, { recipes: ['a', 'b', 'c'] }).recipes.length, 30);
});

test('buildBackup: v3 يشمل التصنيفات والمخطط والإعدادات', () => {
  const b = buildBackup({ items: { recipes: [], inventory: [], tools: [] }, plan: [{ date: 'd', slot: 's', title: 't', servings: 1, done: false, id: 'zz' }], cats, settings: { ...DEFAULT_PREFS } });
  assert.equal(b.version, 3);
  assert.ok(b.categories && b.settings && !('id' in b.plan[0]));
});

test('prefs: التحقق والتطبيق', () => {
  assert.equal(sanitizePrefs({ expiryDays: 0 }).ok, false);
  assert.equal(sanitizePrefs({ shopMultiplier: 9 }).ok, false);
  assert.equal(sanitizePrefs({ weekStart: 3 }).ok, false);
  assert.equal(sanitizePrefs({ currency: 'x'.repeat(9) }).ok, false);
  assert.equal(sanitizePrefs({}).ok, true);
  applyPrefs({ currency: 'ج.م', expiryDays: 3, shopMultiplier: 3, weekStart: 0, defaultServings: 2 });
  assert.equal(prefs.expiryDays, 3);
  applyPrefs({ expiryDays: 999 });
  assert.equal(prefs.expiryDays, DEFAULT_PREFS.expiryDays);
  applyPrefs(null);
  assert.equal(prefs.currency, '');
});

test('weekStart/shoppingList: بداية الأسبوع والمضاعف', () => {
  assert.equal(weekStart('2026-12-11'), '2026-12-05'); // الجمعة ← السبت
  assert.equal(weekStart('2026-12-11', 0), '2026-12-06'); // الأحد
  assert.equal(weekStart('2026-12-11', 1), '2026-12-07'); // الاثنين
  const inv = [{ id: 'a', name: 'رز', qty: 0, unit: 'كجم', minQty: 2, price: 0 }];
  const buy = (m) => shoppingList({ inventory: inv, recipes: [], plan: [], multiplier: m }).rows[0].buy;
  assert.equal(buy(2), 4);
  assert.equal(buy(3), 6);
});
