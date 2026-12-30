import assert from 'node:assert/strict';
import { test } from 'node:test';
import { switchText } from '@/features/controls/api';

const s = { action: 'vpn', swap: false, side: 'pressed', on: true } as const;

test('the page says what moving the switch does', () => {
  assert.equal(switchText(s), 'Current position: On. Move the switch to turn the VPN off.');
  assert.equal(switchText({ ...s, swap: true }), 'Current position: Off. Move the switch to turn the VPN on.');
  assert.equal(switchText({ ...s, side: 'released' }), 'Current position: Off. Move the switch to turn the VPN on.');
  assert.match(switchText({ ...s, side: null }), /detect its position/);
  assert.match(switchText({ ...s, action: null }), /No action is assigned/);
});
