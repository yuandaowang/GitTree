import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { formatRelativeTime, formatShortDate } from './format';

beforeAll(async () => {
  await i18n.changeLanguage('en-US');
});

describe('formatRelativeTime', () => {
  it('describes a missing or invalid timestamp', () => {
    expect(formatRelativeTime(null)).toBe('No commits yet');
    expect(formatRelativeTime('not-a-date')).toBe('No commits yet');
  });

  it('describes the current moment as just now', () => {
    expect(formatRelativeTime(new Date().toISOString())).toBe('just now');
  });

  it('describes an older timestamp as something other than now', () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const text = formatRelativeTime(twoDaysAgo);
    expect(text).not.toBe('just now');
    expect(text).not.toBe('No commits yet');
  });
});

describe('formatShortDate', () => {
  it('includes the calendar year', () => {
    expect(formatShortDate(Date.UTC(2026, 0, 2) / 1000)).toContain('2026');
  });
});
