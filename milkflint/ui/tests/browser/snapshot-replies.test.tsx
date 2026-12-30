import { expect, test, vi } from 'vitest';
import { deleteSnapshot, saveSnapshot } from '@/features/backup-reset/api';
const call = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ubus', () => ({ call }));
test('save and delete require success and the updated list', async () => {
  for (const action of [saveSnapshot, deleteSnapshot]) {
    for (const reply of [{ ok: false, snapshots: [] }, { ok: true }, { snapshots: [] }]) {
      call.mockResolvedValueOnce(reply);
      await expect(action('snapshot')).rejects.toThrow(/did not confirm/);
    }
    call.mockResolvedValueOnce({ error: 'index failed' });
    await expect(action('snapshot')).rejects.toThrow('index failed');
    call.mockResolvedValueOnce({ ok: true, snapshots: [] });
    await expect(action('snapshot')).resolves.toEqual([]);
  }
});
