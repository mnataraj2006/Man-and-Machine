# Website Content Management Dependency Analysis

## Exclusive Dependencies (Removed)
- **Frontend Pages & Service**:
  - `frontend/src/pages/Admin/Website/ContentManager.jsx`
  - `frontend/src/pages/Admin/Website/GalleryManager.jsx`
  - `frontend/src/services/websiteService.js`
- **Frontend Navigation & Routing**:
  - `Gym Gallery` and `Website Content` sidebar items in [AdminLayout.jsx](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/frontend/src/components/Admin/AdminLayout.jsx)
  - `/admin/website/gallery` and `/admin/website/content` routes in [App.jsx](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/frontend/src/App.jsx)
- **Backend Routes, Controllers, Services, Models & Migrations**:
  - `backend/src/routes/websiteAdminRoutes.js` (`/api/admin/website/*`)
  - `backend/src/controllers/websiteController.js` (`/api/public/gallery`, `/api/public/website-content`)
  - `backend/src/services/websiteMediaService.js`
  - `backend/src/models/WebsiteContent.js`
  - `backend/src/models/WebsiteMedia.js`
  - `backend/src/scripts/migrateWebsiteContentTenancy.js`
  - `backend/src/scripts/migrateWebsiteContentTenancyCli.js`
  - `20261204_01_tenant_website_content_index` entry in [migrationRunner.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/scripts/migrationRunner.js)
  - `WebsiteContent` / `WebsiteMedia` entries in [migrateToMultiTenant.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/scripts/migrateToMultiTenant.js)

## Shared Platform Dependencies (Preserved)
- **Public GymOS SaaS Landing Page (`LandingPage.jsx`) & Gym Registration**: Verified to have zero calls to `/api/public/gallery` or `/api/public/website-content`.
- **Gym Branding & White-Label Settings**: Tenant configuration (`tenant-config`), logo uploads, and branding settings remain intact.
- **Member Self-Registration & Member Portal**: Member signup and portal routes remain untouched.
- **Engagement & Setup Sidebar Group**: `Announcements`, `WhatsApp`, `Communication Settings`, `Setup & Onboarding`, `Gym Configuration`, `Value Configuration`, `Platform Support`, and `Settings` remain intact (no empty sidebar group).
- **Database Reset Policy**: [resetGymOSDatabase.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/scripts/resetGymOSDatabase.js) retains `websitecontents` and `websitemedias` in `COLLECTION_POLICIES` using native collection names so any leftover legacy collections are still handled during full database resets.
