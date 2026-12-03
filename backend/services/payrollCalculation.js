import Attendance from '../models/Attendance.js';
import LeaveApplication from '../models/LeaveApplication.js';
import Payroll from '../models/Payroll.js';
import { getISTDayRange } from '../utils/dateTime.js';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const getPayrollPeriod = (month, yearValue) => {
  const year = Number(yearValue);
  if (!MONTHS.includes(month) || !Number.isInteger(year) || year < 2000 || year > 2100) {
    return { error: 'A valid payroll month and year are required' };
  }
  const monthIndex = MONTHS.indexOf(month);
  const start = getISTDayRange(`${year}-${String(monthIndex + 1).padStart(2, '0')}-01`).start;
  const end = getISTDayRange(
    monthIndex === 11
      ? `${year + 1}-01-01`
      : `${year}-${String(monthIndex + 2).padStart(2, '0')}-01`
  ).start;
  return { year, start, end };
};

const getISTDateKey = (date) => new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

export const getAttendanceSummary = async (employee, month, year, session) => {
  const period = getPayrollPeriod(month, year);
  if (period.error) return period;

  const tenantId = employee.tenantId || 'default';
  let attendanceQuery = Attendance.find({
    employee: employee._id,
    tenantId,
    date: { $gte: period.start, $lt: period.end },
  });
  let leaveQuery = LeaveApplication.find({
    employee: employee._id,
    tenantId,
    status: 'Approved',
    startDate: { $lt: period.end },
    endDate: { $gte: period.start },
  }).populate('leaveType', 'isPaid');
  if (session) {
    attendanceQuery = attendanceQuery.session(session);
    leaveQuery = leaveQuery.session(session);
  }
  const [records, approvedLeaves] = await Promise.all([attendanceQuery, leaveQuery]);
  const attendanceByDate = new Map(records.map((record) => [getISTDateKey(record.date), record]));
  const joiningDate = getISTDayRange(employee.joiningDate).start;
  const firstEligibleDay = Math.max(period.start.getTime(), joiningDate.getTime());
  const summary = {
    presentDays: 0,
    absentDays: 0,
    paidLeaves: 0,
    unpaidLeaves: 0,
    holidays: 0,
    weeklyOffs: 0,
    eligibleDays: 0,
    payableDays: 0,
    adjustmentFactor: 0,
  };

  for (let timestamp = firstEligibleDay; timestamp < period.end.getTime(); timestamp += DAY_MS) {
    const dayStart = new Date(timestamp);
    const dayEnd = new Date(timestamp + DAY_MS);
    const record = attendanceByDate.get(getISTDateKey(dayStart));
    const weekday = new Date(timestamp + IST_OFFSET_MS).getUTCDay();
    const leave = approvedLeaves.find((application) => (
      application.startDate < dayEnd && application.endDate >= dayStart
    ));
    summary.eligibleDays += 1;

    if (record?.status === 'Holiday') {
      summary.holidays += 1;
    } else if (weekday === 0 || weekday === 6) {
      summary.weeklyOffs += 1;
    } else if (leave) {
      const leaveDays = leave.leaveUnit === 'Half Day' ? 0.5 : 1;
      const presentDays = leaveDays < 1
        && (['Present', 'Late'].includes(record?.status) || record?.status === 'Half-day')
        ? 1 - leaveDays
        : 0;
      if (leave.leaveType?.isPaid) summary.paidLeaves += leaveDays;
      else summary.unpaidLeaves += leaveDays;
      summary.presentDays += presentDays;
      summary.absentDays += 1 - leaveDays - presentDays;
    } else if (record?.status === 'Present' || record?.status === 'Late') {
      summary.presentDays += 1;
    } else if (record?.status === 'Half-day') {
      summary.presentDays += 0.5;
      summary.absentDays += 0.5;
    } else if (record?.status === 'Leave') {
      summary.unpaidLeaves += 1;
    } else {
      summary.absentDays += 1;
    }
  }

  summary.payableDays = summary.presentDays + summary.paidLeaves + summary.holidays + summary.weeklyOffs;
  summary.adjustmentFactor = summary.eligibleDays
    ? Number((summary.payableDays / summary.eligibleDays).toFixed(6))
    : 0;
  return summary;
};

export const calculatePayrollAmounts = (salaryBasis, attendanceSummary, reimbursements = 0) => {
  const amounts = {
    basicSalary: Number((salaryBasis.basicSalary * attendanceSummary.adjustmentFactor).toFixed(2)),
    hra: Number((salaryBasis.hra * attendanceSummary.adjustmentFactor).toFixed(2)),
    allowances: Number((salaryBasis.allowances * attendanceSummary.adjustmentFactor).toFixed(2)),
    bonuses: salaryBasis.bonuses,
    deductions: salaryBasis.deductions,
    tax: salaryBasis.tax,
  };
  const grossSalary = amounts.basicSalary + amounts.hra + amounts.allowances + amounts.bonuses;
  if (amounts.deductions + amounts.tax > grossSalary) {
    return { error: 'Deductions and tax cannot exceed gross salary after attendance adjustment' };
  }
  return {
    data: {
      ...amounts,
      reimbursements: Number(reimbursements) || 0,
      netSalary: grossSalary - amounts.deductions - amounts.tax + (Number(reimbursements) || 0),
    },
  };
};

export const recalculateOpenPayrolls = async ({ employee, date, session }) => {
  const dateKey = getISTDateKey(date);
  const [yearValue, monthValue] = dateKey.split('-').map(Number);
  const month = MONTHS[monthValue - 1];
  let payrollQuery = Payroll.find({
    employee: employee._id,
    tenantId: employee.tenantId || 'default',
    month,
    year: yearValue,
    status: { $in: ['Draft', 'Processed'] },
  });
  if (session) payrollQuery = payrollQuery.session(session);
  const payrolls = await payrollQuery;

  for (const payroll of payrolls) {
    const attendanceSummary = await getAttendanceSummary(employee, month, yearValue, session);
    if (attendanceSummary.error) {
      throw Object.assign(new Error(attendanceSummary.error), { statusCode: 400 });
    }
    const salaryBasis = payroll.salaryBasis?.toObject()
      || (payroll.salaryBasis ? { ...payroll.salaryBasis } : {
        basicSalary: payroll.basicSalary,
        hra: payroll.hra,
        allowances: payroll.allowances,
        bonuses: payroll.bonuses,
        deductions: payroll.deductions,
        tax: payroll.tax,
      });
    const result = calculatePayrollAmounts(salaryBasis, attendanceSummary, payroll.reimbursements);
    if (result.error) {
      throw Object.assign(new Error(result.error), { statusCode: 409 });
    }
    payroll.salaryBasis = salaryBasis;
    payroll.attendanceSummary = attendanceSummary;
    Object.assign(payroll, result.data);
    await payroll.save(session ? { session } : undefined);
  }
};
