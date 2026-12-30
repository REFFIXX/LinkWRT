// A radio that can run on more than one band: what it may be set to, what changes with the band, what
// is saved, and what the warning beside Save says (features/wifi/band-choice.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Section } from '@/lib/api/uci';
import { bandsOf, holds, moveBack, moveToBand, optionsOn } from '@/features/wifi/band-choice';
import { wirelessForms } from '@/features/wifi/load';
import { radioChoices } from '@/features/wifi/radio-limits';
import { securityOptionsFor } from '@/features/wifi/security';
import {
  validateNetwork,
  impactLines,
  networkChanged,
  networkChanges,
  networkImpacts,
  type RadioOptions,
} from '@/features/wifi/model';

const section = (type: string, name: string, values: Record<string, unknown>): Section =>
  ({ '.type': type, '.name': name, '.anonymous': false, ...values }) as Section;

const radio0 = section('wifi-device', 'radio0', {
  path: 'pci/a',
  band: '5g',
  channel: '44',
  htmode: 'HE160',
  txpower: '20',
  country: 'GB',
});
const radio1 = section('wifi-device', 'radio1', { path: 'pci/a+1', band: '2g', channel: '1', htmode: 'HE20' });
const home = section('wifi-iface', 'default_radio0', {
  device: 'radio0',
  mode: 'ap',
  ssid: 'home',
  encryption: 'psk2',
  key: 'correct horse',
});
const both = [
  { band: '2g', generation: 4, width: 40 },
  { band: '5g', generation: 6, width: 160 },
];
const router = {
  radios: [
    { phy: 'phy0', path: 'pci/a', radio: null, bands: both },
    { phy: 'phy1', path: 'pci/a+1', radio: null, bands: both.slice(0, 1) },
  ],
};
const ch = (channel: number, mhz: number): RadioOptions['channels'][number] => ({ channel, mhz, restricted: false });
const options: RadioOptions = {
  channels: [ch(36, 5180)],
  txpowers: [],
  htmodes: ['HT20', 'HT40', 'VHT80', 'VHT160', 'HE20', 'HE40', 'HE80', 'HE160'],
  dfs: [],
  cacMs: {},
  spr: undefined,
  twtLimits: false,
  muru: undefined,
  choice: { bands: both, channels: [ch(1, 2412), ch(36, 5180)], held: undefined, not6g: undefined },
};
const form = (() => {
  const f = wirelessForms([radio0, home], []).forms[0];
  assert.ok(f);
  return f;
})();

test('each radio has the bands of its own chip, found by its place in the router', () => {
  assert.deepEqual(
    bandsOf(radio0, router, undefined).map((b) => b.band),
    ['2g', '5g'],
  );
  assert.deepEqual(
    bandsOf(radio1, router, 'phy0').map((b) => b.band),
    ['2g'],
  );
  assert.deepEqual(bandsOf(radio0, undefined, 'phy0'), []);
});

test('a Flint 4: three radios on one chip, each with one band, so nothing to choose', () => {
  const chip = {
    radios: ['2g', '5g', '6g'].map((band, radio) => ({
      phy: 'phy0',
      path: 'soc/wifi',
      radio,
      bands: [{ band, generation: 7, width: 160 }],
    })),
  };
  const at = (radio?: string): string[] =>
    bandsOf(section('wifi-device', 'radio1', { path: 'soc/wifi', ...(radio !== undefined && { radio }) }), chip, 'phy0').map(
      (b) => b.band,
    );
  assert.deepEqual(at('1'), ['5g']);
  assert.deepEqual(at(), [], 'without a number it is not sure which');
});

test('to 2.4 GHz: the usual channel and width there, no mode it lacks there, the same name and password', () => {
  const moved = moveToBand(form, '2g', options);
  assert.deepEqual(
    [moved.band, moved.channel, moved.modePrefix, moved.width, moved.txpower, moved.ssid, moved.key, moved.encryption],
    ['2g', 'auto', 'HT', '20', '', 'home', 'correct horse', 'psk2'],
  );
  assert.deepEqual(
    optionsOn(options, '2g')?.channels.map((c) => c.channel),
    [1],
  );
  const changes = networkChanges(moved, form);
  assert.deepEqual(changes[0], {
    op: 'set',
    config: 'wireless',
    section: 'radio0',
    values: { disabled: '0', band: '2g', channel: 'auto', htmode: 'HT20' },
  });
  assert.ok(changes.some((c) => c.op === 'unset' && c.options.includes('txpower')));
  // an ordinary save never writes the band
  assert.equal(JSON.stringify(networkChanges({ ...form, ssid: 'new' }, form)).includes('"band"'), false);
});

test('and back: as it was, with a new name kept, and nothing to save without one', () => {
  const back = moveBack(moveToBand(form, '2g', options), form);
  assert.equal(networkChanged(back, form), false);
  assert.equal(moveBack({ ...moveToBand(form, '2g', options), ssid: 'new' }, form).ssid, 'new');
});

test('6 GHz takes WPA3 only, and its open network does not open up on another band', () => {
  assert.equal(moveToBand(form, '6g', options).encryption, 'sae');
  assert.equal(moveToBand(form, '6g', options).channel, '37');
  assert.equal(moveToBand({ ...form, band: '6g', encryption: 'owe', key: '' }, '5g', options).encryption, 'sae-mixed');
});

test('what else is on the radio can hold it', () => {
  const guest = section('wifi-iface', 'guest_radio0', { device: 'radio0', mode: 'ap', ssid: 'Guests', encryption: 'psk2' });
  const uplink = section('wifi-iface', 'up', { device: 'radio0', mode: 'sta', ssid: 'Other', encryption: 'sae' });
  const mlo = section('wifi-iface', 'mlo', { device: ['radio0', 'radio1'], mode: 'ap', mlo: '1', ssid: 'M', encryption: 'sae' });
  assert.deepEqual(holds('radio0', [radio0, home], 'default_radio0'), { held: undefined, not6g: undefined });
  assert.equal(holds('radio0', [home, guest], 'default_radio0').not6g, 'Guests');
  assert.match(holds('radio0', [home, uplink], 'default_radio0').held ?? '', /another router/);
  assert.match(holds('radio0', [home, mlo], 'default_radio0').held ?? '', /Multi-Link/);
  assert.equal(
    holds('radio0', [home, section('wifi-iface', 'up', { device: 'radio0', mode: 'sta', disabled: '1' })], 'default_radio0').held,
    undefined,
  );
});

test('the warning names the band its devices are on now', () => {
  const lines = impactLines(networkImpacts([moveToBand(form, '2g', options)], [form], false, {}));
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? '', /^5 GHz moves to 2\.4 GHz: devices there drop/);
});

test('6 GHz accepts WPA3 Enterprise and rejects TKIP even on a second network', () => {
  const guest = (encryption: string) => section('wifi-iface', 'guest', { device: 'radio0', ssid: 'Visitors', encryption });
  for (const mode of ['sae', 'psk3', 'owe', 'wpa3', 'wpa3-192+gcmp256']) {
    assert.equal(holds('radio0', [guest(mode)], undefined).not6g, undefined, mode);
  }
  for (const mode of ['sae+tkip', 'psk3+aes+tkip', 'wpa3+tkip', 'sae-mixed', 'wpa2']) {
    assert.equal(holds('radio0', [guest(mode)], undefined).not6g, 'Visitors', mode);
  }
  const enterprise = { ...form, encryption: 'wpa3-192', cipher: 'gcmp256', key: '' };
  const moved = moveToBand(enterprise, '6g', options);
  assert.equal(moved.encryption, enterprise.encryption);
  assert.equal(moved.cipher, enterprise.cipher);
  assert.deepEqual(validateNetwork(moved, { sae: false, eap: true }), {});
  assert.ok(validateNetwork(moved, { eap: false }).security !== undefined);
  const old = moveToBand({ ...enterprise, encryption: 'wpa2' }, '6g', options);
  assert.equal(old.encryption, 'wpa2');
  assert.match(validateNetwork(old).security ?? '', /6 GHz/);
});

test('filter the security menu and check saved modes against wpad capabilities', () => {
  assert.deepEqual(
    securityOptionsFor('6g', { sae: false }).map((o) => o.value),
    ['owe'],
  );
  assert.deepEqual(
    securityOptionsFor('6g', { owe: false }).map((o) => o.value),
    ['sae'],
  );
  assert.equal(securityOptionsFor('2g', { installed: false }).length, 0);
  assert.ok(validateNetwork({ ...form, encryption: 'psk3' }, { sae: false }).security !== undefined);
  assert.ok(validateNetwork({ ...form, encryption: 'owe' }, { owe: false }).security !== undefined);
  assert.deepEqual(validateNetwork({ ...form, enabled: false }, { installed: false }), {});
});

test('6 GHz skips unavailable channel 37 and uses a legal channel width', () => {
  const six: RadioOptions = {
    ...options,
    choice: {
      bands: [...both, { band: '6g', generation: 6, width: 160 }],
      channels: [ch(36, 5180), ch(37, 6135), ch(1, 5955), ch(5, 5975)],
      held: undefined,
      not6g: undefined,
    },
  };
  const rules = [{ start: 5945, end: 5985, max_bw: 40, eirp: 23, indoor_only: true, dfs: false, no_ir: false, auto_bw: false }];
  const moved = moveToBand(form, '6g', six, rules);
  assert.equal(moved.channel, '5');
  assert.equal(moved.width, '40');
  const radio = optionsOn(six, '6g');
  assert.deepEqual(radioChoices(moved, radio, rules).errors, {});
  assert.ok(radioChoices({ ...moved, channel: '37' }, radio, rules).errors.channel !== undefined);
  assert.ok(radioChoices({ ...moved, width: '80' }, radio, rules).errors.width !== undefined);
});
