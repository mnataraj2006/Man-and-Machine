# GymOS — Member Statistics & Bulk Permanent Deletion / Restoration Report

## 1. Exact Root Cause of Incorrect Member Statistics

When members were soft-deleted, `ClientProfile.isDeleted` was set to `true` and `User.isDeleted` was set to `true`, while historical `Membership` documents were preserved (cancelled/expired) for financial and audit integrity.

However, multiple operational member statistics queries aggregated `Membership` documents directly across the tenant/branch **without filtering out deleted or non-existent members**:

1. **Members Page (`adminController.js` → `getClients`)**:
   - `allMemKeysDocs` queried `Membership.find({ ...tenantMatch, ...branchFilter })` across all historical memberships, including those belonging to soft-deleted members (`anyMemKeys.size = 245`).
   - `totalMembersInScope` counted only non-deleted members (`0`), while `expiredMembersCount = Math.max(0, anyMemKeys.size - activeMembersCount)` computed `245 - 0 = 245`.
2. **Gym Admin Dashboard (`adminController.js` → `getDashboardOverview`)**:
   - `membershipFacetAgg` (`activeMemberIds`, `expiredMemberIds`, `expiringTodayCount`, `expiring7DaysCount`, `branchActiveAgg`, `membershipDistAgg`), `expiringIn7DaysRaw`, and `expiredListRaw` queried `Membership` without excluding soft-deleted members.
3. **Memberships Page (`adminController.js` → `getMemberships`)**:
   - `baseScopeQuery` counted `Membership` records for deleted members.
4. **Custom Dashboard KPIs (`dashboardMetricsService.js`)**, **Biometric Enrollment Overview (`biometricEnrollmentService.js`)**, and **Reports Snapshot (`reportService.js`)**:
   - Contained `Membership.aggregate` or `ClientProfile.countDocuments` queries missing `isDeleted: { $ne: true }` or non-deleted member owner intersection.

---

## 2. Backend Aggregation & Cache Invalidation Fixes

- **Centralized Member Scope & Stats (`backend/src/services/memberStatsService.js`)**:
  - Created `getOperationalMemberScope({ tenantId, branchId })` and `computeOperationalMemberStats({ tenantId, branchId, now })`.
  - Resolves canonical non-deleted member keys (`U:<userId>` / `P:<profileId>`, deduplicated when both exist) and `deletedMembers` count.
  - Intersects `Membership` records strictly with valid non-deleted members in scope, deduplicating multiple historical memberships per member and excluding orphaned memberships.
  - Guarantees `totalMembers = 0`, `activeMembers = 0`, `expiringSoon = 0`, `expiredMembers = 0`, and `noMembership = 0` whenever no non-deleted members exist.
- **Platform-Wide Integration**:
  - Updated `getClients`, `getDashboardOverview`, and `getMemberships` in `backend/src/controllers/adminController.js`.
  - Updated `computeDashboardMetrics` in `backend/src/services/dashboardMetricsService.js`.
  - Updated `getEnrollmentOverview` in `backend/src/services/biometricEnrollmentService.js`.
  - Updated operational snapshot counts in `backend/src/services/reportService.js` (while preserving historical financial and attendance reports).
- **Cache Invalidation**:
  - Added tenant-scoped `dashboardCache.invalidateAdminDashboards(tenantId)` calls in `deleteSingleMember`, `bulkDeleteMembers`, `restoreDeletedMember`, `bulkRestoreDeletedMembers`, `permanentDeleteMemberHandler`, and `bulkPermanentDeleteMembersHandler` in `backend/src/controllers/adminController.js`.
  - Updated `frontend/src/services/adminService.js` to invalidate `admin:/clients`, `admin:/memberships`, `admin:/dashboard`, and `admin:/reports` after `permanentDeleteMember`, `bulkRestoreDeletedMembers`, and `bulkPermanentDeleteMembers`.

---

## 3. Bulk Selection, Restoration & Permanent Deletion Implementation

- **Tab Rename & Live Counts (`frontend/src/components/Admin/MemberDirectoryView.jsx`)**:
  - Renamed `"Active Members"` tab to **Members** and added live counts beside both **Members** and **Deleted Members** tabs.
- **Deleted Members Bulk UX (`frontend/src/components/Admin/DeletedMembersPanel.jsx`)**:
  - Added checkbox column with individual row selection, current-page select-all, indeterminate checkbox state, and cross-page selection banner (`"25 members on this page selected. Select all 243 deleted members."` → `"All 243 deleted members selected."`) respecting active branch, search, and deletion-date filters.
  - Added contextual bulk action toolbar (`Restore Selected`, `Delete Forever`, `Clear selection`).
  - Added server-side pagination with **Rows per page** (`25`, `50`, `100`), numbered page buttons, Previous/Next controls, automatic page adjustment when a page becomes empty, and a clean empty state (**No deleted members**).
  - Added typed confirmation modal requiring `DELETE <N> MEMBERS` and validating `expectedCount` so newly deleted records cannot be swept in unintentionally.
- **Backend Endpoints (`backend/src/routes/adminRoutes.js`, `adminController.js`, `memberDeletionService.js`)**:
  - `POST /api/admin/clients/bulk-restore` → `bulkRestoreDeletedMembers`
  - `POST /api/admin/clients/bulk-permanent-delete` → `bulkPermanentDeleteMembersHandler`

---

## 4. Database Cleanup, Retention & Biometric Cleanup Strategy

- **Preserved for Financial & Audit Integrity**: `Payment`, `Invoice`, `Attendance`, `PlatformAuditLog`, and historical `Membership` records (non-terminal memberships are set to `CANCELLED`). Because operational stats intersect with non-deleted `ClientProfile`/`User` records, preserved records never create ghost members.
- **Cleaned Up**: `BiometricEnrollment`, `BiometricUserMapping`, pending/failed `BiometricDeviceSyncJob`s (preventing delayed sync from recreating deleted users), non-delete pending `BiometricDeviceCommand`s, client-scoped `BiometricConsent`, operational `Notification`s, `ClientProfile`, and `User` (`role: 'CLIENT'`).
- **Biometric Cleanup Safety**:
  - Members with pending/sent `DELETE_USER` `BiometricDeviceCommand`s are safely skipped (`SKIPPED_PENDING_BIOMETRIC`) during permanent deletion until device acknowledgement completes.
  - Updated biometric cleanup status badges in `DeletedMembersPanel.jsx` (`Not linked`, `Cleanup pending`, `Removing from device`, `Removed from device`, `Cleanup failed`, `Verification unavailable`).

---

## 5. Security & Tenant Isolation Verification

- Only `SUPER_ADMIN`, `ADMIN`, `GYM_OWNER`, and `GYM_ADMIN` can execute permanent deletion.
- All queries and mutations enforce `tenantId` scoping and `adminBranch` access checks (`403` on unauthorized branch).
- `resolveDeletedTargetProfiles` strictly requires `isDeleted: true` and rejects active member IDs with `400`.

---

## 6. Functional & Build Verification Results

- **New Isolated Test Suite (`node backend/src/testing/memberStatsAndBulkDeletion.test.js`)**: **PASSED** (`ALL_MEMBER_STATS_AND_BULK_DELETION_TESTS_PASSED`) against `mongodb-memory-server`:
  - Active/expiring/expired/no-membership counts, soft-delete & restore transitions.
  - Soft-deleting all 243 simulated members → Members page (`totalMembers: 0`, `activeMembers: 0`, `expiringSoon: 0`, `expiredMembers: 0`, `noMembership: 0`, `deletedMembers: 243`), Dashboard (`totalClients: 0`, `activeMembers: 0`, `expiredMemberships: 0`), Memberships (`totalMemberships: 0`, `expiredMemberships: 0`).
  - Rejecting active members on `bulk-permanent-delete` (`400`), cross-tenant isolation, cross-branch rejection (`403`), wrong confirmation phrase rejection (`400`).
  - Pending biometric cleanup skip (`242` deleted, `1` skipped) followed by completion after `ACKNOWLEDGED`.
  - Historical `Payment` and `Attendance` preservation verified.
- **Existing Regression Suite (`node backend/src/testing/memberDeletion.test.js`)**: **PASSED** (`ALL MEMBER DELETION & BIOMETRIC CLEANUP TESTS PASSED!`).
- **Frontend Production Build (`npm run build` in `frontend/`)**: **PASSED**.
- **Impeccable UI Detector**: **PASSED** (`[]` — 0 findings).
- **Playwright UI Verification**: Verified `Members [0]` / `Deleted Members [243]` tabs, cross-page selection of 243 deleted members, contextual bulk toolbar, and `Permanently delete 243 members?` confirmation modal against Vite preview with mocked APIs.

---

## 7. Files Modified

- `backend/src/services/memberStatsService.js` (new)
- `backend/src/services/memberDeletionService.js`
- `backend/src/controllers/adminController.js`
- `backend/src/routes/adminRoutes.js`
- `backend/src/services/dashboardMetricsService.js`
- `backend/src/services/biometricEnrollmentService.js`
- `backend/src/services/reportService.js`
- `backend/src/testing/memberStatsAndBulkDeletion.test.js` (new)
- `frontend/src/services/adminService.js`
- `frontend/src/components/Admin/MemberDirectoryView.jsx`
- `frontend/src/components/Admin/DeletedMembersPanel.jsx`

---

## 8. Remaining Issues & Testing Limitations

- Physical biometric terminal hardware was not connected during testing; `BiometricDeviceCommand` `PENDING` → `ACKNOWLEDGED` transitions were simulated in the isolated test environment.
- Live production member records were not modified or permanently deleted during testing; the administrator can now initiate bulk permanent deletion directly from the **Deleted Members** tab.
