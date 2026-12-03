export const PERMISSION_ACTIONS = Object.freeze([
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'reject',
  'download',
  'export',
  'manage',
]);

export const PERMISSION_CATALOG = Object.freeze([
  { module: 'Dashboard', page: 'Dashboard', key: 'dashboard', portal: 'admin', path: '/dashboard', actions: ['view', 'export'] },
  { module: 'Employee Management', page: 'Employees', key: 'employees', portal: 'admin', path: '/employees', actions: ['view', 'create', 'edit', 'delete', 'export'] },
  { module: 'Employee Management', page: 'Departments', key: 'departments', portal: 'admin', path: '/departments', actions: ['view', 'create', 'edit', 'delete', 'export'] },
  { module: 'Employee Management', page: 'Designations', key: 'designations', portal: 'admin', path: '/designations', actions: ['view', 'create', 'edit', 'delete', 'export'] },
  { module: 'Attendance', page: 'Attendance Records', key: 'attendance', portal: 'admin', path: '/attendance', actions: ['view', 'export'] },
  { module: 'Attendance', page: 'Regularization Requests', key: 'attendance-regularizations', portal: 'admin', path: '/attendance', actions: ['view', 'approve', 'reject', 'export'] },
  { module: 'Leave Management', page: 'Leave Requests', key: 'leave-requests', portal: 'admin', path: '/leaves', actions: ['view', 'create', 'delete', 'approve', 'reject', 'export'] },
  { module: 'Leave Management', page: 'Balances & Allocations', key: 'leave-balances', portal: 'admin', path: '/leaves', actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'] },
  { module: 'Leave Management', page: 'Leave Types & Policies', key: 'leave-types', portal: 'admin', path: '/leaves', actions: ['view', 'create', 'edit', 'delete', 'export'] },
  { module: 'Payroll', page: 'Payroll', key: 'payroll', portal: 'admin', path: '/payroll', actions: ['view', 'create', 'edit', 'delete', 'approve', 'download', 'export'] },
  { module: 'Claims', page: 'Claims', key: 'claims', portal: 'admin', path: '/claims', actions: ['view', 'approve', 'reject', 'download', 'delete', 'export'] },
  { module: 'Claims', page: 'Claim Policies', key: 'claim-policies', portal: 'admin', path: '/claims', actions: ['view', 'create', 'edit', 'delete'] },
  { module: 'Claims', page: 'Claim Reports', key: 'claim-reports', portal: 'admin', path: '/claims', actions: ['view', 'export'] },
  { module: 'Recruitment', page: 'Recruitment', key: 'recruitment', portal: 'admin', path: '/recruitment', actions: ['view', 'create', 'export'] },
  { module: 'Administration', page: 'Settings', key: 'settings', portal: 'admin', path: '/settings', actions: ['view', 'edit'] },
  { module: 'Administration', page: 'Notifications', key: 'notifications', portal: 'both', path: '/notifications', actions: ['view', 'edit', 'export'] },
  { module: 'Administration', page: 'User Rights & Permissions', key: 'user-rights', portal: 'admin', path: '/user-rights', actions: ['view', 'edit'] },
  { module: 'Administration', page: 'System Logs', key: 'system-logs', portal: 'admin', path: '/system-logs', actions: ['view', 'export', 'manage'] },
  { module: 'Administration', page: 'Account & Password', key: 'profile', portal: 'both', path: '/change-password', actions: ['view', 'edit'] },
  { module: 'Employee Self-Service', page: 'My Profile', key: 'employee-profile', portal: 'employee', path: '/employee/profile', actions: ['view'] },
  { module: 'Employee Self-Service', page: 'My Attendance', key: 'employee-attendance', portal: 'employee', path: '/employee/attendance', actions: ['view', 'create', 'export'] },
  { module: 'Employee Self-Service', page: 'My Leave', key: 'employee-leave', portal: 'employee', path: '/employee/leave', actions: ['view', 'create', 'delete', 'export'] },
  { module: 'Employee Self-Service', page: 'My Payroll', key: 'employee-payroll', portal: 'employee', path: '/employee/payroll', actions: ['view', 'download', 'export'] },
  { module: 'Employee Self-Service', page: 'My Claims', key: 'employee-claims', portal: 'employee', path: '/employee/claims', actions: ['view', 'create', 'edit', 'delete', 'download', 'export'] },
]);

export const permissionKeySet = new Set(
  PERMISSION_CATALOG.flatMap(({ key, actions }) => actions.map((action) => `${key}:${action}`))
);
