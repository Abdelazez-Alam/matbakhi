// استيراد نسخة احتياطية: اختيار ملف ← معاينة جافة ← تأكيد ← كتابة بدفعات.
import { h, openModal, toast, errMsg } from './utils.js';
import { ENT } from './schema.js';
import { previewImport, pickRows, mergeCats } from './backup.js';

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_ROWS = 1500;

async function loadExisting(api) {
  const ex = { cats: {} };
  for (const ent of Object.keys(ENT)) {
    ex[ent] = (await api.fetchAll(ent)).filter((x) => !x.deletedAt);
    ex.cats[ent] = api.cats(ent);
  }
  return ex;
}

export function importFlow(api) {
  if (!navigator.onLine) { toast('الاستيراد يتطلب اتصالًا بالإنترنت', 'error'); return; }
  const input = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  input.addEventListener('change', async () => {
    const fl = input.files && input.files[0];
    input.remove();
    if (!fl) return;
    if (fl.size > MAX_BYTES) { toast('الملف كبير جدًا (الحد 50MB)', 'error'); return; }
    let json;
    try { json = JSON.parse(await fl.text()); } catch { toast('ملف JSON غير صالح', 'error'); return; }
    try {
      const existing = await loadExisting(api);
      showPreview(api, previewImport(json, existing));
    } catch (e) { toast(errMsg(e), 'error'); }
  });
  document.body.append(input);
  input.click();
}

function showPreview(api, pv) {
  if (pv.fatal) { toast(pv.fatal, 'error'); return; }
  if (!pv.rows.length) { toast('لا توجد بيانات صالحة في الملف', 'error'); return; }
  const count = (ent) => pv.rows.filter((r) => r.ent === ent).length;
  const skip = h('input', { type: 'checkbox', checked: true, id: 'imp-skip' });
  const list = h('ul', { class: 'imp-list' },
    ...Object.keys(ENT).map((e) => h('li', { text: `${ENT[e].icon} ${ENT[e].plural}: ${count(e)}` })),
    h('li', { text: `📅 وجبات المخطط: ${pv.plan}${pv.planUnlinked ? ` (${pv.planUnlinked} بلا وصفة مطابقة)` : ''}` }),
    h('li', { text: `🔁 مكررة (نفس الاسم موجود): ${pv.dups}` }),
    h('li', { text: `🏷️ تصنيفات جديدة: ${Object.values(pv.cats).reduce((s, a) => s + a.length, 0)}` }),
    h('li', { text: `⛔ صفوف غير صالحة تُتجاهل: ${pv.invalid}` }));
  const bad = pv.samples.length ? h('details', {}, h('summary', { text: 'أمثلة على غير الصالح' }), h('ul', {}, pv.samples.map((s) => h('li', { text: s })))) : null;
  const warn = pv.foreign ? h('p', { class: 'err', text: 'تنبيه: الملف ليس من «مطبخي»، تحقق من محتواه.' }) : null;
  const go = h('button', { type: 'button', class: 'btn primary', text: 'استيراد' });
  const cancel = h('button', { type: 'button', class: 'btn ghost', text: 'إلغاء' });
  const body = h('div', { class: 'form' },
    h('p', { class: 'muted', text: 'معاينة فقط — لم يُكتب شيء بعد.' }), warn, list, bad,
    h('label', { class: 'row' }, skip, h('span', { text: ' تخطي العناصر المكررة (موصى به)' })),
    h('div', { class: 'row wrap' }, go, cancel));
  const m = openModal('معاينة الاستيراد', body);
  cancel.addEventListener('click', () => m.close());
  go.addEventListener('click', async () => {
    const rows = pickRows(pv, { skipDup: skip.checked });
    if (!rows.length) { toast('لا شيء جديد للاستيراد', 'info'); return; }
    if (rows.length > MAX_ROWS) { toast(`الحد الأقصى ${MAX_ROWS} عنصر لكل استيراد`, 'error'); return; }
    go.disabled = true;
    try {
      const cur = {};
      for (const e of Object.keys(ENT)) cur[e] = api.cats(e);
      if (Object.values(pv.cats).some((a) => a.length)) await api.saveCats(mergeCats(cur, pv.cats));
      await api.importMany(rows);
      api.audit('import', '', '', `${rows.length} عنصر`);
      toast(`تم استيراد ${rows.length} ✅`, 'ok');
      m.close();
    } catch (e) { toast(errMsg(e), 'error'); go.disabled = false; }
  });
}
