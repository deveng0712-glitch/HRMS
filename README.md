# HRMS Portal

A complete HRMS Portal built with a React + Vite frontend and an Express + MongoDB backend.

## Structure

- `frontend/` — React application
- `backend/` — Express API and MongoDB models

## Quick start

### Backend

```bash
cd backend
npm install
cp .env.example .env
npm run seed
npm run dev
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

## Initial administrator

The application does not create an account with a fixed, publicly known password. To bootstrap a new installation, set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` in `backend/.env` before starting the API. The password must meet the existing strength rules and must be at least 16 characters in production. The account is created once as a Super Admin; remove the bootstrap variables after provisioning. If the legacy account `admin@hrmsportal.com` still uses `Admin@123`, production startup is blocked until that account is explicitly rotated by configuring the same email and a new password.

## Features included

- Authentication and role-based access
- Email-verified password reset with one-time links and OTP verification
- Employee, department, designation, attendance, leave, payroll, and recruitment modules
- Employee self-service for profile, attendance, leave balances/applications, payroll history, paid payslips, and expense claims
- User-wise page and action permissions for Admin and Employee portals
- Dashboard summary cards and chart data
- MongoDB-ready data models,
- API structure for CRUD operations

## Employee portal

HR Admins, HR Executives, and Super Admins can create a login for an active employee from the Employees page. New accounts are linked directly to the employee record and require the employee to change the temporary password before accessing the portal. Public registration is restricted to Super Admins. Employees only receive self-service endpoints for their linked employee record; the broader HR collection APIs reject Employee-role users. The Employee sidebar provides separate Profile, Attendance, Leave, and Payroll sections; Dashboard redirects to Profile. Attendance supports check-in/check-out without requesting or saving device location, personal attendance history, and a calendar. List and report views across admin and employee sections can export the currently displayed records to Excel; dashboard exports include its summary and chart data. The header theme control persists light/dark mode, and its notification menu shows unread counts, recent notifications, and read actions. Completed days with fewer than eight working hours are marked Absent. Working hours display as hours and minutes. Employees can request Full Day Present, First Half Present, or Second Half Present regularization with a reason; administrators with attendance approval permission can approve or reject requests. Approval updates the attendance record and recalculates any Draft or Processed payroll for that month. The calendar uses a Monday-Friday workweek, marks unrecorded weekdays Absent after the IST day ends, and recognizes approved leave and attendance records marked Holiday.

When an administrator changes a linked employee's email, the address is validated and synchronized with the login account in a MongoDB transaction. Duplicate addresses are rejected; successful changes revoke refresh sessions, invalidate existing access tokens, and revoke outstanding reset links and OTPs. Login and password reset use the updated `User.email`.

Leave management includes configurable leave types and annual policies, employee/department/company-wide allocations, balance adjustment history, carry-forward and expiry rules, full- and half-day requests, filtered admin reports, and employee self-service. Pending requests reserve availability; approved requests move days from pending to used, while cancellation restores approved days. Leave allocation, approval, rejection, cancellation, and employee profile updates use MongoDB transactions, so MongoDB must be configured as a replica set (including single-node deployments). The application never switches to temporary in-memory storage when the configured database is unavailable; development tests use isolated in-memory replica sets.

Claim management supports manually configured categories and per-claim, monthly, quarterly, and yearly limits assigned to all employees or individual employees, departments, and designations. Employee claims support PDF/JPG/PNG receipts (maximum 5 MB), pending-claim edits/cancellation, period-specific available balances, and status/payment history. Administrators can review claims individually or in bulk, record partial approvals and payment details, link approved claims to an open payroll run, and view employee-wise reports with Excel/PDF exports. Claim policy and status changes are audited; rejected/cancelled claims release reserved limits, while partial approvals reserve only the approved amount. Claim endpoints are mounted under `/api/claims`; employee self-service uses `/api/claims/employee`. Claim limits are revalidated by the backend on submission and edits.

Claim receipts, employee profile photos, and employee documents are uploaded from memory to authenticated Cloudinary assets in module folders (`hrms/claims/receipts`, `hrms/employees/photos`, and `hrms/employees/documents`). MongoDB stores metadata and Cloudinary identifiers, never file bytes. Viewing and downloading remain permission-checked by the API, use short-lived signed Cloudinary requests, and are not cached. Replacements update database references before invalidating prior assets; deleted assets and employee-associated files are removed from Cloudinary or queued for retry. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in `backend/.env` (the production startup validator requires all three). To migrate existing MongoDB-stored claim receipt buffers and employee Base64 file content, back up MongoDB and configure Cloudinary first, run `npm run migrate:cloudinary-files` from `backend/` to review the dry-run count, then run `npm run migrate:cloudinary-files -- --apply`. The migration removes legacy content only after the Cloudinary upload and MongoDB reference have been verified; failed or changed records are retained for review.

Administrators use the existing employee edit/delete rights to manage profile photos and documents; employees can view/download only assets linked to their own profile when their profile view is permitted. Receipt deletion uses the separate `claims:delete` permission. Payslips and reports generated by existing endpoints remain permission-checked and streamed on demand rather than persisted as local files.

## User rights and permissions

The Admin sidebar includes **User Rights & Permissions**. The permission catalog in `backend/config/permissionCatalog.js` supplies the user matrix with the registered pages, subpages, portal, and applicable actions; add new page entries there when adding routes so they appear automatically in the matrix. The page supports user selection, module-wide and global selection, saving, and revoking rights.

Existing accounts keep their prior authorization behavior until an administrator explicitly saves their matrix. A saved matrix is enforced using exact page/action keys, and every protected API action also requires that page's `view` permission. Super Admins bypass the matrix; other administrators cannot edit their own rights, alter a Super Admin, or grant `user-rights:edit`. Permission updates are written to `AuditLog` and sent to the target user's active session over Socket.IO, which refreshes the UI without requiring another login.

The permission-management endpoints are `/api/permissions/catalog`, `/api/permissions/users`, and `PUT /api/permissions/users/:id`. The backend rejects invalid permission keys and unmapped API endpoints for configured users with HTTP 403. Permission changes and API enforcement are covered by `backend/tests/permissions.test.js`; run the frontend helper tests with `npm run test:ui-state` from `frontend/`.

## Password reset and SMTP

Forgot Password sends a generic response for registered, inactive, and unknown accounts. Active accounts receive a single-use reset link valid for 15 minutes. A valid link starts a six-digit email OTP flow; codes expire after five minutes, resend is cooled down for 60 seconds, and a reset is limited to five verification attempts and three code sends. Reset links and OTPs are stored as hashes. Completing a reset revokes refresh sessions, increments the user's authentication version to invalidate existing access tokens, and disconnects active sockets.

The backend reads `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, and `SMTP_PASS` from `backend/.env`; `SMTP_FROM` is optional and defaults to `SMTP_USER`. `CLIENT_URL` determines the reset-link origin and must be HTTPS in production. SMTP is never replaced with console output. To verify the configured connection and send a real delivery test, run `npm run test:smtp-delivery` from `backend/`. It delivers to `SMTP_TEST_TO` when set, otherwise to the configured SMTP account address, and does not print credentials or recipient details.

The public endpoints are `POST /api/auth/forgot-password`, `POST /api/auth/reset-password/request-otp`, `POST /api/auth/reset-password/resend-otp`, and `POST /api/auth/reset-password` (OTP verification and password update). Backend tests cover registered Admin and Employee accounts, generic responses, token and OTP expiry, resend cooldown, attempt limits, session invalidation, and login with the new password.

Attendance check-in and check-out are blocked for employees with approved leave covering the current IST date. Payroll generation previews the selected employee's monthly attendance and approved leave; weekdays without attendance are counted absent, attendance records marked Holiday are counted as holidays, and Saturday/Sunday are counted as weekly offs, matching the employee calendar's Monday-Friday workweek. Leave payability follows the associated leave type's paid/unpaid policy. Basic salary, HRA, and allowances are prorated by payable calendar days over eligible calendar days; bonuses, deductions, and tax remain as entered. The attendance breakdown and adjustment factor are stored with the payroll record. Payroll preview, generation, edits, approval, deletion, and payslip access require the corresponding payroll permission.

### Local MongoDB transactions on Windows

The local MongoDB service must run as a single-node replica set for transactions. In `C:\Program Files\MongoDB\Server\8.0\bin\mongod.cfg`, add:

```yaml
replication:
  replSetName: rs0
```

Restart the `MongoDB` Windows service from an elevated PowerShell window, then initialize the replica set once:

```powershell
Restart-Service MongoDB
mongosh "mongodb://127.0.0.1:27017/admin?directConnection=true"
```

At the `mongosh` prompt, run `rs.initiate({_id: "rs0", members: [{_id: 0, host: "127.0.0.1:27017"}]})`. Confirm `db.hello().setName` returns `rs0`. The backend `.env` uses `replicaSet=rs0`; replica-set connection failures are reported at startup rather than silently switching to ephemeral storage. Existing database files are retained when the service is restarted.

The five standard leave types (SL, CL, PL, EL, and LWP) are seeded with zero annual days so an administrator can configure policy entitlements before running the yearly allocation. Configure these values and carry-forward rules from **Leaves → Leave types & policies**. Run **Run annual policy** once per year; existing employee/type/year balances are not duplicated. Custom leave types can also be added there.

Admin leave endpoints are mounted under `/api/leaves`: `GET/POST /types`, `PUT/DELETE /types/:id`, `GET /applications`, `PUT /applications/:id/status`, `GET /balances`, `PATCH /balances/:id/adjust`, `GET/POST /allocations`, `PUT/DELETE /allocations/:id`, and `POST /policies/allocate-year`. Allocation requests require a caller-supplied `batchKey` idempotency key. Requests require a JWT and the corresponding leave permissions. Employee requests and pending cancellations remain under `/api/employee-portal/leaves`.

Run backend API integration tests with `npm test` from `backend/`.

## Deployment

Set `NODE_ENV=production` explicitly and configure `MONGO_URI`, distinct cryptographically random `JWT_SECRET` and `JWT_REFRESH_SECRET` values (at least 32 characters), HTTPS `CLIENT_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, all three Cloudinary settings, and an active Super Admin before production deployment. MongoDB must use TLS and a replica set. The startup validator rejects weak or missing production configuration and never falls back to known JWT secrets or temporary database storage. Configure `LOG_DIR` as a persistent writable volume and set `LOG_RETENTION_DAYS` for the deployment. Keep `.env` out of source control and use a managed secret store in production.

To verify SMTP before deployment, run `npm run test:smtp-delivery` from `backend/`. It verifies the configured connection and sends one test message to `SMTP_TEST_TO` (or `SMTP_USER` if no test recipient is set); check the mailbox separately to confirm receipt.

## IST timestamps

MongoDB stores `createdAt` and `updatedAt` as native BSON Dates (UTC instants). API documents also expose `createdAtIST` and `updatedAtIST` in `DD-MM-YYYY hh:mm:ss A` using `Asia/Kolkata`; the original Date fields remain unchanged. Back up the database, then run `npm run migrate:ist-timestamps` from `backend/` before deploying this change to an existing database. The idempotent migration converts offset-bearing timestamp strings created by earlier versions back to native Dates without shifting their instants, and reports unparseable strings without modifying them. Mongoose continues to update `updatedAt` automatically on document and query updates.

For an IST-formatted view while inspecting MongoDB data, project timestamps with `$dateToString` and the `Asia/Kolkata` timezone, for example:

```javascript
db.employees.aggregate([{
  $project: {
    createdAtIST: { $dateToString: { date: '$createdAt', format: '%d-%m-%Y %I:%M:%S %p', timezone: 'Asia/Kolkata' } },
    updatedAtIST: { $dateToString: { date: '$updatedAt', format: '%d-%m-%Y %I:%M:%S %p', timezone: 'Asia/Kolkata' } }
  }
}])
```
