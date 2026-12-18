import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import Payroll from '../models/Payroll.js';
import Claim from '../models/Claim.js';
import Employee from '../models/Employee.js';
import Company from '../models/Company.js';
import { calculatePayrollAmounts, getAttendanceSummary } from '../services/payrollCalculation.js';
import { hasPermission } from '../services/permissions.js';
import { IST_TIME_ZONE } from '../utils/timezone.js';
import { notifyEmployee, notifyTenantAdmins } from '../services/notificationService.js';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const AMOUNT_FIELDS = ['basicSalary', 'hra', 'allowances', 'bonuses', 'deductions', 'tax'];
const NEXT_STATUS = { Draft: 'Processed', Processed: 'Approved', Approved: 'Paid' };

const hasPayrollPermission = (user, action) => hasPermission(user, 'payroll', action);

const buildPayrollData = (body) => {
  const year = Number(body.year);
  if (!body.employeeId || !mongoose.Types.ObjectId.isValid(body.employeeId)) {
    return { error: 'A valid employee is required' };
  }
  if (!MONTHS.includes(body.month) || !Number.isInteger(year) || year < 2000 || year > 2100) {
    return { error: 'A valid payroll month and year are required' };
  }

  const amounts = {};
  for (const field of AMOUNT_FIELDS) {
    const rawValue = body[field];
    if (field === 'basicSalary' && (rawValue === undefined || rawValue === '')) {
      return { error: 'Basic salary is required' };
    }

    const value = rawValue === undefined || rawValue === '' ? 0 : Number(rawValue);
    if (!Number.isFinite(value) || value < 0) {
      return { error: `${field} must be a non-negative number` };
    }
    amounts[field] = value;
  }

  const netSalary = amounts.basicSalary + amounts.hra + amounts.allowances + amounts.bonuses
    - amounts.deductions - amounts.tax;
  if (netSalary < 0) {
    return { error: 'Deductions and tax cannot exceed gross earnings' };
  }

  return {
    data: {
      employee: body.employeeId,
      month: body.month,
      year,
      ...amounts,
      netSalary,
    },
  };
};

export const getPayrollPreview = async (req, res) => {
  const { employeeId, month, year } = req.query;
  if (!mongoose.Types.ObjectId.isValid(employeeId)) {
    return res.status(400).json({ success: false, message: 'A valid employee is required' });
  }
  const employee = await Employee.findOne({
    _id: employeeId,
    tenantId: req.user.tenantId || 'default',
    isDeleted: { $ne: true },
  });
  if (!employee) {
    return res.status(404).json({ success: false, message: 'Employee not found' });
  }
  const summary = await getAttendanceSummary(employee, month, year);
  if (summary.error) {
    return res.status(400).json({ success: false, message: summary.error });
  }
  res.json({ success: true, data: summary });
};

export const getPayrolls = async (req, res) => {
  const records = await Payroll.find({ tenantId: req.user.tenantId || 'default' })
    .populate('employee')
    .sort({ year: -1, createdAt: -1 });
  res.json({ success: true, data: records });
};

export const getPayrollSummary = async (req, res) => {
  const summary = await Payroll.aggregate([
    { $match: { tenantId: req.user.tenantId || 'default' } },
    {
      $group: {
        _id: null,
        totalNet: { $sum: '$netSalary' },
        totalRuns: { $sum: 1 },
        processed: { $sum: { $cond: [{ $eq: ['$status', 'Processed'] }, 1, 0] } },
        approved: { $sum: { $cond: [{ $eq: ['$status', 'Approved'] }, 1, 0] } },
        paid: { $sum: { $cond: [{ $eq: ['$status', 'Paid'] }, 1, 0] } },
      },
    },
  ]);

  res.json({
    success: true,
    data: summary[0] || { totalNet: 0, totalRuns: 0, processed: 0, approved: 0, paid: 0 },
  });
};

export const createPayrollRun = async (req, res) => {
  const result = buildPayrollData(req.body);
  if (result.error) {
    return res.status(400).json({ success: false, message: result.error });
  }

  const employee = await Employee.findOne({
    _id: result.data.employee,
    tenantId: req.user.tenantId || 'default',
    isDeleted: { $ne: true },
  });
  if (!employee) {
    return res.status(404).json({ success: false, message: 'Employee not found' });
  }
  const attendanceSummary = await getAttendanceSummary(employee, result.data.month, result.data.year);
  if (attendanceSummary.error) {
    return res.status(400).json({ success: false, message: attendanceSummary.error });
  }
  const salaryBasis = Object.fromEntries(AMOUNT_FIELDS.map((field) => [field, result.data[field]]));
  const calculation = calculatePayrollAmounts(salaryBasis, attendanceSummary);
  if (calculation.error) {
    return res.status(400).json({ success: false, message: calculation.error });
  }
  Object.assign(result.data, calculation.data);

  const existing = await Payroll.findOne({
    employee: result.data.employee,
    month: result.data.month,
    year: result.data.year,
  });
  if (existing) {
    return res.status(409).json({ success: false, message: 'A payroll run already exists for this employee and period' });
  }

  const payroll = await Payroll.create({
    ...result.data,
    attendanceSummary,
    salaryBasis,
    tenantId: employee.tenantId || 'default',
    status: 'Processed',
    statusUpdatedAt: new Date(),
  });
  await Promise.all([
    notifyEmployee({
      io: req.app.get('io'), employee, tenantId: employee.tenantId,
      title: 'Payroll processed',
      message: `Your ${result.data.month} ${result.data.year} payroll has been processed.`,
      type: 'success',
    }),
    notifyTenantAdmins({
      io: req.app.get('io'), tenantId: employee.tenantId, excludeUserId: req.user._id,
      title: 'Payroll run processed',
      message: `Payroll for ${employee.fullName}, ${result.data.month} ${result.data.year}, was processed.`,
    }),
  ]);
  res.status(201).json({ success: true, data: payroll });
};

export const updatePayroll = async (req, res) => {
  const payroll = await Payroll.findOne({
    _id: req.params.id,
    tenantId: req.user.tenantId || 'default',
  });
  if (!payroll) {
    return res.status(404).json({ success: false, message: 'Payroll record not found' });
  }

  const previousStatus = payroll.status;
  const requestedStatus = req.body.status;
  const hasSalaryChanges = AMOUNT_FIELDS.some((field) => req.body[field] !== undefined);
  if (requestedStatus && requestedStatus !== payroll.status) {
    if (NEXT_STATUS[payroll.status] !== requestedStatus) {
      return res.status(400).json({ success: false, message: `Payroll status cannot move from ${payroll.status} to ${requestedStatus}` });
    }
    if (['Approved', 'Paid'].includes(requestedStatus) && !hasPayrollPermission(req.user, 'approve')) {
      return res.status(403).json({ success: false, message: 'You do not have permission to approve payroll.' });
    }
    const statusChangedAt = new Date();
    payroll.status = requestedStatus;
    payroll.statusUpdatedAt = statusChangedAt;
    if (requestedStatus === 'Approved') payroll.approvedAt = statusChangedAt;
    if (requestedStatus === 'Paid') {
      payroll.paymentDate = statusChangedAt;
      payroll.paidAt = statusChangedAt;
    }
  }

  if (hasSalaryChanges) {
    if (!hasPayrollPermission(req.user, 'edit')) {
      return res.status(403).json({ success: false, message: 'You do not have permission to edit payroll.' });
    }
    if (['Approved', 'Paid'].includes(payroll.status)) {
      return res.status(400).json({ success: false, message: 'Approved payroll records cannot be edited' });
    }
    const result = buildPayrollData({
      employeeId: String(payroll.employee),
      month: payroll.month,
      year: payroll.year,
      basicSalary: req.body.basicSalary === undefined ? payroll.salaryBasis?.basicSalary ?? payroll.basicSalary : req.body.basicSalary,
      hra: req.body.hra === undefined ? payroll.salaryBasis?.hra ?? payroll.hra : req.body.hra,
      allowances: req.body.allowances === undefined ? payroll.salaryBasis?.allowances ?? payroll.allowances : req.body.allowances,
      bonuses: req.body.bonuses === undefined ? payroll.salaryBasis?.bonuses ?? payroll.bonuses : req.body.bonuses,
      deductions: req.body.deductions === undefined ? payroll.salaryBasis?.deductions ?? payroll.deductions : req.body.deductions,
      tax: req.body.tax === undefined ? payroll.salaryBasis?.tax ?? payroll.tax : req.body.tax,
    });
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }
    const employee = await Employee.findOne({
      _id: payroll.employee,
      tenantId: req.user.tenantId || 'default',
      isDeleted: { $ne: true },
    });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }
    const attendanceSummary = await getAttendanceSummary(employee, payroll.month, payroll.year);
    if (attendanceSummary.error) {
      return res.status(400).json({ success: false, message: attendanceSummary.error });
    }
    const salaryBasis = Object.fromEntries(AMOUNT_FIELDS.map((field) => [field, result.data[field]]));
    const calculation = calculatePayrollAmounts(salaryBasis, attendanceSummary, payroll.reimbursements);
    if (calculation.error) {
      return res.status(400).json({ success: false, message: calculation.error });
    }
    Object.assign(payroll, calculation.data, { attendanceSummary, salaryBasis });
  }

  await payroll.save();
  if (payroll.status === 'Paid') {
    const linkedClaims = await Claim.find({
      payroll: payroll._id,
      tenantId: req.user.tenantId || 'default',
      status: { $in: ['Approved', 'Partially Approved'] },
    });
    for (const claim of linkedClaims) {
      claim.status = 'Paid';
      claim.paidAt = payroll.paidAt || payroll.paymentDate;
      claim.statusUpdatedAt = payroll.paidAt || payroll.paymentDate;
      claim.paymentDate = payroll.paymentDate;
      claim.paymentMode = 'Payroll';
      claim.paymentReference = String(payroll._id);
      claim.history.push({
        status: 'Paid',
        remarks: `Reimbursed with ${payroll.month} ${payroll.year} payroll`,
        changedBy: req.user._id,
      });
      await claim.save();
      const claimEmployee = await Employee.findOne({ _id: claim.employee, tenantId: req.user.tenantId || 'default' })
        .select('user fullName');
      await notifyEmployee({
        io: req.app.get('io'),
        employee: claimEmployee,
        tenantId: req.user.tenantId || 'default',
        title: 'Claim paid',
        message: `${claim.categoryName} claim for ₹${Number(claim.approvedAmount).toFixed(2)} was paid through payroll.`,
        type: 'success',
      });
    }
  }
  const employee = await Employee.findOne({ _id: payroll.employee, tenantId: req.user.tenantId || 'default' })
    .select('user fullName tenantId');
  const statusChanged = previousStatus !== payroll.status;
  await Promise.all([
    notifyEmployee({
      io: req.app.get('io'), employee, tenantId: req.user.tenantId || 'default',
      title: statusChanged ? `Payroll ${payroll.status.toLowerCase()}` : 'Payroll updated',
      message: statusChanged
        ? `Your ${payroll.month} ${payroll.year} payroll status is now ${payroll.status}.`
        : `Your ${payroll.month} ${payroll.year} payroll details were updated.`,
      type: payroll.status === 'Paid' ? 'success' : 'info',
    }),
    notifyTenantAdmins({
      io: req.app.get('io'), tenantId: req.user.tenantId || 'default', excludeUserId: req.user._id,
      title: statusChanged ? `Payroll ${payroll.status.toLowerCase()}` : 'Payroll updated',
      message: `Payroll for ${employee?.fullName || 'an employee'}, ${payroll.month} ${payroll.year}, was ${statusChanged ? `moved to ${payroll.status}` : 'updated'}.`,
    }),
  ]);
  res.json({ success: true, data: payroll });
};

export const downloadPayslip = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'A valid payroll record ID is required' });
  }

  const payrollFilter = { _id: req.params.id, tenantId: req.user.tenantId || 'default' };
  if (req.employee) payrollFilter.employee = req.employee._id;

  const payroll = await Payroll.findOne(payrollFilter)
    .populate({
      path: 'employee',
      populate: [{ path: 'department' }, { path: 'designation' }],
    });
  if (!payroll) {
    return res.status(404).json({ success: false, message: 'Payroll record not found' });
  }
  if (payroll.status !== 'Paid') {
    return res.status(409).json({ success: false, message: 'Payslips are available after payroll is paid' });
  }

  if (!payroll.employee) {
    return res.status(409).json({ success: false, message: 'Employee details are unavailable for this payroll record' });
  }

  const company = await Company.findOne({ tenantId: req.user.tenantId || 'default' })
    .sort({ createdAt: -1 });
  const employee = payroll.employee;
  const basicSalary = Number(payroll.basicSalary || 0);
  const hra = Number(payroll.hra || 0);
  const allowances = Number(payroll.allowances || 0);
  const bonuses = Number(payroll.bonuses || 0);
  const deductions = Number(payroll.deductions || 0);
  const tax = Number(payroll.tax || 0);
  const grossSalary = basicSalary + hra + allowances + bonuses;
  const totalDeductions = deductions + tax;
  const netSalary = Number(payroll.netSalary ?? grossSalary - totalDeductions);
  const paymentDate = payroll.paymentDate || payroll.updatedAt || payroll.createdAt;
  const formattedPaymentDate = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIME_ZONE,
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(paymentDate));
  const money = (value) => `INR ${Number(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  const filename = `payslip-${employee.employeeCode || employee._id}-${payroll.month}-${payroll.year}`
    .replace(/[^a-z0-9._-]/gi, '-');

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);

  const document = new PDFDocument({ size: 'A4', margin: 48 });
  document.pipe(res);

  const left = 48;
  const width = 499;
  const right = left + width;
  const drawRule = (y, color = '#d7dee8') => {
    document.moveTo(left, y).lineTo(right, y).lineWidth(1).strokeColor(color).stroke();
  };
  const drawRows = (rows, startY) => {
    let y = startY;
    rows.forEach(([label, value, emphasis]) => {
      const fontSize = emphasis ? 11 : 10;
      const valueWidth = width - 320;
      document.font(emphasis ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(fontSize)
        .fillColor('#263449');
      const rowHeight = Math.max(22, document.heightOfString(value, { width: valueWidth }) + 8);
      document.text(label, left + 10, y, { width: 300 });
      document.font(emphasis ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(fontSize)
        .text(value, left + 310, y, { width: valueWidth, align: 'right' });
      y += rowHeight;
      if (emphasis) drawRule(y - 7);
    });
    return y;
  };

  document.rect(left, 48, width, 86).fill('#17365d');
  document.fillColor('#ffffff').font('Helvetica-Bold').fontSize(19)
    .text(company?.name || 'HRMS Portal', left + 18, 64, { width: 330 });
  document.font('Helvetica').fontSize(10).fillColor('#dce7f5')
    .text(company?.legalName || 'Salary statement', left + 18, 92);
  document.font('Helvetica-Bold').fontSize(16).fillColor('#ffffff')
    .text('PAYSLIP', left + 350, 78, { width: 130, align: 'right' });

  document.y = 154;
  document.font('Helvetica-Bold').fontSize(12).fillColor('#17365d').text('PAYMENT DETAILS');
  let y = document.y + 12;
  y = drawRows([
    ['Salary month', `${payroll.month} ${payroll.year}`],
    ['Payment date (IST)', formattedPaymentDate],
    ['Payment status', payroll.status],
  ], y);

  document.y = y + 8;
  document.font('Helvetica-Bold').fontSize(12).fillColor('#17365d').text('EMPLOYEE DETAILS');
  y = document.y + 12;
  y = drawRows([
    ['Employee name', employee.fullName || '—'],
    ['Employee ID', employee.employeeCode || '—'],
    ['Department', employee.department?.name || '—'],
    ['Designation', employee.designation?.title || '—'],
    ['Email', employee.email || '—'],
    ['Phone', employee.phone || '—'],
  ], y);

  document.y = y + 8;
  document.font('Helvetica-Bold').fontSize(12).fillColor('#17365d').text('SALARY BREAKDOWN');
  y = document.y + 12;
  y = drawRows([
    ['Basic salary', money(basicSalary)],
    ['HRA', money(hra)],
    ['Allowances', money(allowances)],
    ['Bonus', money(bonuses)],
    ['Expense reimbursements', money(payroll.reimbursements)],
    ['Gross salary', money(grossSalary), true],
    ['Deductions', money(deductions)],
    ['Tax', money(tax)],
    ['Total deductions', money(totalDeductions), true],
    ['Net salary', money(netSalary), true],
  ], y);

  document.y = Math.max(y + 24, 730);
  drawRule(document.y);
  document.moveDown(0.8).font('Helvetica').fontSize(8).fillColor('#65758b')
    .text('This is a computer-generated payslip and does not require a signature.', left, document.y, {
      width,
      align: 'center',
    });
  document.end();
};

export const deletePayroll = async (req, res) => {
  const payroll = await Payroll.findOne({
    _id: req.params.id,
    tenantId: req.user.tenantId || 'default',
  });
  if (!payroll) {
    return res.status(404).json({ success: false, message: 'Payroll record not found' });
  }
  if (payroll.status === 'Paid') {
    return res.status(400).json({ success: false, message: 'Paid payroll records cannot be deleted' });
  }
  if (payroll.claimIds?.length) {
    return res.status(409).json({ success: false, message: 'Payroll runs with linked claim reimbursements cannot be deleted.' });
  }

  const employee = await Employee.findOne({ _id: payroll.employee, tenantId: req.user.tenantId || 'default' })
    .select('user fullName tenantId');
  await payroll.deleteOne();
  await Promise.all([
    notifyEmployee({
      io: req.app.get('io'), employee, tenantId: req.user.tenantId || 'default',
      title: 'Payroll record removed',
      message: `Your ${payroll.month} ${payroll.year} payroll record was removed.`,
      type: 'warning',
    }),
    notifyTenantAdmins({
      io: req.app.get('io'), tenantId: req.user.tenantId || 'default', excludeUserId: req.user._id,
      title: 'Payroll record removed',
      message: `Payroll for ${employee?.fullName || 'an employee'}, ${payroll.month} ${payroll.year}, was removed.`,
      type: 'warning',
    }),
  ]);
  res.json({ success: true, message: 'Payroll record deleted' });
};
