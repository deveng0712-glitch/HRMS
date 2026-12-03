import express from 'express';
import {
  getPermissionCatalog,
  getPermissionUsers,
  updateUserPermissions,
} from '../controllers/permissionController.js';
import protect from '../middleware/auth.js';
import requirePermission from '../middleware/requirePermission.js';

const router = express.Router();

router.get('/catalog', protect, requirePermission('user-rights', 'view'), getPermissionCatalog);
router.get('/users', protect, requirePermission('user-rights', 'view'), getPermissionUsers);
router.put('/users/:id', protect, requirePermission('user-rights', 'edit'), updateUserPermissions);

export default router;
