import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authUrl, phaseText } from '@/features/tailscale/model';

test('each Tailscale state has a distinct label', () => {
  assert.equal(phaseText('off'), 'Off');
  assert.equal(phaseText('starting'), 'Starting');
  assert.equal(phaseText('login'), 'Waiting for sign-in');
  assert.equal(phaseText('approval'), 'Waiting for approval');
  assert.equal(phaseText('connected'), 'Connected');
  assert.equal(phaseText('stopped'), 'Stopped');
});

test('sign-in links require HTTPS and reject embedded credentials', () => {
  assert.equal(authUrl('https://login.tailscale.com/a/abc'), 'https://login.tailscale.com/a/abc');
  assert.equal(authUrl('https://control.example.com/a/abc'), 'https://control.example.com/a/abc');
  assert.equal(authUrl('https://login.tailscale.com@example.com/a/abc'), undefined);
  assert.equal(authUrl('https:///host.invalid'), undefined);
  assert.equal(authUrl('https://a.example\\other'), undefined);
  assert.equal(authUrl(''), undefined);
  assert.equal(authUrl('http://login.tailscale.com/a/abc'), undefined);
  assert.equal(authUrl('javascript:alert(1)'), undefined);
  assert.equal(authUrl('https://login.tailscale.com/a/abc extra'), undefined);
});
