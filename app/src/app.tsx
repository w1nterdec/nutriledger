import { useEffect, useState } from 'preact/hooks';
import { useObservable } from './state/observable';
import type { ComponentChildren } from 'preact';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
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
import { Chat } from './pages/Chat';

const VIEWS: Record<RouteKey, () => ComponentChildren> = {
  chat: Chat,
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
  const snapshot = useObservable(state);
  const [route, setRoute] = useState<RouteKey>(() => currentRoute().key);

  useEffect(() => onRouteChange((r) => setRoute(r.key)), []);

  // 返回键：二级页退回一级页；一级页退回今日；今日上交给系统退出
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    const sub = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      const route = currentRoute();
      if (route.params.length > 0 || canGoBack) {
        window.history.back();
        return;
      }
      if (route.key !== 'chat' && route.key !== 'today') {
        navigate('chat');
        return;
      }
      // 一级页：交还给系统退出（注册监听会顶掉默认行为，所以要显式退）
      void CapacitorApp.exitApp();
    });
    return () => {
      void sub.then((handle) => handle.remove());
    };
  }, []);

  // 首启灌种子：版本未变则内部直接跳过；没有种子文件时静默返回
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (let i = 0; i < 150 && !cancelled; i += 1) {
        if (state.get().status === 'ready') {
          await installBundledSeed();
          if (!(await isOnboarded(getDb())) && currentRoute().key === 'chat') navigate('onboarding');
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

  // 数据库未就绪前不渲染任何视图：getDb() 会抛「数据库未就绪」，不能让首帧崩在 ErrorBoundary
  if (snapshot.status !== 'ready') {
    return <main class="boot" aria-busy="true" />;
  }

  const View = VIEWS[route];
  return (
    <>
      <main>
        <ErrorBoundary>
          <View />
        </ErrorBoundary>
      </main>
      {route !== 'chat' ? <Dock active={route} /> : null}
    </>
  );
}

export { state };
