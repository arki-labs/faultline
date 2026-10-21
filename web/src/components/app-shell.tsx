import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';

import { Button } from '@arki/ui/button';
import { cn } from '@arki/ui/cn';

import { site } from '~/config';
import { useXray } from './xray/xray-provider';
import { XrayRail } from './xray/xray-rail';

/**
 * Page chrome: a slim header, the page, and the X-ray rail docked on the right
 * when open. The rail is part of the layout (not an overlay) so the product
 * and its trace are read side by side.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const xray = useXray();

  return (
    <div className={cn('grid min-h-dvh grid-cols-1', xray.open && 'lg:grid-cols-[minmax(0,1fr)_420px]')}>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 border-b border-border/70 bg-background/85 backdrop-blur">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-6 px-6">
            <Link to="/" className="font-serif text-lg tracking-tight">
              {site.name}
              <span className="ml-2 font-sans text-xs tracking-wide text-muted-foreground uppercase">{site.brand}</span>
            </Link>
            <nav className="flex items-center gap-1 text-sm">
              <NavLink to="/shop">Shop</NavLink>
              <NavLink to="/studio">Studio</NavLink>
              <Button
                variant={xray.open ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={xray.open}
                onClick={() => {
                  xray.setOpen(!xray.open);
                }}
                className="gap-2"
              >
                <span
                  aria-hidden
                  className={cn(
                    'size-2 rounded-full',
                    xray.connected
                      ? 'bg-emerald-500 shadow-[0_0_0_3px] shadow-emerald-500/20'
                      : 'bg-muted-foreground/40',
                  )}
                />
                X-ray
                {xray.traces.length > 0 && (
                  <span className="rounded-full bg-foreground/10 px-1.5 font-mono text-[11px]">
                    {xray.traces.length}
                  </span>
                )}
              </Button>
            </nav>
          </div>
        </header>
        <main className="flex-1">{children}</main>
      </div>
      {xray.open && <XrayRail />}
    </div>
  );
}

function NavLink({ to, children }: { to: '/shop' | '/studio'; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
      activeProps={{ className: 'text-foreground' }}
    >
      {children}
    </Link>
  );
}
