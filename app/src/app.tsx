import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { currentRoute, onRouteChange, type RouteKey } from './router';
import { Dock } from './ui/Dock';
import { Today } from './pages/Today';
import { Diary } from './pages/Diary';
import { LogMeal } from './pages/LogMeal';
import { Analysis } from './pages/Analysis';
import { Mine } from './pages/Mine';

const VIEWS: Record<RouteKey, () => ComponentChildren> = {
  today: Today,
  diary: Diary,
  log: LogMeal,
  analysis: Analysis,
  mine: Mine,
};

export function App() {
  const [route, setRoute] = useState<RouteKey>(currentRoute);

  useEffect(() => onRouteChange(setRoute), []);

  const View = VIEWS[route];
  return (
    <>
      <main key={route}>
        <View />
      </main>
      <Dock active={route} />
    </>
  );
}
