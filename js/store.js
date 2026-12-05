import {
  db, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot,
  query, orderBy, limit, serverTimestamp, writeBatch,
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

export async function importMany(uid, rows) {
  for (let i = 0; i < rows.length; i += 400) {
    const b = writeBatch(db);
    rows.slice(i, i + 400).forEach((r) =>
      b.set(doc(col(uid, r.ent)), { ...r.data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await b.commit();
  }
}
