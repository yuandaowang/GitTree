import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import {
  formatDateTime,
  formatFullDateTime,
  formatRelativeTime,
  formatShortDate,
} from './format';

beforeAll(async () => {
  await i18n.changeLanguage('en-US');
});

describe('formatRelativeTime', () => {
  it('describes a missing or invalid timestamp', () => {
    expect(formatRelativeTime(null)).toBe('No commits yet');
    expect(formatRelativeTime('not-a-date')).toBe('No commits yet');
    expect(formatRelativeTime(Number.NaN)).toBe('No commits yet');
    expect(formatRelativeTime(1e20)).toBe('No commits yet');
  });

  it('describes the current moment as just now for ISO strings and unix seconds', () => {
    expect(formatRelativeTime(new Date().toISOString())).toBe('just now');
    expect(formatRelativeTime(Math.floor(Date.now() / 1000))).toBe('just now');
  });

  it('describes an older timestamp as something other than now', () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const text = formatRelativeTime(twoDaysAgo);
    expect(text).not.toBe('just now');
    expect(text).not.toBe('No commits yet');
  });
});

describe('formatShortDate / formatDateTime / formatFullDateTime', () => {
  it('includes the calendar year for valid timestamps', () => {
    const ts = Date.UTC(2026, 0, 2, 12, 30, 0) / 1000;
    expect(formatShortDate(ts)).toContain('2026');
    expect(formatDateTime(ts)).toContain('2026');
    expect(formatFullDateTime(ts)).toContain('2026');
  });

  it('returns fallback instead of throwing RangeError on invalid dates', () => {
    expect(formatShortDate(Number.NaN)).toBe('No commit date');
    expect(formatShortDate(1e20)).toBe('No commit date');
    expect(formatDateTime('invalid-date')).toBe('No commit date');
    expect(formatDateTime(null)).toBe('No commit date');
    expect(formatFullDateTime(Number.POSITIVE_INFINITY)).toBe('No commit date');
  });
});
