import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type {
  GroupAssignmentDto,
  GroupRequestDto,
  MatchDto,
  SettingsDto,
} from '@krishilink/shared';
import { useGet, useSend } from '../api/hooks';
import { MatchesPanel } from '../components/matches';
import { RequestCard } from '../components/domain';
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

interface ConfirmResponse {
  results: { assignmentId: string; workerUserId: string; outcome: string; code?: string }[];
}

export function GroupDetailPage() {
  const { id = '' } = useParams();
  const { t, locale } = useI18n();
  const labels = useLabels();
  const toast = useToast();
  const group = useGet<GroupRequestDto>(`/group-requests/${id}`);
  const settings = useGet<SettingsDto>('/users/me/settings');
  const lifecycle = useSend<string>('POST', (action) => `/requests/${id}/${action}`);
  const propose = useSend<{ workerUserId: string }, GroupAssignmentDto>(
    'POST',
    `/group-requests/${id}/assignments`,
  );
  const replace = useSend<
    { assignmentId: string; action: 'REPLACE'; replacementWorkerUserId: string },
    GroupAssignmentDto
  >('PATCH', (vars) => `/group-assignments/${vars.assignmentId}`);
  const confirm = useSend<void, ConfirmResponse>('POST', `/group-requests/${id}/confirm`);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<ConfirmResponse['results']>([]);

  if (group.isLoading) return <Loading />;
  if (group.error || !group.data) {
    return (
      <ErrorState message={describeError(t, group.error)} onRetry={() => void group.refetch()} />
    );
  }
  const { request, counts, assignments } = group.data;

  async function run(action: () => Promise<unknown>, ok: string) {
    setNotice(null);
    try {
      await action();
      toast.show(ok);
    } catch (error) {
      const message = describeError(t, error);
      setNotice(message);
      toast.show(message, 'error');
    }
  }

  const lifecycleButton = (
    action: string,
    label: string,
    variant: 'primary' | 'secondary' | 'danger' = 'secondary',
  ) => (
    <Button
      variant={variant}
      busy={lifecycle.isPending}
      onClick={() => void run(() => lifecycle.mutateAsync(action as never), t('request.updated'))}
    >
      {label}
    </Button>
  );

  const replaceable = (status: string) =>
    ['PROPOSED', 'DECLINED', 'CONFLICT', 'CANCELLED'].includes(status);

  return (
    <div className="stack">
      <PageHeader
        title={request.title}
        subtitle={request.ownerName}
        actions={
          <>
            {request.status === 'DRAFT' &&
              lifecycleButton('publish', t('requestForm.publish'), 'primary')}
            {request.status === 'PUBLISHED' && lifecycleButton('pause', t('request.pause'))}
            {request.status === 'PAUSED' &&
              lifecycleButton('resume', t('request.resume'), 'primary')}
            {request.status === 'FILLED' &&
              lifecycleButton('complete', t('request.complete'), 'primary')}
            {['PUBLISHED', 'PAUSED', 'FILLED'].includes(request.status) &&
              lifecycleButton('cancel', t('request.cancel'), 'danger')}
            {['DRAFT', 'PUBLISHED', 'PAUSED'].includes(request.status) && (
              <Link className="btn btn-secondary" to={`/coordinator/groups/${id}/edit`}>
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
      <RequestCard request={request} />

      <Card>
        <h2>{t('group.countsTitle')}</h2>
        <dl className="count-grid">
          {(
            [
              ['required', t('group.required')],
              ['proposed', t('group.proposed')],
              ['accepted', t('group.accepted')],
              ['confirmed', t('group.confirmed')],
              ['conflict', t('group.conflict')],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{counts[key]}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card>
        <h2>{t('group.rosterTitle')}</h2>
        {assignments.length === 0 && <EmptyState>{t('group.rosterEmpty')}</EmptyState>}
        {assignments.length > 0 && (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">{t('group.rosterTitle')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('group.worker')}</th>
                  <th scope="col">{t('group.status')}</th>
                  <th scope="col">{t('group.consent')}</th>
                  <th scope="col">{t('group.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((assignment) => (
                  <tr key={assignment.id}>
                    <th scope="row">{assignment.workerName}</th>
                    <td>
                      <StatusBadge
                        status={assignment.status}
                        label={labels.assignmentStatus(assignment.status)}
                      />
                      {assignment.conflictReason && (
                        <span className="hint"> {t('group.conflictReason')}</span>
                      )}
                    </td>
                    <td>
                      {assignment.consentAt
                        ? new Intl.DateTimeFormat(locale, {
                            dateStyle: 'medium',
                            timeZone: 'Asia/Kolkata',
                          }).format(new Date(assignment.consentAt))
                        : '-'}
                    </td>
                    <td>
                      {replaceable(assignment.status) &&
                        !assignment.replacedByUserId &&
                        request.status === 'PUBLISHED' && (
                          <Button
                            variant={replacing === assignment.id ? 'primary' : 'secondary'}
                            aria-pressed={replacing === assignment.id}
                            onClick={() =>
                              setReplacing(replacing === assignment.id ? null : assignment.id)
                            }
                          >
                            {replacing === assignment.id ? t('common.cancel') : t('group.replace')}
                          </Button>
                        )}
                      {assignment.replacedByUserId && (
                        <span className="hint">{t('group.replaced')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {request.status === 'PUBLISHED' && (
          <div className="stack">
            <Button
              busy={confirm.isPending}
              disabled={counts.accepted === 0}
              onClick={() =>
                void run(async () => {
                  const response = await confirm.mutateAsync();
                  setOutcomes(response.results);
                }, t('group.confirmedToast'))
              }
            >
              {t('group.confirmAll', { count: counts.accepted })}
            </Button>
            {outcomes.length > 0 && (
              <ul role="status">
                {outcomes.map((outcome) => (
                  <li key={outcome.assignmentId}>
                    {assignments.find((entry) => entry.id === outcome.assignmentId)?.workerName}:{' '}
                    {t(`group.outcome.${outcome.outcome}` as never)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>

      {request.status === 'PUBLISHED' && (
        <Card>
          <h2>{replacing ? t('group.pickReplacement') : t('group.proposeTitle')}</h2>
          <MatchesPanel
            requestId={id}
            maxKm={settings.data?.maxSearchRadiusKm ?? 100}
            renderAction={(match: MatchDto) => (
              <Button
                variant="secondary"
                busy={propose.isPending || replace.isPending}
                onClick={() =>
                  void run(
                    async () => {
                      if (replacing) {
                        await replace.mutateAsync({
                          assignmentId: replacing,
                          action: 'REPLACE',
                          replacementWorkerUserId: match.workerUserId,
                        });
                        setReplacing(null);
                      } else {
                        await propose.mutateAsync({ workerUserId: match.workerUserId });
                      }
                    },
                    replacing ? t('group.replacedToast') : t('group.proposedToast'),
                  )
                }
              >
                {replacing ? t('group.useReplacement') : t('group.propose')}
              </Button>
            )}
          />
        </Card>
      )}
    </div>
  );
}
