export type RouteKey = 'today' | 'diary' | 'log' | 'analysis' | 'mine';

export const ROUTES: readonly RouteKey[] = ['today', 'diary', 'log', 'analysis', 'mine'];

export interface RouteDef {
  key: RouteKey;
  label: string;
  /** dock 中是否为主按钮（记一餐） */
  primary?: boolean;
}

export const ROUTE_DEFS: readonly RouteDef[] = [
  { key: 'today', label: '今日' },
  { key: 'diary', label: '日记' },
  { key: 'log', label: '记一餐', primary: true },
  { key: 'analysis', label: '分析' },
  { key: 'mine', label: '我的' },
];

const DEFAULT_ROUTE: RouteKey = 'today';

function parse(hash: string): RouteKey {
  const raw = hash.replace(/^#\/?/, '').split('?')[0] ?? '';
  const key = raw.trim();
  return (ROUTES as readonly string[]).includes(key) ? (key as RouteKey) : DEFAULT_ROUTE;
}

export function currentRoute(): RouteKey {
  return parse(window.location.hash);
}

export function navigate(key: RouteKey): void {
  const next = `#/${key}`;
  if (window.location.hash !== next) {
    window.location.hash = next;
  }
}

/** 订阅 hash 变化；返回取消订阅函数 */
export function onRouteChange(fn: (key: RouteKey) => void): () => void {
  const handler = (): void => fn(currentRoute());
  window.addEventListener('hashchange', handler);
  return () => window.removeEventListener('hashchange', handler);
}
