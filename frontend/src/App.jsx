import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import ProtectedRoute from './components/ProtectedRoute';
import PermissionGuard from './components/PermissionGuard';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
const LoginPage = lazy(() => import('./pages/LoginPage'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const EmployeesPage = lazy(() => import('./pages/EmployeesPage'));
const DepartmentsPage = lazy(() => import('./pages/DepartmentsPage'));
const DesignationsPage = lazy(() => import('./pages/DesignationsPage'));
const AttendancePage = lazy(() => import('./pages/AttendancePage'));
const LeavePage = lazy(() => import('./pages/LeavePage'));
const PayrollPage = lazy(() => import('./pages/PayrollPage'));
const RecruitmentPage = lazy(() => import('./pages/RecruitmentPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'));
const EmployeePortalPage = lazy(() => import('./pages/EmployeePortalPage'));
const ClaimsPage = lazy(() => import('./pages/ClaimsPage'));
const EmployeeClaimsPage = lazy(() => import('./pages/EmployeeClaimsPage'));
const UserRightsPage = lazy(() => import('./pages/UserRightsPage'));
const SystemLogsPage = lazy(() => import('./pages/SystemLogsPage'));

const AppLayout = () => {
  const { user } = useSelector((state) => state.auth);

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-panel">
        <Header />
        <div className="page-content">
          <Routes>
            {user?.mustChangePassword ? (
              <>
                <Route path="/change-password" element={<ChangePasswordPage />} />
                <Route path="*" element={<Navigate to="/change-password" replace />} />
              </>
            ) : (
              <>
                  <Route path="/dashboard" element={<DashboardRoute />} />
                  <Route path="/employee/profile" element={<EmployeeSectionRoute section="profile" />} />
                  <Route path="/employee/attendance" element={<EmployeeSectionRoute section="attendance" />} />
                  <Route path="/employee/leave" element={<EmployeeSectionRoute section="leave" />} />
                  <Route path="/employee/payroll" element={<EmployeeSectionRoute section="payroll" />} />
                  <Route path="/employee/claims" element={<EmployeeClaimsRoute />} />
                  <Route path="/employees" element={<PermissionGuard permission="employees:view"><EmployeesPage /></PermissionGuard>} />
                  <Route path="/departments" element={<PermissionGuard permission="departments:view"><DepartmentsPage /></PermissionGuard>} />
                  <Route path="/designations" element={<PermissionGuard permission="designations:view"><DesignationsPage /></PermissionGuard>} />
                  <Route path="/attendance" element={<PermissionGuard anyPermissions={['attendance:view', 'attendance-regularizations:view']}><AttendancePage /></PermissionGuard>} />
                  <Route path="/leaves" element={<PermissionGuard anyPermissions={['leave-requests:view', 'leave-balances:view', 'leave-types:view']}><LeavePage /></PermissionGuard>} />
                  <Route path="/payroll" element={<PermissionGuard permission="payroll:view"><PayrollPage /></PermissionGuard>} />
                  <Route path="/claims" element={<PermissionGuard anyPermissions={['claims:view', 'claim-policies:view', 'claim-reports:view']}><ClaimsPage /></PermissionGuard>} />
                  <Route path="/recruitment" element={<PermissionGuard permission="recruitment:view"><RecruitmentPage /></PermissionGuard>} />
                  <Route path="/settings" element={<PermissionGuard permission="settings:view"><SettingsPage /></PermissionGuard>} />
                  <Route path="/user-rights" element={<PermissionGuard permission="user-rights:view"><UserRightsPage /></PermissionGuard>} />
                  <Route path="/system-logs" element={<PermissionGuard permission="system-logs:view"><SystemLogsPage /></PermissionGuard>} />
                  <Route path="/notifications" element={<PermissionGuard permission="notifications:view"><NotificationsPage /></PermissionGuard>} />
                  <Route path="/change-password" element={<PermissionGuard allPermissions={['profile:view', 'profile:edit']}><ChangePasswordPage /></PermissionGuard>} />
                  <Route path="*" element={<Navigate to="/dashboard" replace />} />
                </>
              )}
            </Routes>
          </div>
        </main>
      </div>
    );
  };

const DashboardRoute = () => {
  const { user } = useSelector((state) => state.auth);
  return user?.role === 'Employee'
    ? <Navigate to="/employee/profile" replace />
    : <PermissionGuard permission="dashboard:view"><DashboardPage /></PermissionGuard>;
};

const EmployeeSectionRoute = ({ section }) => {
  const { user } = useSelector((state) => state.auth);
  const permissionKey = `employee-${section === 'leave' ? 'leave' : section}`;
  return user?.role === 'Employee'
    ? <PermissionGuard permission={`${permissionKey}:view`}><EmployeePortalPage section={section} /></PermissionGuard>
    : <Navigate to="/dashboard" replace />;
};

const EmployeeClaimsRoute = () => {
  const { user } = useSelector((state) => state.auth);
  return user?.role === 'Employee'
    ? <PermissionGuard permission="employee-claims:view"><EmployeeClaimsPage /></PermissionGuard>
    : <Navigate to="/dashboard" replace />;
};

const App = () => {
  const { token, user } = useSelector((state) => state.auth);

  return (
    <Suspense fallback={<div className="section-panel" role="status">Loading page…</div>}>
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/*" element={<AppLayout />} />
      </Route>
      <Route path="*" element={token ? <Navigate to={user?.mustChangePassword ? '/change-password' : '/dashboard'} replace /> : <Navigate to="/login" replace />} />
    </Routes>
    </Suspense>
  );
};

export default App;
