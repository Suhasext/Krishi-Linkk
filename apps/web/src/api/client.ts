import type { ApiEnvelope, AuthResultDto } from '@krishilink/shared';

const BASE: string = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

let accessToken: string | null = null;
export const setAccessToken = (token: string | null): void => {
  accessToken = token;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly messageKey: string,
    readonly details: unknown,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Query;
  /** Internal: set once a refresh has already been attempted for this call. */
  retried?: boolean;
}

function buildUrl(path: string, query?: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const suffix = params.toString();
  return `${BASE}${path}${suffix ? `?${suffix}` : ''}`;
}

let refreshing: Promise<AuthResultDto | null> | null = null;

/** Exchanges the httpOnly refresh cookie for a new access token. Calls are shared while in flight. */
export function refreshSession(): Promise<AuthResultDto | null> {
  refreshing ??= (async () => {
    try {
      const response = await fetch(buildUrl('/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) {
        setAccessToken(null);
        return null;
      }
      const envelope = (await response.json()) as ApiEnvelope<AuthResultDto>;
      if (envelope.error) return null;
      setAccessToken(envelope.data.accessToken);
      return envelope.data;
    } catch {
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method: options.method ?? 'GET',
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'error.network', null);
  }

  if (response.status === 401 && accessToken && !options.retried && !path.startsWith('/auth/')) {
    const session = await refreshSession();
    if (session) return api<T>(path, { ...options, retried: true });
  }

  let envelope: ApiEnvelope<T>;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(response.status, 'INTERNAL_ERROR', 'error.internal', null);
  }
  if (envelope.error) {
    throw new ApiError(
      response.status,
      envelope.error.code,
      envelope.error.messageKey,
      envelope.error.details,
    );
  }
  return envelope.data;
}
