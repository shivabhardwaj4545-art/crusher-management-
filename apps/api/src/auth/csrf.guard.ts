import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Request } from "express";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Enforces double-submit CSRF token + Origin verification on
 * cookie-authenticated mutating requests.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
      return true;
    }

    // If request uses cookie auth, require matching X-CSRF-Token header & cookie
    const hasAuthCookie = Boolean(
      req.cookies?.aikodx_access || req.cookies?.aikodx_refresh
    );
    if (!hasAuthCookie) {
      return true;
    }

    const cookieToken = req.cookies?.aikodx_csrf;
    const headerToken = req.headers["x-csrf-token"];

    if (
      typeof cookieToken !== "string" ||
      typeof headerToken !== "string" ||
      cookieToken.length < 16 ||
      cookieToken !== headerToken
    ) {
      throw new ForbiddenException("Invalid or missing CSRF token");
    }

    const origin = req.headers.origin;
    if (origin) {
      const normalizedOrigin = origin.trim().replace(/\/+$/, "");
      const allowed = (process.env.CORS_ALLOWED_ORIGINS ?? "http://localhost:3000")
        .split(",")
        .map((s) => s.trim().replace(/\/+$/, ""))
        .filter(Boolean);
      if (
        !allowed.includes(normalizedOrigin) &&
        !this.isSameOrigin(req, normalizedOrigin)
      ) {
        throw new ForbiddenException("Origin not permitted");
      }
    }

    return true;
  }

  /**
   * Allows same-origin mutating requests routed through reverse proxies
   * (such as Nginx, Traefik, Coolify sslip.io domains, or Cloudflare Tunnel)
   * even when CORS_ALLOWED_ORIGINS only lists cross-origin dev URLs.
   */
  private isSameOrigin(req: Request, origin: string): boolean {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      return false;
    }

    if (
      parsedOrigin.protocol !== "http:" &&
      parsedOrigin.protocol !== "https:"
    ) {
      return false;
    }

    const candidates = [req.headers["x-forwarded-host"], req.headers.host]
      .flatMap((h) =>
        typeof h === "string" ? h.split(",") : Array.isArray(h) ? h : []
      )
      .map((h) => h.trim())
      .filter(Boolean);

    const normalizedOriginHost = parsedOrigin.host.toLowerCase();

    for (const candidate of candidates) {
      if (/\s|@|\//.test(candidate)) continue;
      try {
        const expected = new URL(`${parsedOrigin.protocol}//${candidate}`);
        if (
          !expected.username &&
          !expected.password &&
          expected.pathname === "/" &&
          expected.host.toLowerCase() === normalizedOriginHost
        ) {
          return true;
        }
      } catch {
        continue;
      }
    }

    return false;
  }
}
