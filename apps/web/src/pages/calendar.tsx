import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toLocalDate, type BookingDto, type RequestListDto } from '@krishilink/shared';
import { useGet } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { CheckboxField } from '../components/form';
import { EmptyState, ErrorState, Loading, PageHeader, StatusBadge } from '../components/ui';
import { useI18n } from '../i18n/I18nProvider';
import { describeError } from '../lib/errors';
import { datesBetween, formatLongDate, useLabels } from '../lib/format';

interface CalendarEntry {
  key: string;
  date: string;
  kind: 'booking' | 'request';
  title: string;
  hours: string;
  status: string;
  statusLabel: string;
  detail: string;
  link: string | null;
}

/** Agenda calendar: bookings and the user's own requests grouped by Asia/Kolkata date. */
export function CalendarPage() {
  const { t, locale } = useI18n();
  const labels = useLabels();
  const { user } = useAuth();
  const [showPast, setShowPast] = useState(false);
  const bookings = useGet<BookingDto[]>('/bookings');
  const ownsRequests = user?.role === 'FARMER' || user?.role === 'COORDINATOR';
  const requests = useGet<RequestListDto>(ownsRequests ? '/requests' : null);

  const entries = useMemo<CalendarEntry[]>(() => {
    const result: CalendarEntry[] = [];
    const bookingLink = (requestId: string) =>
      user?.role === 'WORKER'
        ? `/worker/work/${requestId}`
        : user?.role === 'COORDINATOR'
          ? `/coordinator/groups/${requestId}`
          : `/farmer/requests/${requestId}`;

    for (const booking of bookings.data ?? []) {
      if (!['CONFIRMED', 'COMPLETED'].includes(booking.status)) continue;
      for (const date of datesBetween(booking.startDate, booking.endDate)) {
        result.push({
          key: `b-${booking.id}-${date}`,
          date,
          kind: 'booking',
          title: booking.title,
          hours: labels.hours(booking.startTime, booking.endTime),
          status: booking.status,
          statusLabel: labels.bookingStatus(booking.status),
          detail:
            user?.role === 'WORKER'
              ? labels.location(booking.location)
              : `${booking.workerName ?? ''} · ${labels.location(booking.location)}`,
          link: bookingLink(booking.requestId),
        });
      }
    }
    for (const request of requests.data?.items ?? []) {
      if (!request.startDate || !request.endDate || request.status === 'CANCELLED') continue;
      for (const date of datesBetween(request.startDate, request.endDate)) {
        result.push({
          key: `r-${request.id}-${date}`,
          date,
          kind: 'request',
          title: request.title,
          hours: labels.hours(request.startTime, request.endTime),
          status: request.status,
          statusLabel: labels.requestStatus(request.status),
          detail: t('request.slotsValue', {
            filled: request.filledCount,
            required: request.headcountRequired ?? 0,
          }),
          link: bookingLink(request.id),
        });
      }
    }
    return result.sort((a, b) =>
      a.date === b.date ? a.title.localeCompare(b.title) : a.date.localeCompare(b.date),
    );
  }, [bookings.data, requests.data, labels, user?.role, t]);

  if (bookings.isLoading || requests.isLoading) return <Loading />;
  if (bookings.error) {
    return (
      <ErrorState
        message={describeError(t, bookings.error)}
        onRetry={() => void bookings.refetch()}
      />
    );
  }

  const today = toLocalDate(new Date());
  const visible = showPast ? entries : entries.filter((entry) => entry.date >= today);
  const byDate = new Map<string, CalendarEntry[]>();
  for (const entry of visible) byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), entry]);

  return (
    <div className="stack">
      <PageHeader title={t('calendar.title')} subtitle={t('calendar.subtitle')} />
      <CheckboxField
        label={t('calendar.showPast')}
        checked={showPast}
        onChange={(event) => setShowPast(event.target.checked)}
      />
      {byDate.size === 0 && <EmptyState>{t('calendar.empty')}</EmptyState>}
      <div className="agenda">
        {[...byDate.entries()].map(([date, items]) => (
          <section key={date} aria-labelledby={`day-${date}`} className="agenda-day">
            <h2 id={`day-${date}`}>
              <time dateTime={date}>{formatLongDate(date, locale)}</time>
              {date === today && <span className="today-tag"> {t('calendar.today')}</span>}
            </h2>
            <ul className="plain-list">
              {items.map((entry) => (
                <li
                  key={entry.key}
                  className={`card agenda-item agenda-${entry.kind}`}
                  data-testid="calendar-entry"
                >
                  <header className="card-header">
                    <h3>{entry.link ? <Link to={entry.link}>{entry.title}</Link> : entry.title}</h3>
                    <StatusBadge status={entry.status} label={entry.statusLabel} />
                  </header>
                  <p>
                    <strong>
                      {entry.kind === 'booking' ? t('calendar.booking') : t('calendar.request')}
                    </strong>
                    {' · '}
                    {entry.hours} · {entry.detail}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
