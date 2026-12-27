import { useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { navigate, ROUTE_DEFS, type RouteKey } from '../router';

interface Props {
  active: RouteKey;
}

/** 导航图标取自设计稿 F1（20px，stroke 1.7） */
const ICONS: Record<string, JSX.Element> = {
  today: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
    </svg>
  ),
  diary: (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
    >
      <rect x="3.5" y="5" width="17" height="16" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  ),
  analysis: (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
    >
      <path d="M5 20V10M11 20V4M17 20v-8M3 20h18" />
    </svg>
  ),
  mine: (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
    >
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </svg>
  ),
};

export function Dock({ active }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const activeIndex = ROUTE_DEFS.findIndex((r) => r.key === active);
  const idx = activeIndex >= 0 ? activeIndex : 0;

  const close = (): void => setMenuOpen(false);

  const openMenu = (target: RouteKey): void => {
    close();
    navigate(target);
  };

  return (
    <>
      <div
        class={`plusmenu${menuOpen ? ' is-open' : ''}`}
        role="menu"
        aria-label="记一餐入口"
        // 关闭时既不响应点击也不进 Tab 顺序
        {...(menuOpen ? {} : { inert: true })}
      >
        <button class="main" type="button" role="menuitem" onClick={() => openMenu('log')}>
          常吃
        </button>
        <button type="button" role="menuitem" onClick={() => openMenu('log')}>
          拍照
        </button>
        <button type="button" role="menuitem" onClick={() => openMenu('log')}>
          搜索
        </button>
      </div>

      <nav class="dock" aria-label="主导航">
        {active === 'log' || idx < 0 ? null : (
          <span
            class="dock__pill"
            aria-hidden="true"
            style={{ left: `calc(${20 * idx}% + 10% - 26px)` }}
          />
        )}
        {ROUTE_DEFS.map((item) => {
          if (item.primary) {
            return (
              <button
                key={item.key}
                type="button"
                class={`dock__plus${menuOpen ? ' is-open' : ''}`}
                aria-label={item.label}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <span class="dock__plus-ic">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
                记一餐
              </button>
            );
          }
          const isActive = item.key === active;
          return (
            <button
              key={item.key}
              type="button"
              class={`dock__item${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                close();
                navigate(item.key);
              }}
            >
              {ICONS[item.key]}
              {item.label}
            </button>
          );
        })}
      </nav>
    </>
  );
}
