import { IST_OFFSET_MINUTES } from './timezone.js';

const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const parseDateInIST = (value) => {
  if (value instanceof Date) return value;

  if (typeof value === 'string') {
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const localDateTime = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);

    if (dateOnly || localDateTime) {
      const parts = dateOnly
        ? dateOnly.slice(1).map(Number)
        : localDateTime.slice(1).map((part) => (part === undefined ? undefined : Number(part)));
      const [year, month, day, hour = 0, minute = 0, second = 0] = parts;
      const millisecond = localDateTime?.[7] ? Number(localDateTime[7].padEnd(3, '0')) : 0;
      const utcTimestamp = Date.UTC(
        year,
        month - 1,
        day,
        hour,
        minute,
        second,
        millisecond
      );
      const parsed = new Date(utcTimestamp);
      if (
        parsed.getUTCFullYear() !== year
        || parsed.getUTCMonth() !== month - 1
        || parsed.getUTCDate() !== day
        || parsed.getUTCHours() !== hour
        || parsed.getUTCMinutes() !== minute
        || parsed.getUTCSeconds() !== second
      ) {
        return new Date(NaN);
      }

      return new Date(utcTimestamp - IST_OFFSET_MS);
    }
  }

  return new Date(value);
};

export const getISTDayRange = (value = new Date()) => {
  const date = parseDateInIST(value);
  if (Number.isNaN(date.getTime())) return { start: date, end: date };

  const istDate = new Date(date.getTime() + IST_OFFSET_MS);
  const start = Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate()) - IST_OFFSET_MS;

  return {
    start: new Date(start),
    end: new Date(start + DAY_MS),
  };
};