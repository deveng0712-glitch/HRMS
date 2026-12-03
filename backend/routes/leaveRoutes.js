import express from 'express';
import {
  adjustLeaveBalance,
  allocateYearlyPolicy,
  createLeaveAllocation,
  createLeaveApplication,
  createLeaveType,
  deleteLeaveAllocation,
  deleteLeaveType,
  getLeaveAllocations,
  getLeaveApplications,
  getLeaveBalances,
  getLeaveOptions,
  getLeaveTypes,
  leaveYear,
  updateLeaveAllocation,
  updateLeaveStatus,
  updateLeaveType,
} from '../controllers/leaveController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';
import requireLeavePermission from '../middleware/requireLeavePermission.js';

const router = express.Router();

router.use(protect, rejectEmployee);

router.get('/year', requireLeavePermission('view'), leaveYear);
router.get('/options', requireLeavePermission('view'), getLeaveOptions);
router.get('/types', requireLeavePermission('view'), getLeaveTypes);
router.post('/types', requireLeavePermission('add'), createLeaveType);
router.put('/types/:id', requireLeavePermission('edit'), updateLeaveType);
router.delete('/types/:id', requireLeavePermission('delete'), deleteLeaveType);

router.get('/applications', requireLeavePermission('view'), getLeaveApplications);
router.post('/applications', requireLeavePermission('add'), createLeaveApplication);
router.put('/applications/:id/status', requireLeavePermission('approve'), updateLeaveStatus);

router.get('/balances', requireLeavePermission('view'), getLeaveBalances);
router.patch('/balances/:id/adjust', requireLeavePermission('edit'), adjustLeaveBalance);
router.get('/allocations', requireLeavePermission('view'), getLeaveAllocations);
router.post('/allocations', requireLeavePermission('add'), createLeaveAllocation);
router.put('/allocations/:id', requireLeavePermission('edit'), updateLeaveAllocation);
router.delete('/allocations/:id', requireLeavePermission('delete'), deleteLeaveAllocation);
router.post('/policies/allocate-year', requireLeavePermission('approve'), allocateYearlyPolicy);

export default router;
