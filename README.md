# aiKODX ERP & Operations Management System

Commercial, multi-tenant, modular-monolith ERP for **Civil Construction**, **Electrical**, and **Stone Crusher & Construction Materials** departments, paired with a central **Motion & Visual Effects Design System**.

## Architecture
- **`apps/web`:** Next.js 15 (App Router), TypeScript, Tailwind CSS, Recharts, Framer Motion, TanStack Query, React Hook Form + Zod, `socket.io-client`.
- **`apps/api`:** NestJS 11, TypeScript, Prisma ORM + PostgreSQL (with Row-Level Security), Socket.IO + Redis adapter, `@nestjs/throttler`, Argon2id, `helmet`, `pino`.
- **`apps/worker`:** BullMQ async worker (`reports`, `exports`, `pdf`, `notifications`, `scans`, `backups`).
- **`infra/`:** Docker Compose (`docker-compose.yml`, `docker-compose.prod.yml`), hardened `nginx.conf`, and `infra/k6/load-test.js`.
- **`docs/`:** [ASSUMPTIONS.md](docs/ASSUMPTIONS.md), [SECURITY.md](docs/SECURITY.md), [RUNBOOK-DDOS.md](docs/RUNBOOK-DDOS.md), [RUNBOOK-BACKUP.md](docs/RUNBOOK-BACKUP.md).

## Quick Start (Local)
1. Copy `.env.example` to `.env` (root and `apps/api/.env`) and set `DATABASE_URL`.
2. Install dependencies: `npm install`
3. Generate Prisma Client, push/migrate schema, apply RLS migrations, and seed INR demo data:
   ```bash
   npm --workspace=@aikodx/api run prisma:generate
   npx --workspace=@aikodx/api prisma db push
   npm --workspace=@aikodx/api run prisma:seed
   ```
4. Build and run:
   ```bash
   npm run typecheck
   npm run test
   npm run build
   ```
5. Default Demo Credentials (`apps/api/prisma/seed.ts`):
   - **Owner:** `owner@aikodx.local` / `Owner@aiKODX2026!`
   - **Viewer:** `viewer@aikodx.local` / `Viewer@aiKODX2026!`

## Hostinger Production Deployment (Docker Compose + Nginx)
1. Provision a Hostinger VPS (Ubuntu 24.04 with Docker & Docker Compose).
2. Clone the repository:
   ```bash
   git clone https://github.com/shivabhardwaj4545-art/crusher-management-.git
   cd crusher-management-
   ```
3. Configure production environment variables:
   ```bash
   cp .env.example .env
   # Edit .env with strong random secrets for POSTGRES_PASSWORD, REDIS_PASSWORD,
   # JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, COOKIE_SECRET, and CLOUDFLARE_TUNNEL_TOKEN.
   ```
4. Build and start the production stack (isolated private networks for Postgres & Redis):
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
5. Apply database migrations, RLS policies, and initial seed:
   ```bash
   docker compose -f docker-compose.prod.yml exec api npx prisma migrate deploy
   docker compose -f docker-compose.prod.yml exec api npm run prisma:seed
   ```
