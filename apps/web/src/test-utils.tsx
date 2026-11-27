import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import type { UserDto } from '@krishilink/shared';
import { App } from './App';
import { setAccessToken } from './api/client';
import { AuthProvider } from './auth/AuthProvider';
import { ToastProvider } from './components/Toast';
import { I18nProvider } from './i18n/I18nProvider';

export const farmerUser: UserDto = {
  id: 'u1',
  role: 'FARMER',
  name: 'Test Farmer',
  email: 'farmer@test.local',
  phone: null,
  preferredLanguage: 'kn-IN',
  status: 'ACTIVE',
  isAdultConfirmed: false,
  adultConsentAt: null,
  searchRadiusKm: 15,
  profileComplete: true,
  hasLocation: true,
  safetyAcknowledgedAt: null,
  isDemo: false,
};

export const workerUser: UserDto = {
  ...farmerUser,
  id: 'u2',
  role: 'WORKER',
  name: 'Test Worker',
  isAdultConfirmed: true,
};

type Handler = (body: unknown) => {
  status?: number;
  data?: unknown;
  error?: { code: string; messageKey: string; details?: unknown };
};
export type Routes = Record<string, Handler>;

export interface FetchCall {
  method: string;
  path: string;
  body: unknown;
}

/** A fake fetch that answers `METHOD /path` (without the base URL) with API-shaped envelopes. */
export function mockApi(routes: Routes) {
  const calls: FetchCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const handler = routes[`${method} ${path}`];
    if (!handler) {
      return new Response(
        JSON.stringify({
          data: null,
          error: { code: 'NOT_FOUND', messageKey: 'error.notFound', details: null },
          meta: { requestId: 'test' },
        }),
        { status: 404 },
      );
    }
    const result = handler(body);
    const status = result.status ?? (result.error ? 400 : 200);
    return new Response(
      JSON.stringify({
        data: result.data ?? null,
        error: result.error ?? null,
        meta: { requestId: 'test' },
      }),
      { status },
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

export const session = (user: UserDto): Routes => ({
  'POST /auth/refresh': () => ({ data: { accessToken: 'token', user } }),
  'GET /notifications': () => ({ data: [] }),
});

export const anonymous: Routes = {
  'POST /auth/refresh': () => ({
    status: 401,
    error: { code: 'UNAUTHENTICATED', messageKey: 'error.unauthenticated' },
  }),
};

export function renderApp(route = '/') {
  setAccessToken(null);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <I18nProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[route]}>
          <ToastProvider>
            <AuthProvider>
              <App />
            </AuthProvider>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>,
  );
}
