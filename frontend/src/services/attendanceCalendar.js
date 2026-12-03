const DAY_MS = 24 * 60 * 60 * 1000;

export const getISTDateKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
  return `${values.year}-${values.month}-${values.day}`;
};

const dateKeyFromUTC = (date) => [
  date.getUTCFullYear(),
  String(date.getUTCMonth() + 1).padStart(2, '0'),
  String(date.getUTCDate()).padStart(2, '0'),
].join('-');

const parseDateKey = (key) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || '');
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return dateKeyFromUTC(date) === key ? date : null;
};

const getApprovedLeaveDates = (leaveApplications, monthStart, monthEnd) => {
  const dates = new Set();
  for (const application of leaveApplications) {
    if (application.status !== 'Approved') continue;
    const applicationStart = getISTDateKey(application.startDate);
    const applicationEnd = getISTDateKey(application.endDate);
    const start = parseDateKey(applicationStart);
    const end = parseDateKey(applicationEnd);
    if (!start || !end || applicationEnd < monthStart || applicationStart > monthEnd) continue;

    const cursor = new Date(Math.max(start.getTime(), parseDateKey(monthStart).getTime()));
    const lastDate = Math.min(end.getTime(), parseDateKey(monthEnd).getTime());
    while (cursor.getTime() <= lastDate) {
      dates.add(dateKeyFromUTC(cursor));
      cursor.setTime(cursor.getTime() + DAY_MS);
    }
  }
  return dates;
};

export const buildAttendanceCalendar = ({
  year,
  month,
  attendance = [],
  leaveApplications = [],
  joiningDate,
  todayKey,
}) => {
  const firstDay = new Date(Date.UTC(year, month, 1));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const monthStart = dateKeyFromUTC(firstDay);
  const monthEnd = dateKeyFromUTC(new Date(Date.UTC(year, month, daysInMonth)));
  const startOffset = firstDay.getUTCDay();
  const cellCount = Math.ceil((startOffset + daysInMonth) / 7) * 7;
  const attendanceByDate = new Map(
    attendance.map((record) => [getISTDateKey(record.date), record])
  );
  const approvedLeaveDates = getApprovedLeaveDates(leaveApplications, monthStart, monthEnd);
  const joiningDateKey = getISTDateKey(joiningDate);

  return Array.from({ length: cellCount }, (_, index) => {
    const date = new Date(Date.UTC(year, month, index - startOffset + 1));
    const dateKey = dateKeyFromUTC(date);
    const inCurrentMonth = date.getUTCMonth() === month;
    const record = attendanceByDate.get(dateKey);
    let status = null;

    if (inCurrentMonth) {
      if (record?.status === 'Holiday') status = 'Holiday';
      else if (record?.status === 'Absent') status = 'Absent';
      else if (record?.checkIn || ['Present', 'Late', 'Half-day'].includes(record?.status)) status = 'Present';
      else if (record?.status === 'Leave' || approvedLeaveDates.has(dateKey)) status = 'Leave';
      else if (
        dateKey < todayKey
        && dateKey >= joiningDateKey
        && ![0, 6].includes(date.getUTCDay())
      ) status = 'Absent';
    }

    return {
      dateKey,
      day: date.getUTCDate(),
      inCurrentMonth,
      isToday: dateKey === todayKey,
      status,
    };
  });
};
