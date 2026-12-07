// إعدادات اختيارية (قيم عامة وليست أسرارًا). اتركها فارغة لتعطيل الميزة.

// App Check: فعّله من Firebase Console ← App Check ← سجّل التطبيق بـ reCAPTCHA v3
// ثم ضع مفتاح الموقع (Site key) هنا، وبعد التأكد من عمل التطبيق فعّل Enforce لـ Firestore.
export const appCheckSiteKey = '';

// مراقبة الأخطاء (Sentry) دون مكتبة: ضع DSN من Sentry ← Project Settings ← Client Keys.
// يُرسل نص الخطأ ومساره فقط، بلا بيانات شخصية.
export const sentryDsn = '';
