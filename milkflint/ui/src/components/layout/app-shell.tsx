import { tr } from '@/lib/i18n';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { EyeIcon, MenuIcon, SearchIcon } from 'lucide-react';
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { usePoll } from '@/hooks/use-poll';
import { announce, useAnnounced } from '@/lib/announce';
import { getBoard } from '@/lib/api/system';
import type { Route } from '@/lib/router';
import { routerName } from '@/lib/router-name';
import { refreshDevice, useDevice } from '@/lib/device';
import { refreshRouterMode } from '@/lib/router-mode';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { resumeUndo } from '@/lib/undo';
import { cn } from '@/lib/utils';
import { UndoNotice } from '../undo-notice';
import { PasswordBar } from './password-bar';
import { Logo, Sidebar } from './sidebar';
import { useStickyOffset } from './sticky-offset';
import { TopBar } from './top-bar';
import { syncThemes } from '@/lib/theme';

function Announcer(): ReactElement {
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {useAnnounced()}
    </div>
  );
}

/**
 * The frame around every page. Where the menu sits is the theme's to say: a
 * rail at the side (left or right) or a bar along the top, on wide screens.
 * On a phone it's always a bar naming the page, with the menu in a drawer.
 */
export function AppShell({ route, title, children }: { route: Route; title: string; children: ReactNode }): ReactElement {
  const board = usePoll(getBoard, 60_000).data;
  // two routers next to each other are told apart by their tab
  useEffect(() => {
    if (board !== undefined) document.title = routerName(board);
  }, [board]);
  const lookOnly = useDevice()?.quirks.includes('look-only') === true;
  const [menuOpen, setMenuOpen] = useState(false);
  const phoneBar = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);
  // the drawer was opened to search, so its search box has the focus
  const toSearch = useRef(false);
  const openSearch = (): void => {
    toSearch.current = true;
    setMenuOpen(true);
  };
  // a new page is said, the first one is what the reader reads anyway
  const shown = useRef(title);
  useEffect(() => {
    if (shown.current === title) return;
    shown.current = title;
    announce(title);
  }, [title]);
  // the menu and its search box are away on a narrow window: the shortcut brings them (page-search.tsx has the rest)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return;
      if (phoneBar.current === null || phoneBar.current.getClientRects().length === 0) return;
      e.preventDefault();
      openSearch();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  useStickyOffset(phoneBar);
  const session = useSession();
  const { layout } = useTheme().theme;
  const password = session.status === 'authenticated' && route !== 'admin-password' ? session.adminPassword : 'set';
  const side = layout.shell === 'side';
  const right = side && layout.railSide === 'right';

  useEffect(() => {
    void refreshRouterMode();
    refreshDevice();
    // the theme every device shows, and the custom themes, from the router
    void syncThemes();
    // a change that waits for a page to reach the router
    void resumeUndo();
  }, []);

  return (
    <div
      className={cn(
        'min-h-dvh',
        side && 'lg:grid',
        side && (right ? 'lg:grid-cols-[minmax(0,1fr)_var(--mf-nav-width)]' : 'lg:grid-cols-[var(--mf-nav-width)_minmax(0,1fr)]'),
      )}
    >
      <button
        type="button"
        className="sr-only rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:px-4 focus:py-2"
        onClick={() => {
          main.current?.focus();
        }}
      >
        {tr('Skip to content')}
      </button>
      {side ? (
        <aside
          className={cn('sticky top-0 hidden h-dvh border-sidebar-border lg:block', right ? 'order-last border-l' : 'border-r')}
        >
          <Sidebar active={route} board={board} />
        </aside>
      ) : (
        <div className="hidden lg:block">
          <TopBar active={route} board={board} />
        </div>
      )}

      <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <header
          ref={phoneBar}
          data-slot="sidebar"
          className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-sidebar-border bg-sidebar px-2 text-sidebar-foreground lg:hidden"
        >
          <DialogPrimitive.Trigger
            className="flex size-11 cursor-pointer items-center justify-center rounded-lg hover:bg-sidebar-accent"
            aria-label={tr('Open menu')}
          >
            <MenuIcon className="size-5" />
          </DialogPrimitive.Trigger>
          <Logo className="size-6 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-base font-semibold">{title}</span>
          <button
            type="button"
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-sidebar-accent"
            aria-label={tr('Find a page')}
            onClick={openSearch}
          >
            <SearchIcon className="size-5" />
          </button>
        </header>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-scrim data-[state=open]:animate-[mf-fade-in_var(--mf-duration-base)_var(--mf-ease-standard)] lg:hidden" />
          <DialogPrimitive.Content
            onOpenAutoFocus={(e) => {
              if (!toSearch.current) return;
              toSearch.current = false;
              e.preventDefault();
              if (e.currentTarget instanceof HTMLElement)
                e.currentTarget.querySelector<HTMLInputElement>('input[type=search]')?.focus();
            }}
            className="fixed inset-y-0 left-0 z-50 w-80 max-w-[88vw] border-r border-sidebar-border shadow-lg outline-none data-[state=open]:animate-[mf-drawer-in_var(--mf-duration-slow)_var(--mf-ease-enter)] lg:hidden"
          >
            <DialogPrimitive.Title className="sr-only">{tr('Menu')}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">{tr('Pages of the router interface')}</DialogPrimitive.Description>
            <Sidebar
              active={route}
              board={board}
              onNavigate={() => {
                setMenuOpen(false);
              }}
            />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <main
        ref={main}
        tabIndex={-1}
        className="mx-auto w-full max-w-(--mf-content-max) px-4 pt-5 pb-24 outline-none sm:px-6 lg:px-(--mf-gutter) lg:pt-8"
      >
        {lookOnly && (
          <Alert variant="info" className="mb-6">
            <EyeIcon />
            <AlertTitle>{tr('Look only')}</AlertTitle>
            <AlertDescription>
              {tr('These pages show your router. It refuses every change, so nothing is saved.')}
            </AlertDescription>
          </Alert>
        )}
        {password !== 'set' && <PasswordBar password={password} />}
        {children}
      </main>
      <UndoNotice />
      <Announcer />
    </div>
  );
}
