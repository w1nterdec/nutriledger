import { Component, type ComponentChildren, type ErrorInfo } from 'preact';

interface Props {
  children: ComponentChildren;
}

interface State {
  error: Error | null;
}

/**
 * 顶层兜底：渲染期异常落到可操作的降级页，而不是白屏。
 * 不写远端日志；错误只留在本会话内存与控制台。
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static override getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // 只打本地控制台，不采集、不上报
    console.error('[nutriledger] 渲染异常', error, info);
  }

  override render(): ComponentChildren {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div class="page">
        <div class="title-row">
          <div>
            <div class="eyebrow">出错了</div>
            <h1 class="title">这个页面没能打开</h1>
          </div>
        </div>
        <div class="rule" />
        <p class="note">
          错误记在本机控制台，不上传任何数据。可以先回到今日，或重新加载。
        </p>
        <p class="cap" style="word-break:break-all;margin-top:var(--sp-3)">
          {String(error.message)}
        </p>
        <div style="margin-top:var(--sp-5);display:grid;gap:var(--sp-2)">
          <button
            class="btn"
            type="button"
            onClick={() => {
              this.setState({ error: null });
              window.location.hash = '#/today';
            }}
          >
            回到今日
          </button>
          <button class="btn ghost" type="button" onClick={() => window.location.reload()}>
            重新加载
          </button>
        </div>
      </div>
    );
  }
}
