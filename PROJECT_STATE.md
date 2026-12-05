# PROJECT_STATE
- **Overview:** «مطبخي» — تطبيق شخصي للوصفات والمخزون وأدوات المطبخ (مستخدم واحد، بلا أدوار).
- **Stack:** Vanilla JS (ES Modules) + Firebase 10.14.1 (Auth Email/Password + Firestore, Spark) + PWA (sw.js) — نشر GitHub Pages، بلا أدوات بناء.
- **Collections:** `users/{uid}/recipes`, `users/{uid}/inventory`, `users/{uid}/tools` (حقول محددة في `js/schema.js` وتطابقها `firestore.rules`).
- **Rules/Auth:** وصول للمالك فقط + تحقق حقول/أنواع/أطوال + `updatedAt == request.time`؛ قفل اختياري على البريد (معلّق).
- **Routes (hash):** `#/dash`, `#/recipes`, `#/inventory`, `#/tools`, `#/settings`.
- **Env/config:** `js/firebase-config.js` (apiKey, authDomain, projectId, appId — عامة، client-side). لا أسرار خادم.
- **Decisions:** لا Storage (يتطلب Blaze) ← الصور JPEG ≤120KB داخل المستند؛ لا أدوار admin؛ PWA مفعّل.
- **Milestone:** v1 مكتمل (بانتظار إدخال إعدادات Firebase والنشر).
