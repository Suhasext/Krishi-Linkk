import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  REPORT_CATEGORIES,
  SEARCH_RADIUS_MIN_KM,
  createSearchRadiusSchema,
  reportCreateSchema,
  type NotificationDto,
  type SettingsDto,
} from '@krishilink/shared';
import { useGet, useSend } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { RadiusControl } from '../components/domain';
import { SelectField, TextAreaField } from '../components/form';
import { useToast } from '../components/Toast';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  Notice,
  PageHeader,
} from '../components/ui';
import { useI18n } from '../i18n/I18nProvider';
import { describeError, fieldErrorsFromApi, fieldErrorsFromZod, translateKey } from '../lib/errors';
import { useLabels } from '../lib/format';

export function SettingsPage() {
  const { t } = useI18n();
  const { user, logout, reloadUser } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, isLoading, error, refetch } = useGet<SettingsDto>('/users/me/settings');
  const save = useSend<{ searchRadiusKm: number }, SettingsDto>('PUT', '/users/me/settings');
  const remove = useSend('DELETE', '/users/me');
  const [value, setValue] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (isLoading) return <Loading />;
  if (error || !data)
    return <ErrorState message={describeError(t, error)} onRetry={() => void refetch()} />;

  const current = value ?? String(data.searchRadiusKm);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = createSearchRadiusSchema(data?.maxSearchRadiusKm).safeParse(
      current.trim() === '' ? undefined : Number(current),
    );
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'validation.invalid');
      return;
    }
    setFieldError(undefined);
    try {
      await save.mutateAsync({ searchRadiusKm: parsed.data });
      await reloadUser();
      setValue(null);
      toast.show(t('settings.saved'));
    } catch (saveError) {
      const fromApi = fieldErrorsFromApi(saveError);
      if (fromApi.searchRadiusKm) setFieldError(fromApi.searchRadiusKm);
      else toast.show(describeError(t, saveError), 'error');
    }
  }

  async function deleteAccount() {
    try {
      await remove.mutateAsync();
      await logout();
      navigate('/');
    } catch (deleteError) {
      toast.show(describeError(t, deleteError), 'error');
    }
  }

  return (
    <div className="stack narrow-wide">
      <PageHeader title={t('settings.title')} />
      <Card>
        <h2>{t('settings.radiusTitle')}</h2>
        <p>{t('settings.radiusExplain', { default: data.defaultSearchRadiusKm })}</p>
        <Notice kind="info">
          <p>{t('settings.radiusPrivacy')}</p>
        </Notice>
        <form onSubmit={(event) => void submit(event)} noValidate className="form">
          <RadiusControl
            label={t('settings.radiusLabel')}
            value={current}
            onChange={setValue}
            maxKm={data.maxSearchRadiusKm}
            error={fieldError}
          />
          <p className="hint">
            {t('settings.radiusCurrent', { km: data.searchRadiusKm, min: SEARCH_RADIUS_MIN_KM })}
          </p>
          <Button type="submit" busy={save.isPending}>
            {t('common.save')}
          </Button>
        </form>
      </Card>
      {user?.role === 'WORKER' && !user.hasLocation && (
        <Notice kind="warning" role="status">
          <p>
            {t('profile.addLocationPrompt')} <Link to="/profile">{t('nav.profile')}</Link>
          </p>
        </Notice>
      )}
      <Card>
        <h2>{t('settings.deleteTitle')}</h2>
        <p>{t('settings.deleteExplain')}</p>
        {!confirmDelete ? (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            {t('settings.deleteRequest')}
          </Button>
        ) : (
          <div role="alertdialog" aria-labelledby="delete-title" className="confirm-box">
            <p id="delete-title">{t('settings.deleteConfirm')}</p>
            <Button variant="danger" onClick={() => void deleteAccount()} busy={remove.isPending}>
              {t('settings.deleteYes')}
            </Button>{' '}
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

export function notificationLink(role: string, requestId: string | null): string | null {
  if (!requestId) return null;
  if (role === 'FARMER') return `/farmer/requests/${requestId}`;
  if (role === 'WORKER') return `/worker/work/${requestId}`;
  if (role === 'COORDINATOR') return `/coordinator/groups/${requestId}`;
  return null;
}

export function NotificationsPage() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const { data, isLoading, error, refetch } = useGet<NotificationDto[]>('/notifications');
  const markRead = useSend<string, NotificationDto>('POST', (id) => `/notifications/${id}/read`);

  if (isLoading) return <Loading />;
  if (error || !data)
    return <ErrorState message={describeError(t, error)} onRetry={() => void refetch()} />;

  return (
    <div className="stack narrow-wide">
      <PageHeader title={t('notifications.title')} />
      {data.length === 0 && <EmptyState>{t('notifications.empty')}</EmptyState>}
      <ul className="plain-list">
        {data.map((item) => {
          const link = user ? notificationLink(user.role, item.relatedRequestId) : null;
          return (
            <li key={item.id} className={`card notification${item.read ? '' : ' unread'}`}>
              <p>
                {!item.read && <strong className="new-tag">{t('notifications.new')} </strong>}
                {t(item.messageKey, item.data ?? {})}
              </p>
              <p className="hint">
                {new Intl.DateTimeFormat(locale, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'Asia/Kolkata',
                }).format(new Date(item.createdAt))}
              </p>
              <div className="inline-actions">
                {link && <Link to={link}>{t('notifications.open')}</Link>}
                {!item.read && (
                  <Button variant="secondary" onClick={() => markRead.mutate(item.id)}>
                    {t('notifications.markRead')}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ReportPage() {
  const { t } = useI18n();
  const labels = useLabels();
  const toast = useToast();
  const send = useSend<{ category: string; description: string }>('POST', '/reports');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);
  const err = (key: string) => (errors[key] ? translateKey(t, errors[key]) : undefined);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setDone(false);
    const parsed = reportCreateSchema.safeParse({ category, description });
    if (!parsed.success) {
      setErrors(fieldErrorsFromZod(parsed.error));
      return;
    }
    setErrors({});
    try {
      await send.mutateAsync(parsed.data);
      setCategory('');
      setDescription('');
      setDone(true);
      toast.show(t('report.sent'));
    } catch (error) {
      const fromApi = fieldErrorsFromApi(error);
      if (Object.keys(fromApi).length > 0) setErrors(fromApi);
      else toast.show(describeError(t, error), 'error');
    }
  }

  return (
    <div className="stack narrow-wide">
      <PageHeader title={t('report.title')} subtitle={t('report.subtitle')} />
      <Notice kind="warning">
        <p>{t('footer.emergency')}</p>
      </Notice>
      <Card>
        <form onSubmit={(event) => void submit(event)} noValidate className="form">
          <SelectField
            label={t('report.category')}
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            options={REPORT_CATEGORIES.map((key) => ({
              value: key,
              label: labels.reportCategory(key),
            }))}
            placeholder={t('common.choose')}
            error={err('category')}
            required
          />
          <TextAreaField
            label={t('report.description')}
            hint={t('report.privateNote')}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            error={err('description')}
            maxLength={1000}
            required
          />
          <Button type="submit" busy={send.isPending}>
            {t('report.submit')}
          </Button>
        </form>
        {done && (
          <Notice kind="success" role="status">
            <p>{t('report.sent')}</p>
          </Notice>
        )}
      </Card>
    </div>
  );
}
