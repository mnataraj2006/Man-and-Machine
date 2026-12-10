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
router.get('/', requireTenantPermission('employees.read'), employeeController.listEmployees);
router.post('/', requireTenantPermission('employees.manage'), handleTrainerPhotoUpload, employeeController.createEmployee);
router.get('/:id', requireTenantPermission('employees.read'), employeeController.getEmployeeById);
router.get('/:id/attendance', requireTenantPermission('employees.read'), employeeController.getEmployeeAttendance);
router.put('/:id', requireTenantPermission('employees.manage'), handleTrainerPhotoUpload, employeeController.updateEmployee);
router.put('/:id/biometric', requireTenantPermission('employees.manage'), employeeController.updateEmployeeBiometric);
router.patch('/:id/deactivate', requireTenantPermission('employees.manage'), employeeController.deactivateEmployee);
router.patch('/:id/reactivate', requireTenantPermission('employees.manage'), employeeController.reactivateEmployee);

module.exports = router;
