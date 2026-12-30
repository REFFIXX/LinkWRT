import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectionIssue, tunnelCanConnect, tunnelConnectBlockReason } from '../src/features/burrow-vpn/connect.ts';

test('a tunnel with no key can connect, which is what registers the key', () => {
  assert.equal(tunnelCanConnect({ action_required: null }), true);
  assert.equal(tunnelCanConnect({}), true);
});

test('connect stays off until the account is signed in', () => {
  assert.equal(tunnelCanConnect({ action_required: 'login' }), false);
  assert.equal(tunnelCanConnect({ action_required: 'set_account' }), false);
});

test('AirVPN requires a saved device before first connect', () => {
  assert.equal(tunnelCanConnect({ provider: 'airvpn', state: 'not_configured' }, { provider_options: {} }), false);
  assert.equal(
    tunnelConnectBlockReason({ provider: 'airvpn', state: 'not_configured' }, { provider_options: { device: '' } }),
    'Choose an AirVPN device in Tunnel settings and save before connecting.',
  );
  assert.equal(
    tunnelCanConnect({ provider: 'airvpn', state: 'not_configured' }, { provider_options: { device: 'dev-1' } }),
    true,
  );
  assert.equal(tunnelCanConnect({ provider: 'airvpn', state: 'disconnected' }, { provider_options: {} }), true);
});

const first = { instance: 'work', state: 'not_configured', enabled: false, configured: false };

test('a new tunnel can connect before Burrow registers its first key', () => {
  assert.equal(connectionIssue({ ...first, runnable: true, action_required: null }), undefined);
  assert.equal(connectionIssue(first), undefined);
  assert.equal(connectionIssue({ ...first, state: 'disconnected', configured: true, action_required: '' }), undefined);
});

test('the account and provider must be ready even if the tunnel already has a key', () => {
  for (const action of [
    'login',
    'second_factor',
    'set_account',
    'account_unavailable',
    'account_change',
    'renew_key',
    'custom',
  ]) {
    const message = connectionIssue({ ...first, configured: true, runnable: true, action_required: action });
    assert.ok(message !== undefined && message !== '', action);
    assert.ok(!message.includes('_'));
  }
  assert.notEqual(connectionIssue({ ...first, runnable: false }), undefined);
});

test('the public Connect guard uses the provider readiness check', () => {
  for (const tunnel of [{ action_required: 'second_factor' }, { action_required: 'renew_key' }, { runnable: false }]) {
    assert.equal(tunnelCanConnect(tunnel), false);
    assert.ok(tunnelConnectBlockReason(tunnel) !== undefined);
  }
});
