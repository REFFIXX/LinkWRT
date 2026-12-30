import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocksHardware, shapingEnabled } from '@/features/firewall/offload';

test('a positive device limit or enabled queue needs the CPU path', () => {
  const queue = { '.type': 'queue', '.name': 'vpn', interface: 'wg_out' };
  const limit = { '.type': 'device_limit', '.name': 'sample' };
  assert(!shapingEnabled([{ ...queue, enabled: '0' }], [{ ...limit, down: '0', up: '' }]));
  assert(shapingEnabled([{ ...queue, enabled: '1' }], []));
  assert(shapingEnabled([], [{ ...limit, up: '200' }]));
  assert(shapingEnabled([], [{ ...limit, down: '500' }]));
  assert(!shapingEnabled([], [{ ...limit, '.type': 'settings', down: '500' }]));
});
test('only enabling hardware needs a successful check, including enabling software under a stale hardware flag', () => {
  const on = { offload: true, offloadHw: true },
    off = { ...on, offloadHw: false };
  for (const shaping of [true, undefined]) {
    assert(blocksHardware(off, on, shaping));
    assert(blocksHardware({ ...on, offload: false }, on, shaping));
    assert(!blocksHardware(on, on, shaping));
    assert(!blocksHardware(on, off, shaping));
  }
  assert(!blocksHardware(off, on, false));
});
