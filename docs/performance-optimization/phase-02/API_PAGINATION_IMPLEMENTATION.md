# API Pagination Implementation

Created [pagination.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/utils/pagination.js) providing:
- `parsePagination`: validates `page >= 1`, clamps `limit` to `1..100` (default `25`), whitelists `sortBy`, normalizes `sortOrder`, caps `search` at 100 chars, and escapes regex metacharacters.
- `buildPaginationMeta`: returns `total`, `page`, `limit`, `totalPages`, `hasNextPage`, `hasPrevPage`.
- `getClients` uses a unified `User` + `$unionWith` `ClientProfile` aggregation with deterministic `_id` tie-breaking and `$facet` pagination before hydrating only the `<= limit` page records.
