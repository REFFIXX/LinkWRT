import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import german from '../src/lib/de.json' with { type: 'json' };
import { resolveLanguage, setMessageLanguage, tr, trNodes } from '../src/lib/i18n.ts';
import { createElement, isValidElement } from 'react';
import { formatNumber } from '../src/lib/format.ts';
import { wifiGlance } from '../src/features/dashboard/glance.ts';
import { howLong } from '../src/features/wifi-scan/model.ts';
import { formOf, toChanges } from '../src/features/ssh/model.ts';
import { ringSummary } from '../src/lib/network-lanes.ts';
import { filterWarning } from '../src/features/dns/upstreams.ts';
import { airtimeDoing } from '../src/features/wifi/airtime.ts';
import { impactLines } from '../src/features/wifi/model.ts';
import type { Section } from '../src/lib/api/uci.ts';

afterEach(async () => {
  await setMessageLanguage('en');
});

test('first supported browser language wins, including regional variants', () => {
  assert.equal(resolveLanguage(['fr-FR', 'de-AT', 'en-US']), 'de');
  assert.equal(resolveLanguage(['es', 'en-CA', 'de']), 'en');
  assert.equal(resolveLanguage(['DE-ch']), 'de');
  assert.equal(resolveLanguage(['fr', 'it']), 'en');
  assert.equal(resolveLanguage([]), 'en');
  assert.equal(resolveLanguage(['de'], 'en'), 'en');
  assert.equal(resolveLanguage(['en'], 'de'), 'de');
  assert.equal(resolveLanguage(['de'], 'invalid'), 'de');
});

test('German messages retain all substitutions, including inline links', async () => {
  const slots = (text: string): string[] => (text.match(/\{\d+\}/g) ?? []).sort();
  for (const [source, translation] of Object.entries(german)) {
    assert.ok(translation.trim().length > 0, source);
    assert.deepEqual(slots(translation), slots(source), source);
  }
  await setMessageLanguage('de');
  assert.equal(tr('{0} and {1}', 'Home', 'Wi-Fi {0}'), 'Home und Wi-Fi {0}');
});

test('router options remain the same in both languages', async () => {
  const section: Section = {
    '.name': 'cfg1',
    '.type': 'dropbear',
    PasswordAuth: '0',
    RootPasswordAuth: '0',
    GatewayPorts: '1',
    Interface: 'lan',
  };
  const form = formOf(section);
  const updated = { ...form, iface: '', gatewayPorts: false };
  const changes = toChanges(updated, section);
  await setMessageLanguage('de');
  assert.deepEqual(formOf(section), form);
  assert.deepEqual(toChanges(updated, section), changes);
});

test('links can change position without interpreting their text as markup or placeholders', async () => {
  await setMessageLanguage('de');
  const inline = createElement('a', { href: '#/wifi' }, 'Home {1}');
  const result = trNodes('{0} and {1}', inline, 'Router {0}');
  assert.equal(result.length, 5);
  assert.ok(isValidElement(result[1]));
  assert.equal(result[2], ' und ');
  assert.ok(isValidElement(result[3]));
});

test('changing languages updates numbers, counts and dashboard labels', async () => {
  assert.equal(formatNumber(1.5, 1), '1.5');
  await setMessageLanguage('de');
  assert.equal(formatNumber(1.5, 1), '1,5');
  assert.equal(howLong(3600), '1 Stunde');
  assert.equal(howLong(7200), '2 Stunden');
  assert.equal(wifiGlance({ radios: [] }).title, 'WLAN');
  assert.equal(wifiGlance({ radios: [] }).value, 'Aus');
  await setMessageLanguage('en');
  assert.equal(formatNumber(1.5, 1), '1.5');
  assert.equal(wifiGlance({ radios: [] }).value, 'Off');
});

test('a receive ring shows flow share, interrupt rate and CPU as separate readings', async () => {
  const ring = { ring: 1, cpu: 0, share: 1 / 3, irqRate: 5000, load: 0.12 };
  assert.equal(ringSummary(ring).detail, '33% of flows · 5k/s · 12% CPU');
  await setMessageLanguage('de');
  assert.equal(ringSummary(ring).detail, '33% der Verbindungen · 5k/s · 12% CPU');
});

test('DNS filter warnings translate categories when the language changes', async () => {
  const warning = () =>
    filterWarning(
      { provider: 'cloudflare', server: 'Standard', custom: '' },
      { provider: 'quad9', server: 'Recommended', custom: '' },
      'parallel',
    ) ?? '';
  assert.match(warning(), /blocks nothing/);
  await setMessageLanguage('de');
  assert.match(warning(), /sperrt nichts/);
  assert.match(warning(), /Schadsoftware/);
  await setMessageLanguage('en');
  assert.match(warning(), /blocks malware/);
});

test('German Wi-Fi warnings include the radar wait, changed credentials and airtime limit', async () => {
  await setMessageLanguage('de');
  const [warning, rejoin] = impactLines([
    { kind: 'restart', band: '5g', changed: [], radarS: 60 },
    { kind: 'rejoin', band: '2g', changed: ['name', 'password'], radarS: 0 },
  ]);
  assert.match(warning ?? '', /Beim Speichern/);
  assert.match(warning ?? '', /Minute.*Radarsignalen/);
  assert.match(rejoin ?? '', /Netzwerkname und Passwort/);
  assert.match(airtimeDoing('slow', true, { pace: 200 }) ?? '', /20% der Zeit/);
});
