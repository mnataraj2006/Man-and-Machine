/**
 * Centralized default query builders shared between destination pages and routePrefetch.js.
 * Reads saved sort preferences from sessionStorage so prefetch cache keys match
 * destination page requests even after a user changes table sorting.
 */

function readClientsSort() {
  try {
    const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('mm_members_sort_state') : null;
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        sortBy: typeof parsed.sortBy === 'string' && parsed.sortBy ? parsed.sortBy : 'createdAt',
        sortOrder: parsed.sortOrder === 'asc' || parsed.sortOrder === 'desc' ? parsed.sortOrder : 'desc',
      };
    }
  } catch {
    // ignore storage errors
  }
  return { sortBy: 'createdAt', sortOrder: 'desc' };
}

function readEmployeesSort() {
  try {
    const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('mm_employees_sort_state') : null;
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed?.active?.sortBy) {
        return {
          sortBy: parsed.active.sortBy,
          sortOrder: parsed.active.sortOrder === 'asc' || parsed.active.sortOrder === 'desc' ? parsed.active.sortOrder : 'desc',
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { sortBy: 'createdAt', sortOrder: 'desc' };
}

export function buildDefaultClientsParams(branchId = 'ALL') {
  const sort = readClientsSort();
  return {
    page: 1,
    limit: 25,
    sortBy: sort.sortBy,
    sortOrder: sort.sortOrder,
    search: '',
    branchId: branchId || 'ALL',
    membershipStatus: 'ALL',
    accountStatus: 'ALL',
    trainerId: 'ALL',
    biometricStatus: 'ALL',
    registrationSource: 'ALL',
    planName: 'ALL',
  };
}

export function buildDefaultEmployeesParams(branchId = 'ALL') {
  const sort = readEmployeesSort();
  return {
    branchId: branchId || 'ALL',
    sortBy: sort.sortBy,
    sortOrder: sort.sortOrder,
    page: 1,
    limit: 15,
  };
}

export function buildDefaultFinanceSummaryParams(branchId = 'ALL') {
  return {
    branchId: branchId || 'ALL',
    startDate: '',
    endDate: '',
    sourceOrigin: 'ALL',
  };
}

export function buildDefaultPlatformDashboardParams() {
  return {
    days: 30,
    environment: 'LIVE',
    gymSearch: '',
    gymStatus: 'ALL',
    gymSortBy: 'lastActivity',
    gymSortDir: 'desc',
    gymPage: 1,
    gymLimit: 8,
  };
}

export function buildDefaultPlatformTenantsParams() {
  return {
    status: 'ALL',
    environment: 'LIVE',
    tab: 'directory',
    subscriptionStatus: 'ALL',
    onboardingStatus: 'ALL',
    paymentStatus: 'ALL',
    deviceConnectivity: 'ALL',
    bridgeConnectivity: 'ALL',
    sortBy: 'createdAt',
    sortDir: 'desc',
    page: 1,
    limit: 25,
  };
}
