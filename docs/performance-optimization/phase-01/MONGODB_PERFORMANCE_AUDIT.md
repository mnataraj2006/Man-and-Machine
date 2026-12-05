# MongoDB Performance Audit

- **Connection Pool** (`backend/src/config/db.js`): `maxPoolSize: 20, minPoolSize: 2, serverSelectionTimeoutMS: 10000, socketTimeoutMS: 45000, autoIndex: !isProd, autoCreate: !isProd`.
- **Schema Inventory**: 72 models, 131 explicit indexes.
- **Explain Analysis**: 0 COLLSCANs on the 5 tested queries, but **Membership active expiry lookup** triggered `hasBlockingSort: true` examining 500 documents to return 20 (40 ms).
