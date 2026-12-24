/**
 * Intelligent hover/focus route chunk prefetching for Gym Admin & Platform Owner sidebars.
 * - 120ms debounce prevents wasted prefetches on accidental cursor sweeps
 * - Respects Save-Data and slow (2g) connections
 * - Caps concurrent chunk prefetches to 2 and deduplicates already-loaded routes
 */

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
};

const prefetchedRoutes = new Set();
const pendingTimers = new Map();
let activePrefetches = 0;
const MAX_CONCURRENT_PREFETCHES = 2;

const prefetchStats = {
  scheduled: 0,
  executed: 0,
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
  if (!loader || prefetchedRoutes.has(clean) || pendingTimers.has(clean)) return;
  if (isConstrainedNetwork()) {
    prefetchStats.skippedSlowNetwork += 1;
    return;
  }

  prefetchStats.scheduled += 1;
  const timer = setTimeout(() => {
    pendingTimers.delete(clean);
    if (prefetchedRoutes.has(clean) || activePrefetches >= MAX_CONCURRENT_PREFETCHES) return;
    activePrefetches += 1;
    prefetchedRoutes.add(clean);
    prefetchStats.executed += 1;
    Promise.resolve()
      .then(() => loader())
      .catch(() => {
        prefetchedRoutes.delete(clean);
      })
      .finally(() => {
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
    prefetchedCount: prefetchedRoutes.size,
    activePrefetches,
  };
}
