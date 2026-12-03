import Employee from '../models/Employee.js';
import Department from '../models/Department.js';
import LeaveApplication from '../models/LeaveApplication.js';
import Payroll from '../models/Payroll.js';

const getPayrollMonthNumber = (value) => {
  const month = String(value).trim().toLowerCase();
  const numericMonth = Number(month);
  if (Number.isInteger(numericMonth) && numericMonth >= 1 && numericMonth <= 12) {
    return numericMonth;
  }

  const monthNames = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december',
  ];
  const monthIndex = monthNames.findIndex((name) => name === month || (month.length >= 3 && name.startsWith(month)));
  return monthIndex === -1 ? null : monthIndex + 1;
};

export const getDashboardSummary = async (req, res) => {
  const tenantId = req.user.tenantId || 'default';
  const now = new Date();
  const currentDateParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  const currentYear = Number(currentDateParts.find((part) => part.type === 'year').value);
  const currentMonth = Number(currentDateParts.find((part) => part.type === 'month').value);
  const chartMonths = Array.from({ length: 6 }, (_, index) => {
    const monthDate = new Date(Date.UTC(currentYear, currentMonth - 1 - (5 - index), 1));
    const month = String(monthDate.getUTCMonth() + 1).padStart(2, '0');
    return {
      key: `${monthDate.getUTCFullYear()}-${month}`,
      name: new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(monthDate),
    };
  });
  const firstMonth = new Date(Date.UTC(currentYear, currentMonth - 6, 1));
  const joiningDateStart = new Date(Date.UTC(
    firstMonth.getUTCFullYear(),
    firstMonth.getUTCMonth(),
    1
  ) - 5.5 * 60 * 60 * 1000);
  const monthlyGrowth = await Employee.aggregate([
    { $match: { tenantId, joiningDate: { $gte: joiningDateStart, $lte: now } } },
    {
      $group: {
        _id: {
          $dateToString: {
            format: '%Y-%m',
            date: '$joiningDate',
            timezone: 'Asia/Kolkata',
          },
        },
        employees: { $sum: 1 },
      },
    },
  ]);
  const growthByMonth = new Map(monthlyGrowth.map((item) => [item._id, item.employees]));
  const employeeGrowth = chartMonths.map(({ key, name }) => ({
    name,
    employees: growthByMonth.get(key) || 0,
  }));
  const payrollGroups = await Payroll.aggregate([
    { $match: { tenantId, year: { $gte: firstMonth.getUTCFullYear(), $lte: currentYear } } },
    {
      $group: {
        _id: { month: '$month', year: '$year' },
        total: { $sum: '$netSalary' },
      },
    },
  ]);
  const chartMonthKeys = new Set(chartMonths.map(({ key }) => key));
  const payrollByMonth = new Map();
  payrollGroups.forEach((group) => {
    const month = getPayrollMonthNumber(group._id.month);
    if (!month) return;

    const key = `${group._id.year}-${String(month).padStart(2, '0')}`;
    if (!chartMonthKeys.has(key)) return;
    payrollByMonth.set(key, (payrollByMonth.get(key) || 0) + group.total);
  });
  const payrollGrowth = chartMonths.map(({ key, name }) => ({
    name,
    payroll: payrollByMonth.get(key) || 0,
  }));
  const monthlyPayroll = payrollGrowth[payrollGrowth.length - 1]?.payroll || 0;
  const totalEmployees = await Employee.countDocuments({ tenantId });
  const activeEmployees = await Employee.countDocuments({ tenantId, isDeleted: false, employmentStatus: 'Active' });
  const inactiveEmployeeFilter = {
    tenantId,
    $or: [{ employmentStatus: 'Inactive' }, { isDeleted: true }],
  };
  const inactiveEmployees = await Employee.countDocuments(inactiveEmployeeFilter);
  const pendingLeaves = await LeaveApplication.countDocuments({ tenantId, status: 'Pending' });
  const departments = await Department.countDocuments({ tenantId, isActive: { $ne: false } });
  res.json({
    success: true,
    data: {
      stats: {
        totalEmployees,
        activeEmployees,
        inactiveEmployees,
        pendingLeaves,
        departments,
        monthlyPayroll,
      },
      recent: {
        employees: await Employee.find({ tenantId }).limit(5).sort({ createdAt: -1 }),
        employeeGrowth,
        payrollGrowth,
        inactiveEmployees: await Employee.find(inactiveEmployeeFilter).populate('department').sort({ createdAt: -1 }),
        departments: await Department.find({ tenantId, isActive: { $ne: false } }).limit(5).sort({ createdAt: -1 }),
      },
    },
  });
};
