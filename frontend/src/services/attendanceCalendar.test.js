import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAttendanceCalendar, getISTDateKey } from './attendanceCalendar.js';

const getDay = (calendar, day) => calendar.find((entry) => entry.inCurrentMonth && entry.day === day);

test('calendar prioritizes attendance, approved leave, and explicit holidays', () => {
  const calendar = buildAttendanceCalendar({
    year: 2026,
    month: 5,
    todayKey: '2026-06-08',
    joiningDate: '2026-06-01T00:00:00+05:30',
    attendance: [
      { date: '2026-06-02T12:00:00.000Z', status: 'Present', checkIn: '2026-06-02T03:00:00.000Z' },
      { date: '2026-06-03T12:00:00.000Z', status: 'Present', checkIn: '2026-06-03T03:00:00.000Z' },
      { date: '2026-06-04T12:00:00.000Z', status: 'Holiday' },
      { date: '2026-06-05T12:00:00.000Z', status: 'Absent' },
    ],
    leaveApplications: [{
      status: 'Approved',
      startDate: '2026-06-02T18:30:00.000Z',
      endDate: '2026-06-03T18:29:59.999Z',
    }],
  });

  assert.equal(getDay(calendar, 1).status, 'Absent');
  assert.equal(getDay(calendar, 2).status, 'Present');
  assert.equal(getDay(calendar, 3).status, 'Present');
  assert.equal(getDay(calendar, 4).status, 'Holiday');
  assert.equal(getDay(calendar, 5).status, 'Absent');
  assert.equal(getDay(calendar, 6).status, null);
  assert.equal(getDay(calendar, 8).status, null);
  assert.equal(getDay(calendar, 9).status, null);
});

test('calendar does not mark days before joining or the current day absent', () => {
  const calendar = buildAttendanceCalendar({
    year: 2026,
    month: 5,
    todayKey: '2026-06-02',
    joiningDate: '2026-06-02T00:00:00+05:30',
  });

  assert.equal(getDay(calendar, 1).status, null);
  assert.equal(getDay(calendar, 2).status, null);
  assert.equal(getDay(calendar, 3).status, null);
});

test('an explicit Absent attendance status takes precedence over check-in', () => {
  const calendar = buildAttendanceCalendar({
    year: 2026,
    month: 5,
    todayKey: '2026-06-08',
    joiningDate: '2026-06-01T00:00:00+05:30',
    attendance: [{
      date: '2026-06-05T12:00:00.000Z',
      status: 'Absent',
      checkIn: '2026-06-05T03:00:00.000Z',
      checkOut: '2026-06-05T08:00:00.000Z',
    }],
  });

  assert.equal(getDay(calendar, 5).status, 'Absent');
});

test('a missed workday becomes Absent after the IST day rolls over', () => {
  const calendarBeforeDayEnd = buildAttendanceCalendar({
    year: 2026,
    month: 5,
    todayKey: '2026-06-01',
    joiningDate: '2026-06-01T00:00:00+05:30',
  });
  const calendarAfterDayEnd = buildAttendanceCalendar({
    year: 2026,
    month: 5,
    todayKey: '2026-06-02',
    joiningDate: '2026-06-01T00:00:00+05:30',
  });

  assert.equal(getDay(calendarBeforeDayEnd, 1).status, null);
  assert.equal(getDay(calendarAfterDayEnd, 1).status, 'Absent');
});

test('IST date conversion changes the absent boundary at local midnight', () => {
  assert.equal(getISTDateKey('2026-06-01T18:29:59.999Z'), '2026-06-01');
  assert.equal(getISTDateKey('2026-06-01T18:30:00.000Z'), '2026-06-02');
});
