import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import type { XrayEnvelope } from '@faultline/backend/xray/types';

import type { XraySnapshot } from './client-store';
import { XrayClientStore } from './client-store';

type XrayContextValue = XraySnapshot & {
  readonly open: boolean;
  setOpen(open: boolean): void;
  clear(): Promise<void>;
};

const XrayContext = createContext<XrayContextValue | null>(null);

/**
 * "Rail open?" lives in localStorage so it survives reloads. Read through
 * `useSyncExternalStore`: the server snapshot is `true`, the client reads the
 * stored value, and React reconciles the two without a hydration error.
 */
const OPEN_KEY = 'faultline.xray.open';
const openListeners = new Set<() => void>();
/** Source of truth when storage is blocked (private mode): the rail must still close. */
let openInMemory = true;

const openPreference = {
  subscribe: (listener: () => void): (() => void) => {
    openListeners.add(listener);
    window.addEventListener('storage', listener);
    return () => {
      openListeners.delete(listener);
      window.removeEventListener('storage', listener);
    };
  },
  get: (): boolean => {
    try {
      const stored = window.localStorage.getItem(OPEN_KEY);
      if (stored !== null) return stored !== 'false';
    } catch {
      // Blocked storage: fall through to the in-memory value.
    }
    return openInMemory;
  },
  getServer: (): boolean => {
    return true;
  },
  set: (open: boolean): void => {
    openInMemory = open;
    try {
      window.localStorage.setItem(OPEN_KEY, String(open));
    } catch {
      // Private mode or blocked storage: the preference lasts for this page only.
    }
    for (const listener of openListeners) listener();
  },
};

/**
 * Owns the SSE connection to `/api/xray/stream` and the rail's open state.
 * Mounted once at the root; the shell and pages read it through `useXray()`.
 */
export function XrayProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => new XrayClientStore());
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const open = useSyncExternalStore(openPreference.subscribe, openPreference.get, openPreference.getServer);

  useEffect(() => {
    const source = new EventSource('/api/xray/stream');
    source.onopen = () => {
      store.setConnected(true);
    };
    source.onerror = () => {
      store.setConnected(false);
    };
    source.onmessage = event => {
      store.apply(JSON.parse(event.data as string) as XrayEnvelope);
    };
    return () => {
      source.close();
      store.setConnected(false);
    };
  }, [store]);

  const setOpen = useCallback((next: boolean) => {
    openPreference.set(next);
  }, []);

  const clear = useCallback(async () => {
    await fetch('/api/xray/clear', { method: 'POST' });
  }, []);

  const value = useMemo<XrayContextValue>(
    () => ({ ...snapshot, open, setOpen, clear }),
    [snapshot, open, setOpen, clear],
  );

  return <XrayContext.Provider value={value}>{children}</XrayContext.Provider>;
}

export function useXray(): XrayContextValue {
  const value = useContext(XrayContext);
  if (!value) throw new Error('useXray must be used inside <XrayProvider>');
  return value;
}
