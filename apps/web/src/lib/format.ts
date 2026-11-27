import { useMemo } from 'react';
import {
  DEFAULT_TIMEZONE,
  type Locale,
  type MessageKey,
  type PublicLocation,
  type WageUnit,
} from '@krishilink/shared';
import { useI18n } from '../i18n/I18nProvider';

/** Dates are ISO (YYYY-MM-DD) and shown in the Asia/Kolkata calendar. */
export function formatDate(isoDate: string | null | undefined, locale: Locale): string {
  if (!isoDate) return '';
  const instant = new Date(`${isoDate}T12:00:00+05:30`);
  return new Intl.DateTimeFormat(locale, {
    timeZone: DEFAULT_TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(instant);
}

export function formatLongDate(isoDate: string, locale: Locale): string {
  const instant = new Date(`${isoDate}T12:00:00+05:30`);
  return new Intl.DateTimeFormat(locale, {
    timeZone: DEFAULT_TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(instant);
}

export function formatDateRange(start: string | null, end: string | null, locale: Locale): string {
  if (!start) return '';
  if (!end || end === start) return formatDate(start, locale);
  return `${formatDate(start, locale)} - ${formatDate(end, locale)}`;
}

export function formatMoney(amount: number, locale: Locale): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

/** Every calendar date from start to end inclusive. */
export function datesBetween(start: string, end: string): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${start}T12:00:00Z`);
  const last = new Date(`${end}T12:00:00Z`);
  while (cursor <= last && dates.length < 400) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

const UNIT_KEYS: Record<WageUnit, MessageKey> = {
  PER_DAY: 'wage.perDay',
  PER_HOUR: 'wage.perHour',
  PER_TASK: 'wage.perTask',
};

/** Translated labels for taxonomy, status and place keys. */
export function useLabels() {
  const { t, locale } = useI18n();
  return useMemo(() => {
    const label = (prefix: string, value: string | null | undefined): string =>
      value ? t(`${prefix}.${value}` as MessageKey) : '';
    return {
      crop: (key: string | null | undefined) => label('crop', key),
      task: (key: string | null | undefined) => label('task', key),
      place: (key: string | null | undefined) => label('place', key),
      district: (key: string | null | undefined) => label('district', key),
      requestStatus: (key: string) => label('status.request', key),
      applicationStatus: (key: string) => label('status.application', key),
      bookingStatus: (key: string) => label('status.booking', key),
      assignmentStatus: (key: string) => label('status.assignment', key),
      role: (key: string) => label('role', key),
      userStatus: (key: string) => label('status.user', key),
      reportStatus: (key: string) => label('status.report', key),
      reportCategory: (key: string) => label('report.category', key),
      language: (key: string) => label('language', key),
      transport: (key: string) => label('transport', key),
      proficiency: (key: string) => label('proficiency', key),
      wage: (wage: { amount: number; unit: WageUnit } | null | undefined) =>
        wage ? `${formatMoney(wage.amount, locale)} ${t(UNIT_KEYS[wage.unit])}` : '',
      location: (location: PublicLocation | null | undefined) => {
        if (!location) return '';
        const parts = [
          location.village,
          location.place ? label('place', location.place) : null,
          label('district', location.district),
        ].filter(Boolean);
        return parts.join(', ');
      },
      date: (iso: string | null | undefined) => formatDate(iso, locale),
      dateRange: (start: string | null, end: string | null) => formatDateRange(start, end, locale),
      hours: (start: string | null, end: string | null) =>
        start && end ? `${start} - ${end}` : '',
    };
  }, [t, locale]);
}
