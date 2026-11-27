import { useEffect, useState, type FormEvent } from 'react';
import {
  CROP_KEYS,
  LANGUAGE_CODES,
  TASK_KEYS,
  TRANSPORTS,
  PROFICIENCIES,
  WAGE_UNITS,
  CONTACT_METHODS,
  coordinatorProfileSchema,
  farmProfileSchema,
  workerProfileSchema,
  type CoordinatorProfileDto,
  type FarmProfileDto,
  type WorkerProfileDto,
} from '@krishilink/shared';
import { useGet, useSend } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { CheckboxField, CheckboxGroup, SelectField, TextField } from '../components/form';
import { PlaceSelect } from '../components/domain';
import { useToast } from '../components/Toast';
import { Button, Card, ErrorState, Loading, Notice, PageHeader } from '../components/ui';
import { useI18n } from '../i18n/I18nProvider';
import { describeError, fieldErrorsFromApi, fieldErrorsFromZod, translateKey } from '../lib/errors';
import { useLabels } from '../lib/format';

interface SkillRow {
  cropId: string;
  taskId: string;
  proficiency: string;
}
interface AvailabilityRow {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
}

function ConsentSection() {
  const { t } = useI18n();
  const { user, reloadUser } = useAuth();
  const toast = useToast();
  const [adult, setAdult] = useState(false);
  const [safety, setSafety] = useState(false);
  const send = useSend<{ adultConfirmed?: true; safetyAcknowledged?: true }>(
    'POST',
    '/users/me/consents',
  );
  if (!user) return null;

  const needsAdult = !user.isAdultConfirmed && user.role !== 'FARMER';
  const needsSafety = user.role === 'WORKER' && !user.safetyAcknowledgedAt;

  async function save() {
    const body: { adultConfirmed?: true; safetyAcknowledged?: true } = {};
    if (adult) body.adultConfirmed = true;
    if (safety) body.safetyAcknowledged = true;
    if (!body.adultConfirmed && !body.safetyAcknowledged) return;
    try {
      await send.mutateAsync(body);
      await reloadUser();
      toast.show(t('profile.consentSaved'));
    } catch (error) {
      toast.show(describeError(t, error), 'error');
    }
  }

  return (
    <Card>
      <h2>{t('profile.consentTitle')}</h2>
      {user.isAdultConfirmed && user.adultConsentAt && <p>{t('profile.adultRecorded')}</p>}
      {user.role === 'WORKER' && user.safetyAcknowledgedAt && <p>{t('profile.safetyRecorded')}</p>}
      {needsAdult && (
        <CheckboxField
          label={t('auth.adultConfirm')}
          checked={adult}
          onChange={(event) => setAdult(event.target.checked)}
        />
      )}
      {needsSafety && (
        <>
          <Notice kind="warning">
            <p>{t('profile.safetyText')}</p>
          </Notice>
          <CheckboxField
            label={t('profile.safetyAck')}
            checked={safety}
            onChange={(event) => setSafety(event.target.checked)}
          />
        </>
      )}
      {(needsAdult || needsSafety) && (
        <Button onClick={() => void save()} busy={send.isPending} disabled={!adult && !safety}>
          {t('common.save')}
        </Button>
      )}
    </Card>
  );
}

function WorkerForm({ profile }: { profile: WorkerProfileDto }) {
  const { t } = useI18n();
  const labels = useLabels();
  const toast = useToast();
  const { reloadUser } = useAuth();
  const send = useSend<unknown, WorkerProfileDto>('PUT', '/users/me/profile');

  const [skills, setSkills] = useState<SkillRow[]>(profile.skills);
  const [place, setPlace] = useState(profile.homeArea?.place ?? '');
  const [village, setVillage] = useState(profile.homeArea?.village ?? '');
  const [languages, setLanguages] = useState<string[]>(profile.languages);
  const [availability, setAvailability] = useState<AvailabilityRow[]>(profile.availability);
  const [wageAmount, setWageAmount] = useState(profile.wagePreference?.amount?.toString() ?? '');
  const [wageUnit, setWageUnit] = useState(profile.wagePreference?.unit ?? 'PER_DAY');
  const [transport, setTransport] = useState<string>(profile.transport);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const err = (key: string) => (errors[key] ? translateKey(t, errors[key]) : undefined);
  const updateSkill = (index: number, patch: Partial<SkillRow>) =>
    setSkills((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const updateAvailability = (index: number, patch: Partial<AvailabilityRow>) =>
    setAvailability((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const candidate = {
      skills,
      homeArea: place ? { place, village: village || undefined } : null,
      languages,
      availability,
      wagePreference: wageAmount ? { amount: Number(wageAmount), unit: wageUnit } : null,
      transport,
    };
    const parsed = workerProfileSchema.safeParse(candidate);
    if (!parsed.success) {
      setErrors(fieldErrorsFromZod(parsed.error));
      return;
    }
    setErrors({});
    try {
      await send.mutateAsync(parsed.data);
      await reloadUser();
      toast.show(t('profile.saved'));
    } catch (error) {
      const fromApi = fieldErrorsFromApi(error);
      if (Object.keys(fromApi).length > 0) setErrors(fromApi);
      else toast.show(describeError(t, error), 'error');
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="form">
      <Card>
        <h2>{t('profile.homeTitle')}</h2>
        <Notice kind="info">
          <p>{t('profile.homePrivacy')}</p>
        </Notice>
        <PlaceSelect
          label={t('profile.homePlace')}
          value={place}
          onChange={setPlace}
          error={err('homeArea.place')}
          required
        />
        <TextField
          label={t('profile.village')}
          value={village}
          onChange={(event) => setVillage(event.target.value)}
          error={err('homeArea.village')}
        />
      </Card>

      <Card>
        <h2>{t('profile.skillsTitle')}</h2>
        {err('skills') && (
          <p className="field-error" role="alert">
            {err('skills')}
          </p>
        )}
        {skills.length === 0 && <p className="hint">{t('profile.noSkills')}</p>}
        {skills.map((skill, index) => (
          <div
            key={index}
            className="row-group"
            role="group"
            aria-label={t('profile.skillN', { n: index + 1 })}
          >
            <SelectField
              label={t('profile.crop')}
              value={skill.cropId}
              onChange={(event) => updateSkill(index, { cropId: event.target.value })}
              options={CROP_KEYS.map((key) => ({ value: key, label: labels.crop(key) }))}
              placeholder={t('common.choose')}
              error={err(`skills.${index}.cropId`)}
            />
            <SelectField
              label={t('profile.task')}
              value={skill.taskId}
              onChange={(event) => updateSkill(index, { taskId: event.target.value })}
              options={TASK_KEYS.map((key) => ({ value: key, label: labels.task(key) }))}
              placeholder={t('common.choose')}
              error={err(`skills.${index}.taskId`)}
            />
            <SelectField
              label={t('profile.proficiency')}
              value={skill.proficiency}
              onChange={(event) => updateSkill(index, { proficiency: event.target.value })}
              options={PROFICIENCIES.map((key) => ({ value: key, label: labels.proficiency(key) }))}
              placeholder={t('common.choose')}
              error={err(`skills.${index}.proficiency`)}
            />
            <Button
              variant="link"
              onClick={() => setSkills((rows) => rows.filter((_, i) => i !== index))}
            >
              {t('common.remove')}
            </Button>
          </div>
        ))}
        <Button
          variant="secondary"
          onClick={() =>
            setSkills((rows) => [...rows, { cropId: '', taskId: '', proficiency: 'BEGINNER' }])
          }
        >
          {t('profile.addSkill')}
        </Button>
      </Card>

      <Card>
        <h2>{t('profile.languagesTitle')}</h2>
        <CheckboxGroup
          legend={t('profile.languages')}
          options={LANGUAGE_CODES.map((code) => ({ value: code, label: labels.language(code) }))}
          selected={languages}
          onChange={setLanguages}
          error={err('languages')}
        />
      </Card>

      <Card>
        <h2>{t('profile.availabilityTitle')}</h2>
        {availability.map((row, index) => (
          <div
            key={index}
            className="row-group"
            role="group"
            aria-label={t('profile.windowN', { n: index + 1 })}
          >
            <TextField
              label={t('profile.fromDate')}
              type="date"
              value={row.startDate}
              onChange={(event) => updateAvailability(index, { startDate: event.target.value })}
              error={err(`availability.${index}.startDate`)}
            />
            <TextField
              label={t('profile.toDate')}
              type="date"
              value={row.endDate}
              onChange={(event) => updateAvailability(index, { endDate: event.target.value })}
              error={err(`availability.${index}.endDate`)}
            />
            <TextField
              label={t('profile.fromTime')}
              type="time"
              value={row.startTime}
              onChange={(event) => updateAvailability(index, { startTime: event.target.value })}
              error={err(`availability.${index}.startTime`)}
            />
            <TextField
              label={t('profile.toTime')}
              type="time"
              value={row.endTime}
              onChange={(event) => updateAvailability(index, { endTime: event.target.value })}
              error={err(`availability.${index}.endTime`) ?? err(`availability.${index}`)}
            />
            <Button
              variant="link"
              onClick={() => setAvailability((rows) => rows.filter((_, i) => i !== index))}
            >
              {t('common.remove')}
            </Button>
          </div>
        ))}
        <Button
          variant="secondary"
          onClick={() =>
            setAvailability((rows) => [
              ...rows,
              { startDate: '', endDate: '', startTime: '08:00', endTime: '16:00' },
            ])
          }
        >
          {t('profile.addWindow')}
        </Button>
      </Card>

      <Card>
        <h2>{t('profile.wageTransportTitle')}</h2>
        <div className="row-group">
          <TextField
            label={t('profile.wageAmount')}
            type="number"
            inputMode="numeric"
            min={1}
            value={wageAmount}
            onChange={(event) => setWageAmount(event.target.value)}
            error={err('wagePreference.amount')}
          />
          <SelectField
            label={t('profile.wageUnit')}
            value={wageUnit}
            onChange={(event) => setWageUnit(event.target.value as typeof wageUnit)}
            options={WAGE_UNITS.map((unit) => ({
              value: unit,
              label: t(
                `wage.${unit === 'PER_DAY' ? 'perDay' : unit === 'PER_HOUR' ? 'perHour' : 'perTask'}`,
              ),
            }))}
          />
          <SelectField
            label={t('profile.transport')}
            value={transport}
            onChange={(event) => setTransport(event.target.value)}
            options={TRANSPORTS.map((key) => ({ value: key, label: labels.transport(key) }))}
          />
        </div>
      </Card>

      <Button type="submit" busy={send.isPending}>
        {t('common.save')}
      </Button>
    </form>
  );
}

function FarmerForm({ profile }: { profile: FarmProfileDto }) {
  const { t } = useI18n();
  const labels = useLabels();
  const toast = useToast();
  const { reloadUser } = useAuth();
  const send = useSend<unknown, FarmProfileDto>('PUT', '/users/me/profile');
  const [farmName, setFarmName] = useState(profile.farmName);
  const [crops, setCrops] = useState<string[]>(profile.crops);
  const [place, setPlace] = useState(profile.location?.place ?? '');
  const [village, setVillage] = useState(profile.location?.village ?? '');
  const [contact, setContact] = useState<string>(profile.preferredContact);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const err = (key: string) => (errors[key] ? translateKey(t, errors[key]) : undefined);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = farmProfileSchema.safeParse({
      farmName,
      crops,
      location: place ? { place, village: village || undefined } : null,
      preferredContact: contact,
    });
    if (!parsed.success) {
      setErrors(fieldErrorsFromZod(parsed.error));
      return;
    }
    setErrors({});
    try {
      await send.mutateAsync(parsed.data);
      await reloadUser();
      toast.show(t('profile.saved'));
    } catch (error) {
      const fromApi = fieldErrorsFromApi(error);
      if (Object.keys(fromApi).length > 0) setErrors(fromApi);
      else toast.show(describeError(t, error), 'error');
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="form">
      <Card>
        <TextField
          label={t('profile.farmName')}
          value={farmName}
          onChange={(event) => setFarmName(event.target.value)}
          error={err('farmName')}
          required
        />
        <CheckboxGroup
          legend={t('profile.farmCrops')}
          options={CROP_KEYS.map((key) => ({ value: key, label: labels.crop(key) }))}
          selected={crops}
          onChange={setCrops}
          error={err('crops')}
        />
        <PlaceSelect
          label={t('profile.farmPlace')}
          value={place}
          onChange={setPlace}
          error={err('location.place')}
        />
        <TextField
          label={t('profile.village')}
          value={village}
          onChange={(event) => setVillage(event.target.value)}
        />
        <SelectField
          label={t('profile.contact')}
          value={contact}
          onChange={(event) => setContact(event.target.value)}
          options={CONTACT_METHODS.map((method) => ({
            value: method,
            label: t(`contact.${method}`),
          }))}
        />
      </Card>
      <Button type="submit" busy={send.isPending}>
        {t('common.save')}
      </Button>
    </form>
  );
}

function CoordinatorForm({ profile }: { profile: CoordinatorProfileDto }) {
  const { t } = useI18n();
  const toast = useToast();
  const { reloadUser } = useAuth();
  const send = useSend<unknown, CoordinatorProfileDto>('PUT', '/users/me/profile');
  const [organizationName, setOrganizationName] = useState(profile.organizationName);
  const [place, setPlace] = useState(profile.baseLocation?.place ?? '');
  const [village, setVillage] = useState(profile.baseLocation?.village ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const err = (key: string) => (errors[key] ? translateKey(t, errors[key]) : undefined);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = coordinatorProfileSchema.safeParse({
      organizationName,
      baseLocation: place ? { place, village: village || undefined } : null,
    });
    if (!parsed.success) {
      setErrors(fieldErrorsFromZod(parsed.error));
      return;
    }
    setErrors({});
    try {
      await send.mutateAsync(parsed.data);
      await reloadUser();
      toast.show(t('profile.saved'));
    } catch (error) {
      const fromApi = fieldErrorsFromApi(error);
      if (Object.keys(fromApi).length > 0) setErrors(fromApi);
      else toast.show(describeError(t, error), 'error');
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="form">
      <Card>
        <TextField
          label={t('profile.organization')}
          value={organizationName}
          onChange={(event) => setOrganizationName(event.target.value)}
          error={err('organizationName')}
          required
        />
        <PlaceSelect
          label={t('profile.basePlace')}
          value={place}
          onChange={setPlace}
          error={err('baseLocation.place')}
          required
        />
        <TextField
          label={t('profile.village')}
          value={village}
          onChange={(event) => setVillage(event.target.value)}
        />
      </Card>
      <Button type="submit" busy={send.isPending}>
        {t('common.save')}
      </Button>
    </form>
  );
}

export function ProfilePage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { data, isLoading, error, refetch } = useGet<
    WorkerProfileDto | FarmProfileDto | CoordinatorProfileDto
  >('/users/me/profile');
  // Reset the form when fresh data arrives (for example after a save).
  const [version, setVersion] = useState(0);
  useEffect(() => setVersion((current) => current + 1), [data]);

  if (isLoading) return <Loading />;
  if (error || !data || !user) {
    return <ErrorState message={describeError(t, error)} onRetry={() => void refetch()} />;
  }

  return (
    <div className="stack">
      <PageHeader title={t('profile.title')} subtitle={t('profile.subtitle')} />
      {'hasLocation' in data && !data.hasLocation && (
        <Notice kind="warning" role="status">
          <p>{t('profile.addLocationPrompt')}</p>
        </Notice>
      )}
      <ConsentSection />
      {user.role === 'WORKER' && <WorkerForm key={version} profile={data as WorkerProfileDto} />}
      {user.role === 'FARMER' && <FarmerForm key={version} profile={data as FarmProfileDto} />}
      {user.role === 'COORDINATOR' && (
        <CoordinatorForm key={version} profile={data as CoordinatorProfileDto} />
      )}
    </div>
  );
}
