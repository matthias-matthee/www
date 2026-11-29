import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const host = 'https://www.matthiasmatthee.com';
function crawl(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? crawl(join(dir, entry.name))
      : [join(dir, entry.name)],
  );
}
test('published pages have unique titles and resolve their same-site links and images', () => {
  const pages = crawl('dist').filter((p) => p.endsWith('.html'));
  assert.ok(pages.length > 7);
  const titles = new Set();
  for (const path of pages) {
    const html = readFileSync(path, 'utf8');
    assert.match(html, /<html lang="en-ZA"/);
    assert.match(html, /<h1[ >]/);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title && !titles.has(title), path);
    titles.add(title);
    assert.ok(html.includes('rel="canonical"') && html.includes(host));
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const url = new URL(match[1], host);
      if (url.origin !== host || !match[1].startsWith('/')) continue;
      const file = join(
        'dist',
        decodeURIComponent(url.pathname),
        url.pathname.endsWith('/') ? 'index.html' : '',
      );
      assert.ok(existsSync(file), path + ' links to ' + url.pathname);
    }
  }
});
