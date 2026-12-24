/**
 * Intelligent hover/focus route chunk + API data prefetching for Gym Admin & Platform Owner sidebars.
 * - Uses centralized default query builders so prefetch keys match destination pages 100%.
 * - 120ms debounce prevents wasted prefetches on accidental cursor sweeps.
 * - Respects Save-Data and slow (2g) connections.
 * - Caps concurrent prefetches to 2 and deduplicates already-loaded routes.
 */

import {
  buildDefaultClientsParams,
  buildDefaultEmployeesParams,
  buildDefaultFinanceSummaryParams,
  buildDefaultPlatformDashboardParams,
  buildDefaultPlatformTenantsParams,
} from './defaultQueries.js';

const ROUTE_CHUNK_LOADERS = {
  '/admin/dashboard': () => import('../pages/Admin/DashboardHome.jsx'),
  '/admin/branches': () => import('../pages/Admin/Branches.jsx'),
  '/admin/clients': () => import('../pages/Admin/Clients.jsx'),
  '/admin/trainers': () => import('../pages/Admin/Trainers.jsx'),
  '/admin/employees': () => import('../pages/Admin/Employees.jsx'),
  '/admin/membership-plans': () => import('../pages/Admin/MembershipPlans.jsx'),
  '/admin/memberships': () => import('../pages/Admin/Memberships.jsx'),
  '/admin/attendance': () => import('../pages/Admin/Attendance.jsx'),
  '/admin/payments': () => import('../pages/Admin/Payments.jsx'),
  '/admin/finance/summary': () => import('../pages/Admin/Finance/FinanceSummary.jsx'),
  '/admin/finance/invoices': () => import('../pages/Admin/Finance/AllInvoices.jsx'),
  '/admin/finance/expenses': () => import('../pages/Admin/Finance/Expenses.jsx'),
  '/admin/reports': () => import('../pages/Admin/Reports.jsx'),
  '/admin/biometric': () => import('../pages/Admin/BiometricDevices.jsx'),
  '/admin/migration': () => import('../pages/Admin/MigrationCenter.jsx'),
  '/admin/settings': () => import('../pages/Admin/Settings.jsx'),
  '/admin/notifications': () => import('../pages/Admin/Notifications.jsx'),
  '/platform': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/dashboard': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/tenants': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/plans': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/features': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/revenue': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/health': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/operations': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/devices': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/incidents': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/support': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/announcements': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/users': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/audit': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/backups': () => import('../pages/Platform/PlatformControlCenter.jsx'),
  '/platform/settings': () => import('../pages/Platform/PlatformControlCenter.jsx'),
};

function getSelectedBranchSafe() {
  try {
    return sessionStorage.getItem('mm_selected_branch_id') || 'ALL';
  } catch {
    return 'ALL';
  }
}

const ROUTE_DATA_PREFETCHERS = {
  '/admin/dashboard': async () => {
    const { default: adminService } = await import('../services/adminService.js');
    const branchId = getSelectedBranchSafe();
    await Promise.allSettled([
      adminService.getDashboardOverview(branchId, 'thisMonth'),
      adminService.getConfiguredDashboardSummary(branchId),
    ]);
  },
  '/admin/branches': async () => {
    const { default: adminService } = await import('../services/adminService.js');
    await adminService.getBranches();
  },
  '/admin/clients': async () => {
    const { default: adminService } = await import('../services/adminService.js');
    const branchId = getSelectedBranchSafe();
    await adminService.getClients(buildDefaultClientsParams(branchId));
  },
  '/admin/employees': async () => {
    const { default: employeeService } = await import('../services/employeeService.js');
    const branchId = getSelectedBranchSafe();
    await Promise.allSettled([
      employeeService.getOverview({ branchId }),
      employeeService.listEmployees(buildDefaultEmployeesParams(branchId)),
    ]);
  },
  '/admin/membership-plans': async () => {
    const { default: adminService } = await import('../services/adminService.js');
    await adminService.getMembershipPlans();
  },
  '/admin/memberships': async () => {
    const { default: adminService } = await import('../services/adminService.js');
    const branchId = getSelectedBranchSafe();
    await adminService.getMemberships(branchId !== 'ALL' ? { branchId } : {});
  },
  '/admin/attendance': async () => {
    const { default: adminService } = await import('../services/adminService.js');
    const branchId = getSelectedBranchSafe();
    await adminService.getAttendance(branchId !== 'ALL' ? { branchId } : {});
  },
  '/admin/finance/summary': async () => {
    const { default: financeService } = await import('../services/financeService.js');
    const branchId = getSelectedBranchSafe();
    await Promise.allSettled([
      financeService.getSummary(buildDefaultFinanceSummaryParams(branchId)),
      financeService.getConfig(),
    ]);
  },
  '/platform/dashboard': async () => {
    const { default: platformService } = await import('../services/platformService.js');
    await platformService.getDashboard(buildDefaultPlatformDashboardParams());
  },
  '/platform/tenants': async () => {
    const { default: platformService } = await import('../services/platformService.js');
    await platformService.listTenants(buildDefaultPlatformTenantsParams());
  },
  '/platform/features': async () => {
    const { default: platformService } = await import('../services/platformService.js');
    await platformService.getFeatureCatalog();
  },
};

const prefetchedChunks = new Set();
const prefetchedDataAt = new Map();
const DATA_PREFETCH_COOLDOWN_MS = 10000;
const pendingTimers = new Map();
let activePrefetches = 0;
const MAX_CONCURRENT_PREFETCHES = 2;

const prefetchStats = {
  scheduled: 0,
  executed: 0,
  dataExecuted: 0,
  skippedSlowNetwork: 0,
};

function isConstrainedNetwork() {
  if (typeof navigator === 'undefined') return false;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!conn) return false;
  if (conn.saveData) return true;
  if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') return true;
  return false;
}

function normalizePath(path) {
  return String(path || '').split('?')[0].replace(/\/+$/, '') || '/';
}

export function scheduleRoutePrefetch(path, delayMs = 120) {
  const clean = normalizePath(path);
  const loader = ROUTE_CHUNK_LOADERS[clean];
  const dataPrefetcher = ROUTE_DATA_PREFETCHERS[clean];
  if (!loader && !dataPrefetcher) return;
  if (pendingTimers.has(clean)) return;

  const needChunk = Boolean(loader && !prefetchedChunks.has(clean));
  const lastDataAt = prefetchedDataAt.get(clean) || 0;
  const needData = Boolean(dataPrefetcher && Date.now() - lastDataAt > DATA_PREFETCH_COOLDOWN_MS);
  if (!needChunk && !needData) return;

  if (isConstrainedNetwork()) {
    prefetchStats.skippedSlowNetwork += 1;
    return;
  }

  prefetchStats.scheduled += 1;
  const timer = setTimeout(() => {
    pendingTimers.delete(clean);
    if (activePrefetches >= MAX_CONCURRENT_PREFETCHES) return;
    activePrefetches += 1;

    const tasks = [];
    if (loader && !prefetchedChunks.has(clean)) {
      prefetchedChunks.add(clean);
      prefetchStats.executed += 1;
      tasks.push(
        Promise.resolve()
          .then(() => loader())
          .catch(() => {
            prefetchedChunks.delete(clean);
          })
      );
    }

    const now = Date.now();
    if (dataPrefetcher && now - (prefetchedDataAt.get(clean) || 0) > DATA_PREFETCH_COOLDOWN_MS) {
      prefetchedDataAt.set(clean, now);
      prefetchStats.dataExecuted += 1;
      tasks.push(
        Promise.resolve()
          .then(() => dataPrefetcher())
          .catch(() => {
            prefetchedDataAt.delete(clean);
          })
      );
    }

    Promise.allSettled(tasks).finally(() => {
      activePrefetches = Math.max(0, activePrefetches - 1);
    });
  }, delayMs);

  pendingTimers.set(clean, timer);
}

export function cancelRoutePrefetch(path) {
  const clean = normalizePath(path);
  const timer = pendingTimers.get(clean);
  if (timer) {
    clearTimeout(timer);
    pendingTimers.delete(clean);
  }
}

export function getPrefetchStats() {
  return {
    ...prefetchStats,
    prefetchedCount: prefetchedChunks.size,
    activePrefetches,
  };
}
