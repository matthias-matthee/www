import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const source = process.argv[2];
if (!source) throw new Error('Pass the packaged review Worker.');
const { default: worker } = await import(pathToFileURL(resolve(source)).href);
const db = new DatabaseSync(':memory:');
const migrations = new URL('../review/migrations/', import.meta.url);
for (const file of readdirSync(migrations)
  .filter((f) => f.endsWith('.sql'))
  .sort())
  db.exec(readFileSync(new URL(file, migrations), 'utf8'));
const DB = {
  prepare(sql) {
    return {
      bind(...args) {
        return { sql, args };
      },
    };
  },
  async batch(entries) {
    db.exec('BEGIN');
    try {
      const result = entries.map(({ sql, args }) => {
        const stmt = db.prepare(sql);
        return sql.startsWith('SELECT')
          ? { results: stmt.all(...args) }
          : { meta: { changes: stmt.run(...args).changes } };
      });
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  },
};
const root = 'https://atelier.test';
const problems = [];
const accessibilityFindings = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || undefined,
  headless: true,
  args: ['--no-sandbox'],
});
try {
  for (const [width, height] of [
    [390, 844],
    [1440, 980],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      reducedMotion: 'reduce',
    });
    page.on('pageerror', (error) => problems.push(error.message));
    await page.route(root + '/**', async (route) => {
      const original = route.request();
      const opt = {
        method: original.method(),
        headers: await original.allHeaders(),
      };
      if (!['GET', 'HEAD'].includes(opt.method)) {
        opt.body = original.postDataBuffer();
        opt.headers.origin ??= root;
      }
      const result = await worker.fetch(new Request(original.url(), opt), {
        DB,
      });
      if (result.status >= 400)
        problems.push(original.url() + ' ' + result.status);
      await route.fulfill({
        status: result.status,
        headers: Object.fromEntries(result.headers),
        body: Buffer.from(await result.arrayBuffer()),
      });
    });
    const visit = async (path) => {
      await page.goto(root + path);
      await page.locator('h1').waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        path + ' overflows',
      );
    };
    await visit('/');
    await page.getByRole('heading', { name: 'The leather atelier.' }).waitFor();
    if (width < 600) {
      await page.getByRole('button', { name: 'Menu' }).click();
      assert.equal(
        await page
          .getByRole('button', { name: 'Menu' })
          .getAttribute('aria-expanded'),
        'true',
      );
      await page.keyboard.press('Escape');
    }
    await page.getByRole('link', { name: 'View portfolio' }).click();
    await page.getByRole('link', { name: 'Rowdy Street', exact: true }).click();
    await page
      .getByRole('link', { name: 'Commission a similar piece' })
      .click();
    assert.equal(await page.locator('#ref').inputValue(), 'rowdy-street');
    assert.equal(await page.locator('#email').evaluate((field) => field.readOnly), true);
    await page.locator('#notice').check();
    await page.getByRole('button', { name: 'Send sample brief' }).click();
    await page
      .getByRole('heading', { name: 'Sample brief received' })
      .waitFor();
    assert.match(
      await page.locator('#receipt-text').innerText(),
      /MM-[A-F0-9]{20}/,
    );
    await visit('/catalogue/');
    await page.getByRole('searchbox').fill('rivet');
    await page.getByText('1 study', { exact: true }).waitFor();
    await page.getByRole('searchbox').fill('missing-piece');
    await page.locator('#empty:visible').waitFor();
    await visit('/design/gallery/');
    await page.getByRole('button', { name: /Fold and edge/ }).click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('ArrowRight');
    assert.equal(
      await page.locator('#study-name').innerText(),
      'Saddle stitch',
    );
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(), 0);
    await visit('/brand/colour/');
    await page.getByRole('button', { name: 'Copy Saddle #8B4B31' }).click();
    await page.waitForFunction(() =>
      document.getElementById('copied').textContent.includes('#8B4B31'),
    );
    await visit('/brand/downloads/');
    // Browser navigation is intercepted above; verify the packaged binary with the same server handler.
    const kit = await worker.fetch(
      new Request(root + '/brand/downloads/identity-marks.zip'),
      { DB },
    );
    assert.equal(kit.status, 200);
    assert.equal(
      Buffer.from(await kit.arrayBuffer())
        .subarray(0, 2)
        .toString(),
      'PK',
    );
    const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
    for (const path of [
      '/',
      '/commission/',
      '/catalogue/',
      '/design/gallery/',
      '/brand/colour/',
    ]) {
      await visit(path);
      await page.addScriptTag({ path: axe });
      const violations = await page.evaluate(async () =>
        (
          await window.axe.run(document, {
            runOnly: {
              type: 'tag',
              values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
            },
          })
        ).violations.map(
          (r) => r.id + ' ' + r.nodes.map((n) => n.target.join(' ')).join(', '),
        ),
      );
      for (const violation of violations) {
        accessibilityFindings.push(width + 'px ' + path + ' ' + violation);
      }
    }
    await page.close();
    console.log(
      width +
        'px: cross-site enquiry, receipt, filters, gallery, palette, ZIP and reflow passed. Five pages audited.',
    );
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM review_inbox').get().n, 2);
  assert.deepEqual(problems, []);
  assert.deepEqual(accessibilityFindings, [], 'Accessibility findings: ' + accessibilityFindings.join('\n'));
} finally {
  await browser.close();
  db.close();
}
