import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import {
  firstBootScript,
  meshBands,
  gateEncryptions,
  portalDetectFor,
  readForm,
  toChanges,
  takesOver,
  type MeshForm,
  validateForm,
} from '../src/features/mesh/model.ts';
import { section } from './uci-fixture.ts';

test('Mesh offers the radios’ bands and keeps a saved choice even if its radio is missing', () => {
  const radios = [section('wifi-device', 'radio1', { band: '5g' }), section('wifi-device', 'radio0', { band: '2g' })];
  assert.deepEqual(meshBands(radios, '2g'), ['2g', '5g']);
  assert.deepEqual(meshBands(radios, '6g'), ['2g', '5g', '6g']);
  const third = section('wifi-device', 'radio2', { band: '6g', disabled: '1' });
  assert.deepEqual(meshBands([...radios, third], '5g'), ['2g', '5g', '6g']);
  assert.deepEqual(meshBands([third], '6g'), ['6g']);
});

const base: MeshForm = {
  enabled: true,
  autoConfig: false,
  role: 'peer',
  autoMeshId: 'MilkFlint',
  autoMeshKey: '',
  band: '2g',
  gateSsid: 'MilkFlint',
  gateEncryption: '1',
  gateKey: 'secretkey',
  ssidSuffix: true,
};

test('ordinary peer and main-auto both use portal_detect=1', () => {
  assert.equal(portalDetectFor('peer'), '1');
  assert.equal(portalDetectFor('main-auto'), '1');
  assert.equal(portalDetectFor('main-fixed'), '0');
});

test('mesh daemon defaults off and requires a configured mesh or auto-config', () => {
  assert.equal(readForm([]).enabled, false);
  const invalid = validateForm(base);
  assert.notEqual(invalid, undefined);
  assert.match(invalid ?? '', /mesh mode or turn on Auto-config/);
  assert.equal(validateForm(base, true), undefined);
  assert.equal(validateForm({ ...base, autoConfig: true }), undefined);
});

test('encrypted gate requires a key', () => {
  assert.equal(validateForm({ ...base, gateKey: '' }, true), 'Gate key is required for this encryption mode.');
  assert.equal(validateForm({ ...base, gateKey: 'short' }, true), 'Gate key must be at least 8 bytes.');
  assert.equal(validateForm(base, true), undefined);
  assert.equal(validateForm({ ...base, gateEncryption: '4', gateKey: '' }, true), undefined);
});

test('first-boot script stays in confidence-test mode', () => {
  const script = firstBootScript(base);
  assert.match(script, /^uci set mesh11sd\.setup\.enabled='0'$/m);
  assert.match(script, /^uci set mesh11sd\.setup\.auto_config='0'$/m);
  assert.match(script, /daemon stays stopped until this node has a mesh interface or auto-config is enabled/);
  assert.match(script, /uci set mesh11sd\.setup\.auto_config='1'.*uci set mesh11sd\.setup\.enabled='1'/);
  assert.match(script, /^uci set mesh11sd\.setup\.portal_detect='1'$/m);
  assert.doesNotMatch(script, /portal_detect='5'/);
  assert.match(script, /^ {2}uci set milkflint\.mesh\.role='peer'$/m);
});

test('asks first when a save hands the whole network to mesh11sd, and only then', () => {
  const off = readForm([]);
  const on = { ...off, enabled: true, autoConfig: true };
  assert.equal(takesOver(on, off), true);
  assert.equal(takesOver(on, { ...off, autoConfig: true }), true);
  assert.equal(takesOver({ ...on, band: '5g' }, on), false);
  assert.equal(takesOver({ ...off, enabled: true }, off), false);
  assert.equal(takesOver(off, on), false);
});

test('the script for another access point ends well on plain OpenWrt, and never makes it the main router', () => {
  // a first-boot script that fails runs again at every start and would switch the mesh off again
  const script = firstBootScript({ ...base, role: 'main-fixed' });
  assert.doesNotMatch(script, /role='main/);
  // uci on plain OpenWrt: every call about the missing config "milkflint" fails
  const uci = 'uci() { case "$*" in *milkflint*) case "$*" in *mesh11sd*) return 0 ;; esac; return 1 ;; esac; return 0; }\n';
  execFileSync('sh', ['-c', `${uci}( ${script}\n)`]);
});

test('switching off preserves manual mesh and gate settings', () => {
  const mesh = [section('mesh11sd', 'setup', { enabled: '1', portal_detect: '5', mesh_gate_enable: '0' })];
  assert.deepEqual(toChanges({ ...readForm(mesh), enabled: false }, mesh), [
    { op: 'set', config: 'mesh11sd', section: 'setup', values: { enabled: '0' } },
  ]);
});

test('a gateway rename preserves existing modes and a disabled gate', () => {
  const mesh = [
    section('mesh11sd', 'setup', { mesh_gate_enable: '0', auto_config: '2', portal_detect: '5', auto_mesh_band: '2g40' }),
  ];
  const saved = readForm(mesh);
  assert.ok(saved.autoConfig);
  assert.equal(saved.band, '2g40');
  const changes = toChanges({ ...saved, gateSsid: 'Test' }, mesh);
  for (const c of changes)
    if (c.op === 'set') {
      assert.equal(c.values['portal_detect'], undefined);
      assert.equal(c.values['auto_mesh_band'], undefined);
      assert.equal(c.values['mesh_gate_enable'], undefined);
      assert.equal(c.values['auto_config'], undefined);
    }
});

test('gate security follows the APs that mesh11sd configures, independent of the backhaul band', () => {
  const radio = section('wifi-device', 'radio2', { band: '6g' });
  const lower = section('wifi-iface', 'home', { device: 'radio1', mode: 'ap' });
  const legacy: MeshForm = { ...base, band: '5g', gateEncryption: '3', autoConfig: true };
  assert.equal(validateForm(legacy, false, gateEncryptions([radio, lower])), undefined);
  for (const ap of [
    section('wifi-iface', 'six', { device: 'radio2', mode: 'ap', disabled: '1' }),
    section('wifi-iface', 'links', { device: ['radio0', 'radio1'], mode: 'ap', mlo: '1' }),
  ]) {
    const gates = gateEncryptions([radio, lower, ap]);
    assert.deepEqual(gates, ['4', '1']);
    assert.match(validateForm(legacy, false, gates) ?? '', /WPA3/);
    assert.equal(validateForm({ ...legacy, gateEncryption: '4', gateKey: '' }, false, gates), undefined);
  }
});

test('mesh settings respect the daemon’s byte limits, identity and hand-set modes', () => {
  assert.match(validateForm({ ...base, gateSsid: '   ' }, true) ?? '', /Wi-Fi name/);
  assert.match(validateForm({ ...base, gateSsid: 'é'.repeat(12) }, true) ?? '', /22 bytes/);
  assert.match(validateForm({ ...base, gateKey: 'é'.repeat(32) }, true) ?? '', /63 bytes/);
  assert.match(validateForm({ ...base, autoMeshKey: 'two words' }, true) ?? '', /spaces/);
  for (const key of ["can't work", 'line\nbreak', 'line\rbreak'])
    assert.match(validateForm({ ...base, gateKey: key }, true) ?? '', /apostrophes/);
  assert.match(validateForm({ ...base, autoMeshId: 'two words' }, true) ?? '', /spaces/);
  assert.equal(validateForm({ ...base, gateSsid: 'é'.repeat(11) }, true), undefined);
  assert.equal(validateForm({ ...base, gateKey: 'é'.repeat(31) + 'x' }, true), undefined);
});
