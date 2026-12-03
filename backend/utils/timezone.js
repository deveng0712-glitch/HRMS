import mongoose from 'mongoose';

export const IST_TIME_ZONE = 'Asia/Kolkata';
export const IST_OFFSET_MINUTES = 330;

export const formatISTDateTime = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError('Cannot format an invalid timestamp');
  }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.day}-${values.month}-${values.year} ${values.hour}:${values.minute}:${values.second} ${values.dayPeriod.toUpperCase()}`;
};

export const parsePersistedTimestamp = (value) => {
  if (value instanceof Date) return value;
  if (typeof value !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const createISTTimestampedSchema = (definition, options = {}) => {
  const schema = new mongoose.Schema(definition, {
    ...options,
    timestamps: options.timestamps === undefined ? true : options.timestamps,
  });
  schema.eachPath((field, schemaType) => {
    if (schemaType.instance !== 'Date' || (!field.endsWith('At') && !['checkIn', 'checkOut', 'paymentDate'].includes(field))) return;
    schema.virtual(`${field}IST`).get(function getFormattedTimestamp() {
      return this[field] ? formatISTDateTime(this[field]) : null;
    });
  });
  schema.set('toJSON', { ...options.toJSON, virtuals: true });
  schema.set('toObject', { ...options.toObject, virtuals: true });
  return schema;
};
