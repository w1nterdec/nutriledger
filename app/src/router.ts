export type RouteKey = 'chat' | 'today' | 'diary' | 'log' | 'analysis' | 'mine' | 'selfcheck' | 'privacy' | 'photo' | 'aisetup' | 'onboarding';

export const ROUTES: readonly RouteKey[] = ['chat', 'today', 'diary', 'log', 'analysis', 'mine', 'selfcheck', 'privacy', 'photo', 'aisetup', 'onboarding'];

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

export interface Route {
  key: RouteKey;
  /** 路径剩余段，如 #/diary/2026-12-26 → ['2026-12-26'] */
  params: string[];
}

const DEFAULT_ROUTE: RouteKey = 'chat';

/** 纯函数：hash → 路由，供单测与首屏复用 */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '').split('?')[0] ?? '';
  const segs = path.split('/').map((s) => s.trim()).filter((s) => s.length > 0);
  const head = segs[0] ?? '';
  const key = (ROUTES as readonly string[]).includes(head) ? (head as RouteKey) : DEFAULT_ROUTE;
  return { key, params: key === head ? segs.slice(1) : [] };
}

export function currentRoute(): Route {
  return parseRoute(window.location.hash);
}

/** 一级页切换：replace，不压历史栈，避免返回键在 tab 间倒退 */
export function navigate(key: RouteKey, params: readonly string[] = []): void {
  const next = `#/${[key, ...params].join('/')}`;
  if (window.location.hash === next) return;
  window.history.replaceState(null, '', next);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** 二级页（子流）：push，返回键可退回一级页 */
export function push(key: RouteKey, params: readonly string[] = []): void {
  window.location.hash = `#/${[key, ...params].join('/')}`;
}

/** 订阅 hash 变化；返回取消订阅函数 */
export function onRouteChange(fn: (route: Route) => void): () => void {
  const handler = (): void => fn(currentRoute());
  window.addEventListener('hashchange', handler);
  return () => window.removeEventListener('hashchange', handler);
}
