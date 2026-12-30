// Check the emitted language chunk and the sign-in form without a router.
// Run node scripts/verify-language.mjs after vite build.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = new URL('../dist/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', dist), 'utf8'));
const eager = new Set([manifest.js, ...manifest.preloads]);
const browser = await chromium.launch();
try {
  for (const test of ['switch', 'regional', 'preference', 'unavailable', 'timeout', 'storage']) {
    const page = await browser.newPage({ locale: test === 'switch' ? 'en-US' : 'de-AT', viewport: { width: 360, height: 720 } });
    page.setDefaultTimeout(11000);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    if (test === 'preference') await page.addInitScript(() => localStorage.setItem('milkflint.language', 'en'));
    if (test === 'storage')
      await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get() {
            throw new DOMException('Storage unavailable', 'SecurityError');
          },
        });
      });
    if (test === 'timeout')
      await page.addInitScript(() => {
        const schedule = window.setTimeout.bind(window);
        window.setTimeout = (fn, delay, ...args) => schedule(fn, delay === 8000 ? 100 : delay, ...args);
      });
    let requests = 0,
      navigations = 0;
    await page.route('**/*', async (route) => {
      const req = route.request();
      const { pathname, hostname } = new URL(req.url());
      if (req.isNavigationRequest()) navigations++;
      if (hostname !== 'router.test' || !pathname.startsWith('/linkwrt/')) return route.fulfill({ status: 503 });
      if (pathname.endsWith('.js') && !eager.has(pathname)) {
        requests++;
        // On this page, only German should need a deferred JS request.
        if (test === 'unavailable') return route.fulfill({ status: 404 });
        if (test === 'timeout') return;
      }
      const target = new URL(pathname.slice('/linkwrt/'.length) || 'index.html', dist);
      if (!target.href.startsWith(dist.href)) return route.abort();
      return route.fulfill({ path: fileURLToPath(target) });
    });
    await page.goto('http://router.test/linkwrt/', { waitUntil: 'domcontentloaded' });
    const input = page.locator('#password');
    const selector = page.locator('#language');
    await input.waitFor();
    const german = ['regional', 'storage'].includes(test);
    assert.equal(await page.locator('html').getAttribute('lang'), german ? 'de' : 'en', test);
    assert.equal(await selector.inputValue(), german ? 'de' : 'en', test);
    const title = page.locator('h1');
    assert.equal((await title.innerText()).trim(), german ? 'Anmelden' : 'Sign in', test);
    assert.equal(requests, test === 'switch' || test === 'preference' ? 0 : 1, test);
    if (test === 'switch' || test === 'storage') {
      await input.fill('test form {0}');
      const next = german ? 'en' : 'de';
      await selector.selectOption(next);
      await page.locator('html[lang="' + next + '"]').waitFor();
      await page.getByRole('heading', { name: german ? 'Sign in' : 'Anmelden', exact: true }).waitFor();
      assert.equal(await input.inputValue(), 'test form {0}');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      if (test === 'switch') {
        assert.equal(await page.evaluate(() => localStorage.getItem('milkflint.language')), next);
        assert.equal(requests, 1);
        await selector.selectOption('en');
        await page.locator('html[lang="en"]').waitFor();
        assert.equal(await input.inputValue(), 'test form {0}');
      }
    }
    assert.equal(navigations, 1, test);
    assert.deepEqual(errors, [], test);
    console.log('Language check passed', test);
    await page.close();
  }
} finally {
  await browser.close();
}
