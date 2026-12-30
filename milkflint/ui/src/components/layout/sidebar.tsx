import { tr } from '@/lib/i18n';
import { ChevronDownIcon, LoaderCircleIcon, LogOutIcon, RefreshCwIcon } from 'lucide-react';
import { type ComponentProps, type ReactElement, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { menuBands, menuFor, type MenuGroup } from '@/features';
import type { Feature, GroupId } from '@/features/types';
import { reboot, type Board, firmwareName } from '@/lib/api/system';
import { routerName } from '@/lib/router-name';
import { href, type Route } from '@/lib/router';
import { useDevice } from '@/lib/device';
import { useRouterMode } from '@/lib/router-mode';
import { ADDON } from '@/lib/product';
import { logout } from '@/lib/session';
import { cn, errorMessage } from '@/lib/utils';
import { PageSearch } from './page-search';
import { ThemeToggle } from './theme-toggle';
import { useDecorativeIcons } from '@/lib/presentation';

/** The logo, as in milkflint/logo.svg: a green and a cyan link of a chain, with a packet between them. */
const GREEN = { x: -58, y: -22, width: 76, height: 44, rx: 22 };
const CYAN = { x: -18, y: -22, width: 76, height: 44, rx: 22 };

export function Logo({ className, ...props }: ComponentProps<'svg'>): ReactElement {
  const id = useId();
  const area = { x: -80, y: -80, width: 160, height: 160 };
  return (
    <svg viewBox="-64 -64 128 128" aria-hidden="true" className={cn('size-8', className)} {...props}>
      {/* each link goes over the other one once, with a small gap beside it */}
      <mask id={`${id}g`} maskUnits="userSpaceOnUse" {...area}>
        <rect {...area} fill="white" />
        <svg x="-80" y="0" width="160" height="80" viewBox="-80 0 160 80">
          <rect {...CYAN} fill="none" stroke="black" strokeWidth="21" />
        </svg>
      </mask>
      <mask id={`${id}c`} maskUnits="userSpaceOnUse" {...area}>
        <rect {...area} fill="white" />
        <svg x="-80" y="-80" width="160" height="80" viewBox="-80 -80 160 80">
          <rect {...GREEN} fill="none" stroke="black" strokeWidth="21" />
        </svg>
      </mask>
      <g transform="rotate(-42)" fill="none" strokeWidth="13">
        <g mask={`url(#${id}g)`}>
          <rect {...GREEN} className="stroke-brand-green" />
        </g>
        <g mask={`url(#${id}c)`}>
          <rect {...CYAN} className="stroke-brand-cyan" />
        </g>
      </g>
      <circle r="7.5" className="fill-destructive" />
    </svg>
  );
}

/** The name: LinkWRT is the firmware, LinkUI the same pages on a firmware of someone else. */
export function Wordmark({ className }: { className?: string }): ReactElement {
  return (
    <span className={cn('leading-none font-bold tracking-[-0.042em]', className)}>
      Link<span className="text-primary">{ADDON ? 'UI' : 'WRT'}</span>
    </span>
  );
}

/** The product's name and the router's, as the rail and the top bar show them. */
export function Brand({ board }: { board: Board | undefined }): ReactElement {
  return (
    <a href={href('dashboard')} className="flex min-w-0 items-center gap-3 rounded-lg">
      <Logo className="size-8 shrink-0" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <Wordmark className="text-sm" />
        <span className="block truncate text-xs text-sidebar-muted-foreground">{routerName(board)}</span>
      </span>
    </a>
  );
}

const itemClass =
  'flex h-9 shrink-0 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-sm font-medium text-sidebar-foreground transition-colors duration-fast hover:bg-sidebar-accent hover:text-sidebar-accent-foreground';

export function NavLink({
  feature,
  active,
  nested = false,
  onNavigate,
}: {
  feature: Feature;
  active: boolean;
  nested?: boolean;
  onNavigate: (() => void) | undefined;
}): ReactElement {
  const Icon = feature.icon;
  const icons = useDecorativeIcons();
  return (
    <a
      href={href(feature.id)}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        itemClass,
        nested && 'h-8 pl-9 font-normal',
        active &&
          'bg-sidebar-primary font-semibold text-sidebar-primary-foreground hover:bg-sidebar-primary hover:text-sidebar-primary-foreground',
      )}
    >
      {!nested && icons && (
        <Icon className={cn('size-4 text-sidebar-muted-foreground', active && 'text-sidebar-primary-foreground')} />
      )}
      <span className="truncate">{feature.title}</span>
    </a>
  );
}

/**
 * Which group is open: one at a time, so the rail fits a laptop screen. The
 * current page's group starts open; opening another closes it.
 */
function useOpenGroup(activeGroup: GroupId | undefined): [(id: GroupId) => boolean, (id: GroupId) => void] {
  const [open, setOpen] = useState<GroupId | undefined>(activeGroup);
  const [seen, setSeen] = useState(activeGroup);
  // a page in another group: that group opens
  if (seen !== activeGroup) {
    setSeen(activeGroup);
    setOpen(activeGroup);
  }
  return [
    (id) => open === id,
    (id) => {
      setOpen((o) => (o === id ? undefined : id));
    },
  ];
}

/** True while the element has more below than it shows, so the rail can say so. */
function useMoreBelow(): [(el: HTMLElement | null) => void, boolean] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (el === null) return;
    const check = (): void => {
      setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    };
    check();
    el.addEventListener('scroll', check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    return () => {
      el.removeEventListener('scroll', check);
      ro.disconnect();
    };
  }, [el]);
  return [setEl, more];
}

function GroupSection({
  group,
  active,
  expanded,
  onToggle,
  onNavigate,
}: {
  group: MenuGroup;
  active: Route;
  expanded: boolean;
  onToggle: () => void;
  onNavigate: (() => void) | undefined;
}): ReactElement {
  const Icon = group.icon;
  const icons = useDecorativeIcons();
  const panel = useId();
  const current = group.features.some((f) => f.id === active);
  return (
    <div className="shrink-0">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panel}
        onClick={onToggle}
        className={cn(itemClass, 'w-full', current && 'text-sidebar-accent-foreground')}
      >
        {icons && <Icon className="size-4 text-sidebar-muted-foreground" />}
        <span className="flex-1 text-left">{group.title}</span>
        <ChevronDownIcon
          className={cn('size-4 text-sidebar-muted-foreground transition-transform duration-fast', expanded && 'rotate-180')}
        />
      </button>
      <div id={panel} hidden={!expanded} className="mt-0.5 flex flex-col gap-0.5 pb-1">
        {group.features.map((f) => (
          <NavLink key={f.id} feature={f} active={active === f.id} nested onNavigate={onNavigate} />
        ))}
      </div>
    </div>
  );
}

/** The menu as a rail: the product, a search, the pages in three bands, and the footer. */
export function Sidebar({
  active,
  board,
  onNavigate,
}: {
  active: Route;
  board: Board | undefined;
  onNavigate?: () => void;
}): ReactElement {
  const bands = menuBands(menuFor(useRouterMode(), useDevice()));
  const activeGroup = bands
    .flatMap((b) => b.entries)
    .find((e) => e.kind === 'group' && e.group.features.some((f) => f.id === active));
  const [isOpen, toggle] = useOpenGroup(activeGroup?.kind === 'group' ? activeGroup.group.id : undefined);
  const [navRef, moreBelow] = useMoreBelow();

  return (
    <div data-slot="sidebar" className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex flex-col gap-4 px-3 pt-4 pb-3">
        <div className="px-1.5">
          <Brand board={board} />
        </div>
        <PageSearch {...(onNavigate !== undefined ? { onNavigate } : {})} />
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <nav ref={navRef} aria-label={tr('Main')} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
          {bands.map(({ band, entries }, i) => (
            <div key={band} className={cn('flex flex-col gap-0.5', i > 0 && 'mt-3 border-t border-sidebar-border pt-3')}>
              {entries.map((entry) =>
                entry.kind === 'page' ? (
                  <NavLink
                    key={entry.feature.id}
                    feature={entry.feature}
                    active={active === entry.feature.id}
                    onNavigate={onNavigate}
                  />
                ) : (
                  <GroupSection
                    key={entry.group.id}
                    group={entry.group}
                    active={active}
                    expanded={isOpen(entry.group.id)}
                    onToggle={() => {
                      toggle(entry.group.id);
                    }}
                    onNavigate={onNavigate}
                  />
                ),
              )}
            </div>
          ))}
        </nav>
        {/* more of the menu below: a fade and a hairline say so */}
        {moreBelow && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-linear-to-t from-sidebar to-transparent"
          />
        )}
      </div>

      <div
        className={cn(
          'flex flex-col gap-2 border-t px-3 pt-2.5 pb-3',
          moreBelow ? 'border-sidebar-ring/40' : 'border-sidebar-border',
        )}
      >
        <div className="flex items-center gap-1">
          <RebootButton className={cn(itemClass, 'px-2.5')} />
          <button
            type="button"
            onClick={() => void logout()}
            aria-label={tr('Sign out')}
            title={tr('Sign out')}
            className={cn(itemClass, 'px-2.5')}
          >
            <LogOutIcon className="size-4 text-sidebar-muted-foreground" />
          </button>
        </div>
        <ThemeToggle />
        <p className="px-1 text-xs text-sidebar-muted-foreground">{firmwareName(board?.release) ?? 'LinkWRT'}</p>
      </div>
    </div>
  );
}

function RebootButton({ className }: { className: string }): ReactElement {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const confirmReboot = async (): Promise<void> => {
    setBusy(true);
    setErr(undefined);
    try {
      await reboot();
      setOpen(false);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setErr(undefined);
          setOpen(true);
        }}
        aria-label={tr('Restart router')}
        title={tr('Restart router')}
        className={className}
      >
        <RefreshCwIcon className="size-4 text-sidebar-muted-foreground" />
      </button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr('Restart the router?')}</DialogTitle>
            <DialogDescription>{tr('Internet and Wi-Fi drop for about a minute while LinkWRT restarts.')}</DialogDescription>
          </DialogHeader>
          {err !== undefined && (
            <p role="alert" className="text-sm text-destructive">
              {err}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setOpen(false);
              }}
            >
              {tr('Cancel')}
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                void confirmReboot();
              }}
            >
              {busy && <LoaderCircleIcon className="animate-spin" />}
              {busy ? tr('Restarting…') : tr('Restart')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
