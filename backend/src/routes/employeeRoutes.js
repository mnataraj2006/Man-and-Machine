const express = require('express');
const router = express.Router();
const employeeController = require('../controllers/employeeController');
const { handleTrainerPhotoUpload } = require('../services/trainerPhotoService');
const { requireFeature } = require('../services/saasUsageEntitlementService');
const { requireTenantPermission } = require('../utils/tenantPermissions');

// All routes here are already protected by protect + authorizeTenantAdminPortal in adminRoutes.js
router.use(requireFeature('EMPLOYEE_MANAGEMENT'));
router.get('/next-id', requireTenantPermission('employees.read'), employeeController.getNextEmployeeId);
router.get('/options', requireTenantPermission('employees.read'), employeeController.getFormOptions);
router.get('/overview', requireTenantPermission('employees.read'), employeeController.getOverview);
router.post('/check-duplicate', requireTenantPermission('employees.read'), employeeController.checkDuplicate);
router.get('/biometric-devices/:deviceId/users', requireTenantPermission('employees.read'), employeeController.getDeviceRegisteredUsers);
router.post('/bulk-lifecycle', requireTenantPermission('employees.manage'), employeeController.startBulkLifecycleJob);
router.get('/bulk-jobs/:jobId', requireTenantPermission('employees.read'), employeeController.getBulkJobStatus);
router.get('/', requireTenantPermission('employees.read'), employeeController.listEmployees);
router.post('/', requireTenantPermission('employees.manage'), handleTrainerPhotoUpload, employeeController.createEmployee);
router.get('/:id', requireTenantPermission('employees.read'), employeeController.getEmployeeById);
router.get('/:id/attendance', requireTenantPermission('employees.read'), employeeController.getEmployeeAttendance);
router.put('/:id', requireTenantPermission('employees.manage'), handleTrainerPhotoUpload, employeeController.updateEmployee);
router.put('/:id/biometric', requireTenantPermission('employees.manage'), employeeController.updateEmployeeBiometric);
router.patch('/:id/suspend', requireTenantPermission('employees.manage'), employeeController.suspendEmployee);
router.patch('/:id/terminate', requireTenantPermission('employees.manage'), employeeController.terminateEmployee);
router.patch('/:id/deactivate', requireTenantPermission('employees.manage'), employeeController.deactivateEmployee);
router.patch('/:id/reactivate', requireTenantPermission('employees.manage'), employeeController.reactivateEmployee);
router.patch('/:id/restore', requireTenantPermission('employees.manage'), employeeController.restoreEmployee);
router.delete('/:id', requireTenantPermission('employees.manage'), employeeController.softDeleteEmployee);
router.delete('/:id/permanent', requireTenantPermission('employees.manage'), employeeController.permanentDeleteEmployee);

module.exports = router;
