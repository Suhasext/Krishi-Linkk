import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PLACES,
  SEARCH_RADIUS_MIN_KM,
  SEARCH_RADIUS_PRESETS_KM,
  type PlaceKey,
  type WorkRequestDto,
} from '@krishilink/shared';
import { useI18n } from '../i18n/I18nProvider';
import { useLabels } from '../lib/format';
import { translateKey } from '../lib/errors';
import { SelectField, TextField, type Option } from './form';
import { Button, StatusBadge } from './ui';

export function PlaceSelect({
  label,
  value,
  onChange,
  error,
  required,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
  hint?: string;
}) {
  const { t } = useI18n();
  const labels = useLabels();
  const options: Option[] = PLACES.map((place) => ({
    value: place.key,
    label: `${labels.place(place.key)} (${labels.district(place.district)})`,
  }));
  return (
    <SelectField
      label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as PlaceKey | '')}
      options={options}
      placeholder={t('common.choose')}
      error={error}
      required={required}
      hint={hint}
    />
  );
}

/** Radius presets (5, 10, 15, 25, 50 km) and a custom value between 1 and the maximum. */
export function RadiusControl({
  value,
  onChange,
  maxKm,
  error,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  maxKm: number;
  error?: string;
  label: string;
}) {
  const { t } = useI18n();
  const groupId = useId();
  return (
    <fieldset className="fieldset">
      <legend id={groupId}>{label}</legend>
      <div className="preset-row" role="group" aria-labelledby={groupId}>
        {SEARCH_RADIUS_PRESETS_KM.map((km) => (
          <Button
            key={km}
            variant={String(km) === value ? 'primary' : 'secondary'}
            aria-pressed={String(km) === value}
            onClick={() => onChange(String(km))}
          >
            {t('radius.km', { km })}
          </Button>
        ))}
      </div>
      <TextField
        label={t('radius.custom', { min: SEARCH_RADIUS_MIN_KM, max: maxKm })}
        type="number"
        inputMode="numeric"
        min={SEARCH_RADIUS_MIN_KM}
        max={maxKm}
        step={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        error={
          error ? translateKey(t, error, { min: SEARCH_RADIUS_MIN_KM, max: maxKm }) : undefined
        }
      />
    </fieldset>
  );
}

/** One request as a card. `to` makes the title a link. */
export function RequestCard({
  request,
  to,
  showDistance,
  footer,
}: {
  request: WorkRequestDto;
  to?: string;
  showDistance?: boolean;
  footer?: React.ReactNode;
}) {
  const { t } = useI18n();
  const labels = useLabels();
  const title = to ? <Link to={to}>{request.title}</Link> : request.title;
  return (
    <article className="card request-card">
      <header className="card-header">
        <h3>{title}</h3>
        <StatusBadge status={request.status} label={labels.requestStatus(request.status)} />
      </header>
      <dl className="facts">
        <div>
          <dt>{t('request.cropTask')}</dt>
          <dd>
            {labels.crop(request.cropId)} / {labels.task(request.taskId)}
          </dd>
        </div>
        <div>
          <dt>{t('request.dates')}</dt>
          <dd>{labels.dateRange(request.startDate, request.endDate)}</dd>
        </div>
        <div>
          <dt>{t('request.hours')}</dt>
          <dd>{labels.hours(request.startTime, request.endTime)}</dd>
        </div>
        <div>
          <dt>{t('request.wage')}</dt>
          <dd>{labels.wage(request.wage)}</dd>
        </div>
        <div>
          <dt>{t('request.location')}</dt>
          <dd>{labels.location(request.location)}</dd>
        </div>
        <div>
          <dt>{t('request.slots')}</dt>
          <dd>
            {t('request.slotsValue', {
              filled: request.filledCount,
              required: request.headcountRequired ?? 0,
            })}
          </dd>
        </div>
        {showDistance && request.distanceKm !== undefined && (
          <div>
            <dt>{t('request.distance')}</dt>
            <dd>{t('radius.km', { km: request.distanceKm })}</dd>
          </div>
        )}
      </dl>
      {footer && <footer className="card-footer">{footer}</footer>}
    </article>
  );
}

/** Small controlled state hook for text inputs bound to a record of strings. */
export function useFormState<T extends Record<string, string>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const set = <K extends keyof T>(key: K, value: T[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  return { values, set, setValues };
}
