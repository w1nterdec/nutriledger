import { describe, expect, it } from 'vitest';
import { parseRoute } from './router';

describe('parseRoute', () => {
  it('空 hash 落到今日', () => {
    expect(parseRoute('')).toEqual({ key: 'today', params: [] });
    expect(parseRoute('#')).toEqual({ key: 'today', params: [] });
    expect(parseRoute('#/')).toEqual({ key: 'today', params: [] });
  });

  it('识别五个一级页', () => {
    for (const key of ['today', 'diary', 'log', 'analysis', 'mine'] as const) {
      expect(parseRoute(`#/${key}`).key).toBe(key);
    }
  });

  it('保留二级参数', () => {
    expect(parseRoute('#/diary/2026-12-26')).toEqual({
      key: 'diary',
      params: ['2026-12-26'],
    });
    expect(parseRoute('#/log/search')).toEqual({ key: 'log', params: ['search'] });
  });

  it('丢弃 query，未知路径回落到今日且不带参数', () => {
    expect(parseRoute('#/diary?tab=week')).toEqual({ key: 'diary', params: [] });
    expect(parseRoute('#/nope/x')).toEqual({ key: 'today', params: [] });
  });
});
