// Run after npm run build, with or without the GitHub Pages base path.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const file = relative => readFile(new URL('../dist/' + relative, import.meta.url), 'utf8');
const entry = await file('index.html');
for (const route of ['preview', 'analytics']) {
  assert.equal(await file(route + '/index.html'), entry, 'Missing or stale ' + route + ' entry');
}
const urls = [...entry.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]);
assert.ok(urls.some(url => url.endsWith('.js')));
assert.ok(urls.some(url => url.endsWith('.css')));
const base = urls[0].startsWith('/openbento/') ? '/openbento/' : '/';
for (const url of urls) {
  assert.ok(url.startsWith(base + 'assets/'), 'Non-local or misbased asset ' + url);
  const content = await file(url.slice(base.length));
  assert.ok(content.length > 0);
  if (!url.endsWith('.css')) continue;
  assert.match(content, /Inter Variable/);
  assert.match(content, /\.grid-cols-1\b/);
  assert.doesNotMatch(content, /@tailwind|@import\s|https?:\/\/fonts\./);
  const fonts = [...content.matchAll(/url\(["']?([^)"']+\.woff2)["']?\)/g)];
  assert.ok(fonts.length > 0);
  for (const [, font] of fonts) {
    assert.ok(font.startsWith(base + 'assets/'));
    assert.equal((await file(font.slice(base.length))).slice(0, 4), 'wOF2');
  }
}
assert.match(await file('inter-LICENSE.txt'), /SIL OPEN FONT LICENSE/i);
console.log('Verified local scripts, styles, fonts, license and route entry points under ' + base);
