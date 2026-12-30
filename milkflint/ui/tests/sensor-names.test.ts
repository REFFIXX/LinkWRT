import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sensorLabel } from '@/features/dashboard/sensors';

const none = { wan: undefined, wanPort: undefined };

test('the three radios of a Flint 4 are one phy, and each sensor has its own band', () => {
  const radios = ['2.4 GHz', '5 GHz', '6 GHz'].map((band, index) => ({ phy: 'phy0', index: String(index), band }));
  const labels = (on: typeof radios): string[] =>
    [0, 1, 2].map((n) =>
      sensorLabel({ name: `mt7996_phy0.${String(n)}`, celsius: 60, wiphy: 'phy0' }, { ...none, sensorRadios: on }),
    );
  assert.deepEqual(labels(radios), ['Wi-Fi 2.4 GHz', 'Wi-Fi 5 GHz', 'Wi-Fi 6 GHz']);
  // If status cannot identify a radio, preserve the identifier instead of guessing its band.
  assert.deepEqual(labels(radios.slice(0, 1)), ['Wi-Fi 2.4 GHz', 'Wi-Fi (phy0.1)', 'Wi-Fi (phy0.2)']);
  assert.deepEqual(labels([]), ['Wi-Fi (phy0.0)', 'Wi-Fi (phy0.1)', 'Wi-Fi (phy0.2)']);
});

test('a router with a phy for each radio names them by the phy', () => {
  const radios = [
    { phy: 'phy0', band: '2.4 GHz' },
    { phy: 'phy1', band: '5 GHz' },
  ];
  const label = (phy: string): string =>
    sensorLabel(
      { name: `mt7915_${phy}`, celsius: 50, wiphy: phy },
      { ...none, sensorRadios: radios.map((r) => ({ ...r, index: undefined })) },
    );
  assert.equal(label('phy0'), 'Wi-Fi 2.4 GHz');
  assert.equal(label('phy1'), 'Wi-Fi 5 GHz');
  assert.equal(label('phy9'), 'Wi-Fi (phy9)');
});

test('the physical WAN keeps its label during failover', () => {
  assert.equal(
    sensorLabel({ name: 'wan-phy', celsius: 45, port: 'eth1' }, { wan: undefined, wanPort: 'eth1', sensorRadios: [] }),
    'WAN port',
  );
});
