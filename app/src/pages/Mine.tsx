const ITEMS = [
  { label: '档案与目标', todo: '待 M1' },
  { label: '自建食物与归档', todo: '待 M1' },
  { label: 'AI 识别设置', todo: '待 M2' },
  { label: '数据与备份', todo: '待 M3' },
  { label: '从 OpenNutriTracker 导入', todo: '待 M3' },
  { label: '关于与日志导出', todo: '待 M3' },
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

      <p class="cap">
        日记默认只存本机；开启拍照识别后，仅处理后的照片会发往你自己配置的 AI 服务。无遥测、无崩溃上报。
      </p>
    </div>
  );
}
