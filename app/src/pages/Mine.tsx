const ITEMS = [
  { label: '档案与目标', todo: 'M1 T1.6' },
  { label: '数据与备份', todo: 'M3 T3.4' },
  { label: 'AI 识别设置', todo: 'M2 T2.1' },
  { label: '关于与日志导出', todo: 'M3 T3.5' },
];

export function Mine() {
  return (
    <div class="page stack">
      <header class="page-head">
        <div>
          <div class="eyebrow">设置</div>
          <h1 class="title">我的</h1>
        </div>
      </header>

      <section class="card" style="padding:0">
        {ITEMS.map((item) => (
          <div class="entry" key={item.label}>
            <span class="list">{item.label}</span>
            <span class="todo">{item.todo}</span>
          </div>
        ))}
      </section>

      <p class="cap">数据只存本机，无遥测、无崩溃上报。</p>
    </div>
  );
}
