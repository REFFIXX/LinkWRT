// Exercise the emitted manifest loader with a fresh browser, including when
// JavaScript is cached or arrives well before the stylesheet.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = new URL('../dist/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', dist), 'utf8'));
assert.ok(manifest.css.length);
const startup = new Set([manifest.js, ...manifest.preloads]);
const browser = await chromium.launch();
try {
  for (const scheme of [
    'new',
    'light',
    'failed',
    'manifest',
    'malformed',
    'entry',
    'stalled',
    'updated',
    'offline',
    'storage-full',
  ]) {
    const page = await browser.newPage({ colorScheme: 'light', locale: 'en-GB' });
    page.setDefaultTimeout(7500);
    if (scheme === 'stalled')
      await page.addInitScript(() => {
        const schedule = window.setTimeout.bind(window);
        window.setTimeout = (fn, delay, ...args) => schedule(fn, delay === 15000 ? 100 : delay, ...args);
      });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    if (scheme === 'light') await page.addInitScript(() => localStorage.setItem('milkflint.theme', 'light'));
    if (scheme === 'storage-full') {
      await page.addInitScript(() => {
        const save = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (this === sessionStorage) throw new DOMException('Storage full', 'QuotaExceededError');
          save.call(this, key, value);
        };
      });
    }
    const css = Promise.withResolvers();
    let loads = 0;
    let deferred = 0;
    await page.route('**/*', async (route) => {
      const { pathname } = new URL(route.request().url());
      if (route.request().isNavigationRequest()) loads++;
      if (pathname.endsWith('.js') && !startup.has(pathname)) {
        deferred++;
        // Simulate an open tab whose page files disappeared during a firmware update.
        if ((scheme === 'updated' && loads === 1) || scheme === 'offline' || scheme === 'storage-full') {
          return route.fulfill({ status: 404 });
        }
      }
      if (pathname.startsWith('/cgi-bin/') || pathname === '/ubus') return route.fulfill({ status: 503 });
      if (pathname.endsWith('/manifest.json')) {
        if (scheme === 'manifest') return route.abort();
        if (scheme === 'malformed') return route.fulfill({ json: { css: [] } });
      }
      if (scheme === 'entry' && pathname === manifest.js) return route.fulfill({ status: 404 });
      if (manifest.css.includes(pathname)) {
        await css.promise;
        if (scheme === 'failed') return route.abort();
      }
      const file = pathname === '/' || pathname === '/linkwrt/' ? 'index.html' : pathname.slice('/linkwrt/'.length);
      return route.fulfill({ path: fileURLToPath(new URL(file, dist)) });
    });
    const early = ['manifest', 'malformed', 'entry'].includes(scheme);
    const script = early ? undefined : page.waitForResponse((response) => new URL(response.url()).pathname === manifest.js);
    await page.goto(scheme === 'new' ? 'http://router.test/' : 'http://router.test/linkwrt/', {
      waitUntil: 'domcontentloaded',
    });
    if (early) {
      css.resolve();
      await page.getByRole('link', { name: 'Reload' }).waitFor();
      assert.equal(await page.locator('#root > *').count(), 0);
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }
    if (scheme === 'stalled') await page.getByRole('link', { name: 'Reload' }).waitFor();
    await (await script).finished();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.locator('#root > *').count(), 0);
    assert.equal(await page.locator('#mf-boot-paint').count(), 1);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).colorScheme), scheme === 'light' ? 'light' : 'dark');
    css.resolve();
    if (scheme === 'failed') {
      await page.getByRole('link', { name: 'Reload' }).waitFor();
      assert.equal(await page.locator('#root > *').count(), 0);
    } else {
      await page.locator('#password').waitFor();
      const bounds = await page.locator('main').boundingBox();
      assert.ok(bounds && bounds.x > 0 && bounds.y > 0, 'sign-in form should be centred');
      assert.equal(await page.locator('#mf-boot-paint').count(), 0);
      assert.ok(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--background').trim()));
      assert.equal(deferred, 0, 'sign-in should only load scripts from the startup manifest');
      assert.ok(await page.locator('#load-error').isHidden());

      await page.evaluate(() => {
        location.hash = '#/test-bench/join';
      });
      if (scheme === 'offline' || scheme === 'storage-full') {
        await page.getByRole('button', { name: 'Reload' }).waitFor();
        assert.equal(loads, scheme === 'offline' ? 2 : 1);
      } else {
        await page.getByRole('heading', { name: 'Join a test bench' }).waitFor();
        assert.equal(loads, scheme === 'updated' ? 2 : 1);
        assert.equal(await page.evaluate(() => sessionStorage.getItem('milkflint.reloaded-for-update')), null);
      }
      assert.ok(deferred > 0, 'the test bench should load on demand');
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
