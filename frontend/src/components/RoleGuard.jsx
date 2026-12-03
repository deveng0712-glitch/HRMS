import { Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';

const RoleGuard = ({ allowedRoles = [], children, fallback = null }) => {
  const { user } = useSelector((state) => state.auth);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const isAllowed = allowedRoles.length === 0 || allowedRoles.includes(user.role) || user.role === 'Super Admin';

  if (!isAllowed) {
    return fallback || <Navigate to="/dashboard" replace />;
  }

  return children;
};

export default RoleGuard;
