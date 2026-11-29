import { readdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
const root = process.argv[2] || 'dist';
const production = 'https://www.matthiasmatthee.com';
async function pages(directory) {
  const found = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory()) found.push(...(await pages(path)));
    else if (item.name === 'index.html') found.push(path);
  }
  return found;
}
const urls = (await pages(root))
  .map((path) => '/' + relative(root, path).replace(/index\.html$/, ''))
  .sort();
const review = process.env.PUBLIC_REVIEW === 'true';
await writeFile(
  join(root, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls
      .map((url) => '<url><loc>' + production + url + '</loc></url>')
      .join('') +
    '</urlset>',
);
await writeFile(
  join(root, 'robots.txt'),
  review
    ? 'User-agent: *\nDisallow: /\n'
    : 'User-agent: *\nAllow: /\nSitemap: ' + production + '/sitemap.xml\n',
);
console.log('Prepared', urls.length, 'canonical routes.');
