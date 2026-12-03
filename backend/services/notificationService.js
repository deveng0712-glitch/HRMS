import Notification from '../models/Notification.js';
import User from '../models/User.js';
import Employee from '../models/Employee.js';

const ADMIN_ROLES = ['Super Admin', 'HR Admin', 'HR Executive', 'Department Head', 'Manager', 'Accountant'];

const userIdOf = (user) => (user && typeof user === 'object' ? user._id : user);

export const notifyUsers = async ({
  io, userIds, tenantId = 'default', title, message, type = 'info',
}) => {
  const recipients = [...new Set(userIds.filter(Boolean).map(String))];
  if (!recipients.length) return [];

  const notifications = await Notification.insertMany(recipients.map((user) => ({
    user,
    title,
    message,
    type,
    tenantId,
    isRead: false,
  })));

  notifications.forEach((notification) => {
    io?.to(`notifications:${notification.user}`).emit('notifications:new', notification.toObject());
  });
  return notifications;
};

export const notifyEmployee = async ({ io, employee, ...notification }) => {
  const userId = userIdOf(employee?.user);
  if (!userId) return [];
  return notifyUsers({ ...notification, io, userIds: [userId] });
};

export const notifyEmployees = async ({ io, employees, ...notification }) => (
  notifyUsers({
    ...notification,
    io,
    userIds: employees.map((employee) => userIdOf(employee.user)).filter(Boolean),
  })
);

export const notifyTenantEmployees = async ({
  io, tenantId = 'default', ...notification
}) => {
  const employees = await Employee.find({
    tenantId,
    isDeleted: { $ne: true },
    employmentStatus: { $nin: ['Inactive', 'Terminated'] },
  }).select('user');
  return notifyEmployees({ ...notification, io, tenantId, employees });
};

export const notifyTenantAdmins = async ({
  io, tenantId = 'default', excludeUserId, ...notification
}) => {
  const admins = await User.find({
    tenantId,
    role: { $in: ADMIN_ROLES },
    isActive: true,
    ...(excludeUserId ? { _id: { $ne: excludeUserId } } : {}),
  }).select('_id');
  return notifyUsers({
    ...notification,
    io,
    tenantId,
    userIds: admins.map(({ _id }) => _id),
  });
};

