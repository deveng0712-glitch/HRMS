import { Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { hasAllPermissions, hasAnyPermission, hasPermission } from '../services/permissions';

const PermissionGuard = ({
  permission,
  anyPermissions = [],
  allPermissions = [],
  children,
  fallback = null,
}) => {
  const { user } = useSelector((state) => state.auth);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const [permissionKey, permissionAction] = (permission || '').split(':');
  const canAccess = (!permission || hasPermission(user, permissionKey, permissionAction))
    && (anyPermissions.length === 0 || hasAnyPermission(user, anyPermissions))
    && (allPermissions.length === 0 || hasAllPermissions(user, allPermissions));

  if (!canAccess) {
    return fallback || <div className="alert alert-danger" role="alert">You do not have permission to access this page.</div>;
  }

  return children;
};

export default PermissionGuard;
