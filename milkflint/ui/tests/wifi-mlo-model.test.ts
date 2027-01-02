// The Multi-Link (MLO) network on Networks & Radios: where it's read from,
// that a band's own network never picks it up, what saving it writes (and
// keeps on), what's checked before, and what a save does to devices.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airtimeBandDefaults } from '../src/features/wifi/airtime.ts';
import { mloLinkState, mloSectionsOf } from '../src/features/wifi/live.ts';
import { wirelessForms, otherHomeRadiosInUse, otherRadiosInUse } from '../src/features/wifi/load.ts';
import {
  MLO_SECTION,
  mloChanges,
  type MloForm,
  mloHasKey,
  mloImpacts,
  mloOf,
  mloRadiosNeeded,
  mloSaveErrors,
  mloSecurity,
  validateMlo,
} from '../src/features/wifi/mlo.ts';
import { driverImpacts, impactLines, networkChanges, networkImpacts, type RadioForm } from '../src/features/wifi/model.ts';
import { MURU_DEFAULTS } from '../src/features/wifi/muru.ts';
import { twtOf } from '../src/features/wifi/twt.ts';
import type { Change, Section } from '../src/lib/api/uci.ts';
import type { RadioStatus } from '../src/lib/api/wireless.ts';

function band(radio: string, b: string, more: Partial<RadioForm> = {}): RadioForm {
  return {
    radio,
    band: b,
    enabled: true,
    channel: b === '2g' ? 'auto' : b === '5g' ? '36' : '37',
    modePrefix: 'EHT',
    width: b === '2g' ? '20' : '160',
    requireMode: '',
    txpower: '',
    allowDfs: true,
    iface: `default_${radio}`,
    ssid: 'home',
    encryption: 'sae-mixed',
    cipher: '',
    key: 'correct horse',
    hidden: false,
    randomBssid: false,
    beamforming: true,
    muMimo: true,
    spr: { mode: 'auto', threshold: -72 },
    qosMap: '',
    twt: twtOf(undefined, () => undefined),
    holdBack: 'short',
    airtime: true,
    airtimeBands: { ...airtimeBandDefaults(b), auto: 'balanced' },
    multicastToUnicast: false,
    muru: { ...MURU_DEFAULTS },
    ...more,
  };
}

/** The Flint 4's three bands, in config order. */
const three = (): RadioForm[] => [band('radio0', '2g'), band('radio1', '5g'), band('radio2', '6g')];
const options = {
  radio0: { dfs: [], cacMs: {} },
  radio1: { dfs: [5260, 5280, 5300, 5320], cacMs: {} },
  radio2: { dfs: [], cacMs: {} },
};

const device = (name: string, b: string, values: Record<string, string> = {}): Section => ({
  '.type': 'wifi-device',
  '.name': name,
  band: b,
  ...values,
});
const iface = (name: string, values: Record<string, string | string[]>): Section => ({
  '.type': 'wifi-iface',
  '.name': name,
  mode: 'ap',
  network: 'lan',
  ...values,
});
const radios = (): Section[] => [device('radio0', '2g'), device('radio1', '5g'), device('radio2', '6g')];
const bandIfaces = (): Section[] => [
  iface('default_radio0', { device: 'radio0', ssid: 'home', encryption: 'sae-mixed', key: 'correct horse' }),
  iface('default_radio1', { device: 'radio1', ssid: 'home', encryption: 'sae-mixed', key: 'correct horse' }),
  iface('default_radio2', { device: 'radio2', ssid: 'home', encryption: 'sae', key: 'correct horse' }),
];

const saved = (more: Partial<MloForm> = {}): MloForm => ({
  iface: MLO_SECTION,
  enabled: true,
  ssid: 'home-7',
  key: 'seven links',
  hidden: false,
  radios: ['radio1', 'radio2'],
  ...more,
});

/** The values a list of changes sets on one section */
function setOn(changes: readonly Change[], section: string): Record<string, string | string[]> {
  return Object.fromEntries(changes.flatMap((c) => (c.op === 'set' && c.section === section ? Object.entries(c.values) : [])));
}

test('mloOf: none yet is a new one, off, on 5 and 6 GHz', () => {
  const m = mloOf([...radios(), ...bandIfaces()], three());
  assert.deepEqual(m, { iface: undefined, enabled: false, ssid: '', key: '', hidden: false, radios: ['radio1', 'radio2'] });
  // only the default bands the router has
  assert.deepEqual(mloOf([], [band('radio0', '2g'), band('radio1', '5g')]).radios, ['radio1']);
});

test('mloOf: LinkWRT’s own section comes first, its radios in band order', () => {
  const sections = [
    ...bandIfaces(),
    iface('cfg_hand', { device: ['radio0', 'radio1'], mlo: '1', ssid: 'by hand' }),
    iface(MLO_SECTION, {
      device: ['radio2', 'radio1'],
      mlo: '1',
      ssid: 'home-7',
      key: 'seven links',
      hidden: '1',
      disabled: '1',
    }),
  ];
  assert.deepEqual(mloOf(sections, three()), {
    iface: MLO_SECTION,
    enabled: false,
    ssid: 'home-7',
    key: 'seven links',
    hidden: true,
    radios: ['radio1', 'radio2'],
    // none set: OpenWrt's default, an open network
    encryption: 'none',
  });
});

test('mloOf: one set up by hand, with device as a string or a list, a radio not here kept last', () => {
  const asString = mloOf([iface('cfg1', { device: 'radio2 radio0', mlo: '1', ssid: 'x', key: 'k' })], three());
  assert.equal(asString.iface, 'cfg1');
  assert.equal(asString.enabled, true);
  assert.deepEqual(asString.radios, ['radio0', 'radio2']);
  const asList = mloOf([iface('cfg1', { device: ['radio1', 'radio9', 'radio2'], mlo: '1' })], three());
  assert.deepEqual(asList.radios, ['radio1', 'radio2', 'radio9']);
  // a client (sta) with mlo isn't the network
  assert.equal(mloOf([iface('cfg1', { device: ['radio1', 'radio2'], mlo: '1', mode: 'sta' })], three()).iface, undefined);
});

test('a band’s own network never picks up the MLO network', () => {
  // the MLO section comes first in the file, as one set up by hand may
  const sections = [
    ...radios(),
    iface(MLO_SECTION, { device: ['radio1', 'radio2'], mlo: '1', ssid: 'home-7', key: 'seven links' }),
    ...bandIfaces(),
  ];
  const { forms, mlo } = wirelessForms(sections, []);
  assert.deepEqual(
    forms.map((f) => [f.radio, f.iface]),
    [
      ['radio0', 'default_radio0'],
      ['radio1', 'default_radio1'],
      ['radio2', 'default_radio2'],
    ],
  );
  assert.equal(mlo.iface, MLO_SECTION);
  // device as a one-item list is still the band's own
  const listed = wirelessForms([...radios(), iface('own', { device: ['radio1'], ssid: 'x' })], []).forms;
  assert.equal(listed.find((f) => f.radio === 'radio1')?.iface, 'own');
});

test('a radio only the MLO network uses is a band, with its own network off', () => {
  const sections = [
    device('radio0', '2g'),
    device('radio1', '5g'),
    // off, its own network gone: before MLO, not a band here at all
    device('radio2', '6g', { disabled: '1' }),
    iface('default_radio0', { device: 'radio0', ssid: 'home' }),
    iface('default_radio1', { device: 'radio1', ssid: 'home' }),
    iface(MLO_SECTION, { device: ['radio1', 'radio2'], mlo: '1', ssid: 'home-7' }),
  ];
  const { forms } = wirelessForms(sections, []);
  const six = forms.find((f) => f.radio === 'radio2');
  assert.ok(six !== undefined);
  assert.equal(six.iface, undefined);
  assert.equal(six.enabled, false);
  // on with the MLO network alone: its own network is still off
  sections[2] = device('radio2', '6g');
  assert.equal(wirelessForms(sections, []).forms.find((f) => f.radio === 'radio2')?.enabled, false);
});

test('keep-radio-on: a band’s own network off keeps the radio the MLO network needs', () => {
  const [, before] = three();
  assert.ok(before !== undefined);
  const off = { ...before, enabled: false };
  assert.equal(setOn(networkChanges(off, before, true), 'radio1')['disabled'], '0');
  assert.equal(setOn(networkChanges(off, before, true), 'default_radio1')['disabled'], '1');
  // without it, as before: the radio goes off with its network
  assert.equal(setOn(networkChanges(off, before), 'radio1')['disabled'], '1');
  assert.equal(setOn(networkChanges(off, before), 'default_radio1')['disabled'], '1');
  // only the MLO network as saved on needs them
  assert.deepEqual(mloRadiosNeeded(saved(), three()), ['radio1', 'radio2']);
  assert.deepEqual(mloRadiosNeeded(saved({ enabled: false }), three()), []);
});

test('otherRadiosInUse: detects Guest, IoT, sta, mesh, and device lists; ignores disabled, other radios, own, and MLO', () => {
  const sections: Section[] = [
    ...radios(),
    ...bandIfaces(),
    // Guest AP on radio0
    iface('guest_radio0', { device: 'radio0', network: 'guest', ssid: 'guest-wifi' }),
    // IoT AP on radio1
    iface('iot_radio1', { device: 'radio1', network: 'guest2', ssid: 'iot-wifi' }),
    // Disabled AP on radio2 must not count
    iface('guest_radio2', { device: 'radio2', network: 'guest', ssid: 'guest-wifi', disabled: '1' }),
    // MLO AP across radio1 and radio2 must not count
    iface(MLO_SECTION, { device: ['radio1', 'radio2'], mlo: '1', ssid: 'home-7' }),
  ];
  const { forms } = wirelessForms(sections, []);
  assert.deepEqual(otherRadiosInUse(sections, forms), ['radio0', 'radio1']);

  // Internet over Wi-Fi (sta) on radio0 keeps radio0 on
  const withSta: Section[] = [
    ...radios(),
    ...bandIfaces(),
    iface('wwan_sta', { device: 'radio0', mode: 'sta', network: 'wwan', ssid: 'hotel' }),
  ];
  assert.deepEqual(otherRadiosInUse(withSta, wirelessForms(withSta, []).forms), ['radio0']);

  // Mesh on a device list keeps every listed radio on
  const withMesh: Section[] = [
    ...radios(),
    ...bandIfaces(),
    iface('mesh0', { device: ['radio1', 'radio2'], mode: 'mesh', network: 'lan', mesh_id: 'home-mesh' }),
  ];
  assert.deepEqual(otherRadiosInUse(withMesh, wirelessForms(withMesh, []).forms), ['radio1', 'radio2']);

  // MLO client (sta) is not managed by the MLO card, so it must keep its radios on
  const withMloSta: Section[] = [
    ...radios(),
    ...bandIfaces(),
    iface('mlo_sta', { device: ['radio0', 'radio1'], mlo: '1', mode: 'sta', network: 'wwan', ssid: 'hotel-7' }),
  ];
  assert.deepEqual(otherRadiosInUse(withMloSta, wirelessForms(withMloSta, []).forms), ['radio0', 'radio1']);

  // Nothing else on any radio
  const plain: Section[] = [...radios(), ...bandIfaces()];
  assert.deepEqual(otherRadiosInUse(plain, wirelessForms(plain, []).forms), []);
});

test('otherHomeRadiosInUse: counts only enabled AP (or unset mode) or mesh on lan; ignores guest, sta, disabled, own, and MLO AP', () => {
  const sections: Section[] = [
    ...radios(),
    ...bandIfaces(),
    // Guest AP on radio0 (not lan)
    iface('guest_radio0', { device: 'radio0', network: 'guest', ssid: 'guest-wifi' }),
    // sta on lan on radio0 (not ap/mesh)
    iface('sta_lan', { device: 'radio0', mode: 'sta', network: 'lan', ssid: 'uplink' }),
    // Extra AP on lan (mode unset -> ap) on radio1
    { '.type': 'wifi-iface', '.name': 'extra_ap', device: 'radio1', network: ['guest', 'lan'], ssid: 'extra-home' },
    // Mesh on lan on radio2
    iface('mesh_lan', { device: 'radio2', mode: 'mesh', network: 'lan', mesh_id: 'home-mesh' }),
    // Disabled AP on lan on radio0
    iface('disabled_lan', { device: 'radio0', network: 'lan', ssid: 'off', disabled: '1' }),
    // MLO AP on lan across radio0 and radio1 must not count
    iface(MLO_SECTION, { device: ['radio0', 'radio1'], mlo: '1', network: 'lan', ssid: 'home-7' }),
  ];
  const { forms } = wirelessForms(sections, []);
  assert.deepEqual(otherRadiosInUse(sections, forms), ['radio0', 'radio1', 'radio2']);
  assert.deepEqual(otherHomeRadiosInUse(sections, forms), ['radio1', 'radio2']);
});

test('otherRadiosInUse: a disabled radio with an enabled Guest entry is not kept on and renaming its off own network leaves disabled alone', () => {
  const sections: Section[] = [
    device('radio0', '2g', { disabled: '1' }),
    ...bandIfaces().filter((s) => s['.name'] === 'default_radio0'),
    iface('guest_radio0', { device: 'radio0', network: 'guest', ssid: 'guest-wifi' }),
  ];
  const { forms } = wirelessForms(sections, []);
  const before = forms.find((f) => f.radio === 'radio0');
  assert.ok(before !== undefined);
  assert.equal(before.enabled, false);
  const needed = otherRadiosInUse(sections, forms);
  const radioNeeded = needed.includes('radio0');
  assert.deepEqual(needed, []);
  const changes = networkChanges({ ...before, ssid: 'renamed' }, before, radioNeeded);
  assert.equal(setOn(changes, 'radio0')['disabled'], undefined);
});

test('wirelessForms: a radio with Internet over Wi-Fi (sta) and no own network has its own network off', () => {
  const sections: Section[] = [
    device('radio0', '2g'),
    device('radio1', '5g'),
    iface('default_radio1', { device: 'radio1', ssid: 'home' }),
    iface('wwan_sta', { device: 'radio0', mode: 'sta', network: 'wwan', ssid: 'hotel' }),
  ];
  const { forms } = wirelessForms(sections, []);
  const two = forms.find((f) => f.radio === 'radio0');
  assert.ok(two !== undefined);
  assert.equal(two.iface, undefined);
  assert.equal(two.enabled, false);
  assert.deepEqual(otherRadiosInUse(sections, forms), ['radio0']);
});

test('networkChanges: renaming a band’s disabled network leaves its radio state alone', () => {
  const before = band('radio0', '2g', { enabled: false });
  const renamed = { ...before, ssid: 'new name' };
  const changes = networkChanges(renamed, before);
  assert.equal(setOn(changes, 'default_radio0')['disabled'], '1');
  assert.equal(setOn(changes, 'default_radio0')['ssid'], 'new name');
  assert.equal(setOn(changes, 'radio0')['disabled'], undefined);

  const enabled = networkChanges({ ...renamed, enabled: true }, before);
  assert.equal(setOn(enabled, 'radio0')['disabled'], '0');
  assert.equal(setOn(enabled, 'default_radio0')['disabled'], '0');
});

test('mloChanges: a new one turned on adds LinkWRT’s section, WPA3 only', () => {
  const before = mloOf([], three());
  const m = { ...before, enabled: true, ssid: 'home-7', key: 'seven links' };
  assert.deepEqual(mloChanges(m, before, three()), [
    {
      op: 'add',
      config: 'wireless',
      type: 'wifi-iface',
      name: MLO_SECTION,
      values: {
        device: ['radio1', 'radio2'],
        mode: 'ap',
        network: 'lan',
        mlo: '1',
        encryption: 'sae',
        key: 'seven links',
        ssid: 'home-7',
        hidden: '0',
        dtim_period: '1',
        disabled: '0',
      },
    },
  ]);
  // a new one that stays off writes nothing
  assert.deepEqual(mloChanges({ ...before, ssid: 'typed' }, before, three()), []);
});

test('mloChanges: one set up by hand gets only what changed', () => {
  const sections = [
    iface('cfg1', {
      device: 'radio1 radio2',
      mlo: '1',
      ssid: 'home-7',
      key: 'seven links',
      encryption: 'sae+gcmp256',
      ifname: 'mld7',
    }),
  ];
  const before = mloOf(sections, three());
  assert.deepEqual(mloChanges(before, before, three()), []);
  assert.deepEqual(mloChanges({ ...before, ssid: 'new' }, before, three()), [
    { op: 'set', config: 'wireless', section: 'cfg1', values: { ssid: 'new' } },
  ]);
  assert.deepEqual(setOn(mloChanges({ ...before, key: 'another one', hidden: true }, before, three()), 'cfg1'), {
    key: 'another one',
    hidden: '1',
  });
  assert.deepEqual(setOn(mloChanges({ ...before, radios: ['radio0', 'radio1', 'radio2'] }, before, three()), 'cfg1'), {
    device: ['radio0', 'radio1', 'radio2'],
  });
});

test('mloChanges: a hand-made one without SAE becomes WPA3 when saved', () => {
  const before = mloOf(
    [iface('cfg1', { device: ['radio1', 'radio2'], mlo: '1', ssid: 'x', key: 'old', encryption: 'psk2' })],
    three(),
  );
  assert.deepEqual(setOn(mloChanges({ ...before, key: 'seven links' }, before, three()), 'cfg1'), {
    key: 'seven links',
    encryption: 'sae',
  });
  const mixed = mloOf([iface('cfg1', { device: ['radio1', 'radio2'], mlo: '1', encryption: 'sae-mixed' })], three());
  assert.equal(setOn(mloChanges({ ...mixed, ssid: 'y' }, mixed, three()), 'cfg1')['encryption'], undefined);
});

test('mloChanges: turned off keeps the section', () => {
  assert.deepEqual(mloChanges(saved({ enabled: false }), saved(), three()), [
    { op: 'set', config: 'wireless', section: MLO_SECTION, values: { disabled: '1' } },
  ]);
});

test('mloChanges: a radio that’s off is turned on for its link, its own network kept off', () => {
  const forms = three().map((f) => (f.radio === 'radio2' ? { ...f, enabled: false } : f));
  const changes = mloChanges(saved(), saved({ enabled: false }), forms);
  assert.deepEqual(setOn(changes, MLO_SECTION), { disabled: '0' });
  assert.deepEqual(setOn(changes, 'radio2'), { disabled: '0' });
  // a band that's on already has its radio on
  assert.deepEqual(setOn(changes, 'radio1'), {});
  // its own network, perhaps still on in the config from before the radio went off, stays off
  assert.deepEqual(setOn(changes, 'default_radio2'), { disabled: '1' });
});

test('mloChanges: old state, radio off and its own network not disabled, never goes on air with the link', () => {
  const sections = [
    device('radio0', '2g'),
    device('radio1', '5g'),
    device('radio2', '6g', { disabled: '1' }),
    ...bandIfaces(),
    iface(MLO_SECTION, { device: ['radio1', 'radio2'], mlo: '1', ssid: 'home-7', key: 'seven links', disabled: '1' }),
  ];
  const { forms, mlo } = wirelessForms(sections, []);
  assert.equal(forms.find((f) => f.radio === 'radio2')?.enabled, false);
  const changes = mloChanges({ ...mlo, enabled: true }, mlo, forms);
  assert.deepEqual(setOn(changes, 'radio2'), { disabled: '0' });
  assert.deepEqual(setOn(changes, 'default_radio2'), { disabled: '1' });
});

test('mloChanges: a radio it no longer needs goes off where its band’s own network is off (M2)', () => {
  // MLO on 5 and 6 GHz, both bands' own networks off: their radios were kept on for it
  const forms = three().map((f) => (f.band === '2g' ? f : { ...f, enabled: false }));
  // turned off: both radios go off
  const off = mloChanges(saved({ enabled: false }), saved(), forms);
  assert.deepEqual(setOn(off, 'radio1'), { disabled: '1' });
  assert.deepEqual(setOn(off, 'radio2'), { disabled: '1' });
  assert.deepEqual(
    mloImpacts(saved({ enabled: false }), saved(), forms, forms, false, options, []).map((im) => [im.band, im.kind]),
    [
      ['5g', 'off'],
      ['6g', 'off'],
      ['mlo', 'off'],
    ],
  );
  // 6 GHz unpicked (2.4 GHz linked instead): only 6 GHz goes off, 5 GHz stays on for its link
  const moved = saved({ radios: ['radio0', 'radio1'] });
  const changes = mloChanges(moved, saved(), forms);
  assert.deepEqual(setOn(changes, 'radio2'), { disabled: '1' });
  assert.deepEqual(setOn(changes, 'radio1'), { disabled: '0' });
  assert.deepEqual(
    mloImpacts(moved, saved(), forms, forms, false, options, [])
      .filter((im) => im.kind === 'off')
      .map((im) => im.band),
    ['6g'],
  );
  // a band whose own network is on keeps its radio
  assert.deepEqual(setOn(mloChanges(saved({ enabled: false }), saved(), three()), 'radio2'), {});
});

test('mloChanges & mloImpacts: keeps a radio on while Guest, IoT, or Internet over Wi-Fi (sta) uses it (M8)', () => {
  // Both 5 GHz and 6 GHz have their own networks off; Multi-Link was keeping them on
  const offOwn = three().map((f) => (f.band === '2g' ? f : { ...f, enabled: false }));
  const dfsOptions = {
    radio0: { dfs: [], cacMs: {} },
    radio1: { dfs: [5260, 5280, 5300, 5320], cacMs: { 5260: 60_000 } },
    radio2: { dfs: [], cacMs: {} },
  };
  const dfsOffOwn = offOwn.map((f) => (f.radio === 'radio1' ? { ...f, channel: '52', width: '80' } : f));

  const offIfaces = (): Section[] => [
    iface('default_radio0', { device: 'radio0', ssid: 'home', encryption: 'sae-mixed', key: 'correct horse' }),
    iface('default_radio1', { device: 'radio1', ssid: 'home', encryption: 'sae-mixed', key: 'correct horse', disabled: '1' }),
    iface('default_radio2', { device: 'radio2', ssid: 'home', encryption: 'sae', key: 'correct horse', disabled: '1' }),
  ];

  // Guest on radio1 -> turning off MLO keeps radio1 on, turns radio2 off, warns restart (with DFS radarS) for 5g and off for 6g & mlo
  const withGuest: Section[] = [
    ...radios(),
    ...offIfaces(),
    iface('guest_radio1', { device: 'radio1', network: 'guest', ssid: 'guest-wifi' }),
  ];
  const guestOther = otherRadiosInUse(withGuest, dfsOffOwn);
  assert.deepEqual(guestOther, ['radio1']);
  const guestOff = mloChanges(saved({ enabled: false }), saved(), dfsOffOwn, guestOther);
  assert.equal(setOn(guestOff, 'radio1')['disabled'], undefined);
  assert.deepEqual(setOn(guestOff, 'radio2'), { disabled: '1' });
  assert.deepEqual(mloImpacts(saved({ enabled: false }), saved(), dfsOffOwn, dfsOffOwn, false, dfsOptions, [], guestOther), [
    { band: '6g', kind: 'off', changed: [], radarS: 0 },
    { band: '5g', kind: 'restart', changed: [], radarS: 60 },
    { band: 'mlo', kind: 'off', changed: [], radarS: 0 },
  ]);

  // IoT on radio1 -> turning off MLO keeps radio1 on
  const withIot: Section[] = [
    ...radios(),
    ...offIfaces(),
    iface('iot_radio1', { device: 'radio1', network: 'guest2', ssid: 'iot-wifi' }),
  ];
  const iotOther = otherRadiosInUse(withIot, offOwn);
  assert.deepEqual(iotOther, ['radio1']);
  assert.equal(setOn(mloChanges(saved({ enabled: false }), saved(), offOwn, iotOther), 'radio1')['disabled'], undefined);

  // Internet over Wi-Fi (sta) on radio2 -> turning off MLO keeps radio2 on
  const withSta: Section[] = [
    ...radios(),
    ...offIfaces(),
    iface('wwan_sta', { device: 'radio2', mode: 'sta', network: 'wwan', ssid: 'hotel-wifi' }),
  ];
  const staOther = otherRadiosInUse(withSta, offOwn);
  assert.deepEqual(staOther, ['radio2']);
  const staOff = mloChanges(saved({ enabled: false }), saved(), offOwn, staOther);
  assert.equal(setOn(staOff, 'radio2')['disabled'], undefined);
  assert.deepEqual(setOn(staOff, 'radio1'), { disabled: '1' });

  // One band removed from Multi-Link: removed band with Guest stays on, removed band with nothing else turns off
  const moved = saved({ radios: ['radio0', 'radio1'] }); // removes radio2
  const movedWithSta = mloChanges(moved, saved(), offOwn, staOther);
  assert.equal(setOn(movedWithSta, 'radio2')['disabled'], undefined);
  assert.deepEqual(
    mloImpacts(moved, saved(), offOwn, offOwn, false, options, [], staOther).map((im) => [im.band, im.kind]),
    [
      ['2g', 'restart'],
      ['6g', 'restart'],
      ['mlo', 'restart'],
    ],
  );
  const movedWithoutOther = mloChanges(moved, saved(), offOwn, []);
  assert.deepEqual(setOn(movedWithoutOther, 'radio2'), { disabled: '1' });
  assert.deepEqual(
    mloImpacts(moved, saved(), offOwn, offOwn, false, options, [], [])
      .filter((im) => im.kind === 'off')
      .map((im) => im.band),
    ['6g'],
  );

  // Radio already off (disabled: '1') even with enabled Guest -> otherRadiosInUse excludes it, turning off MLO never writes disabled: '0'
  const offRadioSections: Section[] = [
    device('radio0', '2g'),
    device('radio1', '5g', { disabled: '1' }),
    device('radio2', '6g'),
    ...offIfaces(),
    iface('guest_radio1', { device: 'radio1', network: 'guest', ssid: 'guest-wifi' }),
  ];
  const offRadioOther = otherRadiosInUse(offRadioSections, offOwn);
  assert.deepEqual(offRadioOther, []);
  const offRadioChanges = mloChanges(saved({ enabled: false }), saved(), offOwn, offRadioOther);
  assert.equal(setOn(offRadioChanges, 'radio1')['disabled'], '1');
  assert.notEqual(setOn(offRadioChanges, 'radio1')['disabled'], '0');
});

test('mloChanges: a radio the page doesn’t show stays in device when the bands change', () => {
  const before = mloOf([iface('cfg1', { device: ['radio1', 'radio9', 'radio2'], mlo: '1', encryption: 'sae' })], three());
  assert.deepEqual(setOn(mloChanges({ ...before, radios: ['radio0', ...before.radios] }, before, three()), 'cfg1'), {
    device: ['radio0', 'radio1', 'radio2', 'radio9'],
  });
  // unchanged bands: device isn't written
  assert.deepEqual(setOn(mloChanges({ ...before, ssid: 'x' }, before, three()), 'cfg1'), { ssid: 'x' });
});

test('mloChanges: hand-made security is kept unless a WPA3 password is needed', () => {
  const psk2 = mloOf(
    [iface('cfg1', { device: ['radio1', 'radio2'], mlo: '1', ssid: 'x', key: 'old password', encryption: 'psk2' })],
    three(),
  );
  // a new name alone keeps WPA2
  assert.deepEqual(setOn(mloChanges({ ...psk2, ssid: 'y' }, psk2, three()), 'cfg1'), { ssid: 'y' });
  // turned on, it must be WPA3 to carry MLO
  const offPsk2 = { ...psk2, enabled: false };
  assert.equal(setOn(mloChanges(psk2, offPsk2, three()), 'cfg1')['encryption'], 'sae');
  // security without a password here is never touched, nor is a key written
  for (const encryption of ['owe', 'wpa3', 'wpa2', 'none']) {
    const other = mloOf([iface('cfg1', { device: ['radio1', 'radio2'], mlo: '1', ssid: 'x', encryption })], three());
    const written = setOn(
      mloChanges({ ...other, ssid: 'y', key: 'typed anyway', enabled: true }, { ...other, enabled: false }, three()),
      'cfg1',
    );
    assert.deepEqual(written, { ssid: 'y', disabled: '0' }, encryption);
    // and no password is asked for
    assert.equal(validateMlo({ ...other, key: '' }, three()).key, undefined, encryption);
  }
});

test('mloSaveErrors: an untouched hand-made MLO network never blocks saving (M5)', () => {
  // one link, a radio the page doesn't show: OpenWrt runs it as it is
  const hand = mloOf([iface('cfg1', { device: ['radio1', 'radio9'], mlo: '1', ssid: 'x', encryption: 'sae' })], three());
  assert.notDeepEqual(validateMlo(hand, three()), {});
  assert.deepEqual(mloSaveErrors(hand, hand, three()), {});
  // edited, it's checked
  assert.equal(mloSaveErrors({ ...hand, ssid: 'y' }, hand, three()).radios, 'Pick at least 2 bands.');
});

test('mloSecurity: what the card says and the QR code use', () => {
  assert.equal(mloSecurity({}), 'wpa3');
  assert.equal(mloSecurity({ encryption: 'sae+gcmp256' }), 'wpa3');
  assert.equal(mloSecurity({ encryption: 'sae-mixed' }), 'mixed');
  assert.equal(mloSecurity({ encryption: 'psk3-mixed' }), 'mixed');
  assert.equal(mloSecurity({ encryption: 'sae-compat' }), 'mixed');
  assert.equal(mloSecurity({ encryption: 'psk2+ccmp' }), 'wpa2');
  assert.equal(mloSecurity({ encryption: 'owe' }), 'other');
  assert.equal(mloHasKey({ encryption: 'wpa3' }), false);
});

test('live: a Multi-Link link that never comes up didn’t start', () => {
  assert.equal(mloLinkState(true, undefined, false, 0), 'off');
  assert.equal(mloLinkState(false, { up: true, carrier: true }, false, 0), 'online');
  assert.equal(mloLinkState(false, { up: false }, false, 10_000), 'starting');
  assert.equal(mloLinkState(false, undefined, false, 31_000), 'failed');
  assert.equal(mloLinkState(false, { up: false }, true, 0), 'failed');
  // up without carrier: choosing a channel or checking for radar, not failed
  assert.equal(mloLinkState(false, { up: true, carrier: false }, false, 60_000), 'starting');
});

test('validateMlo: name, WPA3 password and two bands, only while on', () => {
  const forms = three();
  assert.deepEqual(validateMlo(saved(), forms), {});
  assert.deepEqual(validateMlo(saved({ enabled: false, ssid: '', key: '', radios: [] }), forms), {});
  assert.deepEqual(validateMlo(saved({ ssid: '', key: 'short', radios: ['radio1'] }), forms), {
    ssid: 'Use 1 to 32 characters.',
    key: 'Use 8 to 63 characters.',
    radios: 'Pick at least 2 bands.',
  });
  assert.equal(validateMlo(saved({ ssid: 'ü'.repeat(17) }), forms).ssid, 'Use 1 to 32 characters.');
  assert.match(validateMlo(saved({ key: 'a'.repeat(64) }), forms).key ?? '', /WPA3/);
  // a radio that isn't here doesn't count
  assert.equal(validateMlo(saved({ radios: ['radio1', 'radio9'] }), forms).radios, 'Pick at least 2 bands.');
});

test('impacts: turning the MLO network off, and Wi-Fi off with it', () => {
  const forms = three();
  const off = mloImpacts(saved({ enabled: false }), saved(), forms, forms, false, options, []);
  assert.deepEqual(
    off.map((im) => [im.band, im.kind]),
    [
      ['5g', 'restart'],
      ['6g', 'restart'],
      ['mlo', 'off'],
    ],
  );
  assert.ok(
    impactLines(off).includes('Multi-Link (MLO) turns off: its devices lose Wi-Fi, this one too if it’s connected there.'),
  );
});

test('impacts: a new name or password, and the bands it restarts', () => {
  const forms = three();
  const renamed = mloImpacts(saved({ ssid: 'new', key: 'new password' }), saved(), forms, forms, false, options, []);
  assert.deepEqual(impactLines(renamed), [
    // 160 MHz from channel 36 takes in radar channels
    'Saving restarts 5 GHz and 6 GHz: devices on them drop and reconnect by themselves, this one too if it’s connected to one of them. 5 GHz then stays off for about a minute while the router listens for radar.',
    'Devices on Multi-Link (MLO) disconnect and must join again with the new name and password, this one too if it’s connected there.',
  ]);
  // a band that restarts for its own changes isn't said twice, and takes the MLO link with it
  const moved = forms.map((f) => (f.radio === 'radio2' ? { ...f, channel: '5' } : f));
  const bandImpacts = networkImpacts(moved, forms, false, options);
  const linkOnly = mloImpacts(saved(), saved(), moved, forms, false, options, bandImpacts);
  assert.deepEqual(
    linkOnly.map((im) => [im.band, im.kind]),
    [['mlo', 'restart']],
  );
  // a band it doesn't link doesn't touch it
  const twoG = forms.map((f) => (f.radio === 'radio0' ? { ...f, channel: '6' } : f));
  assert.deepEqual(mloImpacts(saved(), saved(), twoG, forms, false, options, networkImpacts(twoG, forms, false, options)), []);
  // turned on for the first time: only the bands it restarts
  const fresh = mloOf([], forms);
  const on = mloImpacts({ ...fresh, enabled: true, ssid: 'x', key: 'seven links' }, fresh, forms, forms, false, options, []);
  assert.deepEqual(
    on.map((im) => [im.band, im.kind]),
    [
      ['5g', 'restart'],
      ['6g', 'restart'],
    ],
  );
});

test('live: the MLO interface is told apart from a band’s own network', () => {
  const radio = (interfaces: { section: string; ifname: string }[]): RadioStatus => ({ up: true, interfaces });
  const status = {
    radio0: radio([{ section: 'default_radio0', ifname: 'phy0.0-ap0' }]),
    radio1: radio([
      { section: 'default_radio1', ifname: 'phy0.1-ap0' },
      { section: MLO_SECTION, ifname: 'ap-mld0' },
    ]),
    radio2: radio([
      { section: MLO_SECTION, ifname: 'ap-mld0' },
      { section: 'default_radio2', ifname: 'phy0.2-ap0' },
    ]),
  };
  assert.deepEqual([...mloSectionsOf(status)], [MLO_SECTION]);
  // one link left (the other radio off): known by its name
  assert.deepEqual([...mloSectionsOf({ radio1: radio([{ section: 'cfg1', ifname: 'ap-mld0' }]) })], ['cfg1']);
  assert.deepEqual([...mloSectionsOf({ radio1: radio([{ section: 'own', ifname: 'phy0.1-ap0' }]) })], []);
});

test('networkImpacts: warns when a radio kept on by otherRadios restarts even if its own network is off', () => {
  const off5 = band('radio1', '5g', { enabled: false, channel: '36', width: '80' });
  const saved = [off5];
  const dfsOptions = { radio1: { dfs: [5260, 5280, 5300, 5320], cacMs: { 5260: 60_000 } } };

  // Channel change on a radio in otherRadios -> restart (with radarS computed as enabled: true)
  const chChanged = [{ ...off5, channel: '52' }];
  assert.deepEqual(networkImpacts(chChanged, saved, false, dfsOptions, ['radio1']), [
    { band: '5g', kind: 'restart', changed: [], radarS: 60 },
  ]);

  // Band change on a radio in otherRadios -> band with changed: []
  const bandChanged = [{ ...off5, band: '2g', channel: '6' }];
  assert.deepEqual(networkImpacts(bandChanged, saved, false, dfsOptions, ['radio1']), [
    { band: '5g', kind: 'band', to: '2g', changed: [], radarS: 0 },
  ]);

  // Country change on a radio in otherRadios -> restart (with radarS computed as enabled: true)
  const dfsCh = band('radio1', '5g', { enabled: false, channel: '52', width: '80' });
  assert.deepEqual(networkImpacts([dfsCh], [dfsCh], true, dfsOptions, ['radio1']), [
    { band: '5g', kind: 'restart', changed: [], radarS: 60 },
  ]);

  // No change and no country change -> []
  assert.deepEqual(networkImpacts(saved, saved, false, dfsOptions, ['radio1']), []);

  // Radio NOT in otherRadios -> still []
  assert.deepEqual(networkImpacts(chChanged, saved, false, dfsOptions), []);
  assert.deepEqual(networkImpacts(chChanged, saved, true, dfsOptions, ['radio0']), []);
});

test('driverImpacts: warns when a radio kept on by otherRadios restarts even if its own network is off', () => {
  const off5 = band('radio1', '5g', { enabled: false, channel: '52', width: '80' });
  const saved = [off5];
  const dfsOptions = { radio1: { dfs: [5260, 5280, 5300, 5320], cacMs: { 5260: 60_000 } } };
  const changed = [{ ...off5, muru: { ...off5.muru, mimoDl: !off5.muru.mimoDl } }];

  // Driver change on a radio in otherRadios -> restart (with radarS computed as enabled: true)
  assert.deepEqual(driverImpacts(changed, saved, dfsOptions, ['radio1']), [
    { band: '5g', kind: 'restart', changed: [], radarS: 60 },
  ]);

  // No driver change -> []
  assert.deepEqual(driverImpacts(saved, saved, dfsOptions, ['radio1']), []);

  // Radio NOT in otherRadios -> still []
  assert.deepEqual(driverImpacts(changed, saved, dfsOptions), []);
  assert.deepEqual(driverImpacts(changed, saved, dfsOptions, ['radio0']), []);
});
