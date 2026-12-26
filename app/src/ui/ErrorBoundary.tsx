import { Component, type ComponentChildren, type ErrorInfo } from 'preact';

interface Props {
  children: ComponentChildren;
}

interface State {
  error: Error | null;
}

/**
 * 顶层兜底：任何渲染期异常都落到可操作的降级页，而不是白屏。
 * 不写日志到远端；错误只留在本会话内存里。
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
      <div class="page stack">
        <header class="page-head">
          <div>
            <div class="eyebrow">出错了</div>
            <h1 class="title">这个页面没能打开</h1>
          </div>
        </header>
        <section class="card stack">
          <p class="body" style="margin:0">
            已记录到本机控制台，不上传任何数据。可以先回到今日，或重开这个页面。
          </p>
          <p class="cap" style="margin:0;word-break:break-all">{String(error.message)}</p>
        </section>
        <button
          class="btn-primary"
          type="button"
          onClick={() => {
            this.setState({ error: null });
            window.location.hash = '#/today';
          }}
        >
          回到今日
        </button>
        <button class="btn-ghost" type="button" onClick={() => window.location.reload()}>
          重新加载
        </button>
      </div>
    );
  }
}
