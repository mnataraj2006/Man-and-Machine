# Proposed Target Architecture

```mermaid
flowchart LR
  CDN["CDN / Edge Cache"] --> FE["Code-Split React SPA"]
  FE --> LB["Load Balancer"]
  Device["Biometric Devices / GymOS Connect"] --> LB
  LB --> API1["Stateless Express API Replica 1"]
  LB --> API2["Stateless Express API Replica N"]
  API1 --> Redis[("Redis: Cache, Rate Limits, Socket.IO Adapter, BullMQ")]
  API2 --> Redis
  Redis --> Workers["Dedicated BullMQ Worker Processes"]
  API1 --> Mongo[("MongoDB Replica Set + Optimized Compound Indexes")]
  API2 --> Mongo
  Workers --> Mongo
  API1 --> OTel["OpenTelemetry + Prometheus"]
```
