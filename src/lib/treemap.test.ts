import { describe, expect, it } from 'vitest';
import { computeSquarifiedTreemap } from './treemap';

describe('computeSquarifiedTreemap', () => {
  it('returns nothing for an empty list or a zero-sized box', () => {
    expect(computeSquarifiedTreemap([], 100, 100)).toEqual([]);
    expect(computeSquarifiedTreemap([{ id: 'a', value: 1, data: null }], 0, 100)).toEqual([]);
  });

  it('gives the larger value the larger rectangle and covers the box', () => {
    const rects = computeSquarifiedTreemap(
      [
        { id: 'large', value: 3, data: 'L' },
        { id: 'small', value: 1, data: 'S' },
      ],
      100,
      100
    );
    expect(rects.map((rect) => rect.id)).toEqual(['large', 'small']);
    const area = (id: string) => {
      const rect = rects.find((item) => item.id === id);
      return rect ? rect.width * rect.height : 0;
    };
    expect(area('large')).toBeGreaterThan(area('small'));
    const total = rects.reduce((sum, rect) => sum + rect.width * rect.height, 0);
    expect(total).toBeCloseTo(10000, 0);
  });
});
