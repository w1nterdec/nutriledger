import { pinyin } from 'pinyin-pro';

/** 自建食物的拼音别名：全拼与首字母（运行时生成，随食物一起入库） */
export interface PinyinAlias {
  alias: string;
  norm: string;
  kind: 'pinyin' | 'initials';
}

export function pinyinAliases(name: string): PinyinAlias[] {
  const trimmed = name.trim();
  if (!trimmed) return [];
  const full = pinyin(trimmed, { toneType: 'none', type: 'array' }).join('');
  const initials = pinyin(trimmed, { pattern: 'first', toneType: 'none', type: 'array' }).join('');
  const out: PinyinAlias[] = [];
  if (full) out.push({ alias: full, norm: full.toLowerCase(), kind: 'pinyin' });
  if (initials && initials !== full) out.push({ alias: initials, norm: initials.toLowerCase(), kind: 'initials' });
  return out;
}
