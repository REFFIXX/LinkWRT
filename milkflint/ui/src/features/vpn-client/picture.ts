// WireGuard client routes and kill switch behavior when the tunnel disconnects.
import type { Scene, SceneLink, SceneNode } from '@/components/live-picture/model';
import { type ClientData, type ClientForm, pickerLabel } from './model';

/** Devices with a name of their own in the picture; the rest share one place. */
const NAMED = 3;

type Data = Pick<ClientData, 'devices' | 'guestZones' | 'vlanZones'>;

interface Group {
  node: Omit<SceneNode, 'col'>;
  tunnel: boolean;
}

function groups(f: ClientForm, d: Data): Group[] {
  const out: Group[] = [];
  const inside = (who: boolean): boolean => f.enabled && who;
  const picked = f.who === 'only' || f.who === 'except' ? f.macs : [];
  const shown = picked.length > NAMED ? picked.slice(0, NAMED - 1) : picked;
  for (const mac of shown) {
    const device = d.devices.find((x) => x.mac === mac);
    out.push({
      node: { id: mac, icon: 'device', label: device === undefined ? mac : pickerLabel(device, d.devices) },
      tunnel: inside(f.who === 'only'),
    });
  }
  const more = picked.length - shown.length;
  if (more > 0)
    out.push({ node: { id: 'more', icon: 'device', label: `${String(more)} more devices` }, tunnel: inside(f.who === 'only') });
  out.push({
    node: { id: 'home', icon: 'home', label: picked.length === 0 ? 'Your devices' : 'All other devices' },
    tunnel: inside(f.who === 'all' || f.who === 'except'),
  });
  for (const g of d.guestZones)
    out.push({ node: { id: g.id, icon: 'users', label: g.label }, tunnel: inside(f.guests.includes(g.id)) });
  for (const v of d.vlanZones ?? [])
    if (f.vlans?.includes(v.id) === true) out.push({ node: { id: v.id, icon: 'users', label: v.label }, tunnel: inside(true) });
  return out;
}

export function vpnScene(f: ClientForm, d: Data, dropped: boolean): Scene {
  const all = groups(f, d);
  const tunnel = all.filter((g) => g.tunnel);
  const direct = all.filter((g) => !g.tunnel);
  const down = dropped && f.enabled;
  // without the kill switch they go straight out until the tunnel is back
  const spill = down && !f.killSwitch;
  const nodes: SceneNode[] = [
    ...all.map((g): SceneNode => ({
      ...g.node,
      col: 0,
      tone: g.tunnel ? (down ? (spill ? 'warning' : 'destructive') : 'success') : 'info',
    })),
    {
      id: 'vpn',
      col: 1,
      icon: 'vpn',
      label: 'VPN tunnel',
      sub: f.enabled ? (down ? 'unavailable' : f.endpointHost) : 'off',
      tone: f.enabled ? (down ? 'destructive' : 'success') : 'muted',
    },
    { id: 'direct', col: 1, icon: 'router', label: 'Direct connection', sub: 'WAN IP address', tone: 'info' },
    { id: 'internet', col: 2, icon: 'internet', label: 'Internet', tone: 'primary' },
  ];
  const links: SceneLink[] = all.map((g): SceneLink => {
    const to = g.tunnel && !spill ? 'vpn' : 'direct';
    return {
      id: `${g.node.id}>${to}`,
      from: g.node.id,
      to,
      tone: g.tunnel ? (spill ? 'warning' : 'success') : 'info',
      flow: 'calm',
      back: !(g.tunnel && down && !spill),
    };
  });
  if (tunnel.length > 0 && !spill)
    links.push({ id: 'vpn>internet', from: 'vpn', to: 'internet', tone: 'success', flow: 'calm', back: true, blocked: down });
  if (direct.length > 0 || spill)
    links.push({ id: 'direct>internet', from: 'direct', to: 'internet', tone: 'info', flow: 'calm', back: true });
  const names = (list: readonly Group[]): string =>
    new Intl.ListFormat('en').format(list.map((g) => (g.node.id === 'home' ? g.node.label.toLowerCase() : g.node.label)));
  const text = !f.enabled
    ? 'The VPN is off. All devices use the direct internet connection.'
    : tunnel.length === 0
      ? 'The VPN is enabled, but no devices are selected.'
      : down
        ? spill
          ? `VPN disconnected. With the kill switch off, traffic from ${names(tunnel)} uses the direct internet connection and exposes the WAN IP address.`
          : `VPN disconnected. The kill switch blocks internet access for ${names(tunnel)} until the tunnel reconnects.`
        : `Via VPN: ${names(tunnel)}.${direct.length > 0 ? ` Direct connection: ${names(direct)}.` : ''}`;
  return { nodes, links, text };
}
