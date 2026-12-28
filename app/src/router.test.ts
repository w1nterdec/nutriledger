import { describe, expect, it } from 'vitest';
import { parseRoute } from './router';

describe('parseRoute（v1：只有主对话一个一级页）', () => {
  it('空 hash / 未知路径都落到主对话', () => {
    expect(parseRoute('')).toEqual({ key: 'chat', params: [] });
    expect(parseRoute('#')).toEqual({ key: 'chat', params: [] });
    expect(parseRoute('#/')).toEqual({ key: 'chat', params: [] });
    expect(parseRoute('#/nope/x')).toEqual({ key: 'chat', params: [] });
  });

  it('丢弃 query，参数不进路由', () => {
    expect(parseRoute('#/chat?tab=week')).toEqual({ key: 'chat', params: [] });
  });

  it('显式 chat 保留二级参数位', () => {
    expect(parseRoute('#/chat/2026-12-28')).toEqual({ key: 'chat', params: ['2026-12-28'] });
  });
});
