import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import {
  createISTTimestampedSchema,
  formatISTDateTime,
  parsePersistedTimestamp,
} from './timezone.js';

test('formats timestamps in IST without shifting the stored instant', () => {
  const timestamp = new Date('2026-12-01T12:00:00.000Z');
  assert.equal(formatISTDateTime(timestamp), '01-12-2026 05:30:00 PM');
  assert.equal(timestamp.toISOString(), '2026-12-01T12:00:00.000Z');
});

test('parses prior offset timestamps to the same native Date instant', () => {
  const converted = parsePersistedTimestamp('2026-12-01T17:30:00.000+05:30');
  assert.ok(converted instanceof Date);
  assert.equal(converted.toISOString(), '2026-12-01T12:00:00.000Z');
  assert.equal(parsePersistedTimestamp(converted), converted);
  assert.equal(parsePersistedTimestamp('not-a-timestamp'), null);
});

test('timestamped schemas use native Dates and expose IST values in JSON', () => {
  const schema = createISTTimestampedSchema({
    label: String,
    submittedAt: Date,
    checkIn: Date,
  }, { timestamps: true });
  assert.equal(schema.path('createdAt').instance, 'Date');
  assert.equal(schema.path('updatedAt').instance, 'Date');
  const Model = mongoose.model('TimestampUtilityTest', schema);
  const record = new Model({
    label: 'example',
    createdAt: new Date('2026-12-01T12:00:00.000Z'),
    updatedAt: new Date('2026-12-01T12:00:00.000Z'),
    submittedAt: new Date('2026-12-01T12:00:00.000Z'),
    checkIn: new Date('2026-12-01T12:00:00.000Z'),
  });
  assert.equal(record.toJSON().createdAtIST, '01-12-2026 05:30:00 PM');
  assert.equal(record.toJSON().submittedAtIST, '01-12-2026 05:30:00 PM');
  assert.equal(record.toJSON().checkInIST, '01-12-2026 05:30:00 PM');
  mongoose.deleteModel('TimestampUtilityTest');
});
