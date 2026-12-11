# GymOS — Multi-Tenant Gym Management Platform

GymOS is a multi-tenant SaaS gym management platform supporting member management, employee & trainer management, memberships, attendance, finance & invoicing, biometric device synchronization, data migration, and SaaS subscription billing.

## Repository Structure

- `frontend/` — React + Vite + Tailwind CSS web application (Platform Owner, Gym Admin, Trainer, and Member portals).
- `backend/` — Node.js + Express + MongoDB + Redis/BullMQ API, background workers, and scheduler.
- `gymos-connect/` — Official Windows desktop bridge & background service connecting local biometric devices to GymOS.
- `infra/` — Infrastructure-as-code templates (`infra/aws/cloudformation-ecs-fargate.yaml`).
- `docs/` — Operational, biometric setup, onboarding, and architecture documentation.
- `qa-playwright/` — End-to-end Playwright QA test suite.
- `.github/` — CI/CD GitHub Actions workflows.

## Prerequisites

- Node.js `22.x` (see `.node-version` / `.nvmrc`)
- MongoDB Atlas or local MongoDB instance
- Redis (or `docker compose -f docker-compose.redis.yml up -d` for local development)

## Local Development

### Backend
```bash
cd backend
cp .env.example .env
npm ci
npm run dev
```

### Frontend
```bash
cd frontend
cp .env.example .env
npm ci
npm run dev
```

### GymOS Connect
```bash
cd gymos-connect
npm ci
npm test
```

## Verification & Build

- Frontend production build: `npm --prefix frontend run build`
- Backend smoke test: `npm --prefix backend run test:smoke`
- GymOS Connect tests: `npm --prefix gymos-connect test`
