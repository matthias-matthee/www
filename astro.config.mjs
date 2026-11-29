import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://www.matthiasmatthee.com',
  base: process.env.ATELIER_MOUNT || '/',
  output: 'static',
  trailingSlash: 'always',
  build: { inlineStylesheets: 'never' },
});
