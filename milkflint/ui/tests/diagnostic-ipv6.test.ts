import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateTarget } from '../src/features/network-diagnostics/model.ts';

test('IPv6 diagnostic targets must be complete literals without a prefix', () => {
  for (const ip of ['::', '::1', '2001:db8::1', '::ffff:192.0.2.5', '2001:db8:0:1:2:3:4:5']) {
    assert.equal(validateTarget(ip, 'ipv6'), undefined, ip);
    assert.ok(validateTarget(ip, 'ipv4') !== undefined, ip);
  }
  for (const ip of ['1:2:3', '12345::', '1::2::3', '::ffff:999.2.3.4', '::1/64', '::1%lo'])
    assert.ok(validateTarget(ip) !== undefined, ip);
});
