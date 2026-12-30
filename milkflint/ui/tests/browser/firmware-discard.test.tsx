import { expect, test, vi } from 'vitest';
import { discardImage } from '@/features/upgrade/api';
const call = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ubus', () => ({ call }));
test('a failed discard is visible to the caller', async () => {
  call.mockResolvedValueOnce({ discarded: false }).mockResolvedValueOnce({ discarded: true });
  await expect(discardImage()).rejects.toThrow(/remove the staged firmware/);
  await expect(discardImage()).resolves.toBeUndefined();
  expect(call).toHaveBeenLastCalledWith('milkflint.upgrade', 'discard', {}, expect.anything());
});
