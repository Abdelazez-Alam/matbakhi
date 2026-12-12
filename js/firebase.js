// نقطة واحدة لاستيراد Firebase (الإصدار مثبّت هنا فقط).
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';
import { appCheckSiteKey } from './env.js';

export const configured = !Object.values(firebaseConfig).some((v) => String(v).includes('YOUR_'));

let auth = null;
let db = null;
if (configured) {
  const app = initializeApp(firebaseConfig);
  // App Check اختياري: يحمي المفتاح العام من إساءة الاستخدام (يُفعَّل بإضافة مفتاح reCAPTCHA في js/env.js).
  if (appCheckSiteKey) {
    try {
      const ac = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js');
      ac.initializeAppCheck(app, { provider: new ac.ReCaptchaV3Provider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
    } catch (e) { console.warn('App Check غير مفعّل:', e); }
  }
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
}
export { auth, db };

export {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

export {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch,
  terminate,
  clearIndexedDbPersistence,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
