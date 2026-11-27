import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LOCALES, type Locale, type MessageKey, type NotificationDto } from '@krishilink/shared';
import { useGet } from '../api/hooks';
import { homePathFor, useAuth } from '../auth/AuthProvider';
import { useI18n } from '../i18n/I18nProvider';
import { Button } from './ui';

const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true';

interface NavItem {
  to: string;
  label: MessageKey;
}

const NAV: Record<string, NavItem[]> = {
  FARMER: [
    { to: '/farmer', label: 'nav.dashboard' },
    { to: '/farmer/requests/new', label: 'nav.newRequest' },
    { to: '/calendar', label: 'nav.calendar' },
  ],
  WORKER: [
    { to: '/worker/find-work', label: 'nav.findWork' },
    { to: '/worker/applications', label: 'nav.applications' },
    { to: '/calendar', label: 'nav.calendar' },
  ],
  COORDINATOR: [
    { to: '/coordinator', label: 'nav.dashboard' },
    { to: '/coordinator/groups/new', label: 'nav.newGroup' },
    { to: '/calendar', label: 'nav.calendar' },
  ],
  ADMIN: [{ to: '/admin', label: 'nav.admin' }],
};

export function DemoBanner() {
  const { t } = useI18n();
  if (!isDemoMode) return null;
  return (
    <div className="demo-banner" role="note">
      {t('app.demoBanner')}
    </div>
  );
}

export function LocaleSwitch() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div className="locale-switch">
      <label htmlFor="locale-select">{t('locale.label')}</label>
      <select
        id="locale-select"
        value={locale}
        onChange={(event) => setLocale(event.target.value as Locale)}
      >
        {LOCALES.map((option) => (
          <option key={option} value={option}>
            {t(`locale.${option}`)}
          </option>
        ))}
      </select>
    </div>
  );
}

function UnreadCount() {
  const { t } = useI18n();
  const { data } = useGet<NotificationDto[]>('/notifications');
  const unread = data?.filter((item) => !item.read).length ?? 0;
  return (
    <NavLink to="/notifications" className="nav-link">
      {t('nav.notifications')}
      {unread > 0 && (
        <span className="count-pill" aria-label={t('notifications.unread', { count: unread })}>
          {unread}
        </span>
      )}
    </NavLink>
  );
}

export function Shell() {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const items = user ? (NAV[user.role] ?? []) : [];

  return (
    <>
      <a className="skip-link" href="#main">
        {t('app.skipToContent')}
      </a>
      <DemoBanner />
      <header className="app-header">
        <Link to={user ? homePathFor(user.role) : '/'} className="brand">
          {t('app.name')}
        </Link>
        <nav aria-label={t('nav.main')} className="main-nav">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end className="nav-link">
              {t(item.label)}
            </NavLink>
          ))}
          {user && <UnreadCount />}
          {user && user.role !== 'ADMIN' && (
            <NavLink to="/settings" className="nav-link">
              {t('nav.settings')}
            </NavLink>
          )}
          {user && user.role !== 'ADMIN' && (
            <NavLink to="/profile" className="nav-link">
              {t('nav.profile')}
            </NavLink>
          )}
          {user && (
            <NavLink to="/report" className="nav-link">
              {t('nav.safety')}
            </NavLink>
          )}
        </nav>
        <div className="header-tools">
          <LocaleSwitch />
          {user && (
            <span className="whoami">
              {user.name} <span className="role-tag">({t(`role.${user.role}`)})</span>
            </span>
          )}
          {user && (
            <Button
              variant="secondary"
              onClick={() => {
                void logout().then(() => navigate('/'));
              }}
            >
              {t('auth.signOut')}
            </Button>
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="app-footer">
        <p>{t('footer.prototype')}</p>
        <p>{t('footer.emergency')}</p>
      </footer>
    </>
  );
}

/** Minimal frame for public pages (landing, sign in, register). */
export function PublicShell() {
  const { t } = useI18n();
  const { status, user } = useAuth();
  return (
    <>
      <a className="skip-link" href="#main">
        {t('app.skipToContent')}
      </a>
      <DemoBanner />
      <header className="app-header">
        <Link to="/" className="brand">
          {t('app.name')}
        </Link>
        <nav aria-label={t('nav.main')} className="main-nav">
          {status === 'authenticated' && user ? (
            <NavLink to={homePathFor(user.role)} className="nav-link">
              {t('nav.dashboard')}
            </NavLink>
          ) : (
            <>
              <NavLink to="/sign-in" className="nav-link">
                {t('auth.signIn')}
              </NavLink>
              <NavLink to="/register" className="nav-link">
                {t('auth.register')}
              </NavLink>
            </>
          )}
        </nav>
        <div className="header-tools">
          <LocaleSwitch />
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="app-footer">
        <p>{t('footer.prototype')}</p>
        <p>{t('footer.emergency')}</p>
      </footer>
    </>
  );
}
