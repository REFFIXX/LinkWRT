import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import type { Scene } from '@/components/live-picture/model';
import { LivePicture } from '@/components/live-picture/scene';
import { QueuePicture } from '@/features/sqm/picture';
import type { Room } from '@/features/vlans/rooms';
import { RoomsPicture } from '@/features/vlans/rooms-picture';

afterEach(async () => {
  await cleanup();
});

const now: Scene = {
  nodes: [
    { id: 'tv', col: 0, icon: 'device', label: 'A television with a very long name in the living room' },
    { id: 'pc', col: 0, icon: 'laptop', label: 'Laptop' },
    { id: 'router', col: 1, icon: 'router', label: 'This router' },
    { id: 'net', col: 2, icon: 'internet', label: 'Internet' },
  ],
  links: [
    { id: 'a', from: 'tv', to: 'router', flow: 'calm', back: true },
    { id: 'b', from: 'pc', to: 'router', flow: 'calm' },
    { id: 'c', from: 'router', to: 'net', flow: 'calm' },
  ],
  text: 'Everything goes out.',
};
const next: Scene = {
  ...now,
  links: [...now.links.slice(0, 2), { id: 'c', from: 'router', to: 'net', flow: 'calm', blocked: true }],
  text: 'Nothing goes out.',
};

test('without changes it shows the router now; a change shows at once, and Now is one click away', async () => {
  const screen = await render(<LivePicture title="Test" now={now} next={now} />);
  await expect.element(screen.getByText('Everything goes out.')).toBeVisible();
  expect(screen.getByRole('radio').elements()).toHaveLength(0);
  await screen.rerender(<LivePicture title="Test" now={now} next={next} />);
  await expect.element(screen.getByText('Nothing goes out.')).toBeVisible();
  await expect.element(screen.getByText('Preview')).toBeVisible();
  expect(document.querySelector('[data-link="c"]')?.getAttribute('data-change')).toBe('new');
  await screen.getByRole('radio', { name: 'Now' }).click();
  await expect.element(screen.getByText('Everything goes out.')).toBeVisible();
  // the next change is shown at once again
  await screen.rerender(<LivePicture title="Test" now={now} next={now} />);
  await screen.rerender(<LivePicture title="Test" now={now} next={next} />);
  await expect.element(screen.getByText('Nothing goes out.')).toBeVisible();
});

const room = (id: string, things: Room['things'], others: boolean): Room => ({
  id,
  label: id,
  vid: '4',
  main: id === 'Home',
  things,
  internet: true,
  others,
  router: others,
  upstream: false,
});
const port = { key: 'port:lan5', label: 'LAN 5', kind: 'port', live: true } as const;

for (const width of [320, 375, 768, 1280]) {
  test(`at ${String(width)} px everything stays inside, and no two names lie on each other`, async () => {
    await page.viewport(width, 900);
    const saved = { enabled: true, downloadMbit: '900', uploadMbit: '90' };
    await render(
      <div className="p-3">
        <LivePicture title="Test" now={now} next={next} />
        <QueuePicture saved={saved} form={{ ...saved, enabled: false }} live={undefined} />
        <RoomsPicture
          now={[room('Home', [port], true), room('Lab', [], false)]}
          next={[room('Home', [], true), room('Lab', [port], false)]}
        />
      </div>,
    );
    await expect.poll(() => document.querySelectorAll('.live-line').length).toBeGreaterThan(0);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    const boxes = [...document.querySelectorAll('.live-picture li.absolute')].map((e) => e.getBoundingClientRect());
    boxes.forEach((a, i) => {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.right).toBeLessThanOrEqual(width);
      for (const b of boxes.slice(i + 1))
        expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(true);
    });
    await expect.element(page.getByText('LAN 5 moves to Lab.')).toBeVisible();
  });
}

test('it stands still while it is out of view', async () => {
  await page.viewport(800, 400);
  await render(
    <div>
      <LivePicture title="Test" now={now} next={now} />
      <div style={{ height: 3000 }} />
    </div>,
  );
  const picture = document.querySelector('.live-picture');
  await expect.poll(() => picture?.hasAttribute('data-still')).toBe(false);
  window.scrollTo(0, 2500);
  await expect.poll(() => picture?.hasAttribute('data-still')).toBe(true);
  window.scrollTo(0, 0);
  await expect.poll(() => picture?.hasAttribute('data-still')).toBe(false);
});
