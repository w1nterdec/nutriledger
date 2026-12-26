export function LogMeal() {
  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">三路入口</div>
          <h1 class="title">记一餐</h1>
        </div>
        <div class="title-note">
          常吃最先
          <br />
          搜索兜底
        </div>
      </div>
      <div class="rule" />

      <div class="search-input">
        <input type="search" placeholder="搜食物名 / 拼音 / 别名" aria-label="搜食物" disabled />
      </div>

      <div class="sec">
        <h2>入口</h2>
        <span>三条路都离线可走</span>
      </div>
      <div class="entry-list">
        <div class="entry">
          <span class="list">常吃与最近</span>
          <span class="todo">待 M1</span>
        </div>
        <div class="entry">
          <span class="list">搜索记餐</span>
          <span class="todo">待 M1</span>
        </div>
        <div class="entry">
          <span class="list">复制昨天 / 复制一餐</span>
          <span class="todo">待 M1</span>
        </div>
        <div class="entry">
          <span class="list">拍照识别</span>
          <span class="todo">待 M2</span>
        </div>
      </div>

      <p class="note">
        红线：AI 只认菜名与克数区间，营养数字一律由本地库计算；未确认不入账。没有 key 或断网时，上面的手动路径必须完整可用。
      </p>
    </div>
  );
}
