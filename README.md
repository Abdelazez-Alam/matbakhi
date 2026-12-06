# 🍳 مطبخي

تطبيق شخصي لإدارة **الوصفات** و**المخزون** و**أدوات المطبخ**. واجهة عربية RTL متجاوبة، PWA تعمل دون اتصال، قاعدة بيانات **Firebase (خطة Spark المجانية)**، ويُنشر على **GitHub Pages**.

## 1) إعداد Firebase (مجاني، بدون بطاقة)
1. [console.firebase.google.com](https://console.firebase.google.com) ← Add project (عطّل Analytics).
2. **Build > Authentication > Sign-in method** ← فعّل **Email/Password**.
3. **Build > Firestore Database** ← Create database (Production mode) ← انسخ محتوى `firestore.rules` في تبويب **Rules** ثم Publish.
4. **Project settings > Your apps > Web (`</>`)** ← انسخ القيم إلى `js/firebase-config.js`.
5. **Authentication > Settings > Authorized domains** ← أضف `USERNAME.github.io`.
6. (موصى به) في Google Cloud Console ← APIs & Services ← Credentials ← قيّد مفتاح الـ API بـ **HTTP referrers**: `https://USERNAME.github.io/*` و`https://PROJECT_ID.firebaseapp.com/*` (صفحة إعادة تعيين كلمة المرور).
7. **قفل التطبيق على بريدك:** السطر `request.auth.token.email == '...'` في `firestore.rules` مفعّل؛ تأكد أن البريد بريدك وانشر القواعد، ثم أنشئ حسابك من التطبيق.

> **مهم عند التحديث:** انسخ `firestore.rules` كاملًا إلى تبويب Rules في Firestore ثم Publish، وإلا لن تُحفظ التصنيفات المخصصة.

## 2) النشر على GitHub Pages
1. أنشئ مستودعًا وارفع محتوى المجلد (الملف `.nojekyll` موجود).
2. **Settings > Pages** ← Source: `Deploy from a branch` ← `main` / `(root)`.
3. افتح `https://USERNAME.github.io/REPO/`.

## الأمان
- عزل كامل للبيانات: `users/{uid}/...` ولا يقرأها أو يكتبها إلا مالكها، مع تحقق من الحقول والأنواع والأطوال في القواعد.
- لا `innerHTML` مطلقًا (حماية XSS) + سياسة CSP صارمة + تنقية المدخلات في العميل ثم التحقق في الخادم عبر القواعد.
- لا أسرار في الكود: إعدادات Firebase للويب عامة بطبيعتها؛ الحماية من القواعد وتقييد المفتاح.
- رسائل أخطاء عامة لا تكشف وجود الحسابات، وتأكيد قبل أي حذف أو استيراد، ونسخ احتياطي JSON من «الإعدادات».

## ملاحظات
- **الصور:** Cloud Storage يتطلب خطة Blaze (ربط بطاقة) حتى مع الحصة المجانية، لذا لم يُستخدم. تُضغط الصور في المتصفح إلى ≤120KB وتُحفظ داخل مستند الوصفة.
- الحصة المجانية Spark تكفي استخدامًا شخصيًا بسهولة (50 ألف قراءة/يوم، 20 ألف كتابة/يوم).
- لتحديث نسخة PWA بعد تعديل الملفات غيّر `V` في `sw.js`.

## الهيكل
```
index.html · sw.js · manifest.webmanifest · firestore.rules
css/style.css
js/{app,views,schema,store,utils,firebase,firebase-config}.js
icons/
```
