import {
  db, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot,
  query, orderBy, limit, serverTimestamp, writeBatch, setDoc, getDocs,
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
