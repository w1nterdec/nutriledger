import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { currentRoute, onRouteChange, type RouteKey } from './router';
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

  const View = VIEWS[route];
  return (
    <>
      {/* 不用 key 强制重挂：草稿/篮子等页面状态不能因为切页丢掉 */}
      <main>
        <ErrorBoundary>
          <View />
        </ErrorBoundary>
      </main>
      <Dock active={route} />
    </>
  );
}
