// النسخ الاحتياطي: بناء النسخة، معاينة الاستيراد (جافة)، وسجل النسخ على هذا الجهاز.
import { ENT, sanitize, sanitizePlan } from './schema.js';
import { norm } from './logic.js';
import { prefs } from './prefs.js';

const LB = 'matbakhi-last-backup';
const HIST = 'matbakhi-backup-history';
export const ITEM_KEY = { recipes: 'title', inventory: 'name', tools: 'name' };
const clean = (s) => String(s ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();

export function markBackup(counts) {
  try {
    localStorage.setItem(LB, String(Date.now()));
    localStorage.setItem(HIST, JSON.stringify([...backupHistory(), { t: Date.now(), counts }].slice(-10)));
  } catch { /* تجاهل */ }
}
export function backupAge() {
  try { const t = Number(localStorage.getItem(LB)) || 0; return t ? Math.floor((Date.now() - t) / 86400000) : null; } catch { return null; }
}
export function backupHistory() {
  try { const a = JSON.parse(localStorage.getItem(HIST) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}

// items = {recipes, inventory, tools} (غير المحذوف)، plan = مصفوفة، cats = قوائم التصنيفات.
export function buildBackup({ items, plan, cats, settings }) {
  const out = { app: 'matbakhi', version: 3, exportedAt: new Date().toISOString() };
  for (const ent of Object.keys(ENT)) {
    out[ent] = items[ent].map((it) => { const o = {}; ENT[ent].fields.forEach((f) => { o[f.k] = it[f.k]; }); return o; });
  }
  out.plan = plan.map((p) => ({ date: p.date, slot: p.slot, title: p.title, servings: p.servings, done: !!p.done }));
  out.categories = cats;
  out.settings = settings;
  return out;
}

// معاينة جافة: لا تكتب شيئًا. existing = {recipes, inventory, tools, cats} (غير المحذوف).
export function previewImport(json, existing) {
  const res = { rows: [], invalid: 0, samples: [], dups: 0, plan: 0, planUnlinked: 0, cats: { recipes: [], inventory: [], tools: [] }, foreign: false, fatal: '' };
  if (!json || typeof json !== 'object' || Array.isArray(json)) { res.fatal = 'الملف ليس نسخة احتياطية صالحة'; return res; }
  res.foreign = json.app !== 'matbakhi';
  const known = {};
  for (const ent of Object.keys(ENT)) known[ent] = new Set((existing.cats?.[ent] || []).map(norm));

  for (const ent of Object.keys(ENT)) {
    const key = ITEM_KEY[ent];
    const have = new Set((existing[ent] || []).map((x) => norm(x[key])));
    const inFile = new Set();
    for (const raw of Array.isArray(json[ent]) ? json[ent] : []) {
      const s = sanitize(ent, raw);
      if (!s.ok) {
        res.invalid++;
        if (res.samples.length < 5) res.samples.push(`${ENT[ent].label}: ${Object.values(s.errors)[0]}`);
        continue;
      }
      const k = norm(s.data[key]);
      const dup = have.has(k) || inFile.has(k);
      inFile.add(k);
      if (dup) res.dups++;
      res.rows.push({ ent, data: s.data, dup });
      const c = s.data.category;
      if (c && !known[ent].has(norm(c))) { known[ent].add(norm(c)); res.cats[ent].push(c); }
    }
  }

  const byTitle = new Map((existing.recipes || []).map((r) => [norm(r.title), r.id]));
  for (const raw of Array.isArray(json.plan) ? json.plan : []) {
    const recipeId = byTitle.get(norm(raw && raw.title)) || '';
    const s = sanitizePlan({ ...(raw || {}), recipeId });
    if (!s.ok) { res.invalid++; continue; }
    if (!recipeId) res.planUnlinked++;
    res.rows.push({ ent: 'plan', data: s.data, dup: false });
    res.plan++;
  }

  const c = json.categories && typeof json.categories === 'object' ? json.categories : {};
  for (const ent of Object.keys(ENT)) {
    for (const name of Array.isArray(c[ent]) ? c[ent] : []) {
      const v = clean(name);
      if (v && v.length <= 40 && !known[ent].has(norm(v))) { known[ent].add(norm(v)); res.cats[ent].push(v); }
    }
  }
  return res;
}

export const pickRows = (preview, { skipDup = true } = {}) => preview.rows.filter((r) => !(skipDup && r.dup));

// دمج تصنيفات جديدة في القوائم الحالية بحد 30 لكل قسم.
export function mergeCats(cur, add) {
  const out = {};
  for (const ent of Object.keys(ENT)) out[ent] = [...cur[ent], ...(add[ent] || [])].slice(0, 30);
  return out;
}

// تصدير كامل من الخادم (بلا حد) وتنزيل الملف.
export async function exportBackup(api) {
  if (!navigator.onLine) throw Object.assign(new Error('offline'), { userMessage: 'التصدير يتطلب اتصالًا بالإنترنت' });
  const items = {};
  for (const ent of Object.keys(ENT)) items[ent] = (await api.fetchAll(ent)).filter((x) => !x.deletedAt);
  const plan = await api.fetchAll('plan');
  const cats = {};
  for (const ent of Object.keys(ENT)) cats[ent] = api.cats(ent);
  const out = buildBackup({ items, plan, cats, settings: { ...prefs } });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
  a.download = `matbakhi-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  markBackup({ recipes: out.recipes.length, inventory: out.inventory.length, tools: out.tools.length, plan: out.plan.length });
  return out;
}
