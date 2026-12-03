import mongoose from 'mongoose';
import multer from 'multer';
import PDFDocument from 'pdfkit';
import Claim from '../models/Claim.js';
import ClaimPolicy from '../models/ClaimPolicy.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import Employee from '../models/Employee.js';
import Payroll from '../models/Payroll.js';
import {
  deleteCloudinaryFileOrQueue,
  downloadCloudinaryFile,
  uploadCloudinaryFile,
} from '../services/cloudinaryFileStorage.js';
import { getClaimPeriodQuery, getRemainingAmount, withClaimPeriodLock } from '../services/claimPolicy.js';
import { notifyEmployee, notifyTenantAdmins } from '../services/notificationService.js';

const CLAIM_STATUSES = ['Pending', 'Approved', 'Partially Approved', 'Rejected', 'Cancelled', 'Paid'];
const RESERVED_STATUSES = ['Pending', 'Approved', 'Partially Approved', 'Paid'];
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const tenantOf = (req) => req.user?.tenantId || 'default';
const snapshotPolicy = (policy) => ({
  categoryName: policy.categoryName,
  description: policy.description,
  maxAmount: policy.maxAmount,
  frequency: policy.frequency,
  assignmentType: policy.assignmentType,
  assignedTo: policy.assignedTo,
  isActive: policy.isActive,
});

const policyPayload = (body) => {
  const categoryName = String(body.categoryName || '').trim();
  const description = String(body.description || '').trim();
  const maxAmount = Number(body.maxAmount);
  const frequency = body.frequency;
  const assignmentType = body.assignmentType || 'All';
  const assignedTo = body.assignedTo || null;

  if (!categoryName || categoryName.length > 100) return { error: 'Enter a category name of 1 to 100 characters.' };
  if (!Number.isFinite(maxAmount) || maxAmount <= 0) return { error: 'The claim limit must be greater than zero.' };
  if (!['Per Claim', 'Monthly', 'Quarterly', 'Yearly'].includes(frequency)) {
    return { error: 'Choose a valid claim frequency.' };
  }
  if (!['All', 'Employee', 'Department', 'Designation'].includes(assignmentType)) {
    return { error: 'Choose a valid policy assignment.' };
  }
  if (assignmentType === 'All' && assignedTo) return { error: 'An all-employee policy cannot target a specific record.' };
  if (assignmentType !== 'All' && !mongoose.isValidObjectId(assignedTo)) {
    return { error: 'Select a valid employee, department, or designation for this policy.' };
  }
  if (description.length > 1000) return { error: 'The policy description cannot exceed 1000 characters.' };
  return { data: { categoryName, description, maxAmount, frequency, assignmentType, assignedTo } };
};

const validatePolicyTarget = async ({ assignmentType, assignedTo, tenantId }) => {
  if (assignmentType === 'All') return true;
  const model = {
    Employee,
    Department,
    Designation,
  }[assignmentType];
  return Boolean(await model.exists({
    _id: assignedTo,
    tenantId,
    ...(assignmentType === 'Employee' ? { isDeleted: { $ne: true } } : {}),
  }));
};

const appendPolicyHistory = (policy, action, userId) => {
  policy.history.push({
    action,
    changedBy: userId,
    changedAt: new Date(),
    snapshot: snapshotPolicy(policy),
  });
};

const policyForEmployee = async (employee, categoryId, categoryName) => {
  const policies = await ClaimPolicy.find({
    tenantId: employee.tenantId || 'default',
    isActive: true,
    ...(categoryId ? { _id: categoryId } : {}),
    ...(categoryName ? { categoryName } : {}),
  }).sort({ updatedAt: -1 });
  const departmentId = String(employee.department?._id || employee.department || '');
  const designationId = String(employee.designation?._id || employee.designation || '');
  const employeeId = String(employee._id);
  const matches = policies.filter((policy) => (
    policy.assignmentType === 'All'
    || (policy.assignmentType === 'Employee' && String(policy.assignedTo) === employeeId)
    || (policy.assignmentType === 'Department' && String(policy.assignedTo) === departmentId)
    || (policy.assignmentType === 'Designation' && String(policy.assignedTo) === designationId)
  ));
  const priority = { Employee: 3, Department: 2, Designation: 2, All: 1 };
  matches.sort((left, right) => priority[right.assignmentType] - priority[left.assignmentType]);
  return matches[0] || null;
};

const claimsInPeriod = async ({ employee, policy, expenseDate, excludeId }) => {
  const periodQuery = getClaimPeriodQuery(expenseDate, policy.frequency);
  if (!periodQuery) return null;
  return Claim.find({
    employee: employee._id,
    policy: policy._id,
    tenantId: employee.tenantId || 'default',
    status: { $in: RESERVED_STATUSES },
    ...periodQuery,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  }).select('amount approvedAmount status');
};

const checkLimit = async ({ employee, policy, amount, expenseDate, excludeId }) => {
  const claims = await claimsInPeriod({ employee, policy, expenseDate, excludeId });
  if (!claims) return { error: 'Enter a valid expense date.' };
  const remaining = getRemainingAmount({ limit: policy.maxAmount, claims, frequency: policy.frequency });
  if (amount > remaining) {
    return {
      error: `This claim exceeds the available ${policy.frequency.toLowerCase()} limit. Maximum available for ${policy.categoryName}: ₹${remaining.toFixed(2)}.`,
    };
  }
  return { remaining };
};

const validReceipt = (file) => {
  if (!file) return true;
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) return false;
  if (file.mimetype === 'application/pdf') return file.buffer.subarray(0, 5).toString() === '%PDF-';
  if (file.mimetype === 'image/png') return file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
};

const receiptMetadata = (uploadedFile) => ({
    fileName: uploadedFile.fileName,
    contentType: uploadedFile.contentType,
    size: uploadedFile.size,
    url: uploadedFile.url,
    publicId: uploadedFile.publicId,
    resourceType: uploadedFile.resourceType,
    uploadedAt: uploadedFile.uploadedAt,
});

const attachReceipt = (claim, uploadedFile) => {
  if (uploadedFile) claim.receipt = receiptMetadata(uploadedFile);
};

const populateClaims = (query) => query
  .populate({ path: 'employee', select: 'fullName employeeCode email department designation', populate: [{ path: 'department', select: 'name' }, { path: 'designation', select: 'title name' }] })
  .populate('policy', 'categoryName frequency maxAmount')
  .populate('history.changedBy', 'name email');

export const uploadReceipt = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      callback(new Error('Supporting bills must be a PDF, JPG, or PNG file.'));
      return;
    }
    callback(null, true);
  },
});

export const handleUploadError = (error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'Receipts must be 5 MB or smaller.'
      : 'Unable to upload the receipt.';
    return res.status(400).json({ success: false, message });
  }
  if (error) return res.status(400).json({ success: false, message: error.message || 'Unable to upload the receipt.' });
  return next();
};

export const getClaimPolicies = async (req, res) => {
  const policies = await ClaimPolicy.find({ tenantId: tenantOf(req) })
    .populate('history.changedBy', 'name email')
    .sort({ categoryName: 1, updatedAt: -1 });
  res.json({ success: true, data: policies });
};

export const getClaimPolicyOptions = async (req, res) => {
  const [employees, departments, designations] = await Promise.all([
    Employee.find({ tenantId: tenantOf(req), isDeleted: { $ne: true } }).select('fullName employeeCode').sort({ fullName: 1 }),
    Department.find({ tenantId: tenantOf(req) }).select('name').sort({ name: 1 }),
    Designation.find({ tenantId: tenantOf(req) }).select('title name').sort({ title: 1, name: 1 }),
  ]);
  res.json({ success: true, data: { employees, departments, designations } });
};

export const createClaimPolicy = async (req, res) => {
  const result = policyPayload(req.body);
  if (result.error) return res.status(400).json({ success: false, message: result.error });
  if (!await validatePolicyTarget({ ...result.data, tenantId: tenantOf(req) })) {
    return res.status(404).json({ success: false, message: 'The selected policy target was not found.' });
  }
  const policy = new ClaimPolicy({
    ...result.data,
    tenantId: tenantOf(req),
    history: [{
      action: 'Created',
      changedBy: req.user._id,
      snapshot: result.data,
    }],
  });
  await policy.save();
  res.status(201).json({ success: true, data: policy });
};

export const updateClaimPolicy = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'A valid policy ID is required.' });
  }
  const policy = await ClaimPolicy.findOne({ _id: req.params.id, tenantId: tenantOf(req) });
  if (!policy) return res.status(404).json({ success: false, message: 'Claim policy not found.' });
  if (req.body.isActive !== undefined && typeof req.body.isActive !== 'boolean') {
    return res.status(400).json({ success: false, message: 'Policy active status must be true or false.' });
  }
  const result = policyPayload({ ...policy.toObject(), ...req.body });
  if (result.error) return res.status(400).json({ success: false, message: result.error });
  if (!await validatePolicyTarget({ ...result.data, tenantId: tenantOf(req) })) {
    return res.status(404).json({ success: false, message: 'The selected policy target was not found.' });
  }
  appendPolicyHistory(policy, 'Updated', req.user._id);
  Object.assign(policy, result.data);
  if (req.body.isActive !== undefined) policy.isActive = req.body.isActive;
  await policy.save();
  res.json({ success: true, data: policy });
};

export const deactivateClaimPolicy = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'A valid policy ID is required.' });
  }
  const policy = await ClaimPolicy.findOne({ _id: req.params.id, tenantId: tenantOf(req) });
  if (!policy) return res.status(404).json({ success: false, message: 'Claim policy not found.' });
  if (policy.isActive) {
    appendPolicyHistory(policy, 'Deactivated', req.user._id);
    policy.isActive = false;
    await policy.save();
  }
  res.json({ success: true, data: policy, message: 'Claim policy deactivated. Its history and past claims were preserved.' });
};

export const getEmployeeClaims = async (req, res) => {
  const requestedExpenseDate = req.query.expenseDate;
  const balanceDate = requestedExpenseDate ? new Date(requestedExpenseDate) : new Date();
  if (Number.isNaN(balanceDate.getTime())) {
    return res.status(400).json({ success: false, message: 'Enter a valid expense date to calculate claim balances.' });
  }
  const [policies, claims] = await Promise.all([
    ClaimPolicy.find({ tenantId: tenantOf(req), isActive: true }).sort({ categoryName: 1 }),
    Claim.find({ employee: req.employee._id, tenantId: tenantOf(req) })
      .populate('policy', 'categoryName frequency maxAmount')
      .populate('history.changedBy', 'name email')
      .sort({ expenseDate: -1, createdAt: -1 }),
  ]);
  const eligiblePolicies = [];
  const categories = [...new Set(policies.map((policy) => policy.categoryName))];
  for (const categoryName of categories) {
    const policy = await policyForEmployee(req.employee, null, categoryName);
    if (!policy) continue;
    const period = getClaimPeriodQuery(balanceDate, policy.frequency);
    const reservedClaims = period
      ? await Claim.find({
        employee: req.employee._id,
        policy: policy._id,
        tenantId: tenantOf(req),
        status: { $in: RESERVED_STATUSES },
        ...period,
      }).select('amount approvedAmount status')
      : [];
    const remaining = getRemainingAmount({ limit: policy.maxAmount, claims: reservedClaims, frequency: policy.frequency });
    eligiblePolicies.push({
      policy,
      utilized: Number((policy.maxAmount - remaining).toFixed(2)),
      remaining,
    });
  }
  res.json({ success: true, data: { policies: eligiblePolicies, claims } });
};

export const createEmployeeClaim = async (req, res) => {
  if (!validReceipt(req.file)) {
    return res.status(400).json({ success: false, message: 'The uploaded file does not match a valid PDF, JPG, or PNG receipt.' });
  }
  const amount = Number(req.body.amount);
  const expenseDate = new Date(req.body.expenseDate);
  const description = String(req.body.description || '').trim();
  if (!mongoose.isValidObjectId(req.body.policyId)) {
    return res.status(400).json({ success: false, message: 'Choose an available claim category.' });
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ success: false, message: 'Enter a claim amount greater than zero.' });
  }
  if (
    Number.isNaN(expenseDate.getTime())
    || !/^\d{4}-\d{2}-\d{2}$/.test(req.body.expenseDate || '')
    || expenseDate.toISOString().slice(0, 10) !== req.body.expenseDate
  ) {
    return res.status(400).json({ success: false, message: 'Enter a valid expense date.' });
  }
  if (!description || description.length > 2000) {
    return res.status(400).json({ success: false, message: 'Enter a description of 1 to 2000 characters.' });
  }
  const requestedPolicy = await ClaimPolicy.findOne({
    _id: req.body.policyId,
    tenantId: tenantOf(req),
    isActive: true,
  });
  const policy = requestedPolicy
    ? await policyForEmployee(req.employee, null, requestedPolicy.categoryName)
    : null;
  if (!policy || String(policy._id) !== String(req.body.policyId)) {
    return res.status(400).json({ success: false, message: 'This category is inactive or is not assigned to you.' });
  }
  const result = await withClaimPeriodLock({ employee: req.employee, policy, expenseDate }, async () => {
    const limit = await checkLimit({ employee: req.employee, policy, amount, expenseDate });
    if (limit.error) return limit;
    const submittedAt = new Date();
    const claim = new Claim({
      employee: req.employee._id,
      policy: policy._id,
      categoryName: policy.categoryName,
      expenseDate,
      amount,
      description,
      tenantId: tenantOf(req),
      submittedAt,
      statusUpdatedAt: submittedAt,
      history: [{ status: 'Pending', remarks: 'Claim submitted', changedBy: req.user._id }],
    });
    let uploadedFile;
    try {
      uploadedFile = req.file
        ? await uploadCloudinaryFile(req.file, { folder: 'hrms/claims/receipts' })
        : null;
      attachReceipt(claim, uploadedFile);
      await claim.save();
    } catch (error) {
      if (uploadedFile) await deleteCloudinaryFileOrQueue(uploadedFile);
      throw error;
    }
    return { claim };
  });
  if (result.error) {
    return res.status(result.status || 400).json({ success: false, message: result.error });
  }
  const { claim } = result;
  await Promise.all([
    notifyTenantAdmins({
      io: req.app.get('io'),
      tenantId: tenantOf(req),
      excludeUserId: req.user._id,
      title: 'New expense claim',
      message: `${req.employee.fullName} submitted a ${policy.categoryName} claim for ₹${amount.toFixed(2)}.`,
    }),
  ]);
  const responseClaim = claim.toObject();
  res.status(201).json({ success: true, data: responseClaim });
};

export const updateEmployeeClaim = async (req, res) => {
  if (!validReceipt(req.file)) {
    return res.status(400).json({ success: false, message: 'The uploaded file does not match a valid PDF, JPG, or PNG receipt.' });
  }
  const claim = await Claim.findOne({
    _id: req.params.id,
    employee: req.employee._id,
    tenantId: tenantOf(req),
    status: 'Pending',
  });
  if (!claim) return res.status(404).json({ success: false, message: 'Pending claim not found.' });
  const amount = req.body.amount === undefined ? claim.amount : Number(req.body.amount);
  const expenseDate = req.body.expenseDate === undefined ? claim.expenseDate : new Date(req.body.expenseDate);
  const description = req.body.description === undefined ? claim.description : String(req.body.description).trim();
  const policyId = req.body.policyId || String(claim.policy);
  if (
    !Number.isFinite(amount)
    || amount <= 0
    || Number.isNaN(expenseDate.getTime())
    || (req.body.expenseDate !== undefined && expenseDate.toISOString().slice(0, 10) !== req.body.expenseDate)
    || !description
    || description.length > 2000
  ) {
    return res.status(400).json({ success: false, message: 'Enter a valid expense date, positive amount, and description.' });
  }
  if (!mongoose.isValidObjectId(policyId)) {
    return res.status(400).json({ success: false, message: 'Choose an available claim category.' });
  }
  const requestedPolicy = await ClaimPolicy.findOne({ _id: policyId, tenantId: tenantOf(req), isActive: true });
  const policy = requestedPolicy
    ? await policyForEmployee(req.employee, null, requestedPolicy.categoryName)
    : null;
  if (!policy || String(policy._id) !== String(policyId)) {
    return res.status(400).json({ success: false, message: 'This category is inactive or is not assigned to you.' });
  }
  const updatedFields = {
    policy: policy._id,
    categoryName: policy.categoryName,
    amount,
    expenseDate,
    description,
  };
  const result = await withClaimPeriodLock({ employee: req.employee, policy, expenseDate }, async () => {
    const limit = await checkLimit({ employee: req.employee, policy, amount, expenseDate, excludeId: claim._id });
    if (limit.error) return limit;
    let uploadedFile;
    let updatedClaim;
    try {
      if (req.file) {
        uploadedFile = await uploadCloudinaryFile(req.file, { folder: 'hrms/claims/receipts' });
        updatedFields.receipt = receiptMetadata(uploadedFile);
      }
      updatedClaim = await Claim.findOneAndUpdate(
        {
          _id: claim._id,
          employee: req.employee._id,
          tenantId: tenantOf(req),
          status: 'Pending',
          updatedAt: claim.updatedAt,
        },
        {
          $set: updatedFields,
          $push: { history: { status: 'Pending', remarks: 'Claim details updated', changedBy: req.user._id } },
        },
        { returnDocument: 'after' }
      );
    } catch (error) {
      if (uploadedFile) await deleteCloudinaryFileOrQueue(uploadedFile);
      throw error;
    }
    if (!updatedClaim) {
      if (uploadedFile) await deleteCloudinaryFileOrQueue(uploadedFile);
      return { error: 'This claim is no longer pending and cannot be edited.', status: 409 };
    }
    const oldReceipt = claim.receipt?.publicId
      ? { publicId: claim.receipt.publicId, resourceType: claim.receipt.resourceType }
      : null;
    const cleanup = uploadedFile && oldReceipt
      ? await deleteCloudinaryFileOrQueue(oldReceipt)
      : { queued: false };
    return { claim: updatedClaim, cleanupPending: cleanup.queued };
  });
  if (result.error) {
    return res.status(result.status || 400).json({ success: false, message: result.error });
  }
  res.json({
    success: true,
    data: result.claim,
    ...(result.cleanupPending ? { message: 'Claim updated. Previous receipt deletion is queued for retry.' } : {}),
  });
};

export const cancelEmployeeClaim = async (req, res) => {
  const claim = await Claim.findOneAndUpdate({
    _id: req.params.id,
    employee: req.employee._id,
    tenantId: tenantOf(req),
    status: 'Pending',
  }, {
    $set: { status: 'Cancelled', remarks: 'Cancelled by employee', statusUpdatedAt: new Date() },
    $push: { history: { status: 'Cancelled', remarks: 'Cancelled by employee', changedBy: req.user._id } },
  }, { returnDocument: 'after' });
  if (!claim) return res.status(404).json({ success: false, message: 'Pending claim not found.' });
  res.json({ success: true, data: claim });
};

export const getClaims = async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const filter = { tenantId: tenantOf(req) };
  if (req.query.status && CLAIM_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (req.query.category) filter.policy = req.query.category;
  if (req.query.startDate || req.query.endDate) {
    filter.expenseDate = {};
    if (req.query.startDate) filter.expenseDate.$gte = new Date(req.query.startDate);
    if (req.query.endDate) filter.expenseDate.$lte = new Date(req.query.endDate);
  }
  if (req.query.search?.trim()) {
    const search = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const employees = await Employee.find({
      tenantId: tenantOf(req),
      $or: [{ fullName: new RegExp(search, 'i') }, { employeeCode: new RegExp(search, 'i') }],
    }).select('_id');
    filter.employee = { $in: employees.map((employee) => employee._id) };
  }
  const [claims, total] = await Promise.all([
    populateClaims(Claim.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)),
    Claim.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: claims,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
};

export const getClaimsSummary = async (req, res) => {
  const summary = await Claim.aggregate([
    { $match: { tenantId: tenantOf(req) } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        pending: { $sum: { $cond: [{ $eq: ['$status', 'Pending'] }, 1, 0] } },
        approved: { $sum: { $cond: [{ $in: ['$status', ['Approved', 'Partially Approved']] }, 1, 0] } },
        paidAmount: { $sum: { $cond: [{ $eq: ['$status', 'Paid'] }, '$approvedAmount', 0] } },
        pendingAmount: { $sum: { $cond: [{ $eq: ['$status', 'Pending'] }, '$amount', 0] } },
      },
    },
  ]);
  res.json({
    success: true,
    data: summary[0] || { total: 0, pending: 0, approved: 0, paidAmount: 0, pendingAmount: 0 },
  });
};

export const getClaimEmployeeSummary = async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const [groups, countResult] = await Promise.all([
    Claim.aggregate([
      { $match: { tenantId: tenantOf(req) } },
      {
        $group: {
          _id: '$employee',
          totalClaims: { $sum: 1 },
          pendingClaims: { $sum: { $cond: [{ $eq: ['$status', 'Pending'] }, 1, 0] } },
          claimedAmount: { $sum: '$amount' },
          approvedAmount: {
            $sum: { $cond: [{ $in: ['$status', ['Approved', 'Partially Approved', 'Paid']] }, '$approvedAmount', 0] },
          },
          paidAmount: { $sum: { $cond: [{ $eq: ['$status', 'Paid'] }, '$approvedAmount', 0] } },
        },
      },
      { $sort: { paidAmount: -1, totalClaims: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
    ]),
    Claim.aggregate([
      { $match: { tenantId: tenantOf(req) } },
      { $group: { _id: '$employee' } },
      { $count: 'total' },
    ]),
  ]);
  const employeeIds = groups.map((group) => group._id);
  const employees = await Employee.find({ _id: { $in: employeeIds }, tenantId: tenantOf(req) })
    .select('fullName employeeCode department designation')
    .populate('department', 'name')
    .populate('designation', 'title name');
  const employeesById = new Map(employees.map((employee) => [String(employee._id), employee]));
  res.json({
    success: true,
    data: groups.map((group) => ({ ...group, employee: employeesById.get(String(group._id)) || null })),
    pagination: { page, limit, total: countResult[0]?.total || 0, pages: Math.ceil((countResult[0]?.total || 0) / limit) },
  });
};

const sendClaimStatusNotification = async (req, claim) => {
  const employee = await Employee.findOne({ _id: claim.employee, tenantId: tenantOf(req) }).select('user fullName');
  return notifyEmployee({
    io: req.app.get('io'),
    employee,
    tenantId: tenantOf(req),
    title: `Claim ${claim.status.toLowerCase()}`,
    message: `${claim.categoryName} claim for ₹${Number(claim.amount).toFixed(2)} is ${claim.status.toLowerCase()}${claim.remarks ? `: ${claim.remarks}` : '.'}`,
    type: ['Approved', 'Paid'].includes(claim.status) ? 'success' : ['Rejected', 'Cancelled'].includes(claim.status) ? 'warning' : 'info',
  });
};

const reviewClaim = async (req, claim, { status, approvedAmount, remarks }) => {
  if (claim.status !== 'Pending') return { error: 'Only pending claims can be reviewed.' };
  if (!['Approved', 'Partially Approved', 'Rejected'].includes(status)) {
    return { error: 'Choose Approved, Partially Approved, or Rejected.' };
  }
  const amount = status === 'Rejected' ? 0 : Number(approvedAmount ?? claim.amount);
  if (!Number.isFinite(amount) || amount < 0 || amount > claim.amount) {
    return { error: 'The approved amount must be between zero and the claimed amount.' };
  }
  if (status === 'Approved' && amount !== claim.amount) {
    return { error: 'Use Partially Approved when approving less than the claimed amount.' };
  }
  if (status === 'Partially Approved' && (amount <= 0 || amount >= claim.amount)) {
    return { error: 'A partial approval must be greater than zero and less than the claimed amount.' };
  }
  const reviewRemarks = String(remarks || '').trim();
  if (!reviewRemarks || reviewRemarks.length > 1000) return { error: 'Review remarks are required (maximum 1000 characters).' };
  const reviewedAt = new Date();
  const statusFields = { status, approvedAmount: amount, remarks: reviewRemarks, statusUpdatedAt: reviewedAt };
  if (status === 'Rejected') statusFields.rejectedAt = reviewedAt;
  else statusFields.approvedAt = reviewedAt;
  const updatedClaim = await Claim.findOneAndUpdate(
    { _id: claim._id, tenantId: tenantOf(req), status: 'Pending' },
    {
      $set: statusFields,
      $push: { history: { status, remarks: reviewRemarks, changedBy: req.user._id } },
    },
    { returnDocument: 'after' }
  );
  if (!updatedClaim) return { error: 'This claim has already been reviewed. Refresh the claims list.', status: 409 };
  await sendClaimStatusNotification(req, updatedClaim);
  return { data: updatedClaim };
};

export const reviewClaimByAdmin = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'A valid claim ID is required.' });
  const claim = await Claim.findOne({ _id: req.params.id, tenantId: tenantOf(req) });
  if (!claim) return res.status(404).json({ success: false, message: 'Claim not found.' });
  const result = await reviewClaim(req, claim, req.body);
  if (result.error) return res.status(result.status || 400).json({ success: false, message: result.error });
  res.json({ success: true, data: result.data });
};

export const reviewClaimsBulk = async (req, res) => {
  const { claimIds, status, remarks } = req.body;
  if (!Array.isArray(claimIds) || !claimIds.length || claimIds.length > 100 || claimIds.some((id) => !mongoose.isValidObjectId(id))) {
    return res.status(400).json({ success: false, message: 'Select between 1 and 100 valid claims.' });
  }
  if (!['Approved', 'Rejected'].includes(status) || !String(remarks || '').trim()) {
    return res.status(400).json({ success: false, message: 'Bulk review requires Approved or Rejected and review remarks.' });
  }
  const claims = await Claim.find({
    _id: { $in: claimIds },
    tenantId: tenantOf(req),
    status: 'Pending',
  });
  if (claims.length !== new Set(claimIds.map(String)).size) {
    return res.status(409).json({ success: false, message: 'One or more selected claims are missing or no longer pending. Refresh and try again.' });
  }
  const results = [];
  for (const claim of claims) {
    const result = await reviewClaim(req, claim, {
      status,
      approvedAmount: status === 'Approved' ? claim.amount : 0,
      remarks,
    });
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    results.push(result.data);
  }
  res.json({ success: true, data: results });
};

export const payClaim = async (req, res) => {
  const claim = await Claim.findOne({
    _id: req.params.id,
    tenantId: tenantOf(req),
    status: { $in: ['Approved', 'Partially Approved'] },
    payroll: null,
  });
  if (!claim) return res.status(404).json({ success: false, message: 'Claim not found.' });
  const { paymentDate, paymentMode, paymentReference } = req.body;
  const date = paymentDate ? new Date(paymentDate) : new Date();
  const paidAt = new Date();
  const mode = String(paymentMode || '').trim();
  if (Number.isNaN(date.getTime()) || !mode || mode.length > 100 || String(paymentReference || '').length > 150) {
    return res.status(400).json({ success: false, message: 'Enter a valid payment date, payment mode, and reference number (optional, maximum 150 characters).' });
  }
  const paidClaim = await Claim.findOneAndUpdate(
    {
      _id: claim._id,
      tenantId: tenantOf(req),
      status: { $in: ['Approved', 'Partially Approved'] },
      payroll: null,
    },
    {
      $set: {
        status: 'Paid',
        paidAt,
        statusUpdatedAt: paidAt,
        paymentDate: date,
        paymentMode: mode,
        paymentReference: String(paymentReference || '').trim(),
      },
      $push: { history: { status: 'Paid', remarks: `Paid by ${mode}`, changedBy: req.user._id } },
    },
    { returnDocument: 'after' }
  );
  if (!paidClaim) return res.status(409).json({ success: false, message: 'This claim has already been paid or linked to payroll.' });
  await sendClaimStatusNotification(req, paidClaim);
  res.json({ success: true, data: paidClaim });
};

export const linkClaimToPayroll = async (req, res) => {
  const claim = await Claim.findOne({
    _id: req.params.id,
    tenantId: tenantOf(req),
    status: { $in: ['Approved', 'Partially Approved'] },
    payroll: null,
  });
  if (!claim) return res.status(409).json({ success: false, message: 'This claim is not available for payroll reimbursement or has already been linked.' });
  if (!mongoose.isValidObjectId(req.body.payrollId)) {
    return res.status(400).json({ success: false, message: 'Choose a valid payroll run.' });
  }
  const linkedClaim = await Claim.findOneAndUpdate(
    { _id: claim._id, tenantId: tenantOf(req), status: { $in: ['Approved', 'Partially Approved'] }, payroll: null },
    { $set: { payroll: req.body.payrollId } },
    { returnDocument: 'after' }
  );
  if (!linkedClaim) return res.status(409).json({ success: false, message: 'This claim has already been linked to another payment.' });
  const payroll = await Payroll.findOneAndUpdate(
    {
      _id: req.body.payrollId,
      employee: claim.employee,
      tenantId: tenantOf(req),
      status: { $in: ['Draft', 'Processed'] },
      claimIds: { $ne: claim._id },
    },
    {
      $inc: { reimbursements: claim.approvedAmount, netSalary: claim.approvedAmount },
      $addToSet: { claimIds: claim._id },
    },
    { returnDocument: 'after' }
  );
  if (!payroll) {
    await Claim.updateOne({ _id: claim._id, payroll: req.body.payrollId }, { $set: { payroll: null } });
    return res.status(409).json({ success: false, message: 'The payroll run must belong to this employee and still be Draft or Processed.' });
  }
  claim.history.push({ status: claim.status, remarks: `Linked to payroll ${payroll.month} ${payroll.year}`, changedBy: req.user._id });
  await claim.save();
  res.json({ success: true, data: { claim, payroll } });
};

export const getEmployeePayrollOptions = async (req, res) => {
  const payrolls = await Payroll.find({
    tenantId: tenantOf(req),
    status: { $in: ['Draft', 'Processed'] },
  }).populate('employee', 'fullName employeeCode').sort({ year: -1, createdAt: -1 });
  res.json({ success: true, data: payrolls });
};

export const downloadClaimReceipt = async (req, res) => {
  const filter = { _id: req.params.id, tenantId: tenantOf(req) };
  if (req.employee) filter.employee = req.employee._id;
  const claim = await Claim.findOne(filter).select('receipt');
  if (!claim?.receipt?.publicId) return res.status(404).json({ success: false, message: 'Receipt not found.' });
  const attachment = req.query.inline !== 'true';
  const file = await downloadCloudinaryFile(claim.receipt, { attachment });
  res.setHeader('Content-Type', claim.receipt.contentType);
  res.setHeader('Content-Disposition', `${attachment ? 'attachment' : 'inline'}; filename="${claim.receipt.fileName || 'claim-receipt'}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.send(file);
};

export const deleteClaimReceipt = async (req, res) => {
  const filter = { _id: req.params.id, tenantId: tenantOf(req) };
  if (req.employee) {
    filter.employee = req.employee._id;
    filter.status = 'Pending';
  }
  const claim = await Claim.findOne(filter).select('receipt');
  if (!claim?.receipt?.publicId) {
    return res.status(404).json({ success: false, message: 'Receipt not found.' });
  }
  const oldReceipt = {
    publicId: claim.receipt.publicId,
    resourceType: claim.receipt.resourceType,
  };
  const updatedClaim = await Claim.findOneAndUpdate(
    { ...filter, 'receipt.publicId': oldReceipt.publicId },
    { $unset: { receipt: 1 } },
    { returnDocument: 'after' }
  );
  if (!updatedClaim) {
    return res.status(409).json({ success: false, message: 'The receipt changed before it could be deleted. Refresh and try again.' });
  }
  const cleanup = await deleteCloudinaryFileOrQueue(oldReceipt);
  res.json({
    success: true,
    data: updatedClaim,
    message: cleanup.queued
      ? 'Receipt reference removed. Cloudinary deletion is queued for retry.'
      : 'Receipt deleted.',
  });
};

export const exportClaimsPdf = async (req, res) => {
  const filter = { tenantId: tenantOf(req) };
  if (req.query.status && CLAIM_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (req.query.category) filter.policy = req.query.category;
  const claims = await populateClaims(Claim.find(filter).sort({ createdAt: -1 }).limit(5000));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="claim-report.pdf"');
  const document = new PDFDocument({ size: 'A4', margin: 40, layout: 'landscape' });
  document.pipe(res);
  document.fontSize(18).font('Helvetica-Bold').text('Expense Claim Report');
  document.moveDown(0.5).font('Helvetica').fontSize(8);
  document.text('Employee                         Category                 Expense date       Claimed       Approved       Status');
  document.moveDown(0.5);
  for (const claim of claims) {
    const line = `${claim.employee?.fullName || '—'} (${claim.employee?.employeeCode || '—'})     ${claim.categoryName}     ${new Date(claim.expenseDate).toLocaleDateString('en-IN')}     ₹${claim.amount.toFixed(2)}     ₹${claim.approvedAmount.toFixed(2)}     ${claim.status}`;
    if (document.y > 540) document.addPage();
    document.text(line, { width: 750 });
  }
  document.end();
};

