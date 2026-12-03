import { randomUUID } from 'node:crypto';
import ClaimPeriodLock from '../models/ClaimPeriodLock.js';

export const getClaimPeriod = (expenseDate, frequency) => {
  const date = new Date(expenseDate);
  if (Number.isNaN(date.getTime())) return null;

  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  let start;
  let end;

  if (frequency === 'Monthly') {
    start = new Date(Date.UTC(year, month, 1));
    end = new Date(Date.UTC(year, month + 1, 1));
  } else if (frequency === 'Quarterly') {
    const quarterStartMonth = Math.floor(month / 3) * 3;
    start = new Date(Date.UTC(year, quarterStartMonth, 1));
    end = new Date(Date.UTC(year, quarterStartMonth + 3, 1));
  } else if (frequency === 'Yearly') {
    start = new Date(Date.UTC(year, 0, 1));
    end = new Date(Date.UTC(year + 1, 0, 1));
  } else {
    return { start: new Date(Date.UTC(year, month, date.getUTCDate())), end: new Date(Date.UTC(year, month, date.getUTCDate() + 1)) };
  }

  return { start, end };
};

export const getReservedAmount = (claim) => {
  if (claim.status === 'Pending') return Number(claim.amount) || 0;
  if (['Approved', 'Partially Approved', 'Paid'].includes(claim.status)) {
    return Number(claim.approvedAmount ?? claim.amount) || 0;
  }
  return 0;
};

export const getRemainingAmount = ({ limit, claims, frequency }) => {
  if (frequency === 'Per Claim') return Number(limit);
  const utilized = claims.reduce((total, claim) => total + getReservedAmount(claim), 0);
  return Math.max(0, Number((Number(limit) - utilized).toFixed(2)));
};

export const getClaimPeriodQuery = (expenseDate, frequency) => {
  const period = getClaimPeriod(expenseDate, frequency);
  if (!period) return null;
  return { expenseDate: { $gte: period.start, $lt: period.end } };
};

export const withClaimPeriodLock = async ({ employee, policy, expenseDate }, operation) => {
  const period = getClaimPeriod(expenseDate, policy.frequency);
  if (!period) return { error: 'Enter a valid expense date.', status: 400 };
  if (policy.frequency === 'Per Claim') return operation();

  const tenantId = employee.tenantId || 'default';
  const filter = {
    tenantId,
    employee: employee._id,
    policy: policy._id,
    periodStart: period.start,
  };
  let lock;
  try {
    lock = await ClaimPeriodLock.findOneAndUpdate(
      filter,
      { $setOnInsert: { ...filter, lockedUntil: null, lockToken: '' } },
      { upsert: true, returnDocument: 'after' }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    lock = await ClaimPeriodLock.findOne(filter);
  }

  const token = randomUUID();
  let acquired = null;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const now = new Date();
    acquired = await ClaimPeriodLock.findOneAndUpdate(
      {
        _id: lock._id,
        $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
      },
      { $set: { lockToken: token, lockedUntil: new Date(now.getTime() + 60_000) } },
      { returnDocument: 'after' }
    );
    if (acquired) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!acquired) {
    return { error: 'Another claim for this category is being processed. Please retry shortly.', status: 409 };
  }

  try {
    return await operation();
  } finally {
    await ClaimPeriodLock.updateOne(
      { _id: acquired._id, lockToken: token },
      { $set: { lockedUntil: null, lockToken: '' } }
    );
  }
};
