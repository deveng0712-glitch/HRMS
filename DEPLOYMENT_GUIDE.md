# Production deployment and database initialization

This guide covers a manual Render, MongoDB Atlas, and Vercel deployment. It does not push code or deploy anything automatically.

## What initialization creates

Run the seed command once against the intended database. It:

- Creates one configured Super Admin only when that tenant has no active Super Admin; if one already exists, it is retained without changing its credentials or permissions.
- Uses the `User` model's bcrypt password hook; it never stores the supplied password in plain text.
- Adds the existing default departments, designations, and five leave types (each with zero annual days), plus a blank company profile and the configured global system-log retention setting.
- Uses insert-only upserts. Existing users and master records are not updated or deleted. If the configured account conflicts with an existing user or Super Admin, the command stops with an error.
- Does not create employee, attendance, leave application/allocation, payroll, candidate, or claim records.

Roles are defined by the `User` schema (`Super Admin`, `HR Admin`, `HR Executive`, `Department Head`, `Manager`, `Employee`, and `Accountant`). The permission catalog is defined in `backend/config/permissionCatalog.js`, not stored as rows in MongoDB. The initial Super Admin has `permissionsConfigured: true`; Super Admins bypass the per-user matrix. The application has no predefined `SystemSetting` key/value records; configurable settings are created by administrators. Branches and claim policies are organization-specific and are not seeded.

Starting the API no longer seeds or modifies master data. Production startup verifies that the expected database is selected and that an active Super Admin exists.

## 1. Prepare MongoDB Atlas

1. For the current production installation, use Atlas project `hrms_portal`, cluster `Cluster0`, and database `test`. Create a database user with read/write access limited to `test`.
2. Allow the Render service's outbound IP addresses in Atlas Network Access. Do not leave a broad public IP allow rule in place.
3. Copy the Atlas SRV connection URI. For this installation its path must be `/test`; URL-encode special characters in the database username and password.
4. Set `MONGO_DB_NAME=test`. Both the seed and read-only verification commands reject a URI whose explicit database path does not match this value; the connected database name is checked again after connection.
5. Confirm the cluster supports replica sets and TLS. HRMS uses MongoDB transactions.

## 2. Configure secrets and initialize the database

Keep the Atlas URI, JWT secrets, SMTP credentials, Cloudinary credentials, and bootstrap password in a private environment manager or the ignored `backend/.env` file. Never put real values in `.env.example`, source control, or screenshots. For this production database, set `NODE_ENV=production`, `MONGO_DB_NAME=test`, and `MONGO_URI` to the Atlas URI ending in `/test`. When no active Super Admin exists, the seed command also requires `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`. It does not fall back to a local database.

For production, set `NODE_ENV=production` and use an independently generated `JWT_SECRET` and `JWT_REFRESH_SECRET` of at least 32 characters. The bootstrap password must meet the application's strength rules and be at least 16 characters. Generate secrets with a cryptographically secure generator, for example:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

First run the read-only verification command in a private PowerShell session with the Atlas URI and `MONGO_DB_NAME=test` configured:

```powershell
Set-Location 'C:\path\to\HRMS-Portal\backend'
npm run db:verify
```

It prints only the selected database name and active Super Admin count. It makes no writes and checks the URI path, connected database, and replica-set support. Confirm it reports `test` and the expected admin count. Do not continue if it reports another database or cannot connect.

Only after you have verified the target and explicitly authorized initialization, run the seed command:

```powershell
npm run seed
```

The seed command reports the database name it connected to and rejects a URI path that does not match `MONGO_DB_NAME`. If initialization reports a database-name mismatch, stop and correct `MONGO_URI` or `MONGO_DB_NAME`; do not retry against a different database until you have verified the target.

After successful initialization, remove `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, and `BOOTSTRAP_ADMIN_NAME` from the process environment and deployment secret store. Keep `MONGO_URI`, `MONGO_DB_NAME`, and the application runtime secrets configured. Later seed runs reuse an existing active Super Admin without changing it. If the bootstrap email belongs to a non-Super-Admin account, the command stops without changing that account.

## 3. Render backend

Configure the Render web service with repository root directory `backend`, build command `npm ci`, and start command `npm start`. Set the following Render environment variables:

| Variable | Requirement |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGO_URI` | Atlas SRV URI whose path is `/test` |
| `MONGO_DB_NAME` | `test` |
| `JWT_SECRET` | Random, private, at least 32 characters |
| `JWT_REFRESH_SECRET` | Different random, private value, at least 32 characters |
| `CLIENT_URL` | Exact Vercel origin, e.g. `https://hrms-rishbh1.vercel.app`; comma-separate any additional trusted origins |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | Valid SMTP settings |
| `SMTP_PORT` | SMTP port (defaults to `587`) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | All three are required in production |
| `LOG_RETENTION_DAYS` | Optional integer from 1 through 3650; defaults to `30` |
| `LOG_DIR` | Optional writable persistent-volume path for system logs |
| `SMTP_FROM` | Optional sender address; defaults to `SMTP_USER` |

Render provides `PORT`; do not put production credentials in the repository. Bootstrap variables are only needed when the database has no active Super Admin and should be removed afterward.

## 4. Vercel frontend and CORS

Configure the Vercel project root directory as `frontend`, build command `npm run build`, and output directory `dist`. Add this build-time environment variable:

```text
VITE_API_URL=https://hrms-s2vi.onrender.com/api
```

The frontend reads `VITE_API_URL` for both HTTP requests and Socket.IO. A Vite environment variable is embedded at build time, so manually redeploy the frontend after changing it. In Render, set `CLIENT_URL` to `https://hrms-rishbh1.vercel.app` (no path is needed); multiple allowed origins can be comma-separated. The backend normalizes trailing slashes and paths to the requesting browser's origin.

Do not use the frontend's local default (`http://localhost:5000/api`) in a production build.

## 5. Manual deployment and verification

1. Initialize the Atlas database using section 2 before deploying a backend version that requires an active Super Admin.
2. Manually commit and push the reviewed changes when ready, then trigger the Render and Vercel deployments from their dashboards. No deployment is triggered by the seed command.
3. Check `https://hrms-s2vi.onrender.com/api/health`. A healthy response has HTTP 200 and `"success": true`; HTTP 503 indicates the database connection is unavailable.
4. Verify the CORS preflight from PowerShell:

   ```powershell
   curl.exe -i -X OPTIONS 'https://hrms-s2vi.onrender.com/api/auth/login' `
     -H 'Origin: https://hrms-rishbh1.vercel.app' `
     -H 'Access-Control-Request-Method: POST' `
     -H 'Access-Control-Request-Headers: content-type'
   ```

   Expect HTTP 204 with `Access-Control-Allow-Origin: https://hrms-rishbh1.vercel.app` and `Access-Control-Allow-Credentials: true`. Also check the browser Network panel for API requests to `https://hrms-s2vi.onrender.com/api`.
5. Sign in through the Vercel site with the bootstrap Super Admin credentials. Confirm the dashboard loads and the Super Admin can open User Rights, Settings, Departments, Designations, and Leave Types. Change the bootstrap password after the initial sign-in if it is not already a unique long-term password.
6. If needed, verify SMTP with `npm run test:smtp-delivery` from `backend/`; it sends a real test email. Do not run this unless you intend to send that email.

## 6. Separate local MongoDB to Atlas data migration

The seed command is not a data migration. If you have local employee or transaction data to preserve, back up and restore it separately. This procedure never uses `--drop`; restore into a new, empty Atlas database so the current production database remains untouched.

1. Install MongoDB Database Tools (`mongodump`, `mongorestore`) and `mongosh`. Confirm the source database name and take an independent backup of any existing Atlas data first.
2. Set `SOURCE_MONGO_URI` to the local replica-set URI and `ATLAS_RESTORE_URI` to a URI for a **new, empty** Atlas database, for example `hrms_portal_migrated`. Keep both URIs private; do not paste them into documentation or commit them.
3. In a private PowerShell session, dump the local database:

   ```powershell
   mongodump --uri="$env:SOURCE_MONGO_URI" --archive=".\hrms-local.archive.gz" --gzip
   ```

4. Restore the source database namespace into the new Atlas database. Replace `hrms_portal` if the source database has a different name, and replace `hrms_portal_migrated` with the database name in `ATLAS_RESTORE_URI`:

   ```powershell
   mongorestore --uri="$env:ATLAS_RESTORE_URI" --archive=".\hrms-local.archive.gz" --gzip --nsFrom="hrms_portal.*" --nsTo="hrms_portal_migrated.*" --stopOnError
   ```

   Do not add `--drop`. If the restore reports duplicate-key errors, stop and investigate; do not point the command at the existing production database.

5. Compare collection names and document counts in the source and restored databases using `mongosh`; inspect representative records and confirm any Cloudinary assets are reachable. Keep the backup until verification is complete.
6. After verification, update Render's `MONGO_URI` to the new Atlas database and `MONGO_DB_NAME` to the same name. Update the private seed environment similarly if you still need to add missing defaults, then manually redeploy/restart the backend. The initialization script only inserts missing defaults and does not replace migrated records.
7. Retain or securely remove the archive according to your backup policy. Do not upload it to the application repository.

If you are migrating a database with existing users, the initializer will not change their passwords or permissions. Confirm at least one active Super Admin exists in the restored data before starting the production backend.
