import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { APP_VERSION, CACHE_VERSION } from '../../js/version.js';

const sw = readFileSync('sw.js', 'utf8');

test('sw.js: رقم الكاش يطابق version.js', () => {
  assert.equal(/const V = '([^']+)'/.exec(sw)[1], `matbakhi-${CACHE_VERSION}`);
  assert.match(APP_VERSION, /^\d+\.\d+\.\d+$/);
});

test('sw.js: كل ملفات js/ مدرجة في SHELL', () => {
  const shell = /const SHELL = \[([\s\S]*?)\];/.exec(sw)[1];
  for (const f of readdirSync('js').filter((x) => x.endsWith('.js'))) assert.ok(shell.includes(`'js/${f}'`), `js/${f} غير مدرج في SHELL`);
});
