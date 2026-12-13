import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Request } from "express";
import jwt from "jsonwebtoken";
import { RedisService } from "../redis/redis.service";

export interface AuthenticatedUser {
  userId: string;
  organizationId: string;
  email: string;
  jti: string;
  sessionId: string;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly redis: RedisService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();

    const token =
      req.cookies?.aikodx_access ||
      (req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.slice(7)
        : undefined);

    if (!token) {
      throw new UnauthorizedException("Authentication required");
    }

    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) {
      throw new UnauthorizedException("Server auth configuration missing");
    }

    let payload: AuthenticatedUser;
    try {
      payload = jwt.verify(token, secret) as AuthenticatedUser;
    } catch {
      throw new UnauthorizedException("Invalid or expired access token");
    }

    if (!payload.userId || !payload.organizationId || !payload.jti) {
      throw new UnauthorizedException("Malformed token claims");
    }

    // Check Redis revocation list (graceful fallback if Redis is down)
    const revoked = await this.redis.get(
      RedisService.revokedSessionKey(payload.jti)
    );
    if (revoked === "1") {
      throw new UnauthorizedException("Session has been revoked");
    }

    req.user = payload;
    return true;
  }
}
