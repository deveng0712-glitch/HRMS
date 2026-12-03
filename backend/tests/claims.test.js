import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { app, server } from '../server.js';
import Claim from '../models/Claim.js';
import ClaimPolicy from '../models/ClaimPolicy.js';
import CloudinaryFileCleanup from '../models/CloudinaryFileCleanup.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import Employee from '../models/Employee.js';
import Payroll from '../models/Payroll.js';
import User from '../models/User.js';
import {
  resetCloudinaryTestAdapter,
  retryPendingCloudinaryDeletes,
  setCloudinaryTestAdapter,
} from '../services/cloudinaryFileStorage.js';
import { getClaimPeriod, getRemainingAmount } from '../services/claimPolicy.js';
import { generateAccessToken } from '../utils/generateToken.js';

process.env.JWT_SECRET = 'claims-test-secret';
let memoryServer;
let baseUrl;
let employee;
let employeeUser;
let admin;
let policy;
let department;
let designation;
let failCloudinaryDeletes = false;
const cloudinaryAssets = new Map();
const signedDownloads = [];
const cloudinaryDeletes = [];

const cloudinaryTestClient = {
  uploader: {
    upload_stream(options, callback) {
      const chunks = [];
      return new Writable({
        write(chunk, encoding, done) {
          chunks.push(Buffer.from(chunk));
          done();
        },
        final(done) {
          const bytes = Buffer.concat(chunks);
          const publicId = `${options.folder}/${options.public_id}`;
          cloudinaryAssets.set(publicId, bytes);
          callback(null, {
            public_id: publicId,
            secure_url: `https://cloudinary.test/${options.resource_type}/${encodeURIComponent(publicId)}`,
            resource_type: options.resource_type,
            bytes: bytes.length,
          });
          done();
        },
      });
    },
    async destroy(publicId, options) {
      cloudinaryDeletes.push({ publicId, ...options });
      if (failCloudinaryDeletes) throw new Error('test network failure');
      cloudinaryAssets.delete(publicId);
      return { result: 'ok' };
    },
  },
  utils: {
    private_download_url(publicId, format, options) {
      signedDownloads.push({ publicId, format, ...options });
      return `https://cloudinary.test/download/${encodeURIComponent(publicId)}`;
    },
  },
};

const cloudinaryTestFetch = async (url) => {
  const publicId = decodeURIComponent(new URL(url).pathname.replace('/download/', ''));
  const bytes = cloudinaryAssets.get(publicId);
  return bytes
    ? new Response(bytes, { status: 200 })
    : new Response('not found', { status: 404 });
};

const request = (path, user, options = {}) => fetch(`${baseUrl}${path}`, {
  ...options,
  headers: {
    Authorization: `Bearer ${generateAccessToken(user)}`,
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {}),
  },
});

const claimForm = ({ policyId, amount, receiptContent = '%PDF-1.4\nvalid test file' }) => {
  const form = new FormData();
  form.append('policyId', String(policyId));
  form.append('expenseDate', new Date().toISOString().slice(0, 10));
  form.append('amount', String(amount));
  form.append('description', 'Business expense receipt');
  form.append('receipt', new Blob([receiptContent], { type: 'application/pdf' }), 'receipt.pdf');
  return form;
};

const employeeFileForm = (field, bytes, type, name) => {
  const form = new FormData();
  form.append(field, new Blob([bytes], { type }), name);
  return form;
};

before(async () => {
  setCloudinaryTestAdapter({ client: cloudinaryTestClient, fetch: cloudinaryTestFetch });
  memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(memoryServer.getUri());
  department = await Department.create({ name: 'Claims Test Department', code: 'CTD', tenantId: 'default' });
  designation = await Designation.create({ title: 'Claims Test Role', level: 1, department: department._id, tenantId: 'default' });
  employeeUser = await User.create({
    name: 'Claims Employee',
    email: 'claims-employee@example.test',
    password: 'Employee@123',
    role: 'Employee',
  });
  employee = await Employee.create({
    user: employeeUser._id,
    employeeCode: 'CLAIM-TEST-1',
    fullName: 'Claims Employee',
    email: employeeUser.email,
    phone: '9000000011',
    department: department._id,
    designation: designation._id,
    joiningDate: new Date('2024-01-01T00:00:00.000Z'),
    tenantId: 'default',
  });
  admin = await User.create({
    name: 'Claims Admin',
    email: 'claims-admin@example.test',
    password: 'Admin@123',
    role: 'Super Admin',
    permissions: ['view', 'add', 'edit', 'delete', 'approve'],
  });
  policy = await ClaimPolicy.create({
    categoryName: 'Mobile Bill',
    maxAmount: 300,
    frequency: 'Monthly',
    assignmentType: 'All',
    tenantId: 'default',
    history: [{ action: 'Created', changedBy: admin._id, snapshot: { maxAmount: 300 } }],
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server.listening) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  resetCloudinaryTestAdapter();
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});

test('claim frequency periods and reservation amounts reflect claim statuses', () => {
  const monthly = getClaimPeriod(new Date('2026-12-22T00:00:00.000Z'), 'Monthly');
  assert.equal(monthly.start.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(monthly.end.toISOString(), '2027-01-01T00:00:00.000Z');
  const quarterly = getClaimPeriod(new Date('2026-12-22T00:00:00.000Z'), 'Quarterly');
  assert.equal(quarterly.start.toISOString(), '2026-10-01T00:00:00.000Z');
  assert.equal(quarterly.end.toISOString(), '2027-01-01T00:00:00.000Z');
  const claims = [
    { status: 'Pending', amount: 200 },
    { status: 'Partially Approved', amount: 200, approvedAmount: 80 },
    { status: 'Rejected', amount: 100 },
  ];
  assert.equal(getRemainingAmount({ limit: 500, claims, frequency: 'Monthly' }), 220);
});

test('admin-created categories are assigned to employees and can be activated or deactivated', async () => {
  const createResponse = await request('/claims/policies', admin, {
    method: 'POST',
    body: JSON.stringify({
      categoryName: 'Work From Home Internet',
      description: 'Monthly internet reimbursement',
      maxAmount: 500,
      frequency: 'Monthly',
      assignmentType: 'Employee',
      assignedTo: String(employee._id),
    }),
  });
  assert.equal(createResponse.status, 201);
  const createdPolicy = (await createResponse.json()).data;

  const employeePolicyResponse = await request('/claims/employee', employeeUser);
  assert.equal(employeePolicyResponse.status, 200);
  assert.ok((await employeePolicyResponse.json()).data.policies.some(({ policy: item }) => item._id === createdPolicy._id));
  const categoryClaimResponse = await request('/claims/employee', employeeUser, {
    method: 'POST',
    body: claimForm({ policyId: createdPolicy._id, amount: 500 }),
  });
  assert.equal(categoryClaimResponse.status, 201);
  const categoryClaim = (await categoryClaimResponse.json()).data;
  const categoryOverLimit = await request('/claims/employee', employeeUser, {
    method: 'POST',
    body: claimForm({ policyId: createdPolicy._id, amount: 1 }),
  });
  assert.equal(categoryOverLimit.status, 400);
  await Claim.deleteOne({ _id: categoryClaim._id });

  const deactivateResponse = await request(`/claims/policies/${createdPolicy._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ isActive: false }),
  });
  assert.equal(deactivateResponse.status, 200);
  const inactiveEmployeeResponse = await request('/claims/employee', employeeUser);
  assert.equal(
    (await inactiveEmployeeResponse.json()).data.policies.some(({ policy: item }) => item._id === createdPolicy._id),
    false
  );

  const reactivateResponse = await request(`/claims/policies/${createdPolicy._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ isActive: true }),
  });
  assert.equal(reactivateResponse.status, 200);
  const reactivatedEmployeeResponse = await request('/claims/employee', employeeUser);
  assert.equal(
    (await reactivatedEmployeeResponse.json()).data.policies.some(({ policy: item }) => item._id === createdPolicy._id),
    true
  );
  await ClaimPolicy.deleteOne({ _id: createdPolicy._id });
});

test('employee photos and documents use private Cloudinary storage in both portals', async () => {
  const pngBytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const replacementPngBytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 4, 5, 6]);
  const photoResponse = await request(`/employees/${employee._id}/photo`, admin, {
    method: 'POST',
    body: employeeFileForm('photo', pngBytes, 'image/png', 'profile.png'),
  });
  assert.equal(photoResponse.status, 200);
  const employeeWithPhoto = (await photoResponse.json()).data;
  const oldPhoto = employeeWithPhoto.profilePhoto;
  assert.equal(oldPhoto.resourceType, 'image');
  assert.ok(oldPhoto.publicId);
  assert.ok(oldPhoto.uploadedAt);

  const ownPhoto = await request(`/employee-portal/files/${oldPhoto._id}?inline=true`, employeeUser);
  assert.equal(ownPhoto.status, 200);
  assert.equal(ownPhoto.headers.get('content-type'), 'image/png');

  const replacePhotoResponse = await request(`/employees/${employee._id}/photo`, admin, {
    method: 'POST',
    body: employeeFileForm('photo', replacementPngBytes, 'image/png', 'profile.png'),
  });
  assert.equal(replacePhotoResponse.status, 200);
  const replacedPhoto = (await replacePhotoResponse.json()).data.profilePhoto;
  assert.equal(cloudinaryAssets.has(oldPhoto.publicId), false);

  const documentResponse = await request(`/employees/${employee._id}/documents`, admin, {
    method: 'POST',
    body: employeeFileForm('document', '%PDF-1.4\nEmployee document', 'application/pdf', 'employee-document.pdf'),
  });
  assert.equal(documentResponse.status, 201);
  const uploadedDocument = (await documentResponse.json()).data.fileDocuments[0];
  assert.equal(uploadedDocument.resourceType, 'raw');
  const ownDocument = await request(`/employee-portal/files/${uploadedDocument._id}`, employeeUser);
  assert.equal(ownDocument.status, 200);
  assert.match(await ownDocument.text(), /^%PDF-1\.4/);

  const rawEmployee = await Employee.collection.findOne({ _id: employee._id });
  assert.equal(rawEmployee.fileDocuments[0].data, undefined);
  assert.equal(rawEmployee.profilePhoto.publicId, replacedPhoto.publicId);
  assert.equal(signedDownloads.at(-1).type, 'authenticated');

  const deleteDocument = await request(`/employees/${employee._id}/documents/${uploadedDocument._id}`, admin, {
    method: 'DELETE',
  });
  assert.equal(deleteDocument.status, 200);
  assert.equal(cloudinaryAssets.has(uploadedDocument.publicId), false);
  assert.equal((await request(`/employee-portal/files/${uploadedDocument._id}`, employeeUser)).status, 404);

  const deletePhoto = await request(`/employees/${employee._id}/photo`, admin, { method: 'DELETE' });
  assert.equal(deletePhoto.status, 200);
  assert.equal(cloudinaryAssets.has(replacedPhoto.publicId), false);
  assert.ok(cloudinaryDeletes.some((item) => item.publicId === replacedPhoto.publicId
    && item.type === 'authenticated'
    && item.invalidate === true));
  assert.equal((await request(`/employee-portal/files/${replacedPhoto._id}`, employeeUser)).status, 404);

  const invalidPhotoResponse = await request(`/employees/${employee._id}/photo`, admin, {
    method: 'POST',
    body: employeeFileForm('photo', Uint8Array.from([1, 2, 3]), 'image/png', 'invalid.png'),
  });
  assert.equal(invalidPhotoResponse.status, 400);

  const otherEmployee = await Employee.create({
    employeeCode: 'CLAIM-TEST-2',
    fullName: 'Another Employee',
    email: 'another-employee@example.test',
    phone: '9000000012',
    department: department._id,
    designation: designation._id,
    joiningDate: new Date('2024-01-01T00:00:00.000Z'),
    tenantId: 'default',
  });
  const otherDocumentResponse = await request(`/employees/${otherEmployee._id}/documents`, admin, {
    method: 'POST',
    body: employeeFileForm('document', '%PDF-1.4\nPrivate document', 'application/pdf', 'private.pdf'),
  });
  assert.equal(otherDocumentResponse.status, 201);
  const otherDocument = (await otherDocumentResponse.json()).data.fileDocuments[0];
  assert.equal((await request(`/employee-portal/files/${otherDocument._id}`, employeeUser)).status, 404);
  await request(`/employees/${otherEmployee._id}/documents/${otherDocument._id}`, admin, { method: 'DELETE' });
});

test('employee claim limits are enforced and payroll reimbursement pays the linked claim once', async () => {
  const firstResponse = await request('/claims/employee', employeeUser, {
    method: 'POST',
    body: claimForm({ policyId: policy._id, amount: 200 }),
  });
  assert.equal(firstResponse.status, 201);
  const firstClaim = (await firstResponse.json()).data;
  assert.ok(firstClaim.receipt.publicId);
  assert.equal(firstClaim.receipt.resourceType, 'raw');
  assert.ok(firstClaim.receipt.url.startsWith('https://cloudinary.test/'));
  assert.ok(firstClaim.receipt.uploadedAt);
  assert.match(firstClaim.createdAtIST, /^\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2} [AP]M$/);
  assert.match(firstClaim.submittedAtIST, /^\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2} [AP]M$/);
  assert.ok(firstClaim.history[0].changedAtIST);
  const rawClaim = await Claim.collection.findOne({ _id: new mongoose.Types.ObjectId(firstClaim._id) });
  assert.ok(rawClaim.createdAt instanceof Date);
  assert.ok(rawClaim.updatedAt instanceof Date);
  assert.equal(rawClaim.receipt.data, undefined);
  assert.equal(rawClaim.receipt.publicId, firstClaim.receipt.publicId);
  const originalPublicId = firstClaim.receipt.publicId;
  const replaceReceiptResponse = await request(`/claims/employee/${firstClaim._id}`, employeeUser, {
    method: 'PUT',
    body: claimForm({ policyId: policy._id, amount: 200, receiptContent: '%PDF-1.4\nreplacement receipt' }),
  });
  assert.equal(replaceReceiptResponse.status, 200);
  const replacedClaim = (await replaceReceiptResponse.json()).data;
  assert.notEqual(replacedClaim.receipt.publicId, originalPublicId);
  assert.equal(cloudinaryAssets.has(originalPublicId), false);

  const receiptResponse = await request(`/claims/employee/${firstClaim._id}/receipt`, employeeUser);
  assert.equal(receiptResponse.status, 200);
  assert.equal(receiptResponse.headers.get('content-type'), 'application/pdf');
  assert.match(await receiptResponse.text(), /^%PDF-1\.4\nreplacement receipt/);
  assert.equal(signedDownloads[0].type, 'authenticated');
  const signedUrlSecondsRemaining = signedDownloads[0].expires_at - Math.floor(Date.now() / 1000);
  assert.ok(signedUrlSecondsRemaining > 0 && signedUrlSecondsRemaining <= 5 * 60);

  const employeeAdminApi = await request('/claims', employeeUser);
  assert.equal(employeeAdminApi.status, 403);

  const overLimitResponse = await request('/claims/employee', employeeUser, {
    method: 'POST',
    body: claimForm({ policyId: policy._id, amount: 101 }),
  });
  assert.equal(overLimitResponse.status, 400);
  assert.match((await overLimitResponse.json()).message, /available monthly limit/i);
  const firstBalance = await request('/claims/employee', employeeUser);
  assert.equal((await firstBalance.json()).data.policies[0].remaining, 100);

  const partialApproval = await request(`/claims/${firstClaim._id}/review`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Partially Approved', approvedAmount: 80, remarks: 'Within policy' }),
  });
  assert.equal(partialApproval.status, 200);
  const partiallyApprovedClaim = (await partialApproval.json()).data;
  assert.equal(typeof partiallyApprovedClaim.approvedAt, 'string');
  assert.ok(partiallyApprovedClaim.approvedAtIST);
  assert.ok(partiallyApprovedClaim.statusUpdatedAtIST);

  const secondResponse = await request('/claims/employee', employeeUser, {
    method: 'POST',
    body: claimForm({ policyId: policy._id, amount: 220 }),
  });
  assert.equal(secondResponse.status, 201);
  const secondClaim = (await secondResponse.json()).data;
  const approval = await request(`/claims/${secondClaim._id}/review`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Approved', approvedAmount: 220, remarks: 'Approved' }),
  });
  assert.equal(approval.status, 200);

  const payroll = await Payroll.create({
    employee: employee._id,
    month: 'December',
    year: new Date().getUTCFullYear(),
    basicSalary: 5000,
    netSalary: 5000,
    status: 'Processed',
    tenantId: 'default',
  });
  const linkResponse = await request(`/claims/${secondClaim._id}/payroll`, admin, {
    method: 'PUT',
    body: JSON.stringify({ payrollId: String(payroll._id) }),
  });
  assert.equal(linkResponse.status, 200);
  const linkedPayroll = (await linkResponse.json()).data.payroll;
  assert.equal(linkedPayroll.reimbursements, 220);
  assert.equal(linkedPayroll.netSalary, 5220);

  const directPayment = await request(`/claims/${secondClaim._id}/pay`, admin, {
    method: 'PUT',
    body: JSON.stringify({ paymentMode: 'Bank Transfer' }),
  });
  assert.equal(directPayment.status, 404);

  const duplicateLink = await request(`/claims/${secondClaim._id}/payroll`, admin, {
    method: 'PUT',
    body: JSON.stringify({ payrollId: String(payroll._id) }),
  });
  assert.equal(duplicateLink.status, 409);

  const approvePayroll = await request(`/payroll/${payroll._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Approved' }),
  });
  assert.equal(approvePayroll.status, 200);
  const payPayroll = await request(`/payroll/${payroll._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ status: 'Paid' }),
  });
  assert.equal(payPayroll.status, 200);
  const paidClaim = await Claim.findById(secondClaim._id);
  assert.equal(paidClaim.status, 'Paid');
  assert.ok(paidClaim.paidAt instanceof Date);
  assert.ok(paidClaim.statusUpdatedAt instanceof Date);
  assert.equal(paidClaim.paymentMode, 'Payroll');
  assert.equal(paidClaim.paymentReference, String(payroll._id));

  failCloudinaryDeletes = true;
  const deleteReceiptResponse = await request(`/claims/${firstClaim._id}/receipt`, admin, { method: 'DELETE' });
  assert.equal(deleteReceiptResponse.status, 200);
  assert.match((await deleteReceiptResponse.json()).message, /queued for retry/i);
  const deletedReceiptClaim = await Claim.collection.findOne({ _id: new mongoose.Types.ObjectId(firstClaim._id) });
  assert.equal(deletedReceiptClaim.receipt?.publicId, undefined);
  const cleanupRecord = await CloudinaryFileCleanup.findOne({ publicId: replacedClaim.receipt.publicId });
  assert.ok(cleanupRecord);
  const deletedReceiptDownload = await request(`/claims/${firstClaim._id}/receipt`, admin);
  assert.equal(deletedReceiptDownload.status, 404);
  failCloudinaryDeletes = false;
  await CloudinaryFileCleanup.updateOne({ _id: cleanupRecord._id }, { $set: { nextAttemptAt: new Date(0) } });
  await retryPendingCloudinaryDeletes();
  assert.equal(cloudinaryAssets.has(replacedClaim.receipt.publicId), false);
  assert.equal(await CloudinaryFileCleanup.countDocuments(), 0);

  const employeeReport = await request('/claims/employee-summary', admin);
  assert.equal(employeeReport.status, 200);
  assert.equal((await employeeReport.json()).data[0].totalClaims, 2);

  const employeeClaims = await request('/claims/employee', employeeUser);
  const data = (await employeeClaims.json()).data;
  assert.equal(data.policies[0].remaining, 0);
  assert.ok(data.claims.some((claim) => claim.status === 'Paid'));

  const updatedPolicy = await request(`/claims/policies/${policy._id}`, admin, {
    method: 'PUT',
    body: JSON.stringify({ maxAmount: 400 }),
  });
  assert.equal(updatedPolicy.status, 200);
  assert.equal((await updatedPolicy.json()).data.history.length, 2);

  const cancelledClaimResponse = await request('/claims/employee', employeeUser, {
    method: 'POST',
    body: claimForm({ policyId: policy._id, amount: 100 }),
  });
  assert.equal(cancelledClaimResponse.status, 201);
  const cancelledClaim = (await cancelledClaimResponse.json()).data;
  const cancelledClaimAsset = cancelledClaim.receipt.publicId;
  const employeeReceiptDelete = await request(`/claims/employee/${cancelledClaim._id}/receipt`, employeeUser, { method: 'DELETE' });
  assert.equal(employeeReceiptDelete.status, 200);
  assert.equal(cloudinaryAssets.has(cancelledClaimAsset), false);
  const cancelResponse = await request(`/claims/employee/${cancelledClaim._id}/cancel`, employeeUser, {
    method: 'PATCH',
  });
  assert.equal(cancelResponse.status, 200);
  assert.equal((await Claim.findById(cancelledClaim._id)).status, 'Cancelled');
  const restoredBalance = await request('/claims/employee', employeeUser);
  assert.equal((await restoredBalance.json()).data.policies[0].remaining, 100);

  const concurrentPolicy = await ClaimPolicy.create({
    categoryName: 'Parallel Expense',
    maxAmount: 300,
    frequency: 'Monthly',
    assignmentType: 'All',
    tenantId: 'default',
    history: [{ action: 'Created', changedBy: admin._id, snapshot: { maxAmount: 300 } }],
  });
  const concurrentResponses = await Promise.all(Array.from({ length: 6 }, () => request('/claims/employee', employeeUser, {
    method: 'POST',
    body: claimForm({ policyId: concurrentPolicy._id, amount: 100 }),
  })));
  assert.equal(concurrentResponses.filter((response) => response.status === 201).length, 3);
  assert.equal(concurrentResponses.filter((response) => response.status === 400).length, 3);
});
