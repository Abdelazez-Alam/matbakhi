// مراقبة أخطاء خفيفة: سجل محلي لآخر 20 خطأ + إرسال اختياري إلى Sentry (بلا SDK).
import { sentryDsn } from './env.js';

const KEY = 'matbakhi-errors';
const IGNORE = /ResizeObserver loop|Script error\.?$/i;

export const getErrors = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
export const clearErrors = () => { try { localStorage.removeItem(KEY); } catch { /* تجاهل */ } };

function endpoint() {
  if (!sentryDsn) return null;
  try {
    const u = new URL(sentryDsn);
    const pid = u.pathname.replace(/^\//, '');
    return u.username && pid ? `https://${u.host}/api/${pid}/store/?sentry_key=${u.username}&sentry_version=7` : null;
  } catch { return null; }
}

let sent = [];
function send(entry) {
  const url = endpoint();
  const now = Date.now();
  sent = sent.filter((t) => now - t < 60000);
  if (!url || sent.length >= 5) return; // حد 5 تقارير في الدقيقة
  sent.push(now);
  const body = {
    platform: 'javascript', level: 'error', timestamp: now / 1000,
    message: entry.msg, request: { url: entry.url },
    exception: { values: [{ type: 'Error', value: entry.msg, stacktrace: undefined }] },
    extra: { stack: entry.stack },
  };
  fetch(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {});
}

function report(err, fallback) {
  const msg = String((err && err.message) || fallback || 'خطأ').slice(0, 300);
  if (IGNORE.test(msg)) return;
  const entry = { t: new Date().toISOString(), msg, stack: String((err && err.stack) || '').slice(0, 1500), url: location.pathname + location.hash };
  try { localStorage.setItem(KEY, JSON.stringify([...getErrors(), entry].slice(-20))); } catch { /* تجاهل */ }
  send(entry);
}

export function initMonitor() {
  addEventListener('error', (e) => report(e.error, e.message));
  addEventListener('unhandledrejection', (e) => report(e.reason, 'Unhandled rejection'));
}
