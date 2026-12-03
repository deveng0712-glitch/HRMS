import express from 'express';
import {
  createPayrollRun,
  deletePayroll,
  downloadPayslip,
  getPayrollPreview,
  getPayrollSummary,
  getPayrolls,
  updatePayroll,
} from '../controllers/payrollController.js';
import protect from '../middleware/auth.js';
import rejectEmployee from '../middleware/rejectEmployee.js';
import requirePayrollPermission from '../middleware/requirePayrollPermission.js';

const router = express.Router();

router.get('/summary', protect, rejectEmployee, requirePayrollPermission('view'), getPayrollSummary);
router.get('/preview', protect, rejectEmployee, requirePayrollPermission('view'), getPayrollPreview);
router.get('/', protect, rejectEmployee, requirePayrollPermission('view'), getPayrolls);
router.get('/:id/payslip', protect, rejectEmployee, requirePayrollPermission('view'), downloadPayslip);
router.post('/generate', protect, rejectEmployee, requirePayrollPermission('add'), createPayrollRun);
router.put('/:id', protect, rejectEmployee, requirePayrollPermission(['edit', 'approve']), updatePayroll);
router.delete('/:id', protect, rejectEmployee, requirePayrollPermission('delete'), deletePayroll);

export default router;
