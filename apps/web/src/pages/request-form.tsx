import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CROP_KEYS,
  TASK_KEYS,
  WAGE_UNITS,
  workRequestDraftSchema,
  workRequestSchema,
  type SettingsDto,
  type WorkRequestDto,
} from '@krishilink/shared';
import { api } from '../api/client';
import { useGet } from '../api/hooks';
import { PlaceSelect, RadiusControl } from '../components/domain';
import { SelectField, TextAreaField, TextField } from '../components/form';
import { useToast } from '../components/Toast';
import { Button, Card, ErrorState, Loading, Notice, PageHeader } from '../components/ui';
import { useI18n } from '../i18n/I18nProvider';
import { describeError, fieldErrorsFromApi, fieldErrorsFromZod, translateKey } from '../lib/errors';
import { useLabels } from '../lib/format';
import { useQueryClient } from '@tanstack/react-query';

interface Values {
  title: string;
  description: string;
  cropId: string;
  taskId: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  place: string;
  village: string;
  radiusOverride: string;
  headcount: string;
  wageAmount: string;
  wageUnit: string;
  siteNotes: string;
  safetyNotes: string;
}

const EMPTY: Values = {
  title: '',
  description: '',
  cropId: '',
  taskId: '',
  startDate: '',
  endDate: '',
  startTime: '08:00',
  endTime: '16:00',
  place: '',
  village: '',
  radiusOverride: '',
  headcount: '1',
  wageAmount: '',
  wageUnit: 'PER_DAY',
  siteNotes: '',
  safetyNotes: '',
};

const STEP_FIELDS: string[][] = [
  ['title', 'description', 'cropId', 'taskId'],
  ['startDate', 'endDate', 'startTime', 'endTime'],
  ['location', 'searchRadiusKm'],
  ['headcountRequired', 'wage'],
  ['siteNotes', 'safetyNotes'],
];

const stepOf = (path: string): number => {
  const root = path.split('.')[0] ?? '';
  const index = STEP_FIELDS.findIndex((fields) => fields.includes(root));
  return index === -1 ? STEP_FIELDS.length - 1 : index;
};

const blank = (value: string): string | undefined => (value.trim() === '' ? undefined : value);

function toInput(values: Values) {
  return {
    title: values.title,
    description: blank(values.description),
    cropId: blank(values.cropId),
    taskId: blank(values.taskId),
    startDate: blank(values.startDate),
    endDate: blank(values.endDate),
    startTime: blank(values.startTime),
    endTime: blank(values.endTime),
    location: values.place ? { place: values.place, village: blank(values.village) } : undefined,
    searchRadiusKm: values.radiusOverride.trim() === '' ? undefined : Number(values.radiusOverride),
    headcountRequired: values.headcount.trim() === '' ? undefined : Number(values.headcount),
    wage:
      values.wageAmount.trim() === ''
        ? undefined
        : { amount: Number(values.wageAmount), unit: values.wageUnit },
    siteNotes: blank(values.siteNotes),
    safetyNotes: blank(values.safetyNotes),
  };
}

function fromRequest(request: WorkRequestDto): Values {
  return {
    title: request.title,
    description: request.description ?? '',
    cropId: request.cropId ?? '',
    taskId: request.taskId ?? '',
    startDate: request.startDate ?? '',
    endDate: request.endDate ?? '',
    startTime: request.startTime ?? '08:00',
    endTime: request.endTime ?? '16:00',
    place: request.location?.place ?? '',
    village: request.location?.village ?? '',
    radiusOverride: request.searchRadiusKm ? String(request.searchRadiusKm) : '',
    headcount: request.headcountRequired ? String(request.headcountRequired) : '1',
    wageAmount: request.wage ? String(request.wage.amount) : '',
    wageUnit: request.wage?.unit ?? 'PER_DAY',
    siteNotes: request.siteNotes ?? '',
    safetyNotes: request.safetyNotes ?? '',
  };
}

export function RequestFormPage({ group = false }: { group?: boolean }) {
  const { t } = useI18n();
  const { id } = useParams();
  const editing = !!id;
  const {
    data: existing,
    isLoading,
    error,
    refetch,
  } = useGet<WorkRequestDto>(editing ? `/requests/${id}` : null);
  if (editing && isLoading) return <Loading />;
  if (editing && (error || !existing)) {
    return <ErrorState message={describeError(t, error)} onRetry={() => void refetch()} />;
  }
  return <RequestWizard group={group} existing={existing} />;
}

function RequestWizard({ group, existing }: { group: boolean; existing?: WorkRequestDto }) {
  const { t } = useI18n();
  const labels = useLabels();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const settings = useGet<SettingsDto>('/users/me/settings');

  const [values, setValues] = useState<Values>(existing ? fromRequest(existing) : EMPTY);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [useOverride, setUseOverride] = useState(!!existing?.searchRadiusKm);
  const [formError, setFormError] = useState<string | null>(null);

  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const err = (path: string) => (errors[path] ? translateKey(t, errors[path]) : undefined);
  const stepTitles = [
    t('requestForm.step.basics'),
    t('requestForm.step.schedule'),
    t('requestForm.step.location'),
    t('requestForm.step.pay'),
    t('requestForm.step.notes'),
  ];

  const isDraft = !existing || existing.status === 'DRAFT';
  const base = group ? '/coordinator/groups' : '/farmer/requests';
  const maxKm = settings.data?.maxSearchRadiusKm ?? 100;

  useEffect(() => {
    if (!useOverride) set('radiusOverride', '');
  }, [useOverride]);

  const summary = useMemo(
    () => [
      [t('request.cropTask'), `${labels.crop(values.cropId)} / ${labels.task(values.taskId)}`],
      [t('request.dates'), labels.dateRange(values.startDate || null, values.endDate || null)],
      [t('request.hours'), labels.hours(values.startTime, values.endTime)],
      [
        t('request.location'),
        values.place
          ? `${values.village ? `${values.village}, ` : ''}${labels.place(values.place)}`
          : '',
      ],
      [t('request.headcount'), values.headcount],
      [
        t('request.wage'),
        values.wageAmount
          ? labels.wage({ amount: Number(values.wageAmount), unit: values.wageUnit as 'PER_DAY' })
          : '',
      ],
    ],
    [values, labels, t],
  );

  function validateCurrentStep(): boolean {
    const result = workRequestSchema.safeParse(toInput(values));
    const all = result.success ? {} : fieldErrorsFromZod(result.error);
    const mine = Object.fromEntries(Object.entries(all).filter(([path]) => stepOf(path) === step));
    setErrors(mine);
    return Object.keys(mine).length === 0;
  }

  async function persist(publish: boolean) {
    setFormError(null);
    const schema = publish ? workRequestSchema : workRequestDraftSchema;
    const input = toInput(values);
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const all = fieldErrorsFromZod(parsed.error);
      setErrors(all);
      setStep(Math.min(...Object.keys(all).map(stepOf)));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      let saved: WorkRequestDto;
      if (existing) {
        const body = {
          ...parsed.data,
          searchRadiusKm: useOverride ? parsed.data.searchRadiusKm : null,
        };
        saved = await api<WorkRequestDto>(`/requests/${existing.id}`, { method: 'PATCH', body });
      } else {
        saved = await api<WorkRequestDto>(group ? '/group-requests' : '/requests', {
          method: 'POST',
          body: parsed.data,
        });
      }
      if (publish && saved.status === 'DRAFT') {
        saved = await api<WorkRequestDto>(`/requests/${saved.id}/publish`, { method: 'POST' });
      }
      await queryClient.invalidateQueries();
      toast.show(publish ? t('requestForm.published') : t('requestForm.saved'));
      navigate(`${base}/${saved.id}`);
    } catch (saveError) {
      const fromApi = fieldErrorsFromApi(saveError);
      if (Object.keys(fromApi).length > 0) {
        setErrors(fromApi);
        setStep(Math.min(...Object.keys(fromApi).map(stepOf)));
      }
      setFormError(describeError(t, saveError));
    } finally {
      setBusy(false);
    }
  }

  const last = step === STEP_FIELDS.length - 1;

  return (
    <div className="stack narrow-wide">
      <PageHeader
        title={
          existing
            ? t('requestForm.editTitle')
            : group
              ? t('requestForm.newGroupTitle')
              : t('requestForm.newTitle')
        }
      />
      <ol className="steps" aria-label={t('requestForm.steps')}>
        {stepTitles.map((title, index) => (
          <li
            key={title}
            aria-current={index === step ? 'step' : undefined}
            className={index === step ? 'current' : ''}
          >
            <span className="step-no">{index + 1}</span> {title}
          </li>
        ))}
      </ol>
      {formError && (
        <Notice kind="error" role="alert">
          <p>{formError}</p>
        </Notice>
      )}
      <Card>
        <h2>{stepTitles[step]}</h2>
        <div className="form">
          {step === 0 && (
            <>
              <TextField
                label={t('requestForm.title')}
                value={values.title}
                onChange={(event) => set('title', event.target.value)}
                error={err('title')}
                maxLength={120}
                required
              />
              <SelectField
                label={t('request.crop')}
                value={values.cropId}
                onChange={(event) => set('cropId', event.target.value)}
                options={CROP_KEYS.map((key) => ({ value: key, label: labels.crop(key) }))}
                placeholder={t('common.choose')}
                error={err('cropId')}
                required
              />
              <SelectField
                label={t('request.task')}
                value={values.taskId}
                onChange={(event) => set('taskId', event.target.value)}
                options={TASK_KEYS.map((key) => ({ value: key, label: labels.task(key) }))}
                placeholder={t('common.choose')}
                error={err('taskId')}
                required
              />
              <TextAreaField
                label={t('requestForm.description')}
                value={values.description}
                onChange={(event) => set('description', event.target.value)}
                error={err('description')}
                maxLength={1000}
              />
            </>
          )}
          {step === 1 && (
            <>
              <TextField
                label={t('requestForm.startDate')}
                type="date"
                value={values.startDate}
                onChange={(event) => set('startDate', event.target.value)}
                error={err('startDate')}
                required
              />
              <TextField
                label={t('requestForm.endDate')}
                type="date"
                value={values.endDate}
                onChange={(event) => set('endDate', event.target.value)}
                error={err('endDate')}
                required
              />
              <TextField
                label={t('requestForm.startTime')}
                type="time"
                value={values.startTime}
                onChange={(event) => set('startTime', event.target.value)}
                error={err('startTime')}
                hint={t('requestForm.timeHint')}
                required
              />
              <TextField
                label={t('requestForm.endTime')}
                type="time"
                value={values.endTime}
                onChange={(event) => set('endTime', event.target.value)}
                error={err('endTime')}
                required
              />
            </>
          )}
          {step === 2 && (
            <>
              <PlaceSelect
                label={t('requestForm.place')}
                value={values.place}
                onChange={(value) => set('place', value)}
                error={err('location.place') ?? err('location')}
                hint={t('requestForm.placeHint')}
                required
              />
              <TextField
                label={t('profile.village')}
                value={values.village}
                onChange={(event) => set('village', event.target.value)}
                error={err('location.village')}
              />
              <div className="checkbox-row">
                <input
                  id="use-override"
                  type="checkbox"
                  checked={useOverride}
                  onChange={(event) => setUseOverride(event.target.checked)}
                />
                <label htmlFor="use-override">
                  {t('requestForm.useOverride', { km: settings.data?.searchRadiusKm ?? 15 })}
                </label>
              </div>
              {useOverride && (
                <RadiusControl
                  label={t('requestForm.overrideRadius')}
                  value={values.radiusOverride}
                  onChange={(value) => set('radiusOverride', value)}
                  maxKm={maxKm}
                  error={errors.searchRadiusKm}
                />
              )}
            </>
          )}
          {step === 3 && (
            <>
              <TextField
                label={t('request.headcount')}
                type="number"
                inputMode="numeric"
                min={1}
                max={500}
                value={values.headcount}
                onChange={(event) => set('headcount', event.target.value)}
                error={err('headcountRequired')}
                required
              />
              <TextField
                label={t('requestForm.wageAmount')}
                type="number"
                inputMode="numeric"
                min={1}
                value={values.wageAmount}
                onChange={(event) => set('wageAmount', event.target.value)}
                error={err('wage.amount') ?? err('wage')}
                required
              />
              <SelectField
                label={t('requestForm.wageUnit')}
                value={values.wageUnit}
                onChange={(event) => set('wageUnit', event.target.value)}
                options={WAGE_UNITS.map((unit) => ({
                  value: unit,
                  label: t(
                    `wage.${unit === 'PER_DAY' ? 'perDay' : unit === 'PER_HOUR' ? 'perHour' : 'perTask'}`,
                  ),
                }))}
                error={err('wage.unit')}
              />
              <Notice kind="info">
                <p>{t('requestForm.wageInfo')}</p>
              </Notice>
            </>
          )}
          {step === 4 && (
            <>
              <TextAreaField
                label={t('requestForm.siteNotes')}
                hint={t('requestForm.siteNotesHint')}
                value={values.siteNotes}
                onChange={(event) => set('siteNotes', event.target.value)}
                error={err('siteNotes')}
                maxLength={1000}
                required
              />
              <TextAreaField
                label={t('requestForm.safetyNotes')}
                hint={t('requestForm.safetyNotesHint')}
                value={values.safetyNotes}
                onChange={(event) => set('safetyNotes', event.target.value)}
                error={err('safetyNotes')}
                maxLength={1000}
                required
              />
              <h3>{t('requestForm.review')}</h3>
              <dl className="facts">
                {summary.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value || '-'}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>
      </Card>
      <div className="inline-actions">
        {step > 0 && (
          <Button variant="secondary" onClick={() => setStep(step - 1)}>
            {t('common.back')}
          </Button>
        )}
        {!last && (
          <Button
            onClick={() => {
              if (validateCurrentStep()) setStep(step + 1);
            }}
          >
            {t('common.next')}
          </Button>
        )}
        {last && (
          <>
            {isDraft && (
              <Button variant="secondary" onClick={() => void persist(false)} busy={busy}>
                {t('requestForm.saveDraft')}
              </Button>
            )}
            <Button onClick={() => void persist(isDraft)} busy={busy}>
              {isDraft ? t('requestForm.publish') : t('requestForm.saveChanges')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
