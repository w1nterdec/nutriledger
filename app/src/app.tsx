import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Capacitor } from '@capacitor/core';
import { currentRoute, navigate, onRouteChange, type RouteKey } from './router';
import { boot, getDb, installBundledSeed, state } from './state/app';
import { isOnboarded } from './db/repo';
import { Dock } from './ui/Dock';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Today } from './pages/Today';
import { Diary } from './pages/Diary';
import { LogMeal } from './pages/LogMeal';
import { Analysis } from './pages/Analysis';
import { Mine } from './pages/Mine';
import { SelfCheck } from './pages/SelfCheck';
import { Privacy } from './pages/Privacy';
import { Photo } from './pages/Photo';
import { AiSetup } from './pages/AiSetup';
import { Onboarding } from './pages/Onboarding';

const VIEWS: Record<RouteKey, () => ComponentChildren> = {
  today: Today,
  diary: Diary,
  log: LogMeal,
  analysis: Analysis,
  mine: Mine,
  selfcheck: SelfCheck,
  privacy: Privacy,
  photo: Photo,
  aisetup: AiSetup,
  onboarding: Onboarding,
};

export function App() {
  const [route, setRoute] = useState<RouteKey>(() => currentRoute().key);

  useEffect(() => onRouteChange((r) => setRoute(r.key)), []);

  // 首启灌种子：版本未变则内部直接跳过；没有种子文件时静默返回
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (let i = 0; i < 150 && !cancelled; i += 1) {
        if (state.get().status === 'ready') {
          await installBundledSeed();
          if (!(await isOnboarded(getDb())) && currentRoute().key === 'today') navigate('onboarding');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
