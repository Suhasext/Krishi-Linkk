import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthResultDto, Locale, LoginInput, RegisterInput, UserDto } from '@krishilink/shared';
import { api, refreshSession, setAccessToken } from '../api/client';
import { useI18n } from '../i18n/I18nProvider';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: Status;
  user: UserDto | null;
  login: (input: LoginInput) => Promise<UserDto>;
  register: (
    input: Omit<RegisterInput, 'preferredLanguage'> & { preferredLanguage?: Locale },
  ) => Promise<UserDto>;
  logout: () => Promise<void>;
  reloadUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<UserDto | null>(null);
  const queryClient = useQueryClient();
  const { locale } = useI18n();

  const accept = useCallback((result: AuthResultDto): UserDto => {
    setAccessToken(result.accessToken);
    setUser(result.user);
    setStatus('authenticated');
    return result.user;
  }, []);

  // Restore the session from the httpOnly refresh cookie when the app loads.
  useEffect(() => {
    let active = true;
    void refreshSession().then((result) => {
      if (!active) return;
      if (result) accept(result);
      else setStatus('anonymous');
    });
    return () => {
      active = false;
    };
  }, [accept]);

  const login = useCallback(
    async (input: LoginInput) =>
      accept(await api<AuthResultDto>('/auth/login', { method: 'POST', body: input })),
    [accept],
  );

  const register = useCallback(
    async (input: Omit<RegisterInput, 'preferredLanguage'> & { preferredLanguage?: Locale }) =>
      accept(
        await api<AuthResultDto>('/auth/register', {
          method: 'POST',
          // The language chosen in the header is the account's preferred language.
          body: { ...input, preferredLanguage: locale },
        }),
      ),
    [accept, locale],
  );

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      setAccessToken(null);
      setUser(null);
      setStatus('anonymous');
      queryClient.clear();
    }
  }, [queryClient]);

  const reloadUser = useCallback(async () => {
    setUser(await api<UserDto>('/auth/me'));
  }, []);

  const value = useMemo(
    () => ({ status, user, login, register, logout, reloadUser }),
    [status, user, login, register, logout, reloadUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

export function homePathFor(role: UserDto['role']): string {
  switch (role) {
    case 'FARMER':
      return '/farmer';
    case 'WORKER':
      return '/worker/find-work';
    case 'COORDINATOR':
      return '/coordinator';
    default:
      return '/admin';
  }
}
