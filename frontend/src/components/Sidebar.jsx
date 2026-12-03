import { LayoutDashboard, Users, Building2, BriefcaseBusiness, CalendarCheck2, PlaneTakeoff, Wallet, UserRound, Settings, Bell, KeyRound, ReceiptText, ShieldCheck, Activity } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { hasAllPermissions, hasAnyPermission, hasPermission } from '../services/permissions';

const navItems = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, permission: 'dashboard:view' },
  { to: '/employees', label: 'Employees', icon: Users, permission: 'employees:view' },
  { to: '/departments', label: 'Departments', icon: Building2, permission: 'departments:view' },
  { to: '/designations', label: 'Designations', icon: BriefcaseBusiness, permission: 'designations:view' },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck2, anyPermissions: ['attendance:view', 'attendance-regularizations:view'] },
  { to: '/leaves', label: 'Leave', icon: PlaneTakeoff, anyPermissions: ['leave-requests:view', 'leave-balances:view', 'leave-types:view'] },
  { to: '/payroll', label: 'Payroll', icon: Wallet, permission: 'payroll:view' },
  { to: '/claims', label: 'Claims', icon: ReceiptText, anyPermissions: ['claims:view', 'claim-policies:view', 'claim-reports:view'] },
  { to: '/settings', label: 'Settings', icon: Settings, permission: 'settings:view' },
  { to: '/notifications', label: 'Notifications', icon: Bell, permission: 'notifications:view' },
  { to: '/user-rights', label: 'User Rights & Permissions', icon: ShieldCheck, permission: 'user-rights:view' },
  { to: '/system-logs', label: 'System Logs', icon: Activity, permission: 'system-logs:view' },
  { to: '/change-password', label: 'Change Password', icon: KeyRound, allPermissions: ['profile:view', 'profile:edit'] },
];

const employeeNavItems = [
  { to: '/employee/profile', label: 'My Profile', icon: UserRound, permission: 'employee-profile:view' },
  { to: '/employee/attendance', label: 'Attendance', icon: CalendarCheck2, permission: 'employee-attendance:view' },
  { to: '/employee/leave', label: 'Leave', icon: PlaneTakeoff, permission: 'employee-leave:view' },
  { to: '/employee/payroll', label: 'Payroll', icon: Wallet, permission: 'employee-payroll:view' },
  { to: '/employee/claims', label: 'My Claims', icon: ReceiptText, permission: 'employee-claims:view' },
  { to: '/notifications', label: 'Notifications', icon: Bell, permission: 'notifications:view' },
  { to: '/change-password', label: 'Change Password', icon: KeyRound, allPermissions: ['profile:view', 'profile:edit'] },
];

const Sidebar = () => {
  const { user } = useSelector((state) => state.auth);
  const visibleItems = user?.mustChangePassword
    ? navItems.filter(({ to }) => to === '/change-password')
    : user?.role === 'Employee'
    ? employeeNavItems.filter(({ permission, allPermissions = [] }) => (
      (permission && hasPermission(user, ...permission.split(':')))
      || (allPermissions.length > 0 && hasAllPermissions(user, allPermissions))
    ))
    : navItems.filter(({ permission, anyPermissions = [], allPermissions = [] }) => (
      (permission && hasPermission(user, ...permission.split(':')))
      || (anyPermissions.length > 0 && hasAnyPermission(user, anyPermissions))
      || (allPermissions.length > 0 && hasAllPermissions(user, allPermissions))
      ));

  return (
    <aside className="sidebar">
      <div className="brand-box">
        <div className="brand-mark">H</div>
        <div>
          <h5>HRMS Portal</h5>
        </div>
      </div>

      <nav className="nav-menu">
        {visibleItems.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
            <Icon size={18} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </aside>
  );
};

export default Sidebar;
