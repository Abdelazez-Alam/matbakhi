# PROJECT_STATE
- **Overview:** «مطبخي» — تطبيق شخصي للوصفات والمخزون وأدوات المطبخ (مستخدم واحد، بلا أدوار).
- **Stack:** Vanilla JS (ES Modules) + Firebase 10.14.1 (Auth Email/Password + Firestore, Spark) + PWA (sw.js) — نشر GitHub Pages، بلا أدوات بناء.
- **Collections:** `users/{uid}/recipes`, `users/{uid}/inventory`, `users/{uid}/tools` + `users/{uid}/meta/categories` (تصنيفات مخصصة لكل قسم؛ حقول محددة في `js/schema.js` وتطابقها `firestore.rules`).
- **Rules/Auth:** المالك فقط + قفل البريد مفعّل + تحقق حقول/أنواع/أطوال + `updatedAt == request.time`؛ `initializeAuth`؛ قفل `uid` معلّق.
- **Routes (hash):** `#/dash`, `#/recipes`, `#/inventory`, `#/tools`, `#/settings`.
- **Env/config:** `js/firebase-config.js` (matbakhi-16b0f، قيم عامة client-side). لا أسرار خادم.
- **Decisions:** لا Storage (يتطلب Blaze) ← الصور JPEG ≤120KB داخل المستند؛ لا أدوار admin؛ PWA مفعّل (SW v4).
- **Limits:** استيراد 50MB / 1500 عنصر بدفعات؛ العرض والتصدير أحدث 500 لكل قسم.
- **Milestone:** حذف العناصر من النافذة + إدارة التصنيفات المخصصة؛ بانتظار نشر القواعد الجديدة والاختبار الحي.
