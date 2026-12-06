import {
  db, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot,
  query, orderBy, limit, serverTimestamp, writeBatch, setDoc,
} from './firebase.js';

export const NAMES = ['recipes', 'inventory', 'tools'];
// البيانات معزولة لكل مستخدم: users/{uid}/{collection}/{docId}
const col = (uid, n) => collection(db, 'users', uid, n);

export function subscribeAll(uid, onData, onError) {
  const unsubs = NAMES.map((n) =>
    onSnapshot(
      query(col(uid, n), orderBy('updatedAt', 'desc'), limit(500)),
      (snap) => onData(n, snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))),
      (e) => onError(n, e),
    ));
  return () => unsubs.forEach((u) => u());
}

export const create = (uid, n, data) =>
  addDoc(col(uid, n), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

export const update = (uid, n, id, data) =>
  updateDoc(doc(db, 'users', uid, n, id), { ...data, updatedAt: serverTimestamp() });

export const remove = (uid, n, id) => deleteDoc(doc(db, 'users', uid, n, id));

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
