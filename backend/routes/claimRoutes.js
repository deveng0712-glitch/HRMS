import express from 'express';
import {
  cancelEmployeeClaim,
  createClaimPolicy,
  createEmployeeClaim,
  deleteClaimReceipt,
  deactivateClaimPolicy,
  downloadClaimReceipt,
  exportClaimsPdf,
  getClaimPolicies,
  getClaimEmployeeSummary,
  getClaimPolicyOptions,
  getClaims,
  getClaimsSummary,
  getEmployeeClaims,
  getEmployeePayrollOptions,
  handleUploadError,
  linkClaimToPayroll,
  payClaim,
  reviewClaimByAdmin,
  reviewClaimsBulk,
  updateClaimPolicy,
  updateEmployeeClaim,
  uploadReceipt,
} from '../controllers/claimController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';
import requireClaimsPermission from '../middleware/requireClaimsPermission.js';
import requireEmployeeProfile from '../middleware/requireEmployeeProfile.js';

const router = express.Router();
const parseReceipt = (req, res, next) => uploadReceipt.single('receipt')(req, res, (error) => {
  if (error) return handleUploadError(error, req, res, next);
  return next();
});

router.get('/employee', protect, requireEmployeeProfile, getEmployeeClaims);
router.post('/employee', protect, requireEmployeeProfile, parseReceipt, createEmployeeClaim);
router.put('/employee/:id', protect, requireEmployeeProfile, parseReceipt, updateEmployeeClaim);
router.patch('/employee/:id/cancel', protect, requireEmployeeProfile, cancelEmployeeClaim);
router.get('/employee/:id/receipt', protect, requireEmployeeProfile, downloadClaimReceipt);
router.delete('/employee/:id/receipt', protect, requireEmployeeProfile, deleteClaimReceipt);

router.use(protect, rejectEmployee);
router.get('/policies/options', requireClaimsPermission('view'), getClaimPolicyOptions);
router.get('/policies', requireClaimsPermission('view'), getClaimPolicies);
router.post('/policies', requireClaimsPermission(['add', 'manage']), createClaimPolicy);
router.put('/policies/:id', requireClaimsPermission(['edit', 'manage']), updateClaimPolicy);
router.delete('/policies/:id', requireClaimsPermission(['delete', 'manage']), deactivateClaimPolicy);
router.get('/summary', requireClaimsPermission('view'), getClaimsSummary);
router.get('/employee-summary', requireClaimsPermission('view'), getClaimEmployeeSummary);
router.get('/export.pdf', requireClaimsPermission('view'), exportClaimsPdf);
router.get('/payroll-options', requireClaimsPermission('view'), getEmployeePayrollOptions);
router.get('/', requireClaimsPermission('view'), getClaims);
router.post('/bulk-review', requireClaimsPermission('approve'), reviewClaimsBulk);
router.get('/:id/receipt', requireClaimsPermission('view'), downloadClaimReceipt);
router.delete('/:id/receipt', requireClaimsPermission('delete'), deleteClaimReceipt);
router.put('/:id/review', requireClaimsPermission('approve'), reviewClaimByAdmin);
router.put('/:id/pay', requireClaimsPermission('approve'), payClaim);
router.put('/:id/payroll', requireClaimsPermission('approve'), linkClaimToPayroll);

export default router;
