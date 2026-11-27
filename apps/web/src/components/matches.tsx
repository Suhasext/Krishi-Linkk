import { useState, type ReactNode } from 'react';
import type { MatchDto, MatchListDto, MessageKey } from '@krishilink/shared';
import { useGet } from '../api/hooks';
import { useI18n } from '../i18n/I18nProvider';
import { describeError } from '../lib/errors';
import { useLabels } from '../lib/format';
import { RadiusControl } from './domain';
import { Button, EmptyState, ErrorState, Loading, Notice } from './ui';

/**
 * Owner-side nearby matches. A search radius entered here applies to this search only and
 * never changes the saved default.
 */
export function MatchesPanel({
  requestId,
  maxKm,
  renderAction,
}: {
  requestId: string;
  maxKm: number;
  renderAction: (match: MatchDto) => ReactNode;
}) {
  const { t } = useI18n();
  const labels = useLabels();
  const [draft, setDraft] = useState('');
  const [applied, setApplied] = useState<number | undefined>();
  const [fieldError, setFieldError] = useState<string | undefined>();

  const { data, isLoading, error, refetch } = useGet<MatchListDto>(
    `/requests/${requestId}/matches`,
    {
      maxDistanceKm: applied,
    },
  );

  function search() {
    if (draft.trim() === '') {
      setApplied(undefined);
      setFieldError(undefined);
      return;
    }
    const value = Number(draft);
    if (!Number.isFinite(value)) return setFieldError('validation.radius.type');
    if (value < 1 || value > maxKm) return setFieldError('validation.radius.range');
    setFieldError(undefined);
    setApplied(value);
  }

  return (
    <div className="stack">
      <details className="card">
        <summary>{t('matches.changeRadius')}</summary>
        <p className="hint">{t('matches.radiusOnlyThisSearch')}</p>
        <RadiusControl
          label={t('matches.radiusLabel')}
          value={draft}
          onChange={setDraft}
          maxKm={maxKm}
          error={fieldError}
        />
        <div className="inline-actions">
          <Button onClick={search}>{t('matches.search')}</Button>
          {applied !== undefined && (
            <Button
              variant="secondary"
              onClick={() => {
                setApplied(undefined);
                setDraft('');
              }}
            >
              {t('matches.resetRadius')}
            </Button>
          )}
        </div>
      </details>

      {isLoading && <Loading />}
      {error && <ErrorState message={describeError(t, error)} onRetry={() => void refetch()} />}
      {data && (
        <>
          <p role="status">{t('matches.within', { km: data.radiusKm })}</p>
          {data.needsLocation && (
            <Notice kind="warning">
              <p>{t('matches.needsLocation')}</p>
            </Notice>
          )}
          {!data.needsLocation && data.items.length === 0 && (
            <EmptyState>{t('matches.empty', { km: data.radiusKm })}</EmptyState>
          )}
          <ul className="plain-list">
            {data.items.map((match) => (
              <li key={match.workerUserId} className="card match-card">
                <header className="card-header">
                  <h3>{match.name}</h3>
                  <span
                    className="score"
                    aria-label={t('matches.scoreLabel', { score: match.score })}
                  >
                    {t('matches.score', { score: match.score })}
                  </span>
                </header>
                <p>
                  {t('matches.distanceAway', { km: match.distanceKm })}
                  {match.proficiency && ` · ${labels.proficiency(match.proficiency)}`}
                  {match.languages.length > 0 &&
                    ` · ${match.languages.map((code) => labels.language(code)).join(', ')}`}
                </p>
                <details>
                  <summary>{t('matches.why')}</summary>
                  <ul>
                    {match.factors.map((factor) => (
                      <li key={factor.factor}>
                        <strong>
                          {t(`match.factor.${factor.factor}` as MessageKey)}: {factor.points}/
                          {factor.max}
                        </strong>{' '}
                        {t(factor.detailKey, factor.params ?? {})}
                      </li>
                    ))}
                  </ul>
                </details>
                <div className="inline-actions">{renderAction(match)}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
