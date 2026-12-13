# DDoS & Security Incident Runbook

## 1. Immediate Edge Mitigation (Cloudflare)
1. **Enable Under Attack Mode:** Cloudflare Dashboard -> Overview -> Quick Actions -> **Under Attack Mode** (presents JS challenge to all visitors).
2. **Verify Bot Fight Mode:** Security -> Bots -> Ensure **Bot Fight Mode** is enabled.
3. **Tighten Rate Limits:** Security -> WAF -> Rate limiting rules -> Lower `/api/auth/*` and global API thresholds.
4. **Geographic / ASN Blocking:** Security -> WAF -> Custom Rules -> Temporarily challenge or block offending ASNs/countries.

## 2. Application & Nginx Mitigation
1. Check structured logs (`requestId`, IP, route) for offending endpoints or tenant IDs.
2. Temporarily lower `THROTTLE_API_LIMIT` / `THROTTLE_LOGIN_LIMIT` in `.env` and restart `api`.
3. Verify `nginx.conf` `limit_req` and `limit_conn` zones are active and not bypassed.

## 3. Post-Incident Recovery & Secret Rotation
1. Review WAF & `audit_logs` for any unauthorized access attempts.
2. If credential stuffing or token leakage is suspected:
   - Flush active sessions in Redis (`sess:revoked:*`) and rotate `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `COOKIE_SECRET`.
   - Rotate `CLOUDFLARE_TUNNEL_TOKEN` and R2 keys if infrastructure compromise is suspected.
3. Document timeline and root cause in `docs/SECURITY.md`.
