import { tr } from '@/lib/i18n';
// Whether an upgrade keeps the settings, to start with. Upgrading from an
// earlier LinkWRT keeps them (the release notes say so); coming from or
// going to another firmware starts afresh. The router's check of the image
// (rpcd's validate_firmware_image, sysupgrade --test) says whether it fits
// and whether it can keep settings, not which firmware it is, so that is
// told from the file's name: LinkWRT's images are named
// linkwrt-<version>-<board>-…-sysupgrade.bin, and before 4.0.0 milkflint….
// Anything the name doesn't settle
// keeps nothing unless the user turns keeping on.
// No imports from the app, so the tests (ui/tests) load it as it is.

/** What our firmware calls itself: LinkWRT, and before 4.0.0 a name for each router. */
export const OURS = /^(?:linkwrt|milk(?:flint|beryl|brume))/i;

export type ImageKind = 'milkflint' | 'openwrt' | 'glinet' | 'unknown';

/** Which firmware an image is, from its file name. */
export function imageKind(name: string): ImageKind {
  const n = name.trim().toLowerCase();
  if (/linkwrt|milk(?:flint|beryl|brume)/.test(n)) return 'milkflint';
  // GL.iNet's own: openwrt-be14000-4.7.0-….bin, mt6000-4.8.0-….bin.
  // Stock OpenWrt names the model after the target (openwrt-25.12.0-mediatek-filogic-glinet_gl-be14000-…).
  if (/^(?:openwrt-)?(?:gl-)?(?:be|mt|axt?)\d{4,5}(?:be)?-\d+\.\d+/.test(n)) return 'glinet';
  if (n.startsWith('openwrt-')) return 'openwrt';
  return 'unknown';
}

export interface KeepChoice {
  /** what the switch starts at */
  keep: boolean;
  /** the image can keep settings at all */
  allowed: boolean;
  kind: ImageKind;
  /** why it starts where it does, one sentence */
  reason: string;
}

/**
 * Keeping settings, to start with, for an image of this name. `running` is
 * the firmware the router runs now (board's release.distribution, "LinkWRT", before 4.0.0 "MilkFlint4" and others),
 * undefined while it isn't known; `allowBackup` is the image check's
 * allow_backup.
 */
export function keepChoice({
  running,
  image,
  allowBackup,
  addon = false,
}: {
  running: string | undefined;
  image: string;
  allowBackup: boolean | undefined;
  /** LinkUI on someone's own OpenWrt: an image of OpenWrt is the ordinary upgrade. */
  addon?: boolean;
}): KeepChoice {
  const kind = imageKind(image);
  if (allowBackup === false)
    return { keep: false, allowed: false, kind, reason: tr('This image can’t keep the current settings.') };
  if (addon) {
    return kind === 'openwrt' && running === 'OpenWrt'
      ? {
          keep: true,
          allowed: true,
          kind,
          reason: tr('An OpenWrt image on OpenWrt keeps your settings. LinkUI comes back by itself when the router is online.'),
        }
      : {
          keep: false,
          allowed: true,
          kind,
          reason: tr('The file name doesn’t say that this is OpenWrt. Turn this on if you know that your settings fit.'),
        };
  }
  const fromLinkWRT = running !== undefined && OURS.test(running.trim());
  if (!fromLinkWRT) {
    return {
      keep: false,
      allowed: true,
      kind,
      reason:
        running === undefined
          ? tr('Couldn’t read the router’s current firmware, so settings are erased unless you turn this on.')
          : tr('The router runs {0} now, not LinkWRT. Start the new firmware with factory settings.', running),
    };
  }
  switch (kind) {
    case 'milkflint':
      return { keep: true, allowed: true, kind, reason: tr('Upgrading from LinkWRT to a LinkWRT image keeps your settings.') };
    case 'openwrt':
      return {
        keep: false,
        allowed: true,
        kind,
        reason: tr('LinkWRT’s settings may not suit stock OpenWrt, so it starts with factory settings.'),
      };
    case 'glinet':
      return {
        keep: false,
        allowed: true,
        kind,
        reason: tr('LinkWRT’s settings may not suit GL.iNet firmware, so it starts with factory settings.'),
      };
    case 'unknown':
      return {
        keep: false,
        allowed: true,
        kind,
        reason: tr('The file name doesn’t say which firmware this is. Turn this on if it’s a LinkWRT image.'),
      };
  }
}

/** What an upgrade that erases the settings leaves the router as. */
export function erasedText(kind: ImageKind): string {
  return kind === 'glinet'
    ? tr('The router comes back with GL.iNet’s own factory settings.')
    : tr(
        'The router comes back at http://192.168.1.1/ with no admin password and Wi-Fi off. Only a device on a cable can sign in.',
      );
}
