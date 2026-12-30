import { expect, test, vi } from 'vitest';
import { saveChangesAndSync } from '@/features/content-filtering/api';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ubus', async (original) => ({ ...(await original<object>()), call: rpc }));

test('ignore another save in the same second and propagate a network failure to the profile', async () => {
  rpc
    .mockResolvedValueOnce({ ok: true, request: 'new', at: 1 })
    .mockResolvedValueOnce({ ready: { enabled: true, sync: { request: 'old', synced_at: 1, refused: [] } } })
    .mockResolvedValueOnce({ ready: { enabled: true, sync: { request: 'new', synced_at: 1, refused: ['network'] } } });
  await expect(saveChangesAndSync([], 'devctl_ab12')).resolves.toBe('refused');
  expect(rpc).toHaveBeenCalledTimes(3);
});

test('legacy replies, a failure without a refusal list and a refused request', async () => {
  for (const [sync, answer] of [
    [{ synced_at: 1 }, 'taken'],
    [{ synced_at: 1, ok: false }, 'waiting'],
    [{ synced_at: 1, refused: ['devctl_1234'] }, 'refused'],
    [{ synced_at: 1, refused: ['devctl_5678'] }, 'taken'],
  ] as const) {
    rpc.mockResolvedValueOnce({ at: 1 }).mockResolvedValueOnce({ ready: { enabled: true, sync } });
    await expect(saveChangesAndSync([], 'devctl_1234')).resolves.toBe(answer);
  }
  rpc.mockResolvedValueOnce({ at: 1, ok: false });
  await expect(saveChangesAndSync([], 'devctl_1234')).resolves.toBe('waiting');
});
