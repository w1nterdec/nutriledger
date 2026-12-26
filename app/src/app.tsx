import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Capacitor } from '@capacitor/core';
import { currentRoute, onRouteChange, type RouteKey } from './router';
import { boot, markUnsupported, state } from './state/app';
import { Dock } from './ui/Dock';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Today } from './pages/Today';
import { Diary } from './pages/Diary';
import { LogMeal } from './pages/LogMeal';
import { Analysis } from './pages/Analysis';
import { Mine } from './pages/Mine';
import { SelfCheck } from './pages/SelfCheck';

const VIEWS: Record<RouteKey, () => ComponentChildren> = {
  today: Today,
  diary: Diary,
  log: LogMeal,
  analysis: Analysis,
  mine: Mine,
  selfcheck: SelfCheck,
};

export function App() {
  const [route, setRoute] = useState<RouteKey>(() => currentRoute().key);

  useEffect(() => onRouteChange((r) => setRoute(r.key)), []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      markUnsupported('浏览器没有本地 SQLite');
      return;
    }
    void boot(async () => {
      const { openDeviceDb } = await import('./db/capDb');
      return openDeviceDb({ database: 'nutriledger', encrypted: false });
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
