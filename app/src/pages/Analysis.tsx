export function Analysis() {
  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">搭配与达标</div>
          <h1 class="title">分析</h1>
        </div>
      </div>
      <div class="rule" />

      <div class="sec">
        <h2>趋势</h2>
        <span>
          7 天热量与宏量 <span class="todo">待 M3</span>
        </span>
      </div>
      <p class="empty">记满几天后出趋势。</p>

      <p class="note">
        未知营养素显示「—」，不按 0 计入达标率；覆盖不足只说数据不足，不下结论，也不给医疗建议。
      </p>
    </div>
  );
}
