import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog.js';
import User from '../models/User.js';
import { PERMISSION_CATALOG, permissionKeySet } from '../config/permissionCatalog.js';
import { hasPermission, isSuperAdmin } from '../services/permissions.js';

const permissionManager = (user) => isSuperAdmin(user)
  || hasPermission(user, 'user-rights', 'edit');

export const getPermissionCatalog = (req, res) => {
  res.json({ success: true, data: PERMISSION_CATALOG });
};

export const getPermissionUsers = async (req, res) => {
  if (!hasPermission(req.user, 'user-rights', 'view') && !permissionManager(req.user)) {
    return res.status(403).json({ success: false, message: 'You do not have permission to view user rights.' });
  }

  const users = await User.find({ tenantId: req.user.tenantId || 'default' })
    .select('name email role permissions permissionsConfigured isActive')
    .sort({ name: 1 })
    .lean();

  res.json({
    success: true,
    data: users.map((user) => ({
      ...user,
      permissions: user.permissions || [],
      permissionsConfigured: user.permissionsConfigured === true,
    })),
  });
};

export const updateUserPermissions = async (req, res) => {
  if (!permissionManager(req.user)) {
    return res.status(403).json({ success: false, message: 'You do not have permission to update user rights.' });
  }

  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'A valid user ID is required.' });
  }

  if (!Array.isArray(req.body.permissions) || req.body.permissions.some((permission) => (
    typeof permission !== 'string' || !permissionKeySet.has(permission)
  ))) {
    return res.status(400).json({
      success: false,
      message: 'Permissions must be an array of valid page and action permission keys.',
    });
  }

  const permissions = [...new Set(req.body.permissions)].sort();
  if (!isSuperAdmin(req.user) && permissions.includes('user-rights:edit')) {
    return res.status(403).json({
      success: false,
      message: 'Only a Super Admin can grant user-rights management permission.',
    });
  }

  const session = await mongoose.startSession();
  let updatedUser;
  let changed = false;
  try {
    await session.withTransaction(async () => {
      const target = await User.findOne({
        _id: req.params.id,
        tenantId: req.user.tenantId || 'default',
      }).session(session);

      if (!target) {
        const error = new Error('User not found.');
        error.statusCode = 404;
        throw error;
      }

      if (String(target._id) === String(req.user._id) && !isSuperAdmin(req.user)) {
        const error = new Error('You cannot modify your own permissions.');
        error.statusCode = 403;
        throw error;
      }

      if (target.role === 'Super Admin' && !isSuperAdmin(req.user)) {
        const error = new Error('Only a Super Admin can modify another Super Admin.');
        error.statusCode = 403;
        throw error;
      }

      const targetPortal = target.role === 'Employee' ? 'employee' : 'admin';
      const hasIncompatiblePermission = permissions.some((permission) => {
        const pageKey = permission.slice(0, permission.lastIndexOf(':'));
        const page = PERMISSION_CATALOG.find(({ key }) => key === pageKey);
        return page && page.portal !== 'both' && page.portal !== targetPortal;
      });
      if (hasIncompatiblePermission) {
        const error = new Error("Permissions must apply to the target user's portal.");
        error.statusCode = 400;
        throw error;
      }

      const previousPermissions = [...(target.permissions || [])].sort();
      const previousConfigured = target.permissionsConfigured === true;
      changed = !previousConfigured
        || previousPermissions.length !== permissions.length
        || previousPermissions.some((permission, index) => permission !== permissions[index]);

      if (changed) {
        target.permissions = permissions;
        target.permissionsConfigured = true;
        await target.save({ session });
        await AuditLog.create([{
          user: req.user._id,
          action: 'UPDATE_USER_PERMISSIONS',
          entity: 'User',
          tenantId: req.user.tenantId || 'default',
          details: {
            targetUserId: target._id,
            targetUserEmail: target.email,
            previousPermissions,
            permissions,
            previousConfigured,
            permissionsConfigured: true,
          },
        }], { session });
      }

      updatedUser = {
        _id: target._id,
        name: target.name,
        email: target.email,
        role: target.role,
        permissions: target.permissions || [],
        permissionsConfigured: target.permissionsConfigured === true,
        isActive: target.isActive,
      };
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    throw error;
  } finally {
    await session.endSession();
  }

  if (changed) {
    req.app.get('io')?.to(`permissions:${String(updatedUser._id)}`).emit('permissions:updated', {
      userId: String(updatedUser._id),
    });
  }

  return res.json({
    success: true,
    message: changed ? 'User permissions updated.' : 'Permissions are already up to date.',
    data: { user: updatedUser, changed },
  });
};
