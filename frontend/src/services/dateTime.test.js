import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDateInIST, formatDateTimeInIST, formatTimeInIST, formatWorkingHours } from './dateTime.js';

test('formats dates and timestamps in IST using the shared display format', () => {
  const timestamp = '2026-12-01T12:00:00.000Z';
  assert.equal(formatDateInIST(timestamp), '01-12-2026');
  assert.equal(formatTimeInIST(timestamp), '05:30:00 PM');
  assert.equal(formatDateTimeInIST(timestamp), '01-12-2026 05:30:00 PM');
  assert.equal(formatDateTimeInIST('invalid'), '—');
});

test('formats decimal working hours as rounded hours and minutes', () => {
  assert.equal(formatWorkingHours(0.63), '0 hrs 38 mins');
  assert.equal(formatWorkingHours(8), '8 hrs 0 mins');
  assert.equal(formatWorkingHours(1.999), '2 hrs 0 mins');
});

test('formats missing and negative working hours as zero', () => {
  assert.equal(formatWorkingHours(null), '0 hrs 0 mins');
  assert.equal(formatWorkingHours(-1), '0 hrs 0 mins');
});
