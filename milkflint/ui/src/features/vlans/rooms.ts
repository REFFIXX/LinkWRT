// The networks as rooms: what is in each (Ethernet ports, Wi-Fi) and which doors are open.
import { isGuestSsid, type VlanDraft, type VlanState } from './model';
import { effectiveSsidOwner, effectiveUntaggedOwner, type PendingMap } from './pending';

export interface Thing {
  key: string;
  label: string;
  kind: 'port' | 'wifi';
  /** a cable is in, or the Wi-Fi is on */
  live: boolean;
}
export interface Room {
  id: string;
  label: string;
  vid: string | undefined;
  main: boolean;
  things: Thing[];
  internet: boolean;
  /** it can reach the other networks */
  others: boolean;
  router: boolean;
  /** an access point: the main router decides which doors are open, so none are shown */
  upstream: boolean;
}

export function roomsOf(state: VlanState, pending: PendingMap, draft?: VlanDraft): Room[] {
  const mainId = state.networks.find((n) => n.kind === 'main')?.id ?? 'lan';
  const owner = (id: string | undefined, mine: boolean): string | undefined =>
    draft === undefined ? id : mine ? draft.id : id === draft.id ? mainId : id;
  const inRoom = (id: string): Thing[] => {
    const tagged = draft?.id === id ? draft.taggedPorts : (state.networks.find((n) => n.id === id)?.taggedPorts ?? []);
    return [
      ...state.ports
        .filter((p) => !p.isWan)
        .flatMap((p): Thing[] => {
          const plain =
            owner(effectiveUntaggedOwner(p.device, state, pending), draft?.untaggedPorts.includes(p.device) === true) === id;
          if (!plain && !tagged.includes(p.device)) return [];
          return [
            {
              key: `port:${p.device}${plain ? '' : ':tagged'}`,
              label: plain ? p.label : `${p.label}, tagged`,
              kind: 'port',
              live: p.carrier,
            },
          ];
        }),
      ...state.ssids
        .filter((g) => {
          const now = effectiveSsidOwner(g.key, state, pending);
          return (isGuestSsid(g) ? now : owner(now, draft?.ssids.includes(g.key) === true)) === id;
        })
        .map((g): Thing => ({ key: `wifi:${g.key}`, label: g.ssid, kind: 'wifi', live: g.enabled })),
    ];
  };
  const rooms = state.networks.map((n): Room => {
    const d = draft?.id === n.id ? draft : undefined;
    const doors = d ?? n;
    return {
      id: n.id,
      label: doors.label,
      vid: d?.vid ?? (n.vid === null ? undefined : String(n.vid)),
      main: n.kind === 'main',
      things: inRoom(n.id),
      internet: doors.internetAccess,
      others: !doors.isolateFromLans,
      router: !doors.blockRouterAdmin,
      upstream: state.ap === true,
    };
  });
  if (draft?.isNew === true)
    rooms.push({
      id: draft.id,
      label: draft.label === '' ? 'New network' : draft.label,
      vid: draft.vid,
      main: false,
      things: inRoom(draft.id),
      internet: draft.internetAccess,
      others: !draft.isolateFromLans,
      router: !draft.blockRouterAdmin,
      upstream: state.ap === true,
    });
  return rooms;
}

/** The rooms that a save changes, and the one it is about. */
export function touched(now: readonly Room[], next: readonly Room[], id: string): Set<string> {
  const before = new Map(now.map((r) => [r.id, JSON.stringify(r)]));
  return new Set(next.filter((r) => r.id === id || before.get(r.id) !== JSON.stringify(r)).map((r) => r.id));
}

export type Marked = Thing & { change: 'same' | 'new' | 'gone' };

/** A room after a save, with what comes in and what leaves marked. */
export function marked(room: Room, before: Room | undefined): Marked[] {
  const had = new Set(before?.things.map((t) => t.key));
  const has = new Set(room.things.map((t) => t.key));
  return [
    ...room.things.map((t): Marked => ({ ...t, change: had.has(t.key) ? 'same' : 'new' })),
    ...(before?.things ?? []).filter((t) => !has.has(t.key)).map((t): Marked => ({ ...t, change: 'gone' })),
  ];
}

const list = (words: readonly string[]): string => new Intl.ListFormat('en').format(words);

export function roomsText(now: readonly Room[], next: readonly Room[], after: boolean): string {
  if (!after) {
    if (now.some((r) => r.upstream))
      return 'Each network has its own ports and Wi-Fi here. Your main router decides what each can reach.';
    const closed = now.filter((r) => !r.main && !r.others).map((r) => r.label);
    return closed.length > 0
      ? `Each network is a room of its own. ${list(closed)} can’t start connections to the others.`
      : 'Each network is a room of its own, with its own ports, Wi-Fi and addresses.';
  }
  const lines: string[] = [];
  for (const r of next) {
    const before = now.find((x) => x.id === r.id);
    const comes = marked(r, before)
      .filter((t) => t.change === 'new')
      .map((t) => t.label);
    if (before === undefined) lines.push(`${r.label} is new.`);
    if (comes.length > 0) lines.push(`${list(comes)} ${comes.length === 1 ? 'moves' : 'move'} to ${r.label}.`);
    if (before !== undefined && before.internet !== r.internet)
      lines.push(`${r.label} ${r.internet ? 'gets' : 'loses'} the internet.`);
    if (before !== undefined && before.others !== r.others)
      lines.push(`${r.label} ${r.others ? 'can reach the other networks' : 'can’t reach the other networks any more'}.`);
    if (before !== undefined && before.router !== r.router)
      lines.push(`${r.label} ${r.router ? 'can open the router’s settings' : 'can’t open the router’s settings any more'}.`);
  }
  return lines.length > 0 ? lines.join(' ') : 'The rooms stay as they are.';
}
