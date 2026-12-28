export type RouteKey = 'chat';

export const ROUTES: readonly RouteKey[] = ['chat'];

export interface Route {
  key: RouteKey;
  /** 路径剩余段 */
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

/** 一级页切换：replace，不压历史栈 */
export function navigate(key: RouteKey, params: readonly string[] = []): void {
  const next = `#/${[key, ...params].join('/')}`;
  if (window.location.hash === next) return;
  window.history.replaceState(null, '', next);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function currentRoute(): Route {
  return parseRoute(window.location.hash);
}
