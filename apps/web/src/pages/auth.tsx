import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { loginSchema, registerSchema } from '@krishilink/shared';
import { ApiError } from '../api/client';
import { homePathFor, useAuth } from '../auth/AuthProvider';
import { CheckboxField, SelectField, TextField } from '../components/form';
import { Button, Card, Notice } from '../components/ui';
import { useI18n } from '../i18n/I18nProvider';
import { describeError, fieldErrorsFromApi, fieldErrorsFromZod, translateKey } from '../lib/errors';

export function LandingPage() {
  const { t } = useI18n();
  const { status, user } = useAuth();
  return (
    <div className="landing">
      <section className="hero">
        <h1>{t('landing.headline')}</h1>
        <p className="lead">{t('app.tagline')}</p>
        <div className="hero-actions">
          {status === 'authenticated' && user ? (
            <Link className="btn btn-primary" to={homePathFor(user.role)}>
              {t('nav.dashboard')}
            </Link>
          ) : (
            <>
              <Link className="btn btn-primary" to="/register">
                {t('auth.register')}
              </Link>
              <Link className="btn btn-secondary" to="/sign-in">
                {t('auth.signIn')}
              </Link>
            </>
          )}
        </div>
      </section>
      <section className="feature-grid" aria-label={t('landing.featuresLabel')}>
        {(['farmer', 'worker', 'coordinator'] as const).map((role) => (
          <Card key={role}>
            <h2>{t(`landing.${role}.title`)}</h2>
            <p>{t(`landing.${role}.body`)}</p>
          </Card>
        ))}
      </section>
      <Notice kind="info">
        <p>{t('landing.nearby')}</p>
      </Notice>
    </div>
  );
}

export function SignInPage() {
  const { t } = useI18n();
  const { login, status, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === 'authenticated' && user) return <Navigate to={homePathFor(user.role)} replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const parsed = loginSchema.safeParse({ identifier, password });
    if (!parsed.success) {
      setErrors(fieldErrorsFromZod(parsed.error));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const signedIn = await login(parsed.data);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from ?? homePathFor(signedIn.role), { replace: true });
    } catch (error) {
      setFormError(
        error instanceof ApiError && error.code === 'UNAUTHENTICATED'
          ? t('auth.invalidCredentials')
          : describeError(t, error),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="narrow">
      <h1>{t('auth.signIn')}</h1>
      <form onSubmit={(event) => void submit(event)} noValidate className="form">
        {formError && (
          <Notice kind="error" role="alert">
            {formError}
          </Notice>
        )}
        <TextField
          label={t('auth.identifier')}
          autoComplete="username"
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          error={errors.identifier ? translateKey(t, errors.identifier) : undefined}
          required
        />
        <TextField
          label={t('auth.password')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password ? translateKey(t, errors.password) : undefined}
          required
        />
        <Button type="submit" busy={busy}>
          {t('auth.signIn')}
        </Button>
      </form>
      <p>
        <Link to="/forgot-password">{t('auth.forgot')}</Link>
        {' · '}
        <Link to="/register">{t('auth.noAccount')}</Link>
      </p>
    </div>
  );
}

export function ForgotPasswordPage() {
  const { t } = useI18n();
  const [identifier, setIdentifier] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | undefined>();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!identifier.trim()) {
      setError(t('validation.required'));
      return;
    }
    setError(undefined);
    setSent(true);
  }

  return (
    <div className="narrow">
      <h1>{t('auth.forgot')}</h1>
      <Notice kind="info">
        <p>{t('auth.forgotPrototype')}</p>
      </Notice>
      <form onSubmit={submit} noValidate className="form">
        <TextField
          label={t('auth.identifier')}
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          error={error}
          required
        />
        <Button type="submit">{t('auth.sendReset')}</Button>
      </form>
      {sent && (
        <Notice kind="success" role="status">
          <p>{t('auth.resetSent')}</p>
        </Notice>
      )}
    </div>
  );
}

export function RegisterPage() {
  const { t } = useI18n();
  const { register, status, user } = useAuth();
  const navigate = useNavigate();
  const [values, setValues] = useState({
    role: 'FARMER',
    name: '',
    email: '',
    phone: '',
    password: '',
    adultConfirmed: false,
    termsAccepted: false,
    privacyAccepted: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === 'authenticated' && user) return <Navigate to={homePathFor(user.role)} replace />;

  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const needsAdult = values.role === 'WORKER' || values.role === 'COORDINATOR';
  const err = (key: string) => (errors[key] ? translateKey(t, errors[key]) : undefined);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const candidate = {
      role: values.role,
      name: values.name,
      email: values.email.trim() || undefined,
      phone: values.phone.trim() || undefined,
      password: values.password,
      preferredLanguage: 'kn-IN',
      adultConfirmed: values.adultConfirmed,
      termsAccepted: values.termsAccepted,
      privacyAccepted: values.privacyAccepted,
    };
    const parsed = registerSchema.safeParse(candidate);
    if (!parsed.success) {
      setErrors(fieldErrorsFromZod(parsed.error));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const created = await register(parsed.data);
      navigate(created.role === 'FARMER' ? homePathFor(created.role) : '/profile', {
        replace: true,
      });
    } catch (error) {
      const fromApi = fieldErrorsFromApi(error);
      if (Object.keys(fromApi).length > 0) setErrors(fromApi);
      else setFormError(describeError(t, error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="narrow">
      <h1>{t('auth.register')}</h1>
      <form onSubmit={(event) => void submit(event)} noValidate className="form">
        {formError && (
          <Notice kind="error" role="alert">
            {formError}
          </Notice>
        )}
        <SelectField
          label={t('auth.role')}
          value={values.role}
          onChange={(event) => set('role', event.target.value)}
          options={(['FARMER', 'WORKER', 'COORDINATOR'] as const).map((role) => ({
            value: role,
            label: t(`role.${role}`),
          }))}
          error={err('role')}
          required
        />
        <TextField
          label={t('auth.name')}
          autoComplete="name"
          value={values.name}
          onChange={(event) => set('name', event.target.value)}
          error={err('name')}
          required
        />
        <TextField
          label={t('auth.email')}
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={(event) => set('email', event.target.value)}
          error={err('email')}
          hint={t('auth.contactHint')}
        />
        <TextField
          label={t('auth.phone')}
          type="tel"
          autoComplete="tel"
          value={values.phone}
          onChange={(event) => set('phone', event.target.value)}
          error={err('phone')}
        />
        <TextField
          label={t('auth.password')}
          type="password"
          autoComplete="new-password"
          value={values.password}
          onChange={(event) => set('password', event.target.value)}
          error={err('password')}
          hint={t('auth.passwordHint')}
          required
        />
        {needsAdult && (
          <CheckboxField
            label={t('auth.adultConfirm')}
            checked={values.adultConfirmed}
            onChange={(event) => set('adultConfirmed', event.target.checked)}
            error={err('adultConfirmed')}
          />
        )}
        <CheckboxField
          label={t('auth.terms')}
          checked={values.termsAccepted}
          onChange={(event) => set('termsAccepted', event.target.checked)}
          error={err('termsAccepted')}
        />
        <CheckboxField
          label={t('auth.privacy')}
          checked={values.privacyAccepted}
          onChange={(event) => set('privacyAccepted', event.target.checked)}
          error={err('privacyAccepted')}
        />
        <Notice kind="info">
          <p>{t('auth.noSensitiveData')}</p>
        </Notice>
        <Button type="submit" busy={busy}>
          {t('auth.register')}
        </Button>
      </form>
      <p>
        <Link to="/sign-in">{t('auth.haveAccount')}</Link>
      </p>
    </div>
  );
}
