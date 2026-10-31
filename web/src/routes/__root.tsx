import type { QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { createRootRouteWithContext, HeadContent, Outlet, ScriptOnce, Scripts } from '@tanstack/react-router';

import { Toaster } from '@arki/ui/sonner';
import { ThemeProvider } from '@arki/ui/theme';
import { THEME_STORAGE_KEY, themeDetectionFn } from '@arki/ui/theme/script';

import { AppShell } from '~/components/app-shell';
import { NotFound } from '~/components/route-error';
import { XrayProvider } from '~/components/xray/xray-provider';
import { site } from '~/config';
import appCss from '~/styles/global.css?url';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: 'utf8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: site.name },
      { name: 'description', content: site.description },
      { name: 'theme-color', content: '#faf7f2', media: '(prefers-color-scheme: light)' },
      { name: 'theme-color', content: '#1c1917', media: '(prefers-color-scheme: dark)' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  component: RootComponent,
  notFoundComponent: NotFound,
});

function RootComponent() {
  return (
    <RootDocument>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem enableColorScheme>
        <XrayProvider>
          <AppShell>
            <Outlet />
          </AppShell>
        </XrayProvider>
        <Toaster />
      </ThemeProvider>
    </RootDocument>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <ScriptOnce>{`(${themeDetectionFn.toString()})(${JSON.stringify(THEME_STORAGE_KEY)})`}</ScriptOnce>
      </head>
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
