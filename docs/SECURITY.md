# aiKODX ERP — Security Architecture & Verification Status

> Living document maintained per Operating Rules 6 & 7.

## 1. Edge & Perimeter (Cloudflare + Nginx)
- **Origin IP Hiding:** Production uses `cloudflared` (Cloudflare Tunnel) in `docker-compose.prod.yml` with `proxy_net` marked `internal: true` and zero host-published ports on `nginx`, `postgres`, or `redis`.
- **Direct IP / Unknown Host Rejection:** `infra/nginx/nginx.conf` defines a default `server` returning `444` for unknown `Host` headers and disables `server_tokens`.
- **Slowloris & Buffer Hardening:** `client_body_timeout 10s`, `client_header_timeout 10s`, `send_timeout 10s`, `client_max_body_size 10m`, `limit_req` (`api_limit` and `auth_limit`), `limit_conn`.
- **Edge Cache Bypass:** `/api/*` and `/socket.io/*` force `Cache-Control: private, no-store` at Nginx and NestJS; `/_next/static/*` uses `public, max-age=31536000, immutable`.

## 2. Application & Data Security (Phase 0 Implemented)
- **Headers & Banner Removal:** `apps/api/src/main.ts` disables `x-powered-by` and enables `helmet` (`frameAncestors: 'none'`, `Referrer-Policy`, strict CSP).
- **CORS:** Explicit allow-list via `CORS_ALLOWED_ORIGINS`.
- **Validation & Error Handling:** Global `ValidationPipe` (`whitelist: true, forbidNonWhitelisted: true, transform: true`), `RequestIdMiddleware`, and `AllExceptionsFilter` suppressing internal stack traces.
- **Database Isolation:** `postgres` and `redis` reside on `internal_net` with no host-published ports. App connects as non-superuser `app_user` (RLS policies to be applied in Phase 1 migrations).
- **Containers:** Dockerfiles pin `node:22.14.0-alpine` and run as non-root `node` user with `read_only: true` and `no-new-privileges:true` in Compose.

## 3. Phase 1 Auth, RBAC & RLS Controls (Implemented)
- **Password Hashing:** Argon2id (`argon2.argon2id`) in `prisma/seed.ts` & `AuthService`.
- **Sessions & Cookies:** Short-lived JWT access token (`aikodx_access`, 15m) + rotating refresh token (`aikodx_refresh`, 7d) in `httpOnly`, `SameSite=Lax`, `Secure` (prod) cookies; refresh-token reuse revokes the entire `familyId` in DB and Redis (`sess:revoked:{jti}`).
- **CSRF:** `CsrfGuard` enforces double-submit `aikodx_csrf` / `X-CSRF-Token` + `Origin` allow-list on cookie-authenticated mutating requests.
- **TOTP MFA & Lockout:** RFC 6238 TOTP MFA (`setupMfa`/`enableMfa`/`login`); progressive lockout after 5 failed attempts without revealing account existence.
- **RBAC & Tenant RLS:** `PermissionsGuard` with Redis cache (`org:{id}:perm:{userId}`) + DB fallback; `PrismaService.runInTenantTransaction` sets `app.current_org_id` per transaction; `0001_rls_and_audit/migration.sql` enables/forces PostgreSQL RLS and blocks `UPDATE`/`DELETE` on `audit_logs`.
- **Cache-Control:** All `/api/v1/auth/*` and `/api/v1/health*` endpoints explicitly emit `Cache-Control: private, no-store`.

## 4. Verified & Unverified / Needs Manual Check
- [x] **Local PostgreSQL 17 Schema, RLS Policies, Audit Triggers & Seed:** Verified against `127.0.0.1:5433/aikodx_erp` (`prisma db push`, all 5 `migration.sql` RLS/audit scripts, `prisma:seed`, and live `POST /api/v1/auth/login` returning `httpOnly` `aikodx_access` + `aikodx_csrf` cookies).
- [ ] **Live Redis Rate-Limiting & Revocation:** Redis is not installed on the current host; `RedisService` graceful degradation is active, and live Redis rate-limit/revocation requires a running Redis instance.
- [ ] **Docker Compose Runtime & Port Isolation:** Docker is not installed on the current build host (`docker-not-installed`), so `docker compose config` and live container boot have not been executed locally.
- [ ] **Cloudflare Tunnel / Origin IP Scan:** Verify zero origin IP leakage via historical DNS, MX headers, and external port scan once deployed to live domain.
- [ ] **Cloudflare Universal SSL `Full (strict)` & HSTS:** Verify TLS 1.2/1.3, Origin CA cert, and gradual HSTS `max-age` ramp on live domain.
- [ ] **Cloudflare WAF Simulation:** Run new WAF rules in log/simulate mode before switching to enforce/block.
- [ ] **Backup Restore Drill:** Automated encrypted `pg_dump`/WAL restore drill into a verification instance (procedure documented in `docs/RUNBOOK-BACKUP.md`).
- [ ] **k6 Load & Socket Scale Test:** Run `infra/k6/load-test.js` + 500+ concurrent Socket.IO connections against staging environment.
