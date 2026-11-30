import i18n from '../i18n';

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return i18n.t('common:time.noCommitsYet');
  const timeMs = new Date(iso).getTime();
  if (Number.isNaN(timeMs)) return i18n.t('common:time.noCommitsYet');

  const diffSec = Math.round((timeMs - Date.now()) / 1000);
  const absSec = Math.abs(diffSec);

  if (absSec < 60) {
    return i18n.t('common:time.justNow');
  }

  const rtf = new Intl.RelativeTimeFormat(i18n.language || 'en-US', {
    numeric: 'auto',
    style: 'narrow',
  });

  if (absSec < 3600) {
    return rtf.format(Math.round(diffSec / 60), 'minute');
  }
  if (absSec < 86400) {
    return rtf.format(Math.round(diffSec / 3600), 'hour');
  }
  if (absSec < 2592000) {
    return rtf.format(Math.round(diffSec / 86400), 'day');
  }
  if (absSec < 31536000) {
    return rtf.format(Math.round(diffSec / 2592000), 'month');
  }
  return rtf.format(Math.round(diffSec / 31536000), 'year');
}

export function formatShortDate(timestampSec: number): string {
  return new Intl.DateTimeFormat(i18n.language || 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(timestampSec * 1000));
}

export function formatDateTime(input: number | string): string {
  const date = typeof input === 'number' ? new Date(input * 1000) : new Date(input);
  return new Intl.DateTimeFormat(i18n.language || 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatFullDateTime(input: number | string): string {
  const date = typeof input === 'number' ? new Date(input * 1000) : new Date(input);
  return new Intl.DateTimeFormat(i18n.language || 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}
