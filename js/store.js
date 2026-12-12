import {
  db, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot,
  query, orderBy, limit, serverTimestamp, writeBatch, setDoc, getDoc, getDocs, terminate, clearIndexedDbPersistence,
} from './firebase.js';

export const NAMES = ['recipes', 'inventory', 'tools', 'plan'];
// البيانات معزولة لكل مستخدم: users/{uid}/{collection}/{docId}
const col = (uid, n) => collection(db, 'users', uid, n);

const toItem = (d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) });

// اشتراك لقسم واحد بحد قابل للزيادة (تحميل المزيد). pending = توجد كتابات لم تُزامَن بعد.
export const subscribeEntity = (uid, n, lim, onData, onError) =>
  onSnapshot(
    query(col(uid, n), orderBy('updatedAt', 'desc'), limit(lim)),
    { includeMetadataChanges: true },
    (snap) => onData(n, snap.docs.map(toItem), snap.metadata.hasPendingWrites),
    (e) => onError(n, e),
  );

// قراءة كاملة لمرة واحدة (للتصدير) بلا حد صامت.
export async function fetchAll(uid, n) {
  const snap = await getDocs(query(col(uid, n), orderBy('updatedAt', 'desc')));
  return snap.docs.map(toItem);
}

export const create = (uid, n, data) =>
  addDoc(col(uid, n), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

export const update = (uid, n, id, data) =>
  updateDoc(doc(db, 'users', uid, n, id), { ...data, updatedAt: serverTimestamp() });

// حذف ناعم: يبقى المستند في «السلة» مع deletedAt حتى يُسترجع أو يُحذف نهائيًا.
export const softDelete = (uid, n, id) => update(uid, n, id, { deletedAt: serverTimestamp() });
export const restore = (uid, n, id) => update(uid, n, id, { deletedAt: null });
export const remove = (uid, n, id) => deleteDoc(doc(db, 'users', uid, n, id));

export async function removeMany(uid, rows) {
  for (let i = 0; i < rows.length; i += 400) {
    const b = writeBatch(db);
    rows.slice(i, i + 400).forEach((r) => b.delete(doc(db, 'users', uid, r.ent, r.id)));
    await b.commit();
  }
}

// خصم الطبخ من المخزون بدفعة ذرية (الكل أو لا شيء).
export async function cook(uid, updates) {
  const b = writeBatch(db);
  updates.forEach((u) => b.update(doc(db, 'users', uid, 'inventory', u.id), { qty: u.qty, updatedAt: serverTimestamp() }));
  await b.commit();
}

// دفعات محدودة بالعدد والحجم (حد طلب Firestore نحو 10MB).
export async function importMany(uid, rows) {
  let b = writeBatch(db);
  let count = 0;
  let size = 0;
  let saved = 0;
  const flush = async () => {
    try { await b.commit(); } catch (e) {
      if (!saved) throw e;
      throw Object.assign(new Error('partial'), { userMessage: `استيراد جزئي: حُفظ ${saved} من ${rows.length}` });
    }
    saved += count; b = writeBatch(db); count = 0; size = 0;
  };
  for (const r of rows) {
    const s = new Blob([JSON.stringify(r.data)]).size;
    if (count && (count >= 400 || size + s > 5e6)) await flush();
    b.set(doc(col(uid, r.ent)), { ...r.data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    count++; size += s;
  }
  if (count) await flush();
}

/* ---------- التصنيفات المخصصة: users/{uid}/meta/categories ---------- */
const catsDoc = (uid) => doc(db, 'users', uid, 'meta', 'categories');
const catsData = (lists) => ({
  recipes: lists.recipes.map(String), inventory: lists.inventory.map(String), tools: lists.tools.map(String),
  updatedAt: serverTimestamp(),
});

export const subscribeCats = (uid, onData, onError) =>
  onSnapshot(catsDoc(uid), (s) => onData(s.exists() ? s.data() : null), onError);

export const saveCats = (uid, lists) => setDoc(catsDoc(uid), catsData(lists));

// إعادة تسمية: تُحفظ القائمة وتُحدَّث تصنيفات العناصر المرتبطة (دفعات ≤ 400 عملية).
export async function renameCategory(uid, n, items, from, to, lists) {
  const hit = items.filter((x) => x.category === from);
  const chunks = [];
  for (let i = 0; i < hit.length; i += 399) chunks.push(hit.slice(i, i + 399));
  if (!chunks.length) chunks.push([]);
  for (let i = 0; i < chunks.length; i++) {
    const b = writeBatch(db);
    if (i === 0) b.set(catsDoc(uid), catsData(lists));
    chunks[i].forEach((it) => b.update(doc(db, 'users', uid, n, it.id), { category: to, updatedAt: serverTimestamp() }));
    await b.commit();
  }
}

/* ---------- إعدادات التشغيل: users/{uid}/meta/settings ---------- */
const setDocRef = (uid) => doc(db, 'users', uid, 'meta', 'settings');
export const subscribeSettings = (uid, onData, onError) =>
  onSnapshot(setDocRef(uid), (s) => onData(s.exists() ? s.data() : null), onError);
export const saveSettings = (uid, d) =>
  setDoc(setDocRef(uid), { ...d, updatedAt: serverTimestamp() });

/* ---------- سجل التدقيق (إضافة فقط) ---------- */
export const AUDIT_LABELS = {
  delete: 'حذف', restore: 'استرجاع', purge: 'حذف نهائي', empty_trash: 'إفراغ السلة', cook: 'طبخ', import: 'استيراد',
  rename_category: 'إعادة تسمية تصنيف', bulk_update: 'تعديل جماعي', bulk_delete: 'حذف جماعي', merge: 'دمج مكرر', wipe: 'مسح كل البيانات', fix: 'إصلاح',
};
const cut = (v, n) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, '').slice(0, n);
// «أطلق وانسَ»: لا يُنتظر ولا يُفشل العملية الأصلية أبدًا.
export function audit(uid, action, ent = '', refId = '', label = '') {
  try {
    addDoc(col(uid, 'audit'), { action, ent: cut(ent, 20), refId: cut(refId, 40), label: cut(label, 100), at: serverTimestamp() }).catch(() => {});
  } catch { /* تجاهل */ }
}
export async function fetchAudit(uid, lim = 60) {
  const snap = await getDocs(query(col(uid, 'audit'), orderBy('at', 'desc'), limit(lim)));
  return snap.docs.map(toItem);
}

/* ---------- عمليات الإدارة ---------- */
// rows = [{ent, id, patch}] بدفعات ≤ 400.
export async function bulkUpdate(uid, rows) {
  for (let i = 0; i < rows.length; i += 400) {
    const b = writeBatch(db);
    rows.slice(i, i + 400).forEach((r) => b.update(doc(db, 'users', uid, r.ent, r.id), { ...r.patch, updatedAt: serverTimestamp() }));
    await b.commit();
  }
}
export const bulkSoftDelete = (uid, rows) => bulkUpdate(uid, rows.map((r) => ({ ...r, patch: { deletedAt: serverTimestamp() } })));

// دمج مكرر بدفعة ذرية: تحديث المُبقى + حذف ناعم للمكررات + إعادة ربط الوصفات.
export async function mergeItems(uid, fix) {
  const b = writeBatch(db);
  const t = serverTimestamp();
  b.update(doc(db, 'users', uid, fix.ent, fix.keepId), { ...fix.patch, updatedAt: t });
  fix.dupeIds.forEach((id) => b.update(doc(db, 'users', uid, fix.ent, id), { deletedAt: t, updatedAt: t }));
  fix.relinks.forEach((r) => b.update(doc(db, 'users', uid, 'recipes', r.id), { ingredients: r.ingredients, updatedAt: t }));
  await b.commit();
}

export const deleteDocById = (uid, n, id) => deleteDoc(doc(db, 'users', uid, n, id));

// مسح كل البيانات (يُبقي الإعدادات وسجل التدقيق): حذف نهائي بدفعات.
export async function wipeAll(uid) {
  let n = 0;
  for (const ent of NAMES) {
    const rows = (await fetchAll(uid, ent)).map((x) => ({ ent, id: x.id }));
    await removeMany(uid, rows);
    n += rows.length;
  }
  await deleteDoc(catsDoc(uid)).catch(() => {});
  return n;
}

// فحص القواعد: قراءة كل المسارات، وكتابة اختيارية بمستندات مؤقتة تُحذف فورًا.
const withTimeout = (p, ms = 10000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
const T = () => serverTimestamp();
const PROBE = {
  recipes: () => ({ title: 'فحص', category: 'أخرى', servings: 1, prepMin: 0, cookMin: 0, ingredients: [], steps: '', notes: '', favorite: false, image: '', createdAt: T(), updatedAt: T() }),
  inventory: () => ({ name: 'فحص', category: 'أخرى', qty: 0, unit: 'قطعة', price: 0, minQty: 0, expiry: '', location: '', notes: '', createdAt: T(), updatedAt: T() }),
  tools: () => ({ name: 'فحص', category: 'أخرى', status: 'جيدة', qty: 1, location: '', purchaseDate: '', notes: '', createdAt: T(), updatedAt: T() }),
  plan: () => ({ date: '2000-01-01', slot: 'غداء', recipeId: '', title: 'فحص', servings: 1, done: false, createdAt: T(), updatedAt: T() }),
};
export async function probeRules(uid, { write = false } = {}) {
  const out = [];
  const run = async (name, fn) => {
    try { await withTimeout(fn()); out.push({ name, ok: true }); } catch (e) { out.push({ name, ok: false, err: e.code || e.message }); }
  };
  for (const n of [...NAMES, 'audit']) await run(`قراءة ${n}`, () => getDocs(query(col(uid, n), limit(1))));
  await run('قراءة meta/categories', () => getDoc(catsDoc(uid)));
  await run('قراءة meta/settings', () => getDoc(setDocRef(uid)));
  if (write) {
    for (const n of NAMES) {
      await run(`كتابة ${n}`, async () => {
        const ref = await addDoc(col(uid, n), PROBE[n]());
        await deleteDoc(ref);
      });
    }
  }
  return out;
}

// مسح كاش Firestore المحلي (لا يُستدعى مع وجود كتابات معلقة).
export async function clearLocalCache() {
  await terminate(db);
  await clearIndexedDbPersistence(db);
}
