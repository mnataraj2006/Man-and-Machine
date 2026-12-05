# Website Content Management Database Cleanup Report

## Live Database Protection
- **Target Database**: `man_and_machine` (MongoDB Atlas)
- **Action Taken**: **None** — no live database records or collections were modified or dropped during this cleanup, preserving the active manual testing environment (`saasplans`, `saasfeatures`, `users`, etc.).

## Legacy Collection Cleanup Utility
Created [cleanupLegacyWebsiteCmsCollections.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/scripts/cleanupLegacyWebsiteCmsCollections.js) targeting the two legacy CMS collections:
- `websitecontents`
- `websitemedias`

### Usage
- **Dry-run (default)**:
  `node backend/src/scripts/cleanupLegacyWebsiteCmsCollections.js --dry-run`
- **Execute drop (explicit confirmation required)**:
  `node backend/src/scripts/cleanupLegacyWebsiteCmsCollections.js --execute --confirm=DROP_LEGACY_WEBSITE_CMS_COLLECTIONS`

## Model & Migration Cleanup
- Removed `WebsiteContent.js` and `WebsiteMedia.js` Mongoose models.
- Removed `20261204_01_tenant_website_content_index` from [migrationRunner.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/scripts/migrationRunner.js).
- Removed `WebsiteContent` and `WebsiteMedia` from `TENANT_OWNED_MODELS` in [migrateToMultiTenant.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/scripts/migrateToMultiTenant.js).
