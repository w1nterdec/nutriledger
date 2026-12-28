import { useEffect } from 'preact/hooks';
import { useObservable } from './state/observable';
import { boot, installBundledSeed, state } from './state/app';
import { Chat } from './pages/Chat';
import { ErrorBoundary } from './ui/ErrorBoundary';

export function App() {
  const snapshot = useObservable(state);

  // 首启灌种子（版本未变则内部跳过）
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (let i = 0; i < 150 && !cancelled; i += 1) {
        if (state.get().status === 'ready') {
          await installBundledSeed();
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
      if ((await import('@capacitor/core')).Capacitor.isNativePlatform()) {
        return openDeviceDb({ database: 'nutriledger', encrypted: false });
      }
      const opened = await openWebDb({ database: 'nutriledger', encrypted: false });
      if (import.meta.env.DEV) {
        (window as unknown as { nutri?: unknown }).nutri = opened.db;
      }
      return opened;
    });
  }, []);

  // 数据库未就绪前不渲染：getDb() 会抛「数据库未就绪」，不能让首帧崩在 ErrorBoundary
  if (snapshot.status !== 'ready') {
    return <main class="boot" aria-busy="true" />;
  }

  return (
    <main>
      <ErrorBoundary>
        <Chat />
      </ErrorBoundary>
    </main>
  );
}

export { state };
