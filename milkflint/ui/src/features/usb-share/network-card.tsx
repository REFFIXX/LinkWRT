import { tr } from '@/lib/i18n';
// Which networks can reach the shares. The page does not show it: its switches do
// nothing yet. It stays for a later switch that turns all sharing on or off.
import type { ReactElement } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';

const ZONES = [
  {
    id: 'lan',
    name: 'Home network',
    get text(): string {
      return tr('Computers, phones and TVs on your home network.');
    },
    on: true,
  },
  {
    id: 'smart',
    name: 'Smart home',
    get text(): string {
      return tr('Smart plugs, cameras and speakers.');
    },
    on: false,
  },
  {
    id: 'guest',
    name: 'Guest Wi-Fi',
    get text(): string {
      return tr('Visitors who use your guest Wi-Fi.');
    },
    on: false,
  },
  {
    id: 'office',
    name: 'Office',
    get text(): string {
      return tr('Your own separate network.');
    },
    on: false,
  },
];

export function NetworkCard(): ReactElement {
  return (
    <div className="@container">
      <Card aria-labelledby="usb-reach" className="p-4 @min-[653px]:p-5">
        <div>
          <h2 id="usb-reach" className="text-base font-medium">
            {tr('Who can reach the shares')}
          </h2>
          <p className="text-sm text-muted-foreground">{tr('This is for all shares on all disks.')}</p>
        </div>
        <ul>
          {ZONES.map((zone) => (
            <li key={zone.id} className="flex items-center justify-between gap-4 border-t py-3 text-sm">
              <div className="min-w-0">
                <label htmlFor={`usb-reach-${zone.id}`} className="font-bold">
                  {zone.name}
                </label>
                {!zone.on && (
                  <Badge variant="secondary" className="ml-2.5">
                    {tr('Coming soon')}
                  </Badge>
                )}
                <p className="text-xs text-muted-foreground">{zone.text}</p>
              </div>
              <Switch
                id={`usb-reach-${zone.id}`}
                checked={zone.on}
                disabled
                className="disabled:border-solid disabled:opacity-60 disabled:data-[state=checked]:border-primary disabled:data-[state=checked]:bg-primary [&>span]:opacity-100! [&>span]:shadow-none [&>span[data-state=unchecked]]:bg-input"
              />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
