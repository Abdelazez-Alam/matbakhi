// اختبارات قواعد Firestore على المحاكي: npm run test:rules (يتطلب Java).
import { readFileSync } from 'node:fs';
import test, { before, after, beforeEach } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, serverTimestamp, Timestamp } from 'firebase/firestore';

const OWNER = { uid: 'u1', email: 'abdelazez.alam@gmail.com' };
let env;
const ts = () => serverTimestamp();
const owner = () => env.authenticatedContext(OWNER.uid, { email: OWNER.email }).firestore();

const recipe = (x = {}) => ({ title: 'أرز', category: 'رئيسية', servings: 2, prepMin: 1, cookMin: 1, ingredients: [], steps: '', notes: '', favorite: false, image: '', createdAt: ts(), updatedAt: ts(), ...x });
const stock = (x = {}) => ({ name: 'رز', category: 'حبوب', qty: 1, unit: 'كجم', minQty: 0, expiry: '', location: '', notes: '', createdAt: ts(), updatedAt: ts(), ...x });
const plan = (x = {}) => ({ date: '2026-12-06', slot: 'غداء', recipeId: 'r1', title: 'أرز', servings: 2, done: false, createdAt: ts(), updatedAt: ts(), ...x });
const seed = (path, data) => env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), path), data));
const old = Timestamp.fromDate(new Date('2026-01-01'));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-matbakhi', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

test('الوصول: مجهول وغير المالك وبريد خاطئ مرفوضون', async () => {
  await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'users/u1/recipes/a'), recipe()));
  await assertFails(setDoc(doc(env.authenticatedContext('u2', { email: OWNER.email }).firestore(), 'users/u1/recipes/a'), recipe()));
  await assertFails(setDoc(doc(env.authenticatedContext('u1', { email: 'x@y.com' }).firestore(), 'users/u1/recipes/a'), recipe()));
  await assertSucceeds(setDoc(doc(owner(), 'users/u1/recipes/a'), recipe()));
});

test('الوصفات: حقول زائدة وطوابع غير الخادم مرفوضة', async () => {
  await assertFails(setDoc(doc(owner(), 'users/u1/recipes/a'), recipe({ extra: 1 })));
  await assertFails(setDoc(doc(owner(), 'users/u1/recipes/a'), recipe({ updatedAt: Timestamp.now() })));
  await assertFails(setDoc(doc(owner(), 'users/u1/recipes/a'), recipe({ servings: 0 })));
  await assertSucceeds(setDoc(doc(owner(), 'users/u1/recipes/a'), recipe({ ingredients: [{ name: 'رز', amount: 1, unit: 'كجم', note: '', itemId: '', qty: '1 كجم' }] })));
});

test('المخزون: السعر اختياري وغير سالب', async () => {
  await assertSucceeds(setDoc(doc(owner(), 'users/u1/inventory/a'), stock()));
  await assertSucceeds(setDoc(doc(owner(), 'users/u1/inventory/b'), stock({ price: 35.5 })));
  await assertFails(setDoc(doc(owner(), 'users/u1/inventory/c'), stock({ price: -1 })));
  await assertFails(setDoc(doc(owner(), 'users/u1/inventory/d'), stock({ price: 'x' })));
});

test('مستند قديم بلا price/deletedAt يقبل تحديث الكمية', async () => {
  await seed('users/u1/inventory/a', { ...stock(), createdAt: old, updatedAt: old });
  await assertSucceeds(updateDoc(doc(owner(), 'users/u1/inventory/a'), { qty: 5, updatedAt: ts() }));
});

test('الحذف الناعم والاسترجاع', async () => {
  await seed('users/u1/recipes/a', { ...recipe(), createdAt: old, updatedAt: old });
  const r = doc(owner(), 'users/u1/recipes/a');
  await assertSucceeds(updateDoc(r, { deletedAt: ts(), updatedAt: ts() }));
  await assertSucceeds(updateDoc(r, { deletedAt: null, updatedAt: ts() }));
  await assertFails(updateDoc(r, { deletedAt: 'أمس', updatedAt: ts() }));
  await assertSucceeds(deleteDoc(r));
});

test('المخطط الأسبوعي', async () => {
  await assertSucceeds(setDoc(doc(owner(), 'users/u1/plan/a'), plan()));
  await assertFails(setDoc(doc(owner(), 'users/u1/plan/b'), plan({ slot: 'سحور' })));
  await assertFails(setDoc(doc(owner(), 'users/u1/plan/c'), plan({ date: '06-12-2026' })));
  await assertFails(setDoc(doc(owner(), 'users/u1/plan/d'), plan({ servings: 101 })));
  await assertFails(setDoc(doc(owner(), 'users/u1/plan/e'), plan({ extra: true })));
});

test('التصنيفات المخصصة', async () => {
  const ok = { recipes: ['أ'], inventory: ['ب'], tools: ['ج'], updatedAt: ts() };
  await assertSucceeds(setDoc(doc(owner(), 'users/u1/meta/categories'), ok));
  await assertFails(setDoc(doc(owner(), 'users/u1/meta/categories'), { ...ok, recipes: [] }));
  await assertFails(setDoc(doc(owner(), 'users/u1/meta/categories'), { ...ok, extra: 1 }));
});

test('أي مسار آخر مرفوض', async () => {
  await assertFails(setDoc(doc(owner(), 'users/u1/other/a'), { a: 1 }));
  await assertFails(setDoc(doc(owner(), 'public/a'), { a: 1 }));
});

const settings = (x = {}) => ({ currency: 'ج.م', expiryDays: 7, shopMultiplier: 2, weekStart: 6, defaultServings: 4, updatedAt: ts(), ...x });
const aud = (x = {}) => ({ action: 'delete', ent: 'recipes', refId: 'a', label: 'أرز', at: ts(), ...x });

test('الإعدادات: قيم ضمن الحدود فقط', async () => {
  await assertSucceeds(setDoc(doc(owner(), 'users/u1/meta/settings'), settings()));
  await assertFails(setDoc(doc(owner(), 'users/u1/meta/settings'), settings({ expiryDays: 0 })));
  await assertFails(setDoc(doc(owner(), 'users/u1/meta/settings'), settings({ shopMultiplier: 6 })));
  await assertFails(setDoc(doc(owner(), 'users/u1/meta/settings'), settings({ weekStart: 3 })));
  await assertFails(setDoc(doc(owner(), 'users/u1/meta/settings'), settings({ currency: 'x'.repeat(9) })));
  await assertFails(setDoc(doc(owner(), 'users/u1/meta/settings'), settings({ extra: 1 })));
  await assertFails(setDoc(doc(env.authenticatedContext('u2', { email: OWNER.email }).firestore(), 'users/u1/meta/settings'), settings()));
});

test('سجل التدقيق: إضافة فقط، بلا تعديل أو حذف', async () => {
  await assertSucceeds(setDoc(doc(owner(), 'users/u1/audit/a1'), aud()));
  await assertFails(setDoc(doc(owner(), 'users/u1/audit/a2'), aud({ action: 'hack' })));
  await assertFails(setDoc(doc(owner(), 'users/u1/audit/a3'), aud({ label: 'x'.repeat(101) })));
  await assertFails(setDoc(doc(owner(), 'users/u1/audit/a4'), aud({ at: Timestamp.now() })));
  await assertFails(updateDoc(doc(owner(), 'users/u1/audit/a1'), { label: 'عُدّل' }));
  await assertFails(deleteDoc(doc(owner(), 'users/u1/audit/a1')));
  await assertFails(setDoc(doc(env.authenticatedContext('u2', { email: OWNER.email }).firestore(), 'users/u1/audit/a5'), aud()));
});
