import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Capacitor } from '@capacitor/core';
import { currentRoute, onRouteChange, type RouteKey } from './router';
import { boot, state } from './state/app';
import { Dock } from './ui/Dock';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Today } from './pages/Today';
import { Diary } from './pages/Diary';
import { LogMeal } from './pages/LogMeal';
import { Analysis } from './pages/Analysis';
import { Mine } from './pages/Mine';
import { SelfCheck } from './pages/SelfCheck';
import { Privacy } from './pages/Privacy';

const VIEWS: Record<RouteKey, () => ComponentChildren> = {
  today: Today,
  diary: Diary,
  log: LogMeal,
  analysis: Analysis,
  mine: Mine,
  selfcheck: SelfCheck,
  privacy: Privacy,
};

export function App() {
  const [route, setRoute] = useState<RouteKey>(() => currentRoute().key);

  useEffect(() => onRouteChange((r) => setRoute(r.key)), []);

  useEffect(() => {
    void boot(async () => {
      const { openDeviceDb, openWebDb } = await import('./db/capDb');
      if (Capacitor.isNativePlatform()) {
        return openDeviceDb({ database: 'nutriledger', encrypted: false });
      }
      const opened = await openWebDb({ database: 'nutriledger', encrypted: false });
      // 仅开发构建暴露调试口；生产包（含 APK）不带
      if (import.meta.env.DEV) {
        (window as unknown as { __nutriDb?: unknown }).__nutriDb = opened.db;
      }
      return opened;
    });
  }, []);

  const View = VIEWS[route];
  return (
    <>
      <main>
        <ErrorBoundary>
          <View />
        </ErrorBoundary>
      </main>
      <Dock active={route} />
    </>
  );
}

export { state };
