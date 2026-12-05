# Current System Architecture

```mermaid
flowchart LR
  User["Web Browser (React + Vite)"] -->|HTTP / Socket.IO| Express["Single-Process Express API (server.js)"]
  Device["Biometric Device / GymOS Connect"] -->|ADMS / HTTP| Express
  Express --> Auth["authMiddleware (4 DB queries/req)"]
  Express --> RL["rateLimitMiddleware (2 DB ops/req)"]
  Express --> Cache["dashboardCache (Process-local Map)"]
  Express --> Sched["5 In-Process Schedulers + OutboxWorker"]
  Auth --> Mongo[("MongoDB")]
  RL --> Mongo
  Express --> Mongo
  Sched --> Mongo
```
