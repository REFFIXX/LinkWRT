// Whether an upgrade starts out keeping the settings: on from MilkFlint to a
// MilkFlint image, off for anything else, with the reason.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { erasedText, imageKind, keepChoice } from '../src/features/upgrade/keep.ts';

const MILKFLINT = 'milkflint4-2.0.0-mediatek-filogic-glinet_gl-be14000-squashfs-sysupgrade.bin';
const MILKFLINT4 = 'milkflint4-1.14.1-mediatek-filogic-glinet_gl-be14000-squashfs-sysupgrade.bin';
const LINKWRT = 'linkwrt-4.0.0-gl-be14000-squashfs-sysupgrade.bin';
const OPENWRT = 'openwrt-25.12.0-mediatek-filogic-glinet_gl-be14000-squashfs-sysupgrade.bin';
const SNAPSHOT = 'openwrt-mediatek-filogic-glinet_gl-be14000-squashfs-sysupgrade.bin';
const GLINET = 'openwrt-be14000-4.7.0-0925-1727266862.bin';

test('the image is told by its name', () => {
  assert.equal(imageKind(MILKFLINT), 'milkflint');
  assert.equal(imageKind(MILKFLINT4), 'milkflint');
  assert.equal(imageKind('MilkFlint-2.0.0-sysupgrade.bin'), 'milkflint');
  assert.equal(imageKind(LINKWRT), 'milkflint');
  assert.equal(imageKind('milkbrume2-0.9.2-mediatek-filogic-glinet_gl-mt2500-squashfs-sysupgrade.bin'), 'milkflint');
  assert.equal(imageKind(OPENWRT), 'openwrt');
  assert.equal(imageKind(SNAPSHOT), 'openwrt');
  assert.equal(imageKind(GLINET), 'glinet');
  assert.equal(imageKind('gl-be14000-4.7.0.bin'), 'glinet');
  for (const other of ['mt6000-4.8.0.bin', 'openwrt-mt3000-4.7.0-0310.bin', 'mt3600be-4.8.5.bin', 'mt2500-4.7.4.bin']) {
    assert.equal(imageKind(other), 'glinet', other);
  }
  assert.equal(imageKind('linkwrt-4.0.0-gl-mt6000-squashfs-sysupgrade.bin'), 'milkflint');
  assert.equal(imageKind('firmware.bin'), 'unknown');
  assert.equal(imageKind('immortalwrt-24.10.0-mediatek-filogic-glinet_gl-be14000-squashfs-sysupgrade.bin'), 'unknown');
});

test('LinkWRT keeps the settings, also of the firmware it was before', () => {
  for (const running of ['LinkWRT', 'MilkFlint4', 'MilkFlint2', 'MilkBerylAX', 'MilkBeryl7', 'MilkBrume2'])
    assert.equal(keepChoice({ running, image: LINKWRT, allowBackup: true }).keep, true, running);
  assert.equal(keepChoice({ running: 'OpenWrt', image: LINKWRT, allowBackup: true }).keep, false);
});

test('MilkFlint to a MilkFlint image keeps the settings', () => {
  const c = keepChoice({ running: 'MilkFlint', image: MILKFLINT, allowBackup: true });
  assert.equal(c.keep, true);
  assert.equal(c.allowed, true);
  assert.match(c.reason, /keeps your settings/);

  const c4 = keepChoice({ running: 'MilkFlint4', image: MILKFLINT4, allowBackup: true });
  assert.equal(c4.keep, true);
  assert.equal(c4.allowed, true);
  assert.match(c4.reason, /keeps your settings/);
});

test('a check that says nothing of backups still keeps them for MilkFlint', () => {
  assert.equal(keepChoice({ running: 'MilkFlint', image: MILKFLINT, allowBackup: undefined }).keep, true);
  assert.equal(keepChoice({ running: 'MilkFlint4', image: MILKFLINT4, allowBackup: undefined }).keep, true);
});

test('stock OpenWrt and GL.iNet images start with factory settings, and say why', () => {
  const openwrt = keepChoice({ running: 'MilkFlint', image: OPENWRT, allowBackup: true });
  assert.equal(openwrt.keep, false);
  assert.equal(openwrt.allowed, true);
  assert.match(openwrt.reason, /OpenWrt/);
  const gl = keepChoice({ running: 'MilkFlint', image: GLINET, allowBackup: true });
  assert.equal(gl.keep, false);
  assert.match(gl.reason, /GL\.iNet/);
});

test('unrecognized firmware filenames require an explicit choice to keep settings', () => {
  const c = keepChoice({ running: 'MilkFlint', image: 'firmware.bin', allowBackup: true });
  assert.equal(c.keep, false);
  assert.equal(c.allowed, true);
  assert.equal(c.kind, 'unknown');
  assert.match(c.reason, /does not identify the firmware.*LinkWRT image/);
});

test('an image that can’t keep settings can’t, whatever its name', () => {
  const c = keepChoice({ running: 'MilkFlint', image: MILKFLINT, allowBackup: false });
  assert.equal(c.keep, false);
  assert.equal(c.allowed, false);
});

test('a router not on MilkFlint, or one not known yet, starts afresh', () => {
  assert.equal(keepChoice({ running: 'OpenWrt', image: MILKFLINT, allowBackup: true }).keep, false);
  assert.match(keepChoice({ running: 'OpenWrt', image: MILKFLINT, allowBackup: true }).reason, /runs OpenWrt/);
  const unknown = keepChoice({ running: undefined, image: MILKFLINT, allowBackup: true });
  assert.equal(unknown.keep, false);
  assert.match(unknown.reason, /Couldn’t read/);
});

test('erasing says Wi-Fi is off and a cable is needed, except on GL.iNet’s firmware', () => {
  assert.match(erasedText('milkflint'), /Wi-Fi off\. Only a device on a cable/);
  assert.match(erasedText('unknown'), /192\.168\.1\.1/);
  assert.doesNotMatch(erasedText('glinet'), /192\.168\.1\.1/);
});
