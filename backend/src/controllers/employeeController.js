const employeeService = require('../services/employeeService');
const attendanceNotificationService = require('../services/attendanceNotificationService');

const getNextEmployeeId = async (req, res, next) => {
  try {
    const nextEmployeeId = await employeeService.previewNextEmployeeId(req.user);
    res.status(200).json({ success: true, nextEmployeeId });
  } catch (err) {
    next(err);
  }
};

const getFormOptions = async (req, res, next) => {
  try {
    const data = await employeeService.getEmployeeFormOptions(req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const checkDuplicate = async (req, res, next) => {
  try {
    const data = await employeeService.checkDuplicateEmployee(req.body || {}, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getDeviceRegisteredUsers = async (req, res, next) => {
  try {
    const data = await employeeService.getDeviceRegisteredUsers(req.params.deviceId, req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getOverview = async (req, res, next) => {
  try {
    const overview = await employeeService.getEmployeeOverview(req.query, req.user);
    res.status(200).json({ success: true, ...overview });
  } catch (err) {
    next(err);
  }
};

const listEmployees = async (req, res, next) => {
  try {
    const data = await employeeService.listEmployees(req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getEmployeeById = async (req, res, next) => {
  try {
    const data = await employeeService.getEmployeeById(req.params.id, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getEmployeeAttendance = async (req, res, next) => {
  try {
    const data = await employeeService.getEmployeeAttendance(req.params.id, req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const createEmployee = async (req, res, next) => {
  const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId || null;
  const { assertWithinPlanLimit, commitReservation, releaseReservedSlot } = require('../services/saasUsageEntitlementService');
  let empReservationId = null;
  try {
    if (tenantId) {
      const empRes = await assertWithinPlanLimit(tenantId, 'employees', { increment: true });
      empReservationId = empRes?.reservationId || null;
    }
    const result = await employeeService.createEmployee(req.body, req.file || null, req.user);
    if (empReservationId) await commitReservation(empReservationId, tenantId, 'createEmployee');
    const employee = result?.employee || result;
    const biometricWarning = result?.biometricWarning || '';
    res.status(201).json({
      success: true,
      message: biometricWarning
        ? 'Employee created, but biometric synchronization encountered an issue.'
        : 'Employee created successfully.',
      employee,
      biometricWarning,
    });
  } catch (err) {
    if (empReservationId) await releaseReservedSlot(tenantId, 'employees', 1, { reservationId: empReservationId }).catch(() => {});
    next(err);
  }
};

const updateEmployee = async (req, res, next) => {
  try {
    const employee = await employeeService.updateEmployee(req.params.id, req.body, req.file || null, req.user);
    res.status(200).json({
      success: true,
      message: 'Employee updated successfully.',
      employee,
    });
  } catch (err) {
    next(err);
  }
};

const updateEmployeeBiometric = async (req, res, next) => {
  try {
    const employee = await employeeService.updateEmployeeBiometric(req.params.id, req.body, req.user);
    res.status(200).json({
      success: true,
      message: 'Employee biometric mapping updated successfully.',
      employee,
    });
  } catch (err) {
    next(err);
  }
};

const deactivateEmployee = async (req, res, next) => {
  try {
    const employee = await employeeService.deactivateEmployee(req.params.id, req.body || {}, req.user);
    res.status(200).json({
      success: true,
      message: 'Employee deactivated safely. Historical attendance and biometric mapping preserved.',
      employee,
    });
  } catch (err) {
    next(err);
  }
};

const reactivateEmployee = async (req, res, next) => {
  try {
    const employee = await employeeService.reactivateEmployee(req.params.id, req.body || {}, req.user);
    res.status(200).json({
      success: true,
      message: 'Employee reactivated successfully.',
      employee,
    });
  } catch (err) {
    next(err);
  }
};

const suspendEmployee = async (req, res, next) => {
  try {
    const { employee, biometricOutcome } = await employeeService.suspendEmployee(req.params.id, req.body || {}, req.user);
    res.status(200).json({
      success: true,
      message: 'Employee suspended. Biometric templates and historical records preserved.',
      employee,
      biometricOutcome,
    });
  } catch (err) {
    next(err);
  }
};

const terminateEmployee = async (req, res, next) => {
  try {
    const { employee, biometricOutcome } = await employeeService.terminateEmployee(req.params.id, req.body || {}, req.user);
    res.status(200).json({
      success: true,
      message: 'Employee employment terminated. Historical records preserved.',
      employee,
      biometricOutcome,
    });
  } catch (err) {
    next(err);
  }
};

const softDeleteEmployee = async (req, res, next) => {
  try {
    const result = await employeeService.softDeleteEmployee(req.params.id, req.body || {}, req.user);
    res.status(200).json({
      success: true,
      message: 'Employee moved to Deleted Employees.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const restoreEmployee = async (req, res, next) => {
  try {
    const employee = await employeeService.restoreEmployee(req.params.id, req.body || {}, req.user);
    res.status(200).json({
      success: true,
      message: `Employee restored to ${employee.employmentStatus.toLowerCase()} status.`,
      employee,
    });
  } catch (err) {
    next(err);
  }
};

const permanentDeleteEmployee = async (req, res, next) => {
  try {
    const result = await employeeService.permanentDeleteEmployee(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Employee permanently deleted.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const startBulkLifecycleJob = async (req, res, next) => {
  try {
    const job = await employeeService.startBulkEmployeeLifecycleJob(req.body || {}, req.user);
    res.status(202).json({
      success: true,
      message: `Bulk ${job.action.toLowerCase()} job started for ${job.totalCount} employee(s).`,
      job,
    });
  } catch (err) {
    next(err);
  }
};

const getBulkJobStatus = async (req, res, next) => {
  try {
    const job = await employeeService.getBulkEmployeeJobStatus(req.params.jobId, req.user);
    res.status(200).json({ success: true, job });
  } catch (err) {
    next(err);
  }
};

const listAttendanceNotifications = async (req, res, next) => {
  try {
    const data = await attendanceNotificationService.listAdminNotifications(req.user, req.query);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const markAttendanceNotificationRead = async (req, res, next) => {
  try {
    const data = await attendanceNotificationService.markAsRead(req.params.id, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const markAllAttendanceNotificationsRead = async (req, res, next) => {
  try {
    const data = await attendanceNotificationService.markAllAsRead(req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const clearAttendanceNotifications = async (req, res, next) => {
  try {
    const data = await attendanceNotificationService.clearHistory(req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getNextEmployeeId,
  getFormOptions,
  checkDuplicate,
  getDeviceRegisteredUsers,
  getOverview,
  listEmployees,
  getEmployeeById,
  getEmployeeAttendance,
  createEmployee,
  updateEmployee,
  updateEmployeeBiometric,
  deactivateEmployee,
  reactivateEmployee,
  suspendEmployee,
  terminateEmployee,
  softDeleteEmployee,
  restoreEmployee,
  permanentDeleteEmployee,
  startBulkLifecycleJob,
  getBulkJobStatus,
  listAttendanceNotifications,
  markAttendanceNotificationRead,
  markAllAttendanceNotificationsRead,
  clearAttendanceNotifications,
};
