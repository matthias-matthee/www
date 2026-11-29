import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { resolve, join, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const [www, brand, design, output] = process.argv.slice(2);
if (!www || !brand || !design || !output)
  throw new Error(
    'Pass the www, brand and design review build directories and an output directory.',
  );
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
};
const routes = Object.create(null),
  bodies = Object.create(null);
async function add(directory, root, prefix) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) {
      await add(file, root, prefix);
      continue;
    }
    const type = mime[extname(file)];
    if (!type) continue;
    const raw = await readFile(file);
    const hash = createHash('sha256').update(type).update(raw).digest('hex');
    bodies[hash] ??= [type, raw.toString('base64')];
    const path = prefix + '/' + relative(root, file).replaceAll('\\', '/');
    routes[path] = hash;
    if (path.endsWith('/index.html')) routes[path.slice(0, -10)] = hash;
  }
}
for (const [dir, prefix] of [
  [www, ''],
  [brand, '/brand'],
  [design, '/design'],
]) {
  const root = resolve(dir);
  const home = await readFile(join(root, 'index.html'), 'utf8');
  if (!home.includes('noindex,nofollow'))
    throw new Error('Only synthetic review builds may be packaged.');
  await add(root, root, prefix);
}
const worker = fileURLToPath(new URL('../review/worker.mjs', import.meta.url));
await mkdir(join(output, 'server'), { recursive: true });
await build({
  entryPoints: [worker],
  outfile: join(output, 'server', 'index.js'),
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  plugins: [
    {
      name: 'compiled-sites',
      setup(builder) {
        builder.onResolve({ filter: /^virtual:atelier-assets$/ }, () => ({
          path: 'assets',
          namespace: 'preview',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'preview' }, () => ({
          contents:
            'export const routes=' +
            JSON.stringify(routes) +
            ';export const bodies=' +
            JSON.stringify(bodies) +
            ';',
          loader: 'js',
        }));
      },
    },
  ],
});
console.log(
  'Packaged',
  Object.keys(routes).length,
  'paths and',
  Object.keys(bodies).length,
  'distinct assets.',
);
