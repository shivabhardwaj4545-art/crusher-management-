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
      const allowed = (process.env.CORS_ALLOWED_ORIGINS ?? "http://localhost:3000")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (!allowed.includes(origin)) {
        throw new ForbiddenException("Origin not permitted");
      }
    }

    return true;
  }
}
