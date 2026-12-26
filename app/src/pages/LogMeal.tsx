export function LogMeal() {
  return (
    <div class="page stack">
      <header class="page-head">
        <div>
          <div class="eyebrow">三路入口</div>
          <h1 class="title">记一餐</h1>
        </div>
      </header>

      <section class="card stack">
        <input
          class="search"
          type="search"
          placeholder="搜食物名 / 拼音 / 别名"
          aria-label="搜食物"
          disabled
        />
        <div class="entry-list">
          <div class="entry">
            <span class="list">搜索记餐</span>
            <span class="todo">M1 T1.2</span>
          </div>
          <div class="entry">
            <span class="list">拍照识别</span>
            <span class="todo">M2 T2.3</span>
          </div>
          <div class="entry">
            <span class="list">复制昨天 / 复制一餐</span>
            <span class="todo">M1 T1.3</span>
          </div>
        </div>
      </section>

      <p class="cap">
        红线：AI 只认菜名与克数区间，营养数字一律由本地库计算；未确认不入账。
      </p>
    </div>
  );
}
