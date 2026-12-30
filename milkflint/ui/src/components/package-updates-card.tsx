import { tr } from '@/lib/i18n';
// Shared Updates card for packages that ship inside LinkWRT firmware
// images (AdGuard Home, banIP) until this tree has its own apk feed. Shows
// the installed version from ubus and points at GitHub releases — never a
// Check/Install against a missing or foreign feed.
import { ArrowUpCircleIcon, ExternalLinkIcon } from 'lucide-react';
import type { ReactElement } from 'react';
import { CardHeading, InfoRow } from '@/components/card-heading';
import { explain } from '@/components/explain';
import { Field } from '@/components/field';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ADDON } from '@/lib/product';
import { FIRMWARE_RELEASES, versionLabel } from '@/lib/apk-version';
import { href } from '@/lib/router';

const link = 'link font-medium underline-offset-4';

export function PackageUpdatesCard({
  title,
  packageLabel,
  apkName,
  version,
}: {
  /** Card title; default "Package updates" (banIP’s Protection tab already has list “Updates”). */
  title?: string;
  /** Human name in the tip copy, e.g. "AdGuard Home" or "banIP". */
  packageLabel: string;
  /** apk package name as in the database (adguardhome, banip). */
  apkName: string;
  /** Installed version from ubus status, when the package is present. */
  version: string | null | undefined;
}): ReactElement {
  const label = versionLabel(version);
  const known = version !== null && version !== undefined && version !== '';
  return (
    <Card>
      <CardHeading
        title={title ?? tr('Package updates')}
        description={tr('{0} updates ship inside LinkWRT firmware releases.', packageLabel)}
      />
      <CardContent className="flex flex-col gap-3">
        <Field
          id={`pkg-updates-${apkName}`}
          label={tr('Installed')}
          {...explain(`The version of ${apkName} on this router, as apk recorded it.`, [])}
        >
          <p className="text-sm font-medium tabular">{known ? label : tr('unknown')}</p>
        </Field>
        <div className="divide-y border-t">
          <InfoRow label={tr('Package')}>
            <span className="font-mono text-xs">{apkName}</span>
          </InfoRow>
          <InfoRow label={tr('How to update')}>{ADDON ? tr('Software & Packages') : tr('LinkWRT release image')}</InfoRow>
        </div>
        {!ADDON && (
          <p className="max-w-prose text-sm text-muted-foreground">
            Use Keep settings when you flash a newer build so {packageLabel} {tr('stays configured. The')}{' '}
            <a href={href('upgrade')} className={link}>
              {tr('Upgrade')}
            </a>{' '}
            {tr('page installs LinkWRT images from this router.')}
          </p>
        )}
        {!ADDON && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" asChild>
              <a href={FIRMWARE_RELEASES} target="_blank" rel="noreferrer">
                {tr('GitHub releases')} <ExternalLinkIcon />
              </a>
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={href('upgrade')}>
                <ArrowUpCircleIcon /> {tr('Upgrade firmware')}
              </a>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
