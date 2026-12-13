# aiKODX ERP — Assumptions & Open Confirmations

> Living document maintained per Operating Rule 7.

## Missing Authoritative Input
- **Base Requirements Document (Sections 1–34):** Not yet provided in the workspace or prompt. Phase 0 foundation is built to support multi-tenant organization/department/branch hierarchy, configurable settings, and audit logging. Business module details (Phase 3–5) will be reconciled once sections 1–34 are supplied.

## Architecture & Configuration Assumptions
1. **Departments:** Three primary operational departments (`CIVIL`, `ELECTRICAL`, `CRUSHER`) plus cross-department transfers.
2. **No Hardcoded Business Rules:** Tax rates, units of measure, workflow stages, RBAC roles, approval limits, and invoice numbering formats are stored per organization in `ConfigSetting` / dedicated lookup tables.
3. **Statutory Compliance:** GST, e-invoice, and e-way bill compliance are **not claimed** until jurisdiction-specific rules are confirmed, implemented, and verified.
4. **Cloudflare Plan Tier:** Assumes Free/Pro baseline; custom WAF rule counts and rate-limit rules are partitioned between Cloudflare Edge and NestJS+Redis (`@nestjs/throttler`) so nothing relies on unenabled edge features.
