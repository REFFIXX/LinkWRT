import 'virtual:milkflint-themes.css';
import '@/styles.css';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { Verdict } from '@/components/charts/find-place';
import { TooltipProvider } from '@/components/ui/tooltip';
import type * as Api from '@/features/wifi-uplink/api';
import { WifiUplinkCard } from '@/features/wifi-uplink/card';
import type { Section } from '@/lib/api/uci';
import type * as Wireless from '@/lib/api/wireless';
import type * as Ubus from '@/lib/ubus';
import { UnreachableError } from '@/lib/ubus';

interface Scan {
  state: string;
  seq: number;
  /** what it was asked to listen on */
  ifaces: string[];
  radios: unknown[];
  networks: unknown[];
}
const router = vi.hoisted(
  (): {
    data: unknown;
    login: Record<string, unknown>;
    asked: string[];
    /** the last search on the router (undefined: no answer), and what comes of the next ones: 'lost' never arrives */
    scan: Scan | undefined;
    next: (Partial<Scan> | 'busy' | 'radar-busy' | 'lost')[];
    /** the answer to a start does not arrive, but the search runs */
    mute: boolean;
    searches: unknown[];
    config: Record<string, Section[]>;
    staged: { method: string; config: string; section?: string; values?: Record<string, unknown> }[];
  } => ({
    data: undefined,
    login: {},
    asked: [],
    scan: undefined,
    next: [],
    mute: false,
    searches: [],
    config: {},
    staged: [],
  }),
);
const stations = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/wireless', async (importOriginal) => ({
  ...(await importOriginal<typeof Wireless>()),
  getStations: stations,
}));
vi.mock('@/lib/ubus', async (importOriginal) => ({
  ...(await importOriginal<typeof Ubus>()),
  exec: (object: string, method: string, params: { config: string }) => {
    if (object === 'uci' && ['set', 'add', 'delete'].includes(method)) router.staged.push({ method, ...params });
    return Promise.resolve();
  },
  call: (object: string, method: string, params: { config: string; ifaces: string[] }) => {
    if (object === 'milkflint.wifiscan') {
      if (method === 'results')
        return router.scan === undefined
          ? Promise.reject(new UnreachableError('fake'))
          : Promise.resolve({ now: 0, ...router.scan });
      const next = router.next.shift() ?? {};
      if (next === 'lost') return Promise.reject(new UnreachableError('fake'));
      if (typeof next === 'string') return Promise.resolve({ error: next });
      router.searches.push(params.ifaces);
      const seq = (router.scan?.seq ?? 0) + 1;
      router.scan = { state: 'done', ifaces: params.ifaces, radios: [], networks: [], ...next, seq };
      return router.mute ? Promise.reject(new UnreachableError('fake')) : Promise.resolve({ started: true });
    }
    if (object === 'uci' && method === 'get')
      return Promise.resolve({
        values: Object.fromEntries((router.config[params.config] ?? []).map((x, i) => [x['.name'], { ...x, '.index': i }])),
      });
    if (object === 'uci') return Promise.resolve({ changes: {} });
    if (object === 'file') return Promise.resolve({ code: 0 });
    if (object === 'milkflint.mwan3') return Promise.resolve({ installed: true, enabled: true, running: true });
    if (object !== 'milkflint.wifilogin') return Promise.reject(new Error(object));
    if (method !== 'status') router.asked.push(method);
    if (method === 'open') router.login = { ...router.login, open: 600 };
    if (method === 'close') router.login = { ...router.login, open: 0 };
    return Promise.resolve(router.login);
  },
}));
vi.mock('@/features/wifi-uplink/api', async (importOriginal) => ({
  ...(await importOriginal<typeof Api>()),
  loadUplink: () => Promise.resolve(router.data),
}));

const saved = {
  section: 'milk_uplink',
  network: 'wwan',
  radio: 'radio0',
  ssid: 'Phone',
  security: 'psk2',
  key: 'phone-password',
  failover: true,
  enabled: true,
};
const wwan = (up: boolean, address?: string): unknown => ({
  interface: 'wwan',
  up,
  proto: 'dhcp',
  'ipv4-address': address === undefined ? [] : [{ address, mask: 24 }],
});
const lan = { interface: 'lan', up: true, proto: 'static', 'ipv4-address': [{ address: '192.168.1.1', mask: 24 }] };
const base = {
  configs: { wireless: [], network: [], firewall: [], mwan3: [], milkflint: [] },
  saved,
  radios: [{ name: 'radio0', band: '2g', enabled: true }],
  interfaces: [lan, wwan(false)],
  link: undefined as unknown,
  service: { installed: true, enabled: true, running: true },
};

beforeEach(() => {
  router.data = base;
  router.login = { state: 'online', ssid: 'Phone', url: null, vpn: false, open: 0 };
  router.asked = [];
  router.scan = { state: 'none', seq: 7, ifaces: [], radios: [], networks: [] };
  router.mute = false;
  router.next = [];
  router.searches = [];
  router.config = {};
  router.staged = [];
});
afterEach(async () => {
  await cleanup();
});
const show = () =>
  render(
    <TooltipProvider>
      <WifiUplinkCard />
    </TooltipProvider>,
  );

test('away: it says so, also when the radio shows an address of its own', async () => {
  router.data = { ...base, link: { bssid: '42:00:00:00:00:00' } };
  const screen = await show();
  await expect.element(screen.getByText('Not joined')).toBeVisible();
  await expect.element(screen.getByText('Find a better place')).not.toBeInTheDocument();
  await expect.element(screen.getByText(/your own Wi-Fi goes on/)).toBeVisible();
});

test('a search reads only the joined radio, clears stale readings and stops', async () => {
  router.data = { ...base, ifname: 'sta0', link: { signal: -66 } };
  stations
    .mockReset()
    .mockResolvedValueOnce([{ mac: 'a', signal: -66 }])
    .mockRejectedValue(new Error('offline'));
  const screen = await show();
  await expect.element(screen.getByText('2.4 GHz')).toBeVisible();
  expect(stations).not.toHaveBeenCalled();
  await screen.getByRole('button', { name: 'Find a better place' }).click();
  await expect.element(screen.getByText('Good')).toBeVisible();
  expect(stations).toHaveBeenCalledWith('sta0', expect.any(AbortSignal));
  await expect.element(screen.getByText(/Can’t reach the router/), { timeout: 5000 }).toBeVisible();
  await expect.element(screen.getByText('Good')).not.toBeInTheDocument();
  await screen.getByRole('button', { name: 'Stop' }).click();
  const count = stations.mock.calls.length;
  await new Promise((done) => setTimeout(done, 1100));
  expect(stations).toHaveBeenCalledTimes(count);
});

test('a strong signal is good enough, also when another spot was better', async () => {
  const spot = { history: [], average: -52, best: -45, result: 'weaker' as const };
  const screen = await render(<Verdict place={spot} strong />);
  await expect.element(screen.getByText('Strong signal. You can stop here.')).toBeVisible();
  await screen.rerender(<Verdict place={spot} strong={false} />);
  await expect.element(screen.getByText(/Weaker here by 7 dB/)).toBeVisible();
});

test('a hidden tab pauses the search and an empty reply means lost Wi-Fi', async () => {
  router.data = { ...base, ifname: 'sta0', link: { signal: -66 } };
  stations.mockReset().mockResolvedValue([]);
  const screen = await show();
  await screen.getByRole('button', { name: 'Find a better place' }).click();
  await expect.element(screen.getByText(/Lost Wi-Fi/), { timeout: 5000 }).toBeVisible();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    document.dispatchEvent(new Event('visibilitychange'));
    const count = stations.mock.calls.length;
    await new Promise((done) => setTimeout(done, 1100));
    expect(stations).toHaveBeenCalledTimes(count);
  } finally {
    hidden.mockRestore();
  }
});

test('joined and without an address, then ready', async () => {
  router.data = { ...base, link: { bssid: '02:00:00:00:00:09', signal: -40 } };
  const first = await show();
  await expect.element(first.getByText('Waiting for an address')).toBeVisible();
  await cleanup();
  router.data = {
    ...base,
    interfaces: [lan, wwan(true, '10.77.0.50')],
    link: { bssid: '02:00:00:00:00:09', signal: -40 },
  };
  const second = await show();
  await expect.element(second.getByText('Ready')).toBeVisible();
  await expect.element(second.getByText(/10\.77\.0\.50/)).toBeVisible();
});

test('the same addresses on both sides are a warning', async () => {
  router.data = { ...base, interfaces: [lan, wwan(true, '192.168.1.77')], link: { signal: -40 } };
  const screen = await show();
  await expect.element(screen.getByText('Both networks use the same addresses')).toBeVisible();
});

test('a router without Wi-Fi has no card', async () => {
  router.data = { ...base, saved: undefined, radios: [] };
  const screen = await show();
  await new Promise((done) => setTimeout(done, 300));
  await expect.element(screen.getByText('Internet over Wi-Fi')).not.toBeInTheDocument();
});

test('a hotel that wants a login: one press, then its page', async () => {
  router.login = { state: 'login', ssid: 'Hotel', url: 'http://10.5.0.1/login', vpn: true, open: 0 };
  const screen = await show();
  await expect.element(screen.getByText('Hotel wants you to sign in first')).toBeVisible();
  await expect.element(screen.getByRole('link', { name: 'Send Through a VPN' })).toBeVisible();
  await screen.getByRole('button', { name: 'Sign in…' }).click();
  const page = screen.getByRole('link', { name: 'Open the sign-in page' });
  await expect.element(page).toHaveAttribute('href', 'http://10.5.0.1/login');
  await expect.element(screen.getByText(/10 minutes at most/)).toBeVisible();
  await screen.getByRole('button', { name: 'Stop' }).click();
  await expect.element(screen.getByRole('button', { name: 'Sign in…' })).toBeVisible();
  expect(router.asked).toEqual(['open', 'close']);
});

test('a network that lets everybody through says nothing about a login', async () => {
  const screen = await show();
  await expect.element(screen.getByText('Internet over Wi-Fi')).toBeVisible();
  await expect.element(screen.getByText(/sign in first/)).not.toBeInTheDocument();
});

const psk = { privacy: true, rsn: { ciphers: ['ccmp'], akm: ['psk'], mfp: null } };
const sae = { privacy: true, rsn: { ciphers: ['ccmp'], akm: ['sae'], mfp: 'required' } };
const network = (ssid: string, band: string, signal: number, security: unknown = psk): unknown => ({
  ssid,
  band,
  signal,
  security,
  channel: 1,
});
const ear = (band: string, error: string | null = null): unknown => ({ phy: 'phy0', ifname: 'ap', band, mhz: 2412, error });
const free = {
  ...base,
  saved: undefined,
  radios: [
    { name: 'radio0', band: '2g', enabled: true },
    { name: 'radio1', band: '5g', enabled: false },
  ],
};
const opened = async () => {
  await page.viewport(390, 844);
  if (router.data === base) router.data = free;
  const screen = await show();
  await screen.getByRole('button', { name: 'Join a network…' }).click();
  return screen;
};
const heardIn = { timeout: 8000 };

test('it searches by itself on every radio, also one that is off, and once', async () => {
  router.next = [{ radios: [ear('2g'), ear('5g')], networks: [network('Hotel', '2g', -50)] }];
  const screen = await opened();
  await expect.element(screen.getByRole('button', { name: 'Listening…' })).toBeDisabled();
  await expect.element(screen.getByRole('button', { name: /^Hotel/ }), heardIn).toBeVisible();
  await expect.element(screen.getByRole('button', { name: 'Look again' })).toBeEnabled();
  expect(router.searches).toEqual([['radio0', 'radio1']]);
});

test('a network that is joined already can be changed without a search', async () => {
  router.data = { ...free, saved };
  await page.viewport(390, 844);
  const screen = await show();
  await screen.getByRole('button', { name: 'Change…' }).click();
  await expect.element(screen.getByRole('button', { name: 'Look for networks' })).toBeEnabled();
  expect(router.searches).toEqual([]);
});

const both = ['radio0', 'radio1'];
const found = (ssid: string, ifaces: string[]): Scan => ({
  state: 'done',
  seq: (router.scan?.seq ?? 0) + 1,
  ifaces,
  radios: [ear('2g')],
  networks: [network(ssid, '2g', -50)],
});

test('a search that runs already on every radio is ours too', async () => {
  router.scan = { ...found('Hotel', both), state: 'running' };
  const screen = await opened();
  await new Promise((done) => setTimeout(done, 1700));
  router.scan = { ...router.scan, state: 'done' };
  await expect.element(screen.getByRole('button', { name: /^Hotel/ }), heardIn).toBeVisible();
  expect(router.searches).toEqual([]);
});

test('a search of Nearby Networks is not: it waits for its end, then searches', async () => {
  router.scan = { ...found('Theirs', ['ap']), state: 'running' };
  router.next = ['busy', { networks: [network('Hotel', '2g', -50)] }];
  const screen = await opened();
  await new Promise((done) => setTimeout(done, 1700));
  expect(router.searches).toEqual([]);
  router.scan = { ...router.scan, state: 'done' };
  await vi.waitFor(() => {
    expect(router.next).toHaveLength(1);
  }, 4000);
  // the one that was first
  router.scan = found('Theirs', ['ap']);
  await expect.element(screen.getByRole('button', { name: /^Hotel/ }), heardIn).toBeVisible();
  await expect.element(screen.getByRole('button', { name: /^Theirs/ })).not.toBeInTheDocument();
  expect(router.searches).toEqual([both]);
});

test('two dialogs share a result, and what was found before is not one', async () => {
  router.scan = found('Yesterday', both);
  router.next = [{ state: 'running' }];
  const screen = await opened();
  await vi.waitFor(() => {
    expect(router.searches).toHaveLength(1);
  });
  // the other dialog searched again after ours
  router.scan = found('Hotel', both);
  await expect.element(screen.getByRole('button', { name: /^Hotel/ }), heardIn).toBeVisible();
  await expect.element(screen.getByRole('button', { name: /^Yesterday/ })).not.toBeInTheDocument();
  expect(router.searches).toHaveLength(1);
});

test('a lost answer is no error: the search may run all the same', async () => {
  router.mute = true;
  router.next = [{ networks: [network('Hotel', '2g', -50)] }];
  const screen = await opened();
  await expect.element(screen.getByRole('button', { name: /^Hotel/ }), heardIn).toBeVisible();
  expect(router.searches).toHaveLength(1);
});

test('nothing arrives at first: an old result is not taken for ours', async () => {
  const old = found('Yesterday', both);
  router.scan = undefined;
  router.next = ['lost', { networks: [network('Hotel', '2g', -50)] }];
  const screen = await opened();
  await vi.waitFor(() => {
    expect(router.next).toHaveLength(1);
  });
  router.scan = old;
  await expect.element(screen.getByRole('button', { name: /^Hotel/ }), heardIn).toBeVisible();
  await expect.element(screen.getByRole('button', { name: /^Yesterday/ })).not.toBeInTheDocument();
});

test('a radar scan is said at once', async () => {
  router.next = ['radar-busy'];
  const screen = await opened();
  await expect.element(screen.getByText(/A 5 GHz radar scan is running/)).toBeVisible();
  await expect.element(screen.getByRole('button', { name: 'Look for networks' })).toBeEnabled();
});

test('it does not wait for ever when others keep searching', async () => {
  const now = Date.now.bind(Date);
  let later = 0;
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + later);
  try {
    router.next = [{ ifaces: ['ap'] }, { ifaces: ['ap'] }, { ifaces: ['ap'] }];
    const screen = await opened();
    for (const n of [1, 2]) {
      await vi.waitFor(() => {
        expect(router.searches).toHaveLength(n);
      }, 4000);
      later += 60_000;
    }
    await expect.element(screen.getByText(/took too long to listen/), { timeout: 4000 }).toBeVisible();
  } finally {
    clock.mockRestore();
  }
});

test('a dialog that was closed asks for no search', async () => {
  router.scan = { ...found('Theirs', ['ap']), state: 'running' };
  const screen = await opened();
  await screen.getByRole('button', { name: 'Cancel' }).click();
  router.scan = { ...router.scan, state: 'done' };
  await new Promise((done) => setTimeout(done, 2000));
  expect(router.searches).toEqual([]);
});

test.each([
  ['no access point running', '5 GHz: your own Wi-Fi is still starting. Try again in a minute.'],
  ['no answer in time', '5 GHz: not every network was heard. Look again.'],
  ['Object busy', '5 GHz: the radio is busy. Try again in a minute.'],
])('a band that could not listen (%s) says so, beside all that was heard', async (error, words) => {
  router.next = [
    { radios: [ear('2g'), ear('5g', error)], networks: [network('Hotel', '2g', -50), network('Garden', '5g', -60)] },
  ];
  const screen = await opened();
  await expect.element(screen.getByText(words), heardIn).toBeVisible();
  await expect.element(screen.getByRole('button', { name: /^Hotel/ })).toBeVisible();
  await expect.element(screen.getByRole('button', { name: /^Garden/ })).toBeVisible();
});

test('when no band could listen, it does not say that nothing is there', async () => {
  router.next = [{ radios: [ear('2g', 'no access point running'), ear('5g', 'Object busy')] }];
  const screen = await opened();
  await expect.element(screen.getByText(/2.4 GHz: your own Wi-Fi is still starting/), heardIn).toBeVisible();
  await expect.element(screen.getByText(/No other network was heard/)).not.toBeInTheDocument();
  expect(router.searches).toHaveLength(1);
});

const hotel = {
  radios: [ear('2g'), ear('5g')],
  networks: [network('Hotel', '2g', -45), network('Hotel', '5g', -66, sae), network('Garden', '2g', -70)],
};

test('a tap takes 5 GHz, and the other band has its own security', async () => {
  router.config = {
    wireless: [
      { '.type': 'wifi-device', '.name': 'radio0', band: '2g' },
      { '.type': 'wifi-device', '.name': 'radio1', band: '5g', disabled: '1' },
      { '.type': 'wifi-iface', '.name': 'home', device: 'radio1', mode: 'ap' },
    ],
    firewall: [{ '.type': 'zone', '.name': 'z1', name: 'wan', network: ['wan'] }],
  };
  router.data = { ...free, service: { installed: false, enabled: false, running: false } };
  router.next = [hotel];
  const screen = await opened();
  const row = screen.getByRole('button', { name: /^Hotel/ });
  await expect.element(row.getByText(/2.4 and 5 GHz/), heardIn).toBeVisible();
  await row.click();
  const band = screen.getByRole('combobox', { name: 'Band' });
  await expect.element(band).toHaveTextContent('5 GHz');
  await expect.element(screen.getByText('5 GHz is off')).toBeVisible();
  await expect.element(screen.getByText('Joining turns it on.')).toBeVisible();
  await screen.getByLabelText('Password of Hotel').fill('cookies and milk');
  await band.click();
  await screen.getByRole('option', { name: '2.4 GHz' }).click();
  await expect.element(screen.getByText('5 GHz is off')).not.toBeInTheDocument();
  await expect.element(row.getByText('WPA2')).toBeVisible();
  await screen.getByRole('button', { name: 'Join', exact: true }).click();
  await vi.waitFor(() => {
    expect(router.staged.find((c) => c.config === 'wireless')?.values).toMatchObject({
      device: 'radio0',
      ssid: 'Hotel',
      encryption: 'psk2',
      key: 'cookies and milk',
    });
  });
  expect(router.staged.filter((c) => c.config === 'wireless')).toHaveLength(1);
});

test('joining on a radio that is off turns it on, and not its own Wi-Fi', async () => {
  router.config = {
    wireless: [
      { '.type': 'wifi-device', '.name': 'radio1', band: '5g', disabled: '1' },
      { '.type': 'wifi-iface', '.name': 'home', device: 'radio1', mode: 'ap' },
    ],
    firewall: [{ '.type': 'zone', '.name': 'z1', name: 'wan', network: ['wan'] }],
  };
  router.data = {
    ...free,
    radios: free.radios.map((r) => ({ ...r, enabled: false })),
    service: { installed: false, enabled: false, running: false },
  };
  router.next = [hotel];
  const screen = await opened();
  await screen.getByRole('button', { name: /^Hotel/ }).click(heardIn);
  await screen.getByLabelText('Password of Hotel').fill('cookies and milk');
  await screen.getByRole('button', { name: 'Join', exact: true }).click();
  await vi.waitFor(() => {
    expect(router.staged.filter((c) => c.config === 'wireless').map((c) => [c.section, c.values?.['disabled']])).toEqual([
      [undefined, undefined],
      ['radio1', '0'],
      ['home', '1'],
    ]);
  });
});

test('the filter counts for a tap, and one band has nothing to choose', async () => {
  router.next = [hotel];
  const screen = await opened();
  await screen.getByRole('button', { name: /^Garden/ }).click(heardIn);
  await expect.element(screen.getByLabelText('Password of Garden')).toBeVisible();
  await expect.element(screen.getByRole('combobox', { name: 'Band' })).not.toBeInTheDocument();
  await screen.getByRole('button', { name: '2.4 GHz', exact: true }).click();
  await screen.getByRole('button', { name: /^Hotel/ }).click();
  await screen.getByRole('button', { name: 'All bands' }).click();
  await expect.element(screen.getByRole('combobox', { name: 'Band' })).toHaveTextContent('2.4 GHz');
});

test('a network that the filter hides cannot be joined, until it is there again', async () => {
  router.next = [hotel];
  const screen = await opened();
  await screen.getByRole('button', { name: /^Garden/ }).click(heardIn);
  await screen.getByLabelText('Password of Garden').fill('cookies and milk');
  const join = screen.getByRole('button', { name: 'Join', exact: true });
  await expect.element(join).toBeEnabled();
  await screen.getByRole('button', { name: '5 GHz', exact: true }).click();
  await expect.element(screen.getByRole('button', { name: /^Garden/ })).not.toBeInTheDocument();
  await expect.element(screen.getByLabelText('Password of Garden')).not.toBeInTheDocument();
  await expect.element(join).toBeDisabled();
  await screen.getByRole('button', { name: 'All bands' }).click();
  await expect.element(screen.getByLabelText('Password of Garden')).toHaveValue('cookies and milk');
});

test('a new search forgets a band where the network is not heard any more', async () => {
  router.next = [
    { ...hotel, networks: [...hotel.networks, network('Attic', '5g', -70)] },
    { networks: [network('Hotel', '2g', -45)] },
  ];
  const screen = await opened();
  const row = screen.getByRole('button', { name: /^Hotel/ });
  await row.click(heardIn);
  await expect.element(screen.getByLabelText('Password of Hotel')).toBeVisible();
  await screen.getByRole('button', { name: 'Look again' }).click();
  await expect.element(row.getByText('2.4 GHz · WPA2'), heardIn).toBeVisible();
  // it was chosen for 5 GHz, where it is gone
  await expect.element(screen.getByLabelText('Password of Hotel')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', { name: /^Garden/ })).toBeVisible();
  await expect.element(screen.getByRole('button', { name: /^Attic/ })).toBeVisible();
});

test('the filter ends when its band is not heard any more', async () => {
  router.next = [
    { networks: [network('Hotel', '2g', -45), network('Hotel', '5g', -60)] },
    { networks: [network('Hotel', '2g', -45)] },
  ];
  const screen = await opened();
  await screen.getByRole('button', { name: '5 GHz', exact: true }).click(heardIn);
  await screen.getByRole('button', { name: 'Look again' }).click();
  await expect.element(screen.getByText('2.4 GHz · WPA2'), heardIn).toBeVisible();
});

test('the chosen network says how it is on the band that will be joined', async () => {
  const owe = { privacy: true, rsn: { ciphers: [], akm: ['owe'], mfp: 'required' } };
  router.next = [{ networks: [network('Cafe', '2g', -50, { privacy: false }), network('Cafe', '5g', -60, owe)] }];
  const screen = await opened();
  const row = screen.getByRole('button', { name: /^Cafe/ });
  await row.click(heardIn);
  await expect.element(row.getByText('Open, encrypted (OWE)')).toBeVisible();
  const band = screen.getByRole('combobox', { name: 'Band' });
  await band.click();
  await screen.getByRole('option', { name: '2.4 GHz' }).click();
  await expect.element(row.getByText('Open', { exact: true })).toHaveClass('text-destructive');
  await band.click();
  await screen.getByRole('option', { name: '5 GHz' }).click();
  await expect.element(row.getByText('Open, encrypted (OWE)')).not.toHaveClass('text-destructive');
});

test('a network that is heard with another security has to be chosen again', async () => {
  const owe = { privacy: true, rsn: { ciphers: [], akm: ['owe'], mfp: 'required' } };
  router.next = [{ networks: [network('Cafe', '2g', -50, { privacy: false })] }, { networks: [network('Cafe', '2g', -45, owe)] }];
  const screen = await opened();
  const row = screen.getByRole('button', { name: /^Cafe/ });
  await row.click(heardIn);
  const join = screen.getByRole('button', { name: 'Join', exact: true });
  await expect.element(join).toBeEnabled();
  await screen.getByRole('button', { name: 'Look again' }).click();
  await expect.element(row.getByText('Open, encrypted (OWE)'), heardIn).toBeVisible();
  await expect.element(join).toBeDisabled();
});

test('a password is for one network, not for an open one of that name', async () => {
  router.next = [
    {
      radios: [ear('2g')],
      networks: [
        network('Cafe', '2g', -50),
        network('Cafe', '2g', -60, { privacy: false }),
        network('Airport', '2g', -70, { privacy: true, rsn: { ciphers: [], akm: ['owe'], mfp: 'required' } }),
      ],
    },
  ];
  const screen = await opened();
  const cafes = screen.getByRole('button', { name: /^Cafe/ });
  await cafes.first().click(heardIn);
  await screen.getByLabelText('Password of Cafe').fill('cookies and milk');
  await cafes.nth(1).click();
  await expect.element(cafes.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect.element(cafes.first()).toHaveAttribute('aria-pressed', 'false');
  await expect.element(screen.getByLabelText('Password of Cafe')).not.toBeInTheDocument();
  await cafes.first().click();
  await expect.element(screen.getByLabelText('Password of Cafe')).toHaveValue('');
  await expect.element(cafes.nth(1).getByText('Open')).toHaveClass('text-destructive');
  await expect.element(screen.getByRole('button', { name: /^Airport/ }).getByText(/OWE/)).not.toHaveClass('text-destructive');
});

test('a name that was typed during the search stays, and Join waits for the end', async () => {
  router.next = [{ ...hotel, state: 'running' }];
  const screen = await opened();
  await screen.getByRole('button', { name: 'Type its name' }).click();
  await screen.getByLabelText('Network name').fill('Hidden');
  await screen.getByRole('combobox', { name: 'Band' }).click();
  await screen.getByRole('option', { name: '5 GHz' }).click();
  await screen.getByLabelText('Password').fill('cookies and milk');
  const join = screen.getByRole('button', { name: 'Join', exact: true });
  await expect.element(join).toBeDisabled();
  router.scan = { ...found('Hotel', both), seq: 8 };
  await expect.element(join, heardIn).toBeEnabled();
  await expect.element(screen.getByLabelText('Network name')).toHaveValue('Hidden');
});
