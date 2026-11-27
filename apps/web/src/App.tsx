import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './auth/RequireAuth';
import { PublicShell, Shell } from './components/Shell';
import { AdminPage } from './pages/admin';
import { NotificationsPage, ReportPage, SettingsPage } from './pages/account';
import { ForgotPasswordPage, LandingPage, RegisterPage, SignInPage } from './pages/auth';
import { CalendarPage } from './pages/calendar';
import { GroupDetailPage } from './pages/coordinator';
import { FarmerDashboard, RequestDetailPage } from './pages/farmer';
import { ProfilePage } from './pages/profile';
import { RequestFormPage } from './pages/request-form';
import { FindWorkPage, WorkDetailPage, WorkerApplicationsPage } from './pages/worker';

export function App() {
  return (
    <Routes>
      <Route element={<PublicShell />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route element={<Shell />}>
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/report" element={<ReportPage />} />
          <Route path="/calendar" element={<CalendarPage />} />

          <Route element={<RequireAuth roles={['FARMER', 'WORKER', 'COORDINATOR']} />}>
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
          </Route>

          <Route element={<RequireAuth roles={['FARMER']} />}>
            <Route path="/farmer" element={<FarmerDashboard />} />
            <Route path="/farmer/requests/new" element={<RequestFormPage />} />
            <Route path="/farmer/requests/:id" element={<RequestDetailPage />} />
            <Route path="/farmer/requests/:id/edit" element={<RequestFormPage />} />
          </Route>

          <Route element={<RequireAuth roles={['WORKER']} />}>
            <Route path="/worker/find-work" element={<FindWorkPage />} />
            <Route path="/worker/work/:id" element={<WorkDetailPage />} />
            <Route path="/worker/applications" element={<WorkerApplicationsPage />} />
          </Route>

          <Route element={<RequireAuth roles={['COORDINATOR']} />}>
            <Route path="/coordinator" element={<FarmerDashboard group />} />
            <Route path="/coordinator/groups/new" element={<RequestFormPage group />} />
            <Route path="/coordinator/groups/:id" element={<GroupDetailPage />} />
            <Route path="/coordinator/groups/:id/edit" element={<RequestFormPage group />} />
          </Route>

          <Route element={<RequireAuth roles={['ADMIN']} />}>
            <Route path="/admin" element={<AdminPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
