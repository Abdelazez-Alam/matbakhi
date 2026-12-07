import test from 'node:test';
import assert from 'node:assert/strict';
import { convert, parseQty, planCook, deductions, recipeCost, shoppingList, weekStart, addDays, norm, isLow } from '../../js/logic.js';
import { sanitize, sanitizePlan, UNITS } from '../../js/schema.js';

const inv = [
  { id: 'a', name: 'رز', qty: 2, unit: 'كجم', minQty: 1, price: 40 },
  { id: 'b', name: 'زيت', qty: 0.5, unit: 'لتر', minQty: 1, price: 60 },
  { id: 'c', name: 'ملح', qty: 5, unit: 'قطعة', minQty: 0, price: 0 },
];
const recipe = { id: 'r1', title: 'أرز', servings: 4, ingredients: [
  { name: 'رز', amount: 500, unit: 'جم', itemId: '' },
  { name: 'زيت', amount: 100, unit: 'مل', itemId: '' },
  { name: 'بهارات', amount: 1, unit: 'ملعقة', itemId: '' },
] };

test('convert: الكتلة والحجم فقط', () => {
  assert.equal(convert(500, 'جم', 'كجم'), 0.5);
  assert.equal(convert(2, 'لتر', 'مل'), 2000);
  assert.equal(convert(1, 'كوب', 'كجم'), null);
  assert.equal(convert(3, 'قطعة', 'قطعة'), 3);
  assert.equal(convert(1, 'toString', 'جم'), null);
});

test('parseQty: كميات قديمة نصية', () => {
  assert.deepEqual(parseQty('2 كوب', UNITS), { amount: 2, unit: 'كوب', note: '' });
  assert.deepEqual(parseQty('1.5 كجم مفروم', UNITS), { amount: 1.5, unit: 'كجم', note: 'مفروم' });
  assert.deepEqual(parseQty('نصف كوب', UNITS), { amount: null, unit: '', note: 'نصف كوب' });
  assert.deepEqual(parseQty('3 حبات', UNITS), { amount: 3, unit: '', note: 'حبات' });
});

test('norm: تطبيع الحروف العربية', () => {
  assert.equal(norm('أُرز'), norm('ارز'));
  assert.equal(norm('طماطة'), norm('طماطه'));
});

test('planCook: ربط وتحويل ونقص', () => {
  const rows = planCook(recipe, inv, 4);
  assert.deepEqual(rows.map((r) => r.status), ['ok', 'ok', 'nolink']);
  assert.equal(rows[0].need, 0.5);
  assert.equal(rows[1].need, 0.1);
  const doubled = planCook(recipe, inv, 8);
  assert.equal(doubled[0].need, 1);
  const big = planCook({ ...recipe, ingredients: [{ name: 'زيت', amount: 2, unit: 'لتر' }] }, inv, 4);
  assert.equal(big[0].status, 'short');
});

test('deductions: لا يتجاوز المتوفر ويجمع التكرار', () => {
  const r = { servings: 1, ingredients: [{ name: 'رز', amount: 1, unit: 'كجم' }, { name: 'رز', amount: 2, unit: 'كجم' }] };
  const d = deductions(planCook(r, inv, 1));
  assert.equal(d.length, 1);
  assert.equal(d[0].need, 3);
  assert.equal(d[0].short, true);
  assert.equal(d[0].qty, 0);
});

test('recipeCost', () => {
  const c = recipeCost(recipe, inv);
  assert.equal(c.total, 26); // 0.5*40 + 0.1*60
  assert.equal(c.perServing, 6.5);
  assert.equal(c.unknown, 1);
});

test('الأسبوع يبدأ السبت', () => {
  assert.equal(weekStart('2026-12-05'), '2026-12-05'); // سبت
  assert.equal(weekStart('2026-12-07'), '2026-12-05'); // الاثنين
  assert.equal(weekStart('2026-12-11'), '2026-12-05'); // الجمعة
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
});

test('shoppingList: نواقص + وجبات مخططة', () => {
  assert.equal(isLow(inv[1]), true);
  const plan = [{ id: 'p', date: '2026-12-06', recipeId: 'r1', servings: 8, done: false }];
  const out = shoppingList({ inventory: inv, recipes: [recipe], plan, from: '2026-12-05', to: '2026-12-11' });
  const rice = out.rows.find((x) => x.item.id === 'a');
  const oil = out.rows.find((x) => x.item.id === 'b');
  assert.equal(rice.buy, 1); // 2*1 - (2-1)
  assert.equal(oil.low, true);
  assert.equal(out.manual.length, 1);
  const lowOnly = shoppingList({ inventory: inv, recipes: [recipe], plan, from: null, to: null });
  assert.deepEqual(lowOnly.rows.map((x) => x.item.id), ['b']);
  const done = shoppingList({ inventory: inv, recipes: [recipe], plan: [{ ...plan[0], done: true }], from: '2026-12-05', to: '2026-12-11' });
  assert.equal(done.rows.some((x) => x.item.id === 'a'), false);
});

test('sanitize: مكونات قديمة وجديدة', () => {
  const r = sanitize('recipes', { title: 'x', category: 'رئيسية', servings: 2, prepMin: 1, cookMin: 1, ingredients: [{ name: 'بصل', qty: '2 كوب' }, { name: 'ثوم', amount: '3', unit: 'قطعة', note: 'مفروم', itemId: 'z' }] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.ingredients[0], { name: 'بصل', amount: 2, unit: 'كوب', note: '', itemId: '', qty: '2 كوب' });
  assert.equal(r.data.ingredients[1].qty, '3 قطعة مفروم');
  const bad = sanitize('recipes', { title: 'x', ingredients: [{ name: 'a', amount: -1, unit: 'قطعة' }] });
  assert.equal(bad.ok, false);
  const badUnit = sanitize('recipes', { title: 'x', ingredients: [{ name: 'a', amount: 1, unit: 'برميل' }] });
  assert.equal(badUnit.ok, false);
});

test('sanitize: المخزون والسعر', () => {
  const ok = sanitize('inventory', { name: 'سكر', category: 'مخصص', qty: 2, unit: 'كجم', price: 35 });
  assert.equal(ok.ok, true);
  assert.equal(ok.data.price, 35);
  assert.equal(sanitize('inventory', { name: 'سكر', price: -5 }).ok, false);
});

test('sanitizePlan', () => {
  assert.equal(sanitizePlan({ date: '2026-12-06', slot: 'غداء', recipeId: 'r', title: 'أرز', servings: 4 }).ok, true);
  assert.equal(sanitizePlan({ date: '2026-02-31', slot: 'غداء', title: 'x', servings: 4 }).ok, false);
  assert.equal(sanitizePlan({ date: '2026-12-06', slot: 'سحور', title: 'x', servings: 4 }).ok, false);
  assert.equal(sanitizePlan({ date: '2026-12-06', slot: 'غداء', title: 'x', servings: 0 }).ok, false);
});
