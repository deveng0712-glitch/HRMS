import fs from 'node:fs/promises';
import path from 'node:path';
import SystemLogConfig from '../models/SystemLogConfig.js';
import { getLogDirectory, setLogRetentionDays } from '../services/systemLogger.js';
import { getISTDayRange } from '../utils/dateTime.js';

const getQueryFilters = (query) => {
  const filters = {};
  for (const key of ['from', 'to']) {
    if (!query[key]) continue;
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(query[key]);
    const range = isDateOnly ? getISTDayRange(query[key]) : null;
    const date = range
      ? key === 'from' ? range.start : new Date(range.end.getTime() - 1)
      : new Date(query[key]);
    if (Number.isNaN(date.getTime())) {
      const error = new Error(`The ${key} date filter is invalid.`);
      error.statusCode = 400;
      throw error;
    }
    filters[key] = date.getTime();
  }
  if (filters.from && filters.to && filters.from > filters.to) {
    const error = new Error('The start date must be before the end date.');
    error.statusCode = 400;
    throw error;
  }
  return filters;
};

const readLogFiles = async (filters, tenantId, includeAllTenants) => {
  const fileNames = (await fs.readdir(getLogDirectory()))
    .filter((name) => /^hrms-\d{4}-\d{2}-\d{2}(?:-\d+)?\.log$/.test(name))
    .sort()
    .reverse();
  const logs = [];

  for (const fileName of fileNames) {
    const content = await fs.readFile(path.join(getLogDirectory(), fileName), 'utf8');
    for (const line of content.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        process.stderr.write('Skipping a malformed system log entry.\n');
        continue;
      }

      const timestamp = new Date(entry.timestamp).getTime();
      if (!Number.isFinite(timestamp)) continue;
      if (filters.from && timestamp < filters.from) continue;
      if (filters.to && timestamp > filters.to) continue;
      if (!includeAllTenants && entry.tenantId !== tenantId) continue;
      if (filters.severity && String(entry.severity).toUpperCase() !== filters.severity) continue;
      if (filters.module && String(entry.module).toLowerCase() !== filters.module.toLowerCase()) continue;
      if (filters.search && !JSON.stringify(entry).toLowerCase().includes(filters.search.toLowerCase())) continue;
      logs.push(entry);
    }
  }

  logs.sort((left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime());
  return logs;
};

const getLogs = async (req) => {
  const filters = getQueryFilters(req.query);
  filters.severity = req.query.severity ? String(req.query.severity).toUpperCase() : '';
  filters.module = String(req.query.module || '').trim();
  filters.search = String(req.query.search || '').trim().slice(0, 200);
  const logs = await readLogFiles(
    filters,
    req.user.tenantId || 'default',
    req.user.role === 'Super Admin'
  );
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
  return { logs, page, limit };
};

export const listSystemLogs = async (req, res) => {
  const { logs, page, limit } = await getLogs(req);
  res.json({
    success: true,
    data: {
      logs: logs.slice((page - 1) * limit, page * limit),
      total: logs.length,
      page,
      limit,
      modules: [...new Set(logs.map((entry) => entry.module).filter(Boolean))].sort(),
    },
  });
};

export const exportSystemLogs = async (req, res) => {
  const { logs } = await getLogs(req);
  res
    .status(200)
    .set('Content-Type', 'application/json; charset=utf-8')
    .set('Content-Disposition', 'attachment; filename="system-logs.json"')
    .json({ exportedAt: new Date().toISOString(), count: logs.length, logs });
};

export const getSystemLogRetention = async (req, res) => {
  const config = await SystemLogConfig.findOne({ key: 'global' }).lean();
  res.json({
    success: true,
    data: { retentionDays: config?.retentionDays || Number(process.env.LOG_RETENTION_DAYS || 30) },
  });
};

export const updateSystemLogRetention = async (req, res) => {
  const retentionDays = Number(req.body?.retentionDays);
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    return res.status(400).json({
      success: false,
      message: 'Retention must be a whole number between 1 and 3650 days.',
    });
  }

  const config = await SystemLogConfig.findOneAndUpdate(
    { key: 'global' },
    { $set: { retentionDays, updatedBy: req.user._id } },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }
  );
  setLogRetentionDays(config.retentionDays);
  res.json({ success: true, data: { retentionDays: config.retentionDays } });
};
