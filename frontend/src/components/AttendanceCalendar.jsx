import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getTodayInIST } from '../services/dateTime';
import { buildAttendanceCalendar } from '../services/attendanceCalendar';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const statusClass = {
  Present: 'success',
  Absent: 'danger',
  Leave: 'warning',
  Holiday: 'info',
};

const AttendanceCalendar = ({ attendance, leaveApplications, joiningDate }) => {
  const [todayKey, setTodayKey] = useState(getTodayInIST);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const [year, month] = getTodayInIST().split('-').map(Number);
    return { year, month: month - 1 };
  });
  const previousTodayMonth = useRef(todayKey.slice(0, 7));

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const currentDay = getTodayInIST();
      setTodayKey((previousDay) => (previousDay === currentDay ? previousDay : currentDay));
    }, 30000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    const currentMonth = todayKey.slice(0, 7);
    if (previousTodayMonth.current === currentMonth) return;
    const [year, month] = currentMonth.split('-').map(Number);
    const [previousYear, previousMonth] = previousTodayMonth.current.split('-').map(Number);
    previousTodayMonth.current = currentMonth;
    setVisibleMonth((visible) => (
      visible.year === previousYear && visible.month === previousMonth - 1
        ? { year, month: month - 1 }
        : visible
    ));
  }, [todayKey]);

  const days = useMemo(() => buildAttendanceCalendar({
    ...visibleMonth,
    attendance,
    leaveApplications,
    joiningDate,
    todayKey,
  }), [visibleMonth, attendance, leaveApplications, joiningDate, todayKey]);
  const monthLabel = new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(visibleMonth.year, visibleMonth.month, 1)));

  const changeMonth = (amount) => {
    const date = new Date(Date.UTC(visibleMonth.year, visibleMonth.month + amount, 1));
    setVisibleMonth({ year: date.getUTCFullYear(), month: date.getUTCMonth() });
  };

  return (
    <section className="card attendance-calendar-card mt-4" aria-label="Attendance calendar">
      <div className="attendance-calendar-header">
        <h4 className="mb-0">Attendance Calendar</h4>
        <div className="d-flex align-items-center gap-2">
          <button type="button" className="btn btn-sm btn-outline-secondary" aria-label="Previous month" onClick={() => changeMonth(-1)}>
            <ChevronLeft size={17} />
          </button>
          <strong aria-live="polite">{monthLabel}</strong>
          <button type="button" className="btn btn-sm btn-outline-secondary" aria-label="Next month" onClick={() => changeMonth(1)}>
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="attendance-calendar-grid" role="grid" aria-label={`${monthLabel} attendance`}>
        {weekdays.map((weekday) => (
          <div className="attendance-calendar-weekday" role="columnheader" key={weekday}>{weekday}</div>
        ))}
        {days.map((day) => (
          <div
            className={[
              'attendance-calendar-day',
              !day.inCurrentMonth && 'outside-month',
              day.isToday && 'today',
            ].filter(Boolean).join(' ')}
            role="gridcell"
            aria-label={`${day.dateKey}${day.status ? `: ${day.status}` : ''}`}
            key={day.dateKey}
          >
            <span className="attendance-calendar-number">{day.day}</span>
            {day.status && <span className={`status-badge ${statusClass[day.status]}`}>{day.status}</span>}
          </div>
        ))}
      </div>
      <div className="attendance-calendar-legend" aria-label="Attendance status legend">
        {Object.entries(statusClass).map(([status, badgeClass]) => (
          <span className={`status-badge ${badgeClass}`} key={status}>{status}</span>
        ))}
      </div>
      <small className="text-muted">
        Weekday absences are marked after the IST date ends. Approved leave and attendance records marked Holiday are shown automatically.
      </small>
    </section>
  );
};

export default AttendanceCalendar;
