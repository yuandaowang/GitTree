import i18n from '../i18n';

function toValidDate(input: number | string | null | undefined): Date | null {
  if (input === null || input === undefined || input === '') return null;
  const date = typeof input === 'number'
    ? Number.isFinite(input)
      ? new Date(input * 1000)
      : null
    : new Date(input);
  if (!date || Number.isNaN(date.getTime())) return null;
  return date;
}

export function formatRelativeTime(input: number | string | null | undefined): string {
  const date = toValidDate(input);
  if (!date) return i18n.t('common:time.noCommitsYet');

  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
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
  const date = toValidDate(timestampSec);
  if (!date) return i18n.t('common:time.noCommitDate');
  return new Intl.DateTimeFormat(i18n.language || 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatDateTime(input: number | string | null | undefined): string {
  const date = toValidDate(input);
  if (!date) return i18n.t('common:time.noCommitDate');
  return new Intl.DateTimeFormat(i18n.language || 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatFullDateTime(input: number | string | null | undefined): string {
  const date = toValidDate(input);
  if (!date) return i18n.t('common:time.noCommitDate');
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
