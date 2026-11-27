import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CROP_KEYS,
  LOCALES,
  TASK_KEYS,
  WAGE_UNITS,
  type ApplicationDto,
  type GroupAssignmentDto,
  type RequestListDto,
  type SettingsDto,
  type WorkRequestDto,
} from '@krishilink/shared';
import { api } from '../api/client';
import { useGet, useSend } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { RadiusControl, RequestCard } from '../components/domain';
import { CheckboxField, SelectField, TextAreaField, TextField } from '../components/form';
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
import { describeError } from '../lib/errors';
import { useLabels } from '../lib/format';

/**
 * First-use safety acknowledgement. Workers must acknowledge the safety information before they
 * apply or accept work. The server enforces this too; this component only makes it easy.
 */
function useSafetyGate() {
  const { t } = useI18n();
  const { user, reloadUser } = useAuth();
  const [checked, setChecked] = useState(false);
  const needed = !!user && user.role === 'WORKER' && !user.safetyAcknowledgedAt;

  async function ensure(): Promise<boolean> {
    if (!needed) return true;
    if (!checked) return false;
    await api('/users/me/consents', { method: 'POST', body: { safetyAcknowledged: true } });
    await reloadUser();
    return true;
  }

  const gate: ReactNode = needed ? (
    <div className="stack">
      <Notice kind="warning">
        <p>{t('profile.safetyText')}</p>
      </Notice>
      <CheckboxField
        label={t('profile.safetyAck')}
        checked={checked}
        onChange={(event) => setChecked(event.target.checked)}
      />
    </div>
  ) : null;

  return { needed, checked, ensure, gate };
}

function ReadinessNotice() {
  const { t } = useI18n();
  const { user } = useAuth();
  if (!user || user.role !== 'WORKER') return null;
  const problems: string[] = [];
  if (!user.isAdultConfirmed) problems.push(t('reason.adultConsent'));
  if (!user.profileComplete) problems.push(t('reason.profileIncomplete'));
  if (problems.length === 0) return null;
  return (
    <Notice kind="warning" role="status">
      <p>{problems.join(' ')}</p>
      <p>
        <Link to="/profile">{t('nav.profile')}</Link>
      </p>
    </Notice>
  );
}

export function FindWorkPage() {
  const { t } = useI18n();
  const labels = useLabels();
  const { data: settings } = useGet<SettingsDto>('/users/me/settings');
  const [form, setForm] = useState({
    cropId: '',
    taskId: '',
    from: '',
    to: '',
    radius: '',
    minWage: '',
    wageUnit: 'PER_DAY',
    language: '',
    minHeadcount: '',
  });
  const [applied, setApplied] = useState(form);
  const [radiusError, setRadiusError] = useState<string | undefined>();
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const { data, isLoading, error, refetch } = useGet<RequestListDto>('/requests', {
    cropId: applied.cropId || undefined,
    taskId: applied.taskId || undefined,
    from: applied.from || undefined,
    to: applied.to || undefined,
    maxDistanceKm: applied.radius || undefined,
    minWage: applied.minWage || undefined,
    wageUnit: applied.minWage ? applied.wageUnit : undefined,
    language: applied.language || undefined,
    minHeadcount: applied.minHeadcount || undefined,
  });

  const maxKm = settings?.maxSearchRadiusKm ?? 100;

  function search() {
    if (form.radius.trim() !== '') {
      const km = Number(form.radius);
      if (!Number.isFinite(km)) return setRadiusError('validation.radius.type');
      if (km < 1 || km > maxKm) return setRadiusError('validation.radius.range');
    }
    setRadiusError(undefined);
    setApplied(form);
  }

  return (
    <div className="stack">
      <PageHeader title={t('findWork.title')} subtitle={t('findWork.subtitle')} />
      <ReadinessNotice />
      <Card>
        <form
          className="form filter-form"
          onSubmit={(event) => {
            event.preventDefault();
            search();
          }}
          noValidate
        >
          <div className="filter-grid">
            <SelectField
              label={t('request.crop')}
              value={form.cropId}
              onChange={(event) => set('cropId', event.target.value)}
              options={CROP_KEYS.map((key) => ({ value: key, label: labels.crop(key) }))}
              placeholder={t('common.all')}
            />
            <SelectField
              label={t('request.task')}
              value={form.taskId}
              onChange={(event) => set('taskId', event.target.value)}
              options={TASK_KEYS.map((key) => ({ value: key, label: labels.task(key) }))}
              placeholder={t('common.all')}
            />
            <TextField
              label={t('findWork.from')}
              type="date"
              value={form.from}
              onChange={(event) => set('from', event.target.value)}
            />
            <TextField
              label={t('findWork.to')}
              type="date"
              value={form.to}
              onChange={(event) => set('to', event.target.value)}
            />
            <TextField
              label={t('findWork.minWage')}
              type="number"
              inputMode="numeric"
              min={1}
              value={form.minWage}
              onChange={(event) => set('minWage', event.target.value)}
            />
            <SelectField
              label={t('requestForm.wageUnit')}
              value={form.wageUnit}
              onChange={(event) => set('wageUnit', event.target.value)}
              options={WAGE_UNITS.map((unit) => ({
                value: unit,
                label: t(
                  `wage.${unit === 'PER_DAY' ? 'perDay' : unit === 'PER_HOUR' ? 'perHour' : 'perTask'}`,
                ),
              }))}
            />
            <SelectField
              label={t('findWork.language')}
              value={form.language}
              onChange={(event) => set('language', event.target.value)}
              options={LOCALES.map((code) => ({ value: code, label: t(`locale.${code}`) }))}
              placeholder={t('common.all')}
            />
            <TextField
              label={t('findWork.groupSize')}
              type="number"
              inputMode="numeric"
              min={1}
              value={form.minHeadcount}
              onChange={(event) => set('minHeadcount', event.target.value)}
            />
          </div>
          <RadiusControl
            label={t('findWork.distance', { km: settings?.searchRadiusKm ?? 15 })}
            value={form.radius}
            onChange={(value) => set('radius', value)}
            maxKm={maxKm}
            error={radiusError}
          />
          <p className="hint">{t('findWork.radiusOnlyThisSearch')}</p>
          <Button type="submit">{t('findWork.search')}</Button>
        </form>
      </Card>

      {isLoading && <Loading />}
      {error && <ErrorState message={describeError(t, error)} onRetry={() => void refetch()} />}
      {data?.needsLocation && (
        <Notice kind="warning" role="status">
          <p>{t('findWork.needsLocation')}</p>
          <p>
            <Link to="/profile">{t('nav.profile')}</Link>
          </p>
        </Notice>
      )}
      {data && !data.needsLocation && (
        <>
          <p role="status">
            {t('findWork.within', { km: data.radiusKm ?? 0, count: data.items.length })}
          </p>
          {data.items.length === 0 && <EmptyState>{t('findWork.empty')}</EmptyState>}
          <div className="card-grid">
            {data.items.map((request) => (
              <RequestCard
                key={request.id}
                request={request}
                to={`/worker/work/${request.id}`}
                showDistance
                footer={
                  request.myApplicationStatus ? (
                    <StatusBadge
                      status={request.myApplicationStatus}
                      label={labels.applicationStatus(request.myApplicationStatus)}
                    />
                  ) : undefined
                }
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function WorkDetailPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const labels = useLabels();
  const { user } = useAuth();
  const request = useGet<WorkRequestDto>(`/requests/${id}`);
  const mine = useGet<ApplicationDto[]>('/applications/mine');
  const apply = useSend<{ message?: string }, ApplicationDto>(
    'POST',
    `/requests/${id}/applications`,
  );
  const withdraw = useSend<string, ApplicationDto>(
    'PATCH',
    (applicationId) => `/applications/${applicationId}`,
  );
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const safety = useSafetyGate();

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
  const application = mine.data?.find((entry) => entry.requestId === id);

  async function submitApplication() {
    setNotice(null);
    try {
      if (!(await safety.ensure())) {
        setNotice(t('reason.safetyAck'));
        return;
      }
      await apply.mutateAsync(message.trim() ? { message } : {});
      toast.show(t('apply.sent'));
    } catch (error) {
      setNotice(describeError(t, error));
    }
  }

  return (
    <div className="stack narrow-wide">
      <PageHeader title={data.title} subtitle={data.ownerName} />
      <ReadinessNotice />
      <RequestCard request={data} showDistance />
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
        </dl>
        <Notice kind="info">
          <p>{t('work.noEmployment')}</p>
        </Notice>
      </Card>

      <Card>
        <h2>{t('apply.title')}</h2>
        {notice && (
          <Notice kind="error" role="alert">
            <p>{notice}</p>
          </Notice>
        )}
        {application ? (
          <div className="stack">
            <p>
              {t('apply.yourStatus')}{' '}
              <StatusBadge
                status={application.status}
                label={labels.applicationStatus(application.status)}
              />
            </p>
            {application.status === 'PENDING' && application.source === 'WORKER_APPLIED' && (
              <Button
                variant="secondary"
                busy={withdraw.isPending}
                onClick={() =>
                  void withdraw
                    .mutateAsync(application.id)
                    .then(() => toast.show(t('apply.withdrawn')))
                }
              >
                {t('apply.withdraw')}
              </Button>
            )}
            {application.status === 'PENDING' && application.source === 'OWNER_INVITED' && (
              <p>
                <Link to="/worker/applications">{t('apply.respondInvitation')}</Link>
              </p>
            )}
          </div>
        ) : data.status !== 'PUBLISHED' ? (
          <EmptyState>{t('apply.closed')}</EmptyState>
        ) : user?.role === 'WORKER' ? (
          <div className="form">
            <TextAreaField
              label={t('apply.message')}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={300}
            />
            {safety.gate}
            <Button
              onClick={() => void submitApplication()}
              busy={apply.isPending}
              disabled={safety.needed && !safety.checked}
            >
              {t('apply.submit')}
            </Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

export function WorkerApplicationsPage() {
  const { t } = useI18n();
  const labels = useLabels();
  const toast = useToast();
  const applications = useGet<ApplicationDto[]>('/applications/mine');
  const proposals = useGet<GroupAssignmentDto[]>('/group-assignments/mine');
  const decide = useSend<{ id: string; action: 'ACCEPT' | 'REJECT' | 'WITHDRAW' }, ApplicationDto>(
    'PATCH',
    (vars) => `/applications/${vars.id}`,
  );
  const respond = useSend<{ id: string; action: 'ACCEPT' | 'DECLINE' }, GroupAssignmentDto>(
    'PATCH',
    (vars) => `/group-assignments/${vars.id}`,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const safety = useSafetyGate();

  async function run(action: () => Promise<unknown>, ok: string, needsSafety = false) {
    setNotice(null);
    try {
      if (needsSafety && !(await safety.ensure())) {
        setNotice(t('reason.safetyAck'));
        return;
      }
      await action();
      toast.show(ok);
    } catch (error) {
      setNotice(describeError(t, error));
    }
  }

  if (applications.isLoading || proposals.isLoading) return <Loading />;
  if (applications.error || !applications.data) {
    return (
      <ErrorState
        message={describeError(t, applications.error)}
        onRetry={() => void applications.refetch()}
      />
    );
  }

  const invitations = applications.data.filter(
    (entry) => entry.source === 'OWNER_INVITED' && entry.status === 'PENDING',
  );
  const sent = applications.data.filter(
    (entry) => entry.source !== 'OWNER_INVITED' || entry.status !== 'PENDING',
  );
  const openProposals = proposals.data?.filter((entry) => entry.status === 'PROPOSED') ?? [];
  const otherProposals = proposals.data?.filter((entry) => entry.status !== 'PROPOSED') ?? [];

  return (
    <div className="stack">
      <PageHeader title={t('applications.title')} />
      <ReadinessNotice />
      {notice && (
        <Notice kind="error" role="alert">
          <p>{notice}</p>
        </Notice>
      )}
      <Card>
        <h2>{t('applications.invitations')}</h2>
        {safety.gate}
        {invitations.length === 0 && openProposals.length === 0 && (
          <EmptyState>{t('applications.noInvitations')}</EmptyState>
        )}
        <ul className="plain-list">
          {invitations.map((entry) => (
            <li key={entry.id} className="card">
              <h3>
                <Link to={`/worker/work/${entry.requestId}`}>{entry.request?.title}</Link>
              </h3>
              <p>
                {entry.request?.ownerName} ·{' '}
                {labels.dateRange(entry.request?.startDate ?? null, entry.request?.endDate ?? null)}{' '}
                · {labels.wage(entry.request?.wage)}
              </p>
              <div className="inline-actions">
                <Button
                  busy={decide.isPending}
                  disabled={safety.needed && !safety.checked}
                  onClick={() =>
                    void run(
                      () => decide.mutateAsync({ id: entry.id, action: 'ACCEPT' }),
                      t('applications.accepted'),
                      true,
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
                      () => decide.mutateAsync({ id: entry.id, action: 'REJECT' }),
                      t('applications.declined'),
                    )
                  }
                >
                  {t('application.decline')}
                </Button>
              </div>
            </li>
          ))}
          {openProposals.map((entry) => (
            <li key={entry.id} className="card">
              <h3>{entry.request?.title}</h3>
              <p>
                {t('applications.groupProposal')} ·{' '}
                {labels.dateRange(entry.request?.startDate ?? null, entry.request?.endDate ?? null)}{' '}
                · {labels.wage(entry.request?.wage)}
              </p>
              <div className="inline-actions">
                <Button
                  busy={respond.isPending}
                  disabled={safety.needed && !safety.checked}
                  onClick={() =>
                    void run(
                      () => respond.mutateAsync({ id: entry.id, action: 'ACCEPT' }),
                      t('applications.accepted'),
                      true,
                    )
                  }
                >
                  {t('application.accept')}
                </Button>
                <Button
                  variant="secondary"
                  busy={respond.isPending}
                  onClick={() =>
                    void run(
                      () => respond.mutateAsync({ id: entry.id, action: 'DECLINE' }),
                      t('applications.declined'),
                    )
                  }
                >
                  {t('application.decline')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2>{t('applications.mine')}</h2>
        {sent.length === 0 && otherProposals.length === 0 && (
          <EmptyState>{t('applications.none')}</EmptyState>
        )}
        <ul className="plain-list">
          {sent.map((entry) => (
            <li key={entry.id} className="card">
              <header className="card-header">
                <h3>
                  <Link to={`/worker/work/${entry.requestId}`}>{entry.request?.title}</Link>
                </h3>
                <StatusBadge status={entry.status} label={labels.applicationStatus(entry.status)} />
              </header>
              <p>
                {labels.dateRange(entry.request?.startDate ?? null, entry.request?.endDate ?? null)}{' '}
                · {labels.location(entry.request?.location)}
              </p>
              {entry.bookingId && <p className="hint">{t('booking.alreadyConfirmed')}</p>}
              {entry.status === 'PENDING' && entry.source === 'WORKER_APPLIED' && (
                <Button
                  variant="secondary"
                  busy={decide.isPending}
                  onClick={() =>
                    void run(
                      () => decide.mutateAsync({ id: entry.id, action: 'WITHDRAW' }),
                      t('apply.withdrawn'),
                    )
                  }
                >
                  {t('apply.withdraw')}
                </Button>
              )}
            </li>
          ))}
          {otherProposals.map((entry) => (
            <li key={entry.id} className="card">
              <header className="card-header">
                <h3>{entry.request?.title}</h3>
                <StatusBadge status={entry.status} label={labels.assignmentStatus(entry.status)} />
              </header>
              <p>{t('applications.groupProposal')}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
