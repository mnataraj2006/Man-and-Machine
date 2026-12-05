# Database Backup Verification Report

## 1. Target Database Identification

- **Deployment**: MongoDB Atlas
- **Cluster Host**: `ac-xm2pe1b-shard-00-02.oytly1c.mongodb.net`
- **Database Name**: `man_and_machine`
- **Environment**: `development` (`backend/.env`)
- **Credentials Exposure**: None (connection string and credentials are never logged or written to reports).

---

## 2. Backup Snapshot Details

- **Backup Directory**: `backend/backups/pre-reset-2026-12-04T22-46-50-035Z` (gitignored via `backend/.gitignore`)
- **Created At**: `2026-12-04T22:46:50.039Z`
- **Format**: MongoDB Extended JSON (`EJSON` via `bson`) preserving `ObjectId`, `Date`, `Buffer`, `Decimal128`, and collection index definitions, plus a `manifest.json` with per-collection SHA-256 checksums and document counts.
- **Total Collections Backed Up**: `66`
- **Total Documents Backed Up**: `451`

---

## 3. Integrity & Readability Verification

Verified automatically by `node src/scripts/resetGymOSDatabase.js --backup` (`verifyBackup()`):

- `manifest.json` present and valid JSON.
- All `66` `.ejson.json` files present on disk.
- Every collection file's SHA-256 digest matches `manifest.json`.
- Every collection file parses cleanly with `EJSON.parse(...)` and its `documents.length` matches `manifest.json` (`451` total documents).

---

## 4. Practical Restoration Procedure

If you ever need to restore `man_and_machine` from this snapshot:

1. Ensure no application writers or schedulers are writing to `man_and_machine`.
2. Using Node.js with `backend/node_modules/bson` (`EJSON.parse`) and `backend/src/config/db.js`:
   - For each entry in `manifest.json`:
     - Parse `<collection>.ejson.json` using `EJSON.parse`.
     - Clear the target collection (`deleteMany({})`) and insert `parsed.documents` (`insertMany(parsed.documents)` if non-empty).
     - Recreate any missing indexes from `parsed.indexes` (excluding `_id_`).
3. Re-verify document counts against `manifest.json`.
