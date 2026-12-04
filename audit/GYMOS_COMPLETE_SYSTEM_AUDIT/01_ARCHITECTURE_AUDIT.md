# Architecture Audit

```mermaid
flowchart TD
 subgraph Browser
 Public[Public site and signup]
 Platform[Platform console]
 Admin[Gym administration]
 Trainer[Trainer portal]
 Client[Client portal]
 end
 Public --> API
 Platform --> API
 Admin --> API
 Trainer --> API
 Client --> API
 API[Express API on Render or ECS] --> Auth[JWT, identity and tenant context]
 Auth --> Rules[Roles, subscriptions, feature quotas]
 Rules --> DB[(MongoDB)]
 API --> Gateway[Payment gateway]
 Gateway -->|Signed callback| API
 API --> Socket[Socket.IO notifications]
 Socket --> Browser
 API --> Jobs[SMS, renewal, membership expiry, biometric retry, outbox]
 Jobs --> DB
 Jobs --> Providers[Email and messaging providers]
 Devices[Biometric terminals] --> Bridge[Windows ADMS bridge and SQLite queue]
 Bridge -->|ADMS HTTP over HTTPS upstream| API
 API -->|Polling responses| Bridge
 Bridge --> Devices
```

React and Vite serve one browser application. App.jsx dispatches public, platform, gym, trainer and client paths. Express mounts the API and device protocol in server.js. Scheduled work starts from the HTTP listener callback. MongoDB and the gym-local bridge are recovery dependencies. Per-process rate limits and entitlement caches matter when adding API replicas. See repository_inventory.json for the file ledger and the deployment report for operational limitations.
