/**
 * Centralized default query builders shared between destination pages and routePrefetch.js.
 * Ensures prefetch cache keys match destination page requests exactly.
 */

export function buildDefaultClientsParams(branchId = 'ALL') {
  return {
    page: 1,
    limit: 25,
    sortBy: 'createdAt',
    sortOrder: 'desc',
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
  return {
    branchId: branchId || 'ALL',
    sortBy: 'createdAt',
    sortOrder: 'desc',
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
