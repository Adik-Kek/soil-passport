import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const swSource = readFileSync(join(PUBLIC_DIR, 'sw.js'), 'utf8');
const cached = [...swSource.match(/const FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)]
  .map((match) => match[1])
  .filter((file) => file !== './');

test('every file the offline cache lists exists', () => {
  for (const file of cached) assert.ok(existsSync(join(PUBLIC_DIR, file)), `${file} is missing`);
});

test('every app file is in the offline cache', () => {
  const scripts = ['js', 'vendor', 'model'].flatMap((dir) =>
    readdirSync(join(PUBLIC_DIR, dir)).map((name) => `${dir}/${name}`));
  const others = readdirSync(PUBLIC_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
    .map((entry) => entry.name);
  for (const file of [...scripts, ...others]) assert.ok(cached.includes(file), `${file} is not cached`);
});

test('the app loads nothing from other websites', () => {
  for (const file of cached.filter((name) => /\.(html|css|js)$/.test(name) && !name.startsWith('vendor/'))) {
    const source = readFileSync(join(PUBLIC_DIR, file), 'utf8');
    assert.doesNotMatch(source, /(src|href)=["']https?:|url\(["']?https?:|fetch\(["']?https?:/, file);
  }
});

test('the page uses nothing its security policy would block', () => {
  const html = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /\sstyle=/, 'inline style attribute');
  assert.doesNotMatch(html, /\son[a-z]+=/, 'inline event handler');
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/, 'inline script');
  assert.doesNotMatch(html, /<style/, 'inline style block');
});

test('every id the app looks up exists in the page', () => {
  const html = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8');
  const app = readFileSync(join(PUBLIC_DIR, 'js/app.js'), 'utf8');
  const ids = [...app.matchAll(/(?:byId|set|onClick)\('([a-z0-9-]+)'/g)].map((match) => match[1]);
  assert.ok(ids.length > 20);
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
});
