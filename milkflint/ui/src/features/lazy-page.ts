import { type ComponentType, lazy, type LazyExoticComponent } from 'react';

const RELOADED = 'milkflint.reloaded-for-update';

// A firmware update can remove a page's file while the tab is open.
// Reload once to get the current manifest. If that fails, let the user retry.
export function lazyPage<M>(load: () => Promise<M>, pick: (module: M) => ComponentType): LazyExoticComponent<ComponentType> {
  return lazy(async () => {
    let module: M;
    try {
      module = await load();
    } catch (err) {
      try {
        if (sessionStorage.getItem(RELOADED) === null) {
          sessionStorage.setItem(RELOADED, '1');
          window.location.reload();
          return await new Promise<never>(() => undefined);
        }
      } catch {
        // If we can't save the attempt, an automatic reload could loop.
      }
      throw new Error('Check the connection to the router and reload the page.', { cause: err });
    }
    try {
      sessionStorage.removeItem(RELOADED);
    } catch {
      // Storage is unavailable.
    }
    return { default: pick(module) };
  });
}
