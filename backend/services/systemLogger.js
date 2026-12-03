import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import DailyRotateFile from 'winston-daily-rotate-file';
import winston from 'winston';

const logDirectory = process.env.LOG_DIR
  ? path.resolve(process.env.LOG_DIR)
  : fileURLToPath(new URL('../logs/', import.meta.url));

fs.mkdirSync(logDirectory, { recursive: true });

const secretKeyPattern = /password|passwd|secret|token|otp|authorization|cookie/i;
const redactText = (value) => String(value)
  .replace(/Bearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
  .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[REDACTED_MONGODB_URI]')
  .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
  .replace(/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g, '[REDACTED_PHONE]')
  .replace(/\b(password|passwd|secret|token|otp|authorization|cookie)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[REDACTED]')
  .slice(0, 8000);

const sanitize = (value, key = '') => {
  if (secretKeyPattern.test(key)) return '[REDACTED]';
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message),
      stack: value.stack ? redactText(value.stack) : undefined,
      code: value.code,
    };
  }
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => sanitize(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).slice(0, 100).map(([field, item]) => [field, sanitize(item, field)])
    );
  }
  return value;
};

const formatIST = (date) => new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
}).format(date).replace(',', '').replace(/\//g, '-').toUpperCase();

let retentionDays = Number(process.env.LOG_RETENTION_DAYS || 30);
let fileTransport;

const createFileTransport = () => {
  const transport = new DailyRotateFile({
    filename: path.join(logDirectory, 'hrms-%DATE%.log'),
    datePattern: 'YYYY-MM-DD',
    maxSize: '20m',
    maxFiles: `${retentionDays}d`,
    zippedArchive: false,
  });
  transport.on('error', (error) => {
    process.stderr.write(`System log file transport failed: ${redactText(error.message)}\n`);
  });
  return transport;
};

fileTransport = createFileTransport();

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
  transports: [
    fileTransport,
    new winston.transports.Console({
      format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
    }),
  ],
  exitOnError: false,
});

export const createRequestId = () => randomUUID();

export const sanitizeApiEndpoint = (url) => {
  const path = String(url || '').split('?')[0];
  const segments = path.split('/').filter(Boolean);
  const apiSegments = segments[0]?.toLowerCase() === 'api' ? segments.slice(1) : segments;
  const safeSegments = apiSegments.map((segment) => (
    /^[a-f0-9]{24}$/i.test(segment) ? ':id' : segment
  ));
  return `/api/${safeSegments.join('/')}`;
};

export const recordSystemLog = ({
  level = 'info',
  severity,
  module = 'System',
  operation = 'unknown',
  message,
  requestId,
  ...details
}) => {
  const timestamp = new Date();
  const safeDetails = sanitize(details);
  return new Promise((resolve) => logger.write({
    level,
    message: redactText(message || operation),
    logId: createRequestId(),
    timestamp: timestamp.toISOString(),
    timestampIST: formatIST(timestamp),
    severity: severity || ({ error: 'ERROR', warn: 'WARNING' }[level] || 'INFO'),
    module: redactText(module),
    operation: redactText(operation),
    requestId: requestId || createRequestId(),
    ...safeDetails,
  }, resolve));
};

export const setLogRetentionDays = (days) => {
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw new RangeError('Log retention must be an integer between 1 and 3650 days.');
  }
  if (retentionDays === days) return;
  retentionDays = days;
  logger.remove(fileTransport);
  fileTransport.close();
  fileTransport = createFileTransport();
  logger.add(fileTransport);
};

export const flushSystemLogs = () => new Promise((resolve) => {
  if (logger.writableEnded) {
    resolve();
    return;
  }
  logger.once('finish', resolve);
  logger.end();
});

export const getLogDirectory = () => logDirectory;

export const recordApiRequest = (req, res, next) => {
  const candidate = req.get('x-request-id');
  req.requestId = candidate && /^[a-zA-Z0-9_-]{1,64}$/.test(candidate)
    ? candidate
    : createRequestId();
  res.setHeader('X-Request-ID', req.requestId);

  res.on('finish', () => {
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (!isMutation && res.statusCode < 400) return;

    const safeEndpoint = sanitizeApiEndpoint(req.originalUrl || req.path);
    const safeSegments = safeEndpoint.split('/').filter(Boolean).slice(1);
    const resource = safeSegments[0] === ':id' ? 'API' : safeSegments[0] || 'API';
    const failed = res.statusCode >= 400;
    const level = res.statusCode >= 500 ? 'error' : failed ? 'warn' : 'info';
    recordSystemLog({
      level,
      severity: res.statusCode >= 500 ? 'ERROR' : failed ? 'WARNING' : 'INFO',
      module: resource,
      operation: `${req.method} ${safeEndpoint}`,
      message: failed ? 'API request failed' : 'API mutation completed',
      requestId: req.requestId,
      userId: req.user?._id ? String(req.user._id) : undefined,
      userRole: req.user?.role,
      tenantId: req.user?.tenantId || undefined,
      endpoint: safeEndpoint,
      method: req.method,
      statusCode: res.statusCode,
    });
  });
  next();
};

export default logger;
