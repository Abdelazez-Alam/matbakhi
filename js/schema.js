import { IMG_MAX } from './utils.js';
import { parseQty, round2 } from './logic.js';

export const CATS = {
  recipes: ['رئيسية', 'شوربة', 'سلطة', 'مقبلات', 'حلويات', 'مخبوزات', 'مشروبات', 'فطور', 'أخرى'],
  inventory: ['خضروات', 'فواكه', 'لحوم', 'دواجن', 'أسماك', 'ألبان', 'حبوب وبقوليات', 'توابل', 'معلبات', 'مجمدات', 'مشروبات', 'أخرى'],
  tools: ['أواني طبخ', 'سكاكين', 'أجهزة كهربائية', 'أدوات خبز', 'أدوات تقديم', 'تخزين', 'أخرى'],
};
export const UNITS = ['قطعة', 'كجم', 'جم', 'لتر', 'مل', 'علبة', 'كيس', 'حزمة', 'كوب', 'ملعقة'];
export const STATUS = ['ممتاز', 'جيد', 'يحتاج صيانة', 'معطل'];
export const PLAN_SLOTS = ['فطور', 'غداء', 'عشاء', 'وجبة خفيفة'];

const select = (k, label, opts) => ({ k, label, t: 'select', opts, def: opts[0] });

export const ENT = {
  recipes: {
    label: 'وصفة', plural: 'الوصفات', icon: '🍲', cats: CATS.recipes, title: 'title',
    fields: [
      { k: 'title', label: 'اسم الوصفة', t: 'text', req: true, max: 100 },
      select('category', 'التصنيف', CATS.recipes),
      { k: 'servings', label: 'عدد الأشخاص', t: 'int', min: 1, max: 100, def: 4 },
      { k: 'prepMin', label: 'وقت التحضير (دقيقة)', t: 'int', min: 0, max: 1440, def: 15 },
      { k: 'cookMin', label: 'وقت الطهي (دقيقة)', t: 'int', min: 0, max: 1440, def: 30 },
      { k: 'ingredients', label: 'المكونات', t: 'list', max: 50 },
      { k: 'steps', label: 'طريقة التحضير', t: 'textarea', max: 5000 },
      { k: 'notes', label: 'ملاحظات', t: 'textarea', max: 2000 },
      { k: 'favorite', label: 'مفضلة ⭐', t: 'bool', def: false },
      { k: 'image', label: 'صورة (اختياري)', t: 'image' },
    ],
  },
  inventory: {
    label: 'صنف', plural: 'المخزون', icon: '🥫', cats: CATS.inventory, title: 'name',
    fields: [
      { k: 'name', label: 'اسم الصنف', t: 'text', req: true, max: 100 },
      select('category', 'التصنيف', CATS.inventory),
      { k: 'qty', label: 'الكمية', t: 'num', min: 0, max: 1000000, def: 1 },
      select('unit', 'الوحدة', UNITS),
      { k: 'price', label: 'سعر الوحدة (اختياري)', t: 'num', min: 0, max: 1000000, def: 0 },
      { k: 'minQty', label: 'حد التنبيه (أقل كمية)', t: 'num', min: 0, max: 1000000, def: 0 },
      { k: 'expiry', label: 'تاريخ الانتهاء', t: 'date' },
      { k: 'location', label: 'مكان التخزين', t: 'text', max: 60 },
      { k: 'notes', label: 'ملاحظات', t: 'textarea', max: 500 },
    ],
  },
  tools: {
    label: 'أداة', plural: 'الأدوات', icon: '🔪', cats: CATS.tools, title: 'name',
    fields: [
      { k: 'name', label: 'اسم الأداة', t: 'text', req: true, max: 100 },
      select('category', 'التصنيف', CATS.tools),
      select('status', 'الحالة', STATUS),
      { k: 'qty', label: 'العدد', t: 'int', min: 0, max: 1000, def: 1 },
      { k: 'location', label: 'مكان التخزين', t: 'text', max: 60 },
      { k: 'purchaseDate', label: 'تاريخ الشراء', t: 'date' },
      { k: 'notes', label: 'ملاحظات', t: 'textarea', max: 500 },
    ],
  },
};

const clean = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
const IMG_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

// تنقية + تحقق من أي مدخل (نموذج أو ملف استيراد). المخرجات تطابق firestore.rules.
export function sanitize(ent, raw) {
  const data = {};
  const errors = {};
  for (const f of ENT[ent].fields) {
    const v = raw ? raw[f.k] : undefined;
    switch (f.t) {
      case 'text':
      case 'textarea': {
        const s = clean(v);
        if (f.req && !s) errors[f.k] = 'هذا الحقل مطلوب';
        else if (s.length > f.max) errors[f.k] = `الحد الأقصى ${f.max} حرفًا`;
        data[f.k] = s;
        break;
      }
      case 'select': {
        const s = f.k === 'category' ? clean(v ?? f.def) : String(v ?? f.def);
        if (f.k === 'category' ? (!s || s.length > 40) : !f.opts.includes(s)) errors[f.k] = 'قيمة غير صالحة';
        data[f.k] = s;
        break;
      }
      case 'int':
      case 'num': {
        const n = v === '' || v == null ? f.def : Number(v);
        const bad = !Number.isFinite(n) || (f.t === 'int' && !Number.isInteger(n)) || n < f.min || n > f.max;
        if (bad) errors[f.k] = `أدخل رقمًا من ${f.min} إلى ${f.max}`;
        data[f.k] = n;
        break;
      }
      case 'date': {
        const s = clean(v);
        if (s && !validDate(s)) errors[f.k] = 'تاريخ غير صالح';
        data[f.k] = s;
        break;
      }
      case 'bool':
        data[f.k] = v === true;
        break;
      case 'image': {
        const s = typeof v === 'string' ? v : '';
        if (s && (s.length > IMG_MAX || !IMG_RE.test(s))) errors[f.k] = 'صورة غير صالحة';
        data[f.k] = s && !errors[f.k] ? s : '';
        break;
      }
      case 'list': {
        const arr = Array.isArray(v) ? v : [];
        const out = [];
        for (const it of arr) {
          const name = clean(it && it.name);
          if (!name) continue;
          // نسخ قديمة: {name, qty} نصية ← تُحوَّل إلى كمية ووحدة وملاحظة.
          const legacy = it && !('amount' in it) && !('unit' in it) && !('note' in it) && it.qty;
          const src = legacy ? parseQty(clean(it.qty), UNITS) : it;
          const amount = src.amount === '' || src.amount == null ? null : Number(src.amount);
          const unit = clean(src.unit);
          const note = clean(src.note);
          const itemId = clean(it.itemId);
          if (name.length > 80 || note.length > 30 || itemId.length > 40) { errors[f.k] = 'اسم المكوّن ≤ 80 والملاحظة ≤ 30 حرفًا'; break; }
          if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > 1000000)) { errors[f.k] = 'كمية مكوّن غير صالحة'; break; }
          if (unit && !UNITS.includes(unit)) { errors[f.k] = 'وحدة مكوّن غير صالحة'; break; }
          const qty = [amount !== null ? String(round2(amount)) : '', unit, note].filter(Boolean).join(' ');
          out.push({ name, amount, unit, note, itemId, qty });
        }
        if (out.length > f.max) errors[f.k] = `الحد الأقصى ${f.max} مكوّنًا`;
        data[f.k] = out;
        break;
      }
      default:
        break;
    }
  }
  return { data, errors, ok: Object.keys(errors).length === 0 };
}

// وجبة في المخطط الأسبوعي: users/{uid}/plan/{id}
export function sanitizePlan(raw) {
  const r = raw || {};
  const errors = {};
  const date = clean(r.date);
  const slot = clean(r.slot);
  const recipeId = clean(r.recipeId);
  const title = clean(r.title);
  const servings = Number(r.servings);
  if (!validDate(date)) errors.date = 'تاريخ غير صالح';
  if (!PLAN_SLOTS.includes(slot)) errors.slot = 'وجبة غير صالحة';
  if (recipeId.length > 40) errors.recipeId = 'معرّف غير صالح';
  if (!title || title.length > 100) errors.title = 'عنوان غير صالح';
  if (!Number.isInteger(servings) || servings < 1 || servings > 100) errors.servings = 'عدد الأشخاص من 1 إلى 100';
  return { data: { date, slot, recipeId, title, servings, done: r.done === true }, errors, ok: Object.keys(errors).length === 0 };
}
