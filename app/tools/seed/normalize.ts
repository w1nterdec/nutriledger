/** 名称规范化：去掉空白与标点、全角转半角、统一小写，供搜索与去重 */
export function normName(name: string): string {
  return name
    .normalize('NFKC')
    .replace(/[\s\u3000]/g, '')
    .replace(/[·•\-—_,，。.、()（）[\]【】'""'']/g, '')
    .toLowerCase();
}

/** 稳定性：产物重跑必须字节一致，因此所有集合都要显式排序 */
export function stableSort<T>(list: readonly T[], key: (item: T) => string): T[] {
  return [...list].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}
