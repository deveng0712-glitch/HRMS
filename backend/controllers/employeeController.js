import mongoose from 'mongoose';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import PasswordResetToken from '../models/PasswordResetToken.js';
import RefreshTokenSession from '../models/RefreshTokenSession.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import { parseDateInIST } from '../utils/dateTime.js';
import { isPasswordStrong } from '../utils/password.js';
import { notifyEmployee, notifyTenantAdmins } from '../services/notificationService.js';
import { deleteCloudinaryFileOrQueue } from '../services/cloudinaryFileStorage.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const notifyEmployeeUpdate = async (req, employee, updates) => Promise.all([
  notifyEmployee({
    io: req.app.get('io'), employee, tenantId: employee.tenantId,
    title: 'Employee profile updated',
    message: `Your employee profile was updated${updates.employmentStatus ? `; your status is now ${updates.employmentStatus}` : ''}.`,
    type: updates.employmentStatus === 'Inactive' || updates.employmentStatus === 'Terminated' ? 'warning' : 'info',
  }),
  notifyTenantAdmins({
    io: req.app.get('io'), tenantId: employee.tenantId, excludeUserId: req.user._id,
    title: 'Employee profile updated', message: `${employee.fullName}'s employee profile was updated.`,
  }),
]);

export const getEmployees = async (req, res) => {
  const search = req.query.search;
  if (search !== undefined && (typeof search !== 'string' || search.length > 100)) {
    return res.status(400).json({ success: false, message: 'Search must be a string of 100 characters or fewer.' });
  }
  const filter = { tenantId: req.user.tenantId || 'default' };

  if (search?.trim()) {
    const escapedSearch = escapeRegex(search.trim());
    filter.$or = [
      { fullName: { $regex: escapedSearch, $options: 'i' } },
      { email: { $regex: escapedSearch, $options: 'i' } },
      { employeeCode: { $regex: escapedSearch, $options: 'i' } },
    ];
  }

  const employees = await Employee.find(filter)
    .populate('department')
    .populate('designation')
    .populate('reportingManager')
    .sort({ createdAt: -1 });

  res.json({ success: true, data: employees });
};

export const getEmployeeById = async (req, res) => {
  const employee = await Employee.findOne({
    _id: req.params.id,
    tenantId: req.user.tenantId || 'default',
  })
    .populate('department')
    .populate('designation')
    .populate('reportingManager');

  if (!employee) {
    return res.status(404).json({ success: false, message: 'Employee not found' });
  }

  res.json({ success: true, data: employee });
};

export const createEmployee = async (req, res) => {
  const payload = { ...req.body };
  delete payload.user;
  delete payload.profilePhoto;
  delete payload.fileDocuments;
  delete payload.photoUrl;
  delete payload.documents;
  if (payload.email) payload.email = String(payload.email).trim().toLowerCase();

  const tenantId = req.user.tenantId || 'default';
  const department = await Department.findOne({
    _id: payload.department,
    tenantId,
    isActive: { $ne: false },
  });
  if (!department) {
    return res.status(400).json({ success: false, message: 'Selected department is inactive or unavailable' });
  }

  const designation = await Designation.findOne({
    _id: payload.designation,
    department: department._id,
    tenantId,
    isActive: { $ne: false },
  });
  if (!designation) {
    return res.status(400).json({ success: false, message: 'Selected designation is inactive or unavailable' });
  }

  const existing = await Employee.findOne({ email: payload.email });
  if (existing) {
    return res.status(400).json({ success: false, message: 'Employee already exists' });
  }

  const employee = await Employee.create({
    ...payload,
    joiningDate: payload.joiningDate ? parseDateInIST(payload.joiningDate) : payload.joiningDate,
    employeeCode: payload.employeeCode || `EMP-${Date.now()}`,
    isDeleted: false,
    tenantId,
  });

  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: employee.tenantId, excludeUserId: req.user._id,
    title: 'Employee added', message: `${employee.fullName} was added to the employee directory.`,
  });
  res.status(201).json({ success: true, data: employee });
};

export const updateEmployee = async (req, res) => {
  const updates = { ...req.body };
  delete updates.user;
  delete updates.profilePhoto;
  delete updates.fileDocuments;
  delete updates.photoUrl;
  delete updates.documents;
  const emailProvided = Object.prototype.hasOwnProperty.call(updates, 'email');
  if (emailProvided) {
    updates.email = String(updates.email || '').trim().toLowerCase();
    if (updates.email.length > 254 || !EMAIL_PATTERN.test(updates.email)) {
      return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
    }
  }
  if (updates.joiningDate) updates.joiningDate = parseDateInIST(updates.joiningDate);

  const session = await mongoose.startSession();
  let employee;
  let changedUserId;
  const now = new Date();
  try {
    await session.withTransaction(async () => {
      const currentEmployee = await Employee.findOne({
        _id: req.params.id,
        tenantId: req.user.tenantId || 'default',
      }).session(session);
      if (!currentEmployee) {
        const error = new Error('Employee not found');
        error.statusCode = 404;
        throw error;
      }

      const linkedUser = currentEmployee.user
        ? await User.findOne({
          _id: currentEmployee.user,
          tenantId: req.user.tenantId || 'default',
        }).session(session)
        : null;
      if (currentEmployee.user && !linkedUser) {
        const error = new Error('The employee login account could not be found.');
        error.statusCode = 409;
        throw error;
      }

      if (updates.department || updates.designation) {
        const department = await Department.findOne({
          _id: updates.department || currentEmployee.department,
          tenantId: req.user.tenantId || 'default',
          isActive: { $ne: false },
        }).session(session);
        if (!department) {
          const error = new Error('Selected department is inactive or unavailable');
          error.statusCode = 400;
          throw error;
        }

        const designation = await Designation.findOne({
          _id: updates.designation || currentEmployee.designation,
          department: department._id,
          tenantId: req.user.tenantId || 'default',
          isActive: { $ne: false },
        }).session(session);
        if (!designation) {
          const error = new Error('Selected designation is inactive or unavailable');
          error.statusCode = 400;
          throw error;
        }
      }

      if (emailProvided) {
        const normalizedEmailRegex = new RegExp(`^${escapeRegex(updates.email)}$`, 'i');
        const employeeWithEmail = await Employee.findOne({
          email: { $regex: normalizedEmailRegex },
          _id: { $ne: currentEmployee._id },
        }).session(session);
        if (employeeWithEmail) {
          const error = new Error('This email address is already associated with another employee.');
          error.statusCode = 409;
          throw error;
        }

        const userWithEmail = await User.findOne({
          email: { $regex: normalizedEmailRegex },
        }).session(session);
        if (userWithEmail && String(userWithEmail._id) !== String(linkedUser?._id || '')) {
          const error = new Error('This email address is already associated with another user.');
          error.statusCode = 409;
          throw error;
        }
      }

      employee = await Employee.findOneAndUpdate(
        { _id: req.params.id, tenantId: req.user.tenantId || 'default' },
        { $set: { ...updates, isDeleted: false } },
        { returnDocument: 'after', runValidators: true, session }
      );
      if (!employee) {
        const error = new Error('Employee not found');
        error.statusCode = 404;
        throw error;
      }

      if (linkedUser) {
        const emailChanged = emailProvided && (
          String(currentEmployee.email).trim().toLowerCase() !== updates.email
          || String(linkedUser.email).trim().toLowerCase() !== updates.email
        );
        const active = !['Inactive', 'Terminated'].includes(employee.employmentStatus);
        let userChanged = false;

        if (linkedUser.name !== employee.fullName) {
          linkedUser.name = employee.fullName;
          userChanged = true;
        }
        if (linkedUser.phone !== employee.phone) {
          linkedUser.phone = employee.phone;
          userChanged = true;
        }
        if (emailChanged) {
          linkedUser.email = employee.email;
          linkedUser.authVersion = (linkedUser.authVersion || 0) + 1;
          linkedUser.refreshToken = '';
          changedUserId = String(linkedUser._id);
          userChanged = true;
        }
        if (linkedUser.isActive !== active) {
          linkedUser.isActive = active;
          userChanged = true;
        }
        if (userChanged) await linkedUser.save({ session });

        if (emailChanged) {
          await RefreshTokenSession.updateMany(
            { user: linkedUser._id, revokedAt: null },
            { $set: { revokedAt: now } },
            { session }
          );
          await PasswordResetToken.updateMany(
            { user: linkedUser._id, usedAt: null, revokedAt: null },
            { $set: { revokedAt: now, otpHash: null, otpExpiresAt: null } },
            { session }
          );
        }
      }
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'This email address is already associated with another account.',
      });
    }
    throw error;
  } finally {
    await session.endSession();
  }

  await notifyEmployeeUpdate(req, employee, updates);
  if (changedUserId) {
    req.app.get('io')?.in(`permissions:${changedUserId}`).disconnectSockets(true);
  }
  res.json({ success: true, data: employee });
};

export const deleteEmployee = async (req, res) => {
  const employee = await Employee.findOneAndDelete({
    _id: req.params.id,
    tenantId: req.user.tenantId || 'default',
  });

  if (!employee) {
    return res.status(404).json({ success: false, message: 'Employee not found' });
  }

  const employeeFiles = [
    employee.profilePhoto,
    ...(employee.fileDocuments || []),
  ].filter((file) => file?.publicId);
  const cleanupResults = await Promise.all(employeeFiles.map((file) => deleteCloudinaryFileOrQueue({
    publicId: file.publicId,
    resourceType: file.resourceType,
  })));

  if (employee.user) {
    await User.updateOne(
      { _id: employee.user, tenantId: employee.tenantId },
      { $set: { isActive: false } }
    );
  }

  await notifyTenantAdmins({
    io: req.app.get('io'), tenantId: employee.tenantId, excludeUserId: req.user._id,
    title: 'Employee removed', message: `${employee.fullName} was removed from the employee directory.`,
    type: 'warning',
  });
  res.json({
    success: true,
    message: cleanupResults.some((result) => result.queued)
      ? 'Employee deleted. Cloudinary file deletion is queued for retry.'
      : 'Employee deleted permanently',
  });
};

export const createEmployeeAccount = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'A valid employee ID is required' });
  }

  const employee = await Employee.findOne({
    _id: req.params.id,
    tenantId: req.user.tenantId,
    isDeleted: { $ne: true },
  });

  if (!employee) {
    return res.status(404).json({ success: false, message: 'Employee not found' });
  }
  if (employee.employmentStatus !== 'Active') {
    return res.status(400).json({ success: false, message: 'Only active employees can have a portal account' });
  }
  if (employee.user) {
    return res.status(409).json({ success: false, message: 'This employee already has a linked login account' });
  }

  const email = String(employee.email).trim().toLowerCase();
  const existingUser = await User.findOne({ email });
  if (existingUser && existingUser.tenantId !== employee.tenantId) {
    return res.status(409).json({ success: false, message: 'This email is already associated with another organization' });
  }
  if (existingUser && (existingUser.role !== 'Employee' || !existingUser.isActive)) {
    return res.status(409).json({ success: false, message: 'An active employee login cannot be created for this email address' });
  }

  let user = existingUser;
  let accountCreated = false;
  if (user) {
    const linkedEmployee = await Employee.findOne({ user: user._id, _id: { $ne: employee._id } });
    if (linkedEmployee) {
      return res.status(409).json({ success: false, message: 'This login account is already linked to another employee' });
    }
  } else {
    const temporaryPassword = req.body.temporaryPassword;
    if (!isPasswordStrong(temporaryPassword)) {
      return res.status(400).json({
        success: false,
        message: 'Temporary password must be at least 8 characters and include uppercase, lowercase, number, and special character.',
      });
    }

    user = await User.create({
      name: employee.fullName,
      email,
      phone: employee.phone,
      password: temporaryPassword,
      role: 'Employee',
      permissions: [],
      mustChangePassword: true,
      tenantId: employee.tenantId,
    });
    accountCreated = true;
  }

  employee.user = user._id;
  await employee.save();

  await notifyEmployee({
    io: req.app.get('io'), employee, tenantId: employee.tenantId,
    title: 'Employee portal account ready',
    message: 'Your employee portal account has been created. Sign in with the details provided by your administrator.',
    type: 'success',
  });
  res.status(accountCreated ? 201 : 200).json({
    success: true,
    message: accountCreated
      ? 'Employee portal account created. The employee must change the temporary password after signing in.'
      : 'Existing employee login account linked successfully.',
    data: { employeeId: employee._id, email: user.email, accountCreated },
  });
};
