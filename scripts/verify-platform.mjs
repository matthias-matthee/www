import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
const names = ['www', 'brand', 'design'];
const locations = process.argv.slice(2);
if (locations.length !== 3)
  throw new Error('Pass www, brand and design production dist directories.');
const mapping = Object.fromEntries(
  names.map((key, i) => [key + '.matthiasmatthee.com', resolve(locations[i])]),
);
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}
let pages = 0,
  links = 0;
for (const [host, root] of Object.entries(mapping))
  for (const file of walk(root).filter((p) => p.endsWith('.html'))) {
    const html = readFileSync(file, 'utf8');
    pages++;
    for (const [, href] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (href.startsWith('#') || href.startsWith('data:')) continue;
      const url = new URL(href, 'https://' + host);
      const dir = mapping[url.hostname];
      if (!dir) continue;
      const target = join(
        dir,
        decodeURIComponent(url.pathname),
        url.pathname.endsWith('/') ? 'index.html' : '',
      );
      assert.ok(existsSync(target), file + ' → ' + href);
      links++;
    }
  }
console.log('Verified', links, 'internal targets across', pages, 'HTML files.');
