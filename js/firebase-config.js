// إعدادات Firebase للويب — هذه المفاتيح عامة بطبيعتها (ليست أسرارًا).
// الحماية الفعلية تأتي من firestore.rules + تقييد المفتاح بالنطاق + Authorized domains.
// استبدل القيم من: Firebase Console > Project settings > Your apps > Web app
export const firebaseConfig = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  appId: 'YOUR_APP_ID',
};
