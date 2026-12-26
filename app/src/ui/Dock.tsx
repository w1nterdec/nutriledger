import { navigate, ROUTE_DEFS, type RouteKey } from '../router';

interface Props {
  active: RouteKey;
}

export function Dock({ active }: Props) {
  return (
    <nav class="dock" aria-label="主导航">
      {ROUTE_DEFS.map((item) => {
        const isActive = item.key === active;
        if (item.primary) {
          return (
            <button
              key={item.key}
              type="button"
              class={`dock__primary${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigate(item.key)}
            >
              <span class="dock__plus" aria-hidden="true">
                +
              </span>
              <span class="dock__plus-label">{item.label}</span>
            </button>
          );
        }
        return (
          <button
            key={item.key}
            type="button"
            class={`dock__item${isActive ? ' is-active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => navigate(item.key)}
          >
            <span class="dock__dot" aria-hidden="true" />
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
