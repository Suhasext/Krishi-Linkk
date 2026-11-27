import { useState } from 'react';
import type {
  AuditEventDto,
  BookingDto,
  ReportDto,
  TaxonomyDto,
  UserDto,
  WorkRequestDto,
} from '@krishilink/shared';
import { useGet, useSend } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  StatusBadge,
} from '../components/ui';
import { useI18n } from '../i18n/I18nProvider';
import { auditLabel, describeError } from '../lib/errors';
import { useLabels } from '../lib/format';

type Tab = 'users' | 'requests' | 'bookings' | 'reports' | 'audit' | 'taxonomy';
const TABS: Tab[] = ['users', 'requests', 'bookings', 'reports', 'audit', 'taxonomy'];

function Table({
  caption,
  headers,
  children,
}: {
  caption: string;
  headers: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="table-wrap">
      <table>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Section<T>({ path, render }: { path: string; render: (items: T[]) => React.ReactNode }) {
  const { t } = useI18n();
  const { data, isLoading, error, refetch } = useGet<T[]>(path);
  if (isLoading) return <Loading />;
  if (error || !data)
    return <ErrorState message={describeError(t, error)} onRetry={() => void refetch()} />;
  if (data.length === 0) return <EmptyState>{t('admin.empty')}</EmptyState>;
  return <>{render(data)}</>;
}

export function AdminPage() {
  const { t } = useI18n();
  const labels = useLabels();
  const toast = useToast();
  const { user: me } = useAuth();
  const [tab, setTab] = useState<Tab>('users');
  const setUserStatus = useSend<{ id: string; status: string }, UserDto>(
    'PATCH',
    (v) => `/admin/users/${v.id}`,
  );
  const updateReport = useSend<{ id: string; status: string }, ReportDto>(
    'PATCH',
    (v) => `/reports/${v.id}`,
  );
  const setTaxonomy = useSend<{ id: string; active: boolean }, TaxonomyDto>(
    'PATCH',
    (v) => `/admin/taxonomies/${v.id}`,
  );

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      toast.show(t('admin.updated'));
    } catch (error) {
      toast.show(describeError(t, error), 'error');
    }
  }

  return (
    <div className="stack">
      <PageHeader title={t('admin.title')} subtitle={t('admin.subtitle')} />
      <div role="tablist" aria-label={t('admin.title')} className="tabs">
        {TABS.map((name) => (
          <button
            key={name}
            role="tab"
            type="button"
            id={`tab-${name}`}
            aria-selected={tab === name}
            aria-controls={`panel-${name}`}
            tabIndex={tab === name ? 0 : -1}
            className={`tab${tab === name ? ' active' : ''}`}
            onClick={() => setTab(name)}
            onKeyDown={(event) => {
              const index = TABS.indexOf(name);
              if (event.key === 'ArrowRight') setTab(TABS[(index + 1) % TABS.length] as Tab);
              if (event.key === 'ArrowLeft')
                setTab(TABS[(index - 1 + TABS.length) % TABS.length] as Tab);
            }}
          >
            {t(`admin.tab.${name}` as never)}
          </button>
        ))}
      </div>
      <Card>
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === 'users' && (
            <Section<UserDto>
              path="/admin/users"
              render={(items) => (
                <Table
                  caption={t('admin.tab.users')}
                  headers={[t('auth.name'), t('auth.role'), t('group.status'), t('group.actions')]}
                >
                  {items.map((entry) => (
                    <tr key={entry.id}>
                      <th scope="row">{entry.name}</th>
                      <td>{labels.role(entry.role)}</td>
                      <td>
                        <StatusBadge
                          status={entry.status}
                          label={labels.userStatus(entry.status)}
                        />
                      </td>
                      <td>
                        {entry.id !== me?.id && entry.status === 'ACTIVE' && (
                          <Button
                            variant="danger"
                            onClick={() =>
                              void run(() =>
                                setUserStatus.mutateAsync({ id: entry.id, status: 'SUSPENDED' }),
                              )
                            }
                          >
                            {t('admin.suspend')}
                          </Button>
                        )}
                        {entry.id !== me?.id && entry.status === 'SUSPENDED' && (
                          <Button
                            variant="secondary"
                            onClick={() =>
                              void run(() =>
                                setUserStatus.mutateAsync({ id: entry.id, status: 'ACTIVE' }),
                              )
                            }
                          >
                            {t('admin.reactivate')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            />
          )}
          {tab === 'requests' && (
            <Section<WorkRequestDto>
              path="/admin/requests"
              render={(items) => (
                <Table
                  caption={t('admin.tab.requests')}
                  headers={[
                    t('requestForm.title'),
                    t('request.cropTask'),
                    t('request.dates'),
                    t('request.slots'),
                    t('group.status'),
                  ]}
                >
                  {items.map((entry) => (
                    <tr key={entry.id}>
                      <th scope="row">{entry.title}</th>
                      <td>
                        {labels.crop(entry.cropId)} / {labels.task(entry.taskId)}
                      </td>
                      <td>{labels.dateRange(entry.startDate, entry.endDate)}</td>
                      <td>
                        {entry.filledCount}/{entry.headcountRequired ?? 0}
                      </td>
                      <td>
                        <StatusBadge
                          status={entry.status}
                          label={labels.requestStatus(entry.status)}
                        />
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            />
          )}
          {tab === 'bookings' && (
            <Section<BookingDto>
              path="/admin/bookings"
              render={(items) => (
                <Table
                  caption={t('admin.tab.bookings')}
                  headers={[
                    t('group.worker'),
                    t('requestForm.title'),
                    t('request.dates'),
                    t('group.status'),
                  ]}
                >
                  {items.map((entry) => (
                    <tr key={entry.id}>
                      <th scope="row">{entry.workerName}</th>
                      <td>{entry.title}</td>
                      <td>{labels.dateRange(entry.startDate, entry.endDate)}</td>
                      <td>
                        <StatusBadge
                          status={entry.status}
                          label={labels.bookingStatus(entry.status)}
                        />
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            />
          )}
          {tab === 'reports' && (
            <Section<ReportDto>
              path="/reports"
              render={(items) => (
                <Table
                  caption={t('admin.tab.reports')}
                  headers={[
                    t('report.category'),
                    t('report.description'),
                    t('group.status'),
                    t('group.actions'),
                  ]}
                >
                  {items.map((entry) => (
                    <tr key={entry.id}>
                      <th scope="row">{labels.reportCategory(entry.category)}</th>
                      <td>{entry.description}</td>
                      <td>
                        <StatusBadge
                          status={entry.status}
                          label={labels.reportStatus(entry.status)}
                        />
                      </td>
                      <td>
                        {entry.status === 'OPEN' && (
                          <>
                            <Button
                              onClick={() =>
                                void run(() =>
                                  updateReport.mutateAsync({ id: entry.id, status: 'RESOLVED' }),
                                )
                              }
                            >
                              {t('admin.resolve')}
                            </Button>{' '}
                            <Button
                              variant="secondary"
                              onClick={() =>
                                void run(() =>
                                  updateReport.mutateAsync({ id: entry.id, status: 'DISMISSED' }),
                                )
                              }
                            >
                              {t('admin.dismiss')}
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            />
          )}
          {tab === 'audit' && (
            <Section<AuditEventDto>
              path="/admin/audit"
              render={(items) => (
                <Table
                  caption={t('admin.tab.audit')}
                  headers={[t('admin.time'), t('admin.action'), t('admin.entity')]}
                >
                  {items.map((entry) => (
                    <tr key={entry.id}>
                      <th scope="row">
                        <time dateTime={entry.createdAt}>
                          {new Date(entry.createdAt).toISOString().replace('T', ' ').slice(0, 19)}{' '}
                          UTC
                        </time>
                      </th>
                      <td>{auditLabel(t, entry.action)}</td>
                      <td>{entry.entityType}</td>
                    </tr>
                  ))}
                </Table>
              )}
            />
          )}
          {tab === 'taxonomy' && (
            <Section<TaxonomyDto>
              path="/admin/taxonomies"
              render={(items) => (
                <Table
                  caption={t('admin.tab.taxonomy')}
                  headers={[t('admin.kind'), t('admin.key'), t('group.status'), t('group.actions')]}
                >
                  {items.map((entry) => (
                    <tr key={entry.id}>
                      <th scope="row">{entry.kind}</th>
                      <td>{entry.key}</td>
                      <td>{entry.active ? t('admin.active') : t('admin.inactive')}</td>
                      <td>
                        <Button
                          variant="secondary"
                          onClick={() =>
                            void run(() =>
                              setTaxonomy.mutateAsync({ id: entry.id, active: !entry.active }),
                            )
                          }
                        >
                          {entry.active ? t('admin.deactivate') : t('admin.activate')}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            />
          )}
        </div>
      </Card>
    </div>
  );
}
