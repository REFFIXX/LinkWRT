// A radio that can run on more than one band, one at a time, as many routers and most cards for a PC
// have: which bands it may be set to, and what else changes with the band.
import { type Section, str, bool } from '@/lib/api/uci';
import type { Device } from '@/lib/device';
import type { RegRule } from '@/lib/api/wireless';
import { radioChoices } from './radio-limits';
import { ifaceOnRadio, isMloIface } from '@/lib/wifi-iface';
import { cipherFits, inBand, modesFor, type RadioForm, usable, type RadioOptions } from './model';
import { passwordless, personalKey, sixGhzSecurity } from './security';

export interface BandAbility {
  band: string;
  /** The newest Wi-Fi it does there (7, 6, 5, 4; 0 for older). */
  generation: number;
  /** The widest channel there, MHz. */
  width: number;
}

export interface BandChoice {
  bands: BandAbility[];
  /** Every channel of the radio, on all its bands. */
  channels: RadioOptions['channels'];
  /** Why the band can't be changed now. */
  held: string | undefined;
  /** Another network on the radio that 6 GHz does not allow. */
  not6g: string | undefined;
}

const PREFIX: Record<string, number> = { EHT: 7, HE: 6, VHT: 5, HT: 4 };
const SHOWN = ['2g', '5g', '6g'];

/** The bands of this radio, from the router's description. One entry when it has no choice, or when that isn't sure. */
export function bandsOf(radio: Section, device: Pick<Device, 'radios'> | undefined, phy: string | undefined): BandAbility[] {
  const path = str(radio, 'path');
  const all = device?.radios ?? [];
  const here =
    path !== undefined && all.some((r) => r.path === path)
      ? all.filter((r) => r.path === path)
      : all.filter((r) => r.phy === phy);
  // three radios on one chip each have a number and a band of their own (MT7996)
  const number = str(radio, 'radio');
  const own =
    here.length === 1 && number === undefined ? here[0] : here.find((r) => r.radio !== null && String(r.radio) === number);
  return (own?.bands ?? []).filter((b) => SHOWN.includes(b.band));
}

/** What else is on the radio, and what of it stands in the way of another band. */
export function holds(radio: string, sections: readonly Section[], own: string | undefined): Pick<BandChoice, 'held' | 'not6g'> {
  const others = sections.filter(
    (s) => s['.type'] === 'wifi-iface' && s['.name'] !== own && !bool(s, 'disabled') && ifaceOnRadio(s, radio),
  );
  const held = others.some(isMloIface)
    ? 'The Multi-Link network uses this radio on this band. Remove it there first.'
    : others.some((s) => (str(s, 'mode') ?? 'ap') !== 'ap')
      ? 'A link to another router or mesh runs on this radio, and it needs this band.'
      : undefined;
  const old = others.find((s) => {
    const [mode, ...ciphers] = (str(s, 'encryption') ?? 'none').split('+');
    return !sixGhzSecurity(mode ?? 'none', ciphers.join('+'));
  });
  return { held, not6g: old === undefined ? undefined : (str(old, 'ssid') ?? old['.name']) };
}

/** What the radio offers on `band`: its channels there, and no mode or width it only has on another band. */
export function optionsOn(o: RadioOptions | undefined, band: string): RadioOptions | undefined {
  const can = o?.choice?.bands.find((b) => b.band === band);
  if (o?.choice === undefined || can === undefined) return o;
  return {
    ...o,
    channels: o.choice.channels.filter((c) => inBand(c.mhz, band)),
    htmodes: o.htmodes?.filter((h) => {
      const m = /^([A-Z]+?)(\d+)$/.exec(h);
      return m === null || ((PREFIX[m[1] ?? ''] ?? 0) <= can.generation && Number(m[2]) <= can.width);
    }),
  };
}

const USUAL_WIDTH: Record<string, number> = { '2g': 20, '5g': 80, '6g': 160 };

/** Preserve the name and password. Pick a mode and channel the target band supports. */
export function moveToBand(f: RadioForm, band: string, options: RadioOptions | undefined, rules?: readonly RegRule[]): RadioForm {
  const target = optionsOn(options, band);
  const modes = modesFor(band, target?.htmodes?.length === 0 ? undefined : target?.htmodes);
  const channels = target?.channels.filter((c) => inBand(c.mhz, band) && usable(c, rules)) ?? [];
  const preferred = channels.find((c) => c.channel === 37) ?? channels.find((c) => (c.channel - 5) % 16 === 0) ?? channels[0];
  const mode = modes.find((m) => m.prefix === f.modePrefix) ?? modes[0];
  const channel = band === '6g' ? String(preferred?.channel ?? 37) : 'auto';
  const widths = radioChoices({ ...f, band, channel, modePrefix: mode?.prefix ?? 'NOHT' }, target, rules).modeWidths;
  const usual = widths.filter((w) => Number(w) <= (USUAL_WIDTH[band] ?? 20));
  // Leave enterprise credentials to the RADIUS configuration. Validation
  // will flag any existing mode that cannot be used on the new band.
  const external = !passwordless(f.encryption) && !personalKey(f.encryption);
  let encryption = f.encryption;
  if (band === '6g' && !external) {
    if (passwordless(encryption)) encryption = 'owe';
    else if (!sixGhzSecurity(encryption, f.cipher)) encryption = 'sae';
  } else if (encryption === 'owe') {
    // Moving to a lower band must never silently remove encryption.
    encryption = 'sae-mixed';
  }
  return {
    ...f,
    band,
    modePrefix: mode?.prefix ?? 'NOHT',
    width: usual.at(-1) ?? widths[0] ?? '',
    requireMode: '',
    channel,
    txpower: '',
    encryption,
    cipher: external || cipherFits(f.cipher, encryption) ? f.cipher : '',
  };
}

/** The radio on the band it was saved with: what depends on the band is as it was, a new name or password stays. */
export function moveBack(f: RadioForm, saved: RadioForm): RadioForm {
  const { band, modePrefix, width, requireMode, channel, txpower, encryption, cipher } = saved;
  return { ...f, band, modePrefix, width, requireMode, channel, txpower, encryption, cipher };
}
