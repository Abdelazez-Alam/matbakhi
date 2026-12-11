// إعدادات التشغيل (تُحفظ في users/{uid}/meta/settings). نقي بلا DOM ولا Firebase.
export const DEFAULT_PREFS = Object.freeze({ currency: '', expiryDays: 7, shopMultiplier: 2, weekStart: 6, defaultServings: 4 });
export const WEEK_STARTS = [[6, 'السبت'], [0, 'الأحد'], [1, 'الاثنين']];

// القيم الحالية (كائن حي يقرأه بقية التطبيق).
export const prefs = { ...DEFAULT_PREFS };

const clean = (s) => String(s ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();

export function sanitizePrefs(raw) {
  const r = raw || {};
  const D = DEFAULT_PREFS;
  const errors = {};
  const currency = clean(r.currency ?? D.currency);
  const expiryDays = Number(r.expiryDays ?? D.expiryDays);
  const shopMultiplier = Number(r.shopMultiplier ?? D.shopMultiplier);
  const weekStart = Number(r.weekStart ?? D.weekStart);
  const defaultServings = Number(r.defaultServings ?? D.defaultServings);
  if (currency.length > 8) errors.currency = 'حتى 8 أحرف';
  if (!Number.isInteger(expiryDays) || expiryDays < 1 || expiryDays > 60) errors.expiryDays = 'من 1 إلى 60 يومًا';
  if (!Number.isFinite(shopMultiplier) || shopMultiplier < 1 || shopMultiplier > 5) errors.shopMultiplier = 'من 1 إلى 5';
  if (!WEEK_STARTS.some(([d]) => d === weekStart)) errors.weekStart = 'يوم غير صالح';
  if (!Number.isInteger(defaultServings) || defaultServings < 1 || defaultServings > 100) errors.defaultServings = 'من 1 إلى 100';
  return { data: { currency, expiryDays, shopMultiplier, weekStart, defaultServings }, errors, ok: Object.keys(errors).length === 0 };
}

// doc = مستند Firestore أو null (الافتراضي). أي قيمة غير صالحة تُهمل كلها.
export function applyPrefs(doc) {
  const s = doc ? sanitizePrefs(doc) : null;
  Object.assign(prefs, DEFAULT_PREFS, s && s.ok ? s.data : {});
}
