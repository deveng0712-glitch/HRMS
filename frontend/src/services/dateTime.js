const IST_TIME_ZONE = 'Asia/Kolkata';

export const getTodayInIST = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));

  return `${values.year}-${values.month}-${values.day}`;
};

const getISTParts = (value, options) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIME_ZONE,
    ...options,
  }).formatToParts(date).map(({ type, value: part }) => [type, part]));
};

export const formatDateInIST = (value) => {
  const parts = getISTParts(value, { day: '2-digit', month: '2-digit', year: 'numeric' });
  return parts ? `${parts.day}-${parts.month}-${parts.year}` : '—';
};

export const formatTimeInIST = (value) => {
  const parts = getISTParts(value, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  return parts ? `${parts.hour}:${parts.minute}:${parts.second} ${parts.dayPeriod.toUpperCase()}` : '—';
};

export const formatDateTimeInIST = (value) => {
  const parts = getISTParts(value, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  return parts
    ? `${parts.day}-${parts.month}-${parts.year} ${parts.hour}:${parts.minute}:${parts.second} ${parts.dayPeriod.toUpperCase()}`
    : '—';
};

export const formatWorkingHours = (value) => {
  const totalMinutes = Math.round(Math.max(0, Number(value) || 0) * 60);
  return `${Math.floor(totalMinutes / 60)} hrs ${totalMinutes % 60} mins`;
};