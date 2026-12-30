import { expect, test, vi } from 'vitest';
import { syncSmartQueue } from '@/features/sqm/sync';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ubus', () => ({ call: rpc }));

test('a failed reload is an error even if the configured queue is enabled', async () => {
  rpc.mockResolvedValueOnce({ enabled: true, ok: false });
  await expect(syncSmartQueue()).rejects.toThrow('Smart Queue');
  rpc.mockResolvedValueOnce({ enabled: false, ok: true });
  await expect(syncSmartQueue()).resolves.toBeUndefined();
  rpc.mockResolvedValueOnce({ enabled: true });
  await expect(syncSmartQueue()).resolves.toBeUndefined();
});
