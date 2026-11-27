import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { Role } from '@krishilink/shared';
import { homePathFor, useAuth } from './AuthProvider';
import { Loading } from '../components/ui';

/** Client-side convenience only. Every API call is authorised again on the server. */
export function RequireAuth({ roles }: { roles?: Role[] }) {
  const { status, user } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <Loading />;
  if (status === 'anonymous' || !user) {
    return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  }
  if (roles && !roles.includes(user.role)) return <Navigate to={homePathFor(user.role)} replace />;
  return <Outlet />;
}
