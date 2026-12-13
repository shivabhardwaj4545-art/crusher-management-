# Encrypted Backup & Restore Drill Runbook

## 1. Automated Encrypted Backup (PostgreSQL + WAL)
- Run daily `pg_dump -Fc` from the `postgres` container on `internal_net`.
- Encrypt dump with `age` or AES-256-GCM before uploading to off-site Cloudflare R2 (`s3://aikodx-backups/`).
- Retention: 30 daily, 12 monthly. Alert on backup job failure via BullMQ `backups` queue.

## 2. Restore Drill Procedure (Verify Quarterly)
1. Provision an isolated verification PostgreSQL container.
2. Download and decrypt the latest dump.
3. Restore: `pg_restore --clean --if-exists -d aikodx_verify backup.dump`.
4. Verify row counts on `organizations`, `inventory_balances`, `invoices`, `audit_logs`, and confirm RLS policies (`pg_policies`) and `audit_logs` triggers are active.
5. Record drill date, duration, and checksum in `docs/SECURITY.md`.
