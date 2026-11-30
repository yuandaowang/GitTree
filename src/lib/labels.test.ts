import { describe, expect, it } from 'vitest';
import { collapseLabelSpace, labelCatalog, labelColorClass } from './labels';

describe('labels', () => {
  it('collapses surrounding and repeated spaces', () => {
    expect(collapseLabelSpace('  work   in   progress ')).toBe('work in progress');
  });

  it('counts labels case-insensitively and sorts by count', () => {
    const catalog = labelCatalog([
      { labels: ['Work', 'home'] },
      { labels: ['work'] },
      { labels: [] },
    ]);
    expect(catalog).toEqual([
      { name: 'Work', count: 2 },
      { name: 'home', count: 1 },
    ]);
  });

  it('keeps the same color for the same label regardless of case', () => {
    expect(labelColorClass('Work')).toBe(labelColorClass('work'));
    expect(labelColorClass('Work').length).toBeGreaterThan(0);
  });
});
