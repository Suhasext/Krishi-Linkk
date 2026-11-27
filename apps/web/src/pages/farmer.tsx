import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type {
  ApplicationDto,
  AuditEventDto,
  BookingDto,
  MatchDto,
  RequestListDto,
  SettingsDto,
  WorkRequestDto,
} from '@krishilink/shared';
import { REQUEST_STATUSES } from '@krishilink/shared';
import { useGet, useSend } from '../api/hooks';
import { RequestCard } from '../components/domain';
import { MatchesPanel } from '../components/matches';
import { SelectField } from '../components/form';
import { useToast } from '../components/Toast';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  Notice,
  PageHeader,
  StatusBadge,
} from '../components/ui';
import { useI18n } from '../i18n/I18nProvider';
import { auditLabel, describeError } from '../lib/errors';
import { useLabels } from '../lib/format';

export function FarmerDashboard({ group = false }: { group?: boolean }) {
  const { t } = useI18n();
  const labels = useLabels();
  const [status, setStatus] = useState('');
  const { data, isLoading, error, refetch } = useGet<RequestListDto>('/requests', {
    status: status || undefined,
    kind: group ? 'GROUP' : 'INDIVIDUAL',
  });

  const base = group ? '/coordinator/groups' : '/farmer/requests';
  const items = data?.items ?? [];
  const open = items.filter((request) => request.status === 'PUBLISHED').length;

  return (
    <div className="stack">
      <PageHeader
        title={group ? t('coordinator.dashboardTitle') : t('farmer.dashboardTitle')}
        actions={
          <Link className="btn btn-primary" to={`${base}/new`}>
            {group ? t('nav.newGroup') : t('nav.newRequest')}
          </Link>
        }
      />
      <div className="summary-row" role="status">
        <span>{t('dashboard.total', { count: items.length })}</span>
        <span>{t('dashboard.open', { count: open })}</span>
      </div>
      <SelectField
        label={t('dashboard.filterStatus')}
        value={status}
        onChange={(event) => setStatus(event.target.value)}
        options={REQUEST_STATUSES.map((value) => ({ value, label: labels.requestStatus(value) }))}
        placeholder={t('common.all')}
      />
      {isLoading && <Loading />}
      {error && <ErrorState message={describeError(t, error)} onRetry={() => void refetch()} />}
      {data && items.length === 0 && <EmptyState>{t('dashboard.empty')}</EmptyState>}
      <div className="card-grid">
        {items.map((request) => (
          <RequestCard key={request.id} request={request} to={`${base}/${request.id}`} />
        ))}
      </div>
    </div>
  );
}

/** Stable idempotency key per application, kept for the life of the page so a retry replays safely. */
function useIdempotencyKeys() {
  const keys = useRef(new Map<string, string>());
  return (applicationId: string): string => {
    let key = keys.current.get(applicationId);
    if (!key) {
      key = `web-${applicationId}-${crypto.randomUUID()}`;
      keys.current.set(applicationId, key);
    }
    return key;
  };
}

export function RequestDetailPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const labels = useLabels();
  const toast = useToast();
  const keyFor = useIdempotencyKeys();

  const request = useGet<WorkRequestDto>(`/requests/${id}`);
  const published = request.data && request.data.status !== 'DRAFT';
  const applications = useGet<ApplicationDto[]>(
    request.data ? `/requests/${id}/applications` : null,
  );
  const bookings = useGet<BookingDto[]>(request.data ? '/bookings' : null);
  const activity = useGet<AuditEventDto[]>(request.data ? `/requests/${id}/activity` : null);
  const settings = useGet<SettingsDto>('/users/me/settings');
  const [notice, setNotice] = useState<string | null>(null);

  const lifecycle = useSend<string, WorkRequestDto>(
    'POST',
    (action) => `/requests/${id}/${action}`,
  );
  const decide = useSend<{ applicationId: string; action: 'ACCEPT' | 'REJECT' }, ApplicationDto>(
    'PATCH',
    (vars) => `/applications/${vars.applicationId}`,
  );
  const confirm = useSend<{ applicationId: string; idempotencyKey: string }, BookingDto>(
    'POST',
    `/requests/${id}/bookings`,
  );
  const cancelBooking = useSend<string, BookingDto>(
    'POST',
    (bookingId) => `/bookings/${bookingId}/cancel`,
  );
  const invite = useSend<{ workerUserId: string }, ApplicationDto>(
    'POST',
    `/requests/${id}/invitations`,
  );

  if (request.isLoading) return <Loading />;
  if (request.error || !request.data) {
    return (
      <ErrorState
        message={describeError(t, request.error)}
        onRetry={() => void request.refetch()}
      />
    );
  }
  const data = request.data;

  async function run<T>(action: () => Promise<T>, okMessage: string) {
    setNotice(null);
    try {
      await action();
      toast.show(okMessage);
    } catch (error) {
      const message = describeError(t, error);
      setNotice(message);
      toast.show(message, 'error');
    }
  }

  const mine =
    bookings.data?.filter(
      (booking) => booking.requestId === id && booking.status === 'CONFIRMED',
    ) ?? [];
  const canAct = data.status === 'PUBLISHED';

  const lifecycleButton = (
    action: string,
    label: string,
    variant: 'primary' | 'secondary' | 'danger' = 'secondary',
  ) => (
    <Button
      variant={variant}
      busy={lifecycle.isPending}
      onClick={() => void run(() => lifecycle.mutateAsync(action), t('request.updated'))}
    >
      {label}
    </Button>
  );

  return (
    <div className="stack">
      <PageHeader
        title={data.title}
        subtitle={data.ownerName}
        actions={
          <>
            {data.status === 'DRAFT' &&
              lifecycleButton('publish', t('requestForm.publish'), 'primary')}
            {data.status === 'PUBLISHED' && lifecycleButton('pause', t('request.pause'))}
            {data.status === 'PAUSED' && lifecycleButton('resume', t('request.resume'), 'primary')}
            {data.status === 'FILLED' &&
              lifecycleButton('complete', t('request.complete'), 'primary')}
            {['PUBLISHED', 'PAUSED', 'FILLED'].includes(data.status) &&
              lifecycleButton('cancel', t('request.cancel'), 'danger')}
            {['DRAFT', 'PUBLISHED', 'PAUSED'].includes(data.status) && (
              <Link className="btn btn-secondary" to={`/farmer/requests/${id}/edit`}>
                {t('common.edit')}
              </Link>
            )}
          </>
        }
      />
      {notice && (
        <Notice kind="error" role="alert">
          <p>{notice}</p>
        </Notice>
      )}
      <RequestCard request={data} />
      <Card>
        <h2>{t('request.notesTitle')}</h2>
        {data.description && <p>{data.description}</p>}
        <dl className="facts">
          <div>
            <dt>{t('requestForm.siteNotes')}</dt>
            <dd>{data.siteNotes}</dd>
          </div>
          <div>
            <dt>{t('requestForm.safetyNotes')}</dt>
            <dd>{data.safetyNotes}</dd>
          </div>
          <div>
            <dt>{t('request.searchRadius')}</dt>
            <dd>{t('radius.km', { km: data.effectiveRadiusKm })}</dd>
          </div>
        </dl>
      </Card>

      {published && (
        <>
          <Card>
            <h2>{t('request.applicationsTitle')}</h2>
            {applications.isLoading && <Loading />}
            {applications.data?.length === 0 && (
              <EmptyState>{t('request.noApplications')}</EmptyState>
            )}
            <ul className="plain-list">
              {applications.data?.map((application) => (
                <li key={application.id} className="card">
                  <header className="card-header">
                    <h3>{application.workerName}</h3>
                    <StatusBadge
                      status={application.status}
                      label={labels.applicationStatus(application.status)}
                    />
                  </header>
                  <p className="hint">
                    {application.source === 'OWNER_INVITED'
                      ? t('application.invited')
                      : t('application.applied')}
                    {application.distanceKm !== undefined &&
                      ` · ${t('matches.distanceAway', { km: application.distanceKm })}`}
                    {application.languages &&
                      application.languages.length > 0 &&
                      ` · ${application.languages.map((code) => labels.language(code)).join(', ')}`}
                  </p>
                  {application.message && <p>{application.message}</p>}
                  <div className="inline-actions">
                    {application.status === 'PENDING' &&
                      application.source === 'WORKER_APPLIED' &&
                      canAct && (
                        <>
                          <Button
                            busy={decide.isPending}
                            onClick={() =>
                              void run(
                                () =>
                                  decide.mutateAsync({
                                    applicationId: application.id,
                                    action: 'ACCEPT',
                                  }),
                                t('application.acceptedToast'),
                              )
                            }
                          >
                            {t('application.accept')}
                          </Button>
                          <Button
                            variant="secondary"
                            busy={decide.isPending}
                            onClick={() =>
                              void run(
                                () =>
                                  decide.mutateAsync({
                                    applicationId: application.id,
                                    action: 'REJECT',
                                  }),
                                t('application.rejectedToast'),
                              )
                            }
                          >
                            {t('application.reject')}
                          </Button>
                        </>
                      )}
                    {application.status === 'PENDING' && application.source === 'OWNER_INVITED' && (
                      <span className="hint">{t('application.waitingWorker')}</span>
                    )}
                    {application.status === 'ACCEPTED' && !application.bookingId && (
                      <Button
                        busy={confirm.isPending}
                        onClick={() =>
                          void run(
                            () =>
                              confirm.mutateAsync({
                                applicationId: application.id,
                                idempotencyKey: keyFor(application.id),
                              }),
                            t('booking.confirmedToast'),
                          )
                        }
                      >
                        {t('booking.confirm')}
                      </Button>
                    )}
                    {application.bookingId && (
                      <span className="hint">{t('booking.alreadyConfirmed')}</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <h2>{t('request.confirmedTitle')}</h2>
            {mine.length === 0 && <EmptyState>{t('request.noConfirmed')}</EmptyState>}
            <ul className="plain-list">
              {mine.map((booking) => (
                <li key={booking.id} className="card">
                  <header className="card-header">
                    <h3>{booking.workerName}</h3>
                    <StatusBadge
                      status={booking.status}
                      label={labels.bookingStatus(booking.status)}
                    />
                  </header>
                  <Button
                    variant="danger"
                    busy={cancelBooking.isPending}
                    onClick={() =>
                      void run(
                        () => cancelBooking.mutateAsync(booking.id),
                        t('booking.cancelledToast'),
                      )
                    }
                  >
                    {t('booking.cancel')}
                  </Button>
                </li>
              ))}
            </ul>
          </Card>

          {canAct && (
            <Card>
              <h2>{t('request.matchesTitle')}</h2>
              <MatchesPanel
                requestId={id}
                maxKm={settings.data?.maxSearchRadiusKm ?? 100}
                renderAction={(match: MatchDto) =>
                  match.applicationId ? (
                    <span className="hint">
                      {match.applicationStatus
                        ? labels.applicationStatus(match.applicationStatus)
                        : ''}
                    </span>
                  ) : (
                    <Button
                      variant="secondary"
                      busy={invite.isPending}
                      onClick={() =>
                        void run(
                          () => invite.mutateAsync({ workerUserId: match.workerUserId }),
                          t('application.invitedToast'),
                        )
                      }
                    >
                      {t('application.invite')}
                    </Button>
                  )
                }
              />
            </Card>
          )}
        </>
      )}

      <Card>
        <h2>{t('request.activityTitle')}</h2>
        {activity.data?.length === 0 && <EmptyState>{t('request.noActivity')}</EmptyState>}
        <ul className="activity">
          {activity.data?.map((event) => (
            <li key={event.id}>
              <time dateTime={event.createdAt}>
                {new Date(event.createdAt).toLocaleString(undefined, { timeZone: 'Asia/Kolkata' })}
              </time>{' '}
              {auditLabel(t, event.action)}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
