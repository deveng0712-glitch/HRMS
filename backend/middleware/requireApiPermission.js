import { hasPermission, isSuperAdmin } from '../services/permissions.js';

const requirement = (key, action) => ({ key, action });

const getStatusAction = (status) => {
  if (status === 'Cancelled') return 'delete';
  if (status === 'Rejected') return 'reject';
  if (['Approved', 'Partially Approved', 'Paid'].includes(status)) return 'approve';
  return 'edit';
};

const resolvePermission = (req) => {
  const pathname = req.originalUrl.split('?')[0].replace(/^\/api/, '') || '/';
  const method = req.method.toUpperCase();
  const segments = pathname.split('/').filter(Boolean);
  const [resource, subresource, identifier, fourth] = segments;

  if (resource === 'dashboard' && method === 'GET') return requirement('dashboard', 'view');

  if (resource === 'employees') {
    if (subresource && identifier === 'files' && method === 'GET') return requirement('employees', 'view');
    if (subresource && identifier === 'photo') {
      if (method === 'POST') return requirement('employees', 'edit');
      if (method === 'DELETE') return requirement('employees', 'delete');
    }
    if (subresource && identifier === 'documents') {
      if (method === 'POST') return requirement('employees', 'edit');
      if (method === 'DELETE') return requirement('employees', 'delete');
    }
    if (subresource && identifier === 'account' && method === 'POST') return requirement('employees', 'create');
    if (method === 'GET') return requirement('employees', 'view');
    if (method === 'POST') return requirement('employees', 'create');
    if (method === 'PUT') return requirement('employees', 'edit');
    if (method === 'DELETE') return requirement('employees', 'delete');
  }

  if (resource === 'departments' || resource === 'designations') {
    if (method === 'GET') return requirement(resource, 'view');
    if (method === 'POST') return requirement(resource, 'create');
    if (method === 'PUT') return requirement(resource, 'edit');
    if (method === 'DELETE') return requirement(resource, 'delete');
  }

  if (resource === 'attendance') {
    if (subresource === 'mine' && method === 'GET') return requirement('employee-attendance', 'view');
    if (['check-in', 'check-out'].includes(subresource) && method === 'POST') return requirement('employee-attendance', 'create');
    if (subresource === 'regularizations' && method === 'GET') return requirement('attendance-regularizations', 'view');
    if (subresource === 'regularizations' && method === 'PUT' && fourth === 'status') {
      return requirement('attendance-regularizations', getStatusAction(req.body?.status));
    }
    if (method === 'GET') return requirement('attendance', 'view');
  }

  if (resource === 'employee-portal') {
    if (segments.length === 1 && method === 'GET') {
      return {
        any: ['employee-profile:view', 'employee-attendance:view', 'employee-leave:view', 'employee-payroll:view'],
        employeePortal: true,
      };
    }
    if (subresource === 'attendance' && method === 'POST') return requirement('employee-attendance', 'create');
    if (subresource === 'files' && method === 'GET') return requirement('employee-profile', 'view');
    if (subresource === 'leaves' && method === 'POST') return requirement('employee-leave', 'create');
    if (subresource === 'leaves' && method === 'PATCH') return requirement('employee-leave', 'delete');
    if (subresource === 'payroll' && fourth === 'payslip' && method === 'GET') return requirement('employee-payroll', 'download');
  }

  if (resource === 'leaves') {
    if (subresource === 'types') {
      if (method === 'GET') return requirement('leave-types', 'view');
      if (method === 'POST') return requirement('leave-types', 'create');
      if (method === 'PUT') return requirement('leave-types', 'edit');
      if (method === 'DELETE') return requirement('leave-types', 'delete');
    }
    if (subresource === 'applications') {
      if (method === 'GET') return requirement('leave-requests', 'view');
      if (method === 'POST') return requirement('leave-requests', 'create');
      if (method === 'PUT' && fourth === 'status') return requirement('leave-requests', getStatusAction(req.body?.status));
    }
    if (subresource === 'balances') {
      if (method === 'GET') return requirement('leave-balances', 'view');
      if (method === 'PATCH') return requirement('leave-balances', 'edit');
    }
    if (subresource === 'allocations') {
      if (method === 'GET') return requirement('leave-balances', 'view');
      if (method === 'POST') return requirement('leave-balances', 'create');
      if (method === 'PUT') return requirement('leave-balances', 'edit');
      if (method === 'DELETE') return requirement('leave-balances', 'delete');
    }
    if (subresource === 'policies' && method === 'POST') return requirement('leave-balances', 'approve');
    if (['options', 'year'].includes(subresource) && method === 'GET') {
      return {
        any: ['leave-requests:view', 'leave-balances:view', 'leave-types:view'],
      };
    }
  }

  if (resource === 'payroll') {
    if (['summary', 'preview'].includes(subresource) && method === 'GET') return requirement('payroll', 'view');
    if (subresource && identifier === 'payslip' && method === 'GET') return requirement('payroll', 'download');
    if (method === 'GET') return requirement('payroll', 'view');
    if (subresource === 'generate' && method === 'POST') return requirement('payroll', 'create');
    if (method === 'PUT') return requirement('payroll', getStatusAction(req.body?.status) === 'approve' ? 'approve' : 'edit');
    if (method === 'DELETE') return requirement('payroll', 'delete');
  }

  if (resource === 'claims') {
    if (subresource === 'employee') {
      if (fourth === 'receipt' && method === 'GET') return requirement('employee-claims', 'download');
      if (fourth === 'receipt' && method === 'DELETE') return requirement('employee-claims', 'delete');
      if (method === 'GET') return requirement('employee-claims', 'view');
      if (method === 'POST') return requirement('employee-claims', 'create');
      if (method === 'PUT') return requirement('employee-claims', 'edit');
      if (method === 'PATCH') return requirement('employee-claims', 'delete');
    }
    if (subresource === 'policies') {
      if (method === 'GET') return requirement('claim-policies', 'view');
      if (method === 'POST') return requirement('claim-policies', 'create');
      if (method === 'PUT') return requirement('claim-policies', 'edit');
      if (method === 'DELETE') return requirement('claim-policies', 'delete');
    }
    if (subresource === 'summary' && method === 'GET') return requirement('claims', 'view');
    if (subresource === 'employee-summary' && method === 'GET') return requirement('claim-reports', 'view');
    if (subresource === 'export.pdf' && method === 'GET') return requirement('claim-reports', 'export');
    if (subresource === 'payroll-options' && method === 'GET') return requirement('claims', 'approve');
    if (subresource === 'bulk-review' && method === 'POST') return requirement('claims', getStatusAction(req.body?.status));
    if (subresource && identifier === 'receipt' && method === 'GET') return requirement('claims', 'download');
    if (subresource && identifier === 'receipt' && method === 'DELETE') return requirement('claims', 'delete');
    if (subresource && ['pay', 'payroll'].includes(identifier) && method === 'PUT') return requirement('claims', 'approve');
    if (subresource && method === 'PUT') return requirement('claims', getStatusAction(req.body?.status));
    if (method === 'GET') return requirement('claims', 'view');
  }

  if (resource === 'recruitment') {
    if (method === 'GET') return requirement('recruitment', 'view');
    if (method === 'POST') return requirement('recruitment', 'create');
    if (method === 'PUT') return requirement('recruitment', 'edit');
    if (method === 'DELETE') return requirement('recruitment', 'delete');
  }

  if (resource === 'settings') {
    if (method === 'GET') return requirement('settings', 'view');
    if (method === 'PUT') return requirement('settings', 'edit');
  }

  if (resource === 'notifications') {
    if (method === 'GET') return requirement('notifications', 'view');
    if (method === 'PUT') return requirement('notifications', 'edit');
  }

  if (resource === 'permissions') {
    if (subresource === 'catalog' || subresource === 'users') {
      if (method === 'GET') return requirement('user-rights', 'view');
      if (method === 'PUT') return requirement('user-rights', 'edit');
    }
  }

  if (resource === 'system-logs') {
    if (subresource === 'export' && method === 'GET') return requirement('system-logs', 'export');
    if (subresource === 'retention' && method === 'GET') return requirement('system-logs', 'manage');
    if (subresource === 'retention' && method === 'PUT') return requirement('system-logs', 'manage');
    if (method === 'GET') return requirement('system-logs', 'view');
  }

  if (resource === 'auth' && subresource === 'change-password' && method === 'PUT') {
    return requirement('profile', 'edit');
  }

  return null;
};

const requireApiPermission = (req, res, next) => {
  if (!req.user || isSuperAdmin(req.user)) return next();

  const required = resolvePermission(req);
  if (!required) {
    return res.status(403).json({
      success: false,
      message: 'No permission is configured for this API endpoint.',
    });
  }

  const allowed = required.any
    ? required.any.some((permission) => {
      const [key, action] = permission.split(':');
      return hasPermission(req.user, key, action);
    })
    : (
      hasPermission(req.user, required.key, 'view')
      && hasPermission(req.user, required.key, required.action)
    );

  if (!allowed) {
    const actions = required.any
      ? 'view this employee portal section'
      : `view and ${required.action} ${required.key.replace(/-/g, ' ')}`;
    return res.status(403).json({ success: false, message: `You do not have permission to ${actions}.` });
  }

  req.permissionAuthorized = true;
  if (required.employeePortal) req.employeePortalPermissionsConfigured = true;
  return next();
};

export default requireApiPermission;
