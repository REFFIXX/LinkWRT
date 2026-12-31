// Opens every page on a virtual board (board.sh), and saves on it as a person does:
// node pages.mjs FOLDER NUMBER [PART]. PART is one of vlan, guest, queue, move, open,
// or travel (a hotel with a login page; for a board made with RADIOS=3).
// With PAGES=../../ui of another project, the pages of that one.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ui = resolve(dirname(fileURLToPath(import.meta.url)), '../../ui');
const { chromium } = createRequire(`${ui}/package.json`)('playwright');
const [folder, number, only] = process.argv.slice(2);
const base = `http://127.0.0.1:810${number}/linkwrt/`;
let failed = 0;
const check = (what, good, more = '') => {
  console.log(`${good ? 'ok' : 'not ok'} - ${what}${!good && more ? `\n    ${String(more).slice(0, 900)}` : ''}`);
  if (!good) failed++;
};
const sh = (c) => {
  try {
    return execFileSync(`${folder}/sh`, [c], {
      encoding: 'utf8',
      timeout: 15000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
};
const until = async (f, n = 40) => {
  for (let i = 0; i < n; i++) {
    if (f()) return true;
    await new Promise((d) => setTimeout(d, 1500));
  }
  return false;
};
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1300, height: 1000 },
  colorScheme: 'dark',
});
context.setDefaultTimeout(30000);
const page = await context.newPage();
page.on('pageerror', (e) => check('no exception', /localStorage/.test(e.message), e.message));
await page.goto(base);
await page.locator('input[type=password]').first().fill('vm-test-password');
await page.keyboard.press('Enter');
await page.getByRole('heading', { name: 'Home' }).first().waitFor();
const part = async (name, f) => {
  if (only && only !== name) return;
  try {
    await f();
  } catch (e) {
    check(`${name}: the page works`, false, e.message);
    await page.screenshot({ path: `${folder}/failed-${name}.png` });
  }
};
const quiet = () => until(() => sh('ubus call milkflint.undo status | jsonfilter -e @.left; uci changes') === '');
await part('vlan', async () => {
  await page.goto(`${base}#/vlans`);
  await page.getByRole('button', { name: 'Add VLAN' }).click();
  const dialog = page.getByRole('dialog');
  const p = dialog.locator('button[aria-pressed]').filter({ hasText: /^LAN/ }).first();
  await p.click();
  await p.click();
  await dialog.getByRole('button', { name: 'Create VLAN' }).click();
  await dialog.waitFor({ state: 'hidden' });
  const tagged = () =>
    sh('ls /sys/class/net/br-vlan10/brif')
      .split('\n')
      .find((port) => port.endsWith('.10'));
  check('a VLAN is tagged on a LAN port', await until(() => tagged() !== undefined), sh('uci changes; uci show network'));
  const lan = tagged()?.slice(0, -3);
  check('and hands out addresses', await until(() => sh('cat /var/etc/dnsmasq.conf.*').includes('192.168.10.100')));
  check('and the main network keeps the port', sh('ls /sys/class/net/br-lan/brif').split('\n').includes(lan));
  await quiet();
  await page.reload();
  await page
    .getByRole('button', { name: /Delete/ })
    .first()
    .click();
  await page
    .getByRole('alertdialog')
    .or(page.getByRole('dialog'))
    .getByRole('button', { name: /Delete/ })
    .click();
  check(
    'it goes without a trace',
    await until(() => !sh('ls /sys/class/net; uci show network; uci show firewall; uci show dhcp').includes('vlan10')),
    sh('uci show | grep vlan10'),
  );
  await quiet();
});
const wifi = sh('ls /sbin/wifi') !== '';
if (wifi && !sh('uci show wireless').includes('milk-and-cookies')) {
  // the virtual radios can do every band; the first is made 2.4 GHz and the second 5 GHz
  const radios = [
    [0, '2g', 1, 'HE20'],
    [1, '5g', 36, 'HE80'],
  ].flatMap(([n, band, channel, htmode]) => [
    ...Object.entries({ band, channel, htmode, country: 'DK' }).map(([k, v]) => `uci set wireless.radio${n}.${k}=${v}`),
    ...Object.entries({
      disabled: 0,
      ssid: 'milk',
      encryption: 'sae-mixed',
      key: 'milk-and-cookies',
    }).map(([k, v]) => `uci set wireless.default_radio${n}.${k}=${v}`),
  ]);
  sh([...radios, 'uci commit wireless', 'wifi up'].join('; '));
  check(
    'Wi-Fi is on the air',
    await until(() => (sh('iwinfo').match(/"milk"/g) ?? []).length === 2),
    sh('iwinfo; uci show wireless'),
  );
}
if (wifi)
  await part('guest', async () => {
    await page.goto(`${base}#/wifi-guest`);
    await page.getByRole('button', { name: 'Add guest network' }).first().click();
    await page.getByRole('textbox', { name: 'Wi-Fi name' }).first().fill('Guests');
    await page.locator('main input[type=password]').first().fill('cookies-and-milk');
    await page.getByRole('button', { name: 'Save & apply' }).click();
    check(
      'guest Wi-Fi on both bands',
      await until(() => (sh('iwinfo').match(/"Guests"/g) ?? []).length === 2),
      sh('iwinfo | grep ESSID; uci changes; logread | tail -20'),
    );
    check('with addresses of its own', await until(() => sh('ip -4 addr show br-guest').includes('inet ')));
    await quiet();
  });
await part('queue', async () => {
  await page.goto(`${base}#/sqm`);
  const wan = sh('uci get network.wan.device');
  await page.locator('main').getByRole('switch').first().click();
  await page.getByRole('button', { name: /^Save/ }).first().click();
  const at = () =>
    sh('uci show sqm')
      .split('\n')
      .find((l) => l.includes('.interface='))
      ?.split("'")[1];
  check(
    'Smart Queue starts on the internet port',
    await until(() => sh('uci show sqm').includes(".enabled='1'") && at() === wan),
    `${at()}, not ${wan}`,
  );
  await quiet();
});
await part('move', async () => {
  const wan = sh('uci get network.wan.device');
  const lan = sh('uci -q get network.@device[0].ports').split(' ');
  await page.goto(`${base}#/internet`);
  await page.locator('main').getByRole('button', { name: 'Use as internet' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use this port' }).click();
  // the page lists the ports as on the case, so any of them can be the first
  const now = () => sh('uci get network.wan.device');
  const swapped = () => lan.includes(now()) && sh('ls /sys/class/net/br-lan/brif').split('\n').includes(wan);
  check(`a LAN port becomes the internet port, and ${wan} a LAN port`, await until(swapped), sh('uci show network'));
  check('IPv6 went along', [now(), '@wan'].includes(sh('uci get network.wan6.device')), sh('uci get network.wan6.device'));
  await quiet();
});
await part('open', async () => {
  const features = resolve(process.env.PAGES ?? ui, 'src/features');
  const ids = readdirSync(features).flatMap((d) => {
    try {
      return /\bid: '([^']+)'/.exec(readFileSync(`${features}/${d}/feature.ts`, 'utf8'))?.[1] ?? [];
    } catch {
      return [];
    }
  });
  const session = await page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } }));
  await context.addInitScript((j) => {
    const v = JSON.parse(j);
    for (const k in v.l) localStorage[k] ??= v.l[k];
    for (const k in v.s) sessionStorage[k] ??= v.s[k];
  }, session);
  const queue = [...ids];
  let opened = 0;
  const work = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      const p = await context.newPage();
      let wrong = '';
      p.on('pageerror', (e) => (wrong = e.message));
      p.on('console', (m) => /permissions \(ACL\)/.test(m.text()) && (wrong = m.text()));
      try {
        await p.goto(`${base}#/${id}`);
        await p.locator('main').waitFor();
        await p.waitForLoadState('networkidle', { timeout: 9000 }).catch(() => undefined);
        // an emulated router is slow: wait for text, not for a time
        await p.waitForFunction(() => (document.querySelector('main')?.innerText.length ?? 0) > 60, undefined, {
          timeout: 25000,
        });
        const text = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
        wrong ||= /Couldn.t (?:load|read)[^.]{0,130}|Something went wrong.{0,100}/.exec(text)?.[0] ?? '';
      } catch (e) {
        wrong ||= e.message;
      }
      if (wrong) check(`${id} opens`, false, wrong);
      else opened++;
      await p.close();
    }
  };
  await Promise.all([work(), work()]);
  check(`${opened} of ${ids.length} pages open`, opened === ids.length);
});
// only when it is asked for: it needs a third radio
if (only === 'travel')
  await part('travel', async () => {
    execFileSync(`${folder}/sh`, ['cat >/tmp/hotel.sh; sh /tmp/hotel.sh'], {
      input: readFileSync(resolve(ui, '../vm-tests/board/hotel.sh')),
      timeout: 60000,
      stdio: ['pipe', 'ignore', 'ignore'],
    });
    // the cable to the internet is not in, as in a hotel room
    sh('ifdown wan; ifdown wan6; sleep 1');
    await page.goto(`${base}#/internet`);
    await page.getByRole('button', { name: 'Join a network…' }).click();
    await page
      .getByRole('button', { name: /Grand Hotel/ })
      .first()
      .click({ timeout: 120000 });
    await page.screenshot({ path: `${folder}/travel-join.png` });
    await page.getByRole('dialog').getByRole('button', { name: 'Join', exact: true }).click();
    check(
      'the router gets an address of the hotel',
      await until(() => sh('ifstatus wwan').includes('10.5.0.')),
      sh('ifstatus wwan; iwinfo; logread | tail -20'),
    );
    await page.getByText('Grand Hotel wants you to sign in first').waitFor({ timeout: 90000 });
    check('the page says that the hotel wants a login', true);
    await page.screenshot({ path: `${folder}/travel-login.png`, fullPage: true });
    await page.getByRole('button', { name: 'Sign in…' }).click();
    const link = page.getByRole('link', { name: 'Open the sign-in page' });
    await link.waitFor();
    check(
      'it links to the page of the hotel',
      (await link.getAttribute('href')) === 'http://10.5.0.1/login',
      await link.getAttribute('href'),
    );
    check(
      'the rules are for the home network',
      /br-lan/.test(sh('nft list table inet milkflint_login')),
      sh('nft list table inet milkflint_login'),
    );
    await page.screenshot({ path: `${folder}/travel-open.png`, fullPage: true });
    // logged in: names get their own addresses again
    sh(
      'ip netns exec hotel kill $(cat /tmp/hotel.pid); sleep 1; ip netns exec hotel dnsmasq -C /dev/null -R -h -u root -i hot0 -F 10.5.0.50,10.5.0.99,1h -A /#/198.51.100.90 -x /tmp/hotel.pid -l /tmp/hotel.leases',
    );
    await page.getByText('Grand Hotel wants you to sign in first').waitFor({ state: 'hidden', timeout: 60000 });
    check('after the login the note goes', true);
    check('and the rules too', await until(() => !sh('nft list tables').includes('milkflint_login')));
  });
await browser.close();
process.exit(failed ? 1 : 0);
