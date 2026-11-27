import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CheckboxField, SelectField, TextField } from './components/form';
import { I18nProvider } from './i18n/I18nProvider';
import { anonymous, farmerUser, mockApi, renderApp, session, workerUser } from './test-utils';

describe('public shell', () => {
  it('opens in Kannada and switches to English with a labelled control', async () => {
    mockApi(anonymous);
    const user = userEvent.setup();
    renderApp('/');

    expect(await screen.findByRole('heading', { level: 1, name: /ಕೃಷಿ ಕೆಲಸ/ })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('kn-IN');

    await user.selectOptions(screen.getByLabelText('ಭಾಷೆ'), 'en-IN');
    expect(
      await screen.findByRole('heading', { level: 1, name: /farm work and farm workers/i }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en-IN');
    expect(window.localStorage.getItem('krishilink.locale')).toBe('en-IN');
  });

  it('has a skip link and a main landmark', async () => {
    mockApi(anonymous);
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'ಮುಖ್ಯ ವಿಷಯಕ್ಕೆ ಹೋಗಿ' })).toHaveAttribute(
      'href',
      '#main',
    );
    expect(screen.getByRole('main')).toBeInTheDocument();
  });

  it('redirects a signed-out visitor from a private page to sign in', async () => {
    mockApi(anonymous);
    renderApp('/farmer');
    expect(await screen.findByRole('heading', { level: 1, name: 'ಸೈನ್ ಇನ್' })).toBeInTheDocument();
  });
});

describe('sign in form', () => {
  it('shows an error tied to each empty field, then signs in', async () => {
    const { calls } = mockApi({
      ...anonymous,
      'POST /auth/login': () => ({ data: { accessToken: 'token', user: farmerUser } }),
      'GET /requests': () => ({ data: { items: [], needsLocation: false, radiusKm: null } }),
      'GET /notifications': () => ({ data: [] }),
    });
    window.localStorage.setItem('krishilink.locale', 'en-IN');
    const user = userEvent.setup();
    renderApp('/sign-in');

    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    const identifier = screen.getByLabelText(/Email or phone number/);
    expect(identifier).toHaveAttribute('aria-invalid', 'true');
    const message = document.getElementById(identifier.getAttribute('aria-describedby') ?? '');
    expect(message).toHaveTextContent('This field is required.');
    expect(message).toHaveAttribute('role', 'alert');
    expect(calls.some((call) => call.path === '/auth/login')).toBe(false);

    await user.type(identifier, 'farmer@test.local');
    await user.type(screen.getByLabelText(/^Password/), 'DemoPass123!');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'My work requests' }),
    ).toBeInTheDocument();
    expect(calls.find((call) => call.path === '/auth/login')?.body).toEqual({
      identifier: 'farmer@test.local',
      password: 'DemoPass123!',
    });
  });

  it('shows a clear message when the credentials are wrong', async () => {
    mockApi({
      ...anonymous,
      'POST /auth/login': () => ({
        status: 401,
        error: { code: 'UNAUTHENTICATED', messageKey: 'error.unauthenticated' },
      }),
    });
    window.localStorage.setItem('krishilink.locale', 'en-IN');
    const user = userEvent.setup();
    renderApp('/sign-in');
    await user.type(await screen.findByLabelText(/Email or phone number/), 'x@test.local');
    await user.type(screen.getByLabelText(/^Password/), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The email, phone or password is not correct.',
    );
  });
});

describe('registration', () => {
  it('requires the adult confirmation for workers but not for farmers', async () => {
    mockApi(anonymous);
    window.localStorage.setItem('krishilink.locale', 'en-IN');
    const user = userEvent.setup();
    renderApp('/register');

    expect(await screen.findByLabelText(/I am a/)).toHaveValue('FARMER');
    expect(screen.queryByLabelText(/18 years old/)).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/I am a/), 'WORKER');
    expect(screen.getByLabelText(/18 years old/)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Full name/), 'New Worker');
    await user.type(screen.getByLabelText(/^Email/), 'new@test.local');
    await user.type(screen.getByLabelText(/^Password/), 'LongEnough1');
    await user.click(screen.getByLabelText(/prototype terms/));
    await user.click(screen.getByLabelText(/privacy notice/));
    await user.click(screen.getByRole('button', { name: 'Create an account' }));

    const adult = screen.getByLabelText(/18 years old/);
    expect(adult).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(adult.getAttribute('aria-describedby') ?? '')).toHaveTextContent(
      'You must confirm that you are an adult (18 or older).',
    );
  });
});

describe('settings: search radius', () => {
  const settings = {
    'GET /users/me/settings': () => ({
      data: { searchRadiusKm: 15, defaultSearchRadiusKm: 15, maxSearchRadiusKm: 100 },
    }),
  };

  it('defaults to 15 km, rejects 0 and 101, and saves a valid custom value', async () => {
    const { calls } = mockApi({
      ...session(workerUser),
      ...settings,
      'PUT /users/me/settings': (body) => ({
        data: {
          searchRadiusKm: (body as { searchRadiusKm: number }).searchRadiusKm,
          defaultSearchRadiusKm: 15,
          maxSearchRadiusKm: 100,
        },
      }),
      'GET /auth/me': () => ({ data: workerUser }),
    });
    window.localStorage.setItem('krishilink.locale', 'en-IN');
    const user = userEvent.setup();
    renderApp('/settings');

    const custom = await screen.findByLabelText(/Custom radius in km/);
    expect(custom).toHaveValue(15);
    expect(screen.getByRole('button', { name: '15 km' })).toHaveAttribute('aria-pressed', 'true');

    for (const bad of ['0', '101']) {
      await user.clear(custom);
      await user.type(custom, bad);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(
        await screen.findByText('Search radius must be between 1 and 100 km.'),
      ).toBeInTheDocument();
      expect(custom).toHaveAttribute('aria-invalid', 'true');
    }
    expect(calls.some((call) => call.method === 'PUT')).toBe(false);

    await user.click(screen.getByRole('button', { name: '25 km' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Your search radius was saved.');
    expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ searchRadiusKm: 25 });
  });
});

describe('form fields', () => {
  it('associates the label, hint and error with the control', () => {
    render(
      <I18nProvider>
        <TextField
          label="Wage"
          hint="In rupees"
          error="Must be positive"
          required
          defaultValue=""
        />
        <SelectField label="Crop" options={[{ value: 'a', label: 'A' }]} placeholder="Choose" />
        <CheckboxField label="I agree" error="Required" />
      </I18nProvider>,
    );
    const wage = screen.getByLabelText(/Wage/);
    expect(wage).toHaveAttribute('aria-required', 'true');
    expect(wage).toHaveAttribute('aria-invalid', 'true');
    const describedBy = (wage.getAttribute('aria-describedby') ?? '').split(' ');
    expect(describedBy).toHaveLength(2);
    expect(document.getElementById(describedBy[0] ?? '')).toHaveTextContent('In rupees');
    expect(document.getElementById(describedBy[1] ?? '')).toHaveTextContent('Must be positive');

    expect(screen.getByLabelText('Crop')).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByRole('checkbox', { name: 'I agree' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });
});

describe('role-based navigation', () => {
  it('shows a worker the worker navigation only', async () => {
    mockApi({
      ...session(workerUser),
      'GET /requests': () => ({ data: { items: [], needsLocation: false, radiusKm: 15 } }),
      'GET /users/me/settings': () => ({
        data: { searchRadiusKm: 15, defaultSearchRadiusKm: 15, maxSearchRadiusKm: 100 },
      }),
    });
    window.localStorage.setItem('krishilink.locale', 'en-IN');
    renderApp('/worker/find-work');
    expect(await screen.findByRole('heading', { level: 1, name: 'Find work' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(nav).toHaveTextContent('My applications');
    expect(nav).not.toHaveTextContent('New work request');
  });

  it('sends a worker away from a farmer-only page', async () => {
    mockApi({
      ...session(workerUser),
      'GET /requests': () => ({ data: { items: [], needsLocation: false, radiusKm: 15 } }),
      'GET /users/me/settings': () => ({
        data: { searchRadiusKm: 15, defaultSearchRadiusKm: 15, maxSearchRadiusKm: 100 },
      }),
    });
    window.localStorage.setItem('krishilink.locale', 'en-IN');
    renderApp('/farmer');
    expect(await screen.findByRole('heading', { level: 1, name: 'Find work' })).toBeInTheDocument();
  });
});
