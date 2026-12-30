import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import * as api from '@/features/remote-access/api';
import type { ServerData } from '@/features/remote-access/model';
import { RemoteAccessPage } from '@/features/remote-access/page';
import * as wireguard from '@/lib/api/wireguard';

vi.mock('@/features/remote-access/api', { spy: true });
vi.mock('@/lib/api/wireguard', { spy: true });

const KEY = `${'a'.repeat(42)}A=`;

const server = (over: Partial<ServerData> = {}): ServerData => ({
  installed: true,
  amneziawg: true,
  exists: true,
  form: {
    enabled: true,
    address: '10.42.17.1',
    prefix: 24,
    extraAddresses: [],
    port: '51820',
    endpoint: '',
    dns: '',
    disguise: {},
    internet: true,
    lan: true,
    admin: false,
    between: false,
    privateKey: KEY,
    peers: [
      {
        section: 'wg_in_device1',
        name: 'Phone',
        ip: '10.42.17.2',
        otherIps: [],
        enabled: true,
        publicKey: KEY,
        privateKey: KEY,
        presharedKey: '',
        dns: '',
      },
    ],
  },
  publicKey: KEY,
  present: { network: [], firewall: [], milkflint: [] },
  wanZone: 'wan',
  lanZone: 'lan',
  lan: { ip: 0xc0a80101, prefix: 24 },
  homeDns: ['192.168.1.80'],
  taken: [],
  wan: { ipv4: '203.0.113.5', ipv6: undefined, gateway: undefined },
  dnsIntercept: true,
  portsInUse: [],
  forwards: [],
  ...over,
});

beforeEach(() => {
  vi.mocked(api.loadServer).mockResolvedValue(server());
  vi.mocked(wireguard.getWgStatus).mockResolvedValue({ installed: true, amneziawg: true, now: 0, interfaces: [] });
});
afterEach(async () => {
  await cleanup();
  vi.clearAllMocks();
});

test('the server page identifies incoming connections and keeps client permissions separate', async () => {
  const screen = await render(<RemoteAccessPage />);
  await expect.element(screen.getByRole('heading', { name: 'WireGuard Server', level: 1 })).toBeVisible();
  await expect.element(screen.getByRole('switch', { name: 'Enable WireGuard server' })).toBeChecked();
  await expect.element(screen.getByRole('switch', { name: 'LAN access' })).toBeChecked();
  await expect.element(screen.getByRole('switch', { name: 'Router administration' })).not.toBeChecked();
});

test('the config of a device has the DNS server of home', async () => {
  const screen = await render(<RemoteAccessPage />);
  await screen.getByRole('button', { name: 'Open Phone' }).click();
  await expect.element(screen.getByText(/DNS = 192\.168\.1\.80/)).toBeVisible();
  await expect.element(screen.getByText(/Jc = /)).not.toBeInTheDocument();
});

test('the DNS page’s catch is said, and a wrong server too', async () => {
  const screen = await render(<RemoteAccessPage />);
  await expect.element(screen.getByText(/DNS interception is enabled/)).toBeVisible();
  await screen.getByRole('textbox', { name: 'DNS server' }).fill('my server');
  await expect.element(screen.getByText('Enter one or more IP addresses, separated by commas.')).toBeVisible();
});

test('the disguise says which app, and has values that can be changed', async () => {
  const screen = await render(<RemoteAccessPage />);
  await screen.getByRole('switch', { name: 'Obfuscation (AmneziaWG)' }).click();
  await expect.element(screen.getByText(/standard WireGuard app cannot connect while obfuscation is enabled/)).toBeVisible();
  await screen.getByRole('button', { name: /More settings/ }).click();
  await expect.element(screen.getByLabelText('Jmax')).toHaveValue('70');
  await screen.getByLabelText('Jmax').fill('9000');
  await expect.element(screen.getByText('Jmax must be 1280 or less.').first()).toBeVisible();
});

test('without AmneziaWG there is no switch to turn', async () => {
  vi.mocked(api.loadServer).mockResolvedValue(server({ amneziawg: false }));
  const screen = await render(<RemoteAccessPage />);
  await expect.element(screen.getByRole('switch', { name: 'Obfuscation (AmneziaWG)' })).toBeDisabled();
});
