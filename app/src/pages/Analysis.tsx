export function Analysis() {
  return (
    <div class="page stack">
      <header class="page-head">
        <div>
          <div class="eyebrow">搭配与达标</div>
          <h1 class="title">分析</h1>
        </div>
      </header>

      <section class="card">
        <p class="meta" style="margin:0">
          7 天热量与宏量趋势、营养素达标率 <span class="todo">待 M3</span>
        </p>
        <p class="empty">记满几天后出趋势</p>
      </section>

      <p class="cap">未知营养素显示「—」，不按 0 计入达标率；覆盖不足只提示数据不足，不下结论。</p>
    </div>
  );
}
