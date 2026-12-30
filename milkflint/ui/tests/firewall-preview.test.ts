import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFirewall } from '../src/features/firewall/model.ts';
import { buildForwardPreview, buildRulePreview, type RulePreviewInput } from '../src/features/firewall/preview.ts';
import { section } from './uci-fixture.ts';

const cfg = parseFirewall([
  section('defaults', 'defaults', { input: 'REJECT', output: 'ACCEPT', forward: 'DROP' }),
  section('zone', 'lan', { name: 'lan', network: ['lan'], input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT' }),
  section('zone', 'wan', { name: 'wan', network: ['wan', 'wan6'], input: 'DROP', output: 'ACCEPT', forward: 'DROP', masq: '1' }),
]);

const baseRule: RulePreviewInput = {
  name: 'Test',
  src: 'wan',
  dest: '@router',
  proto: [],
  family: 'any',
  target: 'ACCEPT',
  enabled: true,
  limit: '',
  scheduled: false,
  destPort: [],
  destPortExclude: [],
  srcPort: [],
  srcPortExclude: [],
  srcIp: [],
  srcIpExclude: [],
  destIp: [],
  destIpExclude: [],
  srcMac: [],
  icmpType: [],
};

test('buildRulePreview highlights internet exposure when every port is open', () => {
  const p = buildRulePreview(baseRule, cfg);
  assert.equal(p.exposure, 'high');
  assert.match(p.sentence, /Allows TCP and UDP traffic/);
  assert.ok(p.warnings.some((w) => w.title.includes('Exposes every port')));
});

test('buildRulePreview flags sensitive management ports from internet', () => {
  const p = buildRulePreview({ ...baseRule, proto: ['tcp'], destPort: ['22', '443'] }, cfg);
  assert.equal(p.exposure, 'high');
  assert.ok(p.warnings.some((w) => w.title.includes('SSH (22)') && w.title.includes('HTTPS (443)')));
});

test('buildRulePreview marks scoped WireGuard port as scoped exposure without unsafe warnings', () => {
  const p = buildRulePreview({ ...baseRule, proto: ['udp'], destPort: ['51820'] }, cfg);
  assert.equal(p.exposure, 'scoped');
  assert.equal(p.warnings.length, 0);
});

test('buildRulePreview explains block rules and disabled rules clearly', () => {
  const dropped = buildRulePreview({ ...baseRule, src: 'lan', dest: 'wan', target: 'DROP', proto: ['all'] }, cfg);
  assert.equal(dropped.exposure, 'none');
  assert.equal(dropped.actionTone, 'block');
  assert.match(dropped.sentence, /Silently drops all protocols/);

  const off = buildRulePreview({ ...baseRule, enabled: false, destPort: ['51820'] }, cfg);
  assert.equal(off.exposure, 'none');
  assert.match(off.sentence, /This rule is off/);
});

test('buildForwardPreview warns on DMZ and sensitive router forwards', () => {
  const dmz = buildForwardPreview(
    {
      name: 'DMZ',
      src: 'wan',
      proto: 'tcp udp',
      extPort: '',
      intPort: '',
      ip: '192.168.1.50',
      srcIp: '',
      dmz: true,
      reflection: true,
    },
    cfg,
  );
  assert.equal(dmz.exposure, 'high');
  assert.ok(dmz.warnings.some((w) => w.title.includes('DMZ')));

  const ssh = buildForwardPreview(
    {
      name: 'RouterSSH',
      src: 'wan',
      proto: 'tcp',
      extPort: '22',
      intPort: '22',
      ip: '@router',
      srcIp: '',
      dmz: false,
      reflection: false,
    },
    cfg,
  );
  assert.equal(ssh.exposure, 'high');
  assert.ok(ssh.warnings.some((w) => w.title.includes('SSH (22)')));
});

test('the preview keeps source and destination filters and honours excluded ports', () => {
  const p = buildRulePreview(
    {
      ...baseRule,
      srcIp: ['192.0.2.0/24'],
      srcIpExclude: ['192.0.2.15'],
      srcMac: ['02:00:00:00:00:02'],
      srcPort: ['5000'],
      destIp: ['192.168.1.1'],
      destPort: ['20-26'],
      destPortExclude: ['22-23'],
    },
    cfg,
  );
  assert.match(p.sentence, /192\.0\.2\.0\/24 except 192\.0\.2\.15/);
  assert.match(p.sentence, /02:00:00:00:00:02/);
  assert.match(p.sentence, /5000/);
  assert.match(p.sentence, /192\.168\.1\.1/);
  assert.match(p.sentence, /20-26 except 22-23/);
  assert.equal(p.warnings.length, 0);
  assert.equal(p.exposure, 'scoped');
  const allExcept = buildRulePreview({ ...baseRule, destPortExclude: ['443'] }, cfg);
  assert.equal(allExcept.exposure, 'high');
  assert.match(allExcept.portsLabel, /All ports except 443/);
  assert.match(allExcept.sentence, /all ports except 443/);
});

test('exceptions survive in a disabled preview and in the remaining management warning', () => {
  const edited = { ...baseRule, srcMacExclude: ['02:00:00:00:00:01'], destPort: ['22', '443'], destPortExclude: ['22'] };
  const preview = buildRulePreview(edited, cfg);
  assert.match(preview.warnings[0]?.title ?? '', /HTTPS/);
  assert.doesNotMatch(preview.warnings[0]?.title ?? '', /SSH/);
  const inactive = buildRulePreview({ ...edited, enabled: false }, cfg);
  assert.equal(inactive.exposure, 'none');
  assert.match(inactive.sentence, /except 02:00:00:00:00:01/);
  assert.match(inactive.sentence, /except 22/);
});
